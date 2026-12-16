// VIZIONZ SANKOFA · Kupenda · read-only record tools
//
// Every number Kupenda gives comes from these queries, counted in code, never
// written by the AI. Reads use the signed-in person's own session, so the
// database's row-level rules apply. On top of that:
//   - case managers are limited in code to their own assigned clients (rule 2);
//   - money, donors, the history archive and deadlines are executive-only (rule 3),
//     enforced by TOOL_ROLES in ./access before a tool is offered or run.
// No tool here returns a client's name, contact details, date of birth or ID.

import type { SupabaseClient } from '@supabase/supabase-js'
import { scopedToCaseload, type Role } from './access'

export type RecordToolContext = {
  supabase: SupabaseClient
  role: Role
  userId?: string
  today?: string
}

export type RecordCitation = { source_type: 'records'; record_label: string; href: string }
export type RecordToolResult = { content: string; citations: RecordCitation[]; ok: boolean; error?: string }

type Row = Record<string, unknown>
type Page = PromiseLike<{ data: unknown; error: { message: string } | null }>

const PAGE = 1000
const CHUNK = 150

/** Reads every page of a query (up to max rows). */
export async function fetchAll(make: (from: number, to: number) => Page, max = 20000): Promise<Row[]> {
  const out: Row[] = []
  for (let from = 0; from < max; from += PAGE) {
    const { data, error } = await make(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    const rows = (data ?? []) as Row[]
    out.push(...rows)
    if (rows.length < PAGE) break
  }
  return out
}

/**
 * Rule 2. Returns null when the role is not limited to a caseload (row-level
 * rules still apply), or the ids of the clients assigned to this case manager.
 * A case manager with no staff record gets an empty caseload, never everyone.
 */
export async function caseloadIds(ctx: RecordToolContext): Promise<string[] | null> {
  if (!scopedToCaseload(ctx.role)) return null
  const { data: staffId, error } = await ctx.supabase.rpc('vs_current_staff_id')
  if (error || typeof staffId !== 'string' || !staffId) return []
  const rows = await fetchAll((a, b) => ctx.supabase.from('participants').select('id')
    .eq('primary_case_manager_id', staffId).is('deleted_at', null).range(a, b))
  return rows.map((r) => String(r.id))
}

/** Reads a client table, limited to the caseload when one applies. */
async function clientRows(ctx: RecordToolContext, table: string, cols: string, ids: string[] | null, idCol = 'participant_id'): Promise<Row[]> {
  if (ids === null) return fetchAll((a, b) => ctx.supabase.from(table).select(cols).range(a, b))
  const out: Row[] = []
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK)
    out.push(...await fetchAll((a, b) => ctx.supabase.from(table).select(cols).in(idCol, part).range(a, b)))
  }
  return out
}

function tally(rows: Row[], key: (r: Row) => string): [string, number][] {
  const m = new Map<string, number>()
  for (const r of rows) {
    const k = key(r) || 'not recorded'
    m.set(k, (m.get(k) ?? 0) + 1)
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1])
}

const yearOf = (v: unknown) => (typeof v === 'string' && /^\d{4}/.test(v) ? v.slice(0, 4) : '')
const n = (x: number) => x.toLocaleString('en-US')
const money = (cents: number) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
const text = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v))
const line = (pairs: [string, number][], max = 15) => pairs.slice(0, max).map(([k, c]) => k.replace(/_/g, ' ') + ': ' + n(c)).join('; ')
const byYear = (pairs: [string, number][]) => [...pairs].sort((a, b) => a[0].localeCompare(b[0])).map(([k, c]) => k + ': ' + n(c)).join('; ')

function header(ctx: RecordToolContext, ids: string[] | null): string {
  const scope = ids === null ? 'all records your account can see' : 'only the ' + n(ids.length) + ' clients assigned to you'
  return 'Counted from Vizionz Sankofa records' + (ctx.today ? ' on ' + ctx.today : '') + '. Scope: ' + scope + '.'
}

function ok(content: string, label: string, href: string): RecordToolResult {
  return { content, citations: [{ source_type: 'records', record_label: label, href }], ok: true }
}

