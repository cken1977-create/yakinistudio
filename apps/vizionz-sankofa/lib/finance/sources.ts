// Parsers for the source files the Phase 0 load reads. Each parser keeps the
// bank's own words and numbers; nothing is guessed or filled in.
import { parseCsv, requireColumns } from './csv'
import { last4, requireCents, toCents } from './money'

export type BankLine = {
  accountLast4: string
  sourceKey: string
  postedOn: string // YYYY-MM-DD
  description: string
  memo: string | null
  amountCents: number // + in, - out
  txnType: string | null
  checkNumber: string | null
  runningBalanceCents: number | null
  bankReference: string | null
  statementMonth: string | null
  sourceCategory: string | null
  sourceFunder: string | null
  sourceFlag: string | null
  sourceSupportStatus: string | null
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function isoDate(raw: string, source: string): string {
  const s = raw.trim()
  if (ISO_DATE.test(s)) return s
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s)
  if (!m) throw new Error(source + ': not a date "' + raw + '"')
  return m[3] + '-' + m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0')
}

const blank = (v: string | undefined): string | null => (v === undefined || v.trim() === '' ? null : v.trim())

// ─── Wells Fargo statement ledger (from the text statements) ────────────────

const WF_COLUMNS = ['date', 'account', 'statement', 'type', 'check_no', 'description', 'credit', 'debit',
  'bank_ending_daily_balance', 'category_best_effort', 'funder_or_source', 'match_status']

/**
 * One line per statement transaction. The key is account + statement month +
 * position inside that statement, which never changes for a closed statement.
 */
export function parseWfLedger(text: string): BankLine[] {
  const rows = parseCsv(text)
  requireColumns(rows, WF_COLUMNS, 'Wells Fargo ledger')
  const position = new Map<string, number>()
  return rows.map((r, i) => {
    const credit = toCents(r.credit)
    const debit = toCents(r.debit)
    if ((credit === null) === (debit === null)) {
      throw new Error('Wells Fargo ledger row ' + (i + 2) + ' must have exactly one of credit or debit')
    }
    const acct = last4(r.account)
    const stmt = r.statement
    if (!/^\d{4}-\d{2}$/.test(stmt)) throw new Error('Wells Fargo ledger row ' + (i + 2) + ': bad statement month')
    const k = acct + ':' + stmt
    const n = (position.get(k) ?? 0) + 1
    position.set(k, n)
    const amount = credit !== null ? credit : -(debit as number)
    if (amount === 0) throw new Error('Wells Fargo ledger row ' + (i + 2) + ' has a zero amount')
    return {
      accountLast4: acct,
      sourceKey: 'wf-stmt:' + stmt + ':' + String(n).padStart(4, '0'),
      postedOn: isoDate(r.date, 'Wells Fargo ledger'),
      description: r.description,
      memo: null,
      amountCents: amount,
      txnType: blank(r.type),
      checkNumber: blank(r.check_no),
      runningBalanceCents: toCents(r.bank_ending_daily_balance),
      bankReference: null,
      statementMonth: stmt,
      sourceCategory: blank(r.category_best_effort),
      sourceFunder: blank(r.funder_or_source),
      sourceFlag: blank(r.match_status),
      sourceSupportStatus: null,
    }
  })
}

// ─── First National Bank Texas online export ───────────────────────────────

export type FnbExport = { accountLast4: string; dateRange: string | null; lines: BankLine[] }

/**
 * The export starts with a few "Label : value" lines, then a CSV header that
 * begins with "Transaction Number". A check number is only trusted on lines
 * the bank describes as CHECK (other lines can carry stray numbers).
 */
