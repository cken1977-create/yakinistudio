// /admin/books/reports · reports and year-end: statements, SEFA, funder
// packets, the CPA packet, and closing the fiscal year.

import Link from 'next/link'
import { formatCents } from '@/lib/finance/money'
import { monthName, type OpenItem } from '@/lib/finance/reports'
import { loadFinanceContext, firstParam } from '../_data'
import { BooksShell, NoFinanceAccess, box, th, td, input, button, quietButton, dangerButton } from '../_ui'
import { closeFiscalYear, reopenFiscalYear, setFiscalYearStart } from '@/app/admin/actions/finance-reports'
import { loadFiscal } from './_fiscal'

export const dynamic = 'force-dynamic'

type YearClose = { fiscal_year: number; status: string; closed_at: string | null; close_note: string | null; reopened_at: string | null; reopen_reason: string | null }
type Award = { id: string; code: string; name: string; funder_name: string; status: string }

export default async function ReportsHub({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const { supabase, role } = await loadFinanceContext()
  const shell = { title: 'Reports and year-end', trail: [{ label: 'Books', href: '/admin/books' }, { label: 'Reports' }], role, msg: firstParam(sp.msg), error: firstParam(sp.error) }
  if (!role) return <BooksShell {...shell}><NoFinanceAccess /></BooksShell>
  const f = await loadFiscal(supabase, firstParam(sp.fy))
  const [items, closes, awards, sefa, drift] = await Promise.all([
    supabase.rpc('vs_fin_open_items', { p_fy: f.fy }),
    supabase.from('vs_fin_year_closes').select('fiscal_year, status, closed_at, close_note, reopened_at, reopen_reason').order('fiscal_year', { ascending: false }),
    supabase.from('vs_fin_awards').select('id, code, name, funder_name, status').order('funder_name'),
    supabase.rpc('vs_fin_sefa_summary', { p_fy: f.fy }),
    supabase.rpc('vs_fin_year_drift', { p_fy: f.fy }),
  ])
  const open = (items.data ?? []) as OpenItem[]
  const blockers = open.filter((o) => o.blocks_close)
  const yearRows = (closes.data ?? []) as YearClose[]
  const thisYear = yearRows.find((y) => y.fiscal_year === f.fy)
  const closed = thisYear?.status === 'closed'
  const s = ((sefa.data ?? []) as { federal_cents: number; unconfirmed_cents: number; threshold_cents: number; single_audit_likely: boolean; single_audit_possible: boolean }[])[0]
  const q = '?fy=' + f.fy
  return (
    <BooksShell {...shell}>
      {f.assumed ? (
        <p role="note" style={{ ...box, background: '#FFF4E5', borderColor: '#F3C98B' }}>
          The fiscal year start is <strong>not confirmed</strong>. Every report below assumes the year starts July 1 until a finance admin sets it.
        </p>
      ) : null}
      <div style={box}>
        <form style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <label htmlFor="fy" style={{ fontSize: 14 }}>Fiscal year</label>
          <select id="fy" name="fy" defaultValue={f.fy} style={{ ...input, width: 260 }}>
            {f.options.map((y) => <option key={y} value={y}>{y === f.fy ? f.label : 'FY ' + y}</option>)}
          </select>
          <button style={quietButton}>Show</button>
          <span style={{ fontSize: 14, marginLeft: 'auto' }}>{f.label}: {f.range.start} to {f.range.end} · <strong>{closed ? 'closed and locked' : 'open'}</strong></span>
        </form>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
        <div style={box}>
          <h2 style={{ fontSize: 18, marginTop: 0 }}>Financial statements</h2>
          <p style={{ fontSize: 14 }}>Financial position, activities, functional expenses and cash flows for {f.label}.</p>
          <Link href={'/admin/books/reports/statements' + q}>Open the four statements</Link>
        </div>
        <div style={box}>
          <h2 style={{ fontSize: 18, marginTop: 0 }}>Federal awards (SEFA)</h2>
          {s ? <p style={{ fontSize: 14 }}>Federal spending {formatCents(Number(s.federal_cents))}{Number(s.unconfirmed_cents) ? <> plus {formatCents(Number(s.unconfirmed_cents))} not yet confirmed federal or not</> : null}. Single audit threshold {formatCents(Number(s.threshold_cents))}: {s.single_audit_likely ? <strong>a single audit is likely required</strong> : s.single_audit_possible ? <strong>could be required once awards are confirmed</strong> : 'below the threshold'}.</p> : null}
          <Link href={'/admin/books/reports/sefa' + q}>Open the SEFA</Link>
        </div>
        <div style={box}>
          <h2 style={{ fontSize: 18, marginTop: 0 }}>CPA / audit packet</h2>
          <p style={{ fontSize: 14 }}>One download: trial balance, general ledger with who entered and approved, the four statements, SEFA, budget vs actual, bank reconciliations, 1099 tracker, support document index, close history and open items.</p>
          <a href={'/admin/books/reports/cpa-packet' + q}>Download the packet (.zip)</a>
        </div>
      </div>

      <div style={box}>
        <h2 style={{ fontSize: 18, marginTop: 0 }}>Funder packets</h2>
        <p style={{ fontSize: 14, marginTop: 0 }}>For each award: budget vs actual for the period, every cost with its support, requests and payments, and the program counts from the funder report.</p>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Funder</th><th style={th}>Award</th><th style={th}>Status</th><th style={th}></th></tr></thead>
          <tbody>{((awards.data ?? []) as Award[]).map((a) => (
            <tr key={a.id}><td style={td}>{a.funder_name}</td><td style={td}>{a.name}</td><td style={td}>{a.status}</td>
              <td style={td}><Link href={'/admin/books/reports/packets/' + a.id + '?from=' + f.range.start + '&to=' + f.range.end}>Packet for {f.label}</Link></td></tr>))}</tbody>
        </table>
        {(awards.data ?? []).length === 0 ? <p>No awards set up yet.</p> : null}
      </div>

      <div style={box}>
        <h2 style={{ fontSize: 18, marginTop: 0 }}>Close {f.label}</h2>
        {drift.data === true ? <p role="alert" style={{ color: '#9B1C1C' }}>Balances for this closed year no longer match what was locked. Tell the finance admin right away.</p> : null}
        <p style={{ fontSize: 14, marginTop: 0 }}>
          Closing locks every month of the year. Only an approver closes or reopens a year; reopening needs a reason and is kept in the history.
        </p>
        {open.length ? (
          <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 12 }}>
            <thead><tr><th style={th}>Area</th><th style={th}>Open item</th><th style={th}>What to do</th><th style={th}>Blocks the close?</th></tr></thead>
            <tbody>{open.map((o, i) => (
              <tr key={i}><td style={td}>{o.area}</td><td style={td}>{o.item}</td><td style={td}>{o.detail}</td><td style={td}>{o.blocks_close ? <strong style={{ color: '#9B1C1C' }}>yes</strong> : 'no'}</td></tr>))}</tbody>
          </table>
        ) : <p>Nothing is open for this year.</p>}
        {role === 'approver' && !closed ? (
          <form action={closeFiscalYear} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input type="hidden" name="fy" value={f.fy} />
            <input name="note" placeholder="Note (optional)" style={{ ...input, width: 240 }} />
            <input name="confirm" placeholder="Type CLOSE" style={{ ...input, width: 120 }} autoComplete="off" />
            <button style={dangerButton} disabled={blockers.length > 0}>Close and lock {f.label}</button>
            {blockers.length ? <span style={{ fontSize: 13, color: '#6B6475' }}>{blockers.length} item(s) must be fixed first.</span> : null}
          </form>
        ) : null}
        {role === 'approver' && closed ? (
          <form action={reopenFiscalYear} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input type="hidden" name="fy" value={f.fy} />
            <input name="reason" required placeholder="Why it must reopen" style={{ ...input, width: 320 }} />
            <button style={dangerButton}>Reopen {f.label}</button>
          </form>
        ) : null}
        {role !== 'approver' ? <p style={{ fontSize: 13, color: '#6B6475' }}>An approver closes the year once nothing blocks it.</p> : null}
        {yearRows.length ? (
          <details style={{ marginTop: 12 }}><summary style={{ cursor: 'pointer', fontSize: 14 }}>Year close history</summary>
            <ul>{yearRows.map((y) => <li key={y.fiscal_year} style={{ fontSize: 14 }}>FY {y.fiscal_year}: {y.status}{y.closed_at ? ' · closed ' + y.closed_at.slice(0, 10) : ''}{y.close_note ? ' (' + y.close_note + ')' : ''}{y.reopened_at ? ' · reopened ' + y.reopened_at.slice(0, 10) + ': ' + y.reopen_reason : ''}</li>)}</ul>
          </details>
        ) : null}
      </div>

      {role === 'finance_admin' ? (
        <form action={setFiscalYearStart} style={{ ...box, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input type="hidden" name="fy" value={f.fy} />
          <strong style={{ fontSize: 14 }}>Fiscal year starts in</strong>
          <select name="month" defaultValue={f.assumed ? '' : f.startMonth} style={{ ...input, width: 160 }} required>
            <option value="" disabled>Choose…</option>
            {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{monthName(i + 1)}</option>)}
          </select>
          <label style={{ fontSize: 14 }}><input type="checkbox" name="confirmed" value="yes" /> Confirmed from board or IRS records (last 990)</label>
          <button style={button}>Save</button>
          <span style={{ fontSize: 12, color: '#6B6475', width: '100%' }}>Now: {f.assumed ? 'not confirmed (July assumed)' : monthName(f.startMonth)}. It cannot change while a year is closed.</span>
        </form>
      ) : null}
      <p style={{ fontSize: 14 }}><Link href="/admin/books/guide">Admin guide</Link> · <Link href="/admin/books/training">Training</Link></p>
    </BooksShell>
  )
}