function yearFilter(input: Record<string, unknown>): string {
  const y = typeof input.year === 'number' ? String(Math.floor(input.year)) : typeof input.year === 'string' ? input.year.trim() : ''
  return /^\d{4}$/.test(y) ? y : ''
}

// ─── count_client_records ─────────────────────────────────────────────────

export const CLIENT_RECORDS = ['participants', 'enrollments', 'case_notes', 'services', 'assessments', 'participant_documents', 'intakes'] as const

export async function countClientRecords(input: Record<string, unknown>, ctx: RecordToolContext): Promise<RecordToolResult> {
  const record = typeof input.record === 'string' ? input.record : ''
  if (!(CLIENT_RECORDS as readonly string[]).includes(record)) {
    return { content: 'record must be one of: ' + CLIENT_RECORDS.join(', '), citations: [], ok: false, error: 'bad_record' }
  }
  const year = yearFilter(input)
  const ids = record === 'intakes' ? null : await caseloadIds(ctx)
  const head = record === 'intakes'
    ? 'Counted from Vizionz Sankofa records' + (ctx.today ? ' on ' + ctx.today : '') + '. Scope: ' + (scopedToCaseload(ctx.role) ? 'only Get Help requests assigned to you' : 'all records your account can see') + '.'
    : header(ctx, ids)
  const inYear = (rows: Row[], col: string) => (year ? rows.filter((r) => yearOf(r[col]) === year) : rows)
  const out: string[] = [head, year ? 'Year: ' + year + '.' : 'All years.']

  if (record === 'participants') {
    let rows = ids === null
      ? await fetchAll((a, b) => ctx.supabase.from('participants').select('id, intake_date, created_at, status, current_stage, service_county, is_returning').is('deleted_at', null).range(a, b))
      : await clientRows(ctx, 'participants', 'id, intake_date, created_at, status, current_stage, service_county, is_returning', ids, 'id')
    rows = rows.map((r) => ({ ...r, _d: r.intake_date ?? r.created_at }))
    const y = inYear(rows, '_d')
    out.push('Clients: ' + n(y.length) + '.', 'By intake year: ' + byYear(tally(rows, (r) => yearOf(r._d))) + '.',
      'By status: ' + line(tally(y, (r) => text(r.status))) + '.', 'By stage: ' + line(tally(y, (r) => text(r.current_stage))) + '.',
      'By county: ' + line(tally(y, (r) => text(r.service_county))) + '.', 'Returning clients: ' + n(y.filter((r) => r.is_returning === true).length) + '.')
    return ok(out.join('\n'), 'Clients · counted from records', '/admin/participants')
  }
  if (record === 'enrollments') {
    const [rows, cohorts, programs] = await Promise.all([
      clientRows(ctx, 'enrollments', 'id, participant_id, cohort_id, status, enrolled_at', ids),
      fetchAll((a, b) => ctx.supabase.from('cohorts').select('id, name, program_id').range(a, b)),
      fetchAll((a, b) => ctx.supabase.from('programs').select('id, name').range(a, b)),
    ])
    const prog = new Map(programs.map((p) => [String(p.id), text(p.name)]))
    const cohortProgram = new Map(cohorts.map((c) => [String(c.id), prog.get(String(c.program_id)) ?? 'unknown program']))
    const y = inYear(rows, 'enrolled_at')
    const program = typeof input.program === 'string' ? input.program.trim().toLowerCase() : ''
    const scoped = program ? y.filter((r) => (cohortProgram.get(String(r.cohort_id)) ?? '').toLowerCase().includes(program)) : y
    out.push('Enrollments: ' + n(scoped.length) + (program ? ' (programs matching "' + program + '")' : '') + '.',
      'Distinct clients enrolled: ' + n(new Set(scoped.map((r) => String(r.participant_id))).size) + '.',
      'By program: ' + line(tally(scoped, (r) => cohortProgram.get(String(r.cohort_id)) ?? 'unknown program'), 20) + '.',
      'By status: ' + line(tally(scoped, (r) => text(r.status))) + '.',
      'By year enrolled: ' + byYear(tally(program ? rows.filter((r) => (cohortProgram.get(String(r.cohort_id)) ?? '').toLowerCase().includes(program)) : rows, (r) => yearOf(r.enrolled_at))) + '.')
    return ok(out.join('\n'), 'Enrollments · counted from records', '/admin/cohorts')
  }
  if (record === 'case_notes') {
    const rows = await clientRows(ctx, 'case_notes', 'id, participant_id, occurred_at, contact_method, next_action_due, next_action_completed', ids)
    const y = inYear(rows, 'occurred_at')
    const today = ctx.today ?? new Date().toISOString().slice(0, 10)
    const overdue = rows.filter((r) => typeof r.next_action_due === 'string' && r.next_action_due < today && r.next_action_completed !== true).length
    out.push('Case notes and contacts: ' + n(y.length) + '.', 'Clients with a note: ' + n(new Set(y.map((r) => String(r.participant_id))).size) + '.',
      'By year: ' + byYear(tally(rows, (r) => yearOf(r.occurred_at))) + '.', 'By how contact was made: ' + line(tally(y, (r) => text(r.contact_method))) + '.',
      'Follow-ups past due and not marked done: ' + n(overdue) + '.')
    return ok(out.join('\n'), 'Case notes · counted from records', '/admin/participants')
  }
  if (record === 'services') {
    const [rows, types] = await Promise.all([
      clientRows(ctx, 'services_delivered', 'id, participant_id, delivered_at, service_type_id, units, outcome, service_county', ids),
      fetchAll((a, b) => ctx.supabase.from('service_types').select('id, name').range(a, b)),
    ])
    const tn = new Map(types.map((t) => [String(t.id), text(t.name)]))
    const y = inYear(rows, 'delivered_at')
    const units = y.reduce((s, r) => s + (typeof r.units === 'number' ? r.units : Number(r.units) || 0), 0)
    out.push('Services delivered: ' + n(y.length) + ' (' + n(units) + ' units).', 'Clients served: ' + n(new Set(y.map((r) => String(r.participant_id))).size) + '.',
      'By service type: ' + line(tally(y, (r) => tn.get(String(r.service_type_id)) ?? 'unknown type'), 25) + '.',
      'By outcome: ' + line(tally(y, (r) => text(r.outcome))) + '.', 'By county: ' + line(tally(y, (r) => text(r.service_county))) + '.',
      'By year: ' + byYear(tally(rows, (r) => yearOf(r.delivered_at))) + '.')
    return ok(out.join('\n'), 'Services · counted from records', '/admin/participants')
  }
  if (record === 'assessments') {
    const rows = await clientRows(ctx, 'assessments', 'id, participant_id, assessed_at, interval', ids)
    const y = inYear(rows, 'assessed_at')
    out.push('Assessments: ' + n(y.length) + '.', 'By interval: ' + line(tally(y, (r) => text(r.interval))) + '.', 'By year: ' + byYear(tally(rows, (r) => yearOf(r.assessed_at))) + '.')
    return ok(out.join('\n'), 'Assessments · counted from records', '/admin/participants')
  }
  if (record === 'participant_documents') {
    const rows = await clientRows(ctx, 'participant_documents', 'id, participant_id, uploaded_at, category', ids)
    const y = inYear(rows, 'uploaded_at')
    out.push('Client documents: ' + n(y.length) + '.', 'By category: ' + line(tally(y, (r) => text(r.category))) + '.')
    return ok(out.join('\n'), 'Client documents · counted from records', '/admin/participants')
  }
  // intakes: case managers only see requests assigned to them (row-level rule and this filter).
  if (scopedToCaseload(ctx.role) && !ctx.userId) return ok(out.concat('Intake requests: 0.').join('\n'), 'Get Help requests · counted from records', '/admin/intakes')
  const rows = await fetchAll((a, b) => {
    let q = ctx.supabase.from('intake_requests').select('id, created_at, status, request_type, is_returning')
    if (scopedToCaseload(ctx.role) && ctx.userId) q = q.eq('assigned_to', ctx.userId)
    return q.range(a, b)
  })
  const y = inYear(rows, 'created_at')
  out.push('Get Help requests: ' + n(y.length) + '.', 'By status: ' + line(tally(y, (r) => text(r.status))) + '.',
    'By request type: ' + line(tally(y, (r) => text(r.request_type))) + '.', 'By year: ' + byYear(tally(rows, (r) => yearOf(r.created_at))) + '.')
  return ok(out.join('\n'), 'Get Help requests · counted from records', '/admin/intakes')
}

