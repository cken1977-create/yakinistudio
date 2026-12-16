'use server'

// Server actions for grant control: awards, budgets, requisitions, bills,
// allocation plans and releases. They run as the signed-in person (never an
// admin key) so the database decides who may set up, prepare, sign, approve
// and pay. Every result comes back as ?msg= or ?error=.

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { requireOperatorOrEmployee } from '@/lib/supabase/auth'
import { toCents } from '@/lib/finance/money'
import { parseBudgetLine, parseBillLines, type BillLineInput } from '@/lib/finance/grants'

const UUID = /^[0-9a-f-]{36}$/i
const DATE = /^\d{4}-\d{2}-\d{2}$/
const KINDS = ['grant', 'contract', 'subaward', 'other']
const BASES = ['reimbursement', 'fixed_monthly', 'fee_for_service', 'advance', 'other']
const BILL_ROWS = 5

function text(fd: FormData, key: string): string {
  const v = fd.get(key)
  return typeof v === 'string' ? v.trim() : ''
}

function back(path: string, kind: 'msg' | 'error', message: string): never {
  revalidatePath('/admin/books', 'layout')
  const sep = path.includes('?') ? '&' : '?'
  redirect(path + sep + kind + '=' + encodeURIComponent(message.slice(0, 500)))
}

function cleanError(message: string | undefined): string {
  return (message ?? 'Something went wrong').replace(/^ERROR:\s*/, '')
}

async function session() {
  await requireOperatorOrEmployee()
  return createClient()
}

function cents(raw: string): number | null {
  try { return toCents(raw) } catch { return null }
}

const awardPath = (id: string) => '/admin/books/grants/' + id
const reqPath = (id: string) => '/admin/books/requisitions/' + id
const billPath = (id: string) => '/admin/books/bills/' + id
const ALLOC = '/admin/books/allocations'

function id(fd: FormData, key: string, fallback: string): string {
  const v = text(fd, key)
  if (!UUID.test(v)) back(fallback, 'error', 'Unknown record')
  return v
}

// ─── Awards and budgets ─────────────────────────────────────────────────────

export async function createAward(fd: FormData): Promise<void> {
  const supabase = await session()
  const here = '/admin/books/grants'
  const code = text(fd, 'code').toLowerCase()
  const name = text(fd, 'name')
  const amount = cents(text(fd, 'award_amount'))
  const kind = text(fd, 'award_kind')
  const basis = text(fd, 'payment_basis')
  const rate = Number(text(fd, 'tax_rate_pct') || '0') / 100
  if (!/^[a-z0-9][a-z0-9-]*$/.test(code)) back(here, 'error', 'Short code: lowercase letters, numbers and dashes')
  if (!name || !text(fd, 'funder_name')) back(here, 'error', 'Name the award and the funder')
  if (!amount || amount <= 0) back(here, 'error', 'Enter the award amount')
  if (!KINDS.includes(kind) || !BASES.includes(basis)) back(here, 'error', 'Choose the kind of award and how it pays')
  if (!(rate >= 0 && rate < 1)) back(here, 'error', 'Tax rate must be a percent like 7.625')
  let fundId = text(fd, 'fund_id')
  if (fundId === 'new') {
    const restriction = text(fd, 'restriction') === 'without_donor_restrictions' ? 'without_donor_restrictions' : 'with_donor_restrictions'
    const { data, error } = await supabase.from('vs_fin_funds')
      .insert({ code: 'award-' + code, name, restriction, notes: 'Fund for award ' + code + '. Confirm restriction with the award document.' })
      .select('id').single()
    if (error || !data) back(here, 'error', cleanError(error?.message))
    fundId = data.id as string
  }
  if (!UUID.test(fundId)) back(here, 'error', 'Choose the award\'s fund')
  const start = text(fd, 'period_start')
  const end = text(fd, 'period_end')
  const { data: rev } = await supabase.from('vs_fin_accounts').select('id').eq('code', text(fd, 'revenue_code') || '4000').maybeSingle()
  const fed = text(fd, 'is_federal')
  const { data, error } = await supabase.from('vs_fin_awards').insert({
    code, name, funder_name: text(fd, 'funder_name'), fund_id: fundId, award_kind: kind, payment_basis: basis,
    award_amount_cents: amount, amount_confirmed: fd.get('amount_confirmed') === 'on',
    period_start: DATE.test(start) ? start : null, period_end: DATE.test(end) ? end : null,
    period_confirmed: fd.get('period_confirmed') === 'on',
    is_federal: fed === 'yes' ? true : fed === 'no' ? false : null,
    external_ref: text(fd, 'external_ref') || null, po_number: text(fd, 'po_number') || null,
    revenue_account_id: rev?.id ?? null, tax_rate: rate, unconfirmed_notes: text(fd, 'unconfirmed_notes') || null,
  }).select('id').single()
  if (error || !data) back(here, 'error', cleanError(error?.message))
  back(awardPath(data.id as string), 'msg', 'Award set up. Add its budget lines, then ask an approver to approve the budget.')
}

