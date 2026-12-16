// /admin/books/banking/[bankId]?month=YYYY-MM · one account's month: lines and reconciliation.

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { formatCents } from '@/lib/finance/money'
import { monthRange, CATEGORY_LABELS, type BankCategory } from '@/lib/finance/banking'
import { canEnter } from '@/lib/finance/ledger'
import { prepareReconciliation, signoffReconciliation, reopenReconciliation } from '../../../actions/banking'
import { loadFinanceContext, firstParam } from '../../_data'
import { BooksShell, NoFinanceAccess, box, th, td, num, input, button, quietButton } from '../../_ui'

export const dynamic = 'force-dynamic'

type Line = {
  id: string; posted_on: string; description: string; memo: string | null; amount_cents: number; check_number: string | null
  journal_entry_id: string | null; entry_number: number | null; entry_status: string | null; bank_category: BankCategory | null
  cleared: boolean; needs_support: boolean; has_payee: boolean; has_receipt: boolean; personal_transfer_id: string | null; classification: string | null
}
type Recon = {
  id: string; status: string; statement_beginning_cents: number | null; statement_ending_cents: number; bank_lines_count: number
  bank_lines_net_cents: number; uncleared_count: number; book_balance_cents: number | null; outstanding_net_cents: number | null
  difference_cents: number | null; problems: string[]; prepared_by: string | null; prepared_at: string | null
  signed_off_by: string | null; signed_off_at: string | null; note: string | null
}
const dollars = (c: number | null | undefined) => (c === null || c === undefined ? '' : (c / 100).toFixed(2))

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + by, 1))
  return d.toISOString().slice(0, 7)
}