// ─── programs_overview ────────────────────────────────────────────────────

export async function programsOverview(input: Record<string, unknown>, ctx: RecordToolContext): Promise<RecordToolResult> {
  const ids = await caseloadIds(ctx)
  const [programs, cohorts, enrollments] = await Promise.all([
    fetchAll((a, b) => ctx.supabase.from('programs').select('id, name, short_name, is_active, is_public, public_description, who_we_serve, eligibility_criteria, duration_description, launched_at, retired_at').order('display_order').range(a, b)),
    fetchAll((a, b) => ctx.supabase.from('cohorts').select('id, program_id, name, start_date, end_date, status, capacity, meeting_schedule').order('start_date').range(a, b)),
    clientRows(ctx, 'enrollments', 'id, cohort_id, enrolled_at, participant_id', ids),
  ])
  const search = typeof input.program === 'string' ? input.program.trim().toLowerCase() : ''
  const perCohort = new Map<string, number>()
  for (const e of enrollments) perCohort.set(String(e.cohort_id), (perCohort.get(String(e.cohort_id)) ?? 0) + 1)
  const out: string[] = [header(ctx, ids), 'Programs: ' + n(programs.length) + ', cohorts: ' + n(cohorts.length) + '.']
  for (const p of programs) {
    const name = text(p.name)
    if (search && !name.toLowerCase().includes(search) && !text(p.short_name).toLowerCase().includes(search)) continue
    const pc = cohorts.filter((c) => String(c.program_id) === String(p.id))
    const total = pc.reduce((s, c) => s + (perCohort.get(String(c.id)) ?? 0), 0)
    out.push('', '## ' + name + (p.is_active === false ? ' (inactive)' : '') + (p.is_public ? ' · shown on the public site' : ''))
    if (p.public_description) out.push('Description: ' + text(p.public_description).slice(0, 400))
    if (p.who_we_serve) out.push('Who it serves: ' + text(p.who_we_serve).slice(0, 300))
    if (p.eligibility_criteria) out.push('Eligibility: ' + text(p.eligibility_criteria).slice(0, 300))
    if (p.duration_description) out.push('Length: ' + text(p.duration_description).slice(0, 200))
    out.push('Enrollments: ' + n(total) + ' across ' + n(pc.length) + ' cohort' + (pc.length === 1 ? '' : 's') + '.')
    for (const c of pc.slice(0, 15)) {
      out.push('- ' + text(c.name) + ': ' + text(c.status) + ', ' + text(c.start_date) + (c.end_date ? ' to ' + text(c.end_date) : '') +
        (c.capacity ? ', capacity ' + text(c.capacity) : '') + ', ' + n(perCohort.get(String(c.id)) ?? 0) + ' enrolled')
    }
  }
  return ok(out.join('\n'), 'Programs and cohorts · from records', '/admin/programs')
}

