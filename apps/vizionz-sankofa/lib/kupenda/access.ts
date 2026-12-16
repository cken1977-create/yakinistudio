// VIZIONZ SANKOFA · Kupenda · who may ask about and file what (pure, no I/O)
//
// Clarence's role rules (Dec 16, 2026):
// 1. Only executives (Clarence, Khadijah and Carly) assign or change roles.
// 2. Case managers see and file only what they need for their own assigned
//    clients: those participants, their enrollments, case notes, services,
//    assessments and documents (plus their own My Day tasks).
// 3. Books, finances, bank data, donors and gifts, HR, 990 and compliance, and
//    other sensitive organization data are executive-only.
//
// These checks run on the server before any tool is offered to the AI, before
// any tool runs, and again before any draft is saved. The database's own
// row-level rules still apply underneath every read and write.

export type Role = 'executive' | 'operator' | 'case_manager' | 'leadership_readonly'

export const ALL_ROLES: Role[] = ['executive', 'operator', 'case_manager', 'leadership_readonly']

/** Rule 1: only executives assign or change anyone's role. */
export function canAssignRoles(role: Role | null | undefined): boolean {
  return role === 'executive'
}

/** Rule 2: case-manager reads of client records are limited to their own caseload. */
export function scopedToCaseload(role: Role | null | undefined): boolean {
  return role === 'case_manager'
}

// ─── Filing (confirm-before-save) ───────────────────────────────────────────

/** Rule 3: money, donors, HR and role assignment. */
export const EXECUTIVE_ONLY_KINDS = [
  'books_entry', 'bill', 'payee', 'donor', 'gift', 'hr_job_description', 'hr_onboarding',
] as const

/** Client work a case manager may file for their own assigned clients. */
export const CLIENT_KINDS = [
  'client_contact', 'new_client', 'enrollment', 'service', 'assessment', 'participant_document',
] as const

/** Organization records (not money, donors or HR): executives and operators. */
export const ORG_KINDS = [
  'office_contact', 'organization', 'timeline_note', 'library_document',
  'program_update', 'cohort', 'coalition_checkin', 'obr_evidence',
] as const

/** Document Library categories anyone below executive may read or file. Everything else is executive-only. */
export const SHARED_DOC_CATEGORIES = ['program_documentation', 'policy'] as const

export function canSeeDocCategory(role: Role | null | undefined, category: string | null | undefined): boolean {
  if (role === 'executive') return true
  if (!role) return false
  return (SHARED_DOC_CATEGORIES as readonly string[]).includes(category ?? '')
}

export type FileCheck = { ok: true } | { ok: false; reason: string }

const EXEC_REASON = 'Only an executive can file this kind of record. Nothing was saved.'

/**
 * May this role file this kind of record? fields are the draft's fields, for
 * kinds whose sensitivity depends on what they are about.
 */
export function canFileKind(role: Role | null | undefined, kind: string, fields: Record<string, string> = {}): FileCheck {
  if (!role) return { ok: false, reason: 'Please sign in to the admin first.' }
  if (role === 'leadership_readonly') return { ok: false, reason: 'Your account can read but not file records. Nothing was saved.' }
  if (role === 'executive') return { ok: true }
  if ((EXECUTIVE_ONLY_KINDS as readonly string[]).includes(kind)) return { ok: false, reason: EXEC_REASON }
  if (kind === 'task') return { ok: true }
  if ((CLIENT_KINDS as readonly string[]).includes(kind)) return { ok: true }
  if (role === 'case_manager') {
    return { ok: false, reason: 'Case managers file only records for their own clients and their own tasks. Nothing was saved.' }
  }
  // operator
  if (kind === 'timeline_note' && ['donor', 'grant'].includes((fields.subject_type ?? '').trim())) {
    return { ok: false, reason: 'Notes on donors and grants are executive-only. Nothing was saved.' }
  }
  if (kind === 'library_document' && !canSeeDocCategory(role, (fields.category ?? '').trim())) {
    return { ok: false, reason: 'Only program documents and policies can be filed from your account. Financial, tax, grant and board documents are executive-only. Nothing was saved.' }
  }
  if ((ORG_KINDS as readonly string[]).includes(kind)) return { ok: true }
  return { ok: false, reason: 'This kind of record cannot be saved from Kupenda yet.' }
}

/** The kinds a role may file, for the prompt and the "what can you file" answer. */
export function fileableKinds(role: Role | null | undefined, all: readonly string[]): string[] {
  return all.filter((k) => canFileKind(role, k, k === 'library_document' ? { category: 'policy' } : {}).ok)
}

// ─── Question tools ─────────────────────────────────────────────────────────

export const TOOL_ROLES: Record<string, Role[]> = {
  // Library search: every role, but excerpts from executive-only categories are dropped for non-executives.
  search_documents: ALL_ROLES,
  // Client records: every role; case managers are limited to their own caseload.
  query_intakes: ALL_ROLES,
  query_participants: ALL_ROLES,
  count_client_records: ALL_ROLES,
  programs_overview: ALL_ROLES,
  // Organization relationships (not money): no case managers.
  organizations_overview: ['executive', 'operator', 'leadership_readonly'],
  // Rule 3: executive-only.
  query_donors: ['executive'],
  books_overview: ['executive'],
  bank_activity: ['executive'],
  awards_and_grants: ['executive'],
  history_archive_overview: ['executive'],
  upcoming_deadlines: ['executive'],
}

export function canUseTool(role: Role | null | undefined, tool: string): boolean {
  if (!role) return false
  return (TOOL_ROLES[tool] ?? []).includes(role)
}
