// /admin/books/banking/personal · personal accounts and money moved to or from them.

import Link from 'next/link'
import { formatCents } from '@/lib/finance/money'
import { CLASSIFICATION_LABELS, type PersonalClassification } from '@/lib/finance/banking'
import { canEnter } from '@/lib/finance/ledger'
import { addPersonalAccount, flagPersonalTransfer } from '../../../actions/banking'
import { loadFinanceContext, firstParam } from '../../_data'
import { BooksShell, NoFinanceAccess, box, th, td, num, input, button, quietButton } from '../../_ui'

export const dynamic = 'force-dynamic'

type Candidate = { bank_transaction_id: string; posted_on: string; description: string; amount_cents: number; personal_account_id: string }
type Row = { id: string; bank_transaction_id: string; classification: PersonalClassification | 'unclassified'; purpose: string | null;
  vs_fin_bank_transactions: { posted_on: string; description: string; amount_cents: number } | null }

export default async function PersonalTransfersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const { supabase, role } = await loadFinanceContext()
  const shell = { title: 'Personal-account transfers', trail: [{ label: 'Books', href: '/admin/books' }, { label: 'Banking', href: '/admin/books/banking' }, { label: 'Personal transfers' }],
    role, msg: firstParam(sp.msg), error: firstParam(sp.error) }
  if (!role) return <BooksShell {...shell}><NoFinanceAccess /></BooksShell>
  const [{ data: accts }, { data: cands }, { data: rows }] = await Promise.all([
    supabase.from('vs_fin_bank_accounts').select('id, display_name, institution, holder_label').eq('ownership', 'personal').order('display_name'),
    supabase.rpc('vs_fin_personal_transfer_candidates'),
    supabase.from('vs_fin_personal_transfers').select('id, bank_transaction_id, classification, purpose, vs_fin_bank_transactions(posted_on, description, amount_cents)')
      .order('created_at', { ascending: false }).limit(200),
  ])
  const personal = (accts ?? []) as { id: string; display_name: string; institution: string; holder_label: string | null }[]
  const candidates = (cands ?? []) as Candidate[]
  const transfers = (rows ?? []) as unknown as Row[]
  const problems = await Promise.all(transfers.map(async (x) => {
    const { data } = await supabase.rpc('vs_fin_personal_transfer_problems', { p_id: x.id })
    return (data ?? []) as string[]
  }))
  const out = transfers.filter((x) => Number(x.vs_fin_bank_transactions?.amount_cents ?? 0) < 0).reduce((s, x) => s - Number(x.vs_fin_bank_transactions?.amount_cents ?? 0), 0)
  const inn = transfers.filter((x) => Number(x.vs_fin_bank_transactions?.amount_cents ?? 0) > 0).reduce((s, x) => s + Number(x.vs_fin_bank_transactions?.amount_cents ?? 0), 0)
  const canSetup = role === 'finance_admin' || role === 'bookkeeper'

  return (
    <BooksShell {...shell}>
      <section style={box}>
        <p style={{ marginTop: 0, fontSize: 14 }}>Every transfer to or from a personal account must be one of: payroll, a reimbursement with receipts attached, an officer advance or loan with board approval on file, or a repayment. Anything else is due from officer and shows on every Books screen until it is cleared. An unresolved transfer blocks its month from closing.</p>
        <p style={{ fontSize: 14, margin: 0 }}>Flagged so far: out {formatCents(out)} · in {formatCents(inn)}</p>
      </section>
      <section style={box}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Flagged transfers</h2>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Date</th><th style={th}>Bank line</th><th style={{ ...th, textAlign: 'right' }}>Amount</th><th style={th}>Classification</th><th style={th}>Still open</th></tr></thead>
          <tbody>{transfers.map((x, i) => (
            <tr key={x.id}><td style={td}>{x.vs_fin_bank_transactions?.posted_on}</td>
              <td style={td}><Link href={'/admin/books/banking/lines/' + x.bank_transaction_id}>{x.vs_fin_bank_transactions?.description}</Link></td>
              <td style={num}>{formatCents(Number(x.vs_fin_bank_transactions?.amount_cents ?? 0))}</td>
              <td style={td}>{CLASSIFICATION_LABELS[x.classification].split(' (')[0]}</td>
              <td style={td}>{problems[i].length ? problems[i].join('; ') : 'Nothing'}</td></tr>))}</tbody>
        </table>
        {transfers.length === 0 ? <p style={{ color: '#6B6475' }}>None flagged.</p> : null}
      </section>
      <section style={box}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Suggested (bank line mentions a personal account's last 4 digits)</h2>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <tbody>{candidates.map((x) => (
            <tr key={x.bank_transaction_id}><td style={td}>{x.posted_on}</td><td style={td}>{x.description}</td><td style={num}>{formatCents(Number(x.amount_cents))}</td>
              <td style={td}>{canEnter(role) ? (
                <form action={flagPersonalTransfer}><input type="hidden" name="txn_id" value={x.bank_transaction_id} />
                  <input type="hidden" name="personal_account_id" value={x.personal_account_id} /><input type="hidden" name="back" value="personal" />
                  <button style={quietButton}>Flag</button></form>) : null}</td></tr>))}</tbody>
        </table>
        {candidates.length === 0 ? <p style={{ color: '#6B6475' }}>No suggestions.</p> : null}
      </section>
      <section style={box}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Personal accounts</h2>
        <ul style={{ fontSize: 14 }}>{personal.map((x) => <li key={x.id}>{x.display_name} · {x.institution} · {x.holder_label ?? 'holder not confirmed'}</li>)}</ul>
        {canSetup ? (
          <form action={addPersonalAccount} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
            <label style={{ fontSize: 13 }}>Last 4 digits<input style={{ ...input, width: 100 }} name="last4" inputMode="numeric" maxLength={4} required /></label>
            <label style={{ fontSize: 13 }}>Bank (if known)<input style={input} name="institution" /></label>
            <label style={{ fontSize: 13 }}>Whose (if known)<input style={input} name="holder_label" /></label>
            <button style={button}>Add personal account</button>
          </form>) : null}
      </section>
    </BooksShell>
  )
}
