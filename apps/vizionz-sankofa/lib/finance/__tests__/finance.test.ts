// Accounting Phase 0 load: parsers, payee folders and the generated SQL.
// Fictional banks, payees and amounts only.
import assert from 'node:assert/strict'
import test from 'node:test'
import { formatCents, last4, requireCents, toCents } from '../money'
import {
  applyFnbCategories, checkImageStoragePath, checksFromBankLines, parseCheckImageName, parseCheckRegister,
  parseFnbExport, parseLandlordIndex, parseWfLedger, parseWfMonthlyTotals,
} from '../sources'
import { buildPayeeFolders, payeeSlug } from '../payees'
import { ocrAmountToCents, parseOcrStatementSummaries, statementTies } from '../statement-ocr'
import { lit, valuesChunks } from '../sql'
import { buildPhase0Load, type Phase0Inputs } from '../phase0-load'
import { isInside } from '../../../scripts/finance/build-phase0-load'
import { plannedUploads } from '../../../scripts/finance/upload-check-images'

const sha = (c: string) => c.repeat(64)

const WF = [
  'date,account,statement,type,check_no,description,credit,debit,running_balance_calc,bank_ending_daily_balance,balance_check,category_best_effort,funder_or_source,match_status,source_file',
  '2026-01-02,…1111,2026-01,deposit,,Deposit,"1,000.00",,1000.00,1000.00,OK,Grant deposit,Sample Funder,matched,a.txt',
  '2026-01-05,…1111,2026-01,check,501,Check,,250.00,750.00,,,Check,,,a.txt',
  '2026-01-06,…1111,2026-01,check,502,Check,,80.00,670.00,,,Check,,,a.txt',
  '2026-01-07,…1111,2026-01,check,503,Check,,40.00,630.00,630.00,OK,Check,,,a.txt',
  '2026-01-03,…2222,2026-01,fee,,Monthly fee,,5.00,-5.00,-5.00,OK,Bank fee,,,a.txt',
].join('\n')

const WF_TOTALS = [
  'account,month,beginning,bank_credits,bank_debits,ending,txn_count,parsed_credits,parsed_debits,status',
  '…1111,2026-01,0.00,1000.00,370.00,630.00,4,1000.00,370.00,TIES',
  '…2222,2026-01,0.00,0.00,5.00,-5.00,1,0.00,5.00,TIES',
].join('\n')

const FNB = [
  'Account Name : Checking',
  'Account Number : *3333',
  'Date Range : 01/01/2026-01/31/2026',
  'Transaction Number,Date,Description,Memo,Amount Debit,Amount Credit,Balance,Check Number',
  '"T3",01/20/2026,"CHECK","",-300.00,,200.00,7001',
  '"T2",01/10/2026,"POS PUR- SAMPLE STORE","SAMPLE STORE NM",-25.50,,500.00,',
  '"T1",01/09/2026,"EDI PYMNTS","SAMPLE CITY",,525.50,525.50,99',
].join('\n')

const FNB_CAT = [
  'date,description,memo,check_number,amount,running_balance,vendor,category,audit_flag,support_status',
  '2026-01-10,POS PUR- SAMPLE STORE,SAMPLE STORE NM,,-25.50,500.00,Sample Store,Office supplies,,Receipt to attach',
].join('\n')

const REGISTER = [
  'check_no,date_posted,account,amount,statement_description,payee_on_statement,payee_evidence_from_mailbox,evidence_strength,needs_check_image,payee_from_check_image,memo_on_check,endorsement_back,check_image_saved,payee_category,payee_status,earlier_mailbox_evidence_conflict',
  '501,2026-01-05,…1111,250.00,Cleared,Not shown,,,,Sunny Rentals LLC,Unit 4 rent,Bank stamp,Yes (front & back),Client rent / deposit (landlord or housing provider),Known - check image,',
  '502,2026-01-06,…1111,80.00,Cleared,Not shown,,,,Sunny Rentals LLC,Unit 4 deposit,,No saved image (payee read online),Client rent / deposit (landlord or housing provider),Known - check image,',
  '503,2026-01-07,…1111,40.00,Cleared,Not shown,Maybe A. Sample,weak,YES,,,,No,,Unknown,',
  '504,2026-02-02,…1111,700.00,,Not shown,,,,Pat Example,Event table,,Yes (front & back),"Events, sponsorships & program purchases",Known - check image (new; not in statement register),',
].join('\n')

