// Kupenda role rules (Clarence, Dec 16 2026). Sample data only.
import assert from 'node:assert/strict'
import test from 'node:test'
import { canAssignRoles, canFileKind, canSeeDocCategory, canUseTool, fileableKinds, TOOL_ROLES, EXECUTIVE_ONLY_KINDS, CLIENT_KINDS, type Role } from '../access'
import { RECORD_KINDS } from '@/lib/assistant/draft'
import { systemPrompt } from '@/lib/assistant/model'
import { buildKupendaPrompt, looksLikeQuestion } from '../prompt'
import { countShortcutAllowed } from '../answer'

const ROLES: Role[] = ['executive', 'operator', 'case_manager', 'leadership_readonly']

test('rule 1: only executives assign or change roles', () => {
  assert.equal(canAssignRoles('executive'), true)
  for (const r of ['operator', 'case_manager', 'leadership_readonly', null, undefined] as const) assert.equal(canAssignRoles(r), false)
  // A new hire carries a role, so it is executive-only too.
  assert.equal(canFileKind('operator', 'hr_onboarding').ok, false)
  assert.equal(canFileKind('executive', 'hr_onboarding').ok, true)
})

test('rule 2: case managers file only client work and their own tasks', () => {
  for (const k of CLIENT_KINDS) assert.equal(canFileKind('case_manager', k).ok, true, k)
  assert.equal(canFileKind('case_manager', 'task').ok, true)
  for (const k of ['office_contact', 'organization', 'timeline_note', 'library_document', 'program_update', 'cohort', 'coalition_checkin', 'obr_evidence']) {
    assert.equal(canFileKind('case_manager', k, { category: 'policy' }).ok, false, k)
  }
})

test('rule 3: money, donors and HR are executive-only to file', () => {
  for (const k of EXECUTIVE_ONLY_KINDS) {
    assert.equal(canFileKind('executive', k).ok, true, k)
    for (const r of ['operator', 'case_manager', 'leadership_readonly'] as const) assert.equal(canFileKind(r, k).ok, false, r + ' ' + k)
  }
  assert.equal(canFileKind('operator', 'timeline_note', { subject_type: 'donor' }).ok, false)
  assert.equal(canFileKind('operator', 'timeline_note', { subject_type: 'grant' }).ok, false)
  assert.equal(canFileKind('operator', 'timeline_note', { subject_type: 'organization' }).ok, true)
  assert.equal(canFileKind('operator', 'library_document', { category: 'tax_form' }).ok, false)
  assert.equal(canFileKind('operator', 'library_document', { category: 'bank_statement' }).ok, false)
  assert.equal(canFileKind('operator', 'library_document', { category: 'policy' }).ok, true)
})

test('read-only leadership files nothing', () => {
  for (const k of RECORD_KINDS) assert.equal(canFileKind('leadership_readonly', k).ok, false, k)
})

test('rule 3: money, donor, archive and deadline tools are executive-only', () => {
  for (const t of ['query_donors', 'books_overview', 'bank_activity', 'awards_and_grants', 'history_archive_overview', 'upcoming_deadlines']) {
    assert.deepEqual(TOOL_ROLES[t], ['executive'], t)
    for (const r of ['operator', 'case_manager', 'leadership_readonly'] as const) assert.equal(canUseTool(r, t), false, r + ' ' + t)
  }
  assert.equal(canUseTool('case_manager', 'organizations_overview'), false)
  assert.equal(canUseTool('case_manager', 'count_client_records'), true)
  assert.equal(canUseTool(null, 'search_documents'), false)
  assert.equal(canUseTool('executive', 'no_such_tool'), false)
})

test('rule 3: below executive, only program documents and policies are readable', () => {
  for (const c of ['tax_form', 'bank_statement', 'financial_report', 'budget', 'grant_award', 'board_minutes', 'contract', 'other', '', null]) {
    assert.equal(canSeeDocCategory('executive', c), true)
    for (const r of ['operator', 'case_manager', 'leadership_readonly'] as const) assert.equal(canSeeDocCategory(r, c), false, r + ' ' + c)
  }
  for (const r of ROLES) assert.equal(canSeeDocCategory(r, 'policy'), true)
})

test('the drafting prompt only offers the kinds a role may file', () => {
  const cm = systemPrompt('2026-12-16', fileableKinds('case_manager', RECORD_KINDS))
  assert.ok(cm.includes('- enrollment:'))
  assert.ok(cm.includes('- client_contact:'))
  assert.ok(!cm.includes('- books_entry:'))
  assert.ok(!cm.includes('- donor:'))
  assert.ok(!cm.includes('- hr_onboarding:'))
  const ex = systemPrompt('2026-12-16', fileableKinds('executive', RECORD_KINDS))
  for (const k of RECORD_KINDS) assert.ok(ex.includes('- ' + k + ':'), k)
})

test('the answer prompt tells non-executives what is closed, and never names the AI vendor', () => {
  const cm = buildKupendaPrompt({ role: 'case_manager', baaSigned: false, today: '2026-12-16' })
  assert.ok(cm.includes('executives only'))
  assert.ok(cm.includes('assigned to them'))
  assert.ok(cm.includes('Vizionz Sankofa'))
  assert.ok(!/anthropic|claude|openai/i.test(cm))
  const ex = buildKupendaPrompt({ role: 'executive', baaSigned: true, today: '2026-12-16' })
  assert.ok(!ex.includes('executives only'))
})

test('the no-AI count shortcut never answers donor counts for non-executives or case managers at all', () => {
  assert.equal(countShortcutAllowed('executive', { entity: 'donors' }), true)
  assert.equal(countShortcutAllowed('operator', { entity: 'donors' }), false)
  assert.equal(countShortcutAllowed('leadership_readonly', { entity: 'donors' }), false)
  assert.equal(countShortcutAllowed('case_manager', { entity: 'participants' }), false)
  assert.equal(countShortcutAllowed('operator', { entity: 'participants' }), true)
})

test('questions are told apart from things to record', () => {
  for (const q of ['How many families did we serve in 2024?', 'what is our petty cash policy', 'When is the 990 due', 'Show me the programs', 'Tell me about Housing Stability'])
    assert.equal(looksLikeQuestion(q), true, q)
  for (const s of ['Paid $250 to Gibson with check 1080', 'Log a phone call with Sample Clientone', 'Enroll Sample Clientone in the spring cohort', 'Got a $5,000 grant deposit', ''])
    assert.equal(looksLikeQuestion(s), false, s)
})
