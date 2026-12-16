// VIZIONZ SANKOFA · Admin assistant · lists the signed-in person can see
// Every read uses the signed-in person's own session, so row-level security
// decides which clients, contacts and Books records are offered for matching.
// On top of that (Kupenda role rules, Dec 16 2026):
//   - money, donor, grant and staff-record lists load only for executives;
//   - a case manager's client list is limited in code to their own assigned clients.

import type { createClient } from '@/lib/supabase/server'
import type { Lists, Named } from './draft'
import { scopedToCaseload, type Role } from '@/lib/kupenda/access'

type Supabase = Awaited<ReturnType<typeof createClient>>

async function named(q: PromiseLike<{ data: unknown }>, label: (r: Record<string, unknown>) => string): Promise<Named[]> {
  const { data } = await q
  return ((data ?? []) as Record<string, unknown>[])
    .map((r) => ({ id: String(r.id), name: label(r).trim() }))
    .filter((x) => x.name)
}

const person = (r: Record<string, unknown>) => [r.first_name, r.last_name].filter(Boolean).join(' ')
const none = Promise.resolve({ data: [] as unknown[], error: null })

export async function loadLists(supabase: Supabase, role: Role | null = null): Promise<Lists> {
  const exec = role === 'executive'
  const orgWork = role === 'executive' || role === 'operator'
  let staffId: string | null = null
  if (scopedToCaseload(role)) {
    const { data } = await supabase.rpc('vs_current_staff_id')
    staffId = typeof data === 'string' && data ? data : null
  }
  const clientQuery = () => {
    let q = supabase.from('participants').select('id, first_name, last_name').is('deleted_at', null)
    if (scopedToCaseload(role)) q = q.eq('primary_case_manager_id', staffId ?? '00000000-0000-0000-0000-000000000000')
    return q.limit(2000)
  }
  const [accounts, funds, budget, payees, participants, contacts, organizations, grants, donors, programs, cohorts, serviceTypes, jds, handbooks] = await Promise.all([
    exec ? supabase.from('vs_fin_accounts').select('id, code, name, account_type, is_active').eq('is_active', true).order('code') : none,
    exec ? supabase.from('vs_fin_funds').select('id, name, status').eq('status', 'active').order('name') : none,
    exec ? supabase.from('vs_fin_budget_lines').select('id, name, vs_fin_awards(name)') : none,
    exec ? supabase.from('vs_fin_payees').select('id, display_name').order('display_name').limit(1000) : none,
    clientQuery(),
    orgWork ? supabase.from('vs_contacts').select('id, display_name').limit(2000) : none,
    orgWork ? supabase.from('organizations').select('id, name').limit(1000) : none,
    exec ? supabase.from('grants').select('id, name').limit(500) : none,
    exec ? supabase.from('donors').select('id, display_name').limit(2000) : none,
    supabase.from('programs').select('id, name').order('display_order').limit(200),
    supabase.from('cohorts').select('id, name, programs(name)').order('start_date', { ascending: false }).limit(500),
    supabase.from('service_types').select('id, name').eq('is_active', true).order('name').limit(300),
    exec ? supabase.from('vs_job_descriptions').select('id, title').is('archived_at', null).limit(200) : none,
    exec ? supabase.from('vs_handbooks').select('id, title').is('archived_at', null).limit(200) : none,
  ])
  type BudgetRow = { id: string; name: string; vs_fin_awards: { name: string } | null }
  const budgetLines = ((budget.data ?? []) as unknown as BudgetRow[]).map((b) => ({
    id: b.id, label: (b.vs_fin_awards?.name ? b.vs_fin_awards.name + ' · ' : '') + b.name,
    fund_id: '',
  }))
  if (exec) {
    // Budget lines belong to an award's fund; load fund ids separately if the column is readable.
    const { data: awardFunds } = await supabase.from('vs_fin_awards').select('id, fund_id')
    const { data: blAwards } = await supabase.from('vs_fin_budget_lines').select('id, award_id')
    const fundOfAward = new Map(((awardFunds ?? []) as { id: string; fund_id: string }[]).map((a) => [a.id, a.fund_id]))
    const awardOfLine = new Map(((blAwards ?? []) as { id: string; award_id: string }[]).map((b) => [b.id, b.award_id]))
    for (const b of budgetLines) b.fund_id = fundOfAward.get(awardOfLine.get(b.id) ?? '') ?? ''
  }

  let people = await named(Promise.resolve(participants), person)
  if (participants.error && !scopedToCaseload(role)) people = await named(supabase.from('participants').select('id, first_name, last_name').limit(2000), person)

  const cohortName = (r: Record<string, unknown>) => {
    const p = r.programs as { name?: string } | null
    return String(r.name ?? '') + (p?.name ? ' (' + p.name + ')' : '')
  }

  return {
    accounts: ((accounts.data ?? []) as Lists['accounts']),
    funds: await named(Promise.resolve(funds), (r) => String(r.name ?? '')),
    budgetLines,
    payees: await named(Promise.resolve(payees), (r) => String(r.display_name ?? '')),
    participants: people,
    contacts: await named(Promise.resolve(contacts), (r) => String(r.display_name ?? '')),
    organizations: await named(Promise.resolve(organizations), (r) => String(r.name ?? '')),
    grants: await named(Promise.resolve(grants), (r) => String(r.name ?? '')),
    donors: await named(Promise.resolve(donors), (r) => String(r.display_name ?? '')),
    programs: await named(Promise.resolve(programs), (r) => String(r.name ?? '')),
    cohorts: await named(Promise.resolve(cohorts), cohortName),
    serviceTypes: await named(Promise.resolve(serviceTypes), (r) => String(r.name ?? '')),
    jobDescriptions: await named(Promise.resolve(jds), (r) => String(r.title ?? '')),
    handbooks: await named(Promise.resolve(handbooks), (r) => String(r.title ?? '')),
  }
}
