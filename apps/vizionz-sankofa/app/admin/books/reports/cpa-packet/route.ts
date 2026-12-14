// The CPA / audit packet for one fiscal year: a .zip of CSV files plus a
// README. Runs as the signed-in person, so the database refuses anyone without
// finance access. Tax IDs stay masked. Support files themselves are not inside
// the zip (size limits); the document index lists each one with its app link.

import { requireOperatorOrEmployee } from '@/lib/supabase/auth'
import { createClient } from '@/lib/supabase/server'
import { build1099Csv, type Tracker1099Row } from '@/lib/finance/payee-links'
import {
  cashCsv, centsToDollars, classRowsCsv, cpaReadme, fiscalSetting, fiscalYearLabel, fiscalYearRange, functionalCsv, rowsToCsv, sefaCsv,
  type CashRow, type ClassRow, type FunctionalRow, type OpenItem, type SefaRow,
} from '@/lib/finance/reports'
import { buildZip, type ZipEntry } from '@/lib/finance/zip'

export const dynamic = 'force-dynamic'

type Row = Record<string, unknown>
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v))
const d = (v: unknown) => centsToDollars(v === null || v === undefined ? null : Number(v))

export async function GET(request: Request) {
  await requireOperatorOrEmployee()
  const supabase = await createClient()
  const { data: role } = await supabase.rpc('vs_fin_role')
  if (!role) return new Response('Not allowed', { status: 403 })
  const fy = Number(new URL(request.url).searchParams.get('fy'))
  if (!Number.isInteger(fy) || fy < 2000 || fy > 2100) return new Response('Choose a fiscal year', { status: 400 })

  const { data: settings } = await supabase.from('vs_fin_settings').select('fiscal_year_start_month').eq('id', 1).maybeSingle()
  const { startMonth, assumed } = fiscalSetting((settings as { fiscal_year_start_month: number | null } | null)?.fiscal_year_start_month)
  const { start, end } = fiscalYearRange(fy, startMonth)
  const label = fiscalYearLabel(fy, startMonth)
  const calendarYears = [...new Set([Number(start.slice(0, 4)), Number(end.slice(0, 4))])]

  const [tb, gl, pos, act, fn, cf, sefa, docs, items, recs, periods, yearEvents, awards, ...t1099] = await Promise.all([
    supabase.rpc('vs_fin_trial_balance', { p_from: start, p_to: end, p_fund_id: null }),
    supabase.rpc('vs_fin_general_ledger', { p_from: start, p_to: end }),
    supabase.rpc('vs_fin_statement_position', { p_as_of: end }),
    supabase.rpc('vs_fin_statement_activities', { p_from: start, p_to: end }),
    supabase.rpc('vs_fin_statement_functional', { p_from: start, p_to: end }),
    supabase.rpc('vs_fin_statement_cash_flows', { p_from: start, p_to: end }),
    supabase.rpc('vs_fin_sefa', { p_from: start, p_to: end }),
    supabase.rpc('vs_fin_support_documents', { p_from: start, p_to: end }),
    supabase.rpc('vs_fin_open_items', { p_fy: fy }),
    supabase.from('vs_fin_reconciliations').select('period_month, status, statement_beginning_cents, statement_ending_cents, book_balance_cents, outstanding_net_cents, difference_cents, uncleared_count, problems, prepared_at, signed_off_at, vs_fin_bank_accounts(display_name, account_last4)')
      .gte('period_month', start).lte('period_month', end).order('period_month'),
    supabase.from('vs_fin_period_events').select('period_month, action, reason, occurred_at').gte('period_month', start).lte('period_month', end).order('occurred_at'),
    supabase.from('vs_fin_year_close_events').select('action, reason, occurred_at').eq('fiscal_year', fy),
    supabase.from('vs_fin_awards').select('id, code, name, funder_name').order('code'),
    ...calendarYears.map((y) => supabase.rpc('vs_fin_1099_tracker', { p_year: y })),
  ])
  const failed = [tb, gl, pos, act, fn, cf, sefa, docs, items].find((r) => r.error)
  if (failed?.error) return new Response('The packet could not be built: ' + failed.error.message.replace(/^ERROR:\s*/, ''), { status: 400 })

  const files: ZipEntry[] = []
  const add = (name: string, content: string) => files.push({ name, content })

  add('01-trial-balance.csv', rowsToCsv(['Account', 'Name', 'Type', 'Normal balance', 'Debits', 'Credits', 'Balance'],
    ((tb.data ?? []) as Row[]).map((r) => [s(r.code), s(r.name), s(r.account_type), s(r.normal_balance), d(r.debit_cents), d(r.credit_cents), d(r.balance_cents)])))
  add('02-general-ledger.csv', rowsToCsv(['Entry', 'Date', 'Source', 'Memo', 'Line', 'Account', 'Account name', 'Fund', 'Function', 'Budget line', 'Payee',
    'Debit', 'Credit', 'Line description', 'Entered by', 'Approved by', 'Approved at (UTC)', 'Support files'],
    ((gl.data ?? []) as Row[]).map((r) => [s(r.entry_number), s(r.entry_date), s(r.source_type), s(r.memo), s(r.line_no), s(r.code), s(r.account_name), s(r.fund_code),
      s(r.functional_class), s(r.budget_line), s(r.payee_name), d(r.debit_cents), d(r.credit_cents), s(r.description), s(r.entered_by), s(r.approved_by), s(r.approved_at), s(r.doc_count)])))
  add('03-statement-of-financial-position.csv', classRowsCsv('As of ' + end, (pos.data ?? []) as ClassRow[]))
  add('04-statement-of-activities.csv', classRowsCsv(label, (act.data ?? []) as ClassRow[]))
  add('05-statement-of-functional-expenses.csv', functionalCsv((fn.data ?? []) as FunctionalRow[]))
  add('06-statement-of-cash-flows.csv', cashCsv((cf.data ?? []) as CashRow[]))
  add('07-sefa.csv', sefaCsv((sefa.data ?? []) as SefaRow[]))

  // Budget vs actual for every award (the year's spending against each budget line).
  const awardRows = (awards.data ?? []) as { id: string; code: string; name: string; funder_name: string }[]
  const bva: (string | number)[][] = []
  for (const a of awardRows) {
    const { data } = await supabase.rpc('vs_fin_award_period_budget', { p_award: a.id, p_from: start, p_to: end })
    for (const r of (data ?? []) as Row[]) {
      bva.push([a.funder_name, a.name, s(r.line_code), s(r.name), r.is_confirmed === false ? 'no' : r.is_confirmed === true ? 'yes' : '', d(r.budget_cents), d(r.period_cents), d(r.to_date_cents), d(r.remaining_cents)])
    }
  }
  add('08-budget-vs-actual.csv', rowsToCsv(['Funder', 'Award', 'Line', 'Budget line', 'Budget confirmed', 'Budget', 'Spent this year', 'Spent award to date', 'Remaining'], bva))

  add('09-bank-reconciliations.csv', rowsToCsv(['Month', 'Account', 'Status', 'Statement beginning', 'Statement ending', 'Book balance', 'Outstanding', 'Difference', 'Uncleared lines', 'Problems', 'Prepared (UTC)', 'Signed off (UTC)'],
    ((recs.data ?? []) as Row[]).map((r) => {
      const acct = r.vs_fin_bank_accounts as { display_name?: string; account_last4?: string } | null
      return [s(r.period_month).slice(0, 7), acct ? s(acct.display_name) + ' ...' + s(acct.account_last4) : '', s(r.status), d(r.statement_beginning_cents), d(r.statement_ending_cents),
        d(r.book_balance_cents), d(r.outstanding_net_cents), d(r.difference_cents), s(r.uncleared_count), Array.isArray(r.problems) ? r.problems.join('; ') : '', s(r.prepared_at), s(r.signed_off_at)]
    })))
  calendarYears.forEach((y, i) => {
    const res = t1099[i]
    add('10-1099-worksheet-' + y + '.csv', res && !res.error ? build1099Csv(y, (res.data ?? []) as Tracker1099Row[]) : rowsToCsv(['Note'], [['The 1099 worksheet for ' + y + ' could not be loaded with your role.']]))
  })
  add('11-support-document-index.csv', rowsToCsv(['Document', 'Type', 'File name', 'Status', 'SHA-256', 'Uploaded (UTC)', 'Linked to', 'Linked date', 'Open in the app'],
    ((docs.data ?? []) as Row[]).map((r) => [s(r.document_id), s(r.doc_type), s(r.file_name), s(r.status), s(r.sha256), s(r.uploaded_at), s(r.linked_to), s(r.linked_date), '/admin/books/documents/' + s(r.document_id)])))
  add('12-close-history.csv', rowsToCsv(['When (UTC)', 'What', 'Period', 'Reason or note'], [
    ...((periods.data ?? []) as Row[]).map((r) => [s(r.occurred_at), 'month ' + s(r.action), s(r.period_month).slice(0, 7), s(r.reason)]),
    ...((yearEvents.data ?? []) as Row[]).map((r) => [s(r.occurred_at), 'year ' + s(r.action), 'FY ' + fy, s(r.reason)]),
  ]))
  const openItems = (items.data ?? []) as OpenItem[]
  add('13-open-items.csv', rowsToCsv(['Area', 'Item', 'Detail', 'Blocks the year close'], openItems.map((o) => [o.area, o.item, o.detail, o.blocks_close ? 'yes' : 'no'])))

  const { data: close } = await supabase.from('vs_fin_year_closes').select('status').eq('fiscal_year', fy).maybeSingle()
  const readme = cpaReadme({ fy, label, assumed, generatedAt: new Date().toISOString(), files: files.map((f) => f.name), openItems, closed: (close as { status?: string } | null)?.status === 'closed' })
  const zip = buildZip([{ name: '00-README.txt', content: readme }, ...files])
  await supabase.rpc('vs_log_event', { p_action: 'EXPORT', p_table_name: 'vs_fin_cpa_packet', p_record_id: String(fy), p_details: { files: files.length + 1 } })
  return new Response(zip as unknown as BodyInit, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="vs-cpa-packet-fy' + fy + '.zip"',
      'Cache-Control': 'no-store',
    },
  })
}
