// VIZIONZ SANKOFA · Kupenda · answering a question (shared by the Kupenda
// screen and the admin home ask bar)
//
// Simple "how many" questions are answered straight from the records with no
// AI call, except where a role rule needs the scoped tools instead. Everything
// else goes through the tool loop with the role-filtered tools and Kupenda's
// prompt. All outbound text passes through the privacy filter (PiiVault).

import type { SupabaseClient } from '@supabase/supabase-js'
import { ask, type ConversationTurn } from '@/lib/intelligence/orchestrator'
import type { Citation } from '@/lib/intelligence/tools'
import type { PiiVault } from '@/lib/intelligence/pii'
import { parseCountQuestion, answerCountQuestion, type CountQuestion } from '@/lib/intelligence/counts'
import { buildKupendaPrompt } from './prompt'
import { scopedToCaseload, type Role } from './access'

export type SourceChip = { label: string; href: string }
export type KupendaAnswer = { answer: string; sources: SourceChip[]; answered_by: 'records' | 'ai'; tool_names: string[] }

/** May the no-AI count shortcut answer this? Donor counts are executive-only; case managers use the caseload-scoped tool. */
export function countShortcutAllowed(role: Role, cq: CountQuestion): boolean {
  if (scopedToCaseload(role)) return false
  if (cq.entity === 'donors' && role !== 'executive') return false
  return true
}

export function sourceChips(citations: Citation[]): SourceChip[] {
  const out: SourceChip[] = []
  for (const c of citations) {
    if (c.source_type === 'document') out.push({ label: (c.document_title ?? 'Document') + (c.source_ref ? ' (' + c.source_ref + ')' : ''), href: '/admin/documents' })
    else if (c.source_type === 'records') out.push({ label: c.record_label ?? 'Records', href: c.href ?? '/admin' })
    else if (c.source_type === 'participant' && c.participant_id) out.push({ label: c.participant_label ?? 'Client', href: '/admin/participants/' + c.participant_id })
    else if (c.source_type === 'donor' && c.donor_id) out.push({ label: c.donor_label ?? 'Donor', href: '/admin/donors/' + c.donor_id })
    else if (c.source_type === 'intake') out.push({ label: c.intake_label ?? 'Get Help request', href: '/admin/intakes' })
  }
  const seen = new Set<string>()
  return out.filter((s) => (seen.has(s.label) ? false : (seen.add(s.label), true))).slice(0, 12)
}

export async function answerQuestion(opts: {
  question: string
  history: ConversationTurn[]
  supabase: SupabaseClient
  role: Role
  userId: string
  vault: PiiVault
  today: string
  baaSigned: boolean
}): Promise<KupendaAnswer> {
  const cq = parseCountQuestion(opts.question)
  if (cq && countShortcutAllowed(opts.role, cq)) {
    try {
      const { answer } = await answerCountQuestion(opts.supabase, cq, { caseloadOnly: false })
      return {
        answer: answer.replace('Counted directly from VS records — no AI used.', 'Counted directly from the Vizionz Sankofa records.'),
        sources: [{ label: 'Counted from records', href: '/admin' }], answered_by: 'records', tool_names: [],
      }
    } catch {
      // fall through to the tool loop
    }
  }
  const result = await ask(opts.question, opts.history, {
    vault: opts.vault,
    toolContext: { supabase: opts.supabase, role: opts.role, baaSigned: opts.baaSigned, userId: opts.userId, today: opts.today },
    systemPrompt: buildKupendaPrompt({ role: opts.role, baaSigned: opts.baaSigned, today: opts.today }),
  })
  return { answer: result.answer, sources: sourceChips(result.citations), answered_by: 'ai', tool_names: result.tool_names }
}
