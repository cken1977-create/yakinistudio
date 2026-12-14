// /admin/books/trial-balance · posted totals by account, optionally for one fund.

import { formatCents } from '@/lib/finance/money'
import { loadFinanceContext, loadAccountsAndFunds, firstParam } from '../_data'
import { BooksShell, NoFinanceAccess, box, th, td, num, input, button } from '../_ui'

export const dynamic = 'force-dynamic'

type Row = { account_id: string; code: string; name: string; account_type: string; debit_cents: number; credit_cents: number; balance_cents: number }
const DATE = /^\d{4}-\d{2}-\d{2}$/

export default async function TrialBalancePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const { supabase, role } = await loadFinanceContext()
  const shell = { title: 'Trial balance', trail: [{ label: 'Books', href: '/admin/books' }, { label: 'Trial balance' }], role }
  if (!role) return <BooksShell {...shell}><NoFinanceAccess /></BooksShell>
  const from = DATE.test(firstParam(sp.from)) ? firstParam(sp.from) : ''
  const to = DATE.test(firstParam(sp.to)) ? firstParam(sp.to) : ''
  const fund = firstParam(sp.fund)
  const { funds } = await loadAccountsAndFunds(supabase)
  const fundId = funds.some((f) => f.id === fund) ? fund : ''
  const { data, error } = await supabase.rpc('vs_fin_trial_balance', { p_from: from || null, p_to: to || null, p_fund_id: fundId || null })
  const rows = (data ?? []) as Row[]
  const dr = rows.reduce((s, r) => s + Number(r.debit_cents), 0)
  const cr = rows.reduce((s, r) => s + Number(r.credit_cents), 0)
  return (
    <BooksShell {...shell} error={error ? 'The trial balance could not be loaded.' : undefined}>
      <form style={{ ...box, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
        <label style={{ fontSize: 13 }}>From<input style={input} type="date" name="from" defaultValue={from} /></label>
        <label style={{ fontSize: 13 }}>To<input style={input} type="date" name="to" defaultValue={to} /></label>
        <label style={{ fontSize: 13 }}>Fund<select style={input} name="fund" defaultValue={fundId}>
          <option value="">All funds</option>{funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
        <button style={button}>Show</button>
      </form>
      <section style={box}>
        <p style={{ marginTop: 0, fontSize: 13, color: '#6B6475' }}>Posted entries only. Drafts, entries waiting for approval and rejected entries are not counted.</p>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Account</th><th style={th}>Type</th><th style={{ ...th, textAlign: 'right' }}>Debits</th><th style={{ ...th, textAlign: 'right' }}>Credits</th><th style={{ ...th, textAlign: 'right' }}>Balance</th></tr></thead>
          <tbody>
            {rows.map((r) => <tr key={r.account_id}><td style={td}>{r.code} · {r.name}</td><td style={td}>{r.account_type.replace('_', ' ')}</td>
              <td style={num}>{formatCents(Number(r.debit_cents))}</td><td style={num}>{formatCents(Number(r.credit_cents))}</td><td style={num}>{formatCents(Number(r.balance_cents))}</td></tr>)}
            <tr><td style={td} colSpan={2}><strong>Totals {dr === cr ? '(in balance)' : '(OUT OF BALANCE)'}</strong></td>
              <td style={num}><strong>{formatCents(dr)}</strong></td><td style={num}><strong>{formatCents(cr)}</strong></td><td style={num}></td></tr>
          </tbody>
        </table>
      </section>
    </BooksShell>
  )
}
