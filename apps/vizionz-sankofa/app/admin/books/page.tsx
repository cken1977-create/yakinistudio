// /admin/books · overview: entries waiting for approval, recent entries, months.

import Link from 'next/link'
import { formatCents } from '@/lib/finance/money'
import { STATUS_LABELS, canEnter, type EntryStatus } from '@/lib/finance/ledger'
import { loadFinanceContext, firstParam } from './_data'
import { BooksShell, NoFinanceAccess, box, th, td, num } from './_ui'

export const dynamic = 'force-dynamic'

type EntryRow = {
  id: string; entry_number: number; entry_date: string; memo: string; status: EntryStatus
  entered_by: string | null; submitted_by: string | null; vs_fin_journal_lines: { debit_cents: number }[]
}

export default async function BooksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const { user, supabase, role } = await loadFinanceContext()
  const shell = { title: 'Books', trail: [{ label: 'Books' }], role, msg: firstParam(sp.msg), error: firstParam(sp.error) }
  if (!role) return <BooksShell {...shell}><NoFinanceAccess /></BooksShell>

  const { data } = await supabase
    .from('vs_fin_journal_entries')
    .select('id, entry_number, entry_date, memo, status, entered_by, submitted_by, vs_fin_journal_lines(debit_cents)')
    .order('entry_number', { ascending: false })
    .limit(200)
  const entries = (data ?? []) as unknown as EntryRow[]
  const total = (e: EntryRow) => e.vs_fin_journal_lines.reduce((s, l) => s + Number(l.debit_cents), 0)
  const waiting = entries.filter((e) => e.status === 'pending_approval')
  const forMe = role === 'approver' ? waiting.filter((e) => e.entered_by !== user.id && e.submitted_by !== user.id) : []
  const myDrafts = entries.filter((e) => e.status === 'draft' && e.entered_by === user.id)

  const table = (rows: EntryRow[], empty: string) => rows.length === 0 ? <p style={{ color: '#6B6475' }}>{empty}</p> : (
    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
      <thead><tr><th style={th}>#</th><th style={th}>Date</th><th style={th}>Memo</th><th style={th}>Status</th><th style={{ ...th, textAlign: 'right' }}>Amount</th></tr></thead>
      <tbody>{rows.map((e) => (
        <tr key={e.id}>
          <td style={td}><Link href={'/admin/books/entries/' + e.id}>{e.entry_number}</Link></td>
          <td style={td}>{e.entry_date}</td><td style={td}>{e.memo}</td><td style={td}>{STATUS_LABELS[e.status]}</td>
          <td style={num}>{formatCents(total(e))}</td>
        </tr>))}</tbody>
    </table>)

  return (
    <BooksShell {...shell}>
      {role === 'approver' ? <section style={box}><h2 style={{ marginTop: 0, fontSize: 18 }}>Waiting for your approval ({forMe.length})</h2>
        {table(forMe, 'Nothing is waiting for you.')}</section> : null}
      {canEnter(role) ? <section style={box}><h2 style={{ marginTop: 0, fontSize: 18 }}>Your drafts ({myDrafts.length})</h2>
        {table(myDrafts, 'No drafts.')}</section> : null}
      <section style={box}><h2 style={{ marginTop: 0, fontSize: 18 }}>All waiting for approval ({waiting.length})</h2>
        {table(waiting, 'Nothing is waiting.')}</section>
      <section style={box}><h2 style={{ marginTop: 0, fontSize: 18 }}>Recent entries</h2>
        {table(entries.slice(0, 25), 'No entries yet.')}</section>
    </BooksShell>
  )
}
