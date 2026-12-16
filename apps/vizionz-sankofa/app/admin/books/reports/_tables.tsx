// Table pieces shared by the statement, SEFA and packet screens.

import { formatCents } from '@/lib/finance/money'
import type { CashRow, ClassRow, FunctionalRow } from '@/lib/finance/reports'
import { functionalTotals } from '@/lib/finance/reports'
import { box, th, td, num } from '../_ui'

const TOTAL_KEYS = new Set(['total_assets', 'total_liabilities', 'total_net_assets', 'total_liabilities_and_net_assets', 'change', 'ending',
  'net_operating', 'net_investing', 'net_financing', 'net_change', 'total_revenue', 'total_expenses'])
const money = (c: number | null | undefined) => (c === null || c === undefined ? '' : formatCents(Number(c)))
const bold = (key: string): React.CSSProperties => (TOTAL_KEYS.has(key) ? { fontWeight: 600, borderTop: '1px solid #999' } : {})

const SECTION_LABELS: Record<string, string> = {
  assets: 'Assets', liabilities: 'Liabilities', net_assets: 'Net assets', check: 'Check',
  revenue: 'Revenue and support', releases: 'Net assets released from restriction', expenses: 'Expenses', totals: 'Change in net assets',
  operating: 'Operating activities', investing: 'Investing activities', financing: 'Financing activities', summary: 'Cash', cash: 'Cash', other: 'Other',
}

export function ClassTable({ title, rows, testId }: { title: string; rows: ClassRow[]; testId: string }) {
  const showUnalloc = rows.some((r) => r.unallocated_cents !== null && Number(r.unallocated_cents) !== 0)
  let last = ''
  return (
    <section style={box} data-testid={testId}>
      <h2 style={{ fontSize: 18, marginTop: 0 }}>{title}</h2>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr><th style={th}></th><th style={{ ...th, textAlign: 'right' }}>Without donor restrictions</th><th style={{ ...th, textAlign: 'right' }}>With donor restrictions</th>
          {showUnalloc ? <th style={{ ...th, textAlign: 'right' }}>Not yet allocated</th> : null}<th style={{ ...th, textAlign: 'right' }}>Total</th></tr></thead>
        <tbody>{rows.flatMap((r, i) => {
          const out = []
          if (r.section !== last) { last = r.section; out.push(<tr key={'s' + i}><td style={{ ...td, fontWeight: 600, paddingTop: 12 }} colSpan={showUnalloc ? 5 : 4}>{SECTION_LABELS[r.section] ?? r.section}</td></tr>) }
          out.push(<tr key={i}><td style={{ ...td, ...bold(r.line_key) }}>{r.label}</td><td style={{ ...num, ...bold(r.line_key) }}>{money(r.without_cents)}</td>
            <td style={{ ...num, ...bold(r.line_key) }}>{money(r.with_cents)}</td>{showUnalloc ? <td style={{ ...num, ...bold(r.line_key) }}>{money(r.unallocated_cents)}</td> : null}
            <td style={{ ...num, ...bold(r.line_key) }}>{money(r.total_cents)}</td></tr>)
          return out
        })}</tbody>
      </table>
      {rows.length === 0 ? <p>No posted activity.</p> : null}
    </section>
  )
}

export function FunctionalTable({ rows }: { rows: FunctionalRow[] }) {
  const t = functionalTotals(rows)
  const showUn = t.unclassified_cents !== 0
  return (
    <section style={box} data-testid="statement-functional">
      <h2 style={{ fontSize: 18, marginTop: 0 }}>Statement of functional expenses</h2>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr><th style={th}>Expense</th><th style={th}>990 line</th><th style={{ ...th, textAlign: 'right' }}>Program services</th><th style={{ ...th, textAlign: 'right' }}>Management and general</th>
          <th style={{ ...th, textAlign: 'right' }}>Fundraising</th>{showUn ? <th style={{ ...th, textAlign: 'right' }}>Not classified</th> : null}<th style={{ ...th, textAlign: 'right' }}>Total</th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.code}><td style={td}>{r.code} {r.name}</td><td style={td}>{r.form_990_ref ?? ''}</td><td style={num}>{money(r.program_cents)}</td>
            <td style={num}>{money(r.management_cents)}</td><td style={num}>{money(r.fundraising_cents)}</td>{showUn ? <td style={num}>{money(r.unclassified_cents)}</td> : null}<td style={num}>{money(r.total_cents)}</td></tr>)}
          <tr><td style={{ ...td, fontWeight: 600 }} colSpan={2}>Total expenses</td><td style={{ ...num, fontWeight: 600 }}>{money(t.program_cents)}</td><td style={{ ...num, fontWeight: 600 }}>{money(t.management_cents)}</td>
            <td style={{ ...num, fontWeight: 600 }}>{money(t.fundraising_cents)}</td>{showUn ? <td style={{ ...num, fontWeight: 600 }}>{money(t.unclassified_cents)}</td> : null}<td style={{ ...num, fontWeight: 600 }}>{money(t.total_cents)}</td></tr>
        </tbody>
      </table>
    </section>
  )
}

export function CashTable({ rows }: { rows: CashRow[] }) {
  let last = ''
  return (
    <section style={box} data-testid="statement-cash-flows">
      <h2 style={{ fontSize: 18, marginTop: 0 }}>Statement of cash flows</h2>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}><tbody>{rows.flatMap((r, i) => {
        const out = []
        if (r.section !== last) { last = r.section; out.push(<tr key={'s' + i}><td style={{ ...td, fontWeight: 600, paddingTop: 12 }} colSpan={2}>{SECTION_LABELS[r.section] ?? r.section}</td></tr>) }
        out.push(<tr key={i}><td style={{ ...td, ...bold(r.line_key) }}>{r.label}</td><td style={{ ...num, ...bold(r.line_key) }}>{money(r.amount_cents)}</td></tr>)
        return out
      })}</tbody></table>
    </section>
  )
}
