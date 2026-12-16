// VIZIONZ SANKOFA · Admin assistant · lists the signed-in person can see
// Every read uses the signed-in person's own session, so row-level security
// decides which clients, contacts and Books records are offered for matching.

import type { createClient } from '@/lib/supabase/server'
import type { Lists, Named } from './draft'

type Supabase = Awaited<ReturnType<typeof createClient>>

async function named(q: PromiseLike<{ data: unknown }>, label: (r: Record<string, unknown>) => string): Promise<Named[]> {
  const { data } = await q
  return ((data ?? []) as Record<string, unknown>[])
    .map((r) => ({ id: String(r.id), name: label(r).trim() }))
    .filter((x) => x.name)
}

const person = (r: Record<string, unknown>) => [r.first_name, r.last_name].filter(Boolean).join(' ')

export async function loadLists(supabase: Supabase): Promise<Lists> {
  const [accounts, funds, budget, payees, participants, contacts, organizations, grants, donors] = await Promise.all([
    supabase.from('vs_fin_accounts').select('id, code, name, account_type, is_active').eq('is_active', true).order('code'),
    supabase.from('vs_fin_funds').select('id, name, status').eq('status', 'active').order('name'),
    supabase.from('vs_fin_budget_lines').select('id, name, vs_fin_awards(name)'),
    supabase.from('vs_fin_payees').select('id, display_name').order('display_name').limit(1000),
    supabase.from('participants').select('id, first_name, last_name').is('deleted_at', null).limit(2000),
    supabase.from('vs_contacts').select('id, display_name').limit(2000),
    supabase.from('organizations').select('id, name').limit(1000),
    supabase.from('grants').select('id, name').limit(500),
    supabase.from('donors').select('id, display_name').limit(2000),
  ])
  type BudgetRow = { id: string; name: string; vs_fin_awards: { name: string } | null }
  const budgetLines = ((budget.data ?? []) as unknown as BudgetRow[]).map((b) => ({
    id: b.id, label: (b.vs_fin_awards?.name ? b.vs_fin_awards.name + ' · ' : '') + b.name,
    fund_id: '',
  }))
  // Budget lines belong to an award's fund; load fund ids separately if the column is readable.
  const { data: awardFunds } = await supabase.from('vs_fin_awards').select('id, fund_id')
  const { data: blAwards } = await supabase.from('vs_fin_budget_lines').select('id, award_id')
  const fundOfAward = new Map(((awardFunds ?? []) as { id: string; fund_id: string }[]).map((a) => [a.id, a.fund_id]))
  const awardOfLine = new Map(((blAwards ?? []) as { id: string; award_id: string }[]).map((b) => [b.id, b.award_id]))
  for (const b of budgetLines) b.fund_id = fundOfAward.get(awardOfLine.get(b.id) ?? '') ?? ''

  let people = await named(Promise.resolve(participants), person)
  if (participants.error) people = await named(supabase.from('participants').select('id, first_name, last_name').limit(2000), person)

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
  }
}
