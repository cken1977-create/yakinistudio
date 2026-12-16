import { test } from 'node:test'
import assert from 'node:assert/strict'
import { requisitionActions, billActions, taxFor, burn, parseBudgetLine, budgetGap, sharesTotal, splitByShares,
  parseBillLines, canSetUpAwards } from '../grants'

test('only the bookkeeper and finance admin set up awards and budgets', () => {
  assert.equal(canSetUpAwards('bookkeeper'), true)
  assert.equal(canSetUpAwards('finance_admin'), true)
  assert.equal(canSetUpAwards('approver'), false)
  assert.equal(canSetUpAwards('enterer'), false)
  assert.equal(canSetUpAwards(null), false)
})

test('requisition actions follow the drafted -> submitted -> paid / denied -> resubmit path', () => {
  assert.deepEqual(requisitionActions({ status: 'draft', prepared_by: null }, 'enterer', 'u1'), ['edit', 'prepare', 'withdraw'])
  assert.deepEqual(requisitionActions({ status: 'submitted', prepared_by: 'u1' }, 'enterer', 'u1'), ['deny', 'record_payment'])
  assert.deepEqual(requisitionActions({ status: 'denied', prepared_by: 'u1' }, 'enterer', 'u1'), ['resubmit', 'withdraw'])
  assert.deepEqual(requisitionActions({ status: 'partially_paid', prepared_by: 'u1' }, 'bookkeeper', 'u2'), ['record_payment'])
  assert.deepEqual(requisitionActions({ status: 'paid', prepared_by: 'u1' }, 'approver', 'u2'), [])
  assert.deepEqual(requisitionActions({ status: 'draft', prepared_by: null }, 'reviewer', 'u1'), [])
})

test('only an approver who did not prepare a requisition can sign it', () => {
  assert.deepEqual(requisitionActions({ status: 'ready', prepared_by: 'u1' }, 'approver', 'u2'), ['sign'])
  assert.deepEqual(requisitionActions({ status: 'ready', prepared_by: 'u1' }, 'approver', 'u1'), ['withdraw'])
  assert.deepEqual(requisitionActions({ status: 'ready', prepared_by: 'u1' }, 'enterer', 'u2'), [])
})

test('bill actions: only another approver approves; approved bills can be paid or voided', () => {
  assert.deepEqual(billActions({ status: 'draft', entered_by: 'u1' }, 'enterer', 'u1'), ['edit', 'submit', 'void'])
  assert.deepEqual(billActions({ status: 'draft', entered_by: 'u1' }, 'enterer', 'u2'), ['void'])
  assert.deepEqual(billActions({ status: 'pending_approval', entered_by: 'u1' }, 'approver', 'u1'), [])
  assert.deepEqual(billActions({ status: 'pending_approval', entered_by: 'u1' }, 'approver', 'u2'), ['approve', 'reject'])
  assert.deepEqual(billActions({ status: 'approved', entered_by: 'u1' }, 'bookkeeper', 'u2'), ['pay', 'void'])
  assert.deepEqual(billActions({ status: 'paid', entered_by: 'u1' }, 'approver', 'u2'), [])
  assert.deepEqual(billActions({ status: 'approved', entered_by: 'u1' }, 'reviewer', 'u2'), [])
})

test('gross receipts tax rounds to the cent like the database', () => {
  assert.equal(taxFor(833333, 0.07625), 63542)
  assert.equal(taxFor(10000, 0.07625), 763)
  assert.equal(taxFor(10000, 0), 0)
})

test('burn shows remaining, percent used and percent of the period gone', () => {
  const b = burn(100000, 25000, '2026-07-01', '2027-06-30', '2026-12-31')
  assert.equal(b.remainingCents, 75000)
  assert.equal(b.usedPct, 25)
  assert.equal(b.elapsedPct, 50.4)
  assert.equal(b.overspent, false)
  assert.equal(burn(1000, 1200, null, null, '2026-12-31').overspent, true)
  assert.equal(burn(1000, 0, null, null, '2026-12-31').elapsedPct, null)
  assert.equal(burn(0, 0, null, null, '2026-12-31').usedPct, null)
  assert.equal(burn(1000, 0, '2026-07-01', '2026-07-31', '2025-01-01').elapsedPct, 0)
  assert.equal(burn(1000, 0, '2026-07-01', '2026-07-31', '2030-01-01').elapsedPct, 100)
})

test('parseBudgetLine reads the form and explains mistakes', () => {
  const ok = parseBudgetLine({ lineCode: 'Personnel-ED', name: 'Executive Director', category: 'Personnel', amount: '18,720.00', functionalClass: 'program', basis: '0.20 FTE', confirmed: false })
  assert.deepEqual(ok.errors, [])
  assert.equal(ok.line?.line_code, 'personnel-ed')
  assert.equal(ok.line?.amount_cents, 1872000)
  assert.equal(ok.line?.is_confirmed, false)
  const bad = parseBudgetLine({ lineCode: 'bad code', name: '', category: '', amount: 'abc', functionalClass: 'x', basis: '', confirmed: true })
  assert.equal(bad.line, undefined)
  assert.equal(bad.errors.length, 5)
})

test('budgetGap is zero only when the lines add up to the award', () => {
  assert.equal(budgetGap(10000000, [6721000, 3279000]), 0)
  assert.equal(budgetGap(10000000, [6721000]), 3279000)
  assert.equal(budgetGap(100, [150]), -50)
})

test('allocation shares must total exactly 100 percent; the split adds up to the cent', () => {
  assert.deepEqual(sharesTotal([40, 60]), { total: 100, ok: true })
  assert.deepEqual(sharesTotal([33.3333, 33.3333, 33.3334]), { total: 100, ok: true })
  assert.equal(sharesTotal([40, 50]).ok, false)
  assert.deepEqual(splitByShares(10000, [40, 60]), [4000, 6000])
  const parts = splitByShares(10001, [33.3333, 33.3333, 33.3334])
  assert.equal(parts.reduce((s, p) => s + p, 0), 10001)
  assert.deepEqual(parts, [3334, 3334, 3333])
})

test('parseBillLines checks accounts, funds and the bill total', () => {
  const row = (accountId: string, fundId: string, amount: string, budgetLineId = '') =>
    ({ accountId, fundId, budgetLineId, functionalClass: 'program', amount, description: '' })
  const ok = parseBillLines([row('a', 'f', '100.00', 'bl'), row('', '', ''), row('a', 'u', '50')], 15000)
  assert.deepEqual(ok.errors, [])
  assert.equal(ok.lines.length, 2)
  assert.equal(ok.lines[0].budget_line_id, 'bl')
  assert.equal(ok.lines[1].budget_line_id, null)
  assert.equal(ok.lines[1].line_no, 2)
  const bad = parseBillLines([row('a', '', '0')], 100)
  assert.ok(bad.errors.includes('Line 1: choose a fund'))
  assert.ok(bad.errors.includes('Line 1: amount must be above zero'))
  assert.ok(bad.errors.some((e) => e.startsWith('Lines add up to 0.00')))
  assert.deepEqual(parseBillLines([], 100).errors, ['Add at least one line'])
})
