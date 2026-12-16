// Sample data only. No real Vizionz Sankofa records.
import assert from 'node:assert/strict'
import test from 'node:test'
import { booksMemo, checkDraft, matchNamed, moneyToCents, type AssistantDraft, type Lists } from '../draft'
import { parseModelDraft } from '../model'
import { applyAnswer } from '@/app/api/admin/assistant/draft/route'

const lists: Lists = {
  accounts: [
    { id: 'a-cash', code: '1010-1111', name: 'Cash - Sample Bank', account_type: 'asset' },
    { id: 'a-util', code: '5500', name: 'Occupancy (rent, storage, utilities)', account_type: 'expense' },
    { id: 'a-grant', code: '4000', name: 'Government grants', account_type: 'revenue' },
  ],
  funds: [{ id: 'f-op', name: 'Unrestricted Operating' }, { id: 'f-city', name: 'Sample City Grant' }],
  budgetLines: [],
  payees: [{ id: 'p-gib', name: 'Gibson Power Sample' }, { id: 'p-g1', name: 'Green Homes Sample' }, { id: 'p-g2', name: 'Green Fields Sample' }],
  participants: [{ id: 'c-1', name: 'Sample Clientone' }, { id: 'c-2', name: 'Sample Clienttwo' }],
  contacts: [{ id: 'k-1', name: 'Sample Partner' }],
  organizations: [],
  grants: [],
  donors: [{ id: 'd-1', name: 'Sample Donor Family' }],
  programs: [{ id: 'pr-1', name: 'Sample Business Builder' }, { id: 'pr-2', name: 'Sample Housing Help' }],
  cohorts: [{ id: 'co-1', name: 'Spring Sample Cohort (Sample Business Builder)' }],
  serviceTypes: [{ id: 'st-1', name: 'Rental assistance sample' }, { id: 'st-2', name: 'Job coaching sample' }],
  jobDescriptions: [{ id: 'jd-1', name: 'Sample Case Manager' }],
  handbooks: [],
}

function draft(p: Partial<AssistantDraft>): AssistantDraft {
  return { kind: 'unclear', fields: {}, lines: [], question: '', unsure: [], ...p }
}

test('a paid bill becomes a ready Books draft with plain-language summary', () => {
  const r = checkDraft(draft({
    kind: 'books_entry',
    fields: { date: '2026-12-10', memo: 'Office electric bill', direction: 'out', payee: 'Gibson', payment_method: 'check', check_number: '1080' },
    lines: [
      { account: '5500', fund: 'Unrestricted Operating', debit: '250.00', credit: '', expense_class: 'management', budget_line: '', note: '' },
      { account: '1010-1111', fund: 'Unrestricted Operating', debit: '', credit: '250.00', expense_class: '', budget_line: '', note: '' },
    ],
  }), lists)
  assert.equal(r.status, 'ready')
  if (r.status !== 'ready') return
  assert.ok(r.summary.some((s) => s.includes('Check number: 1080')))
  assert.ok(r.summary.some((s) => s.includes('Saves as a draft only')))
  assert.equal(r.resolved.lines[0].account_id, 'a-util')
  assert.equal(booksMemo(r.draft), 'Office electric bill · To: Gibson · Paid by check · Check #1080')
})

test('a missing date is asked about, not guessed', () => {
  const r = checkDraft(draft({ kind: 'books_entry', fields: { memo: 'Grant deposit' }, lines: [] }), lists)
  assert.equal(r.status, 'question')
  if (r.status === 'question') assert.match(r.question, /date/i)
})

test('an expense line without a class asks program, management or fundraising', () => {
  const r = checkDraft(draft({
    kind: 'books_entry', fields: { date: '2026-12-10', memo: 'Electric' },
    lines: [
      { account: '5500', fund: 'Unrestricted Operating', debit: '250', credit: '', expense_class: '', budget_line: '', note: '' },
      { account: '1010-1111', fund: 'Unrestricted Operating', debit: '', credit: '250', expense_class: '', budget_line: '', note: '' },
    ],
  }), lists)
  assert.equal(r.status, 'question')
  if (r.status === 'question') assert.equal(r.field, 'line_class_0')
})

test('an unclear kind asks where it belongs and offers the choices', () => {
  const r = checkDraft(draft({ kind: 'unclear' }), lists)
  assert.equal(r.status, 'question')
  if (r.status === 'question') assert.ok(r.options.length >= 10)
})

test('a client note asks which client when the name matches more than one', () => {
  const r = checkDraft(draft({ kind: 'client_contact', fields: { client: 'Sample', contact_method: 'phone', content: 'Called about housing.' } }), lists)
  assert.equal(r.status, 'question')
  if (r.status === 'question') {
    assert.equal(r.field, 'client')
    assert.equal(r.options.length, 2)
  }
})

test('a client note with a known client and method is ready', () => {
  const r = checkDraft(draft({ kind: 'client_contact', fields: { client: 'Sample Clientone', contact_method: 'Home visit', content: 'Visited.' } }), lists)
  assert.equal(r.status, 'ready')
  if (r.status === 'ready') assert.equal(r.resolved.ids.client, 'c-1')
})

test('a bill from an unknown vendor asks instead of creating one', () => {
  const r = checkDraft(draft({ kind: 'bill', fields: { payee: 'Nobody Sample', date: '2026-12-01', description: 'Water', amount: '40' } }), lists)
  assert.equal(r.status, 'question')
  if (r.status === 'question') assert.equal(r.field, 'payee')
})

