import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  fiscalYearRange, fiscalYearOf, fiscalSetting, fiscalYearLabel, fiscalYearOptions, parseFiscalYear, singleAuditThresholdCents,
  statementWarnings, functionalTotals, classRowsCsv, functionalCsv, sefaCsv, cpaReadme, type ClassRow, type FunctionalRow, type CashRow,
} from '../reports'
import { buildZip, readZip, crc32, isSafeZipName } from '../zip'

test('fiscal years are named for the year they end in, for any start month', () => {
  assert.deepEqual(fiscalYearRange(2027, 7), { start: '2026-07-01', end: '2027-06-30' })
  assert.deepEqual(fiscalYearRange(2027, 1), { start: '2027-01-01', end: '2027-12-31' })
  assert.deepEqual(fiscalYearRange(2027, 10), { start: '2026-10-01', end: '2027-09-30' })
  assert.deepEqual(fiscalYearRange(2028, 3), { start: '2027-03-01', end: '2028-02-29' })
  assert.equal(fiscalYearOf('2026-07-01', 7), 2027)
  assert.equal(fiscalYearOf('2026-06-30', 7), 2026)
  assert.equal(fiscalYearOf('2026-12-31', 1), 2026)
  assert.equal(fiscalYearLabel(2027, 7), 'FY 2027 (Jul 2026 – Jun 2027)')
})

test('an unset fiscal year start is assumed to be July and flagged', () => {
  assert.deepEqual(fiscalSetting(null), { startMonth: 7, assumed: true })
  assert.deepEqual(fiscalSetting(13), { startMonth: 7, assumed: true })
  assert.deepEqual(fiscalSetting(10), { startMonth: 10, assumed: false })
  assert.deepEqual(fiscalSetting(7), { startMonth: 7, assumed: false })
})

test('year choices and parsing', () => {
  assert.deepEqual(fiscalYearOptions('2026-12-14', 7, '2023-12-01'), [2027, 2026, 2025, 2024])
  assert.deepEqual(fiscalYearOptions('2026-12-14', 7, null), [2027, 2026, 2025, 2024])
  assert.equal(parseFiscalYear('2026', 2027), 2026)
  assert.equal(parseFiscalYear('20x6', 2027), 2027)
  assert.equal(parseFiscalYear('1999', 2027), 2027)
})

test('single audit threshold follows the fiscal year start date', () => {
  assert.equal(singleAuditThresholdCents('2024-10-01'), 100000000)
  assert.equal(singleAuditThresholdCents('2026-07-01'), 100000000)
  assert.equal(singleAuditThresholdCents('2024-07-01'), 75000000)
})

const pos = (diff: number, extra: Partial<ClassRow>[] = []): ClassRow[] => [
  { section: 'check', line_key: 'difference', label: 'Difference', without_cents: null, with_cents: null, unallocated_cents: null, total_cents: diff, sort: 401 },
  ...extra.map((e) => ({ section: 'net_assets', line_key: 'x', label: 'x', without_cents: null, with_cents: null, unallocated_cents: null, total_cents: 0, sort: 0, ...e })),
]
const fn: FunctionalRow[] = [
  { code: '5400', name: 'Supplies', form_990_ref: 'Part IX line 13', program_cents: 4000, management_cents: 0, fundraising_cents: 0, unclassified_cents: 0, total_cents: 4000 },
  { code: '5210', name: 'Accounting', form_990_ref: null, program_cents: 0, management_cents: 500, fundraising_cents: 0, unclassified_cents: 0, total_cents: 500 },
]
const act: ClassRow[] = [
  { section: 'expenses', line_key: 'program', label: 'Program services', without_cents: 4000, with_cents: 0, unallocated_cents: 0, total_cents: 4000, sort: 200 },
  { section: 'expenses', line_key: 'management', label: 'Management', without_cents: 500, with_cents: 0, unallocated_cents: 0, total_cents: 500, sort: 201 },
]
const cash = (d: number): CashRow[] => [{ section: 'check', line_key: 'difference', label: 'Difference', amount_cents: d, sort: 600 }]