export function parseFnbExport(text: string): FnbExport {
  const allLines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  const headerAt = allLines.findIndex((l) => l.startsWith('Transaction Number'))
  if (headerAt < 0) throw new Error('First National Bank export: header row not found')
  const preamble = allLines.slice(0, headerAt)
  const acctLine = preamble.find((l) => /^Account Number\s*:/.test(l))
  if (!acctLine) throw new Error('First National Bank export: account number line not found')
  const accountLast4 = last4(acctLine.split(':')[1])
  const rangeLine = preamble.find((l) => /^Date Range\s*:/.test(l))
  const rows = parseCsv(allLines.slice(headerAt).join('\n'))
  requireColumns(rows, ['Transaction Number', 'Date', 'Description', 'Memo', 'Amount Debit', 'Amount Credit', 'Balance', 'Check Number'],
    'First National Bank export')
  const seen = new Map<string, number>()
  const lines = rows.map((r, i): BankLine => {
    const debit = toCents(r['Amount Debit'])
    const credit = toCents(r['Amount Credit'])
    if ((debit === null) === (credit === null)) {
      throw new Error('First National Bank export row ' + (i + 1) + ' must have exactly one of debit or credit')
    }
    // Debits are exported as negative numbers already; normalize either way.
    const amount = credit !== null ? Math.abs(credit) : -Math.abs(debit as number)
    const ref = r['Transaction Number']
    if (!ref) throw new Error('First National Bank export row ' + (i + 1) + ' has no transaction number')
    const n = (seen.get(ref) ?? 0) + 1
    seen.set(ref, n)
    const isCheck = r.Description.trim().toUpperCase() === 'CHECK'
    return {
      accountLast4,
      sourceKey: 'fnb-txn:' + ref + (n > 1 ? '#' + n : ''),
      postedOn: isoDate(r.Date, 'First National Bank export'),
      description: r.Description,
      memo: blank(r.Memo),
      amountCents: amount,
      txnType: isCheck ? 'check' : null,
      checkNumber: isCheck ? blank(r['Check Number']) : null,
      runningBalanceCents: toCents(r.Balance),
      bankReference: ref,
      statementMonth: null,
      sourceCategory: null,
      sourceFunder: null,
      sourceFlag: null,
      sourceSupportStatus: null,
    }
  })
  return { accountLast4, dateRange: rangeLine ? rangeLine.split(':').slice(1).join(':').trim() : null, lines }
}

/**
 * Adds the self-audit's category hints to export lines. Rows are matched on
 * date + amount in order; every categorized row must find exactly one line.
 */
export function applyFnbCategories(lines: BankLine[], categorizedCsv: string): BankLine[] {
  const rows = parseCsv(categorizedCsv)
  requireColumns(rows, ['date', 'amount', 'category', 'audit_flag', 'support_status'], 'categorized export')
  const used = new Set<number>()
  const out = lines.map((l) => ({ ...l }))
  for (const [i, r] of rows.entries()) {
    const date = isoDate(r.date, 'categorized export')
    const amount = requireCents(r.amount, 'categorized export amount')
    const idx = out.findIndex((l, j) => !used.has(j) && l.postedOn === date && l.amountCents === amount)
    if (idx < 0) throw new Error('Categorized row ' + (i + 2) + ' (' + date + ' ' + r.amount + ') has no matching bank line')
    used.add(idx)
    out[idx].sourceCategory = blank(r.category)
    out[idx].sourceFlag = blank(r.audit_flag)
    out[idx].sourceSupportStatus = blank(r.support_status)
  }
  return out
}

// ─── Wells Fargo monthly statement totals ──────────────────────────────────

export type StatementTotals = {
  accountLast4: string
  periodMonth: string // YYYY-MM-01
  beginningCents: number | null
  creditsCents: number | null
  debitsCents: number | null
  creditsCount: number | null
  debitsCount: number | null
  endingCents: number | null
  note: string | null
}

export function parseWfMonthlyTotals(text: string): StatementTotals[] {
  const rows = parseCsv(text)
  requireColumns(rows, ['account', 'month', 'beginning', 'bank_credits', 'bank_debits', 'ending', 'status'], 'Wells Fargo monthly totals')
  return rows.map((r) => {
    if (!/^\d{4}-\d{2}$/.test(r.month)) throw new Error('Wells Fargo monthly totals: bad month "' + r.month + '"')
    return {
      accountLast4: last4(r.account),
      periodMonth: r.month + '-01',
      beginningCents: toCents(r.beginning),
      creditsCents: toCents(r.bank_credits),
      debitsCents: toCents(r.bank_debits),
      creditsCount: null,
      debitsCount: null,
      endingCents: toCents(r.ending),
      note: r.status ? 'Self-audit status: ' + r.status : null,
    }
  })
}

// ─── Check register ─────────────────────────────────────────────────────────

export type PayeeStatus = 'identified_from_image' | 'identified_online_no_image' | 'unknown'
export type ImageStatus = 'front_and_back' | 'read_online_not_saved' | 'none'

export type CheckRecord = {
  accountLast4: string
  checkNumber: string
  postedOn: string
  amountCents: number
  payeeName: string | null
  payeeStatus: PayeeStatus
  imageStatus: ImageStatus
  category: string | null
  memo: string | null
  endorsement: string | null
  bankStatus: string | null
  notes: string | null
}