const LANDLORDS = [
  'folder_slug,payee_name,category,notes,check_count,total_2023,total_2024,total_2025,total_2026,overall_total',
  'sunny-rentals-llc,Sunny Rentals LLC,Landlord,,2,0,0,0,330.00,330.00',
].join('\n')

const OCR = [
  'SAMPLE BANK',
  'Beginning Balance 1/01/26 288.68',
  'Deposits / Misc Credits 2 4,166.71',
  'Withdrawals / Misc Debits 27 4,253.68',
  '** Ending Balance 1/31/26 201.71 **',
  'noise',
  'Beginning Balance 2/01/26',
  'Deposits / Misc Credits rd 1,000.00',
  'Withdrawals / Misc Debits 3 500,00',
  '** Ending Balance 2/28/26 327,12 **',
].join('\n')

test('money: parses bank amounts into whole cents and refuses anything else', () => {
  assert.equal(toCents('1,234.56'), 123456)
  assert.equal(toCents('-176.21'), -17621)
  assert.equal(toCents('$40'), 4000)
  assert.equal(toCents('(12.00)'), -1200)
  assert.equal(toCents(''), null)
  assert.throws(() => toCents('12.3.4'))
  assert.throws(() => toCents('abc'))
  assert.throws(() => requireCents('', 'amount'))
  assert.equal(formatCents(4841657), '$48,416.57')
  assert.equal(formatCents(-1200), '-$12.00')
  assert.equal(last4('…1234'), '1234')
  assert.equal(last4('*5678'), '5678')
  assert.throws(() => last4('…12'))
})

test('Wells Fargo ledger: signed amounts and a stable key per statement position', () => {
  const lines = parseWfLedger(WF)
  assert.equal(lines.length, 5)
  assert.equal(lines[0].amountCents, 100000)
  assert.equal(lines[1].amountCents, -25000)
  assert.equal(lines[1].checkNumber, '501')
  assert.equal(lines[0].sourceKey, 'wf-stmt:2026-01:0001')
  assert.equal(lines[4].sourceKey, 'wf-stmt:2026-01:0001', 'positions count separately per account')
  assert.equal(lines[4].accountLast4, '2222')
  assert.equal(lines[1].runningBalanceCents, null, 'only the bank\'s own end-of-day balance is kept')
  assert.equal(lines[0].sourceFunder, 'Sample Funder')
  assert.throws(() => parseWfLedger(WF.replace(',,250.00,', ',1.00,250.00,')), /exactly one/)
})

test('Wells Fargo monthly totals become first-of-month statements', () => {
  const t = parseWfMonthlyTotals(WF_TOTALS)
  assert.deepEqual(t[0], { accountLast4: '1111', periodMonth: '2026-01-01', beginningCents: 0, creditsCents: 100000,
    debitsCents: 37000, creditsCount: null, debitsCount: null, endingCents: 63000, note: 'Self-audit status: TIES' })
})

