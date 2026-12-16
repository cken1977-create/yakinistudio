// Banking helpers for the Books screens: reading bank downloads into import
// rows, and the rules for coding a bank line. The database checks every rule
// again; this copy lets the screens explain problems before saving.

import Papa from 'papaparse'
import { parseCsv } from './csv'
import { toCents } from './money'
import { parseFnbExport, type BankLine } from './sources'

export type ImportFormat = 'fnb_export' | 'wf_download' | 'generic_csv'

export const IMPORT_FORMATS: { value: ImportFormat; label: string }[] = [
  { value: 'fnb_export', label: 'First National Bank export (CSV)' },
  { value: 'wf_download', label: 'Wells Fargo download (CSV, no header)' },
  { value: 'generic_csv', label: 'Other bank CSV with a header row (Date, Description, Amount or Debit/Credit)' },
]

/** One row for the import function. Amounts: + money in, - money out. */
export type ImportRow = {
  source_key: string
  posted_on: string
  description: string
  memo: string | null
  amount_cents: number
  txn_type: string | null
  check_number: string | null
  running_balance_cents: number | null
  bank_reference: string | null
}

function isoDate(raw: string, where: string): string {
  const s = raw.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(s)
  if (!m) throw new Error(where + ': not a date "' + raw + '"')
  const year = m[3].length === 2 ? '20' + m[3] : m[3]
  return year + '-' + m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0')
}

const norm = (s: string) => s.toUpperCase().replace(/\s+/g, ' ').trim()

/** Key for a line with no bank reference: date + amount + words + how many times that repeats in the file. */
function contentKey(prefix: string, date: string, cents: number, description: string, seen: Map<string, number>): string {
  const base = prefix + ':' + date + ':' + cents + ':' + norm(description).slice(0, 80)
  const n = (seen.get(base) ?? 0) + 1
  seen.set(base, n)
  return base + '#' + n
}

function fromBankLine(l: BankLine): ImportRow {
  return {
    source_key: l.sourceKey, posted_on: l.postedOn, description: l.description, memo: l.memo,
    amount_cents: l.amountCents, txn_type: l.txnType, check_number: l.checkNumber,
    running_balance_cents: l.runningBalanceCents, bank_reference: l.bankReference,
  }
}

/** Wells Fargo CSV download: no header; "date","amount","*","check number","description". */
export function parseWfDownload(text: string): ImportRow[] {
  const result = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), { skipEmptyLines: true, transform: (v) => v.trim() })
  if (result.errors.length) throw new Error('Wells Fargo download: ' + result.errors[0].message)
  const seen = new Map<string, number>()
  return result.data.map((r, i) => {
    const where = 'Wells Fargo download row ' + (i + 1)
    if (r.length < 5) throw new Error(where + ': expected 5 columns')
    const cents = toCents(r[1])
    if (cents === null || cents === 0) throw new Error(where + ': no amount')
    const date = isoDate(r[0], where)
    const check = /^\d+$/.test(r[3]) ? r[3] : null
    return {
      source_key: contentKey('wf-dl', date, cents, r[4], seen), posted_on: date, description: r[4], memo: null,
      amount_cents: cents, txn_type: check ? 'check' : null, check_number: check, running_balance_cents: null, bank_reference: null,
    }
  })
}

function pick(row: Record<string, string>, names: string[]): string {
  for (const key of Object.keys(row)) {
    if (names.includes(key.toLowerCase().replace(/[^a-z]/g, ''))) return row[key] ?? ''
  }
  return ''
}

/** Any bank CSV with a header: Date, Description, and Amount (signed) or Debit + Credit. */
export function parseGenericBankCsv(text: string): ImportRow[] {
  const rows = parseCsv(text)
  if (rows.length === 0) throw new Error('The file has no rows')
  const seenKeys = new Map<string, number>()
  const seen = new Map<string, number>()
  return rows.map((r, i) => {
    const where = 'Row ' + (i + 1)
    const dateRaw = pick(r, ['date', 'posteddate', 'postingdate', 'transactiondate'])
    const description = pick(r, ['description', 'payee', 'name', 'details'])
    if (!dateRaw) throw new Error(where + ': no Date column value')
    if (!description) throw new Error(where + ': no Description column value')
    const amountRaw = pick(r, ['amount'])
    let cents: number | null
    if (amountRaw) {
      cents = toCents(amountRaw)
    } else {
      const debit = toCents(pick(r, ['debit', 'withdrawal', 'withdrawals', 'amountdebit']))
      const credit = toCents(pick(r, ['credit', 'deposit', 'deposits', 'amountcredit']))
      if ((debit ? 1 : 0) + (credit ? 1 : 0) !== 1) throw new Error(where + ': needs exactly one of debit or credit')
      cents = credit ? Math.abs(credit) : -Math.abs(debit as number)
    }
    if (cents === null || cents === 0) throw new Error(where + ': no amount')
    const date = isoDate(dateRaw, where)
    const ref = pick(r, ['reference', 'referencenumber', 'transactionid', 'transactionnumber', 'fitid']) || null
    const check = pick(r, ['checknumber', 'check', 'checkno']) || null
    let key: string
    if (ref) {
      const n = (seenKeys.get(ref) ?? 0) + 1
      seenKeys.set(ref, n)
      key = 'csv-ref:' + ref + (n > 1 ? '#' + n : '')
    } else {
      key = contentKey('csv', date, cents, description, seen)
    }
    const balance = pick(r, ['balance', 'runningbalance'])
    return {
      source_key: key, posted_on: date, description, memo: pick(r, ['memo', 'notes']) || null, amount_cents: cents,
      txn_type: check ? 'check' : null, check_number: check && /^\d+$/.test(check) ? check : null,
      running_balance_cents: balance ? toCents(balance) : null, bank_reference: ref,
    }
  })
}

