// Loads the fiscal year setting and the chosen year for the report screens.

import { fiscalSetting, fiscalYearLabel, fiscalYearOf, fiscalYearOptions, fiscalYearRange, parseFiscalYear } from '@/lib/finance/reports'
import type { FinanceContext } from '../_data'

export async function loadFiscal(supabase: FinanceContext['supabase'], fyParam: string | undefined) {
  const [{ data: settings }, { data: first }] = await Promise.all([
    supabase.from('vs_fin_settings').select('fiscal_year_start_month, books_start_date').eq('id', 1).maybeSingle(),
    supabase.from('vs_fin_journal_entries').select('entry_date').eq('status', 'posted').order('entry_date').limit(1).maybeSingle(),
  ])
  const { startMonth, assumed } = fiscalSetting((settings as { fiscal_year_start_month: number | null } | null)?.fiscal_year_start_month)
  const today = new Date().toISOString().slice(0, 10)
  const current = fiscalYearOf(today, startMonth)
  const firstDate = (first as { entry_date: string } | null)?.entry_date ?? (settings as { books_start_date: string | null } | null)?.books_start_date ?? null
  const options = fiscalYearOptions(today, startMonth, firstDate)
  // Default: the last finished year when the books reach back that far, else the current one.
  const fy = parseFiscalYear(fyParam, options.includes(current - 1) ? current - 1 : current)
  const range = fiscalYearRange(fy, startMonth)
  return { startMonth, assumed, fy, range, options: options.includes(fy) ? options : [fy, ...options], label: fiscalYearLabel(fy, startMonth), today }
}
