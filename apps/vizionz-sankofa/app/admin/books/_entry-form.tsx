// The entry form, used for new drafts and for editing your own draft.

import { saveDraft } from '../actions/books'
import { FUNCTIONAL_CLASSES, type LedgerAccount, type LedgerFund } from '@/lib/finance/ledger'
import { box, input, button, th, td } from './_ui'
import type { BudgetLineOption } from './_data'

export type FormLine = { account_id: string; fund_id: string; debit: string; credit: string; functional_class: string; description: string; budget_line_id?: string }

export const FORM_ROWS = 10

export function EntryForm({ entryId, entryDate, memo, sourceType, lines, accounts, funds, budgetLines = [] }: {
  entryId?: string; entryDate: string; memo: string; sourceType: string; lines: FormLine[]
  accounts: LedgerAccount[]; funds: LedgerFund[]; budgetLines?: BudgetLineOption[]
}) {
  const rows: FormLine[] = [...lines]
  while (rows.length < Math.max(FORM_ROWS, lines.length + 2)) {
    rows.push({ account_id: '', fund_id: '', debit: '', credit: '', functional_class: '', description: '' })
  }
  const activeAccounts = accounts.filter((a) => a.is_active)
  const activeFunds = funds.filter((f) => f.status === 'active')
  return (
    <form action={saveDraft} style={box}>
      {entryId ? <input type="hidden" name="entry_id" value={entryId} /> : null}
      <input type="hidden" name="row_count" value={rows.length} />
      <div style={{ display: 'grid', gridTemplateColumns: '160px 1fr 200px', gap: 12, marginBottom: 16 }}>
        <label style={{ fontSize: 13 }}>Date<input style={input} type="date" name="entry_date" defaultValue={entryDate} required /></label>
        <label style={{ fontSize: 13 }}>Memo<input style={input} name="memo" defaultValue={memo} required maxLength={500} /></label>
        <label style={{ fontSize: 13 }}>Kind
          <select style={input} name="source_type" defaultValue={sourceType}>
            <option value="manual">Regular entry</option>
            <option value="adjustment">Adjustment</option>
            <option value="opening_balance">Opening balance</option>
          </select>
        </label>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr><th style={th}>Account</th><th style={th}>Fund</th><th style={th}>Debit</th><th style={th}>Credit</th><th style={th}>Expense class</th><th style={th}>Grant budget line</th><th style={th}>Line note</th></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={i}>
            <td style={td}><select style={input} name={'account_' + i} defaultValue={r.account_id} aria-label={'Line ' + (i + 1) + ' account'}>
              <option value=""></option>
              {activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
            </select></td>
            <td style={td}><select style={input} name={'fund_' + i} defaultValue={r.fund_id} aria-label={'Line ' + (i + 1) + ' fund'}>
              <option value=""></option>
              {activeFunds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select></td>
            <td style={{ ...td, width: 110 }}><input style={input} name={'debit_' + i} defaultValue={r.debit} inputMode="decimal" aria-label={'Line ' + (i + 1) + ' debit'} /></td>
            <td style={{ ...td, width: 110 }}><input style={input} name={'credit_' + i} defaultValue={r.credit} inputMode="decimal" aria-label={'Line ' + (i + 1) + ' credit'} /></td>
            <td style={{ ...td, width: 140 }}><select style={input} name={'class_' + i} defaultValue={r.functional_class} aria-label={'Line ' + (i + 1) + ' expense class'}>
              <option value=""></option>
              {FUNCTIONAL_CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select></td>
            <td style={td}><select style={input} name={'budget_' + i} defaultValue={r.budget_line_id ?? ''} aria-label={'Line ' + (i + 1) + ' grant budget line'}>
              <option value="">None</option>
              {budgetLines.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
            </select></td>
            <td style={td}><input style={input} name={'desc_' + i} defaultValue={r.description} aria-label={'Line ' + (i + 1) + ' note'} /></td>
          </tr>))}</tbody>
      </table>
      <p style={{ fontSize: 13, color: '#6B6475' }}>A draft can be saved unfinished. To submit it, debits must equal credits, every fund must balance on its own (use Due to / Due from other funds), every expense line needs a class, and every cost on a grant's fund needs that grant's budget line.</p>
      <button type="submit" style={button}>Save draft</button>
    </form>
  )
}