test('statements that tie raise no warnings; anything off is called out in words', () => {
  assert.deepEqual(statementWarnings({ position: pos(0), activities: act, functional: fn, cash: cash(0), assumed: false }), [])
  const w = statementWarnings({ position: pos(5, [{ line_key: 'unallocated' }]), activities: [...act.slice(0, 1), { ...act[0], line_key: 'unclassified' }], functional: fn, cash: cash(1), assumed: true })
  assert.equal(w.length, 6)
  assert.match(w[0], /assume a July 1 start/)
  assert.match(w.join(' '), /Assets do not equal/)
  assert.match(w.join(' '), /cash flow statement does not tie/)
  assert.match(w.join(' '), /not yet allocated/)
  assert.match(w.join(' '), /no program \/ management \/ fundraising/)
  assert.match(w.join(' '), /Functional expenses do not tie/)
})

test('functional totals and CSVs', () => {
  assert.deepEqual(functionalTotals(fn), { program_cents: 4000, management_cents: 500, fundraising_cents: 0, unclassified_cents: 0, total_cents: 4500 })
  const csv = functionalCsv(fn).trim().split('\r\n')
  assert.equal(csv.length, 4)
  assert.equal(csv[3], '"","Total","","40.00","5.00","0.00","0.00","45.00"')
  assert.match(classRowsCsv('Activities', act), /"Program services","40.00","0.00","0.00","40.00"/)
  const s = sefaCsv([{ award_id: 'a', funder_name: '=Fake Agency', award_name: 'Fake', assistance_listing: null, external_ref: null, federal_status: 'not confirmed', expenditures_cents: 1000, subrecipient_cents: null }])
  assert.match(s, /"'=Fake Agency","Fake","unknown","","not confirmed","10.00","not tracked"/)
})

test('the CPA readme says what is open and never hides an assumption', () => {
  const r = cpaReadme({ fy: 2027, label: 'FY 2027', assumed: true, generatedAt: '2027-08-01', files: ['a.csv'], closed: false,
    openItems: [{ area: 'Settings', item: 'Fiscal year start not confirmed', detail: 'x', blocks_close: true }] })
  assert.match(r, /NOT CONFIRMED - assumed July 1/)
  assert.match(r, /OPEN \(figures can still change\)/)
  assert.match(r, /\[Settings\] Fiscal year start not confirmed: x/)
  const c = cpaReadme({ fy: 2027, label: 'FY 2027', assumed: false, generatedAt: '2027-08-01', files: [], closed: true, openItems: [] })
  assert.match(c, /closed and locked/)
  assert.match(c, /none/)
  assert.doesNotMatch(c, /assumed/)
})

test('zip: files round-trip with correct checksums', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926)
  const z = buildZip([{ name: '00-README.txt', content: 'hello' }, { name: 'csv/01-tb.csv', content: '"a","b"\r\n"é","2"\r\n' }], new Date(Date.UTC(2027, 7, 1, 12, 0, 0)))
  const files = readZip(z)
  assert.deepEqual(files.map((f) => f.name), ['00-README.txt', 'csv/01-tb.csv'])
  assert.equal(files[1].content, '"a","b"\r\n"é","2"\r\n')
  assert.ok(files.every((f) => f.crcOk))
  assert.equal(z[0], 0x50); assert.equal(z[1], 0x4b)
})

test('zip: unsafe or duplicate names are refused', () => {
  assert.equal(isSafeZipName('../etc/passwd'), false)
  assert.equal(isSafeZipName('/abs.csv'), false)
  assert.equal(isSafeZipName('a/b/c.csv'), false)
  assert.equal(isSafeZipName('a/../b.csv'), false)
  assert.equal(isSafeZipName('ok-file_1.csv'), true)
  assert.throws(() => buildZip([{ name: '../x', content: '' }]), /Unsafe/)
  assert.throws(() => buildZip([{ name: 'a.csv', content: '' }, { name: 'a.csv', content: '' }]), /Duplicate/)
})
