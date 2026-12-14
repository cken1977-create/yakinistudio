// Grant-control rules shared by the Books screens (awards, budgets,
// requisitions, bills, allocation plans). The database enforces every rule
// again; this copy only lets the screens explain a problem before saving.

import { toCents } from './money'
import type { FinanceRole } from './ledger'

export type AwardKind = 'grant' | 'contract' | 'subaward' | 'other'
export type PaymentBasis = 'reimbursement' | 'fixed_monthly' | 'fee_for_service' | 'advance' | 'other'
export type RequisitionStatus = 'draft' | 'ready' | 'submitted' | 'denied' | 'partially_paid' | 'paid' | 'withdrawn'
export type BillStatus = 'draft' | 'pending_approval' | 'approved' | 'paid' | 'void'

export const AWARD_KINDS: { value: AwardKind; label: string }[] = [
  { value: 'grant', label: 'Grant' },
  { value: 'contract', label: 'Contract' },
  { value: 'subaward', label: 'Subaward (pass-through)' },
  { value: 'other', label: 'Other' },
]
export const PAYMENT_BASES: { value: PaymentBasis; label: string }[] = [
  { value: 'reimbursement', label: 'Reimbursement of costs' },
  { value: 'fixed_monthly', label: 'Fixed monthly amount' },
  { value: 'fee_for_service', label: 'Fee for service (hourly or per unit)' },
  { value: 'advance', label: 'Paid in advance' },
  { value: 'other', label: 'Other' },
]

export const REQUISITION_LABELS: Record<RequisitionStatus, string> = {
  draft: 'Draft',
  ready: 'Prepared, waiting for signature',
  submitted: 'Submitted to funder',
  denied: 'Denied',
  partially_paid: 'Partly paid',
  paid: 'Paid',
  withdrawn: 'Withdrawn',
}
export const BILL_LABELS: Record<BillStatus, string> = {
  draft: 'Draft',
  pending_approval: 'Waiting for approval',
  approved: 'Approved, not paid',
  paid: 'Paid',
  void: 'Void',
}

const ENTER_ROLES: FinanceRole[] = ['finance_admin', 'approver', 'enterer', 'bookkeeper']
const SETUP_ROLES: FinanceRole[] = ['finance_admin', 'bookkeeper']

export function canSetUpAwards(role: FinanceRole | null): boolean {
  return role !== null && SETUP_ROLES.includes(role)
}

export type RequisitionAction = 'edit' | 'prepare' | 'sign' | 'deny' | 'resubmit' | 'record_payment' | 'withdraw'

/** What the signed-in person may do with a requisition (the database checks again). */
export function requisitionActions(
  r: { status: RequisitionStatus; prepared_by: string | null },
  role: FinanceRole | null,
  userId: string,
): RequisitionAction[] {
  if (!role || !ENTER_ROLES.includes(role)) return []
  const out: RequisitionAction[] = []
  switch (r.status) {
    case 'draft': out.push('edit', 'prepare', 'withdraw'); break
    case 'ready':
      if (role === 'approver' && r.prepared_by !== userId) out.push('sign')
      if (r.prepared_by === userId) out.push('withdraw')
      break
    case 'submitted': out.push('deny', 'record_payment'); break
    case 'partially_paid': out.push('record_payment'); break
    case 'denied': out.push('resubmit', 'withdraw'); break
    default: break
  }
  return out
}

export type BillAction = 'edit' | 'submit' | 'approve' | 'reject' | 'pay' | 'void'

export function billActions(
  b: { status: BillStatus; entered_by: string | null },
  role: FinanceRole | null,
  userId: string,
): BillAction[] {
  if (!role || !ENTER_ROLES.includes(role)) return []
  const out: BillAction[] = []
  if (b.status === 'draft') {
    if (b.entered_by === userId) out.push('edit', 'submit')
    out.push('void')
  } else if (b.status === 'pending_approval') {
    if (role === 'approver' && b.entered_by !== userId) out.push('approve', 'reject')
  } else if (b.status === 'approved') {
    out.push('pay', 'void')
  }
  return out
}

/** Gross receipts tax for an invoice, rounded to the cent the way the database checks it. */
export function taxFor(amountCents: number, rate: number): number {
  if (!(rate > 0)) return 0
  return Math.round(amountCents * rate)
}