// ─── organizations_overview (no case managers) ────────────────────────────

export async function organizationsOverview(input: Record<string, unknown>, ctx: RecordToolContext): Promise<RecordToolResult> {
  const today = ctx.today ?? new Date().toISOString().slice(0, 10)
  const orgs = await fetchAll((a, b) => ctx.supabase.from('organizations').select('id, name, relationship_kind, type, level, status, next_touch_due').order('name').range(a, b))
  const search = typeof input.search === 'string' ? input.search.trim().toLowerCase() : ''
  const list = search ? orgs.filter((o) => text(o.name).toLowerCase().includes(search)) : orgs
  const soon = new Date(Date.parse(today) + 30 * 86400000).toISOString().slice(0, 10)
  const due = orgs.filter((o) => typeof o.next_touch_due === 'string' && o.next_touch_due <= soon)
  const out = ['From Vizionz Sankofa records on ' + today + '.', 'Organizations: ' + n(orgs.length) + '.',
    'By relationship: ' + line(tally(orgs, (o) => text(o.relationship_kind))) + '.', 'By type: ' + line(tally(orgs, (o) => text(o.type))) + '.',
    (search ? 'Matching "' + search + '"' : 'Names') + ': ' + list.slice(0, 60).map((o) => text(o.name) + ' (' + text(o.relationship_kind) + ')').join('; ') + (list.length > 60 ? '; and ' + (list.length - 60) + ' more' : '') + '.',
    'Follow-ups due by ' + soon + ': ' + (due.length ? due.slice(0, 20).map((o) => text(o.name) + ' on ' + text(o.next_touch_due)).join('; ') : 'none') + '.']
  return ok(out.join('\n'), 'Funders & Partners · from records', '/admin/organizations')
}