test('matching never picks between several partial matches', () => {
  assert.equal(matchNamed('Green', lists.payees).status, 'many')
  assert.equal(matchNamed('Gibson', lists.payees).status, 'one')
  assert.equal(matchNamed('Zebra', lists.payees).status, 'none')
  assert.equal(matchNamed('', lists.payees).status, 'none')
})

test('money parsing rejects junk and zero', () => {
  assert.equal(moneyToCents('$5,000.00'), 500000)
  assert.equal(moneyToCents('0'), null)
  assert.equal(moneyToCents('abc'), null)
})

test('answers to follow-up questions land in the right place', () => {
  const d = draft({ kind: 'unclear' })
  assert.equal(applyAnswer(d, 'kind', 'task').kind, 'task')
  const b = draft({ kind: 'books_entry', lines: [{ account: '', fund: '', debit: '', credit: '', expense_class: '', budget_line: '', note: '' }] })
  assert.equal(applyAnswer(b, 'line_class_0', 'program').lines[0].expense_class, 'program')
  assert.equal(applyAnswer(b, 'date', '2026-12-02').fields.date, '2026-12-02')
})

test('model output is cleaned and unknown kinds become unclear', () => {
  const d = parseModelDraft({ kind: 'delete_everything', fields: { memo: 'x', bad: 3 }, lines: 'no', unsure: ['maybe'] })
  assert.equal(d.kind, 'unclear')
  assert.equal(d.fields.memo, 'x')
  assert.deepEqual(d.lines, [])
  assert.deepEqual(d.unsure, ['maybe'])
})

// ─── Kupenda filing kinds (Dec 16, 2026) ────────────────────────────────────

test('an enrollment needs a client, a cohort and a date, then is ready', () => {
  const r = checkDraft(draft({ kind: 'enrollment', fields: { client: 'Sample Clientone', cohort: 'Spring Sample', enrolled_at: '2026-12-16' } }), lists)
  assert.equal(r.status, 'ready')
  if (r.status !== 'ready') return
  assert.equal(r.resolved.ids.client, 'c-1')
  assert.equal(r.resolved.ids.cohort, 'co-1')
  assert.equal(r.draft.fields.enrollment_status, 'enrolled')
  const missing = checkDraft(draft({ kind: 'enrollment', fields: { client: 'Sample Clientone', enrolled_at: '2026-12-16' } }), lists)
  assert.equal(missing.status, 'question')
})

test('a service with an unknown type is asked about, not guessed', () => {
  const r = checkDraft(draft({ kind: 'service', fields: { client: 'Sample Clienttwo', service_type: 'Dental', delivered_on: '2026-12-15' } }), lists)
  assert.equal(r.status, 'question')
  const ok = checkDraft(draft({ kind: 'service', fields: { client: 'Sample Clienttwo', service_type: 'Job coaching', delivered_on: '2026-12-15', units: '2' } }), lists)
  assert.equal(ok.status, 'ready')
})

test('an assessment asks for every one of the six scores', () => {
  const r = checkDraft(draft({ kind: 'assessment', fields: { client: 'Sample Clientone', assessed_at: '2026-12-01', interval: 'baseline', housing: '3', family: '4' } }), lists)
  assert.equal(r.status, 'question')
  if (r.status === 'question') assert.equal(r.field, 'employment')
  const full = checkDraft(draft({ kind: 'assessment', fields: { client: 'Sample Clientone', assessed_at: '2026-12-01', interval: 'baseline',
    housing: '3', family: '4', employment: '2', mental_wellness: '3', substance_recovery: '5', social_support: '4' } }), lists)
  assert.equal(full.status, 'ready')
  if (full.status === 'ready') assert.ok(full.summary.some((s) => s.includes('Overall: 3.5')))
})

test('a gift needs a known donor, an amount and a method', () => {
  const r = checkDraft(draft({ kind: 'gift', fields: { donor: 'Sample Donor Family', amount: '$500', gift_date: '2026-12-10' } }), lists)
  assert.equal(r.status, 'question')
  if (r.status === 'question') assert.equal(r.field, 'method')
  const ok = checkDraft(draft({ kind: 'gift', fields: { donor: 'Sample Donor Family', amount: '$500', gift_date: '2026-12-10', method: 'check' } }), lists)
  assert.equal(ok.status, 'ready')
})

test('a new hire must have a role picked from the four roles', () => {
  const r = checkDraft(draft({ kind: 'hr_onboarding', fields: { full_name: 'Sample Hire', email: 'hire@example.org', access_role: 'boss' } }), lists)
  assert.equal(r.status, 'question')
  if (r.status === 'question') assert.equal(r.field, 'access_role')
  const ok = checkDraft(draft({ kind: 'hr_onboarding', fields: { full_name: 'Sample Hire', email: 'hire@example.org', access_role: 'case_manager', job_description: 'Sample Case Manager' } }), lists)
  assert.equal(ok.status, 'ready')
})

test('a cohort end date before its start is asked about', () => {
  const r = checkDraft(draft({ kind: 'cohort', fields: { program: 'Sample Business Builder', name: 'Winter', start_date: '2027-01-10', end_date: '2026-12-01' } }), lists)
  assert.equal(r.status, 'question')
  if (r.status === 'question') assert.equal(r.field, 'end_date')
})

test('the model can say a message is a question instead of a record', () => {
  const d = parseModelDraft({ kind: 'question', fields: { anything: 'x' } })
  assert.equal(d.intent, 'question')
  assert.equal(d.kind, 'unclear')
})
