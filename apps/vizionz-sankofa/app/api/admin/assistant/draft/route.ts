// VIZIONZ SANKOFA · /api/admin/assistant/draft (Kupenda)
//
// Kupenda: a question gets an answer with sources (records counted in code,
// documents cited); anything else becomes ONE draft record.
//
// Turns plain words (typed or spoken) into ONE draft record and shows it back.
// It never saves a record. Saving happens only in confirmAssistantDraft, after
// the person presses Confirm.
//
// Privacy: the words and lists pass through the same stand-in-token filter as
// Intelligence before they reach the AI provider. Every request is written to
// the audit log first; if that write fails, nothing is sent.

import { NextResponse } from 'next/server'
import { getCurrentOperator, getAccessRole } from '@/lib/supabase/auth'
import { createClient } from '@/lib/supabase/server'
import { PiiVault } from '@/lib/intelligence/pii'
import { loadKnownNames } from '@/lib/intelligence/known-names'
import { todayInMountain } from '@/lib/format/datetime'
import { checkDraft, isKind, type AssistantDraft, type Named } from '@/lib/assistant/draft'
import { loadLists } from '@/lib/assistant/lists'
import { proposeDraft, type Turn } from '@/lib/assistant/model'
import { RECORD_KINDS } from '@/lib/assistant/draft'
import { canFileKind, fileableKinds } from '@/lib/kupenda/access'
import { looksLikeQuestion } from '@/lib/kupenda/prompt'
import { answerQuestion } from '@/lib/kupenda/answer'

const BAA_SIGNED = process.env.VS_AI_BAA_SIGNED === 'true'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

const MAX_WORDS = 2000

type Body = {
  session_id: string
  words: string
  via: 'text' | 'voice'
  history: Turn[]
  previous: AssistantDraft | null
  answer_field: string
  answer: string
  has_file: boolean
}

function parse(body: unknown): Body | null {
  if (!body || typeof body !== 'object') return null
  const o = body as Record<string, unknown>
  const words = typeof o.words === 'string' ? o.words.trim() : ''
  const answer = typeof o.answer === 'string' ? o.answer.trim().slice(0, 500) : ''
  if ((!words && !answer) || words.length > MAX_WORDS) return null
  const session = typeof o.session_id === 'string' && /^[0-9a-f-]{36}$/i.test(o.session_id) ? o.session_id : ''
  if (!session) return null
  const history: Turn[] = Array.isArray(o.history)
    ? (o.history as unknown[]).slice(-8).flatMap((t) => {
        const x = t as Record<string, unknown>
        return (x?.role === 'user' || x?.role === 'assistant') && typeof x.text === 'string'
          ? [{ role: x.role, text: x.text.slice(0, MAX_WORDS) }] : []
      })
    : []
  let previous: AssistantDraft | null = null
  if (o.previous && typeof o.previous === 'object') {
    const p = o.previous as Record<string, unknown>
    previous = {
      kind: isKind(p.kind) ? p.kind : 'unclear',
      fields: p.fields && typeof p.fields === 'object' ? Object.fromEntries(Object.entries(p.fields as Record<string, unknown>).filter(([, v]) => typeof v === 'string').map(([k, v]) => [k, String(v).slice(0, 2000)])) : {},
      lines: Array.isArray(p.lines) ? (p.lines as AssistantDraft['lines']).slice(0, 10) : [],
      question: typeof p.question === 'string' ? p.question : '',
      unsure: Array.isArray(p.unsure) ? (p.unsure as string[]).filter((x) => typeof x === 'string') : [],
    }
  }
  return {
    session_id: session, words, via: o.via === 'voice' ? 'voice' : 'text', history, previous,
    answer_field: typeof o.answer_field === 'string' ? o.answer_field.slice(0, 40) : '',
    answer, has_file: o.has_file === true,
  }
}

/** Puts the person's answer to a follow-up question into the draft. */
export function applyAnswer(prev: AssistantDraft, field: string, answer: string): AssistantDraft {
  const d: AssistantDraft = { ...prev, fields: { ...prev.fields }, lines: prev.lines.map((l) => ({ ...l })), question: '' }
  if (field === 'kind') {
    if (isKind(answer)) d.kind = answer
    return d
  }
  const line = /^line_(account|fund|amount|budget|class)_(\d+)$/.exec(field)
  if (line) {
    const l = d.lines[Number(line[2])]
    if (!l) return d
    if (line[1] === 'account') l.account = answer
    if (line[1] === 'fund') l.fund = answer
    if (line[1] === 'budget') l.budget_line = answer
    if (line[1] === 'class') l.expense_class = answer
    if (line[1] === 'amount') {
      if (d.kind === 'bill' || !(l.credit ?? '').trim()) l.debit = answer
      else l.credit = answer
    }
    return d
  }
  if (field === 'lines') return d
  if (/^[a-z_]{1,40}$/.test(field)) d.fields[field] = answer
  return d
}