export function parseBankFile(format: ImportFormat, text: string, expectedLast4?: string): ImportRow[] {
  let rows: ImportRow[]
  if (format === 'fnb_export') {
    const x = parseFnbExport(text)
    if (expectedLast4 && x.accountLast4 !== expectedLast4) {
      throw new Error('This export is for the account ending ' + x.accountLast4 + ', not ' + expectedLast4)
    }
    rows = x.lines.map(fromBankLine)
  } else if (format === 'wf_download') {
    rows = parseWfDownload(text)
  } else {
    rows = parseGenericBankCsv(text)
  }
  if (rows.length === 0) throw new Error('The file has no bank lines')
  const keys = new Set<string>()
  for (const r of rows) {
    if (keys.has(r.source_key)) throw new Error('Two lines share the key ' + r.source_key)
    keys.add(r.source_key)
  }
  return rows
}

// ─── Coding a bank line ───────────────────────────────────────────────────

export type BankCategory = 'expense' | 'income' | 'own_transfer' | 'unknown_destination_transfer' | 'personal_transfer' | 'bank_fee' | 'other'

export const CATEGORY_LABELS: Record<BankCategory, string> = {
  expense: 'Expense (needs payee and receipt)',
  income: 'Income',
  own_transfer: 'Transfer between our accounts',
  unknown_destination_transfer: 'Transfer to an account not yet named (1190)',
  personal_transfer: 'Personal-account transfer',
  bank_fee: 'Bank fee (5900)',
  other: 'Other (needs payee and receipt if money out)',
}

/** Categories that fit the direction of the money (own transfers have their own form). */
export function categoriesFor(amountCents: number): BankCategory[] {
  const common: BankCategory[] = ['unknown_destination_transfer', 'personal_transfer', 'other']
  return amountCents < 0 ? ['expense', 'bank_fee', ...common] : ['income', ...common]
}

export type PersonalClassification = 'payroll' | 'reimbursement' | 'officer_advance' | 'loan' | 'repayment' | 'due_from_officer'

export const CLASSIFICATION_LABELS: Record<PersonalClassification | 'unclassified', string> = {
  unclassified: 'Not classified',
  payroll: 'Payroll (code to wages or accrued payroll)',
  reimbursement: 'Reimbursement (receipts attached)',
  officer_advance: 'Officer advance (board approval on file; 1160)',
  loan: 'Loan (board approval on file; 1160 or 2400)',
  repayment: 'Repayment of an advance or amount owed (1150 or 1160)',
  due_from_officer: 'Due from officer (1150; anything else)',
}

export type CodingRowInput = { accountId: string; fundId: string; amount: string; functionalClass: string; payeeId: string; description: string; budgetLineId?: string }
export type CodingLine = { account_id: string; fund_id: string; amount_cents: number; functional_class: string | null; payee_id: string | null; description: string | null; budget_line_id: string | null }

/** Form rows -> lines for the coding function. All amounts positive; they must add up to the bank line. */
export function parseCodingRows(rows: CodingRowInput[], bankAmountCents: number): { lines: CodingLine[]; errors: string[] } {
  const lines: CodingLine[] = []
  const errors: string[] = []
  rows.forEach((r) => {
    if (!r.accountId && !r.amount.trim()) return
    const n = lines.length + 1
    let cents: number | null = null
    try {
      cents = toCents(r.amount)
    } catch {
      errors.push('Line ' + n + ': amount must be a dollar amount')
    }
    if (!r.accountId) errors.push('Line ' + n + ': choose an account')
    if (!r.fundId) errors.push('Line ' + n + ': choose a fund')
    if (cents !== null && cents <= 0) errors.push('Line ' + n + ': amount must be above zero')
    lines.push({
      account_id: r.accountId, fund_id: r.fundId, amount_cents: cents ?? 0,
      functional_class: r.functionalClass || null, payee_id: r.payeeId || null, description: r.description.trim() || null,
      budget_line_id: r.budgetLineId || null,
    })
  })
  if (lines.length === 0) errors.push('Add at least one line')
  const total = lines.reduce((s, l) => s + l.amount_cents, 0)
  if (lines.length > 0 && total !== Math.abs(bankAmountCents)) {
    errors.push('Lines add up to ' + (total / 100).toFixed(2) + ' but the bank line is ' + (Math.abs(bankAmountCents) / 100).toFixed(2))
  }
  return { lines, errors }
}

/** "2026-03" -> first and last day. */
export function monthRange(month: string): { start: string; end: string } {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Not a month: ' + month)
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { start: month + '-01', end: month + '-' + String(last).padStart(2, '0') }
}

/** File names safe for the private documents folder. */
export function safeFileName(name: string): string {
  const cleaned = name.normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/\.{2,}/g, '.').replace(/-+/g, '-').replace(/^[-.]+/, '')
  return (cleaned || 'file').slice(-80)
}
