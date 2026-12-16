// /admin/books/reports/sefa · schedule of expenditures of federal awards.

import Link from 'next/link'
import { PrintButton } from '@/app/admin/reports/PrintButton'
import { PRINT_CSS } from '@/app/admin/reports/parts'
import { formatCents } from '@/lib/finance/money'
import type { SefaRow } from '@/lib/finance/reports'
import { loadFinanceContext, firstParam } from '../../_data'
import { BooksShell, NoFinanceAccess, box, th, td, num } from '../../_ui'
import { loadFiscal } from '../_fiscal'

export const dynamic = 'force-dynamic'

type Summary = { federal_cents: number; unconfirmed_cents: number; threshold_cents: number; single_audit_likely: boolean; single_audit_possible: boolean }

export default async function SefaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const { supabase, role } = await loadFinanceContext()
  const shell = { title: 'Federal awards (SEFA)', trail: [{ label: 'Books', href: '/admin/books' }, { label: 'Reports', href: '/admin/books/reports' }, { label: 'SEFA' }], role }
  if (!role) return <BooksShell {...shell}><NoFinanceAccess /></BooksShell>
  const f = await loadFiscal(supabase, firstParam(sp.fy))
  const [rows, sum] = await Promise.all([
    supabase.rpc('vs_fin_sefa', { p_from: f.range.start, p_to: f.range.end }),
    supabase.rpc('vs_fin_sefa_summary', { p_fy: f.fy }),
  ])
  if (rows.error || sum.error) return <BooksShell {...shell} error={(rows.error ?? sum.error)?.message}><p>The schedule could not be loaded.</p></BooksShell>
  const list = (rows.data ?? []) as SefaRow[]
  const s = ((sum.data ?? []) as Summary[])[0]
  const federal = list.filter((r) => r.federal_status === 'federal')
  const unconfirmed = list.filter((r) => r.federal_status !== 'federal')
  const table = (items: SefaRow[]) => (
    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
      <thead><tr><th style={th}>Grantor / pass-through entity</th><th style={th}>Program or award</th><th style={th}>Assistance listing</th><th style={th}>Pass-through award number</th>
        <th style={{ ...th, textAlign: 'right' }}>Expenditures</th><th style={{ ...th, textAlign: 'right' }}>To subrecipients</th></tr></thead>
      <tbody>{items.map((r) => <tr key={r.award_id}><td style={td}>{r.funder_name}</td><td style={td}>{r.award_name}</td><td style={td}>{r.assistance_listing ?? <em>unknown</em>}</td>
        <td style={td}>{r.external_ref ?? <em>unknown</em>}</td><td style={num}>{formatCents(Number(r.expenditures_cents))}</td><td style={num}>{r.subrecipient_cents === null ? <em>not tracked</em> : formatCents(Number(r.subrecipient_cents))}</td></tr>)}
        <tr><td style={{ ...td, fontWeight: 600 }} colSpan={4}>Total</td><td style={{ ...num, fontWeight: 600 }}>{formatCents(items.reduce((n, r) => n + Number(r.expenditures_cents), 0))}</td><td style={td}></td></tr>
      </tbody>
    </table>
  )
  return (
    <BooksShell {...shell}>
      <style>{PRINT_CSS}</style>
      <div className="vs-no-print" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <form style={{ display: 'flex', gap: 8 }}>
          <select name="fy" defaultValue={f.fy} aria-label="Fiscal year">{f.options.map((y) => <option key={y} value={y}>FY {y}</option>)}</select>
          <button>Show</button>
        </form>
        <PrintButton />
        <Link href={'/admin/books/reports?fy=' + f.fy}>Back to reports</Link>
      </div>
      <p style={{ fontSize: 14 }}><strong>Vizionz Sankofa</strong> · Schedule of expenditures of federal awards · {f.label} ({f.range.start} to {f.range.end}){f.assumed ? ' · fiscal year start not confirmed (July assumed)' : ''}</p>
      {s ? (
        <p style={box}>
          Federal expenditures: <strong>{formatCents(Number(s.federal_cents))}</strong>. Single audit threshold for this year: {formatCents(Number(s.threshold_cents))}.{' '}
          {s.single_audit_likely ? <strong>A single audit is likely required. Tell the CPA now.</strong>
            : s.single_audit_possible ? <strong>A single audit could be required once the awards below are confirmed.</strong>
            : 'Below the threshold.'}
        </p>
      ) : null}
      <section style={box} data-testid="sefa-federal">
        <h2 style={{ fontSize: 18, marginTop: 0 }}>Federal awards</h2>
        {federal.length ? table(federal) : <p>No spending on awards marked federal in this year.</p>}
      </section>
      {unconfirmed.length ? (
        <section style={{ ...box, borderColor: '#F3C98B' }} data-testid="sefa-unconfirmed">
          <h2 style={{ fontSize: 18, marginTop: 0 }}>Not confirmed federal or not</h2>
          <p style={{ fontSize: 14, marginTop: 0 }}>These awards had spending but nobody has confirmed from the award letter whether the money is federal. Set it on the award in Grants. The year cannot close until each is answered.</p>
          {table(unconfirmed)}
        </section>
      ) : null}
      <p style={{ fontSize: 13, color: '#6B6475' }}>Notes for the CPA: prepared on the same basis as the general ledger (accrual, posted entries only). Amounts passed through to subrecipients are not tracked in these books. Whether the 10% de minimis indirect cost rate was elected is not recorded here.</p>
    </BooksShell>
  )
}