export function parseCheckRegister(text: string): CheckRecord[] {
  const rows = parseCsv(text)
  requireColumns(rows, ['check_no', 'date_posted', 'account', 'amount', 'statement_description', 'payee_from_check_image',
    'memo_on_check', 'endorsement_back', 'check_image_saved', 'payee_category', 'payee_status'], 'check register')
  const seen = new Set<string>()
  return rows.map((r, i) => {
    const line = 'check register row ' + (i + 2)
    if (!/^\d+$/.test(r.check_no)) throw new Error(line + ': bad check number')
    const acct = last4(r.account)
    const key = acct + ':' + r.check_no
    if (seen.has(key)) throw new Error(line + ': check ' + r.check_no + ' appears twice')
    seen.add(key)
    const amount = requireCents(r.amount, line + ' amount')
    if (amount <= 0) throw new Error(line + ': check amount must be positive')
    const unknown = r.payee_status.trim().toLowerCase() === 'unknown'
    const name = blank(r.payee_from_check_image)
    if (unknown && name) throw new Error(line + ': payee is marked unknown but a name is filled in')
    if (!unknown && !name) throw new Error(line + ': payee is marked known but no name is given')
    const saved = r.check_image_saved
    let imageStatus: ImageStatus
    if (saved.startsWith('Yes')) imageStatus = 'front_and_back'
    else if (/read online/i.test(saved)) imageStatus = 'read_online_not_saved'
    else if (saved === 'No' || saved === '') imageStatus = 'none'
    else throw new Error(line + ': unrecognized image status "' + saved + '"')
    let payeeStatus: PayeeStatus
    if (unknown) payeeStatus = 'unknown'
    else if (imageStatus === 'front_and_back') payeeStatus = 'identified_from_image'
    else if (imageStatus === 'read_online_not_saved') payeeStatus = 'identified_online_no_image'
    else throw new Error(line + ': payee is known but there is no image and it was not read online')
    const notes: string[] = []
    if (blank(r.payee_evidence_from_mailbox)) notes.push('Mailbox lead (not confirmed): ' + r.payee_evidence_from_mailbox)
    if (blank(r.earlier_mailbox_evidence_conflict)) notes.push('Evidence note: ' + r.earlier_mailbox_evidence_conflict)
    if (/new; not in statement register/i.test(r.payee_status)) notes.push('Found from the check image; not yet on a statement in the register.')
    return {
      accountLast4: acct,
      checkNumber: r.check_no,
      postedOn: isoDate(r.date_posted, line),
      amountCents: amount,
      payeeName: name,
      payeeStatus,
      imageStatus,
      category: blank(r.payee_category),
      memo: blank(r.memo_on_check),
      endorsement: blank(r.endorsement_back),
      bankStatus: blank(r.statement_description),
      notes: notes.length ? notes.join(' ') : null,
    }
  })
}

/** Checks that appear only in a bank export (no register row): payee unknown. */
export function checksFromBankLines(lines: BankLine[], note: string): CheckRecord[] {
  return lines
    .filter((l) => l.checkNumber && l.amountCents < 0)
    .map((l) => ({
      accountLast4: l.accountLast4,
      checkNumber: l.checkNumber as string,
      postedOn: l.postedOn,
      amountCents: -l.amountCents,
      payeeName: null,
      payeeStatus: 'unknown' as const,
      imageStatus: 'none' as const,
      category: null,
      memo: null,
      endorsement: null,
      bankStatus: null,
      notes: note,
    }))
}

// ─── Landlord folder index ──────────────────────────────────────────────────

export type LandlordIndexRow = { slug: string; payeeName: string; notes: string | null; checkCount: number; totalCents: number }

export function parseLandlordIndex(text: string): LandlordIndexRow[] {
  const rows = parseCsv(text)
  requireColumns(rows, ['folder_slug', 'payee_name', 'notes', 'check_count', 'overall_total'], 'landlord index')
  return rows.map((r) => ({
    slug: r.folder_slug,
    payeeName: r.payee_name,
    notes: blank(r.notes),
    checkCount: Number(r.check_count),
    totalCents: requireCents(r.overall_total, 'landlord index total'),
  }))
}

// ─── Check image file names ─────────────────────────────────────────────────

export type CheckImageFile = { fileName: string; checkNumber: string; date: string; side: 'front' | 'back' }

/** "CHK_1030_2024-11-08_front.png" -> parts. Other names return null. */
export function parseCheckImageName(fileName: string): CheckImageFile | null {
  const m = /^CHK_(\d+)_(\d{4}-\d{2}-\d{2})_(front|back)\.png$/.exec(fileName)
  if (!m) return null
  return { fileName, checkNumber: m[1], date: m[2], side: m[3] as 'front' | 'back' }
}

/** Where a check image lives in the private finance bucket. */
export function checkImageStoragePath(bankCode: string, checkNumber: string, side: 'front' | 'back'): string {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(bankCode)) throw new Error('Bad bank code "' + bankCode + '"')
  if (!/^\d+$/.test(checkNumber)) throw new Error('Bad check number "' + checkNumber + '"')
  return 'checks/' + bankCode + '/' + checkNumber + '-' + side + '.png'
}