test('First National Bank export: skips the preamble and trusts check numbers only on CHECK lines', () => {
  const fnb = parseFnbExport(FNB)
  assert.equal(fnb.accountLast4, '3333')
  assert.equal(fnb.dateRange, '01/01/2026-01/31/2026')
  assert.equal(fnb.lines.length, 3)
  assert.equal(fnb.lines[0].checkNumber, '7001')
  assert.equal(fnb.lines[0].amountCents, -30000)
  assert.equal(fnb.lines[2].checkNumber, null, 'a stray number on a deposit is not a check number')
  assert.equal(fnb.lines[2].amountCents, 52550)
  assert.equal(fnb.lines[1].postedOn, '2026-01-10')
  assert.equal(fnb.lines[0].sourceKey, 'fnb-txn:T3')
  const dup = parseFnbExport(FNB + '\n"T3",01/21/2026,"FEE","",-1.00,,199.00,')
  assert.equal(dup.lines[3].sourceKey, 'fnb-txn:T3#2', 'a repeated transaction number still gets its own key')
  assert.throws(() => parseFnbExport('nothing here'), /header/)
})

test('category hints attach to the matching export line, and a hint with no line is an error', () => {
  const lines = applyFnbCategories(parseFnbExport(FNB).lines, FNB_CAT)
  assert.equal(lines[1].sourceCategory, 'Office supplies')
  assert.equal(lines[1].sourceSupportStatus, 'Receipt to attach')
  assert.equal(lines[0].sourceCategory, null)
  assert.throws(() => applyFnbCategories(parseFnbExport(FNB).lines, FNB_CAT.replace('-25.50,500', '-26.50,500')), /no matching/)
})

test('check register: unknown payees stay unknown; image status decides how the payee was identified', () => {
  const checks = parseCheckRegister(REGISTER)
  assert.equal(checks.length, 4)
  assert.equal(checks[0].payeeStatus, 'identified_from_image')
  assert.equal(checks[0].imageStatus, 'front_and_back')
  assert.equal(checks[1].payeeStatus, 'identified_online_no_image')
  assert.equal(checks[2].payeeStatus, 'unknown')
  assert.equal(checks[2].payeeName, null)
  assert.match(checks[2].notes ?? '', /not confirmed/)
  assert.match(checks[3].notes ?? '', /not yet on a statement/)
  assert.throws(() => parseCheckRegister(REGISTER.replace('YES,,,,No,,Unknown,', 'YES,Some Name,,,No,,Unknown,')), /marked unknown/)
  assert.throws(() => parseCheckRegister(REGISTER + '\n' + REGISTER.split('\n')[1]), /appears twice/)
})

test('checks found only in a bank export are recorded with payee unknown', () => {
  const checks = checksFromBankLines(parseFnbExport(FNB).lines, 'request image')
  assert.equal(checks.length, 1)
  assert.deepEqual([checks[0].checkNumber, checks[0].amountCents, checks[0].payeeStatus, checks[0].payeeName], ['7001', 30000, 'unknown', null])
})

test('payee folders: same folder names as on disk, one category each, 1099 review years', () => {
  assert.equal(payeeSlug('A&B Management'), 'a-and-b-management')
  assert.equal(payeeSlug("Gene's Manor"), 'genes-manor')
  const checks = parseCheckRegister(REGISTER)
  const folders = buildPayeeFolders(checks, parseLandlordIndex(LANDLORDS), { 'pat-example': 'Confirm role.' })
  assert.equal(folders.length, 2)
  const sunny = folders.find((f) => f.slug === 'sunny-rentals-llc')!
  assert.equal(sunny.kind, 'landlord')
  assert.equal(sunny.totalCents, 33000)
  assert.deepEqual(sunny.review1099Years, [])
  const pat = folders.find((f) => f.slug === 'pat-example')!
  assert.equal(pat.kind, 'vendor')
  assert.deepEqual(pat.review1099Years, ['2026'])
  assert.equal(pat.needsReviewNote, 'Confirm role.')
  assert.throws(() => buildPayeeFolders(checks, []), /missing from the landlord folder index/)
  assert.throws(() => buildPayeeFolders(checks, parseLandlordIndex(LANDLORDS.replace(',2,', ',3,'))), /do not match/)
  assert.throws(() => buildPayeeFolders(parseCheckRegister(REGISTER.replace('"Events, sponsorships & program purchases"', 'Mystery')),
    parseLandlordIndex(LANDLORDS)), /unmapped category/)
  assert.throws(() => buildPayeeFolders(checks, parseLandlordIndex(LANDLORDS), { nobody: 'x' }), /unknown payee folder/)
})