// ─── Executive-only tools (rule 3) ────────────────────────────────────────

export async function booksOverview(_input: Record<string, unknown>, ctx: RecordToolContext): Promise<RecordToolResult> {
  const today = ctx.today ?? new Date().toISOString().slice(0, 10)
  const [accounts, funds, entries, bills, payees] = await Promise.all([
    fetchAll((a, b) => ctx.supabase.from('vs_fin_accounts').select('code, name, account_type, is_active').range(a, b)),
    fetchAll((a, b) => ctx.supabase.from('vs_fin_funds').select('code, name, restriction, status').range(a, b)),
    fetchAll((a, b) => ctx.supabase.from('vs_fin_journal_entries').select('entry_date, status').range(a, b)),
    fetchAll((a, b) => ctx.supabase.from('vs_fin_bills').select('description, amount_cents, due_date, status').range(a, b)),
    fetchAll((a, b) => ctx.supabase.from('vs_fin_payees').select('payee_kind, status').range(a, b)),
  ])
  const unpaid = bills.filter((b) => !['paid', 'void'].includes(text(b.status)))
  const unpaidTotal = unpaid.reduce((s, b) => s + (Number(b.amount_cents) || 0), 0)
  const out = ['Counted from the Books on ' + today + '.',
    'Accounts: ' + n(accounts.length) + ' (' + line(tally(accounts, (a) => text(a.account_type))) + ').',
    'Funds: ' + funds.map((f) => text(f.name) + ' (' + text(f.restriction) + ', ' + text(f.status) + ')').join('; ') + '.',
    'Journal entries: ' + n(entries.length) + (entries.length ? ' (' + line(tally(entries, (e) => text(e.status))) + '; by year ' + byYear(tally(entries, (e) => yearOf(e.entry_date))) + ')' : '') + '.',
    'Bills: ' + n(bills.length) + (bills.length ? ' (' + line(tally(bills, (b) => text(b.status))) + ')' : '') + '. Unpaid: ' + n(unpaid.length) + ' totaling ' + money(unpaidTotal) + '.',
    'Unpaid bills by due date: ' + (unpaid.length ? [...unpaid].sort((a, b) => text(a.due_date).localeCompare(text(b.due_date))).slice(0, 15).map((b) => text(b.description) + ' ' + money(Number(b.amount_cents) || 0) + ' due ' + (text(b.due_date) || 'no date')).join('; ') : 'none') + '.',
    'Landlord and vendor folders: ' + n(payees.length) + ' (' + line(tally(payees, (p) => text(p.payee_kind))) + ').']
  return ok(out.join('\n'), 'Books · counted from records', '/admin/books')
}

