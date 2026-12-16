'use server'

// VIZIONZ SANKOFA · Admin assistant · confirm and save
//
// Runs only when the person presses "Confirm and save". It re-checks the draft
// on the server, then saves through the app's EXISTING server actions, as the
// signed-in person, so their own permissions and the database rules apply.
// Books entries and bills are saved as drafts only; nothing is submitted,
// approved or posted here. The audit log keeps who entered it, the original
// words, the AI draft, any edits, and the final saved version.

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getCurrentOperator, getAccessRole } from '@/lib/supabase/auth'
import { checkDraft, booksMemo, finalVersionText, isKind, KIND_LINKS, type AssistantDraft, type RecordKind } from '@/lib/assistant/draft'
import { loadLists } from '@/lib/assistant/lists'
import { saveDraft } from './books'
import { saveBill } from './grants'
import { createPayee, uploadPayeeDocument } from './payees'
import { uploadSupportDocument } from './banking'
import { logActivity, createTask, createContact, createOrganization } from './crm'
import { createClientFromIntake } from './new-intake'
import { logContact } from './contacts'
import { generateUploadPath, registerUploadedDocuments } from './documents'
import { LIBRARY_DOCUMENT_BUCKET } from '@/lib/documents/files'
import type { DocumentCategory } from '@/app/admin/documents/types'