export async function POST(request: Request) {
  const user = await getCurrentOperator()
  const role = user ? getAccessRole(user) : null
  if (!user || !role) return NextResponse.json({ error: 'Please sign in to the admin first.' }, { status: 403 })

  let raw: unknown
  try { raw = await request.json() } catch { return NextResponse.json({ error: 'Could not read that request.' }, { status: 400 }) }
  const body = parse(raw)
  if (!body) return NextResponse.json({ error: 'Type or say what happened first.' }, { status: 400 })

  const supabase = await createClient()
  let vault: PiiVault
  try {
    vault = new PiiVault(await loadKnownNames())
  } catch {
    return NextResponse.json({ error: 'The assistant is paused because the privacy filter could not load. Nothing was sent.' }, { status: 503 })
  }

  const audit = async (details: Record<string, unknown>) => {
    const { error } = await supabase.rpc('vs_log_event', {
      p_action: 'intelligence_query', p_table_name: 'admin_assistant', p_record_id: body.session_id,
      p_details: { feature: 'admin_assistant', via: body.via, role, ...details },
    })
    if (error) throw new Error('audit')
  }

  try {
    await audit({
      step: body.answer ? 'answer' : 'request',
      original_words: body.words || null,
      follow_up_answer: body.answer || null,
      answer_field: body.answer_field || null,
      has_attachment: body.has_file,
    })
  } catch {
    return NextResponse.json({ error: 'The assistant could not write to the history log, so nothing was sent. Try again.' }, { status: 500 })
  }

  const today = todayInMountain()
  const respondWithAnswer = async (question: string) => {
    try {
      const a = await answerQuestion({
        question, history: body.history.map((t) => ({ role: t.role, content: t.text })),
        supabase, role, userId: user.id, vault, today, baaSigned: BAA_SIGNED,
      })
      await audit({ step: 'answer', answered_by: a.answered_by, tools: a.tool_names, sources: a.sources.map((s) => s.label), participant_tools_enabled: BAA_SIGNED }).catch(() => undefined)
      return NextResponse.json({ status: 'answer', answer: a.answer, sources: a.sources })
    } catch (err) {
      const missingKey = err instanceof Error && /API_KEY/.test(err.message)
      return NextResponse.json({ error: missingKey ? 'Kupenda is not set up yet (its AI key is missing).' : 'Kupenda could not answer that just now. Try again.' }, { status: 502 })
    }
  }

  // A plain question (and not an answer to a follow-up) goes straight to the answer path.
  if (!body.previous && body.words && looksLikeQuestion(body.words)) return respondWithAnswer(body.words)

  const allowedKinds = fileableKinds(role, RECORD_KINDS)
  const lists = await loadLists(supabase, role)
  let draft: AssistantDraft
  try {
    if (body.previous && body.answer_field === 'recheck') {
      draft = body.previous
    } else if (body.previous && body.answer && body.answer_field && body.answer_field !== 'lines') {
      draft = applyAnswer(body.previous, body.answer_field, body.answer)
    } else {
      const history = body.previous && body.answer
        ? [...body.history, { role: 'assistant' as const, text: 'Draft so far: ' + JSON.stringify({ kind: body.previous.kind, fields: body.previous.fields, lines: body.previous.lines }) }, { role: 'user' as const, text: body.answer }]
        : body.history
      draft = await proposeDraft({ words: body.words || body.answer, history, lists, today, vault, allowedKinds })
    }
  } catch (err) {
    const missingKey = err instanceof Error && /ANTHROPIC_API_KEY/.test(err.message)
    return NextResponse.json({ error: missingKey ? 'The assistant is not set up yet (its AI key is missing). Nothing was saved.' : 'The assistant could not read that just now. Nothing was saved. Try again.' }, { status: 502 })
  }

  if (draft.intent === 'question' && !body.previous) return respondWithAnswer(body.words || body.answer)

  if (draft.kind === 'library_document' && !body.has_file) {
    draft = { ...draft, question: 'Please attach the file to file in the Document Library.' }
  }

  let checked = checkDraft(draft, lists)
  // Role rules: a kind this person may not file never reaches Confirm.
  if (checked.status === 'ready') {
    const perm = canFileKind(role, checked.resolved.kind, checked.draft.fields)
    if (!perm.ok) checked = { status: 'unsupported', message: perm.reason }
  }
  const FILE_KINDS = ['library_document', 'participant_document']
  const needsFile = checked.status === 'ready' && FILE_KINDS.includes(checked.resolved.kind) && !body.has_file

  const response =
    checked.status === 'ready' && !needsFile
      ? { status: 'ready', draft: checked.draft, summary: checked.summary, kind_label: checked.resolved.kind }
      : checked.status === 'question' || needsFile
        ? {
            status: 'question',
            draft: checked.status === 'question' ? checked.draft : draft,
            question: checked.status === 'question' ? checked.question : 'Please attach the file first.',
            field: checked.status === 'question' ? checked.field : 'file',
            options: checked.status === 'question' ? checked.options.map((o: Named) => ({ id: o.id, name: o.name })) : [],
          }
        : { status: 'unsupported', message: checked.status === 'unsupported' ? checked.message : '' }

  await audit({ step: 'draft', ai_draft: draft, result: response.status, shown: 'summary' in response ? response.summary : null }).catch(() => undefined)
  return NextResponse.json(response)
}
