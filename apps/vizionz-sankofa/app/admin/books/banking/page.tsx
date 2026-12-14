// /admin/books/banking · our bank accounts, import, reconciliation status.

import Link from 'next/link'
import { formatCents } from '@/lib/finance/money'
import { IMPORT_FORMATS } from '@/lib/finance/banking'
import { canEnter } from '@/lib/finance/ledger'
import { importBankFile, setupCashAccounts } from '../../actions/banking'
import { loadFinanceContext, firstParam } from '../_data'
import { BooksShell, NoFinanceAccess, box, th, td, num, input, button } from '../_ui'

export const dynamic = 'force-dynamic'

type Bank = { id: string; code: string; display_name: string; account_last4: string; status: string; gl_account_id: string | null }
type Recon = { bank_account_id: string; period_month: string; status: string; difference_cents: number | null }

export default async function BankingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const { supabase, role } = await loadFinanceContext()
  const shell = { title: 'Banking', trail: [{ label: 'Books', href: '/admin/books' }, { label: 'Banking' }], role,
    msg: firstParam(sp.msg), error: firstParam(sp.error) }
  if (!role) return <BooksShell {...shell}><NoFinanceAccess /></BooksShell>
  const canSetup = role === 'finance_admin' || role === 'bookkeeper'
  const [{ data: b }, { data: r }] = await Promise.all([
    supabase.from('vs_fin_bank_accounts').select('id, code, display_name, account_last4, status, gl_account_id')
      .eq('ownership', 'organization').order('display_name'),
    supabase.from('vs_fin_reconciliations').select('bank_account_id, period_month, status, difference_cents')
      .order('period_month', { ascending: false }).limit(200),
  ])
  const banks = (b ?? []) as Bank[]
  const recons = (r ?? []) as Recon[]
  const counts = await Promise.all(banks.map(async (bank) => {
    const [all, latest] = await Promise.all([
      supabase.from('vs_fin_bank_transactions').select('id', { count: 'exact', head: true }).eq('bank_account_id', bank.id),
      supabase.from('vs_fin_bank_transactions').select('posted_on').eq('bank_account_id', bank.id).order('posted_on', { ascending: false }).limit(1),
    ])
    return { id: bank.id, lines: all.count ?? 0, last: (latest.data?.[0]?.posted_on as string | undefined) ?? null }
  }))
  const missingCash = banks.some((x) => !x.gl_account_id)
  const thisMonth = new Date().toISOString().slice(0, 7)

  return (
    <BooksShell {...shell}>
      <section style={box}>
        <p style={{ marginTop: 0, fontSize: 14 }}>Each month: import every account, code each bank line (or match it to an entry), get the entries approved, then reconcile and have an approver sign off. A month cannot close until all of that is done.</p>
        <p style={{ fontSize: 14, margin: 0 }}><Link href="/admin/books/banking/personal">Personal-account transfers</Link></p>
      </section>
      {missingCash && canSetup ? (
        <form action={setupCashAccounts} style={{ ...box, background: '#FFF8E6', borderColor: '#F1DCA6' }}>
          <p style={{ marginTop: 0 }}>Some bank accounts have no cash account in the ledger yet. Each one needs its own (1010 plus the last 4 digits).</p>
          <button style={button}>Set up cash accounts</button>
        </form>) : null}
      <section style={box}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Account</th><th style={th}>Status</th><th style={{ ...th, textAlign: 'right' }}>Lines on file</th><th style={th}>Latest line</th><th style={th}>Last signed reconciliation</th><th style={th}></th></tr></thead>
          <tbody>{banks.map((bank) => {
            const c = counts.find((x) => x.id === bank.id)
            const signed = recons.find((x) => x.bank_account_id === bank.id && x.status === 'signed_off')
            const month = c?.last ? c.last.slice(0, 7) : thisMonth
            return (
              <tr key={bank.id}>
                <td style={td}>{bank.display_name}</td><td style={td}>{bank.status}</td><td style={num}>{c?.lines ?? 0}</td>
                <td style={td}>{c?.last ?? 'none'}</td><td style={td}>{signed ? signed.period_month.slice(0, 7) : 'none'}</td>
                <td style={td}><Link href={'/admin/books/banking/' + bank.id + '?month=' + month}>Open month</Link></td>
              </tr>)
          })}</tbody>
        </table>
      </section>
      {canSetup ? (
        <form action={importBankFile} style={{ ...box, display: 'grid', gap: 10, maxWidth: 640 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Import a bank file</h2>
          <label style={{ fontSize: 13 }}>Account<select style={input} name="bank_account_id" required defaultValue="">
            <option value="" disabled>Choose</option>{banks.map((x) => <option key={x.id} value={x.id}>{x.display_name}</option>)}</select></label>
          <label style={{ fontSize: 13 }}>File type<select style={input} name="format" required defaultValue="">
            <option value="" disabled>Choose</option>{IMPORT_FORMATS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</select></label>
          <label style={{ fontSize: 13 }}>File<input style={input} type="file" name="file" accept=".csv,text/csv" required /></label>
          <p style={{ fontSize: 13, color: '#6B6475', margin: 0 }}>Lines already on file are skipped, so overlapping downloads are safe. Lines cannot be added to a closed or signed-off month.</p>
          <div><button style={button}>Import</button></div>
        </form>) : canEnter(role) ? <p style={box}>Only the finance admin or the bookkeeper imports bank files.</p> : null}
      <section style={box}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Recent reconciliations</h2>
        <ul style={{ fontSize: 14 }}>{recons.slice(0, 12).map((x) => {
          const bank = banks.find((y) => y.id === x.bank_account_id)
          return <li key={x.bank_account_id + x.period_month}>
            <Link href={'/admin/books/banking/' + x.bank_account_id + '?month=' + x.period_month.slice(0, 7)}>{bank?.display_name ?? 'Account'} · {x.period_month.slice(0, 7)}</Link>
            {' '}· {x.status.replace('_', ' ')}{x.difference_cents ? ' · off by ' + formatCents(Number(x.difference_cents)) : ''}</li>
        })}</ul>
        {recons.length === 0 ? <p style={{ color: '#6B6475' }}>None yet.</p> : null}
      </section>
    </BooksShell>
  )
}
