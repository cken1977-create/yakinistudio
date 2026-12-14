// Ledger rules shared by the Books screens. The database enforces every rule
// again (balanced entries, per-fund balance, approvals, closed months); this
// copy only lets the screens explain a problem before anything is saved.

import { toCents } from './money'

export type FinanceRole = 'finance_admin' | 'approver' | 'enterer' | 'bookkeeper' | 'reviewer'
export type EntryStatus = 'draft' | 'pending_approval' | 'posted' | 'rejected'
export type FunctionalClass = 'program' | 'management' | 'fundraising'

export const FINANCE_ROLES: FinanceRole[] = ['finance_admin', 'approver', 'enterer', 'bookkeeper', 'reviewer']
export const FUNCTIONAL_CLASSES: FunctionalClass[] = ['program', 'management', 'fundraising']

export const STATUS_LABELS: Record<EntryStatus, string> = {
  draft: 'Draft',
  pending_approval: 'Waiting for approval',
  posted: 'Posted',
  rejected: 'Rejected',
}

export const ROLE_LABELS: Record<FinanceRole, string> = {
  finance_admin: 'Finance admin',
  approver: 'Approver',
  enterer: 'Enters entries',
  bookkeeper: 'Bookkeeper',
  reviewer: 'Reviewer (read only)',
}

export function isFinanceRole(v: unknown): v is FinanceRole {
  return typeof v === 'string' && (FINANCE_ROLES as string[]).includes(v)
}

export type LedgerAccount = { id: string; code: string; name: string; account_type: string; is_active: boolean }
export type LedgerFund = { id: string; name: string; status: string }

export type LineInput = {
  accountId: string
  fundId: string
  debit: string
  credit: string
  functionalClass?: string
  description?: string
  /** Grant budget line (required by the database for costs on an award's fund). */
  budgetLineId?: string
}

export type ParsedLine = {
  lineNo: number
  accountId: string
  fundId: string
  debitCents: number
  creditCents: number
  functionalClass: FunctionalClass | null
  description: string | null
  budgetLineId: string | null
}

function isBlank(row: LineInput): boolean {
  return !row.accountId && !row.debit.trim() && !row.credit.trim() && !(row.description ?? '').trim()
}

/** Turns the form rows into lines. Blank rows are skipped; rows are numbered in order. */
export function parseLines(rows: LineInput[]): { lines: ParsedLine[]; errors: string[] } {
  const lines: ParsedLine[] = []
  const errors: string[] = []
  for (const row of rows) {
    if (isBlank(row)) continue
    const lineNo = lines.length + 1
    let debit: number | null = null
    let credit: number | null = null
    try {
      debit = toCents(row.debit)
      credit = toCents(row.credit)
    } catch {
      errors.push('Line ' + lineNo + ': amounts must be dollar amounts like 125.50')
      continue
    }
    if (!row.accountId) errors.push('Line ' + lineNo + ': choose an account')
    if (!row.fundId) errors.push('Line ' + lineNo + ': choose a fund')
    if ((debit ?? 0) < 0 || (credit ?? 0) < 0) errors.push('Line ' + lineNo + ': amounts cannot be negative')
    if ((debit ?? 0) > 0 && (credit ?? 0) > 0) errors.push('Line ' + lineNo + ': use either a debit or a credit, not both')
    if (!(debit ?? 0) && !(credit ?? 0)) errors.push('Line ' + lineNo + ': enter a debit or a credit')
    const fc = (row.functionalClass ?? '').trim()
    if (fc && !(FUNCTIONAL_CLASSES as string[]).includes(fc)) errors.push('Line ' + lineNo + ': unknown functional class')
    lines.push({
      lineNo,
      accountId: row.accountId,
      fundId: row.fundId,
      debitCents: Math.max(debit ?? 0, 0),
      creditCents: Math.max(credit ?? 0, 0),
      functionalClass: fc ? (fc as FunctionalClass) : null,
      description: (row.description ?? '').trim() || null,
      budgetLineId: (row.budgetLineId ?? '').trim() || null,
    })
  }
  return { lines, errors }
}

/** Same checks the database runs before an entry can be submitted or posted. */
export function entryProblems(
  lines: Pick<ParsedLine, 'lineNo' | 'accountId' | 'fundId' | 'debitCents' | 'creditCents' | 'functionalClass'>[],
  accounts: Map<string, LedgerAccount>,
  funds: Map<string, LedgerFund>,
): string[] {
  const out: string[] = []
  if (lines.length < 2) out.push('An entry needs at least two lines')
  const dr = lines.reduce((s, l) => s + l.debitCents, 0)
  const cr = lines.reduce((s, l) => s + l.creditCents, 0)
  if (dr !== cr) out.push('Debits (' + dr + ') and credits (' + cr + ') do not balance')
  if (dr === 0 && cr === 0) out.push('The entry has no amounts')
  const byFund = new Map<string, number>()
  for (const l of lines) byFund.set(l.fundId, (byFund.get(l.fundId) ?? 0) + l.debitCents - l.creditCents)
  for (const [fundId, net] of byFund) {
    if (net !== 0) {
      const name = funds.get(fundId)?.name ?? 'unknown fund'
      out.push('Fund "' + name + '" does not balance on its own (use Due to / Due from other funds)')
    }
  }
  for (const l of lines) {
    const a = accounts.get(l.accountId)
    if (a && a.account_type === 'expense' && !l.functionalClass) {
      out.push('Line ' + l.lineNo + ' is an expense and needs program, management or fundraising')
    }
    if (a && !a.is_active) out.push('Line ' + l.lineNo + ' uses an inactive account')
    const f = funds.get(l.fundId)
    if (f && f.status !== 'active') out.push('Line ' + l.lineNo + ' uses a closed fund')
  }
  return out
}

export type EntryForActions = {
  status: EntryStatus
  entered_by: string | null
  submitted_by: string | null
  source_type: string
  reversed_by_entry_id: string | null
}

export type EntryActions = {
  edit: boolean
  submit: boolean
  recall: boolean
  approve: boolean
  reject: boolean
  reverse: boolean
  remove: boolean
}

const ENTER_ROLES: FinanceRole[] = ['finance_admin', 'approver', 'enterer', 'bookkeeper']

export function canEnter(role: FinanceRole | null): boolean {
  return role !== null && ENTER_ROLES.includes(role)
}
export function canClosePeriods(role: FinanceRole | null): boolean {
  return role === 'approver' || role === 'bookkeeper'
}
export function canReopenPeriods(role: FinanceRole | null): boolean {
  return role === 'approver'
}

/** Which buttons to show. Separation of duties: nobody approves what they entered or submitted. */
export function entryActions(e: EntryForActions, role: FinanceRole | null, me: string): EntryActions {
  const mine = e.entered_by === me
  const reviewer = role === 'approver' && e.entered_by !== me && e.submitted_by !== me
  return {
    edit: e.status === 'draft' && mine && canEnter(role),
    submit: e.status === 'draft' && mine && canEnter(role),
    recall: e.status === 'pending_approval' && mine && e.source_type !== 'reversal',
    approve: e.status === 'pending_approval' && reviewer,
    reject: e.status === 'pending_approval' && reviewer,
    reverse: e.status === 'posted' && canEnter(role) && e.source_type !== 'reversal' && !e.reversed_by_entry_id,
    remove: e.status === 'draft' && mine && canEnter(role),
  }
}

/** "2026-01-17" -> "2026-01-01". */
export function monthStart(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) throw new Error('Not a date: ' + isoDate)
  return isoDate.slice(0, 8) + '01'
}
