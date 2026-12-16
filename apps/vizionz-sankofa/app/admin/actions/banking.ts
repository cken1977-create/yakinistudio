'use server'

// Server actions for the Banking screens. They run as the signed-in person
// (never an admin key) so the database decides who may import, code, match,
// reconcile, sign off and classify.

import { createHash, randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { requireOperatorOrEmployee } from '@/lib/supabase/auth'
import { toCents } from '@/lib/finance/money'
import { parseBankFile, parseCodingRows, safeFileName, IMPORT_FORMATS, type ImportFormat, type CodingRowInput } from '@/lib/finance/banking'

const UUID = /^[0-9a-f-]{36}$/i
const MAX_IMPORT_BYTES = 5 * 1024 * 1024
const MAX_DOC_BYTES = 25 * 1024 * 1024
const DOC_TYPES = ['receipt', 'invoice', 'board_approval', 'payment_agreement', 'other']
const DOC_MIME = ['application/pdf', 'image/png', 'image/jpeg', 'image/heic', 'image/webp']
const CLASSIFICATIONS = ['payroll', 'reimbursement', 'officer_advance', 'loan', 'repayment', 'due_from_officer']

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

/** Only our own Books screens are valid places to return to. */
function backPath(fd: FormData, fallback: string): string {
  const p = text(fd, 'back')
  return /^\/admin\/books\/[A-Za-z0-9/_-]*(\?month=\d{4}-\d{2})?$/.test(p) && !p.includes('//') ? p : fallback
}

async function session() {
  await requireOperatorOrEmployee()
  return createClient()
}

const linePath = (id: string) => '/admin/books/banking/lines/' + id

export async function setupCashAccounts(): Promise<void> {
  const supabase = await session()
  const { data, error } = await supabase.rpc('vs_fin_ensure_bank_gl_accounts')
  if (error) back('/admin/books/banking', 'error', cleanError(error.message))
  back('/admin/books/banking', 'msg', 'Cash accounts set up for ' + Number(data ?? 0) + ' bank account(s)')
}

export async function importBankFile(fd: FormData): Promise<void> {
  const supabase = await session()
  const bankId = text(fd, 'bank_account_id')
  const format = text(fd, 'format') as ImportFormat
  const file = fd.get('file')
  if (!UUID.test(bankId)) back('/admin/books/banking', 'error', 'Choose a bank account')
  if (!IMPORT_FORMATS.some((x) => x.value === format)) back('/admin/books/banking', 'error', 'Choose the file type')
  if (!(file instanceof File) || file.size === 0) back('/admin/books/banking', 'error', 'Choose a file')
  if (file.size > MAX_IMPORT_BYTES) back('/admin/books/banking', 'error', 'The file is larger than 5 MB')
  const { data: bank } = await supabase.from('vs_fin_bank_accounts').select('id, account_last4, ownership').eq('id', bankId).maybeSingle()
  if (!bank || bank.ownership !== 'organization') back('/admin/books/banking', 'error', 'Choose one of our bank accounts')
  const content = await file.text()
  let rows
  try {
    rows = parseBankFile(format, content, bank.account_last4 as string)
  } catch (e) {
    back('/admin/books/banking', 'error', e instanceof Error ? e.message : 'The file could not be read')
  }
  const sha = createHash('sha256').update(content).digest('hex')
  const { data, error } = await supabase.rpc('vs_fin_import_bank_lines', {
    p_bank_account_id: bankId, p_source_file: safeFileName(file.name), p_sha256: sha, p_lines: rows,
  })
  if (error) back('/admin/books/banking', 'error', cleanError(error.message))
  const res = data as { inserted: number; skipped: number; already_imported: boolean }
  if (res.already_imported) back('/admin/books/banking', 'msg', 'This exact file was already imported; nothing changed')
  back('/admin/books/banking', 'msg', res.inserted + ' new bank line(s) imported; ' + res.skipped + ' already on file were skipped')
}

export async function codeBankLine(fd: FormData): Promise<void> {
  const supabase = await session()
  const txnId = text(fd, 'txn_id')
  if (!UUID.test(txnId)) back('/admin/books/banking', 'error', 'Unknown bank line')
  const { data: txn } = await supabase.from('vs_fin_bank_transactions').select('amount_cents').eq('id', txnId).maybeSingle()
  if (!txn) back('/admin/books/banking', 'error', 'Unknown bank line')
  const rows: CodingRowInput[] = []
  for (let i = 0; i < 6; i++) {
    rows.push({
      accountId: text(fd, 'account_' + i), fundId: text(fd, 'fund_' + i), amount: text(fd, 'amount_' + i),
      functionalClass: text(fd, 'class_' + i), payeeId: text(fd, 'payee_' + i), description: text(fd, 'desc_' + i),
      budgetLineId: UUID.test(text(fd, 'budget_' + i)) ? text(fd, 'budget_' + i) : '',
    })
  }
  const { lines, errors } = parseCodingRows(rows, Number(txn.amount_cents))
  if (errors.length) back(linePath(txnId), 'error', errors.join('; '))
  const { data, error } = await supabase.rpc('vs_fin_code_bank_line', {
    p_txn: txnId, p_category: text(fd, 'category'), p_memo: text(fd, 'memo') || null, p_lines: lines,
  })
  if (error) back(linePath(txnId), 'error', cleanError(error.message))
  back('/admin/books/entries/' + String(data), 'msg', 'Draft entry created from the bank line. Submit it for approval.')
}

export async function recordOwnTransfer(fd: FormData): Promise<void> {
  const supabase = await session()
  const txnId = text(fd, 'txn_id')
  const otherId = text(fd, 'other_txn_id')
  const fundId = text(fd, 'fund_id')
  if (![txnId, otherId, fundId].every((v) => UUID.test(v))) back(linePath(txnId), 'error', 'Choose the other bank line and a fund')
  const { data } = await supabase.from('vs_fin_bank_transactions').select('id, amount_cents').in('id', [txnId, otherId])
  const out = (data ?? []).find((t) => Number(t.amount_cents) < 0)
  const inn = (data ?? []).find((t) => Number(t.amount_cents) > 0)
  if (!out || !inn) back(linePath(txnId), 'error', 'Pick one money-out line and one money-in line')
  const res = await supabase.rpc('vs_fin_record_own_transfer', { p_out_txn: out.id, p_in_txn: inn.id, p_fund: fundId, p_memo: text(fd, 'memo') || null })
  if (res.error) back(linePath(txnId), 'error', cleanError(res.error.message))
  back('/admin/books/entries/' + String(res.data), 'msg', 'Transfer entry created and matched to both bank lines. Submit it for approval.')
}

export async function matchExistingEntry(fd: FormData): Promise<void> {
  const supabase = await session()
  const txnId = text(fd, 'txn_id')
  const num = Number(text(fd, 'entry_number'))
  if (!UUID.test(txnId) || !Number.isInteger(num) || num <= 0) back(linePath(txnId), 'error', 'Enter the entry number')
  const { data: entry } = await supabase.from('vs_fin_journal_entries').select('id').eq('entry_number', num).maybeSingle()
  if (!entry) back(linePath(txnId), 'error', 'No entry #' + num)
  const { error } = await supabase.rpc('vs_fin_match_bank_lines', { p_entry: entry.id, p_txns: [txnId], p_category: text(fd, 'category') })
  if (error) back(linePath(txnId), 'error', cleanError(error.message))
  back(linePath(txnId), 'msg', 'Matched to entry #' + num)
}

export async function unmatchEntry(fd: FormData): Promise<void> {
  const supabase = await session()
  const txnId = text(fd, 'txn_id')
  const entryId = text(fd, 'entry_id')
  if (!UUID.test(entryId)) back(linePath(txnId), 'error', 'Unknown entry')
  const { error } = await supabase.rpc('vs_fin_unmatch_entry', { p_entry: entryId, p_reason: text(fd, 'reason') })
  if (error) back(linePath(txnId), 'error', cleanError(error.message))
  back(linePath(txnId), 'msg', 'Match ended. If the entry is posted, reverse it from the entry screen.')
}

export async function flagPersonalTransfer(fd: FormData): Promise<void> {
  const supabase = await session()
  const txnId = text(fd, 'txn_id')
  const personal = text(fd, 'personal_account_id')
  const after = text(fd, 'back') === 'personal' ? '/admin/books/banking/personal' : linePath(txnId)
  const { error } = await supabase.rpc('vs_fin_flag_personal_transfer', {
    p_txn: txnId, p_personal_account: UUID.test(personal) ? personal : null, p_person_label: text(fd, 'person_label') || null,
  })
  if (error) back(after, 'error', cleanError(error.message))
  back(after, 'msg', 'Flagged as a personal-account transfer. Classify it and code it.')
}

export async function classifyPersonalTransfer(fd: FormData): Promise<void> {
  const supabase = await session()
  const txnId = text(fd, 'txn_id')
  const ptId = text(fd, 'personal_transfer_id')
  const cls = text(fd, 'classification')
  const doc = text(fd, 'board_document_id')
  if (!CLASSIFICATIONS.includes(cls)) back(linePath(txnId), 'error', 'Choose a classification')
  const { data, error } = await supabase.rpc('vs_fin_classify_personal_transfer', {
    p_id: ptId, p_classification: cls, p_purpose: text(fd, 'purpose'), p_board_document: UUID.test(doc) ? doc : null,
  })
  if (error) back(linePath(txnId), 'error', cleanError(error.message))
  const problems = (data ?? []) as string[]
  back(linePath(txnId), problems.length ? 'error' : 'msg', problems.length ? 'Saved. Still open: ' + problems.join('; ') : 'Classified; nothing else is needed')
}

export async function uploadSupportDocument(fd: FormData): Promise<void> {
  const supabase = await session()
  const owner = text(fd, 'owner')
  const ownerId = text(fd, 'owner_id')
  const docType = text(fd, 'doc_type')
  const after = backPath(fd, '/admin/books/banking')
  const file = fd.get('file')
  const column = owner === 'bank_line' ? 'bank_transaction_id' : owner === 'personal_transfer' ? 'personal_transfer_id'
    : owner === 'entry' ? 'journal_entry_id' : owner === 'bill' ? 'bill_id' : owner === 'requisition' ? 'requisition_id' : null
  if (!column || !UUID.test(ownerId)) back(after, 'error', 'Unknown record')
  if (!DOC_TYPES.includes(docType)) back(after, 'error', 'Choose what the document is')
  if (!(file instanceof File) || file.size === 0) back(after, 'error', 'Choose a file')
  if (file.size > MAX_DOC_BYTES) back(after, 'error', 'The file is larger than 25 MB')
  if (!DOC_MIME.includes(file.type)) back(after, 'error', 'Upload a PDF or a photo (PNG, JPEG, HEIC, WEBP)')
  const bytes = Buffer.from(await file.arrayBuffer())
  const folder = docType === 'board_approval' ? 'approvals' : 'receipts'
  const path = folder + '/' + ownerId.toLowerCase() + '/' + randomUUID().slice(0, 8) + '-' + safeFileName(file.name)
  const up = await supabase.storage.from('vs-finance').upload(path, bytes, { contentType: file.type, upsert: false })
  if (up.error) back(after, 'error', 'The file could not be saved. Try again, or use a different file name.')
  const { error } = await supabase.from('vs_fin_documents').insert({
    [column]: ownerId, doc_type: docType, storage_path: path, file_name: safeFileName(file.name), mime_type: file.type,
    file_size_bytes: file.size, sha256: createHash('sha256').update(bytes).digest('hex'),
  })
  if (error) back(after, 'error', 'The file was saved but not filed: ' + cleanError(error.message))
  back(after, 'msg', 'Document attached')
}

export async function prepareReconciliation(fd: FormData): Promise<void> {
  const supabase = await session()
  const bankId = text(fd, 'bank_account_id')
  const month = text(fd, 'month')
  const after = '/admin/books/banking/' + bankId + '?month=' + month
  if (!UUID.test(bankId) || !/^\d{4}-\d{2}$/.test(month)) back('/admin/books/banking', 'error', 'Choose an account and month')
  let beginning: number | null
  let ending: number | null
  try {
    beginning = toCents(text(fd, 'beginning'))
    ending = toCents(text(fd, 'ending'))
  } catch {
    back(after, 'error', 'Balances must be dollar amounts')
  }
  if (ending === null) back(after, 'error', 'Enter the statement ending balance')
  const { error } = await supabase.rpc('vs_fin_prepare_reconciliation', {
    p_bank: bankId, p_month: month + '-01', p_beginning: beginning, p_ending: ending, p_note: text(fd, 'note') || null,
  })
  if (error) back(after, 'error', cleanError(error.message))
  back(after, 'msg', 'Reconciliation saved')
}

export async function signoffReconciliation(fd: FormData): Promise<void> {
  const supabase = await session()
  const after = backPath(fd, '/admin/books/banking')
  const { error } = await supabase.rpc('vs_fin_signoff_reconciliation', { p_id: text(fd, 'reconciliation_id') })
  if (error) back(after, 'error', cleanError(error.message))
  back(after, 'msg', 'Reconciliation signed off and locked')
}

export async function reopenReconciliation(fd: FormData): Promise<void> {
  const supabase = await session()
  const after = backPath(fd, '/admin/books/banking')
  const { error } = await supabase.rpc('vs_fin_reopen_reconciliation', { p_id: text(fd, 'reconciliation_id'), p_reason: text(fd, 'reason') })
  if (error) back(after, 'error', cleanError(error.message))
  back(after, 'msg', 'Reconciliation reopened')
}

export async function addPersonalAccount(fd: FormData): Promise<void> {
  const supabase = await session()
  const last4 = text(fd, 'last4')
  const after = '/admin/books/banking/personal'
  if (!/^\d{4}$/.test(last4)) back(after, 'error', 'Enter the last 4 digits only')
  const { error } = await supabase.from('vs_fin_bank_accounts').insert({
    code: 'personal-' + last4 + '-' + randomUUID().slice(0, 4), display_name: 'Personal account ...' + last4,
    institution: text(fd, 'institution') || 'Not yet identified', account_last4: last4, ownership: 'personal',
    status: 'unknown', holder_label: text(fd, 'holder_label') || 'Holder not yet confirmed',
  })
  if (error) back(after, 'error', cleanError(error.message))
  back(after, 'msg', 'Personal account added')
}
