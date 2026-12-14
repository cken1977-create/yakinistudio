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

export function firstParam(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? '') : (v ?? '')
}
