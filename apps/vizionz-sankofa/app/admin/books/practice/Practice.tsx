'use client'

// Books practice: the Books screens on made-up sample data, with a guided
// coach that points at what to click and says why. Nothing here reads or
// writes the real books; progress is kept only in this browser.

import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { CATEGORY_LABELS, CLASSIFICATION_LABELS, categoriesFor, type PersonalClassification } from '@/lib/finance/banking'
import { STATUS_LABELS, FUNCTIONAL_CLASSES } from '@/lib/finance/ledger'
import {
  ACCOUNTS, BUDGET_LINES, CHECKS, FUNDS, LESSONS, PAYEES, PEOPLE, PRACTICE_MONTH_LABEL, SAMPLE_FILE, SAMPLE_SENTENCE, STATEMENT_ENDING_CENTS, OPENING_CENTS,
  accountById, bookBalance, closeBlockers, entryById, entryTotal, initialState, lineById, lineCleared, money, monthLines, monthProblems,
  openPersonal, reconDifference, reduce, type Action, type PEntry, type PState, type Step, type Who,
} from '@/lib/finance/practice'

const KEY = 'vizionz-sankofa-books-practice-v1'
const PURPLE = '#5B2C8F'
const GOLD = '#F2B705'

/** Marks an element the coach can point at. */
const tour = (id: string) => ({ 'data-practice': id })

// Bigger than the real screens on purpose: easier to read and to tap.
const box: CSSProperties = { background: '#fff', border: '1px solid #E7E2EE', borderRadius: 14, padding: 20, marginBottom: 20 }
const th: CSSProperties = { textAlign: 'left', fontSize: 15, color: '#4A4356', fontWeight: 700, padding: '10px 10px', borderBottom: '2px solid #E7E2EE', whiteSpace: 'nowrap' }
const td: CSSProperties = { padding: '12px 10px', borderBottom: '1px solid #F2EFF6', fontSize: 17, verticalAlign: 'top' }
const num: CSSProperties = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }
const field: CSSProperties = { border: '2px solid #B9B0C8', borderRadius: 10, padding: '10px 12px', fontSize: 18, width: '100%', boxSizing: 'border-box', background: '#fff', minHeight: 50 }
const label: CSSProperties = { display: 'grid', gap: 6, fontSize: 17, fontWeight: 600, color: '#2B2433' }
const btn: CSSProperties = { background: PURPLE, color: '#fff', border: 0, borderRadius: 10, padding: '12px 20px', fontSize: 18, fontWeight: 600, cursor: 'pointer', minHeight: 50 }
const quietBtn: CSSProperties = { ...btn, background: '#fff', color: PURPLE, border: '2px solid ' + PURPLE }
const dangerBtn: CSSProperties = { ...btn, background: '#9B1C1C' }
const linkBtn: CSSProperties = { background: 'none', border: 0, padding: '6px 2px', color: PURPLE, textDecoration: 'underline', fontSize: 18, cursor: 'pointer', fontWeight: 600, minHeight: 44 }
const h2: CSSProperties = { marginTop: 0, fontSize: 22 }
const scroll: CSSProperties = { overflowX: 'auto', WebkitOverflowScrolling: 'touch' }

type Saved = { state: PState; lessonId: string | null; step: number; finished: string[] }

export function BooksPractice() {
  const [s, dispatch] = useReducer(reduce, undefined, initialState)
  const [lessonId, setLessonId] = useState<string | null>(null)
  const [step, setStep] = useState(0)
  const [finished, setFinished] = useState<string[]>([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY)
      if (raw) {
        const v = JSON.parse(raw) as Saved
        if (v?.state?.lines) { dispatch({ t: 'load', state: { ...initialState(), ...v.state } }); setLessonId(v.lessonId); setStep(v.step ?? 0); setFinished(v.finished ?? []) }
      }
    } catch { /* start fresh */ }
    setLoaded(true)
  }, [])
  useEffect(() => {
    if (!loaded) return
    try { localStorage.setItem(KEY, JSON.stringify({ state: s, lessonId, step, finished } satisfies Saved)) } catch { /* private mode */ }
  }, [loaded, s, lessonId, step, finished])

  const lesson = LESSONS.find((l) => l.id === lessonId) ?? null
  const cur: Step | null = lesson ? lesson.steps[Math.min(step, lesson.steps.length - 1)] : null

  const startLesson = (id: string) => {
    const l = LESSONS.find((x) => x.id === id)!
    dispatch({ t: 'load', state: l.start(s) })
    setLessonId(id); setStep(0)
    window.scrollTo({ top: 0 })
  }
  const leave = () => { setLessonId(null); setStep(0); dispatch({ t: 'go', screen: 'lessons' }) }
  const next = useCallback(() => {
    if (!lesson) return
    if (step + 1 >= lesson.steps.length) {
      setFinished((f) => (f.includes(lesson.id) ? f : [...f, lesson.id]))
      setLessonId(null); setStep(0); dispatch({ t: 'go', screen: 'lessons' })
      return
    }
    setStep(step + 1)
  }, [lesson, step])

  // Move on by itself once the learner has done what the step asked.
  const isDone = !!(cur?.done && cur.done(s))
  useEffect(() => {
    if (!isDone) return
    const t = setTimeout(next, 650)
    return () => clearTimeout(t)
  }, [isDone, next])

  const go = (a: Action) => dispatch(a)
  const startOver = () => { if (window.confirm('Start over with fresh sample data? Your lesson check marks will be cleared.')) { dispatch({ t: 'reset' }); setFinished([]); setLessonId(null); setStep(0) } }

  return (
    <div style={{ fontSize: 18, lineHeight: 1.5, color: '#1F1A26', paddingBottom: lesson ? '48vh' : 40 }}>
      <div role="note" style={{ ...box, background: '#FFF8E1', borderColor: '#F1D27A', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
        <span><strong>Practice copy.</strong> Made-up sample data. Nothing you do here changes the real books.</span>
        <span style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" style={quietBtn} onClick={leave}>All lessons</button>
          <button type="button" style={quietBtn} onClick={startOver}>Start over</button>
        </span>
      </div>

      {s.screen === 'lessons' ? <LessonList finished={finished} onStart={startLesson} /> : (
        <>
          <WhoSwitch who={s.who} onChange={(w) => go({ t: 'who', who: w })} />
          <Shell s={s} go={go}>
            <ScreenView s={s} go={go} />
          </Shell>
        </>
      )}

      {lesson && cur ? (
        <Coach lessonIndex={LESSONS.indexOf(lesson)} lessonTitle={lesson.title} step={cur} index={step} total={lesson.steps.length} done={isDone}
          onNext={next} onBack={() => setStep(Math.max(0, step - 1))} onLeave={leave}
          onShow={cur.auto ? () => cur.auto!.forEach((a) => dispatch(a)) : undefined} />
      ) : null}
    </div>
  )
}

function LessonList({ finished, onStart }: { finished: string[]; onStart: (id: string) => void }) {
  return (
    <div>
      <h1 style={{ fontSize: 34, margin: '8px 0 6px', fontFamily: '"DM Serif Display", Georgia, serif' }}>Books practice</h1>
      <p style={{ fontSize: 19, maxWidth: 760 }}>Short lessons, one job each. A yellow box points at what to click and says why. You can press <strong>Show me</strong> on any step and it will do that step for you.</p>
      <p style={{ fontSize: 17, color: '#4A4356' }}>{finished.length} of {LESSONS.length} lessons done.</p>
      <ol style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
        {LESSONS.map((l, i) => {
          const done = finished.includes(l.id)
          const who = l.who === 'both' ? 'Carly and Khadijah' : PEOPLE[l.who].name
          return (
            <li key={l.id} style={{ ...box, marginBottom: 0, display: 'flex', flexDirection: 'column', gap: 8, borderColor: done ? '#9FD3AE' : '#E7E2EE' }}>
              <div style={{ fontSize: 15, color: '#4A4356', fontWeight: 600 }}>Lesson {i + 1} · {who} · about {l.minutes} min</div>
              <div style={{ fontSize: 22, fontWeight: 700 }}>{done ? '✓ ' : ''}{l.title}</div>
              <div style={{ fontSize: 17, flexGrow: 1 }}>{l.summary}</div>
              <button type="button" style={done ? quietBtn : btn} onClick={() => onStart(l.id)} {...tour('start-' + l.id)}>{done ? 'Do it again' : 'Start lesson'}</button>
            </li>)
        })}
      </ol>
    </div>
  )
}

function WhoSwitch({ who, onChange }: { who: Who; onChange: (w: Who) => void }) {
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
      <span style={{ fontSize: 17 }}>Practice as:</span>
      {(['carly', 'khadijah'] as Who[]).map((w) => (
        <button key={w} type="button" aria-pressed={who === w} onClick={() => onChange(w)} {...tour('who-' + w)}
          style={who === w ? btn : quietBtn}>Practice as {PEOPLE[w].name}</button>))}
    </div>
  )
}

