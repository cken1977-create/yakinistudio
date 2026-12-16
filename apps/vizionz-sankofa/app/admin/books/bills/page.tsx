// /admin/books/bills · bills and landlord payments: entered once, approved, paid.

import Link from 'next/link'
import { formatCents } from '@/lib/finance/money'
import { canEnter } from '@/lib/finance/ledger'
import { BILL_LABELS, type BillStatus } from '@/lib/finance/grants'
import { loadFinanceContext, loadAccountsAndFunds, loadBudgetLineOptions, firstParam } from '../_data'
import { BooksShell, NoFinanceAccess, box, th, td, num } from '../_ui'
import { BillForm } from './_bill-form'

export const dynamic = 'force-dynamic'

type Bill = { id: string; bill_number: string | null; bill_date: string; due_date: string | null; description: string; amount_cents: number; status: BillStatus; vs_fin_payees: { display_name: string } | null }

export default async function BillsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const { supabase, role } = await loadFinanceContext()
  const shell = { title: 'Bills to pay', trail: [{ label: 'Books', href: '/admin/books' }, { label: 'Bills' }], role, msg: firstParam(sp.msg), error: firstParam(sp.error) }
  if (!role) return <BooksShell {...shell}><NoFinanceAccess /></BooksShell>
  const [{ data }, { data: payees }, af, budgetLines] = await Promise.all([
    supabase.from('vs_fin_bills').select('id, bill_number, bill_date, due_date, description, amount_cents, status, vs_fin_payees(display_name)').order('bill_date', { ascending: false }).limit(300),
    supabase.from('vs_fin_payees').select('id, display_name').eq('status', 'active').order('display_name'),
    loadAccountsAndFunds(supabase),
    loadBudgetLineOptions(supabase),
  ])
  const bills = (data ?? []) as unknown as Bill[]
  const open = bills.filter((b) => b.status === 'approved')
  const today = new Date().toISOString().slice(0, 10)
  const table = (rows: Bill[]) => (
    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
      <thead><tr><th style={th}>Bill date</th><th style={th}>Due</th><th style={th}>From</th><th style={th}>For</th><th style={th}>Status</th><th style={{ ...th, textAlign: 'right' }}>Amount</th></tr></thead>
      <tbody>{rows.map((b) => (
        <tr key={b.id}>
          <td style={td}><Link href={'/admin/books/bills/' + b.id}>{b.bill_date}</Link></td>
          <td style={{ ...td, color: b.status === 'approved' && b.due_date && b.due_date < today ? '#9B1C1C' : undefined }}>{b.due_date ?? ''}</td>
          <td style={td}>{b.vs_fin_payees?.display_name}</td><td style={td}>{b.description}{b.bill_number ? ' · #' + b.bill_number : ''}</td>
          <td style={td}>{BILL_LABELS[b.status]}</td><td style={num}>{formatCents(Number(b.amount_cents))}</td>
        </tr>))}</tbody>
    </table>)
  return (
    <BooksShell {...shell}>
      <section style={box}><h2 style={{ marginTop: 0, fontSize: 18 }}>Approved, not paid ({open.length}) · {formatCents(open.reduce((s, b) => s + Number(b.amount_cents), 0))}</h2>
        {open.length ? table(open) : <p style={{ color: '#6B6475' }}>Nothing owed.</p>}</section>
      <section style={box}><h2 style={{ marginTop: 0, fontSize: 18 }}>All bills</h2>{bills.length ? table(bills) : <p style={{ color: '#6B6475' }}>No bills yet.</p>}</section>
      {canEnter(role) ? (
        <>
          <h2 style={{ fontSize: 18 }}>Enter a bill</h2>
          <BillForm v={{ payee_id: '', bill_number: '', bill_date: today, due_date: '', description: '', amount: '', lines: [] }}
            payees={(payees ?? []) as { id: string; display_name: string }[]} accounts={af.accounts} funds={af.funds} budgetLines={budgetLines} />
        </>) : null}
    </BooksShell>
  )
}