/** Remaining, percent used and percent of the award period gone (for budget vs actual). */
export function burn(budgetCents: number, actualCents: number, periodStart: string | null, periodEnd: string | null, today: string) {
  const remainingCents = budgetCents - actualCents
  const usedPct = budgetCents > 0 ? Math.round((1000 * actualCents) / budgetCents) / 10 : null
  let elapsedPct: number | null = null
  if (periodStart && periodEnd) {
    const s = Date.parse(periodStart + 'T00:00:00Z')
    const e = Date.parse(periodEnd + 'T00:00:00Z') + 86400000
    const t = Math.min(Math.max(Date.parse(today + 'T00:00:00Z') + 86400000, s), e)
    elapsedPct = e > s ? Math.round((1000 * (t - s)) / (e - s)) / 10 : null
  }
  return { remainingCents, usedPct, elapsedPct, overspent: remainingCents < 0 }
}

export type BudgetLineInput = { lineCode: string; name: string; category: string; amount: string; functionalClass: string; basis: string; confirmed: boolean }

/** One budget line from the form. */
export function parseBudgetLine(i: BudgetLineInput): { line?: { line_code: string; name: string; category: string; amount_cents: number; functional_class: string | null; basis: string | null; is_confirmed: boolean }; errors: string[] } {
  const errors: string[] = []
  const code = i.lineCode.trim().toLowerCase()
  if (!/^[a-z0-9][a-z0-9-]*$/.test(code)) errors.push('Line code: lowercase letters, numbers and dashes')
  if (!i.name.trim()) errors.push('Name the budget line')
  if (!i.category.trim()) errors.push('Give the budget line a category')
  let cents: number | null = null
  try { cents = toCents(i.amount) } catch { cents = null }
  if (cents === null) errors.push('Amount must be a dollar amount')
  else if (cents < 0) errors.push('Enter an amount of zero or more')
  const fc = i.functionalClass.trim()
  if (fc && !['program', 'management', 'fundraising'].includes(fc)) errors.push('Unknown expense class')
  if (errors.length) return { errors }
  return {
    errors,
    line: { line_code: code, name: i.name.trim(), category: i.category.trim(), amount_cents: cents ?? 0,
      functional_class: fc || null, basis: i.basis.trim() || null, is_confirmed: i.confirmed },
  }
}

/** Budget lines must add up to the award before an approver can approve the budget. */
export function budgetGap(awardCents: number, lineCents: number[]): number {
  return awardCents - lineCents.reduce((s, c) => s + c, 0)
}

/** Allocation shares must add up to exactly 100 percent (to 4 decimals). */
export function sharesTotal(percents: number[]): { total: number; ok: boolean } {
  const total = Math.round(percents.reduce((s, p) => s + p, 0) * 10000) / 10000
  return { total, ok: total === 100 }
}

/** Mirrors the database split: shares in order, the last share takes the rounding. */
export function splitByShares(amountCents: number, percents: number[]): number[] {
  let left = amountCents
  return percents.map((p, i) => {
    const amt = i === percents.length - 1 ? left : Math.round((amountCents * p) / 100)
    left -= amt
    return amt
  })
}

export type BillLineInput = { accountId: string; fundId: string; budgetLineId: string; functionalClass: string; amount: string; description: string }
export type BillLine = { line_no: number; account_id: string; fund_id: string; budget_line_id: string | null; functional_class: string | null; amount_cents: number; description: string | null }

/** Bill form rows -> lines; they must add up to the bill. */
export function parseBillLines(rows: BillLineInput[], billCents: number): { lines: BillLine[]; errors: string[] } {
  const lines: BillLine[] = []
  const errors: string[] = []
  for (const r of rows) {
    if (!r.accountId && !r.amount.trim()) continue
    const n = lines.length + 1
    let cents: number | null = null
    try { cents = toCents(r.amount) } catch { errors.push('Line ' + n + ': amount must be a dollar amount') }
    if (!r.accountId) errors.push('Line ' + n + ': choose an account')
    if (!r.fundId) errors.push('Line ' + n + ': choose a fund')
    if (cents !== null && cents <= 0) errors.push('Line ' + n + ': amount must be above zero')
    lines.push({ line_no: n, account_id: r.accountId, fund_id: r.fundId, budget_line_id: r.budgetLineId || null,
      functional_class: r.functionalClass || null, amount_cents: cents ?? 0, description: r.description.trim() || null })
  }
  if (lines.length === 0) errors.push('Add at least one line')
  const total = lines.reduce((s, l) => s + l.amount_cents, 0)
  if (lines.length > 0 && total !== billCents) {
    errors.push('Lines add up to ' + (total / 100).toFixed(2) + ' but the bill is ' + (billCents / 100).toFixed(2))
  }
  return { lines, errors }
}

export type BudgetLineOption = { id: string; label: string; fund_id: string }
