// /admin/books/bills/[id] · one bill: lines, approval, payment and its invoice.

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { formatCents } from '@/lib/finance/money'
import { BILL_LABELS, billActions, type BillStatus } from '@/lib/finance/grants'
import { submitBill, approveBill, rejectBill, payBill, voidBill } from '../../../actions/grants'
import { uploadSupportDocument } from '../../../actions/banking'
import { loadFinanceContext, loadAccountsAndFunds, loadBudgetLineOptions, firstParam } from '../../_data'
import { BooksShell, NoFinanceAccess, box, th, td, num, input, button, quietButton, dangerButton } from '../../_ui'
import { BillForm } from '../_bill-form'

export const dynamic = 'force-dynamic'

type Bill = {
  id: string; payee_id: string; bill_number: string | null; bill_date: string; due_date: string | null; description: string
  amount_cents: number; status: BillStatus; entered_by: string | null; payable_entry_id: string | null; payment_entry_id: string | null
  paid_on: string | null; last_reject_reason: string | null; void_reason: string | null
}
type Line = { line_no: number; account_id: string; fund_id: string; budget_line_id: string | null; functional_class: string | null; amount_cents: number; description: string | null }

export default async function BillPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  const sp = await searchParams
  const { user, supabase, role } = await loadFinanceContext()
  const trail = [{ label: 'Books', href: '/admin/books' }, { label: 'Bills', href: '/admin/books/bills' }, { label: 'Bill' }]
  if (!role) return <BooksShell title="Bill" trail={trail} role={role}><NoFinanceAccess /></BooksShell>
  const { data } = await supabase.from('vs_fin_bills').select('*').eq('id', id).maybeSingle()
  if (!data) notFound()
  const b = data as Bill
  const [{ data: l }, { data: payees }, { data: docs }, af, budgetLines] = await Promise.all([
    supabase.from('vs_fin_bill_lines').select('line_no, account_id, fund_id, budget_line_id, functional_class, amount_cents, description').eq('bill_id', id).order('line_no'),
    supabase.from('vs_fin_payees').select('id, display_name').order('display_name'),
    supabase.from('vs_fin_documents').select('id, doc_type, file_name, status').eq('bill_id', id),
    loadAccountsAndFunds(supabase),
    loadBudgetLineOptions(supabase),
  ])
  const lines = (l ?? []) as Line[]
  const payeeList = (payees ?? []) as { id: string; display_name: string }[]
  const payee = payeeList.find((p) => p.id === b.payee_id)
  const acct = new Map(af.accounts.map((a) => [a.id, a.code + ' · ' + a.name]))
  const fund = new Map(af.funds.map((f) => [f.id, f.name]))
  const bl = new Map(budgetLines.map((x) => [x.id, x.label]))
  const can = billActions(b, role, user.id)
  let payments: { id: string; posted_on: string; description: string; check_number: string | null }[] = []
  if (can.includes('pay')) {
    const { data: t } = await supabase.from('vs_fin_bank_transactions').select('id, posted_on, description, check_number')
      .eq('amount_cents', -Number(b.amount_cents)).gte('posted_on', b.bill_date.slice(0, 8) + '01').order('posted_on').limit(50)
    const ids = ((t ?? []) as { id: string }[]).map((x) => x.id)
    const { data: m } = ids.length ? await supabase.from('vs_fin_bank_matches').select('bank_transaction_id').in('bank_transaction_id', ids).eq('active', true) : { data: [] }
    const taken = new Set(((m ?? []) as { bank_transaction_id: string }[]).map((x) => x.bank_transaction_id))
    payments = ((t ?? []) as typeof payments).filter((x) => !taken.has(x.id))
  }
  const here = '/admin/books/bills/' + id
  const cents = (v: number) => (v / 100).toFixed(2)

  return (
    <BooksShell title={'Bill · ' + formatCents(Number(b.amount_cents))} trail={[...trail.slice(0, 2), { label: b.description }]} role={role} msg={firstParam(sp.msg)} error={firstParam(sp.error)}>
      <section style={box}>
        <p style={{ marginTop: 0 }}><strong>{BILL_LABELS[b.status]}</strong> · {payee?.display_name} · {b.description}{b.bill_number ? ' · #' + b.bill_number : ''} · dated {b.bill_date}{b.due_date ? ' · due ' + b.due_date : ''}</p>
        <ul style={{ fontSize: 13, color: '#6B6475', margin: 0, paddingLeft: 18 }}>
          {b.last_reject_reason && b.status === 'draft' ? <li style={{ color: '#9B1C1C' }}>Sent back: {b.last_reject_reason}</li> : null}
          {b.payable_entry_id ? <li><Link href={'/admin/books/entries/' + b.payable_entry_id}>Payable entry</Link></li> : null}
          {b.payment_entry_id ? <li>Paid {b.paid_on} · <Link href={'/admin/books/entries/' + b.payment_entry_id}>payment entry</Link></li> : null}
          {b.void_reason ? <li>Void: {b.void_reason}</li> : null}
        </ul>
      </section>

      {can.includes('edit') ? (
        <BillForm v={{ id, payee_id: b.payee_id, bill_number: b.bill_number ?? '', bill_date: b.bill_date, due_date: b.due_date ?? '', description: b.description,
          amount: cents(Number(b.amount_cents)), lines: lines.map((x) => ({ account_id: x.account_id, fund_id: x.fund_id, budget_line_id: x.budget_line_id ?? '',
            functional_class: x.functional_class ?? '', amount: cents(Number(x.amount_cents)), description: x.description ?? '' })) }}
          payees={payeeList} accounts={af.accounts} funds={af.funds} budgetLines={budgetLines} />
      ) : (
        <section style={box}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>Account</th><th style={th}>Fund</th><th style={th}>Budget line</th><th style={th}>Class</th><th style={{ ...th, textAlign: 'right' }}>Amount</th></tr></thead>
            <tbody>{lines.map((x) => (
              <tr key={x.line_no}><td style={td}>{acct.get(x.account_id)}</td><td style={td}>{fund.get(x.fund_id)}</td><td style={td}>{x.budget_line_id ? bl.get(x.budget_line_id) : ''}</td>
                <td style={td}>{x.functional_class ?? ''}</td><td style={num}>{formatCents(Number(x.amount_cents))}</td></tr>))}</tbody>
          </table>
        </section>)}

      <section style={{ ...box, display: 'grid', gap: 12 }}>
        {can.includes('submit') ? <form action={submitBill}><input type="hidden" name="bill_id" value={id} /><button style={button}>Submit for approval</button></form> : null}
        {can.includes('approve') ? <form action={approveBill}><input type="hidden" name="bill_id" value={id} /><button style={button}>Approve bill</button></form> : null}
        {can.includes('reject') ? (
          <form action={rejectBill} style={{ display: 'flex', gap: 8 }}><input type="hidden" name="bill_id" value={id} />
            <input style={{ ...input, width: 300 }} name="reason" required placeholder="What needs fixing?" aria-label="Reason" /><button style={dangerButton}>Send back</button></form>) : null}
        {can.includes('pay') ? (payments.length ? (
          <form action={payBill} style={{ display: 'flex', gap: 8 }}><input type="hidden" name="bill_id" value={id} />
            <select style={{ ...input, width: 420 }} name="txn_id" required defaultValue="" aria-label="Bank payment"><option value="" disabled>Choose the bank payment</option>
              {payments.map((p) => <option key={p.id} value={p.id}>{p.posted_on} · {p.description}{p.check_number ? ' · check ' + p.check_number : ''}</option>)}</select>
            <button style={button}>Match payment</button></form>
        ) : <p style={{ margin: 0, fontSize: 14, color: '#6B6475' }}>No uncoded bank payment of exactly {formatCents(Number(b.amount_cents))} yet.</p>) : null}
        {can.includes('void') ? (
          <form action={voidBill} style={{ display: 'flex', gap: 8 }}><input type="hidden" name="bill_id" value={id} />
            <input style={{ ...input, width: 300 }} name="reason" required placeholder="Why void it?" aria-label="Reason" /><button style={dangerButton}>Void</button></form>) : null}
        {can.length === 0 ? <p style={{ margin: 0, color: '#6B6475' }}>Nothing for you to do here.</p> : null}
      </section>

      <section style={box}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Invoice and receipts</h2>
        <ul>{((docs ?? []) as { id: string; doc_type: string; file_name: string; status: string }[]).map((d) => <li key={d.id}>{d.doc_type} · {d.file_name} · {d.status}</li>)}</ul>
        {role !== 'reviewer' && b.status !== 'void' ? (
          <form action={uploadSupportDocument} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="hidden" name="owner" value="bill" /><input type="hidden" name="owner_id" value={id} /><input type="hidden" name="back" value={here} />
            <select style={{ ...input, width: 160 }} name="doc_type" defaultValue="invoice" aria-label="Kind"><option value="invoice">Invoice</option><option value="receipt">Receipt</option><option value="payment_agreement">Payment agreement</option></select>
            <input type="file" name="file" required aria-label="File" /><button style={quietButton}>Attach</button>
          </form>) : null}
      </section>
    </BooksShell>
  )
}