export async function saveBudgetLine(fd: FormData): Promise<void> {
  const supabase = await session()
  const awardId = id(fd, 'award_id', '/admin/books/grants')
  const { line, errors } = parseBudgetLine({
    lineCode: text(fd, 'line_code'), name: text(fd, 'name'), category: text(fd, 'category'), amount: text(fd, 'amount'),
    functionalClass: text(fd, 'functional_class'), basis: text(fd, 'basis'), confirmed: fd.get('is_confirmed') === 'on',
  })
  if (!line) back(awardPath(awardId), 'error', errors.join('; '))
  const lineId = text(fd, 'line_id')
  const res = UUID.test(lineId)
    ? await supabase.from('vs_fin_budget_lines').update(line).eq('id', lineId).select('id')
    : await supabase.from('vs_fin_budget_lines').insert({ ...line, award_id: awardId, sort_order: Number(text(fd, 'sort_order')) || 0 }).select('id')
  if (res.error || !res.data?.length) back(awardPath(awardId), 'error', res.error ? cleanError(res.error.message) : 'Your finance role cannot change budget lines')
  back(awardPath(awardId), 'msg', 'Budget line saved')
}

export async function deleteBudgetLine(fd: FormData): Promise<void> {
  const supabase = await session()
  const awardId = id(fd, 'award_id', '/admin/books/grants')
  const { data, error } = await supabase.from('vs_fin_budget_lines').delete().eq('id', id(fd, 'line_id', awardPath(awardId))).select('id')
  if (error || !data?.length) back(awardPath(awardId), 'error', error ? cleanError(error.message) : 'The line could not be removed')
  back(awardPath(awardId), 'msg', 'Budget line removed')
}

export async function approveBudget(fd: FormData): Promise<void> {
  const supabase = await session()
  const awardId = id(fd, 'award_id', '/admin/books/grants')
  const { error } = await supabase.rpc('vs_fin_approve_budget', { p_award: awardId })
  if (error) back(awardPath(awardId), 'error', cleanError(error.message))
  back(awardPath(awardId), 'msg', 'Budget approved')
}

export async function reopenBudget(fd: FormData): Promise<void> {
  const supabase = await session()
  const awardId = id(fd, 'award_id', '/admin/books/grants')
  const { error } = await supabase.rpc('vs_fin_reopen_budget', { p_award: awardId, p_reason: text(fd, 'reason') })
  if (error) back(awardPath(awardId), 'error', cleanError(error.message))
  back(awardPath(awardId), 'msg', 'Budget reopened. Change the lines, then ask an approver to approve it again.')
}

export async function draftRelease(fd: FormData): Promise<void> {
  const supabase = await session()
  const awardId = id(fd, 'award_id', '/admin/books/grants')
  const through = text(fd, 'through')
  if (!DATE.test(through)) back(awardPath(awardId), 'error', 'Choose the date to release through')
  const { data, error } = await supabase.rpc('vs_fin_draft_release', { p_fund: id(fd, 'fund_id', awardPath(awardId)), p_through: through })
  if (error) back(awardPath(awardId), 'error', cleanError(error.message))
  back('/admin/books/entries/' + String(data), 'msg', 'Release drafted from the costs already posted. Submit it for approval.')
}

// ─── Requisitions ───────────────────────────────────────────────────────────

