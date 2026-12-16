// Kupenda record tools: numbers are counted in code, and case managers only
// ever see their own assigned clients (rule 2). Sample data only.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { SupabaseClient } from '@supabase/supabase-js'
import { caseloadIds, countClientRecords, programsOverview, bankActivity } from '../record-tools'
import { executeTool, getToolDefinitions, keepSharedDocuments, type ToolContext } from '@/lib/intelligence/tools'
import type { RetrievedChunk } from '@/lib/intelligence/retrieve'

type Row = Record<string, unknown>
type Call = { table: string; ops: [string, unknown[]][] }

/** A tiny stand-in for the database client: filters fixture rows and records every query. */
function fakeDb(tables: Record<string, Row[]>, staffId: string | null) {
  const calls: Call[] = []
  const client = {
    rpc: async (name: string) => (name === 'vs_current_staff_id' ? { data: staffId, error: null } : { data: null, error: { message: 'no' } }),
    from(table: string) {
      const call: Call = { table, ops: [] }
      calls.push(call)
      let rows = [...(tables[table] ?? [])]
      let from = 0
      let to = Infinity
      const b: Record<string, unknown> = {}
      const chain = (name: string, fn?: (...a: unknown[]) => void) => (...args: unknown[]) => { call.ops.push([name, args]); fn?.(...args); return b }
      b.select = chain('select')
      b.order = chain('order')
      b.limit = chain('limit')
      b.eq = chain('eq', (c, v) => { rows = rows.filter((r) => r[c as string] === v) })
      b.neq = chain('neq', (c, v) => { rows = rows.filter((r) => r[c as string] !== v) })
      b.is = chain('is', (c, v) => { rows = rows.filter((r) => (r[c as string] ?? null) === v) })
      b.in = chain('in', (c, v) => { rows = rows.filter((r) => (v as unknown[]).includes(r[c as string])) })
      b.gte = chain('gte', (c, v) => { rows = rows.filter((r) => String(r[c as string]) >= String(v)) })
      b.lte = chain('lte', (c, v) => { rows = rows.filter((r) => String(r[c as string]) <= String(v)) })
      b.not = chain('not')
      b.ilike = chain('ilike')
      b.or = chain('or')
      b.range = chain('range', (a, z) => { from = a as number; to = z as number })
      b.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: rows.slice(from, to + 1), error: null }).then(res)
      return b
    },
  }
  return { client: client as unknown as SupabaseClient, calls }
}

const P = (id: string, cm: string | null, date: string) => ({ id, primary_case_manager_id: cm, deleted_at: null, intake_date: date, created_at: date, status: 'active', current_stage: 'enrolled', service_county: 'bernalillo', is_returning: false })
const tables: Record<string, Row[]> = {
  participants: [P('c1', 'staff-a', '2024-02-01'), P('c2', 'staff-a', '2025-03-01'), P('c3', 'staff-b', '2024-05-01'), P('c4', null, '2024-06-01')],
  enrollments: [
    { id: 'e1', participant_id: 'c1', cohort_id: 'k1', status: 'completed', enrolled_at: '2024-02-10' },
    { id: 'e2', participant_id: 'c3', cohort_id: 'k1', status: 'active', enrolled_at: '2024-06-10' },
    { id: 'e3', participant_id: 'c4', cohort_id: 'k2', status: 'active', enrolled_at: '2025-01-10' },
  ],
  cohorts: [{ id: 'k1', name: 'Spring Sample', program_id: 'p1', status: 'completed', start_date: '2024-02-01' }, { id: 'k2', name: 'Winter Sample', program_id: 'p2', status: 'active', start_date: '2025-01-01' }],
  programs: [{ id: 'p1', name: 'Sample Builder', is_active: true }, { id: 'p2', name: 'Sample Housing', is_active: true }],
  intake_requests: [{ id: 'i1', assigned_to: 'user-a', created_at: '2026-01-02', status: 'new', request_type: 'housing' }, { id: 'i2', assigned_to: 'user-b', created_at: '2026-01-03', status: 'new', request_type: 'food' }],
  vs_fin_bank_accounts: [{ id: 'b1', display_name: 'Sample Checking', account_last4: '0000', status: 'active' }],
  vs_fin_bank_transactions: [
    { posted_on: '2024-01-05', amount_cents: 100000, description: 'Sample deposit', source_category: 'Grant' },
    { posted_on: '2024-01-20', amount_cents: -25000, description: 'Sample rent', check_number: '1001', source_category: 'Rent' },
    { posted_on: '2025-02-01', amount_cents: -5000, description: 'Sample fee', source_category: 'Fees' },
  ],
}

test('a case manager caseload is their own assigned clients only', async () => {
  const { client } = fakeDb(tables, 'staff-a')
  assert.deepEqual(await caseloadIds({ supabase: client, role: 'case_manager' }), ['c1', 'c2'])
  assert.equal(await caseloadIds({ supabase: client, role: 'executive' }), null)
})

test('a case manager with no staff record gets an empty caseload, never everyone', async () => {
  const { client } = fakeDb(tables, null)
  assert.deepEqual(await caseloadIds({ supabase: client, role: 'case_manager' }), [])
  const r = await countClientRecords({ record: 'enrollments' }, { supabase: client, role: 'case_manager' })
  assert.ok(r.content.includes('Enrollments: 0.'))
})

