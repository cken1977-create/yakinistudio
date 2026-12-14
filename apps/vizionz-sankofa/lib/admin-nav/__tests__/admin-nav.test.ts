import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyArrival, previousFrom } from '../stack'
import { isActiveSection, labelForAdminPath, sectionsForRole } from '../sections'

test('list -> open item -> back -> open a different item', () => {
  let s: string[] = []
  s = applyArrival(s, '/admin').stack
  s = applyArrival(s, '/admin/participants').stack
  // filter typed on the list (replaceState) keeps one entry for the screen
  s = applyArrival(s, '/admin/participants?status=active&q=te').stack
  assert.deepEqual(s, ['/admin', '/admin/participants?status=active&q=te'])
  s = applyArrival(s, '/admin/participants/aaa').stack
  assert.equal(previousFrom(s, '/admin/participants/aaa'), '/admin/participants?status=active&q=te')
  const back = applyArrival(s, '/admin/participants?status=active&q=te')
  assert.equal(back.isBack, true)
  s = back.stack
  s = applyArrival(s, '/admin/participants/bbb').stack
  assert.equal(previousFrom(s, '/admin/participants/bbb'), '/admin/participants?status=active&q=te')
  assert.deepEqual(s, ['/admin', '/admin/participants?status=active&q=te', '/admin/participants/bbb'])
})

test('detail tab change replaces, so back still returns to the list', () => {
  let s = ['/admin/cohorts', '/admin/cohorts/c1']
  s = applyArrival(s, '/admin/participants/p1').stack
  s = applyArrival(s, '/admin/participants/p1?tab=services').stack
  assert.equal(previousFrom(s, '/admin/participants/p1?tab=services'), '/admin/cohorts/c1')
})

test('reload does not change the stack; no history means no previous', () => {
  const s = applyArrival(['/admin', '/admin/obr'], '/admin/obr')
  assert.deepEqual(s.stack, ['/admin', '/admin/obr'])
  assert.equal(s.isBack, false)
  assert.equal(previousFrom(['/admin/coalition/x'], '/admin/coalition/x'), null)
  assert.equal(previousFrom(['/admin', '/admin/obr'], '/admin/other'), null)
})

test('stack is capped', () => {
  let s: string[] = []
  for (let i = 0; i < 100; i++) s = applyArrival(s, `/admin/participants/${i}`).stack
  assert.equal(s.length, 40)
})

test('labels for back control and breadcrumbs', () => {
  assert.equal(labelForAdminPath('/admin'), 'Operations')
  assert.equal(labelForAdminPath('/admin/participants?status=active'), 'Participants')
  assert.equal(labelForAdminPath('/admin/participants/123'), 'participant')
  assert.equal(labelForAdminPath('/admin/coalition'), 'Coalition Partners')
  assert.equal(labelForAdminPath('/admin/coalition/abc?tab=checkins'), 'partner')
  assert.equal(labelForAdminPath('/admin/obr/abc'), 'OBR intake')
  assert.equal(labelForAdminPath('/admin/integrations/google/x/sheets'), 'Google Sheets')
  assert.equal(labelForAdminPath('/admin/books'), 'Books')
  assert.equal(labelForAdminPath('/admin/books/entries/new'), 'New entry')
  assert.equal(labelForAdminPath('/admin/books/entries/abc'), 'journal entry')
  assert.equal(labelForAdminPath('/admin/books/trial-balance'), 'Trial balance')
  assert.equal(labelForAdminPath('/admin/books/banking'), 'Banking')
  assert.equal(labelForAdminPath('/admin/books/banking/personal'), 'Personal transfers')
  assert.equal(labelForAdminPath('/admin/books/banking/lines/abc'), 'bank line')
  assert.equal(labelForAdminPath('/admin/books/banking/abc?month=2026-03'), 'bank month')
  assert.equal(labelForAdminPath('/admin/books/grants'), 'Grants')
  assert.equal(labelForAdminPath('/admin/books/grants/abc'), 'award')
  assert.equal(labelForAdminPath('/admin/books/requisitions/abc'), 'requisition')
  assert.equal(labelForAdminPath('/admin/books/bills'), 'Bills')
  assert.equal(labelForAdminPath('/admin/books/bills/abc'), 'bill')
  assert.equal(labelForAdminPath('/admin/books/allocations'), 'Splits')
  assert.equal(labelForAdminPath('/admin/books/payees'), 'Landlords and vendors')
  assert.equal(labelForAdminPath('/admin/books/payees/abc?year=2025'), 'folder')
  assert.equal(labelForAdminPath('/admin/books/1099?year=2025'), '1099 tracker')
  assert.equal(labelForAdminPath('/admin/books/reports?fy=2027'), 'Reports')
  assert.equal(labelForAdminPath('/admin/books/reports/statements?fy=2027'), 'Financial statements')
  assert.equal(labelForAdminPath('/admin/books/reports/sefa'), 'SEFA')
  assert.equal(labelForAdminPath('/admin/books/reports/packets/abc?from=2026-07-01'), 'funder packet')
  assert.equal(labelForAdminPath('/admin/books/guide'), 'Books guide')
  assert.equal(labelForAdminPath('/admin/books/training'), 'Books training')
})

test('section nav is role-aware and marks the active section', () => {
  const cm = sectionsForRole('case_manager').map((s) => s.href)
  assert.ok(cm.includes('/admin/participants'))
  assert.ok(cm.includes('/admin/forms'))
  assert.ok(sectionsForRole('leadership_readonly').some((s) => s.href === '/admin/forms'))
  assert.equal(labelForAdminPath('/admin/forms'), 'Forms')
  assert.ok(!cm.includes('/admin/donors'))
  assert.ok(!cm.includes('/admin/books'), 'case managers do not see the books')
  assert.ok(sectionsForRole('executive').some((s) => s.href === '/admin/books'))
  assert.ok(!cm.includes('/admin/obr'), 'case managers do not see OBR')
  assert.ok(sectionsForRole('leadership_readonly').some((s) => s.href === '/admin/obr'))
  assert.ok(sectionsForRole('operator').some((s) => s.href === '/admin/media'))
  assert.equal(sectionsForRole(null).every((s) => s.roles === 'all'), true)
  assert.equal(isActiveSection('/admin', '/admin/participants'), false)
  assert.equal(isActiveSection('/admin/participants', '/admin/participants/1'), true)
})

test('the dashboard home does not show the staff photo', () => {
  const page = readFileSync(new URL('../../../app/admin/page.tsx', import.meta.url), 'utf8')
  assert.equal(page.includes('StaffBanner'), false)
  assert.equal(page.includes('STAFF_BANNER'), false)
  assert.equal(page.includes('food-tables'), false)
  assert.equal(page.includes('OperationsHome'), true)
})
