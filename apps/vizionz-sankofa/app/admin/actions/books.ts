'use server'

// Server actions for the Books screens. They run as the signed-in person
// (never an admin key) so the database decides who may enter, approve,
// reverse, close and reopen. Every result comes back as ?msg= or ?error=.

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { requireOperatorOrEmployee } from '@/lib/supabase/auth'
import { parseLines, type LineInput } from '@/lib/finance/ledger'

const ENTRY_TYPES = ['manual', 'adjustment', 'opening_balance']
const UUID = /^[0-9a-f-]{36}$/i

function text(fd: FormData, key: string): string {
  const v = fd.get(key)
  return typeof v === 'string' ? v.trim() : ''
}

function back(path: string, kind: 'msg' | 'error', message: string): never {
  revalidatePath('/admin/books', 'layout')
  redirect(path + '?' + kind + '=' + encodeURIComponent(message.slice(0, 400)))
}

function entryPath(id: string) {
  return '/admin/books/entries/' + id
}

function cleanError(message: string | undefined): string {
  return (message ?? 'Something went wrong').replace(/^ERROR:\s*/, '')
}

async function session() {
  await requireOperatorOrEmployee()
  return createClient()
}

export async function saveDraft(fd: FormData): Promise<void> {
  const supabase = await session()
  const entryId = text(fd, 'entry_id')
  const errorPath = entryId && UUID.test(entryId) ? entryPath(entryId) : '/admin/books/entries/new'
  const entryDate = text(fd, 'entry_date')
  const memo = text(fd, 'memo')
  const sourceType = ENTRY_TYPES.includes(text(fd, 'source_type')) ? text(fd, 'source_type') : 'manual'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entryDate)) back(errorPath, 'error', 'Choose a date for the entry')
  if (!memo) back(errorPath, 'error', 'Add a memo that says what the entry is for')

  const count = Math.min(Number(text(fd, 'row_count')) || 0, 100)
  const rows: LineInput[] = []
  for (let i = 0; i < count; i++) {
    rows.push({
      accountId: text(fd, 'account_' + i), fundId: text(fd, 'fund_' + i),
      debit: text(fd, 'debit_' + i), credit: text(fd, 'credit_' + i),
      functionalClass: text(fd, 'class_' + i), description: text(fd, 'desc_' + i),
      budgetLineId: UUID.test(text(fd, 'budget_' + i)) ? text(fd, 'budget_' + i) : '',
    })
  }
  const { lines, errors } = parseLines(rows)
  if (errors.length) back(errorPath, 'error', errors.join('; '))

  let id = entryId
  if (id) {
    const { data, error } = await supabase.from('vs_fin_journal_entries')
      .update({ entry_date: entryDate, memo, source_type: sourceType }).eq('id', id).select('id')
    if (error || !data?.length) back(errorPath, 'error', error ? cleanError(error.message) : 'Only your own drafts can be edited')
    const del = await supabase.from('vs_fin_journal_lines').delete().eq('entry_id', id)
    if (del.error) back(errorPath, 'error', cleanError(del.error.message))
  } else {
    const { data, error } = await supabase.from('vs_fin_journal_entries')
      .insert({ entry_date: entryDate, memo, source_type: sourceType }).select('id').single()
    if (error || !data) back(errorPath, 'error', cleanError(error?.message))
    id = data.id as string
  }
  if (lines.length) {
    const ins = await supabase.from('vs_fin_journal_lines').insert(lines.map((l) => ({
      entry_id: id, line_no: l.lineNo, account_id: l.accountId, fund_id: l.fundId,
      debit_cents: l.debitCents, credit_cents: l.creditCents, functional_class: l.functionalClass, description: l.description,
      budget_line_id: l.budgetLineId,
    })))
    if (ins.error) back(entryPath(id), 'error', 'The entry was saved but its lines were not: ' + cleanError(ins.error.message))
  }
  back(entryPath(id), 'msg', 'Draft saved')
}

async function callEntryRpc(fd: FormData, fn: string, args: Record<string, unknown>, done: string): Promise<void> {
  const supabase = await session()
  const id = text(fd, 'entry_id')
  if (!UUID.test(id)) back('/admin/books', 'error', 'Unknown entry')
  const { data, error } = await supabase.rpc(fn, { p_entry_id: id, ...args })
  if (error) back(entryPath(id), 'error', cleanError(error.message))
  const target = typeof data === 'string' && UUID.test(data) && fn === 'vs_fin_reverse_entry' ? data : id
  back(entryPath(target), 'msg', done)
}

export async function submitEntry(fd: FormData): Promise<void> {
  await callEntryRpc(fd, 'vs_fin_submit_entry', {}, 'Submitted for approval')
}
export async function recallEntry(fd: FormData): Promise<void> {
  await callEntryRpc(fd, 'vs_fin_recall_entry', {}, 'Recalled to draft')
}
export async function approveEntry(fd: FormData): Promise<void> {
  await callEntryRpc(fd, 'vs_fin_approve_entry', {}, 'Approved and posted')
}
export async function rejectEntry(fd: FormData): Promise<void> {
  await callEntryRpc(fd, 'vs_fin_reject_entry', { p_reason: text(fd, 'reason') }, 'Rejected')
}
export async function reverseEntry(fd: FormData): Promise<void> {
  await callEntryRpc(fd, 'vs_fin_reverse_entry',
    { p_reversal_date: text(fd, 'reversal_date') || null, p_reason: text(fd, 'reason') },
    'Reversal created and sent for approval')
}

export async function deleteDraft(fd: FormData): Promise<void> {
  const supabase = await session()
  const id = text(fd, 'entry_id')
  if (!UUID.test(id)) back('/admin/books', 'error', 'Unknown entry')
  const { data, error } = await supabase.from('vs_fin_journal_entries').delete().eq('id', id).eq('status', 'draft').select('id')
  if (error || !data?.length) back(entryPath(id), 'error', error ? cleanError(error.message) : 'Only your own drafts can be deleted')
  back('/admin/books', 'msg', 'Draft deleted')
}

function monthValue(fd: FormData): string | null {
  const m = text(fd, 'month')
  return /^\d{4}-\d{2}$/.test(m) ? m + '-01' : null
}

export async function closePeriod(fd: FormData): Promise<void> {
  const supabase = await session()
  const month = monthValue(fd)
  if (!month) back('/admin/books/periods', 'error', 'Choose a month')
  const { error } = await supabase.rpc('vs_fin_close_period', { p_month: month, p_note: text(fd, 'note') || null })
  if (error) back('/admin/books/periods', 'error', cleanError(error.message))
  back('/admin/books/periods', 'msg', month.slice(0, 7) + ' is closed')
}

export async function reopenPeriod(fd: FormData): Promise<void> {
  const supabase = await session()
  const month = monthValue(fd)
  if (!month) back('/admin/books/periods', 'error', 'Choose a month')
  const { error } = await supabase.rpc('vs_fin_reopen_period', { p_month: month, p_reason: text(fd, 'reason') })
  if (error) back('/admin/books/periods', 'error', cleanError(error.message))
  back('/admin/books/periods', 'msg', month.slice(0, 7) + ' is reopened')
}