test('scanned statements: read what is there, leave the rest empty', () => {
  assert.equal(ocrAmountToCents('4,166.71'), 416671)
  assert.equal(ocrAmountToCents('327,12'), 32712)
  assert.equal(ocrAmountToCents('1,609'), null)
  const s = parseOcrStatementSummaries(OCR, '3333')
  assert.equal(s.length, 2)
  assert.deepEqual([s[0].periodMonth, s[0].beginningCents, s[0].creditsCount, s[0].creditsCents, s[0].debitsCount, s[0].debitsCents, s[0].endingCents],
    ['2026-01-01', 28868, 2, 416671, 27, 425368, 20171])
  assert.equal(statementTies(s[0]), true)
  assert.equal(s[1].beginningCents, null, 'a missing beginning balance is not copied from the month before')
  assert.equal(s[1].creditsCount, null)
  assert.equal(s[1].creditsCents, 100000)
  assert.equal(s[1].debitsCents, 50000)
  assert.equal(s[1].endingCents, 32712)
  assert.equal(statementTies(s[1]), null)
  assert.throws(() => parseOcrStatementSummaries(OCR + '\nBeginning Balance 1/01/26 1.00', '3333'), /appears twice/)
})

test('SQL text: literals are quoted safely and long lists are chunked', () => {
  assert.equal(lit("O'Brien"), "'O''Brien'")
  assert.equal(lit(null), 'NULL')
  assert.equal(lit(true), 'true')
  assert.equal(lit(-12), '-12')
  assert.throws(() => lit(1.5))
  assert.equal(valuesChunks([[1], [2], [3]], 2).length, 2)
})

test('check images: file names and private storage paths', () => {
  assert.deepEqual(parseCheckImageName('CHK_1030_2024-11-08_front.png'), { fileName: 'CHK_1030_2024-11-08_front.png', checkNumber: '1030', date: '2024-11-08', side: 'front' })
  assert.equal(parseCheckImageName('check_payees.csv'), null)
  assert.equal(checkImageStoragePath('wf-1111', '1030', 'back'), 'checks/wf-1111/1030-back.png')
  assert.throws(() => checkImageStoragePath('../x', '1', 'front'))
  assert.deepEqual(plannedUploads(['CHK_501_2026-01-05_front.png', 'notes.txt'], 'wf-1111'),
    [{ file: 'CHK_501_2026-01-05_front.png', path: 'checks/wf-1111/501-front.png' }])
})

test('load files never go inside the repository', () => {
  assert.equal(isInside('/repo/apps/x', '/repo'), true)
  assert.equal(isInside('/repo', '/repo'), true)
  assert.equal(isInside('/data/out', '/repo'), false)
  assert.equal(isInside('/repo-private/out', '/repo'), false)
})

function inputs(): Phase0Inputs {
  const img = (n: string) => ({ fileName: n, sha256: sha('a'), sizeBytes: 10 })
  return {
    bankAccounts: [
      { code: 'sample-1111', displayName: 'Sample Bank ...1111', institution: 'Sample Bank', last4: '1111', kind: 'checking', status: 'open' },
      { code: 'sample-2222', displayName: 'Sample Bank ...2222', institution: 'Sample Bank', last4: '2222', kind: 'checking', status: 'open' },
      { code: 'other-3333', displayName: 'Other Bank ...3333', institution: 'Other Bank', last4: '3333', kind: 'checking', status: 'open' },
    ],
    roles: [{ role: 'approver', label: 'Sample Approver', email: 'approver@example.test' }, { role: 'enterer', label: 'Sample Enterer', namePrefix: 'Sam' }],
    wfLedger: { file: 'wf.csv', sha256: sha('1'), text: WF },
    wfMonthlyTotals: { file: 'wft.csv', sha256: sha('2'), text: WF_TOTALS },
    checkRegister: { file: 'reg.csv', sha256: sha('3'), text: REGISTER },
    fnbExport: { file: 'fnb.csv', sha256: sha('4'), text: FNB },
    fnbCategorized: { file: 'fnbc.csv', sha256: sha('5'), text: FNB_CAT },
    fnbStatementScans: [{ file: 'scan.txt', sha256: sha('6'), text: OCR }],
    landlordIndex: { file: 'll.csv', sha256: sha('7'), text: LANDLORDS },
    checkImages: { folder: 'imgs', listSha256: sha('8'), files: [
      img('CHK_501_2026-01-05_front.png'), img('CHK_501_2026-01-05_back.png'),
      img('CHK_504_2026-02-02_front.png'), img('CHK_504_2026-02-02_back.png')] },
  }
}