export type ConfirmResult =
  | { ok: true; message: string; href: string; attachment: string | null }
  | { ok: false; error: string; question?: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const FILE_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/heic', 'image/webp']

function fd(values: Record<string, string | undefined>): FormData {
  const f = new FormData()
  for (const [k, v] of Object.entries(values)) if (v !== undefined) f.set(k, v)
  return f
}

/** Existing Books actions report results by redirecting with ?msg= or ?error=. Read that instead of following it. */
async function redirectResult(run: () => Promise<void>): Promise<{ path: string; error: string | null; msg: string | null }> {
  try {
    await run()
  } catch (err) {
    const digest = (err as { digest?: unknown })?.digest
    if (typeof digest === 'string' && digest.startsWith('NEXT_REDIRECT')) {
      const url = digest.split(';')[2] ?? ''
      const [path, query = ''] = url.split('?')
      const params = new URLSearchParams(query)
      return { path, error: params.get('error'), msg: params.get('msg') }
    }
    throw err
  }
  return { path: '', error: 'Nothing was saved.', msg: null }
}

function idFromPath(path: string, prefix: string): string | null {
  if (!path.startsWith(prefix)) return null
  const id = path.slice(prefix.length).split(/[/?]/)[0]
  return UUID.test(id) ? id : null
}

function dollars(cents: number): string {
  return (cents / 100).toFixed(2)
}

function readDraft(raw: FormDataEntryValue | null): AssistantDraft | null {
  if (typeof raw !== 'string') return null
  try {
    const p = JSON.parse(raw) as Record<string, unknown>
    const fields: Record<string, string> = {}
    if (p.fields && typeof p.fields === 'object') {
      for (const [k, v] of Object.entries(p.fields as Record<string, unknown>)) if (typeof v === 'string') fields[k] = v.slice(0, 4000)
    }
    return {
      kind: isKind(p.kind) ? p.kind : 'unclear',
      fields,
      lines: Array.isArray(p.lines) ? (p.lines as AssistantDraft['lines']).slice(0, 10) : [],
      question: '',
      unsure: Array.isArray(p.unsure) ? (p.unsure as string[]).filter((x) => typeof x === 'string') : [],
    }
  } catch {
    return null
  }
}

export async function confirmAssistantDraft(form: FormData): Promise<ConfirmResult> {
  const user = await getCurrentOperator()
  const role = user ? getAccessRole(user) : null
  if (!user || !role) return { ok: false, error: 'Please sign in to the admin first.' }

  const sessionId = String(form.get('session_id') ?? '')
  if (!UUID.test(sessionId)) return { ok: false, error: 'This draft has expired. Start again.' }
  const originalWords = String(form.get('original_words') ?? '').slice(0, 4000)
  const aiDraftRaw = String(form.get('ai_draft') ?? '').slice(0, 20000)
  const draft = readDraft(form.get('draft'))
  if (!draft) return { ok: false, error: 'The draft could not be read. Start again.' }
  const fileValue = form.get('file')
  const file = fileValue instanceof File && fileValue.size > 0 ? fileValue : null
  if (file && file.size > 25 * 1024 * 1024) return { ok: false, error: 'The attached file is larger than 25 MB.' }
  if (file && !FILE_TYPES.includes(file.type)) return { ok: false, error: 'Attach a PDF or a photo (PNG, JPEG, HEIC, WEBP).' }

  const supabase = await createClient()
  const lists = await loadLists(supabase)
  const checked = checkDraft(draft, lists)
  if (checked.status === 'question') return { ok: false, error: checked.question, question: checked.question }
  if (checked.status !== 'ready') return { ok: false, error: 'This kind of record cannot be saved from the assistant yet.' }

  const kind: RecordKind = checked.resolved.kind
  const d = checked.draft
  const ids = checked.resolved.ids
  const v = (k: string) => (d.fields[k] ?? '').trim()
  if (kind === 'library_document' && !file) return { ok: false, error: 'Attach the file to file it in the Document Library.' }

  let href = KIND_LINKS[kind]
  let message = ''
  let recordId: string | null = null
  let savedTable = ''

  try {
    if (kind === 'books_entry') {
      const f = fd({ entry_date: v('date'), memo: booksMemo(d), source_type: 'manual', row_count: String(checked.resolved.lines.length) })
      checked.resolved.lines.forEach((l, i) => {
        f.set('account_' + i, l.account_id)
        f.set('fund_' + i, l.fund_id)
        f.set('debit_' + i, l.debit_cents ? dollars(l.debit_cents) : '')
        f.set('credit_' + i, l.credit_cents ? dollars(l.credit_cents) : '')
        f.set('class_' + i, l.functional_class)
        f.set('budget_' + i, l.budget_line_id)
        f.set('desc_' + i, l.note)
      })
      const r = await redirectResult(() => saveDraft(f))
      recordId = idFromPath(r.path, '/admin/books/entries/')
      if (r.error || !recordId) return { ok: false, error: r.error ?? 'The draft entry was not saved.' }
      href = r.path
      savedTable = 'vs_fin_journal_entries'
      message = 'Saved as a draft entry in Books. It still needs to be submitted and approved there.'
    } else if (kind === 'bill') {
      const amount = v('amount').replace(/[$,\s]/g, '')
      const f = fd({ payee_id: ids.payee, bill_date: v('date'), due_date: v('due_date'), bill_number: v('bill_number'), description: v('description'), amount })
      checked.resolved.lines.forEach((l, i) => {
        f.set('account_' + i, l.account_id)
        f.set('fund_' + i, l.fund_id)
        f.set('budget_' + i, l.budget_line_id)
        f.set('class_' + i, l.functional_class)
        f.set('amount_' + i, dollars(l.debit_cents))
        f.set('desc_' + i, l.note)
      })
      const r = await redirectResult(() => saveBill(f))
      recordId = idFromPath(r.path, '/admin/books/bills/')
      if (r.error || !recordId) return { ok: false, error: r.error ?? 'The draft bill was not saved.' }
      href = r.path
      savedTable = 'vs_fin_bills'
      message = 'Saved as a draft bill. Attach the invoice if needed, then submit it for approval.'
    } else if (kind === 'payee') {
      const r = await redirectResult(() => createPayee(fd({ display_name: v('name'), payee_kind: v('payee_kind'), form_1099_type: 'undetermined' })))
      recordId = idFromPath(r.path, '/admin/books/payees/')
      if (r.error || !recordId) return { ok: false, error: r.error ?? 'The folder was not created.' }
      href = r.path
      savedTable = 'vs_fin_payees'
      message = 'Landlord or vendor folder created.'
    } else if (kind === 'client_contact') {
      const due = /^\d{4}-\d{2}-\d{2}$/.test(v('next_action_due')) ? v('next_action_due') : ''
      const r = await logContact(fd({
        participant_id: ids.client, contact_method: v('contact_method'), content: v('content'),
        next_action: v('next_action'), next_action_due: due,
      }))
      if (!r.ok) return { ok: false, error: r.error }
      href = '/admin/participants/' + ids.client
      savedTable = 'case_notes'
      message = 'Case note saved for ' + (d.fields.client_label ?? 'the client') + '.'
    } else if (kind === 'new_client') {
      const r = await createClientFromIntake({
        first_name: v('first_name'), last_name: v('last_name'), preferred_name: v('preferred_name'),
        date_of_birth: v('date_of_birth'), phone_primary: v('phone_primary'), email: v('email'),
        address_line1: v('address_line1'), city: v('city'), state: v('state'), zip: v('zip'),
        household_size: v('household_size'), service_county: v('service_county'), referral_source: v('referral_source'),
        intake_notes: v('intake_notes'), case_manager_id: '', housing_assistance: '', next_step: 'record',
        confirm_duplicate: false,
      })
      if (!r.ok) return { ok: false, error: r.error }
      recordId = r.participant_id
      href = '/admin/participants/' + r.participant_id
      savedTable = 'participants'
      message = 'New client saved.' + (r.note ? ' ' + r.note : '')
    } else if (kind === 'task') {
      const r = await createTask(fd({ title: v('title'), due_on: v('due_on'), priority: v('priority') || 'normal', notes: v('notes') }))
      if (!r.ok) return { ok: false, error: r.error }
      recordId = r.data?.id ?? null
      savedTable = 'vs_tasks'
      message = 'Task added to My Day.'
    } else if (kind === 'office_contact') {
      const r = await createContact(fd({
        display_name: v('name'), kind: v('contact_kind'), title: v('title'), email: v('email'), phone: v('phone'),
        notes: [v('organization') ? 'Organization: ' + v('organization') : '', v('notes')].filter(Boolean).join('\n'),
      }))
      if (!r.ok) return { ok: false, error: r.error }
      recordId = r.data?.id ?? null
      href = recordId ? '/admin/contacts/' + recordId : href
      savedTable = 'vs_contacts'
      message = 'Contact saved.'
    } else if (kind === 'organization') {
      const r = await createOrganization(fd({ name: v('name'), relationship_kind: v('relationship_kind'), type: v('type') || 'other' }))
      if (!r.ok) return { ok: false, error: r.error }
      recordId = r.data?.id ?? null
      href = recordId ? '/admin/organizations/' + recordId : href
      savedTable = 'organizations'
      message = 'Organization saved.'
    } else if (kind === 'timeline_note') {
      const r = await logActivity(fd({
        subject_type: v('subject_type'), subject_id: ids.subject, kind: v('timeline_kind') || 'note',
        summary: v('summary').slice(0, 500), details: v('details'), occurred_on: v('occurred_on'),
      }))
      if (!r.ok) return { ok: false, error: r.error }
      const t = v('subject_type')
      href = t === 'contact' ? '/admin/contacts/' + ids.subject : t === 'organization' ? '/admin/organizations/' + ids.subject : t === 'grant' ? '/admin/grants/' + ids.subject : '/admin/donors/' + ids.subject
      savedTable = 'vs_activities'
      message = 'Note saved on the timeline.'
    } else if (kind === 'library_document' && file) {
      const p = await generateUploadPath(file.name)
      if (!p.ok) return { ok: false, error: p.error }
      const up = await supabase.storage.from(LIBRARY_DOCUMENT_BUCKET).upload(p.path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false })
      if (up.error) return { ok: false, error: 'The file could not be uploaded. Nothing was filed.' }
      const [res] = await registerUploadedDocuments([{
        title: v('title'), category: (v('category') || 'other') as DocumentCategory, description: v('description') || null,
        file_name: file.name, file_size_bytes: file.size, mime_type: file.type, storage_path: p.path,
      }])
      if (!res?.ok) return { ok: false, error: res && !res.ok ? res.error : 'The document was not filed.' }
      recordId = res.document_id
      savedTable = 'vs_documents'
      message = 'Filed in the Document Library.'
    }
  } catch (err) {
    const m = err instanceof Error ? err.message : ''
    return { ok: false, error: /role|permission|operator/i.test(m) ? 'Your account is not allowed to save this. Nothing was saved.' : 'It could not be saved. Nothing was saved.' }
  }

  // Attachment for Books records and landlord/vendor folders, through the existing upload actions.
  let attachment: string | null = null
  if (file && recordId && kind !== 'library_document') {
    if (kind === 'books_entry' || kind === 'bill' || kind === 'payee') {
      const a = new FormData()
      a.set('file', file)
      let r: { error: string | null; msg: string | null }
      if (kind === 'payee') {
        a.set('payee_id', recordId)
        a.set('doc_type', 'other')
        r = await redirectResult(() => uploadPayeeDocument(a))
      } else {
        a.set('owner', kind === 'bill' ? 'bill' : 'entry')
        a.set('owner_id', recordId)
        a.set('doc_type', kind === 'bill' ? 'invoice' : 'receipt')
        a.set('back', href)
        r = await redirectResult(() => uploadSupportDocument(a))
      }
      attachment = r.error ? 'The record was saved, but the file was not attached: ' + r.error : 'The file was attached.'
    } else {
      attachment = 'The record was saved. Files can be attached to this kind of record only from its own screen.'
    }
  }

  let aiDraft: unknown = null
  try { aiDraft = aiDraftRaw ? JSON.parse(aiDraftRaw) : null } catch { aiDraft = aiDraftRaw }
  const finalText = finalVersionText(kind, checked.summary)
  const edited = JSON.stringify(aiDraft && typeof aiDraft === 'object' ? { fields: (aiDraft as AssistantDraft).fields, lines: (aiDraft as AssistantDraft).lines, kind: (aiDraft as AssistantDraft).kind } : null) !==
    JSON.stringify({ fields: d.fields, lines: d.lines, kind: d.kind })
  const { error: auditError } = await supabase.rpc('vs_log_event', {
    p_action: 'intelligence_query', p_table_name: 'admin_assistant', p_record_id: sessionId,
    p_details: {
      feature: 'admin_assistant', step: 'confirmed_and_saved', entered_by: user.email ?? user.id, role,
      original_words: originalWords, ai_draft: aiDraft, final_draft: d, final_saved_version: finalText,
      edited_after_ai_draft: edited, saved_table: savedTable, saved_record_id: recordId,
      attachment: file ? { file_name: file.name, result: attachment } : null,
    },
  })

  revalidatePath('/admin', 'layout')
  return {
    ok: true,
    message: message + (auditError ? ' (The history log entry could not be written.)' : ''),
    href,
    attachment,
  }
}
