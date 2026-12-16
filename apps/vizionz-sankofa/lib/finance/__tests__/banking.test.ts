import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseBankFile, parseWfDownload, parseGenericBankCsv, parseCodingRows, categoriesFor, monthRange, safeFileName } from '../banking'

test('Wells Fargo download: signed amounts, check numbers, stable keys for repeats', () => {
  const rows = parseWfDownload('"03/02/2026","1000.00","*","","DEPOSIT"\n"03/05/2026","-300.00","*","501","CHECK"\n"03/05/2026","-300.00","*","","FEE"\n"03/05/2026","-300.00","*","","FEE"\n')
  assert.equal(rows.length, 4)
  assert.equal(rows[0].amount_cents, 100000)
  assert.equal(rows[0].posted_on, '2026-03-02')
  assert.equal(rows[1].check_number, '501')
  assert.equal(rows[1].txn_type, 'check')
  assert.notEqual(rows[2].source_key, rows[3].source_key)
  assert.ok(rows[3].source_key.endsWith('#2'))
  // The same download gives the same keys, so a second import skips them.
  assert.deepEqual(parseWfDownload('"03/05/2026","-300.00","*","","FEE"\n').map((r) => r.source_key), [rows[2].source_key])
})

test('generic CSV: debit/credit columns or a signed amount; reference numbers become keys', () => {
  const a = parseGenericBankCsv('Date,Description,Debit,Credit,Reference\n2026-03-02,Deposit,,25.00,R1\n3/3/26,Store,(4.50),,R2\n')
  assert.deepEqual(a.map((r) => r.amount_cents), [2500, -450])
  assert.equal(a[0].source_key, 'csv-ref:R1')
  assert.equal(a[1].posted_on, '2026-03-03')
  const b = parseGenericBankCsv('Posted Date,Payee,Amount\n03/04/2026,Fee,-1.00\n')
  assert.equal(b[0].amount_cents, -100)
  assert.ok(b[0].source_key.startsWith('csv:2026-03-04:-100:FEE#1'))
  assert.throws(() => parseGenericBankCsv('Date,Description,Debit,Credit\n2026-03-02,Both,1,1\n'), /exactly one/)
  assert.throws(() => parseGenericBankCsv('Date,Description,Amount\nnot-a-date,X,1\n'), /not a date/)
})

test('First National Bank export must be for the chosen account', () => {
  const text = 'Account Name : Fake\nAccount Number : XXXX1234\nDate Range : 03/01/2026-03/31/2026\n' +
    'Transaction Number,Date,Description,Memo,Amount Debit,Amount Credit,Balance,Check Number\n' +
    'T1,03/02/2026,DEPOSIT,,,100.00,100.00,\nT2,03/03/2026,CHECK,,-40.00,,60.00,77\n'
  const rows = parseBankFile('fnb_export', text, '1234')
  assert.equal(rows.length, 2)
  assert.equal(rows[1].check_number, '77')
  assert.equal(rows[1].amount_cents, -4000)
  assert.throws(() => parseBankFile('fnb_export', text, '9999'), /ending 1234/)
})

test('coding rows must add up to the bank line', () => {
  const ok = parseCodingRows([
    { accountId: 'a', fundId: 'f', amount: '200', functionalClass: 'program', payeeId: 'p', description: '' },
    { accountId: 'b', fundId: 'g', amount: '100.00', functionalClass: '', payeeId: '', description: 'split' },
    { accountId: '', fundId: '', amount: '', functionalClass: '', payeeId: '', description: '' },
  ], -30000)
  assert.deepEqual(ok.errors, [])
  assert.equal(ok.lines.length, 2)
  assert.equal(ok.lines[1].payee_id, null)
  const bad = parseCodingRows([{ accountId: 'a', fundId: '', amount: '10', functionalClass: '', payeeId: '', description: '' }], 2000)
  assert.ok(bad.errors.includes('Line 1: choose a fund'))
  assert.ok(bad.errors.some((e) => e.startsWith('Lines add up to 10.00 but the bank line is 20.00')))
  assert.ok(parseCodingRows([], 100).errors.includes('Add at least one line'))
})

test('categories follow the direction of the money', () => {
  assert.ok(categoriesFor(-100).includes('expense'))
  assert.ok(!categoriesFor(-100).includes('income'))
  assert.ok(categoriesFor(100).includes('income'))
  assert.ok(!categoriesFor(100).includes('bank_fee'))
})

test('month range and safe file names', () => {
  assert.deepEqual(monthRange('2026-02'), { start: '2026-02-01', end: '2026-02-28' })
  assert.deepEqual(monthRange('2024-02'), { start: '2024-02-01', end: '2024-02-29' })
  assert.throws(() => monthRange('2026-13'))
  assert.equal(safeFileName('My receipt (1).pdf'), 'My-receipt-1-.pdf')
  assert.equal(safeFileName('../../etc/passwd'), 'etc-passwd')
  assert.match(safeFileName('../../etc/passwd'), /^[A-Za-z0-9._-]+$/)
  for (const evil of ['../../etc/passwd', '..\\..\\x.pdf', '/abs/path.pdf', 'a/../../b.pdf', '....//....//c']) {
    const out = safeFileName(evil)
    assert.ok(!out.includes('/'), 'no slash in ' + out)
    assert.ok(!out.includes('\\'), 'no backslash in ' + out)
    assert.ok(!out.includes('..'), 'no .. in ' + out)
    assert.match(out, /^[A-Za-z0-9._-]+$/)
  }
  assert.equal(safeFileName('a..b.pdf'), 'a.b.pdf')
})

test('coding rows carry the grant budget line, or null when none is chosen', () => {
  const r = parseCodingRows([
    { accountId: 'a', fundId: 'f', amount: '75', functionalClass: 'program', payeeId: '', description: '', budgetLineId: 'bl-9' },
    { accountId: 'b', fundId: 'f', amount: '25', functionalClass: 'program', payeeId: '', description: '' },
  ], -10000)
  assert.deepEqual(r.errors, [])
  assert.equal(r.lines[0].budget_line_id, 'bl-9')
  assert.equal(r.lines[1].budget_line_id, null)
})
