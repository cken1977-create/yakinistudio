// Builds the ordered, ready-to-paste SQL files that load existing records
// into the Phase 0 finance tables. Pure function: the caller reads the source
// files and passes their text in. Output contains real records, so it must be
// written OUTSIDE this repository (scripts/finance/build-phase0-load.ts
// refuses to write inside it).
import { formatCents } from './money'
import { buildPayeeFolders, type PayeeFolder } from './payees'
import {
  applyFnbCategories, checkImageStoragePath, checksFromBankLines, parseCheckImageName, parseCheckRegister,
  parseFnbExport, parseLandlordIndex, parseWfLedger, parseWfMonthlyTotals,
  type BankLine, type CheckRecord, type StatementTotals,
} from './sources'
import { parseOcrStatementSummaries, statementTies } from './statement-ocr'
import { lit, REQUIRE_MIGRATIONS, valuesChunks, type SqlValue } from './sql'

export type SourceFile = { file: string; sha256: string; text: string }

export type BankAccountConfig = {
  code: string
  displayName: string
  institution: string
  last4: string
  kind: 'checking' | 'savings' | 'other'
  status: 'open' | 'closed' | 'unknown'
  openedOn?: string | null
  notes?: string | null
}

export type RoleAssignment = {
  role: 'finance_admin' | 'approver' | 'enterer' | 'bookkeeper' | 'reviewer'
  label: string
  email?: string
  namePrefix?: string
}

export type CheckImageInput = { fileName: string; sha256: string; sizeBytes: number }

export type Phase0Inputs = {
  bankAccounts: BankAccountConfig[]
  roles: RoleAssignment[]
  wfLedger: SourceFile
  wfMonthlyTotals: SourceFile
  checkRegister: SourceFile
  fnbExport: SourceFile
  fnbCategorized: SourceFile
  fnbStatementScans: SourceFile[]
  landlordIndex: SourceFile
  /** listSha256 = sha256 of the sorted file hashes joined by newlines. */
  checkImages: { folder: string; listSha256: string; files: CheckImageInput[] }
  reviewNotes?: Record<string, string>
  fnbExportCheckNote?: string
}

export type LoadFile = { name: string; title: string; sql: string }

export type Expectation = { item: string; expected: number; actualSql: string }

export type Phase0Load = { files: LoadFile[]; expectations: Expectation[]; summary: Record<string, string | number> }

const batchKey = (kind: string, sha: string) => kind + ':' + sha.slice(0, 16)

function header(title: string, lines: string[]): string {
  return ['-- VIZIONZ SANKOFA · Accounting Phase 0 data load · ' + title,
    '-- Generated ' + new Date().toISOString().slice(0, 10) + '. Contains real organization records: keep private.',
    ...lines.map((l) => '-- ' + l), '-- Safe to run more than once (rows that already exist are skipped).', '',
    REQUIRE_MIGRATIONS, '', 'BEGIN;', ''].join('\n')
}

function batchInsert(kind: string, src: SourceFile, rowCount: number, bankCode: string | null,
  period: [string | null, string | null], notes: string | null): string {
  return ['INSERT INTO public.vs_fin_import_batches',
    '  (batch_key, source_kind, bank_account_id, source_file, source_sha256, row_count, period_start, period_end, notes)',
    'SELECT ' + [lit(batchKey(kind, src.sha256)), lit(kind)].join(', ') + ', ' +
      (bankCode ? '(SELECT id FROM public.vs_fin_bank_accounts WHERE code = ' + lit(bankCode) + ')' : 'NULL') + ', ' +
      [lit(src.file), lit(src.sha256), lit(rowCount), lit(period[0]), lit(period[1]), lit(notes)].join(', '),
    'ON CONFLICT (batch_key) DO NOTHING;', ''].join('\n')
}

function bankCodeFor(accounts: BankAccountConfig[], last4: string): string {
  const matches = accounts.filter((a) => a.last4 === last4)
  if (matches.length !== 1) throw new Error('Expected exactly one configured bank account ending ' + last4)
  return matches[0].code
}