function Shell({ s, go, children }: { s: PState; go: (a: Action) => void; children: ReactNode }) {
  const nav: [string, PState['screen'], string][] = [
    ['Overview', 'overview', 'nav-overview'], ['Banking', 'banking', 'nav-banking'], ['Landlords & vendors', 'payees', 'nav-payees'],
    ['Months', 'periods', 'nav-periods'], ['Reports', 'reports', 'nav-reports'], ['Tell the assistant', 'assistant', 'nav-assistant'],
  ]
  const title: Record<PState['screen'], string> = {
    lessons: 'Books practice', overview: 'Books', banking: 'Banking', month: 'Practice checking · ' + PRACTICE_MONTH_LABEL,
    line: 'Bank line', entry: 'Journal entry', payees: 'Landlords & vendors', payee: 'Payee folder', periods: 'Months', reports: 'Reports', assistant: 'Tell the assistant',
  }
  const open = openPersonal(s)
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 16, flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: 32, fontWeight: 600, margin: '8px 0 4px', fontFamily: '"DM Serif Display", Georgia, serif' }}>{title[s.screen]}</h1>
        <span style={{ fontSize: 17 }} {...tour('role')}>Your finance role: <strong>{PEOPLE[s.who].role}</strong> ({PEOPLE[s.who].name})</span>
      </div>
      <nav aria-label="Books menu" {...tour('nav')} style={{ display: 'flex', gap: 6, margin: '8px 0 18px', flexWrap: 'wrap' }}>
        {nav.map(([label, screen, id]) => (
          <button key={id} type="button" style={{ ...linkBtn, padding: '8px 10px', fontWeight: s.screen === screen ? 800 : 600 }} onClick={() => go({ t: 'go', screen })} {...tour(id)}>{label}</button>))}
      </nav>
      {open ? (
        <p role="note" {...tour('officer-banner')} style={{ ...box, background: '#FFF4E5', borderColor: '#F3C98B' }}>
          {open} personal-account transfer(s) need attention. <button type="button" style={linkBtn} onClick={() => go({ t: 'go', screen: 'month' })}>Review</button>
        </p>) : null}
      {s.msg ? <p role="status" {...tour('msg')} style={{ ...box, background: '#EEF8F0', borderColor: '#B7DFC0' }}>{s.msg}</p> : null}
      {s.error ? <p role="alert" style={{ ...box, background: '#FDEEEE', borderColor: '#F2C1C1' }}>{s.error}</p> : null}
      {children}
    </div>
  )
}

function ScreenView({ s, go }: { s: PState; go: (a: Action) => void }) {
  switch (s.screen) {
    case 'overview': return <Overview s={s} go={go} />
    case 'banking': return <Banking s={s} go={go} />
    case 'month': return <Month s={s} go={go} />
    case 'line': return <Line s={s} go={go} />
    case 'entry': return <Entry s={s} go={go} />
    case 'payees': return <Payees go={go} />
    case 'payee': return <Payee s={s} go={go} />
    case 'periods': return <Periods s={s} go={go} />
    case 'reports': return <Reports s={s} go={go} />
    case 'assistant': return <Assistant s={s} go={go} />
    default: return null
  }
}

function EntryTable({ rows, empty, go }: { rows: PEntry[]; empty: string; go: (a: Action) => void }) {
  if (rows.length === 0) return <p style={{ color: '#4A4356' }}>{empty}</p>
  return (
    <div style={scroll}><table style={{ width: '100%', borderCollapse: 'collapse' }}>
      <thead><tr><th style={th}>#</th><th style={th}>Date</th><th style={th}>Memo</th><th style={th}>Status</th><th style={{ ...th, textAlign: 'right' }}>Amount</th></tr></thead>
      <tbody>{rows.map((e) => (
        <tr key={e.id}>
          <td style={td}><button type="button" style={linkBtn} onClick={() => go({ t: 'go', screen: 'entry', entryId: e.id })} {...tour('entry-' + e.number)}>{e.number}</button></td>
          <td style={td}>{e.date}</td>
          <td style={td}>{e.memo}{e.status === 'rejected' && e.note ? <div style={{ color: '#9B1C1C', fontSize: 16 }}>Sent back: {e.note}</div> : null}</td>
          <td style={td}>{e.status === 'rejected' ? 'Sent back' : STATUS_LABELS[e.status]}</td>
          <td style={num}>{money(entryTotal(e))}</td>
        </tr>))}</tbody>
    </table></div>)
}

