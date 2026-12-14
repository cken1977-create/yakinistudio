// The bill form, used for new bills and for editing your own draft.

import { saveBill } from '../../actions/grants'
import { FUNCTIONAL_CLASSES, type LedgerAccount, type LedgerFund } from '@/lib/finance/ledger'
import { box, input, button, th, td } from '../_ui'
import type { BudgetLineOption } from '../_data'

export type BillFormLine = { account_id: string; fund_id: string; budget_line_id: string; functional_class: string; amount: string; description: string }
export type BillFormValues = { id?: string; payee_id: string; bill_number: string; bill_date: string; due_date: string; description: string; amount: string; lines: BillFormLine[] }

export function BillForm({ v, payees, accounts, funds, budgetLines }: {
  v: BillFormValues; payees: { id: string; display_name: string }[]; accounts: LedgerAccount[]; funds: LedgerFund[]; budgetLines: BudgetLineOption[]
}) {
  const rows = [...v.lines]
  while (rows.length < 5) rows.push({ account_id: '', fund_id: '', budget_line_id: '', functional_class: '', amount: '', description: '' })
  return (
    <form action={saveBill} style={box}>
      {v.id ? <input type="hidden" name="bill_id" value={v.id} /> : null}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 12 }}>
        <label style={{ fontSize: 13 }}>From (payee)<select style={input} name="payee_id" required defaultValue={v.payee_id}><option value="" disabled>Choose</option>
          {payees.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</select></label>
        <label style={{ fontSize: 13 }}>Bill or invoice number<input style={input} name="bill_number" defaultValue={v.bill_number} /></label>
        <label style={{ fontSize: 13 }}>Amount<input style={input} name="amount" required defaultValue={v.amount} inputMode="decimal" /></label>
        <label style={{ fontSize: 13 }}>Bill date<input style={input} type="date" name="bill_date" required defaultValue={v.bill_date} /></label>
        <label style={{ fontSize: 13 }}>Due<input style={input} type="date" name="due_date" defaultValue={v.due_date} /></label>
        <label style={{ fontSize: 13 }}>What it is for<input style={input} name="description" required defaultValue={v.description} /></label>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr><th style={th}>Account</th><th style={th}>Fund</th><th style={th}>Grant budget line</th><th style={th}>Class</th><th style={th}>Amount</th><th style={th}>Note</th></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={i}>
            <td style={td}><select style={input} name={'account_' + i} defaultValue={r.account_id} aria-label={'Line ' + (i + 1) + ' account'}><option value=""></option>
              {accounts.filter((a) => a.is_active).map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></td>
            <td style={td}><select style={input} name={'fund_' + i} defaultValue={r.fund_id} aria-label={'Line ' + (i + 1) + ' fund'}><option value=""></option>
              {funds.filter((f) => f.status === 'active').map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></td>
            <td style={td}><select style={input} name={'budget_' + i} defaultValue={r.budget_line_id} aria-label={'Line ' + (i + 1) + ' budget line'}><option value="">None</option>
              {budgetLines.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></td>
            <td style={{ ...td, width: 130 }}><select style={input} name={'class_' + i} defaultValue={r.functional_class} aria-label={'Line ' + (i + 1) + ' class'}><option value=""></option>
              {FUNCTIONAL_CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}</select></td>
            <td style={{ ...td, width: 110 }}><input style={input} name={'amount_' + i} defaultValue={r.amount} inputMode="decimal" aria-label={'Line ' + (i + 1) + ' amount'} /></td>
            <td style={td}><input style={input} name={'desc_' + i} defaultValue={r.description} aria-label={'Line ' + (i + 1) + ' note'} /></td>
          </tr>))}</tbody>
      </table>
      <p style={{ fontSize: 13, color: '#6B6475' }}>Lines must add up to the bill. Costs on a grant's fund need that grant's budget line. Once submitted, someone other than you approves it.</p>
      <button style={button}>Save draft bill</button>
    </form>
  )
}
