'use server'

// Server actions for landlord / vendor folders. They run as the signed-in
// person (never an admin key), so the database decides who may enter, approve,
// reveal a tax ID or make a records link. Nothing here sends anything to anyone:
// a new link is shown once to staff, who decide how to pass it on.

import { createHash, randomBytes } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { requireOperatorOrEmployee } from '@/lib/supabase/auth'
import { toCents } from '@/lib/finance/money'
import { safeFileName } from '@/lib/finance/banking'
import { linkUrl, LINK_DAYS_DEFAULT, LINK_DAYS_MAX, parseLinkInfo } from '@/lib/finance/payee-links'

const UUID = /^[0-9a-f-]{36}$/i
const DATE = /^\d{4}-\d{2}-\d{2}$/
const MAX_DOC_BYTES = 25 * 1024 * 1024
const DOC_TYPES = ['w9', 'lease', 'payment_agreement', 'invoice', 'receipt', 'other']
const DOC_MIME = ['application/pdf', 'image/png', 'image/jpeg', 'image/heic', 'image/webp']
const KINDS = ['landlord', 'vendor', 'contractor', 'individual', 'worker', 'government', 'other']
const FORMS = ['undetermined', 'misc_rents', 'nec', 'exempt', 'not_required']
const ITEMS = ['w9', 'agreement', 'contact', 'tax_id']

function text(fd: FormData, key: string): string {
  const v = fd.get(key)
  return typeof v === 'string' ? v.trim() : ''
}
const folder = (id: string) => '/admin/books/payees/' + id

function back(path: string, kind: 'msg' | 'error', message: string): never {
  revalidatePath('/admin/books', 'layout')
  const sep = path.includes('?') ? '&' : '?'
  redirect(path + sep + kind + '=' + encodeURIComponent(message.slice(0, 500)))
}
const cleanError = (m: string | undefined) => (m ?? 'Something went wrong').replace(/^ERROR:\s*/, '')

async function session() {
  await requireOperatorOrEmployee()
  return createClient()
}

function payeeId(fd: FormData): string {
  const id = text(fd, 'payee_id')
  if (!UUID.test(id)) back('/admin/books/payees', 'error', 'Unknown landlord or vendor')
  return id
}

export async function createPayee(fd: FormData): Promise<void> {
  const supabase = await session()
  const name = text(fd, 'display_name')
  const kind = text(fd, 'payee_kind')
  const form = text(fd, 'form_1099_type') || 'undetermined'
  if (!name || name.length > 200) back('/admin/books/payees', 'error', 'Enter a name')
  if (!KINDS.includes(kind) || !FORMS.includes(form)) back('/admin/books/payees', 'error', 'Choose the kind and 1099 form')
  const slug = (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'payee') + '-' + randomBytes(2).toString('hex')
  const { data, error } = await supabase.from('vs_fin_payees')
    .insert({ slug, display_name: name, payee_kind: kind, form_1099_type: form }).select('id').single()
  if (error || !data) back('/admin/books/payees', 'error', cleanError(error?.message))
  back(folder(data.id as string), 'msg', 'Folder created')
}

export async function updatePayeeDetails(fd: FormData): Promise<void> {
  const supabase = await session()
  const id = payeeId(fd)
  const kind = text(fd, 'payee_kind')
  const form = text(fd, 'form_1099_type')
  if (!KINDS.includes(kind) || !FORMS.includes(form)) back(folder(id), 'error', 'Choose the kind and 1099 form')
  const display = text(fd, 'display_name')
  if (!display) back(folder(id), 'error', 'Enter a name')
  const raw: Record<string, string> = {}
  for (const k of ['legal_name', 'contact_name', 'email', 'phone', 'address_line1', 'address_line2', 'city', 'state', 'postal_code']) raw[k] = text(fd, k)
  const { info, errors } = parseLinkInfo(raw)
  if (errors.length && errors[0] !== 'Fill in at least one field') back(folder(id), 'error', errors.join('. '))
  const update: Record<string, string | null> = { display_name: display, payee_kind: kind, form_1099_type: form, notes: text(fd, 'notes') || null }
  for (const k of Object.keys(raw)) update[k] = (info as Record<string, string | undefined>)[k] ?? null
  const { error } = await supabase.from('vs_fin_payees').update(update).eq('id', id)
  if (error) back(folder(id), 'error', cleanError(error.message))
  back(folder(id), 'msg', 'Details saved')
}

