// Shared loaders for the Books screens. Everything runs as the signed-in
// person so the database's own rules (who can see, enter, approve) apply.

import { requireOperatorOrEmployee, touchLastActive } from '@/lib/supabase/auth'
import { createClient } from '@/lib/supabase/server'
import { isFinanceRole, type FinanceRole, type LedgerAccount, type LedgerFund } from '@/lib/finance/ledger'

export async function loadFinanceContext() {
  const user = await requireOperatorOrEmployee()
  void touchLastActive(user.id)
  const supabase = await createClient()
  const { data } = await supabase.rpc('vs_fin_role')
  const role: FinanceRole | null = isFinanceRole(data) ? data : null
  return { user, supabase, role }
}

export type FinanceContext = Awaited<ReturnType<typeof loadFinanceContext>>

export async function loadAccountsAndFunds(supabase: FinanceContext['supabase']) {
  const [a, f] = await Promise.all([
    supabase.from('vs_fin_accounts').select('id, code, name, account_type, is_active').order('code'),
    supabase.from('vs_fin_funds').select('id, name, status').order('name'),
  ])
  return {
    accounts: (a.data ?? []) as LedgerAccount[],
    funds: (f.data ?? []) as LedgerFund[],
  }
}

export type BudgetLineOption = { id: string; label: string; fund_id: string; approved: boolean }

/** Every award's budget lines, labeled "Award · line" (for the coding and entry forms). */
export async function loadBudgetLineOptions(supabase: FinanceContext['supabase']): Promise<BudgetLineOption[]> {
  const { data } = await supabase.from('vs_fin_budget_lines')
    .select('id, name, sort_order, vs_fin_awards(name, fund_id, budget_status)').order('sort_order')
  type Row = { id: string; name: string; vs_fin_awards: { name: string; fund_id: string; budget_status: string } | null }
  return ((data ?? []) as unknown as Row[])
    .filter((r) => r.vs_fin_awards)
    .map((r) => ({
      id: r.id, fund_id: r.vs_fin_awards!.fund_id, approved: r.vs_fin_awards!.budget_status === 'approved',
      label: r.vs_fin_awards!.name + ' · ' + r.name + (r.vs_fin_awards!.budget_status === 'approved' ? '' : ' (budget not approved)'),
    }))
    .sort((a, b) => a.label.localeCompare(b.label))
}

export function firstParam(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? '') : (v ?? '')
}
