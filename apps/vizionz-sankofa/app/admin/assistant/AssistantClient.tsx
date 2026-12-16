'use client'

// VIZIONZ SANKOFA · Kupenda (admin assistant screen)
//
// Ask a question and Kupenda answers with its sources, or type or say what
// happened. The assistant shows a draft in plain words.
// Nothing is saved until "Confirm and save" is pressed. Anything unclear
// comes back as a short question. The microphone is the same browser speech
// recognition the Intelligence ask box uses.

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import Link from 'next/link'
import { explainSpeechError } from '@/lib/voice/wake'
import { confirmAssistantDraft } from '@/app/admin/actions/assistant'
import type { AssistantDraft, BooksLine } from '@/lib/assistant/draft'

type Option = { id: string; name: string }
type DraftResponse =
  | { status: 'ready'; draft: AssistantDraft; summary: string[]; kind_label: string }
  | { status: 'question'; draft: AssistantDraft; question: string; field: string; options: Option[] }
  | { status: 'unsupported'; message: string }
  | { status: 'answer'; answer: string; sources: { label: string; href: string }[] }
  | { error: string }

type Answered = { q: string; a: string; sources: { label: string; href: string }[] }

type Turn = { role: 'user' | 'assistant'; text: string }

type SpeechRecognitionLike = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onend: (() => void) | null
  onerror: ((e: { error: string }) => void) | null
  start: () => void
  stop: () => void
}

function recognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as Record<string, unknown>
  return (w.SpeechRecognition || w.webkitSpeechRecognition || null) as (new () => SpeechRecognitionLike) | null
}

const box: React.CSSProperties = { border: '1px solid #E3DFE8', borderRadius: 12, padding: 16, background: '#fff', marginBottom: 16 }
const big: React.CSSProperties = { fontSize: 18, padding: '12px 18px', borderRadius: 10, border: '1px solid #0A2548', cursor: 'pointer' }
const primary: React.CSSProperties = { ...big, background: '#0A2548', color: '#fff', fontWeight: 600 }
const quiet: React.CSSProperties = { ...big, background: '#fff', color: '#0A2548' }
const field: React.CSSProperties = { fontSize: 17, padding: 10, borderRadius: 8, border: '1px solid #CFC9D6', width: '100%', boxSizing: 'border-box' }

const FIELD_LABELS: Record<string, string> = {
  date: 'Date', memo: 'Memo', direction: 'Money in or out', payee: 'Paid to / received from', payment_method: 'Paid by',
  check_number: 'Check number', due_date: 'Due date', amount: 'Amount', description: 'Description', bill_number: 'Bill number',
  name: 'Name', payee_kind: 'Kind', client: 'Client', contact_method: 'How contact was made', content: 'Note',
  next_action: 'Next step', next_action_due: 'Next step due', first_name: 'First name', last_name: 'Last name',
  date_of_birth: 'Date of birth', phone_primary: 'Phone', email: 'Email', service_county: 'County', referral_source: 'Referred by',
  intake_notes: 'Notes', title: 'Title', due_on: 'Due', priority: 'Priority', notes: 'Notes', contact_kind: 'Kind',
  organization: 'Organization', phone: 'Phone', relationship_kind: 'Relationship', type: 'Type', subject_type: 'About',
  subject: 'Which one', timeline_kind: 'Kind', summary: 'Summary', details: 'Details', category: 'Category',
  program: 'Program', public_description: 'Description', who_we_serve: 'Who it serves', eligibility_criteria: 'Eligibility',
  duration_description: 'Length', start_date: 'Starts', end_date: 'Ends', meeting_schedule: 'Meets', capacity: 'Capacity',
  cohort_status: 'Cohort status', cohort: 'Cohort', enrolled_at: 'Enrolled on', enrollment_status: 'Enrollment status',
  service_type: 'Service', delivered_on: 'Date given', units: 'Units', outcome: 'Outcome', assessed_at: 'Assessed on',
  interval: 'Which assessment', housing: 'Housing (1-5)', family: 'Family (1-5)', employment: 'Employment (1-5)',
  mental_wellness: 'Mental wellness (1-5)', substance_recovery: 'Substance/recovery (1-5)', social_support: 'Social support (1-5)',
  doc_category: 'Document type', confidential: 'Confidential (yes/no)', donor_type: 'Donor type', donor: 'Donor',
  gift_date: 'Gift date', method: 'How given', designation: 'For', duties: 'Duties', qualifications: 'Qualifications',
  reports_to: 'Reports to', full_name: 'Full name', access_role: 'Role', job_description: 'Job description', handbook: 'Handbook',
  occurred_on: 'Date', checkin_method: 'How', attendees: 'Who attended', next_steps: 'Next steps', next_checkin_due: 'Next check-in',
  item: 'Checklist item', obr_status: 'Status', source: 'Where it is',
}
const HIDDEN = new Set(['payee_label', 'client_label', 'subject_label', 'payee_note', 'program_label', 'cohort_label',
  'service_type_label', 'donor_label', 'organization_label', 'job_description_label', 'handbook_label', 'item_label'])

