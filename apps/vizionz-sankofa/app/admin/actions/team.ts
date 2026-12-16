'use server'

// VIZIONZ SANKOFA · Team: invites, roles and access (rule 1, Dec 16 2026)
//
// Only executives (Clarence, Khadijah and Carly) may assign or change a role,
// invite someone with a role, or remove or restore access. This is checked
// here on the server, and the database enforces the same rule (row-level
// rules on vs_operators and vs_invites plus the role-change guard trigger).

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getCurrentOperator, getAccessRole, type VsAccessRole, type VsOperatorRole } from '@/lib/supabase/auth'
import { canAssignRoles } from '@/lib/kupenda/access'
import { accountRoleFor } from '@/app/admin/team/types'

export type TeamResult = { ok: true } | { ok: false; error: string }

const ROLES: VsAccessRole[] = ['executive', 'operator', 'case_manager', 'leadership_readonly']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DENIED = 'Only an executive can assign or change roles.'

async function executive() {
  const user = await getCurrentOperator()
  if (!user || !canAssignRoles(getAccessRole(user))) return { user: null, error: DENIED }
  return { user, error: null }
}

function friendly(error: { code?: string; message: string }): string {
  if (error.code === '42501' || /only an executive|only an operator/i.test(error.message)) return DENIED
  if (error.code === '23505') return 'That email already has an open invite.'
  return error.message
}

export async function inviteMember(input: { email: string; display_name: string; access_role: string; staff_id: string }): Promise<TeamResult> {
  const { error: denied } = await executive()
  if (denied) return { ok: false, error: denied }
  const email = (input.email ?? '').trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'Enter a valid email address.' }
  if (!(ROLES as string[]).includes(input.access_role)) return { ok: false, error: 'Pick a role.' }
  const supabase = await createClient()
  const { error } = await supabase.from('vs_invites').insert({
    email, display_name: (input.display_name ?? '').trim() || null, access_role: input.access_role,
    staff_id: UUID.test(input.staff_id ?? '') ? input.staff_id : null,
  })
  if (error) return { ok: false, error: friendly(error) }
  revalidatePath('/admin/team')
  return { ok: true }
}

export async function withdrawInvite(inviteId: string): Promise<TeamResult> {
  const { error: denied } = await executive()
  if (denied) return { ok: false, error: denied }
  if (!UUID.test(inviteId)) return { ok: false, error: 'That invite was not found.' }
  const supabase = await createClient()
  const { error } = await supabase.from('vs_invites').update({ revoked_at: new Date().toISOString() }).eq('id', inviteId)
  if (error) return { ok: false, error: friendly(error) }
  revalidatePath('/admin/team')
  return { ok: true }
}

export async function changeMemberRole(userId: string, next: string): Promise<TeamResult> {
  const { user, error: denied } = await executive()
  if (denied || !user) return { ok: false, error: denied ?? DENIED }
  if (!UUID.test(userId)) return { ok: false, error: 'That account was not found.' }
  if (userId === user.id) return { ok: false, error: 'You can’t change your own role.' }
  if (!(ROLES as string[]).includes(next)) return { ok: false, error: 'Pick a role.' }
  const supabase = await createClient()
  const { data: current } = await supabase.from('vs_operators').select('role, activated_at').eq('user_id', userId).maybeSingle()
  if (!current) return { ok: false, error: 'That account was not found.' }
  const row = current as { role: string; activated_at: string | null }
  const { error } = await supabase.from('vs_operators')
    .update({ access_role: next, role: accountRoleFor(next as VsAccessRole, row.role as VsOperatorRole), activated_at: row.activated_at ?? new Date().toISOString() })
    .eq('user_id', userId)
  if (error) return { ok: false, error: friendly(error) }
  revalidatePath('/admin/team')
  return { ok: true }
}

export async function setMemberAccess(userId: string, revoke: boolean): Promise<TeamResult> {
  const { user, error: denied } = await executive()
  if (denied || !user) return { ok: false, error: denied ?? DENIED }
  if (!UUID.test(userId)) return { ok: false, error: 'That account was not found.' }
  if (userId === user.id) return { ok: false, error: 'You can’t remove your own access.' }
  const supabase = await createClient()
  const { error } = await supabase.from('vs_operators')
    .update(revoke ? { revoked_at: new Date().toISOString(), revoked_reason: 'Removed from Team screen' } : { revoked_at: null, revoked_reason: null })
    .eq('user_id', userId)
  if (error) return { ok: false, error: friendly(error) }
  revalidatePath('/admin/team')
  return { ok: true }
}
