// /admin/books/1099 · yearly 1099 tracker: who was paid enough to need a 1099,
// what is still missing to file it, and a year-end export for the CPA.

import Link from 'next/link'
import { formatCents } from '@/lib/finance/money'
import type { Tracker1099Row } from '@/lib/finance/payee-links'
import { loadFinanceContext, firstParam } from '../_data'
import { BooksShell, NoFinanceAccess, Chip, box, th, td, num } from '../_ui'

export const dynamic = 'force-dynamic'

export default async function Tracker1099Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const { supabase, role } = await loadFinanceContext()
  const thisYear = new Date().getFullYear()
  const y = Number(firstParam(sp.year))
  const year = Number.isInteger(y) && y >= 2000 && y <= thisYear + 1 ? y : thisYear - 1
  const shell = { title: '1099 tracker · ' + year, trail: [{ label: 'Books', href: '/admin/books' }, { label: '1099 tracker' }], role, msg: firstParam(sp.msg), error: firstParam(sp.error) }
  if (!role) return <BooksShell {...shell}><NoFinanceAccess /></BooksShell>
  const { data, error } = await supabase.rpc('vs_fin_1099_tracker', { p_year: year })
  const rows = ((data ?? []) as (Tracker1099Row & { payee_id: string })[]).sort((a, b) => Number(b.reportable_cents) - Number(a.reportable_cents))
  const needed = rows.filter((r) => r.over_threshold && r.form_1099_type !== 'exempt' && r.form_1099_type !== 'not_required')
  const threshold = rows[0] ? Number(rows[0].threshold_cents) : null
  return (
    <BooksShell {...shell} error={shell.error ?? (error ? error.message : undefined)}>
      <div style={box}>
        <p style={{ marginTop: 0, fontSize: 14 }}>
          {[thisYear - 3, thisYear - 2, thisYear - 1, thisYear].map((v) => <Link key={v} href={'/admin/books/1099?year=' + v} style={{ marginRight: 12, fontWeight: v === year ? 700 : 400 }}>{v}</Link>)}
          <a href={'/admin/books/1099/export?year=' + year} style={{ float: 'right' }}>Download year-end worksheet (CSV, tax IDs masked)</a>
        </p>
        <p style={{ fontSize: 14 }}>
          {threshold !== null ? <>Threshold for {year}: <strong>{formatCents(threshold)}</strong>. </> : null}
          Card payments are left out (the card company reports them). Rent is usually 1099-MISC and services 1099-NEC; the W-9 decides and the CPA confirms.
          {year >= 2026 ? ' The 2026 threshold change to $2,000 is entered for the CPA to confirm; the $600 column is kept for comparison.' : ''}
        </p>
        <p style={{ fontSize: 14 }}><strong>{needed.length}</strong> payee(s) over the threshold.</p>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Payee</th><th style={th}>Form</th><th style={{ ...th, textAlign: 'right' }}>Counted</th><th style={{ ...th, textAlign: 'right' }}>Card</th><th style={th}>Over threshold</th><th style={th}>$600+</th><th style={th}>W-9</th><th style={th}>Tax ID</th><th style={th}>Address</th><th style={th}>Open items</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.payee_id}>
              <td style={td}><Link href={'/admin/books/payees/' + r.payee_id + '?year=' + year}>{r.display_name}</Link></td>
              <td style={td}>{r.form_1099_type}</td>
              <td style={num}>{formatCents(Number(r.reportable_cents))}</td><td style={num}>{Number(r.card_cents) ? formatCents(Number(r.card_cents)) : ''}</td>
              <td style={td}>{r.over_threshold ? 'yes' : ''}</td><td style={td}>{r.over_600 ? 'yes' : ''}</td>
              <td style={td}><Chip value={r.w9_status} /></td><td style={td}>{r.tax_id_masked ?? <Chip value="missing" />}</td>
              <td style={td}>{r.address_complete ? 'complete' : <Chip value="missing" />}</td>
              <td style={td}>{r.open_items.map((o) => o.replace(':', ' ').replace(/_/g, ' ')).join(', ')}</td>
            </tr>))}</tbody>
        </table>
        {rows.length === 0 ? <p>No payments to landlords or vendors recorded for {year}.</p> : null}
      </div>
    </BooksShell>
  )
}
