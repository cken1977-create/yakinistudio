// /admin/books/allocations · payroll and shared-cost splits across grants.

import { formatCents } from '@/lib/finance/money'
import { canEnter, FUNCTIONAL_CLASSES } from '@/lib/finance/ledger'
import { canSetUpAwards, sharesTotal } from '@/lib/finance/grants'
import { createAllocationPlan, addAllocationShare, removeAllocationShare, approveAllocationPlan, retireAllocationPlan, draftAllocation } from '../../actions/grants'
import { loadFinanceContext, loadAccountsAndFunds, loadBudgetLineOptions, firstParam } from '../_data'
import { BooksShell, NoFinanceAccess, box, th, td, input, button, quietButton, dangerButton } from '../_ui'

export const dynamic = 'force-dynamic'

type Plan = { id: string; code: string; name: string; basis: string | null; status: string; created_by: string | null }
type Share = { id: string; plan_id: string; fund_id: string; budget_line_id: string | null; percent: number }

export default async function AllocationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const { user, supabase, role } = await loadFinanceContext()
  const shell = { title: 'Payroll and shared-cost splits', trail: [{ label: 'Books', href: '/admin/books' }, { label: 'Grants', href: '/admin/books/grants' }, { label: 'Splits' }], role, msg: firstParam(sp.msg), error: firstParam(sp.error) }
  if (!role) return <BooksShell {...shell}><NoFinanceAccess /></BooksShell>
  const [{ data: p }, { data: s }, af, budgetLines] = await Promise.all([
    supabase.from('vs_fin_allocation_plans').select('id, code, name, basis, status, created_by').order('status').order('name'),
    supabase.from('vs_fin_allocation_shares').select('id, plan_id, fund_id, budget_line_id, percent'),
    loadAccountsAndFunds(supabase),
    loadBudgetLineOptions(supabase),
  ])
  const plans = (p ?? []) as Plan[]
  const shares = (s ?? []) as Share[]
  const fundName = new Map(af.funds.map((f) => [f.id, f.name]))
  const blName = new Map(budgetLines.map((b) => [b.id, b.label]))
  const expense = af.accounts.filter((a) => a.account_type === 'expense' && a.is_active)
  const activeFunds = af.funds.filter((f) => f.status === 'active')
  const setup = canSetUpAwards(role)
  const today = new Date().toISOString().slice(0, 10)

  return (
    <BooksShell {...shell}>
      <p style={{ fontSize: 14, color: '#6B6475' }}>A plan says what share of a cost (for example a person's pay) belongs to each grant, from time sheets or another written basis. Using a plan moves that share of a cost already booked onto each grant's budget line; each grant fund then owes the fund that paid.</p>
      {plans.map((plan) => {
        const mine = shares.filter((x) => x.plan_id === plan.id)
        const t = sharesTotal(mine.map((x) => Number(x.percent)))
        return (
          <section key={plan.id} style={box}>
            <h2 style={{ marginTop: 0, fontSize: 18 }}>{plan.name} · {plan.status}</h2>
            {plan.basis ? <p style={{ fontSize: 13, color: '#6B6475' }}>Basis: {plan.basis}</p> : null}
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>Fund</th><th style={th}>Budget line</th><th style={th}>Share</th><th style={th}></th></tr></thead>
              <tbody>{mine.map((x) => (
                <tr key={x.id}><td style={td}>{fundName.get(x.fund_id)}</td><td style={td}>{x.budget_line_id ? blName.get(x.budget_line_id) : ''}</td><td style={td}>{Number(x.percent)}%</td>
                  <td style={td}>{plan.status === 'draft' && setup ? <form action={removeAllocationShare}><input type="hidden" name="share_id" value={x.id} /><button style={dangerButton}>Remove</button></form> : null}</td></tr>))}
                <tr><td style={{ ...td, fontWeight: 600 }}>Total</td><td style={td}></td><td style={{ ...td, color: t.ok ? undefined : '#9B1C1C' }}>{t.total}%</td><td style={td}></td></tr>
              </tbody>
            </table>
            {plan.status === 'draft' && setup ? (
              <form action={addAllocationShare} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 100px auto', gap: 8, marginTop: 8 }}>
                <input type="hidden" name="plan_id" value={plan.id} />
                <select style={input} name="fund_id" required defaultValue="" aria-label="Fund"><option value="" disabled>Fund</option>{activeFunds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>
                <select style={input} name="budget_line_id" defaultValue="" aria-label="Budget line"><option value="">No budget line (not a grant)</option>{budgetLines.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select>
                <input style={input} name="percent" required placeholder="%" inputMode="decimal" aria-label="Percent" />
                <button style={quietButton}>Add share</button>
              </form>) : null}
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              {plan.status === 'draft' && role === 'approver' && plan.created_by !== user.id ? <form action={approveAllocationPlan}><input type="hidden" name="plan_id" value={plan.id} /><button style={button}>Approve plan</button></form> : null}
              {plan.status === 'approved' && (role === 'approver' || setup) ? <form action={retireAllocationPlan}><input type="hidden" name="plan_id" value={plan.id} /><button style={quietButton}>Retire plan</button></form> : null}
            </div>
            {plan.status === 'approved' && canEnter(role) ? (
              <form action={draftAllocation} style={{ display: 'grid', gridTemplateColumns: '140px 1fr 1fr 120px 130px 1fr auto', gap: 8, marginTop: 12, alignItems: 'end' }}>
                <input type="hidden" name="plan_id" value={plan.id} />
                <label style={{ fontSize: 13 }}>Date<input style={input} type="date" name="entry_date" required defaultValue={today} /></label>
                <label style={{ fontSize: 13 }}>Cost account<select style={input} name="account_id" required defaultValue="">{[<option key="" value="" disabled>Choose</option>, ...expense.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)]}</select></label>
                <label style={{ fontSize: 13 }}>Booked in fund<select style={input} name="from_fund_id" required defaultValue={activeFunds.find((f) => f.name.toLowerCase().includes('unrestricted'))?.id ?? ''}>{activeFunds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
                <label style={{ fontSize: 13 }}>Amount<input style={input} name="amount" required inputMode="decimal" /></label>
                <label style={{ fontSize: 13 }}>Class<select style={input} name="functional_class" defaultValue="program">{FUNCTIONAL_CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
                <label style={{ fontSize: 13 }}>Memo<input style={input} name="memo" placeholder="e.g. November payroll split" /></label>
                <button style={button}>Draft split</button>
              </form>) : null}
          </section>)
      })}
      {setup ? (
        <form action={createAllocationPlan} style={{ ...box, display: 'grid', gridTemplateColumns: '1fr 1fr 2fr auto', gap: 8, alignItems: 'end' }}>
          <label style={{ fontSize: 13 }}>Short code<input style={input} name="code" required /></label>
          <label style={{ fontSize: 13 }}>Name<input style={input} name="name" required /></label>
          <label style={{ fontSize: 13 }}>Basis (time sheets, effort report)<input style={input} name="basis" /></label>
          <button style={button}>New plan</button>
        </form>) : null}
    </BooksShell>
  )
}