function Overview({ s, go }: { s: PState; go: (a: Action) => void }) {
  const sorted = [...s.entries].sort((a, b) => b.number - a.number)
  const waiting = sorted.filter((e) => e.status === 'pending_approval')
  const forMe = s.who === 'khadijah' ? waiting.filter((e) => e.enteredBy !== 'khadijah') : []
  const mine = sorted.filter((e) => (e.status === 'draft' || e.status === 'rejected') && e.enteredBy === s.who)
  return (
    <>
      {s.who === 'khadijah' ? <section style={box} {...tour('for-me')}><h2 style={h2}>Waiting for your approval ({forMe.length})</h2><EntryTable rows={forMe} empty="Nothing is waiting for you." go={go} /></section> : null}
      {s.who === 'carly' ? <section style={box}><h2 style={h2}>Your drafts and entries sent back ({mine.length})</h2><EntryTable rows={mine} empty="No drafts." go={go} /></section> : null}
      <section style={box} {...tour('all-waiting')}><h2 style={h2}>All waiting for approval ({waiting.length})</h2><EntryTable rows={waiting} empty="Nothing is waiting." go={go} /></section>
      <section style={box}><h2 style={h2}>Recent entries</h2><EntryTable rows={sorted.slice(0, 10)} empty="No entries yet." go={go} /></section>
    </>
  )
}

function Banking({ s, go }: { s: PState; go: (a: Action) => void }) {
  const lines = monthLines(s)
  const f = s.importForm
  return (
    <>
      <section style={box}>
        <p style={{ marginTop: 0 }}>Each month: bring in every account, code each bank line, get the entries approved, then balance the account and have an approver sign off. A month cannot close until all of that is done.</p>
      </section>
      <section style={box}>
        <div style={scroll}><table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Account</th><th style={{ ...th, textAlign: 'right' }}>Lines on file</th><th style={th}>Latest line</th><th style={th}>Last signed balance</th><th style={th}></th></tr></thead>
          <tbody><tr>
            <td style={td}>Practice checking (ending 4321)</td><td style={num}>{lines.length}</td><td style={td}>{lines[lines.length - 1]?.date ?? 'none'}</td>
            <td style={td}>{s.recon.status === 'signed_off' ? '2026-11' : '2026-10'}</td>
            <td style={td}><button type="button" style={linkBtn} onClick={() => go({ t: 'go', screen: 'month' })} {...tour('open-month')}>Open month</button></td>
          </tr></tbody>
        </table></div>
      </section>
      <section style={{ ...box, display: 'grid', gap: 14, maxWidth: 640 }} {...tour('import-form')}>
        <h2 style={{ ...h2, marginBottom: 0 }}>Import a bank file</h2>
        <label style={label}>Account
          <select style={field} value={f.accountId} onChange={(e) => go({ t: 'importField', field: 'accountId', value: e.target.value })} {...tour('import-account')}>
            <option value="" disabled>Choose</option><option value="cash">Practice checking (ending 4321)</option></select></label>
        <label style={label}>File type
          <select style={field} value={f.format} onChange={(e) => go({ t: 'importField', field: 'format', value: e.target.value })} {...tour('import-format')}>
            <option value="" disabled>Choose</option><option value="generic_csv">Bank CSV with a header row (Date, Description, Amount)</option></select></label>
        <div style={label}>File
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <button type="button" style={quietBtn} onClick={() => go({ t: 'importField', field: 'file', value: SAMPLE_FILE.name })} {...tour('import-file')}>Choose the sample file</button>
            <span style={{ fontWeight: 400 }}>{f.file || 'No file chosen'}</span>
          </div></div>
        <p style={{ fontSize: 16, color: '#4A4356', margin: 0 }}>Lines already on file are skipped, so overlapping downloads are safe. Lines cannot be added to a closed or signed-off month.</p>
        <div><button type="button" style={btn} onClick={() => go({ t: 'import' })} {...tour('import-button')}>Import</button></div>
      </section>
    </>
  )
}

function Month({ s, go }: { s: PState; go: (a: Action) => void }) {
  const lines = monthLines(s)
  const inflow = lines.filter((l) => l.amountCents > 0).reduce((t, l) => t + l.amountCents, 0)
  const outflow = lines.filter((l) => l.amountCents < 0).reduce((t, l) => t + l.amountCents, 0)
  const uncoded = lines.filter((l) => !lineCleared(s, l)).length
  const support = (l: (typeof lines)[number]) => {
    if (l.amountCents > 0) return ''
    if (l.personal) return l.personal.receipt ? 'receipt ✓' : 'no receipt'
    const e = entryById(s, l.entryId)
    const payee = e?.lines.some((x) => x.payeeId) || l.description.includes('FEE')
    const receipt = !!(e?.receipt || l.receipt) || l.description.includes('FEE')
    return (payee ? 'payee ✓' : 'no payee') + ' · ' + (receipt ? 'receipt ✓' : 'no receipt')
  }
  const unsupported = lines.filter((l) => l.amountCents < 0 && support(l).includes('no ')).length
  const r = s.recon
  return (
    <>
      <section style={box}>
        <p style={{ marginTop: 0 }} {...tour('month-summary')}>{lines.length} lines · in {money(inflow)} · out {money(-outflow)} · <strong>{uncoded}</strong> not coded to a posted entry · <strong>{unsupported}</strong> payments missing a payee or receipt</p>
        <div style={scroll}><table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Date</th><th style={th}>Description</th><th style={{ ...th, textAlign: 'right' }}>Amount</th><th style={th}>Coded as</th><th style={th}>Entry</th><th style={th}>Support</th><th style={th}></th></tr></thead>
          <tbody>{lines.map((l) => {
            const e = entryById(s, l.entryId)
            return (
              <tr key={l.id}>
                <td style={td}>{l.date}</td>
                <td style={td}>{l.description}{l.checkNumber ? ' ' + l.checkNumber : ''}{l.personal ? ' · personal transfer (' + l.personal.classification.replace(/_/g, ' ') + ')' : ''}</td>
                <td style={num}>{money(l.amountCents)}</td>
                <td style={td}>{l.personal ? 'Personal-account transfer' : e?.category ? CATEGORY_LABELS[e.category].split(' (')[0] : 'Not coded'}</td>
                <td style={td}>{e ? <button type="button" style={linkBtn} onClick={() => go({ t: 'go', screen: 'entry', entryId: e.id })}>#{e.number}{e.status === 'posted' ? '' : ' (' + (e.status === 'rejected' ? 'sent back' : STATUS_LABELS[e.status].toLowerCase()) + ')'}</button> : ''}</td>
                <td style={td}>{support(l)}</td>
                <td style={td}><button type="button" style={linkBtn} onClick={() => go({ t: 'go', screen: 'line', lineId: l.id })} {...tour('open-' + l.id)}>Open</button></td>
              </tr>)
          })}</tbody>
        </table></div>
        {lines.length === 0 ? <p style={{ color: '#4A4356' }}>No bank lines imported for this month.</p> : null}
      </section>

      <section style={{ ...box, background: '#FAFAFC' }} {...tour('statement')}>
        <h2 style={h2}>The bank statement (sample)</h2>
        <p style={{ margin: 0 }}>Practice checking, ending 4321 · {PRACTICE_MONTH_LABEL}</p>
        <p style={{ margin: 0 }}>Beginning balance: <strong>{money(OPENING_CENTS)}</strong> · Ending balance: <strong>{money(STATEMENT_ENDING_CENTS)}</strong></p>
      </section>

      <section style={box}>
        <h2 style={h2}>Bank balance check (reconciliation)</h2>
        {r.status !== 'none' ? (
          <div {...tour('recon-result')}>
            <p style={{ marginTop: 0 }}>Status: <strong>{r.status === 'signed_off' ? 'signed off and locked' : 'prepared'}</strong>{r.preparedBy ? ' · prepared by ' + PEOPLE[r.preparedBy].name : ''}</p>
            <div style={scroll}><table style={{ borderCollapse: 'collapse' }}><tbody>
              <tr><td style={td}>Statement ending balance</td><td style={num}>{money(r.endingCents ?? 0)}</td></tr>
              <tr><td style={td}>Book balance</td><td style={num}>{money(bookBalance(s))}</td></tr>
              <tr><td style={td}><strong>Difference</strong></td><td style={{ ...num, color: reconDifference(s) === 0 ? '#1E6B35' : '#9B1C1C' }}><strong>{money(reconDifference(s))}</strong></td></tr>
            </tbody></table></div>
            {r.problems.length ? <ul>{r.problems.map((p) => <li key={p}>{p}</li>)}</ul> : null}
          </div>) : <p>Not started.</p>}
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 12, alignItems: 'end' }}>
          {s.who === 'carly' && r.status !== 'signed_off' ? (
            <>
              <label style={{ ...label, width: 240 }}>Statement ending balance
                <input style={field} inputMode="decimal" value={r.input} onChange={(e) => go({ t: 'reconInput', value: e.target.value })} placeholder="0.00" {...tour('recon-ending')} /></label>
              <button type="button" style={btn} onClick={() => go({ t: 'prepareRecon' })} {...tour('recon-prepare')}>{r.status === 'none' ? 'Prepare' : 'Recalculate'}</button>
            </>) : null}
          {s.who === 'khadijah' && r.status === 'prepared' ? <button type="button" style={btn} onClick={() => go({ t: 'signOff' })} {...tour('recon-signoff')}>Sign off and lock</button> : null}
          {s.who === 'khadijah' && r.status === 'none' ? <p style={{ margin: 0 }}>Carly prepares the balance check first. Then you sign it off.</p> : null}
        </div>
      </section>
    </>
  )
}