export async function bankActivity(input: Record<string, unknown>, ctx: RecordToolContext): Promise<RecordToolResult> {
  const year = yearFilter(input)
  const month = typeof input.month === 'number' && input.month >= 1 && input.month <= 12 ? String(Math.floor(input.month)).padStart(2, '0') : ''
  const search = typeof input.search === 'string' ? input.search.trim().toLowerCase().slice(0, 60) : ''
  const [accounts, txns] = await Promise.all([
    fetchAll((a, b) => ctx.supabase.from('vs_fin_bank_accounts').select('id, display_name, institution, account_last4, status, ownership').range(a, b)),
    fetchAll((a, b) => {
      let q = ctx.supabase.from('vs_fin_bank_transactions').select('bank_account_id, posted_on, amount_cents, direction, txn_type, description, check_number, source_category')
      if (year) q = q.gte('posted_on', year + '-01-01').lte('posted_on', year + '-12-31')
      return q.order('posted_on').range(a, b)
    }, 30000),
  ])
  const rows = month ? txns.filter((t) => text(t.posted_on).slice(5, 7) === month) : txns
  const months = new Map<string, { inc: number; out: number; count: number }>()
  for (const t of rows) {
    const k = text(t.posted_on).slice(0, year ? 7 : 4)
    const m = months.get(k) ?? { inc: 0, out: 0, count: 0 }
    const c = Number(t.amount_cents) || 0
    if (c >= 0) m.inc += c; else m.out += -c
    m.count++
    months.set(k, m)
  }
  const cats = new Map<string, number>()
  for (const t of rows) { const c = Number(t.amount_cents) || 0; if (c < 0) cats.set(text(t.source_category) || 'uncategorized', (cats.get(text(t.source_category) || 'uncategorized') ?? 0) - c) }
  const totalIn = rows.reduce((s, t) => s + Math.max(0, Number(t.amount_cents) || 0), 0)
  const totalOut = rows.reduce((s, t) => s - Math.min(0, Number(t.amount_cents) || 0), 0)
  const out = ['Counted from imported bank activity' + (ctx.today ? ' on ' + ctx.today : '') + '. ' + (year ? 'Year ' + year + (month ? ', month ' + month : '') : 'All years') + '.',
    'Accounts: ' + accounts.map((a) => text(a.display_name) + (a.account_last4 ? ' ending ' + text(a.account_last4) : '') + ' (' + text(a.status) + ')').join('; ') + '.',
    'Transactions: ' + n(rows.length) + '. Money in: ' + money(totalIn) + '. Money out: ' + money(totalOut) + '. Checks: ' + n(rows.filter((t) => t.check_number).length) + '.',
    (year ? 'By month' : 'By year') + ': ' + [...months.entries()].sort().map(([k, m]) => k + ' in ' + money(m.inc) + ' / out ' + money(m.out) + ' (' + m.count + ')').join('; ') + '.',
    'Money out by category: ' + [...cats.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, c]) => k + ' ' + money(c)).join('; ') + '.']
  if (search) {
    const hits = rows.filter((t) => (text(t.description) + ' ' + text(t.source_category) + ' ' + text(t.check_number)).toLowerCase().includes(search))
    out.push('Matching "' + search + '": ' + n(hits.length) + ' transactions totaling ' + money(hits.reduce((s, t) => s + (Number(t.amount_cents) || 0), 0)) + '. ' +
      hits.slice(0, 20).map((t) => text(t.posted_on) + ' ' + money(Number(t.amount_cents) || 0) + ' ' + text(t.description).slice(0, 60) + (t.check_number ? ' check ' + text(t.check_number) : '')).join('; '))
  }
  return ok(out.join('\n'), 'Bank activity · counted from records', '/admin/books')
}

export async function awardsAndGrants(_input: Record<string, unknown>, ctx: RecordToolContext): Promise<RecordToolResult> {
  const [awards, grants] = await Promise.all([
    fetchAll((a, b) => ctx.supabase.from('vs_fin_awards').select('code, name, funder_name, award_kind, award_amount_cents, amount_confirmed, period_start, period_end, period_confirmed, status, budget_status, is_federal').range(a, b)),
    fetchAll((a, b) => ctx.supabase.from('grants').select('name, status, amount_requested, amount_awarded, amount_spent, application_due_at, period_start, period_end, next_report_due').range(a, b)),
  ])
  const out = ['From the Books and the Grants list' + (ctx.today ? ' on ' + ctx.today : '') + '.', 'Awards in the Books: ' + n(awards.length) + '.']
  for (const a of awards) {
    out.push('- ' + text(a.name) + (a.funder_name ? ' from ' + text(a.funder_name) : '') + ': ' + (a.award_amount_cents != null ? money(Number(a.award_amount_cents)) + (a.amount_confirmed ? '' : ' (amount not confirmed)') : 'amount not entered') +
      ', ' + (text(a.period_start) || '?') + ' to ' + (text(a.period_end) || '?') + (a.period_confirmed ? '' : ' (dates not confirmed)') + ', status ' + text(a.status) + ', budget ' + text(a.budget_status) + (a.is_federal ? ', federal' : ''))
  }
  out.push('Grants list: ' + n(grants.length) + '.')
  for (const g of grants) out.push('- ' + text(g.name) + ': ' + text(g.status) + (g.amount_awarded != null ? ', awarded ' + text(g.amount_awarded) : '') + (g.next_report_due ? ', next report due ' + text(g.next_report_due) : ''))
  return ok(out.join('\n'), 'Awards and grants · from records', '/admin/grants')
}

