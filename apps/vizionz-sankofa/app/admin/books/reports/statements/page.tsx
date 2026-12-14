// /admin/books/reports/statements · the four nonprofit financial statements
// for one fiscal year, printable, each with a CSV download.

import Link from 'next/link'
import { PrintButton } from '@/app/admin/reports/PrintButton'
import { PRINT_CSS } from '@/app/admin/reports/parts'
import { statementWarnings, type CashRow, type ClassRow, type FunctionalRow } from '@/lib/finance/reports'
import { loadFinanceContext, firstParam } from '../../_data'
import { BooksShell, NoFinanceAccess, box } from '../../_ui'
import { loadFiscal } from '../_fiscal'
import { CashTable, ClassTable, FunctionalTable } from '../_tables'

export const dynamic = 'force-dynamic'

export default async function StatementsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const { supabase, role } = await loadFinanceContext()
  const shell = { title: 'Financial statements', trail: [{ label: 'Books', href: '/admin/books' }, { label: 'Reports', href: '/admin/books/reports' }, { label: 'Statements' }], role }
  if (!role) return <BooksShell {...shell}><NoFinanceAccess /></BooksShell>
  const f = await loadFiscal(supabase, firstParam(sp.fy))
  const { start, end } = f.range
  const [pos, act, fn, cf] = await Promise.all([
    supabase.rpc('vs_fin_statement_position', { p_as_of: end }),
    supabase.rpc('vs_fin_statement_activities', { p_from: start, p_to: end }),
    supabase.rpc('vs_fin_statement_functional', { p_from: start, p_to: end }),
    supabase.rpc('vs_fin_statement_cash_flows', { p_from: start, p_to: end }),
  ])
  const err = pos.error ?? act.error ?? fn.error ?? cf.error
  if (err) return <BooksShell {...shell} error={err.message}><p>The statements could not be loaded.</p></BooksShell>
  const position = (pos.data ?? []) as ClassRow[]
  const activities = (act.data ?? []) as ClassRow[]
  const functional = (fn.data ?? []) as FunctionalRow[]
  const cash = (cf.data ?? []) as CashRow[]
  const warnings = statementWarnings({ position, activities, functional, cash, assumed: f.assumed })
  const today = f.today
  return (
    <BooksShell {...shell}>
      <style>{PRINT_CSS}</style>
      <div className="vs-no-print" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <form style={{ display: 'flex', gap: 8 }}>
          <select name="fy" defaultValue={f.fy} aria-label="Fiscal year">{f.options.map((y) => <option key={y} value={y}>FY {y}</option>)}</select>
          <button>Show</button>
        </form>
        <PrintButton />
        <a href={'/admin/books/reports/cpa-packet?fy=' + f.fy}>Download all as CSV (CPA packet)</a>
        <Link href={'/admin/books/reports?fy=' + f.fy}>Back to reports</Link>
      </div>
      <p style={{ fontSize: 14 }}>
        <strong>Vizionz Sankofa</strong> · {f.label} ({start} to {end}) · position as of {end}
        {end > today ? <> · <strong>the year is not over yet; figures are to date</strong></> : null}
        {' '}· prepared from posted entries only, not audited.
      </p>
      {warnings.length ? <ul role="alert" style={{ ...box, background: '#FFF4E5', borderColor: '#F3C98B', paddingLeft: 32 }}>{warnings.map((w) => <li key={w}>{w}</li>)}</ul> : null}
      <ClassTable title={'Statement of financial position as of ' + end} rows={position} testId="statement-position" />
      <ClassTable title={'Statement of activities, ' + f.label} rows={activities} testId="statement-activities" />
      <FunctionalTable rows={functional} />
      <CashTable rows={cash} />
    </BooksShell>
  )
}