function Line({ s, go }: { s: PState; go: (a: Action) => void }) {
  const l = lineById(s, s.lineId)
  if (!l) return <p style={box}>Choose a bank line from the month.</p>
  const e = entryById(s, l.entryId)
  const c = s.code
  const out = l.amountCents < 0
  const free = !e && !l.personal
  const accounts = ACCOUNTS.filter((a) => a.kind !== 'cash' && a.kind !== 'asset' && (out ? a.kind === 'expense' : a.kind === 'revenue'))
  const set = (field: keyof PState['code']) => (ev: { target: { value: string } }) => go({ t: 'codeField', field, value: ev.target.value })
  const pclasses = Object.keys(CLASSIFICATION_LABELS).filter((k) => k !== 'unclassified') as PersonalClassification[]
  return (
    <>
      <section style={box}>
        <p style={{ margin: 0, fontSize: 19 }}><strong>Practice checking</strong> · {l.date} · {l.description}{l.checkNumber ? ' ' + l.checkNumber : ''} · <strong>{money(l.amountCents)}</strong></p>
        <p style={{ marginBottom: 0 }}><button type="button" style={linkBtn} onClick={() => go({ t: 'go', screen: 'month' })}>Back to the month</button></p>
      </section>

      {e ? <section style={box}><p style={{ margin: 0 }}>Coded in <button type="button" style={linkBtn} onClick={() => go({ t: 'go', screen: 'entry', entryId: e.id })}>entry #{e.number}</button> ({e.status === 'rejected' ? 'sent back' : STATUS_LABELS[e.status].toLowerCase()}).</p></section> : null}

      {free ? (
        <section style={box}>
          <h2 style={h2}>Code this line</h2>
          <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
            <label style={label}>What is it?
              <select style={field} value={c.category} onChange={set('category')} {...tour('code-category')}>
                <option value="" disabled>Choose</option>
                {categoriesFor(l.amountCents).filter((x) => x !== 'personal_transfer' && x !== 'unknown_destination_transfer').map((x) => <option key={x} value={x}>{CATEGORY_LABELS[x]}</option>)}</select></label>
            <label style={label}>{out ? 'Paid for (account)' : 'Received for (account)'}
              <select style={field} value={c.accountId} onChange={set('accountId')} {...tour('code-account')}>
                <option value=""></option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label>
            <label style={label}>Fund
              <select style={field} value={c.fundId} onChange={set('fundId')} {...tour('code-fund')}>
                <option value=""></option>{FUNDS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
            <label style={label}>Amount
              <input style={field} value={c.amount} onChange={set('amount')} inputMode="decimal" {...tour('code-amount')} /></label>
            {out ? (
              <>
                <label style={label}>Expense class
                  <select style={field} value={c.cls} onChange={set('cls')} {...tour('code-class')}>
                    <option value=""></option>{FUNCTIONAL_CLASSES.map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
                <label style={label}>Grant budget line
                  <select style={field} value={c.budgetId} onChange={set('budgetId')} {...tour('code-budget')}>
                    <option value="">None</option>{BUDGET_LINES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
                <label style={label}>Payee
                  <select style={field} value={c.payeeId} onChange={set('payeeId')} {...tour('code-payee')}>
                    <option value="">Unknown</option>{PAYEES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
              </>) : null}
          </div>
          <p style={{ fontSize: 16, color: '#4A4356' }}>The bank side is added for you. This creates a draft entry that you submit for approval. Leave the payee as Unknown if it is not known.</p>
          <button type="button" style={btn} onClick={() => go({ t: 'createDraft' })} {...tour('create-draft')}>Create draft entry</button>
        </section>) : null}

      {out && (free || l.personal) ? (
        <section style={box}>
          <h2 style={h2}>Personal-account transfer</h2>
          {!l.personal ? (
            <button type="button" style={quietBtn} onClick={() => go({ t: 'flagPersonal' })} {...tour('flag-personal')}>Flag as personal transfer</button>
          ) : (
            <div style={{ display: 'grid', gap: 14, maxWidth: 620 }}>
              <p style={{ margin: 0 }}>Classified as <strong>{CLASSIFICATION_LABELS[l.personal.classification]}</strong>{l.personal.purpose ? ' · ' + l.personal.purpose : ''}</p>
              <label style={label}>Classification
                <select style={field} value={s.personalForm.classification} onChange={(ev) => go({ t: 'personalField', field: 'classification', value: ev.target.value })} {...tour('personal-class')}>
                  <option value="" disabled>Choose</option>{pclasses.map((x) => <option key={x} value={x}>{CLASSIFICATION_LABELS[x]}</option>)}</select></label>
              <label style={label}>Written purpose
                <input style={field} value={s.personalForm.purpose} onChange={(ev) => go({ t: 'personalField', field: 'purpose', value: ev.target.value })} {...tour('personal-purpose')} /></label>
              <div><button type="button" style={btn} onClick={() => go({ t: 'savePersonal' })} {...tour('personal-save')}>Save classification</button></div>
              <h3 style={{ fontSize: 19, marginBottom: 0 }}>Receipts for this transfer</h3>
              <p style={{ margin: 0 }}>{l.personal.receipt ? l.personal.receipt + ' (receipt)' : 'None attached.'}</p>
              {!l.personal.receipt ? <div><button type="button" style={quietBtn} onClick={() => go({ t: 'attachReceipt', to: 'personal' })} {...tour('personal-receipt')}>Attach the sample receipt</button></div> : null}
            </div>)}
        </section>) : null}
    </>
  )
}

function Entry({ s, go }: { s: PState; go: (a: Action) => void }) {
  const e = entryById(s, s.entryId)
  if (!e) return <p style={box}>Choose an entry from the overview.</p>
  const fund = (id: string) => FUNDS.find((f) => f.id === id)?.name ?? ''
  const mineToFix = (e.status === 'draft' || e.status === 'rejected') && e.enteredBy === s.who
  const canApprove = e.status === 'pending_approval' && s.who === 'khadijah' && e.enteredBy !== 'khadijah'
  const dr = e.lines.reduce((t, l) => t + l.debit, 0)
  const cr = e.lines.reduce((t, l) => t + l.credit, 0)
  return (
    <>
      <section style={box}>
        <p style={{ margin: 0, fontSize: 19 }}><strong>Entry #{e.number}</strong> · {e.date} · {e.memo}</p>
        <p style={{ marginBottom: 0 }}>Status: <strong>{e.status === 'rejected' ? 'Sent back' : STATUS_LABELS[e.status]}</strong> · entered by {PEOPLE[e.enteredBy].name}</p>
        {e.status === 'rejected' && e.note ? <p style={{ color: '#9B1C1C', marginBottom: 0 }}>Note from the approver: {e.note}</p> : null}
      </section>
      <section style={box} {...tour('entry-lines')}>
        <div style={scroll}><table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Account</th><th style={th}>Fund</th><th style={th}>Class</th><th style={th}>Budget line</th><th style={{ ...th, textAlign: 'right' }}>Debit</th><th style={{ ...th, textAlign: 'right' }}>Credit</th></tr></thead>
          <tbody>
            {e.lines.map((l, i) => {
              const a = accountById(l.accountId)
              return <tr key={i}><td style={td}>{a?.code} · {a?.name}</td><td style={td}>{fund(l.fundId)}</td><td style={td}>{l.cls ?? ''}</td>
                <td style={td}>{BUDGET_LINES.find((b) => b.id === l.budgetId)?.label ?? ''}</td>
                <td style={num}>{l.debit ? money(l.debit) : ''}</td><td style={num}>{l.credit ? money(l.credit) : ''}</td></tr>
            })}
            <tr><td style={td} colSpan={4}><strong>Totals</strong></td><td style={num}><strong>{money(dr)}</strong></td><td style={num}><strong>{money(cr)}</strong></td></tr>
          </tbody>
        </table></div>
      </section>
      <section style={box} {...tour('entry-docs')}>
        <h2 style={h2}>Support documents</h2>
        {e.receipt ? <p style={{ margin: 0 }}>📄 {e.receipt} (receipt, approved)</p> : <p style={{ margin: 0, color: '#9B1C1C', fontWeight: 600 }}>None attached.</p>}
        {mineToFix && !e.receipt ? <div style={{ marginTop: 12 }}><button type="button" style={quietBtn} onClick={() => go({ t: 'attachReceipt', to: 'entry' })} {...tour('attach-receipt')}>Attach the sample receipt</button></div> : null}
      </section>
      <section style={{ ...box, display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        {mineToFix ? <button type="button" style={btn} onClick={() => go({ t: 'submit' })} {...tour('submit')}>Submit for approval</button> : null}
        {canApprove ? <button type="button" style={btn} onClick={() => go({ t: 'approve' })} {...tour('approve')}>Approve and post</button> : null}
        {canApprove ? (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label style={{ ...label, minWidth: 260 }}>What needs fixing?
              <input style={field} value={s.rejectReason} onChange={(ev) => go({ t: 'rejectReason', value: ev.target.value })} placeholder="Why is it rejected?" {...tour('reject-reason')} /></label>
            <button type="button" style={dangerBtn} onClick={() => go({ t: 'reject' })} {...tour('reject')}>Reject</button>
          </div>) : null}
        {e.status === 'posted' ? <p style={{ margin: 0, color: '#4A4356' }}>Posted entries cannot be edited or deleted. To fix one, an approver reverses it and a new entry is made.</p> : null}
        {e.status === 'pending_approval' && s.who === 'carly' ? <p style={{ margin: 0, color: '#4A4356' }}>Waiting for Khadijah to approve.</p> : null}
      </section>
    </>
  )
}

function Payees({ go }: { go: (a: Action) => void }) {
  return (
    <section style={box}>
      <div style={scroll}><table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr><th style={th}>Name</th><th style={th}>Kind</th><th style={th}>W-9</th></tr></thead>
        <tbody>{PAYEES.map((p) => (
          <tr key={p.id}>
            <td style={td}><button type="button" style={linkBtn} onClick={() => go({ t: 'go', screen: 'payee', payeeId: p.id })} {...tour('payee-' + p.id)}>{p.name}</button></td>
            <td style={td}>{p.kind}</td><td style={td}>{p.folder.find((f) => f.item === 'W-9')?.status}</td>
          </tr>))}</tbody>
      </table></div>
    </section>
  )
}

function Payee({ s, go }: { s: PState; go: (a: Action) => void }) {
  const p = PAYEES.find((x) => x.id === s.payeeId) ?? PAYEES[0]
  const checks = CHECKS.filter((c) => c.payeeId === p.id)
  const shown = s.check ? CHECKS.find((c) => c.number === s.check!.number) : undefined
  return (
    <>
      <section style={box} {...tour('payee-folder')}>
        <h2 style={h2}>{p.name} · {p.kind}</h2>
        <ul style={{ margin: 0, paddingLeft: 22 }}>{p.folder.map((f) => <li key={f.item}>{f.item}: <strong>{f.status}</strong></li>)}</ul>
        <p style={{ marginBottom: 0, color: '#4A4356' }}>Tax ID: •••-••-•••• (hidden; seeing the full number is logged)</p>
      </section>
      <section style={box} {...tour('payee-payments')}>
        <h2 style={h2}>Payments</h2>
        {checks.length === 0 ? <p>No checks to this payee in the practice data.</p> : (
          <div style={scroll}><table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>Date</th><th style={th}>Check</th><th style={{ ...th, textAlign: 'right' }}>Amount</th><th style={th}>Check picture</th></tr></thead>
            <tbody>{checks.map((c) => (
              <tr key={c.number}><td style={td}>{c.date}</td><td style={td}>{c.number}</td><td style={num}>{money(c.cents)}</td>
                <td style={td}>
                  <button type="button" style={linkBtn} onClick={() => go({ t: 'showCheck', number: c.number, side: 'front' })} {...tour('check-' + c.number + '-front')}>front</button>{' '}
                  <button type="button" style={linkBtn} onClick={() => go({ t: 'showCheck', number: c.number, side: 'back' })} {...tour('check-' + c.number + '-back')}>back</button>
                </td></tr>))}</tbody>
          </table></div>)}
      </section>
      {shown && s.check ? (
        <section style={box} {...tour('check-image')}>
          <h2 style={h2}>Check {shown.number} · {s.check.side}</h2>
          <CheckPicture side={s.check.side} n={shown.number} date={shown.date} payee={PAYEES.find((x) => x.id === shown.payeeId)!.name} cents={shown.cents} memo={shown.memo} />
        </section>) : null}
    </>
  )
}

/** A drawn, made-up practice check. Not a real check or a real account. */
function CheckPicture({ side, n, date, payee, cents, memo }: { side: 'front' | 'back'; n: string; date: string; payee: string; cents: number; memo: string }) {
  const t = (x: number, y: number, s: string, size = 18, w: 400 | 700 = 400) => <text x={x} y={y} fontSize={size} fontWeight={w} fontFamily="Georgia, serif" fill="#2B2433">{s}</text>
  return (
    <svg viewBox="0 0 720 300" role="img" aria-label={'Practice check ' + n + ', ' + side} style={{ width: '100%', maxWidth: 720, border: '1px solid #D6D0DF', borderRadius: 8, background: side === 'front' ? '#F4F7F2' : '#FBFBF8' }}>
      {side === 'front' ? (
        <>
          {t(24, 40, 'Vizionz Sankofa', 22, 700)}
          {t(24, 62, 'PRACTICE CHECK · NOT A REAL ACCOUNT', 12)}
          {t(600, 40, n, 22, 700)}
          {t(520, 80, 'Date ' + date, 16)}
          {t(24, 130, 'Pay to the order of', 14)}
          <line x1="170" y1="134" x2="540" y2="134" stroke="#8C8399" />
          {t(176, 128, payee, 20, 700)}
          <rect x="560" y="106" width="140" height="36" fill="#fff" stroke="#8C8399" />
          {t(572, 131, money(cents), 20, 700)}
          {t(24, 180, 'One thousand two hundred and 00/100 dollars', 16)}
          <line x1="24" y1="186" x2="560" y2="186" stroke="#8C8399" />
          {t(24, 232, 'Memo  ' + memo, 15)}
          <line x1="440" y1="240" x2="700" y2="240" stroke="#8C8399" />
          {t(470, 232, 'Practice signature', 18)}
          {t(24, 282, '000000000  0000004321  ' + n, 16)}
        </>) : (
        <>
          <line x1="24" y1="20" x2="24" y2="280" stroke="#B9B0C8" strokeDasharray="4 4" />
          {t(40, 60, 'Endorse here', 14)}
          {t(40, 100, 'For deposit only', 22, 700)}
          {t(40, 130, payee, 18)}
          {t(40, 190, 'Deposited ' + date + ' · Practice bank stamp', 14)}
          {t(40, 260, 'Do not write below this line', 12)}
        </>)}
    </svg>
  )
}

function Periods({ s, go }: { s: PState; go: (a: Action) => void }) {
  const blockers = closeBlockers(s)
  const checklist = [
    { ok: s.recon.status === 'signed_off', text: 'Bank balance check signed off' },
    { ok: !monthProblems(s).some((p) => p.includes('not coded')), text: 'Every bank line coded' },
    { ok: !monthProblems(s).some((p) => p.includes('waiting')), text: 'Nothing waiting for approval or sent back' },
    { ok: !monthProblems(s).some((p) => p.includes('personal')), text: 'Every personal-account transfer explained' },
  ]
  return (
    <>
      <section style={box}>
        <p style={{ marginTop: 0 }}>A closed month is locked: nothing can be posted into it. Only an approver can reopen a month, with a written reason, and that is recorded.</p>
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <label style={{ ...label, width: 240 }}>Month<input style={field} value={PRACTICE_MONTH_LABEL} readOnly /></label>
          {!s.month.closed ? <button type="button" style={btn} onClick={() => go({ t: 'closeMonth' })} {...tour('close-month')}>Close month</button> : null}
        </div>
      </section>
      <section style={box}>
        <h2 style={h2}>Close checklist</h2>
        <button type="button" style={quietBtn} onClick={() => go({ t: 'checkMonth' })} {...tour('check-month')}>Check month</button>
        {s.month.checked ? (
          <ul {...tour('month-checklist')} style={{ listStyle: 'none', paddingLeft: 0, fontSize: 19 }}>
            {checklist.map((c) => <li key={c.text} style={{ color: c.ok ? '#1E6B35' : '#9B1C1C', margin: '6px 0' }}>{c.ok ? '✓' : '✗'} {c.text}</li>)}
            <li style={{ marginTop: 10 }}>{blockers.length ? 'Fix the items marked ✗ before closing.' : PRACTICE_MONTH_LABEL + ': nothing blocks the close.'}</li>
          </ul>) : <p style={{ color: '#4A4356' }}>Press Check month to see what, if anything, stops the close.</p>}
      </section>
      <section style={box}>
        <div style={scroll}><table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Month</th><th style={th}>Status</th><th style={th}>Closed by</th></tr></thead>
          <tbody>
            <tr><td style={td}>2026-11</td><td style={td}>{s.month.closed ? 'Closed (locked)' : 'Open'}</td><td style={td}>{s.month.closedBy ? PEOPLE[s.month.closedBy].name : ''}</td></tr>
            <tr><td style={td}>2026-10</td><td style={td}>Closed (locked)</td><td style={td}>Khadijah</td></tr>
          </tbody>
        </table></div>
      </section>
    </>
  )
}

/** January through October are fixed sample totals; November comes from the approved practice entries. */
const EARLIER: { accountId: string; program: number; management: number; fundraising: number; revenue?: number }[] = [
  { accountId: 'gov-grants', program: 0, management: 0, fundraising: 0, revenue: 4000000 },
  { accountId: 'contributions', program: 0, management: 0, fundraising: 0, revenue: 620000 },
  { accountId: 'wages', program: 1800000, management: 600000, fundraising: 0 },
  { accountId: 'client-rent', program: 1200000, management: 0, fundraising: 0 },
  { accountId: 'occupancy', program: 360000, management: 120000, fundraising: 0 },
  { accountId: 'office', program: 0, management: 90000, fundraising: 15000 },
  { accountId: 'bank-fees', program: 0, management: 12000, fundraising: 0 },
]

function Reports({ s, go }: { s: PState; go: (a: Action) => void }) {
  const posted = s.entries.filter((e) => e.status === 'posted' && e.date.startsWith('2026-11'))
  const rows = new Map(EARLIER.map((r) => [r.accountId, { ...r, revenue: r.revenue ?? 0 }]))
  for (const e of posted) for (const l of e.lines) {
    const a = accountById(l.accountId)
    if (!a || (a.kind !== 'revenue' && a.kind !== 'expense')) continue
    const r = rows.get(a.id) ?? { accountId: a.id, program: 0, management: 0, fundraising: 0, revenue: 0 }
    if (a.kind === 'revenue') r.revenue += l.credit - l.debit
    else r[(l.cls ?? 'management') as 'program' | 'management' | 'fundraising'] += l.debit - l.credit
    rows.set(a.id, r)
  }
  const revenue = [...rows.values()].filter((r) => r.revenue)
  const expenses = [...rows.values()].filter((r) => accountById(r.accountId)?.kind === 'expense').sort((a, b) => accountById(a.accountId)!.code.localeCompare(accountById(b.accountId)!.code))
  const totIn = revenue.reduce((t, r) => t + r.revenue, 0)
  const tot = (k: 'program' | 'management' | 'fundraising') => expenses.reduce((t, r) => t + r[k], 0)
  const totOut = tot('program') + tot('management') + tot('fundraising')
  const share = totOut ? Math.round((tot('program') / totOut) * 1000) / 10 : 0
  const warnings = [...monthProblems(s), ...(s.recon.status !== 'signed_off' ? ['November\'s bank balance check is not signed off yet.'] : [])]
  return (
    <>
      <section style={{ ...box, background: warnings.length ? '#FFF8E6' : '#EEF8F0', borderColor: warnings.length ? '#F1DCA6' : '#B7DFC0' }} {...tour('report-warnings')}>
        <h2 style={h2}>{warnings.length ? 'Fix before sharing' : 'No warnings'}</h2>
        {warnings.length ? <ul style={{ margin: 0 }}>{warnings.map((w) => <li key={w}>{w}</li>)}</ul> : <p style={{ margin: 0 }}>Nothing needs fixing before these reports are shared.</p>}
      </section>
      <p>Fiscal year 2026 (January 1 to December 31) · year to date through {PRACTICE_MONTH_LABEL} · sample numbers</p>
      <section style={box} {...tour('activities')}>
        <h2 style={h2}>Statement of activities</h2>
        <div style={scroll}><table style={{ width: '100%', borderCollapse: 'collapse' }}><tbody>
          {revenue.map((r) => { const a = accountById(r.accountId)!; return <tr key={a.id}><td style={td}>{a.code} {a.name}</td><td style={num}>{money(r.revenue)}</td></tr> })}
          <tr><td style={td}><strong>Total money in</strong></td><td style={num}><strong>{money(totIn)}</strong></td></tr>
          <tr><td style={td}><strong>Total expenses</strong></td><td style={num}><strong>{money(totOut)}</strong></td></tr>
          <tr><td style={td}><strong>Change in net assets</strong></td><td style={num}><strong>{money(totIn - totOut)}</strong></td></tr>
        </tbody></table></div>
      </section>
      <section style={box} {...tour('functional')}>
        <h2 style={h2}>Expenses by function (Form 990, Part IX)</h2>
        <div style={scroll}><table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Expense</th><th style={th}>990 line</th><th style={{ ...th, textAlign: 'right' }}>Program services</th><th style={{ ...th, textAlign: 'right' }}>Management and general</th><th style={{ ...th, textAlign: 'right' }}>Fundraising</th><th style={{ ...th, textAlign: 'right' }}>Total</th></tr></thead>
          <tbody>
            {expenses.map((r) => { const a = accountById(r.accountId)!; return (
              <tr key={a.id}><td style={td}>{a.code} {a.name}</td><td style={td}>{a.form990}</td><td style={num}>{money(r.program)}</td><td style={num}>{money(r.management)}</td><td style={num}>{money(r.fundraising)}</td><td style={num}>{money(r.program + r.management + r.fundraising)}</td></tr>) })}
            <tr><td style={td} colSpan={2}><strong>Totals</strong></td><td style={num}><strong>{money(tot('program'))}</strong></td><td style={num}><strong>{money(tot('management'))}</strong></td><td style={num}><strong>{money(tot('fundraising'))}</strong></td><td style={num}><strong>{money(totOut)}</strong></td></tr>
          </tbody>
        </table></div>
        <p style={{ fontSize: 20, marginBottom: 0 }} {...tour('program-share')}>Program share of expenses: <strong>{share}%</strong></p>
      </section>
      <section style={box}>
        <h2 style={h2}>For the CPA</h2>
        <button type="button" style={btn} onClick={() => go({ t: 'cpaPacket' })} {...tour('cpa-packet')}>Download the CPA packet</button>
      </section>
    </>
  )
}

/** A scripted copy of "Tell the assistant". No real assistant is called in practice. */
function Assistant({ s, go }: { s: PState; go: (a: Action) => void }) {
  const a = s.assistant
  const saved = a.savedEntryId ? entryById(s, a.savedEntryId) : undefined
  return (
    <div style={{ maxWidth: 820 }}>
      <p style={{ fontSize: 17, color: '#4A4356' }}>Say or type what happened and the assistant drafts the record. You check it, change anything that is wrong, and press Confirm. Nothing is saved before that. (Practice: the draft is written ahead of time.)</p>
      <div style={box}>
        <label htmlFor="practice-words" style={{ display: 'block', fontSize: 21, fontWeight: 700, marginBottom: 8 }}>What happened?</label>
        <p style={{ marginTop: 0 }}>Type it in your own words, or press Speak and say it. For practice, use: “{SAMPLE_SENTENCE}”</p>
        <textarea id="practice-words" rows={3} value={a.words} onChange={(e) => go({ t: 'assistantWords', value: e.target.value })} placeholder="Say or type what happened" style={{ ...field, fontSize: 19 }} {...tour('assistant-words')} />
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 12 }}>
          <button type="button" style={btn} disabled={!a.words.trim()} onClick={() => go({ t: 'assistantDraft' })} {...tour('assistant-make')}>Make a draft</button>
          <button type="button" style={quietBtn} onClick={() => go({ t: 'assistantWords', value: SAMPLE_SENTENCE })} {...tour('assistant-speak')}>🎤 Speak</button>
        </div>
      </div>
      {saved && !a.draft ? (
        <div role="status" style={{ ...box, background: '#EEF8F0', borderColor: '#B7DFC0' }} {...tour('assistant-saved')}>
          <p style={{ marginTop: 0 }}>Saved as draft entry #{saved.number}. It still needs to be submitted and approved.</p>
          <button type="button" style={linkBtn} onClick={() => go({ t: 'go', screen: 'entry', entryId: saved.id })} {...tour('assistant-open')}>Open the saved record</button>
        </div>) : null}
      {a.draft ? (
        <div style={box} {...tour('assistant-draft')}>
          <p style={{ fontSize: 21, fontWeight: 700, marginTop: 0 }}>Here is the draft. Nothing is saved yet.</p>
          <ul style={{ fontSize: 19, lineHeight: 1.6 }}>
            <li>Books: money in or out</li>
            <li>Date: 2026-11-20</li>
            <li>Money out: $45.00, paid by debit card</li>
            <li>Paid to: Desert Office Supply</li>
            <li>Memo: Printer ink</li>
            <li>Account: 5400 · Office expenses and supplies · General fund</li>
            <li>Expense class: management</li>
          </ul>
          <div style={{ background: '#FFF7E6', border: '1px solid #F0D9A6', borderRadius: 10, padding: 12 }} {...tour('assistant-unsure')}>
            <strong>Please check:</strong>
            <ul style={{ marginBottom: 0 }}><li>The expense class was guessed as management. Change it if this was for a program.</li></ul>
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 14 }}>
            <button type="button" style={btn} onClick={() => go({ t: 'assistantConfirm' })} {...tour('assistant-confirm')}>Confirm and save</button>
            <button type="button" style={quietBtn} onClick={() => window.alert('In the real assistant, Edit opens every field so you can fix it. Here the draft is already right.')}>Edit</button>
            <button type="button" style={quietBtn} onClick={() => go({ t: 'assistantCancel' })}>Cancel</button>
          </div>
        </div>) : null}
    </div>
  )
}

// ---------- the coach ----------

type Rect = { x: number; y: number; w: number; h: number }

function findTarget(id: string): HTMLElement | null {
  const all = Array.from(document.querySelectorAll<HTMLElement>('[data-practice="' + id + '"]'))
  return all.find((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 }) ?? null
}

function Coach({ lessonIndex, lessonTitle, step, index, total, done, onNext, onBack, onLeave, onShow }: {
  lessonIndex: number; lessonTitle: string; step: Step; index: number; total: number; done: boolean
  onNext: () => void; onBack: () => void; onLeave: () => void; onShow?: () => void
}) {
  const [rect, setRect] = useState<Rect | null>(null)
  const [vw, setVw] = useState(1200)
  const [vh, setVh] = useState(800)
  const scrolled = useRef('')
  const cardRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const key = step.id + ':' + index
    const tick = () => {
      setVw(window.innerWidth); setVh(window.innerHeight)
      if (!step.target) { setRect(null); return }
      const el = findTarget(step.target)
      if (!el) { setRect(null); return }
      if (scrolled.current !== key) {
        scrolled.current = key
        const r0 = el.getBoundingClientRect()
        const mobile = window.innerWidth < 700
        // Leave room for the site header that stays at the top of the screen.
        const want = mobile ? 160 : Math.max(150, window.innerHeight * 0.2)
        const limit = window.innerHeight * (mobile ? 0.5 : 0.62)
        if (r0.top < want - 10 || r0.bottom > limit) window.scrollTo({ top: Math.max(0, window.scrollY + r0.top - want), behavior: 'smooth' })
      }
      const r = el.getBoundingClientRect()
      const n = { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }
      setRect((p) => (p && p.x === n.x && p.y === n.y && p.w === n.w && p.h === n.h ? p : n))
    }
    const t0 = setTimeout(tick, 80)
    const id = setInterval(tick, 200)
    window.addEventListener('scroll', tick, { passive: true })
    window.addEventListener('resize', tick)
    return () => { clearTimeout(t0); clearInterval(id); window.removeEventListener('scroll', tick); window.removeEventListener('resize', tick) }
  }, [step, index])

  const mobile = vw < 700
  const targetLow = rect ? rect.y + rect.h / 2 > vh * 0.55 : false
  const pos: CSSProperties = mobile
    ? { left: 8, right: 8, maxHeight: '44vh', overflowY: 'auto', ...(targetLow ? { top: 8 } : { bottom: 8 }) }
    : { width: 460, right: 24, ...(targetLow ? { top: 24 } : { bottom: 24 }) }

  useLayoutEffect(() => { cardRef.current?.focus({ preventScroll: true }) }, [index])

  const pad = 8
  return (
    <>
      {rect ? <div aria-hidden style={{ position: 'fixed', zIndex: 900, pointerEvents: 'none', top: rect.y - pad, left: rect.x - pad, width: rect.w + pad * 2, height: rect.h + pad * 2,
        border: '5px solid ' + GOLD, borderRadius: 14, boxShadow: '0 0 0 9999px rgba(30, 16, 48, 0.28)' }} /> : null}
      <div ref={cardRef} tabIndex={-1} role="dialog" aria-live="polite" aria-label={'Lesson step: ' + step.title} data-step={step.id}
        style={{ position: 'fixed', zIndex: 1000, background: '#1F1430', color: '#fff', borderRadius: 18, padding: mobile ? 16 : 22, boxShadow: '0 12px 40px rgba(0,0,0,0.35)', outline: 'none', ...pos }}>
        <div style={{ fontSize: 15, opacity: 0.85, marginBottom: 4 }}>Lesson {lessonIndex + 1}: {lessonTitle} · step {index + 1} of {total}</div>
        <div style={{ height: 6, background: 'rgba(255,255,255,0.18)', borderRadius: 3, marginBottom: 10 }}><div style={{ height: 6, width: ((index + 1) / total) * 100 + '%', background: GOLD, borderRadius: 3 }} /></div>
        <div style={{ fontSize: mobile ? 21 : 24, fontWeight: 700, marginBottom: 6 }}>{step.title}</div>
        <div style={{ fontSize: mobile ? 18 : 19, lineHeight: 1.5 }}>{step.body}</div>
        {step.click ? <div style={{ marginTop: 10, background: GOLD, color: '#1F1430', borderRadius: 10, padding: '10px 12px', fontSize: mobile ? 18 : 19, fontWeight: 700 }}>{done ? '✓ Done!' : 'Do this: ' + step.click}</div> : null}
        {step.why ? <div style={{ marginTop: 8, fontSize: 17, opacity: 0.9 }}><strong>Why:</strong> {step.why}</div> : null}
        {step.target && !rect ? <div style={{ marginTop: 8, fontSize: 16, opacity: 0.9 }}>Can&apos;t see the yellow box? Press Show me{index > 0 ? ' or Back' : ''}.</div> : null}
        <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
          {index > 0 ? <button type="button" onClick={onBack} style={{ ...coachBtn, background: 'transparent', color: '#fff', border: '2px solid rgba(255,255,255,0.6)' }}>Back</button> : null}
          {step.done && onShow && !done ? <button type="button" onClick={onShow} style={{ ...coachBtn, background: 'transparent', color: GOLD, border: '2px solid ' + GOLD }}>Show me</button> : null}
          {!step.done ? <button type="button" onClick={onNext} style={coachBtn} autoFocus>{index + 1 === total ? 'Finish lesson' : 'Next'}</button> : null}
          <button type="button" onClick={onLeave} style={{ ...coachBtn, background: 'transparent', color: '#fff', textDecoration: 'underline', padding: '12px 6px' }}>Leave lesson</button>
        </div>
      </div>
    </>
  )
}

const coachBtn: CSSProperties = { background: GOLD, color: '#1F1430', border: 0, borderRadius: 10, padding: '12px 20px', fontSize: 18, fontWeight: 700, cursor: 'pointer', minHeight: 50 }
