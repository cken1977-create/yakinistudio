// Reports and year-end: shared rules for the statements, SEFA, funder packets
// and the CPA packet. Pure functions (no database), mirrored by the SQL.

import { csvCell } from './payee-links'

export const ASSUMED_FY_START_MONTH = 7
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export function monthName(m: number): string {
  return MONTHS[m - 1] ?? ''
}

const pad = (n: number) => String(n).padStart(2, '0')
function lastDay(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/** A fiscal year is named for the calendar year it ends in (July 2026 – June 2027 = FY 2027). */
export function fiscalYearRange(fy: number, startMonth: number): { start: string; end: string } {
  const sy = startMonth === 1 ? fy : fy - 1
  const endMonth = startMonth === 1 ? 12 : startMonth - 1
  return { start: sy + '-' + pad(startMonth) + '-01', end: fy + '-' + pad(endMonth) + '-' + pad(lastDay(fy, endMonth)) }
}

export function fiscalYearOf(isoDate: string, startMonth: number): number {
  const [y, m] = isoDate.split('-').map(Number)
  return startMonth === 1 ? y : m >= startMonth ? y + 1 : y
}

/** The effective start month, and whether it is only assumed (setting not confirmed). */
export function fiscalSetting(stored: number | null | undefined): { startMonth: number; assumed: boolean } {
  return Number.isInteger(stored) && (stored as number) >= 1 && (stored as number) <= 12
    ? { startMonth: stored as number, assumed: false }
    : { startMonth: ASSUMED_FY_START_MONTH, assumed: true }
}

export function fiscalYearLabel(fy: number, startMonth: number): string {
  const { start, end } = fiscalYearRange(fy, startMonth)
  const f = (d: string) => monthName(Number(d.slice(5, 7))).slice(0, 3) + ' ' + d.slice(0, 4)
  return 'FY ' + fy + ' (' + f(start) + ' – ' + f(end) + ')'
}

/** Years to offer: from the first year with books (or 3 back) through the current one. */
export function fiscalYearOptions(todayIso: string, startMonth: number, firstIso?: string | null): number[] {
  const current = fiscalYearOf(todayIso, startMonth)
  const first = firstIso ? Math.min(fiscalYearOf(firstIso, startMonth), current) : current - 3
  const out: number[] = []
  for (let y = current; y >= Math.max(first, current - 15); y--) out.push(y)
  return out
}

export function parseFiscalYear(raw: string | undefined, fallback: number): number {
  const n = Number(raw)
  return Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : fallback
}

/** Single audit: $1,000,000 for fiscal years starting on or after Oct 1 2024; $750,000 before. */
export function singleAuditThresholdCents(fyStartIso: string): number {
  return fyStartIso >= '2024-10-01' ? 100000000 : 75000000
}

// ─── Statement rows (as the database returns them) ──────────────────────────

export type ClassRow = { section: string; line_key: string; label: string; without_cents: number | null; with_cents: number | null; unallocated_cents: number | null; total_cents: number; sort: number }
export type FunctionalRow = { code: string; name: string; form_990_ref: string | null; program_cents: number; management_cents: number; fundraising_cents: number; unclassified_cents: number; total_cents: number }
export type CashRow = { section: string; line_key: string; label: string; amount_cents: number; sort: number }
export type SefaRow = { award_id: string; funder_name: string; award_name: string; assistance_listing: string | null; external_ref: string | null; federal_status: string; expenditures_cents: number; subrecipient_cents: number | null }

const dollars = (c: number | null | undefined) => (c === null || c === undefined ? '' : (Number(c) / 100).toFixed(2))

export function functionalTotals(rows: FunctionalRow[]) {
  return rows.reduce((t, r) => ({
    program_cents: t.program_cents + Number(r.program_cents), management_cents: t.management_cents + Number(r.management_cents),
    fundraising_cents: t.fundraising_cents + Number(r.fundraising_cents), unclassified_cents: t.unclassified_cents + Number(r.unclassified_cents),
    total_cents: t.total_cents + Number(r.total_cents),
  }), { program_cents: 0, management_cents: 0, fundraising_cents: 0, unclassified_cents: 0, total_cents: 0 })
}

/** Plain-language warnings: anything here means the statements are not ready to hand out. */
export function statementWarnings(args: { position: ClassRow[]; activities: ClassRow[]; functional: FunctionalRow[]; cash: CashRow[]; assumed: boolean }): string[] {
  const w: string[] = []
  if (args.assumed) w.push('The fiscal year start is not confirmed; these statements assume a July 1 start.')
  const diff = args.position.find((r) => r.line_key === 'difference')
  if (diff && Number(diff.total_cents) !== 0) w.push('Assets do not equal liabilities plus net assets. Do not use these statements until this is fixed.')
  const cdiff = args.cash.find((r) => r.line_key === 'difference')
  if (cdiff && Number(cdiff.amount_cents) !== 0) w.push('The cash flow statement does not tie to the change in cash.')
  if (args.position.some((r) => r.line_key === 'unallocated')) w.push('Some opening balance is not yet allocated between restricted and unrestricted net assets.')
  if (args.activities.some((r) => r.line_key === 'unclassified')) w.push('Some expenses have no program / management / fundraising class.')
  const exp = args.activities.filter((r) => r.section === 'expenses').reduce((n, r) => n + Number(r.total_cents), 0)
  const fn = functionalTotals(args.functional).total_cents
  if (exp !== fn) w.push('Functional expenses do not tie to the statement of activities.')
  return w
}

// ─── CSV ────────────────────────────────────────────────────────────────────

export function rowsToCsv(head: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

export function classRowsCsv(title: string, rows: ClassRow[]): string {
  return rowsToCsv([title, 'Without donor restrictions', 'With donor restrictions', 'Not yet allocated', 'Total'],
    rows.map((r) => [r.label, dollars(r.without_cents), dollars(r.with_cents), dollars(r.unallocated_cents), dollars(r.total_cents)]))
}

export function functionalCsv(rows: FunctionalRow[]): string {
  const t = functionalTotals(rows)
  return rowsToCsv(['Account', 'Name', 'Form 990 line', 'Program services', 'Management and general', 'Fundraising', 'Not classified', 'Total'],
    [...rows.map((r) => [r.code, r.name, r.form_990_ref ?? '', dollars(r.program_cents), dollars(r.management_cents), dollars(r.fundraising_cents), dollars(r.unclassified_cents), dollars(r.total_cents)]),
      ['', 'Total', '', dollars(t.program_cents), dollars(t.management_cents), dollars(t.fundraising_cents), dollars(t.unclassified_cents), dollars(t.total_cents)]])
}

export function cashCsv(rows: CashRow[]): string {
  return rowsToCsv(['Section', 'Line', 'Amount'], rows.map((r) => [r.section, r.label, dollars(r.amount_cents)]))
}

export function sefaCsv(rows: SefaRow[]): string {
  return rowsToCsv(['Federal grantor / pass-through entity', 'Program or award', 'Assistance listing', 'Pass-through award number', 'Federal status', 'Expenditures', 'Passed through to subrecipients'],
    rows.map((r) => [r.funder_name, r.award_name, r.assistance_listing ?? 'unknown', r.external_ref ?? '', r.federal_status, dollars(r.expenditures_cents),
      r.subrecipient_cents === null ? 'not tracked' : dollars(r.subrecipient_cents)]))
}

export { dollars as centsToDollars }

export type OpenItem = { area: string; item: string; detail: string; blocks_close: boolean }

export function cpaReadme(args: { fy: number; label: string; assumed: boolean; generatedAt: string; files: string[]; openItems: OpenItem[]; closed: boolean }): string {
  const lines = [
    'Vizionz Sankofa - CPA / audit packet',
    args.label + (args.assumed ? '  (fiscal year start NOT CONFIRMED - assumed July 1)' : ''),
    'Generated ' + args.generatedAt + ' from the posted ledger. Year status: ' + (args.closed ? 'closed and locked' : 'OPEN (figures can still change)') + '.',
    '',
    'Files:',
    ...args.files.map((f) => '  ' + f),
    '',
    'Amounts are in dollars. Tax IDs are masked. Support documents are listed in the document index;',
    'each can be opened by signed-in finance staff from the app (Books > documents).',
    '',
    'Open or unconfirmed items (' + args.openItems.length + '):',
    ...(args.openItems.length ? args.openItems.map((o) => '  - [' + o.area + '] ' + o.item + (o.detail ? ': ' + o.detail : '')) : ['  none']),
    '',
  ]
  return lines.join('\r\n')
}