export default async function BankMonthPage({ params, searchParams }: {
  params: Promise<{ bankId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { bankId } = await params
  const sp = await searchParams
  const { user, supabase, role } = await loadFinanceContext()
  const trail = [{ label: 'Books', href: '/admin/books' }, { label: 'Banking', href: '/admin/books/banking' }, { label: 'Month' }]
  if (!role) return <BooksShell title="Bank month" trail={trail} role={role}><NoFinanceAccess /></BooksShell>
  const rawMonth = firstParam(sp.month)
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth) ? rawMonth : new Date().toISOString().slice(0, 7)
  const { start } = monthRange(month)
  const { data: bank } = await supabase.from('vs_fin_bank_accounts').select('id, display_name, ownership').eq('id', bankId).maybeSingle()
  if (!bank || bank.ownership !== 'organization') notFound()
  const prev = shiftMonth(month, -1)
  const [{ data: l, error: lErr }, { data: rc }, { data: st }, { data: prior }] = await Promise.all([
    supabase.rpc('vs_fin_bank_lines', { p_bank_account_id: bankId, p_month: start }),
    supabase.from('vs_fin_reconciliations').select('*').eq('bank_account_id', bankId).eq('period_month', start).maybeSingle(),
    supabase.from('vs_fin_bank_statements').select('beginning_cents, ending_cents, source').eq('bank_account_id', bankId).eq('period_month', start),
    supabase.from('vs_fin_reconciliations').select('statement_ending_cents').eq('bank_account_id', bankId)
      .eq('period_month', prev + '-01').eq('status', 'signed_off').maybeSingle(),
  ])
  const lines = (l ?? []) as Line[]
  const recon = rc as Recon | null
  const stmt = ((st ?? []) as { beginning_cents: number | null; ending_cents: number | null }[]).find((x) => x.ending_cents !== null)
  const defBegin = recon?.statement_beginning_cents ?? prior?.statement_ending_cents ?? stmt?.beginning_cents ?? null
  const defEnd = recon?.statement_ending_cents ?? stmt?.ending_cents ?? null
  const here = '/admin/books/banking/' + bankId + '?month=' + month
  const inflow = lines.filter((x) => x.amount_cents > 0).reduce((s, x) => s + Number(x.amount_cents), 0)
  const outflow = lines.filter((x) => x.amount_cents < 0).reduce((s, x) => s - Number(x.amount_cents), 0)
  const uncoded = lines.filter((x) => !x.cleared).length
  const unsupported = lines.filter((x) => x.needs_support && !(x.has_payee && x.has_receipt)).length

  return (
    <BooksShell title={bank.display_name + ' · ' + month} trail={trail} role={role} msg={firstParam(sp.msg)} error={firstParam(sp.error) || (lErr ? 'Bank lines could not be loaded.' : undefined)}>
      <nav style={{ display: 'flex', gap: 16, fontSize: 14, marginBottom: 12 }}>
        <Link href={'/admin/books/banking/' + bankId + '?month=' + prev}>← {prev}</Link>
        <Link href={'/admin/books/banking/' + bankId + '?month=' + shiftMonth(month, 1)}>{shiftMonth(month, 1)} →</Link>
      </nav>
      <section style={box}>
        <p style={{ marginTop: 0, fontSize: 14 }}>{lines.length} lines · in {formatCents(inflow)} · out {formatCents(outflow)} · <strong>{uncoded}</strong> not coded to a posted entry · <strong>{unsupported}</strong> outflows missing payee or receipt</p>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Date</th><th style={th}>Description</th><th style={{ ...th, textAlign: 'right' }}>Amount</th><th style={th}>Coded as</th><th style={th}>Entry</th><th style={th}>Support</th><th style={th}></th></tr></thead>
          <tbody>{lines.map((x) => (
            <tr key={x.id}>
              <td style={td}>{x.posted_on}</td>
              <td style={td}>{x.description}{x.memo ? ' · ' + x.memo : ''}{x.check_number ? ' · check ' + x.check_number : ''}{x.personal_transfer_id ? ' · personal transfer (' + (x.classification ?? '').replace(/_/g, ' ') + ')' : ''}</td>
              <td style={num}>{formatCents(Number(x.amount_cents))}</td>
              <td style={td}>{x.bank_category ? CATEGORY_LABELS[x.bank_category].split(' (')[0] : 'Not coded'}</td>
              <td style={td}>{x.journal_entry_id ? <Link href={'/admin/books/entries/' + x.journal_entry_id}>#{x.entry_number} {x.cleared ? '' : '(' + (x.entry_status ?? '').replace('_', ' ') + ')'}</Link> : ''}</td>
              <td style={td}>{x.needs_support ? (x.has_payee ? 'payee ✓' : 'no payee') + ' · ' + (x.has_receipt ? 'receipt ✓' : 'no receipt') : ''}</td>
              <td style={td}><Link href={'/admin/books/banking/lines/' + x.id}>Open</Link></td>
            </tr>))}</tbody>
        </table>
        {lines.length === 0 ? <p style={{ color: '#6B6475' }}>No bank lines imported for this month.</p> : null}
      </section>

      <section style={box}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Reconciliation</h2>
        {recon ? (
          <div style={{ fontSize: 14 }}>
            <p style={{ marginTop: 0 }}>Status: <strong>{recon.status.replace('_', ' ')}</strong>{recon.prepared_at ? ' · prepared ' + recon.prepared_at.slice(0, 10) + (recon.prepared_by === user.id ? ' by you' : '') : ''}{recon.signed_off_at ? ' · signed off ' + recon.signed_off_at.slice(0, 10) + (recon.signed_off_by === user.id ? ' by you' : '') : ''}</p>
            <table style={{ borderCollapse: 'collapse' }}><tbody>
              <tr><td style={td}>Statement ending balance</td><td style={num}>{formatCents(Number(recon.statement_ending_cents))}</td></tr>
              <tr><td style={td}>Plus entries not yet on the statement</td><td style={num}>{formatCents(Number(recon.outstanding_net_cents ?? 0))}</td></tr>
              <tr><td style={td}>Book balance</td><td style={num}>{formatCents(Number(recon.book_balance_cents ?? 0))}</td></tr>
              <tr><td style={td}><strong>Difference</strong></td><td style={num}><strong>{formatCents(Number(recon.difference_cents ?? 0))}</strong></td></tr>
            </tbody></table>
            {recon.problems.length ? <ul>{recon.problems.map((p) => <li key={p}>{p}</li>)}</ul> : null}
          </div>) : <p style={{ fontSize: 14 }}>Not started.</p>}
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 12 }}>
          {canEnter(role) && recon?.status !== 'signed_off' ? (
            <form action={prepareReconciliation} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
              <input type="hidden" name="bank_account_id" value={bankId} /><input type="hidden" name="month" value={month} />
              <label style={{ fontSize: 13 }}>Statement beginning<input style={{ ...input, width: 140 }} name="beginning" defaultValue={dollars(defBegin)} inputMode="decimal" /></label>
              <label style={{ fontSize: 13 }}>Statement ending<input style={{ ...input, width: 140 }} name="ending" defaultValue={dollars(defEnd)} inputMode="decimal" required /></label>
              <label style={{ fontSize: 13 }}>Note<input style={{ ...input, width: 200 }} name="note" /></label>
              <button style={button}>{recon ? 'Recalculate' : 'Prepare'}</button>
            </form>) : null}
          {role === 'approver' && recon?.status === 'prepared' && recon.prepared_by !== user.id ? (
            <form action={signoffReconciliation}><input type="hidden" name="reconciliation_id" value={recon.id} /><input type="hidden" name="back" value={here} />
              <button style={button}>Sign off and lock</button></form>) : null}
          {role === 'approver' && recon?.status === 'prepared' && recon.prepared_by === user.id ? <p style={{ fontSize: 13, color: '#6B6475' }}>You prepared this, so another approver signs it off.</p> : null}
          {role === 'approver' && recon?.status === 'signed_off' ? (
            <form action={reopenReconciliation} style={{ display: 'flex', gap: 8 }}><input type="hidden" name="reconciliation_id" value={recon.id} /><input type="hidden" name="back" value={here} />
              <input style={{ ...input, width: 240 }} name="reason" placeholder="Why reopen?" required aria-label="Reason to reopen" />
              <button style={quietButton}>Reopen</button></form>) : null}
        </div>
      </section>
    </BooksShell>
  )
}
