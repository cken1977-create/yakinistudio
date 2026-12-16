// /admin/books/grants · every award: budget status, spent, requested, received.

import Link from 'next/link'
import { formatCents } from '@/lib/finance/money'
import { AWARD_KINDS, PAYMENT_BASES, canSetUpAwards } from '@/lib/finance/grants'
import { createAward } from '../../actions/grants'
import { loadFinanceContext, firstParam } from '../_data'
import { BooksShell, NoFinanceAccess, box, th, td, num, input, button } from '../_ui'

export const dynamic = 'force-dynamic'

type Summary = {
  award_id: string; code: string; name: string; funder_name: string; fund_id: string; fund_restriction: string; status: string
  budget_status: string; award_amount_cents: number; budget_total_cents: number; spent_cents: number; requested_cents: number
  received_cents: number; receivable_cents: number; denied_count: number; period_start: string | null; period_end: string | null
  amount_confirmed: boolean; unconfirmed_notes: string | null
}

export default async function GrantsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const { supabase, role } = await loadFinanceContext()
  const shell = { title: 'Grants and contracts', trail: [{ label: 'Books', href: '/admin/books' }, { label: 'Grants' }], role, msg: firstParam(sp.msg), error: firstParam(sp.error) }
  if (!role) return <BooksShell {...shell}><NoFinanceAccess /></BooksShell>
  const [{ data }, { data: fundRows }, { data: revRows }] = await Promise.all([
    supabase.rpc('vs_fin_award_summary'),
    supabase.from('vs_fin_funds').select('id, name, status').eq('status', 'active').order('name'),
    supabase.from('vs_fin_accounts').select('code, name').eq('account_type', 'revenue').eq('is_active', true).order('code'),
  ])
  const awards = (data ?? []) as Summary[]
  const used = new Set(awards.map((a) => a.fund_id))
  const freeFunds = ((fundRows ?? []) as { id: string; name: string }[]).filter((f) => !used.has(f.id) && !f.name.toLowerCase().includes('unrestricted'))
  const revenue = (revRows ?? []) as { code: string; name: string }[]

  return (
    <BooksShell {...shell}>
      <nav style={{ display: 'flex', gap: 16, fontSize: 14, marginBottom: 16 }}>
        <Link href="/admin/books/bills">Bills to pay</Link><Link href="/admin/books/allocations">Payroll and shared-cost splits</Link>
      </nav>
      <section style={box}>
        {awards.length === 0 ? <p style={{ margin: 0, color: '#6B6475' }}>No awards set up yet.</p> : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>Award</th><th style={th}>Funder</th><th style={th}>Period</th><th style={th}>Budget</th>
              <th style={{ ...th, textAlign: 'right' }}>Award</th><th style={{ ...th, textAlign: 'right' }}>Spent</th>
              <th style={{ ...th, textAlign: 'right' }}>Requested</th><th style={{ ...th, textAlign: 'right' }}>Received</th>
              <th style={{ ...th, textAlign: 'right' }}>Owed to us</th><th style={th}>Denied</th></tr></thead>
            <tbody>{awards.map((a) => (
              <tr key={a.award_id}>
                <td style={td}><Link href={'/admin/books/grants/' + a.award_id}>{a.name}</Link>{a.status !== 'active' ? ' (' + a.status + ')' : ''}
                  {!a.amount_confirmed || a.unconfirmed_notes ? <div style={{ fontSize: 12, color: '#9B5C00' }}>Not fully confirmed</div> : null}</td>
                <td style={td}>{a.funder_name}</td>
                <td style={td}>{a.period_start ?? '?'} to {a.period_end ?? '?'}</td>
                <td style={td}>{a.budget_status === 'approved' ? 'Approved' : 'Draft'}</td>
                <td style={num}>{formatCents(Number(a.award_amount_cents))}</td>
                <td style={num}>{formatCents(Number(a.spent_cents))}</td>
                <td style={num}>{formatCents(Number(a.requested_cents))}</td>
                <td style={num}>{formatCents(Number(a.received_cents))}</td>
                <td style={num}>{formatCents(Number(a.receivable_cents))}</td>
                <td style={td}>{a.denied_count ? <strong style={{ color: '#9B1C1C' }}>{a.denied_count}</strong> : '0'}</td>
              </tr>))}</tbody>
          </table>)}
      </section>

      {canSetUpAwards(role) ? (
        <form action={createAward} style={box}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>Set up an award</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
            <label style={{ fontSize: 13 }}>Short code<input style={input} name="code" required placeholder="city-services-fy27" /></label>
            <label style={{ fontSize: 13 }}>Award name<input style={input} name="name" required /></label>
            <label style={{ fontSize: 13 }}>Funder<input style={input} name="funder_name" required /></label>
            <label style={{ fontSize: 13 }}>Kind<select style={input} name="award_kind" defaultValue="grant">{AWARD_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select></label>
            <label style={{ fontSize: 13 }}>How it pays<select style={input} name="payment_basis" defaultValue="reimbursement">{PAYMENT_BASES.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select></label>
            <label style={{ fontSize: 13 }}>Award amount<input style={input} name="award_amount" required inputMode="decimal" /></label>
            <label style={{ fontSize: 13 }}>Starts<input style={input} type="date" name="period_start" /></label>
            <label style={{ fontSize: 13 }}>Ends<input style={input} type="date" name="period_end" /></label>
            <label style={{ fontSize: 13 }}>Federal money?<select style={input} name="is_federal" defaultValue=""><option value="">Not confirmed</option><option value="yes">Yes</option><option value="no">No</option></select></label>
            <label style={{ fontSize: 13 }}>Fund<select style={input} name="fund_id" defaultValue="new"><option value="new">Create a new fund for this award</option>
              {freeFunds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
            <label style={{ fontSize: 13 }}>New fund is<select style={input} name="restriction" defaultValue="with_donor_restrictions"><option value="with_donor_restrictions">Restricted (grant)</option><option value="without_donor_restrictions">Not restricted (contract for services)</option></select></label>
            <label style={{ fontSize: 13 }}>Income account<select style={input} name="revenue_code" defaultValue="4000">{revenue.map((r) => <option key={r.code} value={r.code}>{r.code} · {r.name}</option>)}</select></label>
            <label style={{ fontSize: 13 }}>Contract or award number<input style={input} name="external_ref" /></label>
            <label style={{ fontSize: 13 }}>Purchase order<input style={input} name="po_number" /></label>
            <label style={{ fontSize: 13 }}>Gross receipts tax % (if added on invoices)<input style={input} name="tax_rate_pct" inputMode="decimal" placeholder="0" /></label>
          </div>
          <p style={{ fontSize: 13 }}>
            <label><input type="checkbox" name="amount_confirmed" /> Amount confirmed from a signed document</label>{' '}
            <label><input type="checkbox" name="period_confirmed" /> Dates confirmed from a signed document</label>
          </p>
          <label style={{ fontSize: 13, display: 'block', marginBottom: 12 }}>What is not confirmed yet<input style={input} name="unconfirmed_notes" /></label>
          <button style={button}>Set up award</button>
        </form>) : null}
    </BooksShell>
  )
}