export async function createRequisition(fd: FormData): Promise<void> {
  const supabase = await session()
  const awardId = id(fd, 'award_id', '/admin/books/grants')
  const amount = cents(text(fd, 'amount'))
  const tax = cents(text(fd, 'tax') || '0')
  const start = text(fd, 'period_start')
  const end = text(fd, 'period_end')
  if (!text(fd, 'number')) back(awardPath(awardId), 'error', 'Give the requisition its invoice or request number')
  if (!amount || amount <= 0) back(awardPath(awardId), 'error', 'Enter the amount requested (before tax)')
  if (tax === null || tax < 0) back(awardPath(awardId), 'error', 'Tax must be a dollar amount')
  if (!DATE.test(start) || !DATE.test(end)) back(awardPath(awardId), 'error', 'Enter the billing period')
  const { data, error } = await supabase.from('vs_fin_requisitions').insert({
    award_id: awardId, number: text(fd, 'number'), period_start: start, period_end: end, amount_cents: amount, tax_cents: tax,
    source_note: text(fd, 'source_note') || null,
  }).select('id').single()
  if (error || !data) back(awardPath(awardId), 'error', cleanError(error?.message))
  back(reqPath(data.id as string), 'msg', 'Requisition drafted. Attach its support, then prepare it for signature.')
}

export async function updateRequisition(fd: FormData): Promise<void> {
  const supabase = await session()
  const rid = id(fd, 'requisition_id', '/admin/books/grants')
  const amount = cents(text(fd, 'amount'))
  const tax = cents(text(fd, 'tax') || '0')
  if (!amount || amount <= 0 || tax === null || tax < 0) back(reqPath(rid), 'error', 'Amounts must be dollar amounts')
  const { data, error } = await supabase.from('vs_fin_requisitions').update({
    number: text(fd, 'number'), period_start: text(fd, 'period_start'), period_end: text(fd, 'period_end'),
    amount_cents: amount, tax_cents: tax, source_note: text(fd, 'source_note') || null,
  }).eq('id', rid).select('id')
  if (error || !data?.length) back(reqPath(rid), 'error', error ? cleanError(error.message) : 'Only a draft can be edited')
  back(reqPath(rid), 'msg', 'Saved')
}

async function reqRpc(fd: FormData, fn: string, args: Record<string, unknown>, done: string): Promise<void> {
  const supabase = await session()
  const rid = id(fd, 'requisition_id', '/admin/books/grants')
  const { error } = await supabase.rpc(fn, { p_id: rid, ...args })
  if (error) back(reqPath(rid), 'error', cleanError(error.message))
  back(reqPath(rid), 'msg', done)
}

export async function prepareRequisition(fd: FormData): Promise<void> {
  return reqRpc(fd, 'vs_fin_prepare_requisition', {}, 'Prepared. The receivable is waiting for an approver to sign.')
}
export async function signRequisition(fd: FormData): Promise<void> {
  const d = text(fd, 'submitted_on')
  return reqRpc(fd, 'vs_fin_sign_requisition', { p_submitted_on: DATE.test(d) ? d : null }, 'Signed and marked submitted to the funder')
}
export async function denyRequisition(fd: FormData): Promise<void> {
  const d = text(fd, 'denied_on')
  return reqRpc(fd, 'vs_fin_deny_requisition', { p_reason: text(fd, 'reason'), p_denied_on: DATE.test(d) ? d : null }, 'Denial recorded. Write down the fix and resubmit.')
}
export async function resubmitRequisition(fd: FormData): Promise<void> {
  return reqRpc(fd, 'vs_fin_resubmit_requisition', { p_fix: text(fd, 'fix') }, 'Fix recorded. It goes back to an approver to sign.')
}
export async function withdrawRequisition(fd: FormData): Promise<void> {
  return reqRpc(fd, 'vs_fin_withdraw_requisition', { p_reason: text(fd, 'reason') }, 'Withdrawn')
}
export async function recordRequisitionPayment(fd: FormData): Promise<void> {
  const supabase = await session()
  const rid = id(fd, 'requisition_id', '/admin/books/grants')
  const { data, error } = await supabase.rpc('vs_fin_record_requisition_payment', {
    p_id: rid, p_txn: id(fd, 'txn_id', reqPath(rid)), p_note: text(fd, 'note') || null,
  })
  if (error) back(reqPath(rid), 'error', cleanError(error.message))
  back('/admin/books/entries/' + String(data), 'msg', 'Payment recorded and its entry sent for approval')
}