function bankLineInserts(lines: BankLine[], bankCode: string, kind: string, src: SourceFile): string {
  const rows: SqlValue[][] = lines.map((l) => [l.sourceKey, l.postedOn, l.description, l.memo, l.amountCents, l.txnType,
    l.checkNumber, l.runningBalanceCents, l.bankReference, l.statementMonth, l.sourceCategory, l.sourceFunder,
    l.sourceFlag, l.sourceSupportStatus])
  return valuesChunks(rows).map((chunk) => [
    'INSERT INTO public.vs_fin_bank_transactions',
    '  (bank_account_id, import_batch_id, source_key, posted_on, description, memo, amount_cents, txn_type,',
    '   check_number, running_balance_cents, bank_reference, statement_month, source_category, source_funder,',
    '   source_flag, source_support_status)',
    'SELECT a.id, b.id, v.k, v.d::date, v.ds, v.m, v.amt, v.tt, v.cn, v.rb, v.ref, v.sm, v.sc, v.sf, v.fl, v.ss',
    'FROM (VALUES',
    chunk,
    ') AS v(k, d, ds, m, amt, tt, cn, rb, ref, sm, sc, sf, fl, ss)',
    'JOIN public.vs_fin_bank_accounts a ON a.code = ' + lit(bankCode),
    'JOIN public.vs_fin_import_batches b ON b.batch_key = ' + lit(batchKey(kind, src.sha256)),
    'ON CONFLICT (bank_account_id, source_key) DO NOTHING;', ''].join('\n')).join('\n')
}

function statementInserts(stmts: StatementTotals[], bankCode: string, source: string, kind: string, src: SourceFile): string {
  if (stmts.length === 0) return ''
  const rows: SqlValue[][] = stmts.map((s) => [s.periodMonth, s.beginningCents, s.creditsCents, s.debitsCents,
    s.creditsCount, s.debitsCount, s.endingCents, s.note])
  return valuesChunks(rows).map((chunk) => [
    'INSERT INTO public.vs_fin_bank_statements',
    '  (bank_account_id, period_month, source, beginning_cents, credits_cents, debits_cents, credits_count,',
    '   debits_count, ending_cents, import_batch_id, notes)',
    'SELECT a.id, v.pm::date, ' + lit(source) + ', v.bc::bigint, v.cc::bigint, v.dc::bigint, v.cn::int, v.dn::int, v.ec::bigint, b.id, v.nt',
    'FROM (VALUES',
    chunk,
    ') AS v(pm, bc, cc, dc, cn, dn, ec, nt)',
    'JOIN public.vs_fin_bank_accounts a ON a.code = ' + lit(bankCode),
    'JOIN public.vs_fin_import_batches b ON b.batch_key = ' + lit(batchKey(kind, src.sha256)),
    'ON CONFLICT (bank_account_id, period_month, source) DO NOTHING;', ''].join('\n')).join('\n')
}

function dateRange(dates: string[]): [string | null, string | null] {
  if (dates.length === 0) return [null, null]
  const sorted = [...dates].sort()
  return [sorted[0], sorted[sorted.length - 1]]
}

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0)

