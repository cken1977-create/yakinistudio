// /admin/books/entries/new · start a draft journal entry.

import { canEnter } from '@/lib/finance/ledger'
import { loadFinanceContext, loadAccountsAndFunds, loadBudgetLineOptions, firstParam } from '../../_data'
import { BooksShell, NoFinanceAccess, box } from '../../_ui'
import { EntryForm } from '../../_entry-form'

export const dynamic = 'force-dynamic'

export default async function NewEntryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const { supabase, role } = await loadFinanceContext()
  const shell = { title: 'New journal entry', trail: [{ label: 'Books', href: '/admin/books' }, { label: 'New entry' }], role, error: firstParam(sp.error) }
  if (!role) return <BooksShell {...shell}><NoFinanceAccess /></BooksShell>
  if (!canEnter(role)) return <BooksShell {...shell}><p style={box}>Your finance role can read the books but not enter entries.</p></BooksShell>
  const [{ accounts, funds }, budgetLines] = await Promise.all([loadAccountsAndFunds(supabase), loadBudgetLineOptions(supabase)])
  const today = new Date().toISOString().slice(0, 10)
  return (
    <BooksShell {...shell}>
      <EntryForm entryDate={today} memo="" sourceType="manual" lines={[]} accounts={accounts} funds={funds} budgetLines={budgetLines} />
    </BooksShell>
  )
}