test('Phase 0 load: ordered files, expected totals, unknown payees left blank', () => {
  const load = buildPhase0Load(inputs())
  assert.deepEqual(load.files.map((f) => f.name), [
    '01-finance-roles.sql', '02-bank-accounts-and-funds.sql', '03-payees.sql', '04-sample-1111-transactions.sql',
    '05-sample-2222-transactions.sql', '06-other-3333-transactions.sql', '07-checks.sql', '08-check-image-documents.sql', '09-verify.sql'])
  for (const f of load.files.slice(0, 8)) {
    assert.match(f.sql, /Run the two accounting migrations/, f.name + ' stops if the migrations have not run')
    assert.match(f.sql, /\nCOMMIT;\n/, f.name + ' is one transaction')
  }
  assert.ok(!/INSERT|UPDATE|DELETE/.test(load.files[8].sql), 'the verify file only reads')
  const e = Object.fromEntries(load.expectations.map((x) => [x.item, x.expected]))
  assert.equal(e['Payee folders'], 2)
  assert.equal(e['Checks'], 5, '4 register checks + 1 export-only check')
  assert.equal(e['Unknown-payee checks'], 2)
  assert.equal(e['Unknown-payee checks total (cents)'], 34000)
  assert.equal(e['Landlord checks total (cents)'], 33000)
  assert.equal(e['Checks linked to a bank line'], 4, 'the new check has no bank line yet')
  assert.equal(e['other-3333 scanned months that tie out'], 1)
  assert.equal(e['Check image documents'], 4)
  assert.equal(e['sample-1111 net of all lines (cents)'], 63000)
  const checksSql = load.files[6].sql
  assert.match(checksSql, /\('sample-1111', '503', '2026-01-07', 4000, NULL, 'unknown', NULL,/)
  assert.match(checksSql, /\('other-3333', '7001', '2026-01-20', 30000, NULL, 'unknown', NULL,/)
  assert.match(load.files[0].sql, /lower\(o\.email\) = lower\('approver@example\.test'\)/)
  assert.match(load.files[0].sql, /ILIKE 'Sam%'/)
  assert.equal(load.summary.landlordTotal, '$330.00')
})

test('Phase 0 load refuses inconsistent inputs instead of guessing', () => {
  const bad = inputs()
  bad.checkImages.files = bad.checkImages.files.filter((f) => !f.fileName.includes('504_2026-02-02_back'))
  assert.throws(() => buildPhase0Load(bad), /back file is missing/)
  const stray = inputs()
  stray.checkImages.files.push({ fileName: 'CHK_502_2026-01-06_front.png', sha256: sha('b'), sizeBytes: 1 })
  assert.throws(() => buildPhase0Load(stray), /register says no image/)
  const full = inputs()
  full.bankAccounts[0].last4 = '123456789'
  assert.throws(() => buildPhase0Load(full), /last 4 digits/)
  const missingBank = inputs()
  missingBank.bankAccounts = missingBank.bankAccounts.slice(1)
  assert.throws(() => buildPhase0Load(missingBank), /ending 1111/)
})