export async function historyArchiveOverview(input: Record<string, unknown>, ctx: RecordToolContext): Promise<RecordToolResult> {
  const search = typeof input.search === 'string' ? input.search.replace(/[,()*%\\:"']/g, ' ').trim().slice(0, 60) : ''
  const rows = await fetchAll((a, b) => {
    let q = ctx.supabase.from('historical_archive').select('record_date, source_program, record_type')
    if (search) q = q.ilike('searchable_text', '%' + search + '%')
    return q.range(a, b)
  }, 20000)
  const out = ['Counted from the history archive' + (ctx.today ? ' on ' + ctx.today : '') + (search ? ', records mentioning "' + search + '"' : '') + '. Counts only; the archive text holds client details and is not shown here.',
    'Records: ' + n(rows.length) + '.', 'By year: ' + byYear(tally(rows, (r) => yearOf(r.record_date))) + '.',
    'By program: ' + line(tally(rows, (r) => text(r.source_program)), 25) + '.', 'By record type: ' + line(tally(rows, (r) => text(r.record_type))) + '.']
  return ok(out.join('\n'), 'History archive · counted from records', '/admin/participants')
}

export async function upcomingDeadlines(input: Record<string, unknown>, ctx: RecordToolContext): Promise<RecordToolResult> {
  const today = ctx.today ?? new Date().toISOString().slice(0, 10)
  const days = typeof input.days === 'number' && input.days > 0 && input.days <= 365 ? Math.floor(input.days) : 60
  const end = new Date(Date.parse(today) + days * 86400000).toISOString().slice(0, 10)
  const [grants, bills, awards, orgs, tasks] = await Promise.all([
    fetchAll((a, b) => ctx.supabase.from('grants').select('name, application_due_at, next_report_due, period_end').range(a, b)),
    fetchAll((a, b) => ctx.supabase.from('vs_fin_bills').select('description, amount_cents, due_date, status').range(a, b)),
    fetchAll((a, b) => ctx.supabase.from('vs_fin_awards').select('name, period_end').range(a, b)),
    fetchAll((a, b) => ctx.supabase.from('organizations').select('name, next_touch_due').not('next_touch_due', 'is', null).range(a, b)),
    fetchAll((a, b) => ctx.supabase.from('vs_tasks').select('title, due_on, status').neq('status', 'done').range(a, b)),
  ])
  const within = (d: unknown) => typeof d === 'string' && d.slice(0, 10) <= end
  const items: [string, string][] = []
  for (const g of grants) {
    if (within(g.application_due_at)) items.push([text(g.application_due_at).slice(0, 10), 'Grant application due: ' + text(g.name)])
    if (within(g.next_report_due)) items.push([text(g.next_report_due).slice(0, 10), 'Grant report due: ' + text(g.name)])
    if (within(g.period_end) && text(g.period_end) >= today) items.push([text(g.period_end).slice(0, 10), 'Grant period ends: ' + text(g.name)])
  }
  for (const b of bills) if (!['paid', 'void'].includes(text(b.status)) && within(b.due_date)) items.push([text(b.due_date), 'Bill due: ' + text(b.description) + ' ' + money(Number(b.amount_cents) || 0)])
  for (const a of awards) if (within(a.period_end) && text(a.period_end) >= today) items.push([text(a.period_end), 'Award period ends: ' + text(a.name)])
  for (const o of orgs) if (within(o.next_touch_due)) items.push([text(o.next_touch_due), 'Follow up with: ' + text(o.name)])
  for (const t of tasks) if (within(t.due_on)) items.push([text(t.due_on), 'My Day task: ' + text(t.title)])
  items.sort((a, b) => a[0].localeCompare(b[0]))
  const out = ['From records on ' + today + ', through ' + end + ' (past-due items included).',
    items.length ? items.slice(0, 40).map(([d, s]) => (d < today ? d + ' (past due) ' : d + ' ') + s).join('\n') : 'Nothing with a date in records for this window.',
    'Tax return (990), Attorney General and Secretary of State deadlines are kept in the knowledge documents; search the library for them.']
  return ok(out.join('\n'), 'Deadlines · from records', '/admin/my-day')
}