export async function setPayeeTaxId(fd: FormData): Promise<void> {
  const supabase = await session()
  const id = payeeId(fd)
  const { error } = await supabase.rpc('vs_fin_set_payee_tax_id', { p_payee_id: id, p_tax_id: text(fd, 'tax_id'), p_type: text(fd, 'tax_id_type') })
  if (error) back(folder(id), 'error', cleanError(error.message))
  back(folder(id), 'msg', 'Tax ID saved (encrypted; shown masked)')
}

export type RevealState = { value?: string; error?: string }
export async function revealPayeeTaxId(_prev: RevealState, fd: FormData): Promise<RevealState> {
  const supabase = await session()
  const id = text(fd, 'payee_id')
  if (!UUID.test(id)) return { error: 'Unknown landlord or vendor' }
  const { data, error } = await supabase.rpc('vs_fin_get_payee_tax_id', { p_payee_id: id, p_reveal: true })
  if (error) return { error: cleanError(error.message) }
  const v = (data as { value?: string } | null)?.value
  return v ? { value: v } : { error: 'No tax ID on file' }
}

export async function uploadPayeeDocument(fd: FormData): Promise<void> {
  const supabase = await session()
  const id = payeeId(fd)
  const docType = text(fd, 'doc_type')
  const signed = text(fd, 'signed_on')
  const expires = text(fd, 'expires_on')
  const file = fd.get('file')
  if (!DOC_TYPES.includes(docType)) back(folder(id), 'error', 'Choose what the document is')
  if ((signed && !DATE.test(signed)) || (expires && !DATE.test(expires))) back(folder(id), 'error', 'Dates must be real dates')
  if (!(file instanceof File) || file.size === 0) back(folder(id), 'error', 'Choose a file')
  if (file.size > MAX_DOC_BYTES) back(folder(id), 'error', 'The file is larger than 25 MB')
  if (!DOC_MIME.includes(file.type)) back(folder(id), 'error', 'Upload a PDF or a photo (PNG, JPEG, HEIC, WEBP)')
  const bytes = Buffer.from(await file.arrayBuffer())
  const path = 'payees/' + id.toLowerCase() + '/' + randomBytes(4).toString('hex') + '-' + safeFileName(file.name)
  const up = await supabase.storage.from('vs-finance').upload(path, bytes, { contentType: file.type, upsert: false })
  if (up.error) back(folder(id), 'error', 'The file could not be saved. Try again, or use a different file name.')
  const { error } = await supabase.from('vs_fin_documents').insert({
    payee_id: id, doc_type: docType, storage_path: path, file_name: safeFileName(file.name), mime_type: file.type,
    file_size_bytes: file.size, sha256: createHash('sha256').update(bytes).digest('hex'),
    signed_on: signed || null, expires_on: expires || null, status: 'pending_review', submitted_via: 'staff',
  })
  if (error) back(folder(id), 'error', 'The file was saved but not filed: ' + cleanError(error.message))
  back(folder(id), 'msg', 'Document added. An approver reviews it before it counts as complete.')
}

export async function reviewPayeeDocument(fd: FormData): Promise<void> {
  const supabase = await session()
  const id = payeeId(fd)
  const docId = text(fd, 'document_id')
  const decision = text(fd, 'decision')
  const note = text(fd, 'review_note')
  if (!UUID.test(docId) || (decision !== 'approved' && decision !== 'rejected')) back(folder(id), 'error', 'Choose approve or reject')
  if (decision === 'rejected' && !note) back(folder(id), 'error', 'Say why the document is rejected')
  const { error } = await supabase.from('vs_fin_documents').update({ status: decision, review_note: note || null }).eq('id', docId).eq('payee_id', id)
  if (error) back(folder(id), 'error', cleanError(error.message))
  back(folder(id), 'msg', decision === 'approved' ? 'Document approved' : 'Document rejected')
}