// ─── Bills ──────────────────────────────────────────────────────────────────

function billRows(fd: FormData): BillLineInput[] {
  const rows: BillLineInput[] = []
  for (let i = 0; i < BILL_ROWS; i++) {
    rows.push({
      accountId: text(fd, 'account_' + i), fundId: text(fd, 'fund_' + i),
      budgetLineId: UUID.test(text(fd, 'budget_' + i)) ? text(fd, 'budget_' + i) : '',
      functionalClass: text(fd, 'class_' + i), amount: text(fd, 'amount_' + i), description: text(fd, 'desc_' + i),
    })
  }
  return rows
}

export async function saveBill(fd: FormData): Promise<void> {
  const supabase = await session()
  const billId = text(fd, 'bill_id')
  const here = UUID.test(billId) ? billPath(billId) : '/admin/books/bills'
  const amount = cents(text(fd, 'amount'))
  const billDate = text(fd, 'bill_date')
  const due = text(fd, 'due_date')
  if (!UUID.test(text(fd, 'payee_id'))) back(here, 'error', 'Choose who the bill is from')
  if (!DATE.test(billDate)) back(here, 'error', 'Enter the bill date')
  if (!text(fd, 'description')) back(here, 'error', 'Say what the bill is for')
  if (!amount || amount <= 0) back(here, 'error', 'Enter the bill amount')
  const { lines, errors } = parseBillLines(billRows(fd), amount)
  if (errors.length) back(here, 'error', errors.join('; '))
  const header = {
    payee_id: text(fd, 'payee_id'), bill_number: text(fd, 'bill_number') || null, bill_date: billDate,
    due_date: DATE.test(due) ? due : null, description: text(fd, 'description'), amount_cents: amount,
  }
  let bid = billId
  if (UUID.test(bid)) {
    const { data, error } = await supabase.from('vs_fin_bills').update(header).eq('id', bid).select('id')
    if (error || !data?.length) back(here, 'error', error ? cleanError(error.message) : 'Only your own draft bills can be edited')
    const del = await supabase.from('vs_fin_bill_lines').delete().eq('bill_id', bid)
    if (del.error) back(here, 'error', cleanError(del.error.message))
  } else {
    const { data, error } = await supabase.from('vs_fin_bills').insert(header).select('id').single()
    if (error || !data) back(here, 'error', cleanError(error?.message))
    bid = data.id as string
  }
  const ins = await supabase.from('vs_fin_bill_lines').insert(lines.map((l) => ({ ...l, bill_id: bid })))
  if (ins.error) back(billPath(bid), 'error', 'The bill was saved but its lines were not: ' + cleanError(ins.error.message))
  back(billPath(bid), 'msg', 'Bill saved as a draft. Attach the invoice, then submit it for approval.')
}

async function billRpc(fd: FormData, fn: string, args: Record<string, unknown>, done: string): Promise<void> {
  const supabase = await session()
  const bid = id(fd, 'bill_id', '/admin/books/bills')
  const { error } = await supabase.rpc(fn, { p_id: bid, ...args })
  if (error) back(billPath(bid), 'error', cleanError(error.message))
  back(billPath(bid), 'msg', done)
}

