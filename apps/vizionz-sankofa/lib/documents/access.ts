// VIZIONZ SANKOFA · Document Library: who may use it.
//
// Executives and operators manage the library. This is the same check the
// database uses for the library's file storage and, since Dec 16 2026, for
// the vs_documents records: vs_has_role('executive', 'operator').
// Case managers, read-only leadership and accounts with no access role cannot.

export function canManageLibrary(accessRole: string | null | undefined): boolean {
  return accessRole === 'executive' || accessRole === 'operator'
}

/** A document can be sent for processing when it is waiting or failed. */
export function canProcessStatus(status: string | null | undefined): boolean {
  return status === 'pending' || status === 'error'
}