export function buildPhase0Load(input: Phase0Inputs): Phase0Load {
  const accounts = input.bankAccounts
  for (const a of accounts) {
    if (!/^[0-9]{4}$/.test(a.last4)) throw new Error('Bank account ' + a.code + ' must give only the last 4 digits')
  }
  const files: LoadFile[] = []
  const expectations: Expectation[] = []

  // ── 01 roles ──────────────────────────────────────────────────────────────
  const roleBlocks = input.roles.map((r) => {
    if (!r.email && !r.namePrefix) throw new Error('Role for ' + r.label + ' needs an email or a name prefix')
    const cond = r.email
      ? 'lower(o.email) = lower(' + lit(r.email) + ')'
      : '(o.display_name ILIKE ' + lit(r.namePrefix + '%') + ' OR o.email ILIKE ' + lit(r.namePrefix + '%') + ')'
    return [
      '  SELECT count(*), min(o.user_id::text) INTO n, uid FROM public.vs_operators o',
      '  WHERE o.revoked_at IS NULL AND o.role <> \'pending\' AND ' + cond + ';',
      '  IF n = 1 THEN',
      '    INSERT INTO public.vs_fin_members (user_id, finance_role, notes)',
      '    VALUES (uid::uuid, ' + lit(r.role) + ', ' + lit('Phase 0 setup: ' + r.label) + ')',
      '    ON CONFLICT (user_id) DO NOTHING;',
      '    RAISE NOTICE ' + lit(r.label + ' -> ' + r.role) + ';',
      '  ELSE',
      '    RAISE NOTICE ' + lit(r.label + ': found % matching logins, so no role was given. Add it by hand.') + ', n;',
      '  END IF;'].join('\n')
  })
  files.push({ name: '01-finance-roles.sql', title: 'Finance roles', sql: [
    header('Finance roles', ['Gives the finance roles from the approved plan to existing portal logins.',
      'A person is matched only if exactly one active login fits; otherwise nothing is given.',
      'The bookkeeper role is not assigned here: no bookkeeper login exists yet.']),
    'DO $roles$', 'DECLARE n integer; uid text;', 'BEGIN', ...roleBlocks, 'END $roles$;', '', 'COMMIT;', '',
    '-- Who has finance access now:',
    'SELECT o.display_name, o.email, m.finance_role, m.granted_at',
    'FROM public.vs_fin_members m JOIN public.vs_operators o ON o.user_id = m.user_id',
    'WHERE m.revoked_at IS NULL ORDER BY m.finance_role, o.display_name;', ''].join('\n') })

  // ── 02 bank accounts, cash sub-accounts, grant funds ─────────────────────
  const glRows: SqlValue[][] = accounts.map((a) => ['1010-' + a.last4, 'Cash - ' + a.displayName, 'asset', 'debit', 'cash',
    'Part X line 1', false, 'Cash sub-account for ' + a.displayName + '.'])
  const bankRows: SqlValue[][] = accounts.map((a) => [a.code, a.displayName, a.institution, a.last4, a.kind, a.status,
    a.openedOn ?? null, a.notes ?? null, '1010-' + a.last4])
  files.push({ name: '02-bank-accounts-and-funds.sql', title: 'Bank accounts and funds', sql: [
    header('Bank accounts and funds', ['Adds the organization bank accounts (last 4 digits only), a cash',
      'sub-account for each, and one restricted fund for every awarded grant already in the portal.']),
    'INSERT INTO public.vs_fin_accounts (code, name, account_type, normal_balance, subtype, form_990_ref, is_holding, description)',
    'VALUES', valuesChunks(glRows, 1000)[0], 'ON CONFLICT (code) DO NOTHING;', '',
    'INSERT INTO public.vs_fin_bank_accounts (code, display_name, institution, account_last4, account_kind, status, opened_on, notes, gl_account_id)',
    'SELECT v.code, v.dn, v.inst, v.l4, v.kind, v.st, v.od::date, v.nt, g.id',
    'FROM (VALUES', valuesChunks(bankRows, 1000)[0], ') AS v(code, dn, inst, l4, kind, st, od, nt, gl)',
    'JOIN public.vs_fin_accounts g ON g.code = v.gl',
    'ON CONFLICT (code) DO NOTHING;', '',
    'SELECT public.vs_fin_ensure_grant_funds() AS grant_funds_added;', '', 'COMMIT;', ''].join('\n') })
  expectations.push({ item: 'Bank accounts', expected: accounts.length,
    actualSql: 'SELECT count(*) FROM public.vs_fin_bank_accounts WHERE code IN (' + accounts.map((a) => lit(a.code)).join(', ') + ')' })

  // ── 03 payees ────────────────────────────────────────────────────────────
  const register = parseCheckRegister(input.checkRegister.text)
  const landlordIndex = parseLandlordIndex(input.landlordIndex.text)
  const folders = buildPayeeFolders(register, landlordIndex, input.reviewNotes ?? {})
  const payeeRows: SqlValue[][] = folders.map((f) => [f.slug, f.displayName, f.kind, f.sourceCategory, f.needsReviewNote,
    'Loaded from the check register (' + f.checkCount + ' checks, ' + formatCents(f.totalCents) + ').' +
      (f.review1099Years.length ? ' $600+ in ' + f.review1099Years.join(', ') + ': W-9 needed for 1099 review.' : '')])
  files.push({ name: '03-payees.sql', title: 'Payee folders', sql: [
    header('Payee folders', ['One folder per payee named on a check: ' + folders.filter((f) => f.kind === 'landlord').length +
      ' landlords / housing providers and ' + folders.filter((f) => f.kind !== 'landlord').length + ' other named payees.',
      'Checks with an unknown payee do not get a folder. W-9, lease and contact details start missing.']),
    batchInsert('payee_index', input.landlordIndex, landlordIndex.length, null, [null, null], 'Landlord folder index (Dec 11 2026).'),
    'INSERT INTO public.vs_fin_payees (slug, display_name, payee_kind, source_category, needs_review_note, notes)',
    'VALUES', valuesChunks(payeeRows, 1000)[0], 'ON CONFLICT (slug) DO NOTHING;', '', 'COMMIT;', ''].join('\n') })
  const landlords = folders.filter((f) => f.kind === 'landlord')
  expectations.push({ item: 'Payee folders', expected: folders.length,
    actualSql: 'SELECT count(*) FROM public.vs_fin_payees' })
  expectations.push({ item: 'Landlord / housing provider folders', expected: landlords.length,
    actualSql: "SELECT count(*) FROM public.vs_fin_payees WHERE payee_kind = 'landlord'" })

  // ── 04 Wells Fargo lines + statement totals (one file per account) ────────
  const wfLines = parseWfLedger(input.wfLedger.text)
  const wfTotals = parseWfMonthlyTotals(input.wfMonthlyTotals.text)
  const wfAccounts = [...new Set(wfLines.map((l) => l.accountLast4))].sort()
  let step = 4
  for (const l4 of wfAccounts) {
    const code = bankCodeFor(accounts, l4)
    const lines = wfLines.filter((l) => l.accountLast4 === l4)
    const totals = wfTotals.filter((t) => t.accountLast4 === l4)
    const range = dateRange(lines.map((l) => l.postedOn))
    files.push({ name: String(step).padStart(2, '0') + '-' + code + '-transactions.sql', title: code + ' transactions', sql: [
      header(code + ' bank lines', [lines.length + ' statement lines ' + range[0] + ' to ' + range[1] + ' and ' + totals.length + ' monthly statement totals.',
        'Categories are the self-audit\'s best-effort hints, not book coding.']),
      batchInsert('bank_statement_ledger', input.wfLedger, wfLines.length, null, dateRange(wfLines.map((l) => l.postedOn)),
        'Wells Fargo statement ledger from the text statements (self-audit Dec 9-11 2026).'),
      batchInsert('bank_statement_ledger', input.wfMonthlyTotals, wfTotals.length, null, [null, null],
        'Wells Fargo monthly statement totals.'),
      bankLineInserts(lines, code, 'bank_statement_ledger', input.wfLedger),
      statementInserts(totals, code, 'statement_text', 'bank_statement_ledger', input.wfMonthlyTotals),
      'COMMIT;', ''].join('\n') })
    expectations.push({ item: code + ' bank lines', expected: lines.length,
      actualSql: 'SELECT count(*) FROM public.vs_fin_bank_transactions t JOIN public.vs_fin_bank_accounts a ON a.id = t.bank_account_id WHERE a.code = ' + lit(code) })
    expectations.push({ item: code + ' net of all lines (cents)', expected: sum(lines.map((l) => l.amountCents)),
      actualSql: 'SELECT coalesce(sum(t.amount_cents), 0) FROM public.vs_fin_bank_transactions t JOIN public.vs_fin_bank_accounts a ON a.id = t.bank_account_id WHERE a.code = ' + lit(code) })
    expectations.push({ item: code + ' monthly statements', expected: totals.length,
      actualSql: "SELECT count(*) FROM public.vs_fin_bank_statements s JOIN public.vs_fin_bank_accounts a ON a.id = s.bank_account_id WHERE s.source = 'statement_text' AND a.code = " + lit(code) })
    step++
  }

  // ── First National Bank export + 2025 statement scans ────────────────────
  const fnb = parseFnbExport(input.fnbExport.text)
  const fnbLines = applyFnbCategories(fnb.lines, input.fnbCategorized.text)
  const fnbCode = bankCodeFor(accounts, fnb.accountLast4)
  const scans = input.fnbStatementScans.flatMap((s) => parseOcrStatementSummaries(s.text, fnb.accountLast4).map((t) => ({ t, s })))
  const fnbRange = dateRange(fnbLines.map((l) => l.postedOn))
  files.push({ name: String(step).padStart(2, '0') + '-' + fnbCode + '-transactions.sql', title: fnbCode + ' transactions', sql: [
    header(fnbCode + ' bank lines', [fnbLines.length + ' posted lines from the online export (' + fnbRange[0] + ' to ' + fnbRange[1] + '), with',
      'the self-audit category hints, and ' + scans.length + ' monthly totals read by OCR from scanned statements',
      '(not yet checked against bank originals; values the scan missed are left empty).']),
    batchInsert('bank_export', input.fnbExport, fnbLines.length, fnbCode, fnbRange, 'Online transaction export. Date range on file: ' + (fnb.dateRange ?? 'not shown') + '.'),
    batchInsert('bank_export', input.fnbCategorized, fnbLines.length, fnbCode, fnbRange, 'Self-audit category hints for the export.'),
    ...input.fnbStatementScans.map((s) => batchInsert('bank_statement_ocr', s,
      scans.filter((x) => x.s === s).length, fnbCode, [null, null], 'OCR of scanned statements; verify against originals.')),
    bankLineInserts(fnbLines, fnbCode, 'bank_export', input.fnbExport),
    ...input.fnbStatementScans.map((s) => statementInserts(scans.filter((x) => x.s === s).map((x) => x.t), fnbCode,
      'statement_ocr', 'bank_statement_ocr', s)),
    'COMMIT;', ''].join('\n') })
  step++
  expectations.push({ item: fnbCode + ' bank lines', expected: fnbLines.length,
    actualSql: 'SELECT count(*) FROM public.vs_fin_bank_transactions t JOIN public.vs_fin_bank_accounts a ON a.id = t.bank_account_id WHERE a.code = ' + lit(fnbCode) })
  expectations.push({ item: fnbCode + ' net of all lines (cents)', expected: sum(fnbLines.map((l) => l.amountCents)),
    actualSql: 'SELECT coalesce(sum(t.amount_cents), 0) FROM public.vs_fin_bank_transactions t JOIN public.vs_fin_bank_accounts a ON a.id = t.bank_account_id WHERE a.code = ' + lit(fnbCode) })
  expectations.push({ item: fnbCode + ' scanned monthly statements', expected: scans.length,
    actualSql: "SELECT count(*) FROM public.vs_fin_bank_statements s JOIN public.vs_fin_bank_accounts a ON a.id = s.bank_account_id WHERE s.source = 'statement_ocr' AND a.code = " + lit(fnbCode) })
  expectations.push({ item: fnbCode + ' scanned months that tie out', expected: scans.filter((x) => statementTies(x.t) === true).length,
    actualSql: "SELECT count(*) FROM public.vs_fin_bank_statements s JOIN public.vs_fin_bank_accounts a ON a.id = s.bank_account_id WHERE s.source = 'statement_ocr' AND s.ties AND a.code = " + lit(fnbCode) })

  // ── Checks ───────────────────────────────────────────────────────────────
  const registerKeys = new Set(register.map((c) => c.accountLast4 + ':' + c.checkNumber))
  const exportChecks = checksFromBankLines(fnbLines, input.fnbExportCheckNote ?? 'Payee unknown: no check image on file yet.')
    .filter((c) => !registerKeys.has(c.accountLast4 + ':' + c.checkNumber))
  const allChecks: CheckRecord[] = [...register, ...exportChecks]
  const folderByName = new Map(folders.map((f) => [f.displayName, f]))
  const checkRows: SqlValue[][] = allChecks.map((c) => [bankCodeFor(accounts, c.accountLast4), c.checkNumber, c.postedOn,
    c.amountCents, c.payeeName ? (folderByName.get(c.payeeName) as PayeeFolder).slug : null, c.payeeStatus, c.payeeName,
    c.memo, c.endorsement, c.bankStatus, c.imageStatus, c.category, c.notes])
  const allLines = [...wfLines, ...fnbLines]
  const linkable = allChecks.filter((c) => allLines.filter((l) => l.accountLast4 === c.accountLast4 &&
    l.checkNumber === c.checkNumber && l.amountCents === -c.amountCents).length === 1).length
  files.push({ name: String(step).padStart(2, '0') + '-checks.sql', title: 'Checks', sql: [
    header('Checks', [allChecks.length + ' checks: ' + register.length + ' from the check register and ' + exportChecks.length + ' from the bank export.',
      allChecks.filter((c) => c.payeeStatus === 'unknown').length + ' have an unknown payee and stay unknown until a check image names one.',
      'Each check is linked to its bank line when exactly one line has the same check number and amount.']),
    batchInsert('check_register', input.checkRegister, register.length, null, dateRange(register.map((c) => c.postedOn)),
      'Wells Fargo check register with payees read from check images (Dec 11 2026).'),
    ...valuesChunks(checkRows).map((chunk) => [
      'INSERT INTO public.vs_fin_checks (bank_account_id, check_number, posted_on, amount_cents, payee_id, payee_status,',
      '  payee_name_as_written, memo, endorsement, bank_status, image_status, source_category, notes, import_batch_id)',
      'SELECT a.id, v.cn, v.d::date, v.amt, p.id, v.ps, v.pn, v.memo, v.en, v.bs, v.img, v.cat, v.nt,',
      '  (SELECT id FROM public.vs_fin_import_batches WHERE batch_key = ' + lit(batchKey('check_register', input.checkRegister.sha256)) + ')',
      'FROM (VALUES', chunk, ') AS v(bank, cn, d, amt, slug, ps, pn, memo, en, bs, img, cat, nt)',
      'JOIN public.vs_fin_bank_accounts a ON a.code = v.bank',
      'LEFT JOIN public.vs_fin_payees p ON p.slug = v.slug',
      'ON CONFLICT (bank_account_id, check_number) DO NOTHING;', ''].join('\n')),
    '-- Link each check to its bank line (only when the match is unambiguous).',
    'UPDATE public.vs_fin_checks c SET bank_transaction_id = t.id',
    'FROM public.vs_fin_bank_transactions t',
    'WHERE c.bank_transaction_id IS NULL',
    '  AND t.bank_account_id = c.bank_account_id AND t.check_number = c.check_number AND t.amount_cents = -c.amount_cents',
    '  AND (SELECT count(*) FROM public.vs_fin_bank_transactions t2 WHERE t2.bank_account_id = c.bank_account_id',
    '       AND t2.check_number = c.check_number AND t2.amount_cents = -c.amount_cents) = 1',
    '  AND NOT EXISTS (SELECT 1 FROM public.vs_fin_checks c2 WHERE c2.bank_transaction_id = t.id);', '',
    'COMMIT;', ''].join('\n') })
  step++
  const known = allChecks.filter((c) => c.payeeStatus !== 'unknown')
  const unknown = allChecks.filter((c) => c.payeeStatus === 'unknown')
  const landlordNames = new Set(landlords.map((f) => f.displayName))
  const llChecks = known.filter((c) => landlordNames.has(c.payeeName as string))
  const otherChecks = known.filter((c) => !landlordNames.has(c.payeeName as string))
  const llJoin = "FROM public.vs_fin_checks c JOIN public.vs_fin_payees p ON p.id = c.payee_id WHERE p.payee_kind = 'landlord'"
  expectations.push(
    { item: 'Checks', expected: allChecks.length, actualSql: 'SELECT count(*) FROM public.vs_fin_checks' },
    { item: 'Checks linked to a bank line', expected: linkable, actualSql: 'SELECT count(*) FROM public.vs_fin_checks WHERE bank_transaction_id IS NOT NULL' },
    { item: 'Landlord checks', expected: llChecks.length, actualSql: 'SELECT count(*) ' + llJoin },
    { item: 'Landlord checks total (cents)', expected: sum(llChecks.map((c) => c.amountCents)), actualSql: 'SELECT coalesce(sum(c.amount_cents), 0) ' + llJoin },
    { item: 'Other named-payee checks', expected: otherChecks.length,
      actualSql: "SELECT count(*) FROM public.vs_fin_checks c JOIN public.vs_fin_payees p ON p.id = c.payee_id WHERE p.payee_kind <> 'landlord'" },
    { item: 'Other named-payee checks total (cents)', expected: sum(otherChecks.map((c) => c.amountCents)),
      actualSql: "SELECT coalesce(sum(c.amount_cents), 0) FROM public.vs_fin_checks c JOIN public.vs_fin_payees p ON p.id = c.payee_id WHERE p.payee_kind <> 'landlord'" },
    { item: 'Unknown-payee checks', expected: unknown.length, actualSql: "SELECT count(*) FROM public.vs_fin_checks WHERE payee_status = 'unknown'" },
    { item: 'Unknown-payee checks total (cents)', expected: sum(unknown.map((c) => c.amountCents)),
      actualSql: "SELECT coalesce(sum(amount_cents), 0) FROM public.vs_fin_checks WHERE payee_status = 'unknown'" },
  )
  for (const year of [...new Set(llChecks.map((c) => c.postedOn.slice(0, 4)))].sort()) {
    expectations.push({ item: 'Landlord checks total ' + year + ' (cents)', expected: sum(llChecks.filter((c) => c.postedOn.startsWith(year)).map((c) => c.amountCents)),
      actualSql: 'SELECT coalesce(sum(c.amount_cents), 0) ' + llJoin + ' AND extract(year FROM c.posted_on) = ' + Number(year) })
  }
  expectations.push({ item: 'Landlords paid $600+ in at least one year', expected: landlords.filter((f) => f.review1099Years.length > 0).length,
    actualSql: "SELECT count(DISTINCT payee_id) FROM (SELECT c.payee_id, extract(year FROM c.posted_on) y, sum(c.amount_cents) s " +
      llJoin.replace('FROM ', 'FROM ') + ' GROUP BY 1, 2 HAVING sum(c.amount_cents) >= 60000) x' })

  // ── Check image documents ────────────────────────────────────────────────
  const imgs = input.checkImages.files.map((f) => {
    const parsed = parseCheckImageName(f.fileName)
    if (!parsed) throw new Error('Not a check image file name: ' + f.fileName)
    return { ...f, ...parsed }
  })
  const regByNo = new Map(register.map((c) => [c.checkNumber, c]))
  const docRows: SqlValue[][] = imgs.map((i) => {
    const check = regByNo.get(i.checkNumber)
    if (!check) throw new Error('Image ' + i.fileName + ' has no check in the register')
    if (check.imageStatus !== 'front_and_back') throw new Error('Image ' + i.fileName + ' exists but the register says no image is saved')
    const code = bankCodeFor(accounts, check.accountLast4)
    return [code, i.checkNumber, i.side === 'front' ? 'check_image_front' : 'check_image_back',
      checkImageStoragePath(code, i.checkNumber, i.side), i.fileName, i.sizeBytes, i.sha256]
  })
  const withImage = register.filter((c) => c.imageStatus === 'front_and_back')
  for (const c of withImage) {
    for (const side of ['front', 'back']) {
      if (!imgs.some((i) => i.checkNumber === c.checkNumber && i.side === side)) {
        throw new Error('Register says check ' + c.checkNumber + ' has images but the ' + side + ' file is missing')
      }
    }
  }
  files.push({ name: String(step).padStart(2, '0') + '-check-image-documents.sql', title: 'Check image documents', sql: [
    header('Check image documents', [imgs.length + ' check images (' + withImage.length + ' checks, front and back) filed to their check and payee.',
      'The image files themselves are copied into the private finance file storage by',
      'scripts/finance/upload-check-images.ts, using the same storage paths.']),
    batchInsert('check_images', { file: input.checkImages.folder, sha256: input.checkImages.listSha256, text: '' },
      imgs.length, null, [null, null], 'Saved check images (front and back).'),
    ...valuesChunks(docRows).map((chunk) => [
      'INSERT INTO public.vs_fin_documents (check_id, payee_id, doc_type, storage_path, file_name, mime_type, file_size_bytes, sha256, status, notes)',
      "SELECT c.id, c.payee_id, v.dt, v.sp, v.fn, 'image/png', v.sz, v.sha, 'on_file', 'Saved check image from the bank.'",
      'FROM (VALUES', chunk, ') AS v(bank, cn, dt, sp, fn, sz, sha)',
      'JOIN public.vs_fin_bank_accounts a ON a.code = v.bank',
      'JOIN public.vs_fin_checks c ON c.bank_account_id = a.id AND c.check_number = v.cn',
      'ON CONFLICT (storage_path) DO NOTHING;', ''].join('\n')),
    'COMMIT;', ''].join('\n') })
  step++
  expectations.push({ item: 'Check image documents', expected: imgs.length,
    actualSql: "SELECT count(*) FROM public.vs_fin_documents WHERE doc_type IN ('check_image_front', 'check_image_back')" })

  // ── Verify (read only) ───────────────────────────────────────────────────
  const verify = [
    '-- VIZIONZ SANKOFA · Accounting Phase 0 · Check the load (read only, changes nothing)',
    '-- Every row should say OK. Anything that says CHECK needs a look before Phase 1.',
    'SELECT item, expected, actual, CASE WHEN expected = actual THEN \'OK\' ELSE \'CHECK\' END AS result',
    'FROM (',
    expectations.map((e, i) => '  SELECT ' + i + ' AS n, ' + lit(e.item) + ' AS item, ' + lit(e.expected) + '::numeric AS expected, (' + e.actualSql + ')::numeric AS actual')
      .join('\n  UNION ALL\n'),
    ') x ORDER BY n;', ''].join('\n')
  files.push({ name: String(step).padStart(2, '0') + '-verify.sql', title: 'Verify the load', sql: verify })

  const summary: Record<string, string | number> = {
    payeeFolders: folders.length,
    landlordFolders: landlords.length,
    landlordChecks: llChecks.length,
    landlordTotal: formatCents(sum(llChecks.map((c) => c.amountCents))),
    otherNamedPayees: folders.length - landlords.length,
    otherNamedChecks: otherChecks.length,
    otherNamedTotal: formatCents(sum(otherChecks.map((c) => c.amountCents))),
    unknownChecks: unknown.length,
    unknownTotal: formatCents(sum(unknown.map((c) => c.amountCents))),
    checks: allChecks.length,
    checksLinkedToBankLines: linkable,
    wfLines: wfLines.length,
    fnbLines: fnbLines.length,
    wfMonthlyStatements: wfTotals.length,
    fnbScannedMonths: scans.length,
    fnbScannedMonthsTie: scans.filter((x) => statementTies(x.t) === true).length,
    checkImages: imgs.length,
    landlords600Plus: landlords.filter((f) => f.review1099Years.length > 0).length,
  }
  return { files, expectations, summary }
}