export async function addPayeeUnit(fd: FormData): Promise<void> {
  const supabase = await session()
  const id = payeeId(fd)
  const participant = text(fd, 'participant_id')
  const unit = text(fd, 'unit_label')
  const start = text(fd, 'start_on')
  const end = text(fd, 'end_on')
  if (!unit) back(folder(id), 'error', 'Enter the unit')
  if (participant && !UUID.test(participant)) back(folder(id), 'error', 'Choose the participant from the search')
  if ((start && !DATE.test(start)) || (end && !DATE.test(end))) back(folder(id), 'error', 'Dates must be real dates')
  let rent: number | null = null
  try { rent = toCents(text(fd, 'monthly_rent')) } catch { back(folder(id), 'error', 'Rent must be a dollar amount') }
  const { error } = await supabase.from('vs_fin_payee_units').insert({
    payee_id: id, participant_id: participant || null, unit_label: unit, property_address: text(fd, 'property_address') || null,
    start_on: start || null, end_on: end || null, monthly_rent_cents: rent, notes: text(fd, 'notes') || null,
  })
  if (error) back(folder(id), 'error', cleanError(error.message))
  back(folder(id), 'msg', 'Unit linked')
}

export async function endPayeeUnit(fd: FormData): Promise<void> {
  const supabase = await session()
  const id = payeeId(fd)
  const unitId = text(fd, 'unit_id')
  const end = text(fd, 'end_on')
  if (!UUID.test(unitId) || !DATE.test(end)) back(folder(id), 'error', 'Enter the end date')
  const { error } = await supabase.from('vs_fin_payee_units').update({ end_on: end }).eq('id', unitId).eq('payee_id', id)
  if (error) back(folder(id), 'error', cleanError(error.message))
  back(folder(id), 'msg', 'Unit end date saved')
}

export type LinkState = { url?: string; expires?: string; error?: string }

/** Makes the landlord's private link and returns it once. Nothing is sent. */
export async function createRecordsLink(_prev: LinkState, fd: FormData): Promise<LinkState> {
  const supabase = await session()
  const id = text(fd, 'payee_id')
  if (!UUID.test(id)) return { error: 'Unknown landlord or vendor' }
  const items = fd.getAll('items').filter((v): v is string => typeof v === 'string' && ITEMS.includes(v))
  const days = Number(text(fd, 'days') || LINK_DAYS_DEFAULT)
  if (!Number.isInteger(days) || days < 1 || days > LINK_DAYS_MAX) return { error: 'A link can last 1 to 30 days' }
  const { data, error } = await supabase.rpc('vs_fin_create_upload_link', {
    p_payee: id, p_items: items.length ? items : null, p_days: days, p_note: text(fd, 'note') || null,
  })
  if (error || typeof data !== 'string') return { error: cleanError(error?.message) }
  const h = await headers()
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? ''
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  revalidatePath(folder(id))
  return { url: linkUrl(proto + '://' + host, data), expires: new Date(Date.now() + days * 86400000).toISOString().slice(0, 10) }
}

export async function revokeRecordsLink(fd: FormData): Promise<void> {
  const supabase = await session()
  const id = payeeId(fd)
  const linkId = text(fd, 'link_id')
  const reason = text(fd, 'reason') || 'Turned off by staff'
  if (!UUID.test(linkId)) back(folder(id), 'error', 'Unknown link')
  const { error } = await supabase.rpc('vs_fin_revoke_upload_link', { p_link: linkId, p_reason: reason })
  if (error) back(folder(id), 'error', cleanError(error.message))
  back(folder(id), 'msg', 'Link turned off')
}

export async function reviewChangeRequest(fd: FormData): Promise<void> {
  const supabase = await session()
  const id = payeeId(fd)
  const reqId = text(fd, 'request_id')
  const decision = text(fd, 'decision')
  if (!UUID.test(reqId) || (decision !== 'approve' && decision !== 'reject')) back(folder(id), 'error', 'Choose approve or reject')
  const { error } = await supabase.rpc('vs_fin_review_change_request', { p_id: reqId, p_approve: decision === 'approve', p_note: text(fd, 'review_note') || null })
  if (error) back(folder(id), 'error', cleanError(error.message))
  back(folder(id), 'msg', decision === 'approve' ? 'Details approved and saved to the folder' : 'Details rejected')
}
