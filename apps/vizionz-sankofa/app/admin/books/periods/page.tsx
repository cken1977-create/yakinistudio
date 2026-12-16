// /admin/books/periods · close and reopen months.

import { canClosePeriods, canReopenPeriods } from '@/lib/finance/ledger'
import { closePeriod, reopenPeriod } from '../../actions/books'
import { loadFinanceContext, firstParam } from '../_data'
import { BooksShell, NoFinanceAccess, box, th, td, input, button, quietButton } from '../_ui'

export const dynamic = 'force-dynamic'

type Period = { period_month: string; status: string; closed_at: string | null; close_note: string | null; reopened_at: string | null; reopen_reason: string | null }
type Event = { id: string; period_month: string; action: string; reason: string | null; occurred_at: string }

export default async function PeriodsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const { supabase, role } = await loadFinanceContext()
  const shell = { title: 'Months', trail: [{ label: 'Books', href: '/admin/books' }, { label: 'Months' }], role, msg: firstParam(sp.msg), error: firstParam(sp.error) }
  if (!role) return <BooksShell {...shell}><NoFinanceAccess /></BooksShell>
  const [{ data: p }, { data: ev }] = await Promise.all([
    supabase.from('vs_fin_periods').select('*').order('period_month', { ascending: false }).limit(36),
    supabase.from('vs_fin_period_events').select('*').order('occurred_at', { ascending: false }).limit(50),
  ])
  const check = /^\d{4}-(0[1-9]|1[0-2])$/.test(firstParam(sp.check)) ? firstParam(sp.check) : ''
  const blockers = check ? (((await supabase.rpc('vs_fin_close_blockers', { p_month: check + '-01' })).data ?? []) as string[]) : []
  const periods = (p ?? []) as Period[]
  const events = (ev ?? []) as Event[]
  return (
    <BooksShell {...shell}>
      <section style={box}>
        <p style={{ marginTop: 0, fontSize: 14 }}>A closed month is locked: nothing can be posted into it. A month can close only when it has no drafts or entries waiting for approval. Only an approver can reopen a month, and the reason is kept on record.</p>
        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
          {canClosePeriods(role) ? (
            <form action={closePeriod} style={{ display: 'flex', gap: 8 }}>
              <input style={{ ...input, width: 160 }} type="month" name="month" required aria-label="Month to close" />
              <input style={{ ...input, width: 220 }} name="note" placeholder="Note (optional)" aria-label="Close note" />
              <button style={button}>Close month</button>
            </form>) : null}
          {canReopenPeriods(role) ? (
            <form action={reopenPeriod} style={{ display: 'flex', gap: 8 }}>
              <input style={{ ...input, width: 160 }} type="month" name="month" required aria-label="Month to reopen" />
              <input style={{ ...input, width: 220 }} name="reason" placeholder="Why reopen?" required aria-label="Reopen reason" />
              <button style={quietButton}>Reopen month</button>
            </form>) : null}
        </div>
      </section>
      <section style={box}>
        <h2 style={{ marginTop: 0, fontSize: 16 }}>Close checklist</h2>
        <form style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
          <input style={{ ...input, width: 160 }} type="month" name="check" defaultValue={check} required aria-label="Month to check" />
          <button style={quietButton}>Check month</button>
        </form>
        {check ? (blockers.length ? <ul style={{ fontSize: 14 }}>{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
          : <p style={{ fontSize: 14 }}>{check}: nothing blocks the close.</p>) : <p style={{ fontSize: 13, color: '#6B6475' }}>A month cannot close while a bank account is unreconciled, a bank line is uncoded, an outflow lacks payee and receipt, money sits in 1190 or 2900, or a personal transfer is unresolved.</p>}
      </section>
      <section style={box}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Month</th><th style={th}>Status</th><th style={th}>Closed</th><th style={th}>Last reopened</th></tr></thead>
          <tbody>{periods.length === 0 ? <tr><td style={td} colSpan={4}>No months have been closed yet.</td></tr> : periods.map((x) => (
            <tr key={x.period_month}><td style={td}>{x.period_month.slice(0, 7)}</td><td style={td}>{x.status === 'closed' ? 'Closed (locked)' : 'Open'}</td>
              <td style={td}>{x.closed_at ? x.closed_at.slice(0, 10) + (x.close_note ? ' · ' + x.close_note : '') : ''}</td>
              <td style={td}>{x.reopened_at ? x.reopened_at.slice(0, 10) + ' · ' + (x.reopen_reason ?? '') : ''}</td></tr>))}</tbody>
        </table>
      </section>
      <section style={box}>
        <h2 style={{ marginTop: 0, fontSize: 16 }}>History</h2>
        <ul style={{ fontSize: 14 }}>{events.map((x) => <li key={x.id}>{x.occurred_at.slice(0, 10)} · {x.period_month.slice(0, 7)} {x.action}{x.reason ? ': ' + x.reason : ''}</li>)}</ul>
      </section>
    </BooksShell>
  )
}