export async function submitBill(fd: FormData): Promise<void> {
  return billRpc(fd, 'vs_fin_submit_bill', {}, 'Submitted. An approver who did not enter it approves it.')
}
export async function approveBill(fd: FormData): Promise<void> {
  return billRpc(fd, 'vs_fin_approve_bill', {}, 'Bill approved; the payable is posted')
}
export async function rejectBill(fd: FormData): Promise<void> {
  return billRpc(fd, 'vs_fin_reject_bill', { p_reason: text(fd, 'reason') }, 'Bill sent back to its author')
}
export async function voidBill(fd: FormData): Promise<void> {
  return billRpc(fd, 'vs_fin_void_bill', { p_reason: text(fd, 'reason') }, 'Bill voided')
}
export async function payBill(fd: FormData): Promise<void> {
  const supabase = await session()
  const bid = id(fd, 'bill_id', '/admin/books/bills')
  const { data, error } = await supabase.rpc('vs_fin_pay_bill', { p_id: bid, p_txn: id(fd, 'txn_id', billPath(bid)) })
  if (error) back(billPath(bid), 'error', cleanError(error.message))
  back('/admin/books/entries/' + String(data), 'msg', 'Bill matched to the bank payment; the entry is waiting for approval')
}

// ─── Allocation plans ───────────────────────────────────────────────────────

export async function createAllocationPlan(fd: FormData): Promise<void> {
  const supabase = await session()
  const code = text(fd, 'code').toLowerCase()
  if (!/^[a-z0-9][a-z0-9-]*$/.test(code) || !text(fd, 'name')) back(ALLOC, 'error', 'Give the plan a short code and a name')
  const { error } = await supabase.from('vs_fin_allocation_plans').insert({ code, name: text(fd, 'name'), basis: text(fd, 'basis') || null })
  if (error) back(ALLOC, 'error', cleanError(error.message))
  back(ALLOC, 'msg', 'Plan created. Add its shares (they must add up to 100%).')
}

export async function addAllocationShare(fd: FormData): Promise<void> {
  const supabase = await session()
  const pct = Number(text(fd, 'percent'))
  if (!(pct > 0 && pct <= 100)) back(ALLOC, 'error', 'Percent must be above 0 and at most 100')
  const bl = text(fd, 'budget_line_id')
  const { error } = await supabase.from('vs_fin_allocation_shares').insert({
    plan_id: id(fd, 'plan_id', ALLOC), fund_id: id(fd, 'fund_id', ALLOC), budget_line_id: UUID.test(bl) ? bl : null, percent: pct,
  })
  if (error) back(ALLOC, 'error', cleanError(error.message))
  back(ALLOC, 'msg', 'Share added')
}

export async function removeAllocationShare(fd: FormData): Promise<void> {
  const supabase = await session()
  const { data, error } = await supabase.from('vs_fin_allocation_shares').delete().eq('id', id(fd, 'share_id', ALLOC)).select('id')
  if (error || !data?.length) back(ALLOC, 'error', error ? cleanError(error.message) : 'The share could not be removed')
  back(ALLOC, 'msg', 'Share removed')
}

export async function approveAllocationPlan(fd: FormData): Promise<void> {
  const supabase = await session()
  const { error } = await supabase.rpc('vs_fin_approve_allocation_plan', { p_plan: id(fd, 'plan_id', ALLOC) })
  if (error) back(ALLOC, 'error', cleanError(error.message))
  back(ALLOC, 'msg', 'Plan approved')
}

export async function retireAllocationPlan(fd: FormData): Promise<void> {
  const supabase = await session()
  const { error } = await supabase.rpc('vs_fin_retire_allocation_plan', { p_plan: id(fd, 'plan_id', ALLOC) })
  if (error) back(ALLOC, 'error', cleanError(error.message))
  back(ALLOC, 'msg', 'Plan retired')
}

export async function draftAllocation(fd: FormData): Promise<void> {
  const supabase = await session()
  const amount = cents(text(fd, 'amount'))
  const date = text(fd, 'entry_date')
  if (!amount || amount <= 0 || !DATE.test(date)) back(ALLOC, 'error', 'Enter the date and the amount to split')
  const { data, error } = await supabase.rpc('vs_fin_draft_allocation', {
    p_plan: id(fd, 'plan_id', ALLOC), p_entry_date: date, p_account: id(fd, 'account_id', ALLOC), p_amount_cents: amount,
    p_from_fund: id(fd, 'from_fund_id', ALLOC), p_class: text(fd, 'functional_class') || 'program', p_memo: text(fd, 'memo') || null,
  })
  if (error) back(ALLOC, 'error', cleanError(error.message))
  back('/admin/books/entries/' + String(data), 'msg', 'Allocation drafted. Check it and submit it for approval.')
}