test('case-manager enrollment counts are limited to their clients, executives see all', async () => {
  const cm = fakeDb(tables, 'staff-a')
  const mine = await countClientRecords({ record: 'enrollments' }, { supabase: cm.client, role: 'case_manager', today: '2026-12-16' })
  assert.ok(mine.content.includes('Enrollments: 1.'), mine.content)
  assert.ok(mine.content.includes('only the 2 clients assigned to you'))
  const enrollmentCall = cm.calls.find((c) => c.table === 'enrollments')
  assert.ok(enrollmentCall?.ops.some(([op, args]) => op === 'in' && args[0] === 'participant_id'), 'enrollments query must be scoped by participant_id')
  const ex = fakeDb(tables, 'staff-x')
  const all = await countClientRecords({ record: 'enrollments' }, { supabase: ex.client, role: 'executive' })
  assert.ok(all.content.includes('Enrollments: 3.'), all.content)
  assert.ok(all.content.includes('Sample Builder: 2'))
})

test('counts honor the year filter and come with a records citation', async () => {
  const { client } = fakeDb(tables, 'x')
  const r = await countClientRecords({ record: 'participants', year: 2024 }, { supabase: client, role: 'executive' })
  assert.ok(r.content.includes('Clients: 3.'), r.content)
  assert.equal(r.citations[0].source_type, 'records')
})

test('case managers only count intake requests assigned to them', async () => {
  const { client, calls } = fakeDb(tables, 'staff-a')
  const r = await countClientRecords({ record: 'intakes' }, { supabase: client, role: 'case_manager', userId: 'user-a' })
  assert.ok(r.content.includes('Get Help requests: 1.'), r.content)
  assert.ok(calls.find((c) => c.table === 'intake_requests')?.ops.some(([op, a]) => op === 'eq' && a[0] === 'assigned_to' && a[1] === 'user-a'))
})

test('program overview enrollment numbers are caseload-scoped for case managers', async () => {
  const { client } = fakeDb(tables, 'staff-b')
  const r = await programsOverview({}, { supabase: client, role: 'case_manager' })
  assert.ok(r.content.includes('Enrollments: 1 across 1 cohort'), r.content)
})

test('bank totals are added up in code', async () => {
  const { client } = fakeDb(tables, null)
  const r = await bankActivity({ year: 2024 }, { supabase: client, role: 'executive' })
  assert.ok(r.content.includes('Transactions: 2.'), r.content)
  assert.ok(r.content.includes('Money in: $1,000.00'))
  assert.ok(r.content.includes('Money out: $250.00'))
})

test('tools offered to the AI follow the role rules', () => {
  const { client } = fakeDb(tables, null)
  const names = (role: ToolContext['role'], baaSigned = false) => getToolDefinitions({ supabase: client, role, baaSigned }).map((t) => t.name).sort()
  const exec = names('executive', true)
  for (const t of ['books_overview', 'bank_activity', 'awards_and_grants', 'query_donors', 'history_archive_overview', 'upcoming_deadlines', 'query_participants']) assert.ok(exec.includes(t), t)
  const cm = names('case_manager', true)
  for (const t of ['books_overview', 'bank_activity', 'awards_and_grants', 'query_donors', 'history_archive_overview', 'upcoming_deadlines', 'organizations_overview']) assert.ok(!cm.includes(t), t)
  assert.ok(cm.includes('count_client_records'))
  const lead = names('leadership_readonly')
  assert.ok(!lead.includes('query_donors') && !lead.includes('bank_activity'))
  // Participant-level lookups stay off until the data agreement is signed.
  assert.ok(!names('executive', false).includes('query_participants'))
  assert.ok(!names('executive', false).includes('query_intakes'))
})

test('an executive-only tool is refused at run time for a case manager, even if asked for by name', async () => {
  const { client, calls } = fakeDb(tables, 'staff-a')
  const r = await executeTool('bank_activity', {}, { supabase: client, role: 'case_manager', baaSigned: true })
  assert.equal(r.ok, false)
  assert.equal(calls.length, 0, 'no query may run')
})

test('a case manager participant lookup is limited to their own clients', async () => {
  const { client, calls } = fakeDb({ ...tables, case_notes: [] }, 'staff-a')
  await executeTool('query_participants', {}, { supabase: client, role: 'case_manager', baaSigned: true })
  const p = calls.find((c) => c.table === 'participants')
  assert.ok(p?.ops.some(([op, a]) => op === 'eq' && a[0] === 'primary_case_manager_id' && a[1] === 'staff-a'))
})

test('library excerpts from executive-only categories are dropped below executive', async () => {
  const chunk = (id: string): RetrievedChunk => ({ chunk_id: id, document_id: id, chunk_index: 0, content: 'x', token_count: 1, source_ref: null, similarity: 1, document_title: id, document_file_name: id })
  const cats = async () => new Map([['policy-doc', 'policy'], ['tax-doc', 'tax_form'], ['bank-doc', 'bank_statement']])
  const { client } = fakeDb(tables, null)
  const all = [chunk('policy-doc'), chunk('tax-doc'), chunk('bank-doc'), chunk('unknown-doc')]
  const cm = await keepSharedDocuments(all, { supabase: client, role: 'case_manager', baaSigned: false }, cats)
  assert.deepEqual(cm.map((c) => c.document_id), ['policy-doc'])
  const ex = await keepSharedDocuments(all, { supabase: client, role: 'executive', baaSigned: false }, cats)
  assert.equal(ex.length, 4)
})
