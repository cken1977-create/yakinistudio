import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseLines, entryProblems, entryActions, monthStart, canClosePeriods, canReopenPeriods, canEnter,
  type LedgerAccount, type LedgerFund, type EntryForActions } from '../ledger'

const accounts = new Map<string, LedgerAccount>([
  ['cash', { id: 'cash', code: '1010', name: 'Checking', account_type: 'asset', is_active: true }],
  ['rent', { id: 'rent', code: '5800', name: 'Assistance', account_type: 'expense', is_active: true }],
  ['dueTo', { id: 'dueTo', code: '2170', name: 'Due to other funds', account_type: 'liability', is_active: true }],
  ['dueFrom', { id: 'dueFrom', code: '1170', name: 'Due from other funds', account_type: 'asset', is_active: true }],
  ['old', { id: 'old', code: '5999', name: 'Old', account_type: 'expense', is_active: false }],
])
const funds = new Map<string, LedgerFund>([
  ['u', { id: 'u', name: 'Unrestricted', status: 'active' }],
  ['r', { id: 'r', name: 'Restricted', status: 'active' }],
  ['x', { id: 'x', name: 'Closed', status: 'closed' }],
])
const row = (accountId: string, fundId: string, debit: string, credit: string, functionalClass = '') =>
  ({ accountId, fundId, debit, credit, functionalClass })

test('parseLines skips blank rows, numbers lines and reads dollars as cents', () => {
  const { lines, errors } = parseLines([row('rent', 'u', '1,250.50', '', 'program'), row('', '', '', ''), row('cash', 'u', '', '1250.5')])
  assert.deepEqual(errors, [])
  assert.equal(lines.length, 2)
  assert.equal(lines[0].debitCents, 125050)
  assert.equal(lines[1].lineNo, 2)
  assert.equal(lines[1].creditCents, 125050)
})

test('parseLines explains bad rows', () => {
  const { errors } = parseLines([row('rent', 'u', '10', '10'), row('', 'u', 'abc', ''), row('cash', '', '-5', ''), row('cash', 'u', '', '', 'bogus')])
  assert.ok(errors.includes('Line 1: use either a debit or a credit, not both'))
  assert.ok(errors.includes('Line 2: amounts must be dollar amounts like 125.50'))
  assert.ok(errors.includes('Line 2: choose a fund') || errors.includes('Line 3: choose a fund'))
  assert.ok(errors.some((e) => e.endsWith('amounts cannot be negative')))
  assert.ok(errors.some((e) => e.endsWith('unknown functional class')))
})

test('a balanced, classified entry has no problems', () => {
  const { lines } = parseLines([row('rent', 'u', '100', '', 'program'), row('cash', 'u', '', '100')])
  assert.deepEqual(entryProblems(lines, accounts, funds), [])
})

test('unbalanced, single-line and unclassified entries are flagged', () => {
  const one = parseLines([row('rent', 'u', '100', '')]).lines
  const p = entryProblems(one, accounts, funds)
  assert.ok(p.includes('An entry needs at least two lines'))
  assert.ok(p.includes('Debits (10000) and credits (0) do not balance'))
  assert.ok(p.includes('Line 1 is an expense and needs program, management or fundraising'))
})

test('every fund must balance on its own', () => {
  const mixed = parseLines([row('rent', 'r', '50', '', 'program'), row('cash', 'u', '', '50')]).lines
  assert.equal(entryProblems(mixed, accounts, funds).filter((p) => p.startsWith('Fund')).length, 2)
  const fixed = parseLines([row('rent', 'r', '50', '', 'program'), row('dueTo', 'r', '', '50'),
    row('dueFrom', 'u', '50', ''), row('cash', 'u', '', '50')]).lines
  assert.deepEqual(entryProblems(fixed, accounts, funds), [])
})

test('inactive accounts and closed funds are flagged', () => {
  const lines = parseLines([row('old', 'x', '5', '', 'management'), row('cash', 'x', '', '5')]).lines
  const p = entryProblems(lines, accounts, funds)
  assert.ok(p.includes('Line 1 uses an inactive account'))
  assert.ok(p.includes('Line 2 uses a closed fund'))
})

const entry = (over: Partial<EntryForActions>): EntryForActions =>
  ({ status: 'draft', entered_by: 'me', submitted_by: null, source_type: 'manual', reversed_by_entry_id: null, ...over })

test('nobody approves an entry they entered or submitted', () => {
  assert.equal(entryActions(entry({ status: 'pending_approval' }), 'approver', 'me').approve, false)
  assert.equal(entryActions(entry({ status: 'pending_approval', entered_by: 'a', submitted_by: 'me' }), 'approver', 'me').approve, false)
  assert.equal(entryActions(entry({ status: 'pending_approval', entered_by: 'a', submitted_by: 'a' }), 'approver', 'me').approve, true)
  assert.equal(entryActions(entry({ status: 'pending_approval', entered_by: 'a', submitted_by: 'a' }), 'bookkeeper', 'me').approve, false)
  assert.equal(entryActions(entry({ status: 'pending_approval', entered_by: 'a', submitted_by: 'a' }), 'finance_admin', 'me').reject, false)
})

test('only drafts are edited or deleted, and only by whoever entered them', () => {
  assert.equal(entryActions(entry({}), 'enterer', 'me').edit, true)
  assert.equal(entryActions(entry({}), 'enterer', 'other').remove, false)
  assert.equal(entryActions(entry({ status: 'posted' }), 'enterer', 'me').edit, false)
  assert.equal(entryActions(entry({ status: 'posted' }), 'reviewer', 'me').reverse, false)
  assert.equal(entryActions(entry({ status: 'posted' }), 'enterer', 'me').reverse, true)
  assert.equal(entryActions(entry({ status: 'posted', reversed_by_entry_id: 'r' }), 'enterer', 'me').reverse, false)
  assert.equal(entryActions(entry({ status: 'posted', source_type: 'reversal' }), 'enterer', 'me').reverse, false)
  assert.equal(entryActions(entry({ status: 'pending_approval', source_type: 'reversal' }), 'enterer', 'me').recall, false)
})

test('period roles and month start', () => {
  assert.equal(canClosePeriods('bookkeeper'), true)
  assert.equal(canReopenPeriods('bookkeeper'), false)
  assert.equal(canReopenPeriods('approver'), true)
  assert.equal(canEnter('reviewer'), false)
  assert.equal(canEnter(null), false)
  assert.equal(monthStart('2026-01-17'), '2026-01-01')
  assert.throws(() => monthStart('Jan 17'))
})

test('parseLines carries the grant budget line, or null when none is chosen', () => {
  const { lines, errors } = parseLines([
    { ...row('rent', 'r', '50', '', 'program'), budgetLineId: 'bl-1' },
    row('cash', 'r', '', '50'),
  ])
  assert.deepEqual(errors, [])
  assert.equal(lines[0].budgetLineId, 'bl-1')
  assert.equal(lines[1].budgetLineId, null)
})