export function AssistantClient() {
  const [sessionId, setSessionId] = useState('')
  const [words, setWords] = useState('')
  const [originalWords, setOriginalWords] = useState('')
  const [via, setVia] = useState<'text' | 'voice'>('text')
  const [history, setHistory] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<DraftResponse | null>(null)
  const [aiDraft, setAiDraft] = useState<AssistantDraft | null>(null)
  const [edit, setEdit] = useState<AssistantDraft | null>(null)
  const [editing, setEditing] = useState(false)
  const [answer, setAnswer] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [saved, setSaved] = useState<{ message: string; href: string; attachment: string | null } | null>(null)
  const [answers, setAnswers] = useState<Answered[]>([])
  const [listening, setListening] = useState(false)
  const [micMessage, setMicMessage] = useState<string | null>(null)
  const [micSupported, setMicSupported] = useState(false)
  const recRef = useRef<SpeechRecognitionLike | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    setSessionId(crypto.randomUUID())
    setMicSupported(recognitionCtor() !== null)
  }, [])

  const ask = useCallback(async (payload: Record<string, unknown>) => {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/assistant/draft', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sessionId, has_file: !!file, ...payload }),
      })
      const data = (await res.json()) as DraftResponse
      if (!res.ok || 'error' in data) {
        setError('error' in data ? data.error : 'Something went wrong. Nothing was saved.')
        return
      }
      if ('status' in data && data.status === 'answer') {
        setAnswers((prev) => [...prev, { q: String(payload.words ?? ''), a: data.answer, sources: data.sources ?? [] }].slice(-10))
        setResult(null)
        setWords('')
        return
      }
      setResult(data)
      if ('draft' in data) {
        setEdit(data.draft)
        if (!aiDraft || !payload.previous) setAiDraft(data.draft)
      }
      setEditing(false)
      setAnswer('')
    } catch {
      setError('Could not reach Kupenda. Check your connection. Nothing was saved.')
    } finally {
      setBusy(false)
    }
  }, [sessionId, file, aiDraft])

  function start(text: string, how: 'text' | 'voice') {
    const t = text.trim()
    if (!t || busy) return
    setSaved(null)
    setOriginalWords(t)
    setVia(how)
    setHistory([{ role: 'user', text: t }])
    setAiDraft(null)
    // Earlier questions and answers on this screen give follow-up questions their context.
    const qa = answers.slice(-4).flatMap((x) => [{ role: 'user' as const, text: x.q }, { role: 'assistant' as const, text: x.a }])
    void ask({ words: t, via: how, history: qa })
  }

  function answerQuestion(value: string) {
    const a = value.trim()
    if (!a || !result || !('draft' in result) || busy) return
    const fieldName = result.status === 'question' ? result.field : ''
    setHistory((h) => [...h, { role: 'assistant', text: result.status === 'question' ? result.question : '' }, { role: 'user', text: a }])
    void ask({ words: originalWords, via, history, previous: edit ?? result.draft, answer: a, answer_field: fieldName })
  }

  function toggleMic() {
    if (listening) { recRef.current?.stop(); return }
    const Ctor = recognitionCtor()
    if (!Ctor) { setMicMessage('This browser cannot listen. Please type instead.'); return }
    const r = new Ctor()
    r.lang = 'en-US'
    r.continuous = false
    r.interimResults = true
    let finalText = ''
    r.onresult = (e) => {
      let interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]
        if (res.isFinal) finalText += res[0].transcript
        else interim += res[0].transcript
      }
      setWords((finalText + interim).trim())
    }
    r.onerror = (e) => {
      setListening(false)
      if (e.error !== 'aborted') setMicMessage(explainSpeechError(e.error).replace(/your question/g, 'what happened'))
    }
    r.onend = () => {
      setListening(false)
      if (finalText.trim()) { setMicMessage('Check the words, then press "Send".'); }
    }
    recRef.current = r
    setListening(true)
    setMicMessage('Listening… ask or say what happened.')
    try { r.start() } catch { setListening(false); setMicMessage('The microphone did not start. Please type instead.') }
    setVia('voice')
  }

  async function confirm() {
    if (!edit || busy) return
    setBusy(true)
    setError(null)
    try {
      const fd = new FormData()
      fd.set('session_id', sessionId)
      fd.set('original_words', originalWords + (via === 'voice' ? ' (spoken)' : ''))
      fd.set('ai_draft', JSON.stringify(aiDraft))
      fd.set('draft', JSON.stringify(edit))
      if (file) fd.set('file', file)
      const r = await confirmAssistantDraft(fd)
      if (!r.ok) { setError(r.error); return }
      setSaved({ message: r.message, href: r.href, attachment: r.attachment })
      setResult(null)
      setEdit(null)
      setWords('')
      setFile(null)
      if (fileRef.current) fileRef.current.value = ''
      setSessionId(crypto.randomUUID())
    } catch {
      setError('It could not be saved. Please check the record list before trying again.')
    } finally {
      setBusy(false)
    }
  }

  function startOver() {
    setResult(null); setEdit(null); setAiDraft(null); setError(null); setAnswer(''); setHistory([])
    setSessionId(crypto.randomUUID())
  }

  function setField(k: string, v: string) {
    if (!edit) return
    setEdit({ ...edit, fields: { ...edit.fields, [k]: v } })
  }
  function setLine(i: number, k: keyof BooksLine, v: string) {
    if (!edit) return
    setEdit({ ...edit, lines: edit.lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)) })
  }

  const question = result && 'status' in result && result.status === 'question' ? result : null
  const ready = result && 'status' in result && result.status === 'ready' ? result : null

  return (
    <div style={{ maxWidth: 820 }}>
      <div style={box}>
        <label htmlFor="assistant-words" style={{ display: 'block', fontSize: 20, fontWeight: 600, marginBottom: 8 }}>Ask Kupenda, or tell it what happened</label>
        <p style={{ fontSize: 16, marginTop: 0 }}>
          Type it in your own words, or press the microphone and say it. Ask: “How many people did we serve in 2024?” Or tell it: “Paid $120 to Sample Office Supply for printer paper with check 1080.”
        </p>
        <textarea id="assistant-words" value={words} onChange={(e: ChangeEvent<HTMLTextAreaElement>) => { setWords(e.target.value); setVia('text') }}
          rows={3} style={{ ...field, fontSize: 19 }} placeholder="Ask a question or say what happened" />
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 12, alignItems: 'center' }}>
          <button type="button" style={primary} disabled={busy || !words.trim()} onClick={() => start(words, via)}>
            {busy ? 'Working…' : 'Send'}
          </button>
          {micSupported ? (
            <button type="button" style={quiet} onClick={toggleMic} aria-pressed={listening}>
              {listening ? 'Stop listening' : '🎤 Speak'}
            </button>
          ) : null}
          <label style={{ fontSize: 16 }}>
            Attach a file (optional){' '}
            <input ref={fileRef} type="file" accept="application/pdf,image/png,image/jpeg,image/heic,image/webp,.doc,.docx,.txt"
              onChange={(e: ChangeEvent<HTMLInputElement>) => setFile(e.target.files?.[0] ?? null)} />
          </label>
        </div>
        {micMessage ? <p role="status" style={{ fontSize: 15 }}>{micMessage}</p> : null}
        {file ? <p style={{ fontSize: 15 }}>Attached: {file.name}</p> : null}
      </div>

      {answers.length ? (
        <div aria-live="polite">
          {answers.map((x, i) => (
            <div key={i} style={{ ...box, background: '#F7F5FA' }}>
              <p style={{ fontSize: 15, color: '#4A4453', marginTop: 0 }}>You asked: {x.q}</p>
              <div style={{ fontSize: 18, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{x.a}</div>
              {x.sources.length ? (
                <p style={{ fontSize: 14, marginBottom: 0 }}>
                  Sources:{' '}
                  {x.sources.map((s, j) => (
                    <span key={j}>{j ? ' · ' : ''}<Link href={s.href}>[{j + 1}] {s.label}</Link></span>
                  ))}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {error ? <p role="alert" style={{ ...box, background: '#FDEEEE', borderColor: '#E7B4B4', fontSize: 17 }}>{error}</p> : null}

      {saved ? (
        <div role="status" style={{ ...box, background: '#EEF8F0', borderColor: '#B7DFC0', fontSize: 18 }}>
          <p style={{ marginTop: 0 }}>{saved.message}</p>
          {saved.attachment ? <p>{saved.attachment}</p> : null}
          <Link href={saved.href}>Open the saved record</Link>
        </div>
      ) : null}

      {question ? (
        <div style={box}>
          <p style={{ fontSize: 20, fontWeight: 600, marginTop: 0 }}>{question.question}</p>
          {question.options.length ? (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
              {question.options.map((o) => (
                <button key={o.id} type="button" style={quiet} disabled={busy} onClick={() => answerQuestion(o.id)}>{o.name}</button>
              ))}
            </div>
          ) : null}
          {question.field !== 'file' ? (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <input value={answer} onChange={(e: ChangeEvent<HTMLInputElement>) => setAnswer(e.target.value)} style={{ ...field, flex: '1 1 260px', width: 'auto' }}
                aria-label="Your answer" placeholder="Type your answer"
                onKeyDown={(e) => { if (e.key === 'Enter') answerQuestion(answer) }} />
              <button type="button" style={primary} disabled={busy || !answer.trim()} onClick={() => answerQuestion(answer)}>Answer</button>
            </div>
          ) : (
            <p style={{ fontSize: 16 }}>Attach the file above, then answer:</p>
          )}
          {question.field === 'file' ? (
            <button type="button" style={primary} disabled={busy || !file} onClick={() => answerQuestion('The file is attached.')}>The file is attached</button>
          ) : null}
          <p style={{ marginBottom: 0 }}><button type="button" style={{ ...quiet, fontSize: 15, padding: '8px 12px' }} onClick={startOver}>Start over</button></p>
        </div>
      ) : null}

      {ready && edit ? (
        <div style={box}>
          <p style={{ fontSize: 20, fontWeight: 600, marginTop: 0 }}>Here is the draft. Nothing is saved yet.</p>
          {!editing ? (
            <ul style={{ fontSize: 18, lineHeight: 1.5 }}>
              {ready.summary.map((s, i) => <li key={i}>{s}</li>)}
              {file ? <li>Attached file: {file.name}</li> : null}
            </ul>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {Object.entries(edit.fields).filter(([k]) => !HIDDEN.has(k)).map(([k, v]) => (
                <label key={k} style={{ fontSize: 16 }}>{FIELD_LABELS[k] ?? k.replace(/_/g, ' ')}
                  <input value={v} onChange={(e: ChangeEvent<HTMLInputElement>) => setField(k, e.target.value)} style={field} />
                </label>
              ))}
              {edit.lines.map((l, i) => (
                <fieldset key={i} style={{ border: '1px solid #E3DFE8', borderRadius: 8 }}>
                  <legend>Line {i + 1}</legend>
                  {(['account', 'fund', 'debit', 'credit', 'expense_class', 'budget_line'] as (keyof BooksLine)[]).map((k) => (
                    <label key={k} style={{ fontSize: 15, display: 'block', marginBottom: 6 }}>{k.replace(/_/g, ' ')}
                      <input value={l[k] ?? ''} onChange={(e: ChangeEvent<HTMLInputElement>) => setLine(i, k, e.target.value)} style={field} />
                    </label>
                  ))}
                </fieldset>
              ))}
              <button type="button" style={primary} disabled={busy}
                onClick={() => { setHistory((h) => [...h, { role: 'user', text: 'Edited the draft.' }]); void recheck(edit) }}>
                Check my changes
              </button>
            </div>
          )}
          {edit.unsure.length ? (
            <div style={{ background: '#FFF7E6', border: '1px solid #F0D9A6', borderRadius: 8, padding: 10, fontSize: 16 }}>
              <strong>Please check:</strong>
              <ul>{edit.unsure.map((u, i) => <li key={i}>{u}</li>)}</ul>
            </div>
          ) : null}
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 14 }}>
            {!editing ? <button type="button" style={primary} disabled={busy} onClick={confirm}>{busy ? 'Saving…' : 'Confirm and save'}</button> : null}
            {!editing ? <button type="button" style={quiet} disabled={busy} onClick={() => setEditing(true)}>Edit</button> : null}
            <button type="button" style={quiet} disabled={busy} onClick={startOver}>Cancel</button>
          </div>
        </div>
      ) : null}

      {result && 'status' in result && result.status === 'unsupported' ? (
        <p style={box}>{result.message}</p>
      ) : null}
    </div>
  )

  async function recheck(d: AssistantDraft) {
    // An edit is checked again on the server without asking the AI to rewrite it.
    await ask({ words: originalWords, via, history, previous: d, answer: 'Edited the draft.', answer_field: 'recheck' })
  }
}
