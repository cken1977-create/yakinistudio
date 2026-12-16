// /admin/books/entries/[id] · one journal entry: lines, problems, history and actions.

import { notFound } from 'next/navigation'
import Link from 'next/link'
import { formatCents } from '@/lib/finance/money'
import { STATUS_LABELS, entryActions, type EntryStatus } from '@/lib/finance/ledger'
import { submitEntry, recallEntry, approveEntry, rejectEntry, reverseEntry, deleteDraft } from '../../../actions/books'
import { loadFinanceContext, loadAccountsAndFunds, firstParam, loadBudgetLineOptions } from '../../_data'
import { BooksShell, NoFinanceAccess, box, th, td, num, input, button, quietButton, dangerButton } from '../../_ui'
import { EntryForm, type FormLine } from '../../_entry-form'

export const dynamic = 'force-dynamic'

type Entry = {
  id: string; entry_number: number; entry_date: string; memo: string; source_type: string; status: EntryStatus
  entered_by: string | null; created_at: string; submitted_by: string | null; submitted_at: string | null
  approved_by: string | null; approved_at: string | null; posted_at: string | null
  rejected_by: string | null; rejected_at: string | null; reject_reason: string | null
  reverses_entry_id: string | null; reversed_by_entry_id: string | null
}
type Line = {
  line_no: number; account_id: string; fund_id: string; debit_cents: number; credit_cents: number
  functional_class: string | null; description: string | null; budget_line_id: string | null
}

const cents = (v: number) => (v ? (v / 100).toFixed(2) : '')

export default async function EntryPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  const sp = await searchParams
  const { user, supabase, role } = await loadFinanceContext()
  const trail = [{ label: 'Books', href: '/admin/books' }, { label: 'Entry' }]
  if (!role) return <BooksShell title="Journal entry" trail={trail} role={role}><NoFinanceAccess /></BooksShell>

  const { data: entry } = await supabase.from('vs_fin_journal_entries').select('*').eq('id', id).maybeSingle()
  if (!entry) notFound()
  const e = entry as Entry
  const [{ data: lineData }, { data: problems }, { data: docs }, { accounts, funds }, budgetLines] = await Promise.all([
    supabase.from('vs_fin_journal_lines').select('line_no, account_id, fund_id, debit_cents, credit_cents, functional_class, description, budget_line_id')
      .eq('entry_id', id).order('line_no'),
    supabase.rpc('vs_fin_entry_problems', { p_entry_id: id }),
    supabase.from('vs_fin_documents').select('id, doc_type, file_name, status').eq('journal_entry_id', id),
    loadAccountsAndFunds(supabase),
    loadBudgetLineOptions(supabase),
  ])
  const lines = (lineData ?? []) as Line[]
  const accountName = new Map(accounts.map((a) => [a.id, a.code + ' · ' + a.name]))
  const fundName = new Map(funds.map((f) => [f.id, f.name]))
  const issues = (problems ?? []) as string[]
  const can = entryActions(e, role, user.id)
  const dr = lines.reduce((s, l) => s + Number(l.debit_cents), 0)
  const cr = lines.reduce((s, l) => s + Number(l.credit_cents), 0)
  const who = (uid: string | null) => (uid === null ? 'unknown' : uid === user.id ? 'you' : 'another team member')

  return (
    <BooksShell title={'Entry #' + e.entry_number} trail={[{ label: 'Books', href: '/admin/books' }, { label: 'Entry #' + e.entry_number }]}
      role={role} msg={firstParam(sp.msg)} error={firstParam(sp.error)}>
      <section style={box}>
        <p style={{ marginTop: 0 }}><strong>{STATUS_LABELS[e.status]}</strong> · {e.entry_date} · {e.memo}</p>
        <ul style={{ fontSize: 13, color: '#6B6475', margin: 0, paddingLeft: 18 }}>
          <li>Entered by {who(e.entered_by)} on {e.created_at.slice(0, 10)}</li>
          {e.submitted_at ? <li>Submitted by {who(e.submitted_by)} on {e.submitted_at.slice(0, 10)}</li> : null}
          {e.approved_at ? <li>Approved and posted by {who(e.approved_by)} on {e.approved_at.slice(0, 10)}</li> : null}
          {e.rejected_at ? <li>Rejected by {who(e.rejected_by)} on {e.rejected_at.slice(0, 10)}: {e.reject_reason}</li> : null}
          {e.reverses_entry_id ? <li>Reverses <Link href={'/admin/books/entries/' + e.reverses_entry_id}>the original entry</Link></li> : null}
          {e.reversed_by_entry_id ? <li>Reversed by <Link href={'/admin/books/entries/' + e.reversed_by_entry_id}>a later entry</Link></li> : null}
        </ul>
      </section>

      {can.edit ? (
        <EntryForm entryId={e.id} entryDate={e.entry_date} memo={e.memo} sourceType={e.source_type} accounts={accounts} funds={funds} budgetLines={budgetLines}
          lines={lines.map((l): FormLine => ({ account_id: l.account_id, fund_id: l.fund_id, debit: cents(Number(l.debit_cents)),
            credit: cents(Number(l.credit_cents)), functional_class: l.functional_class ?? '', description: l.description ?? '', budget_line_id: l.budget_line_id ?? '' }))} />
      ) : (
        <section style={box}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>#</th><th style={th}>Account</th><th style={th}>Fund</th><th style={th}>Class</th><th style={th}>Note</th>
              <th style={{ ...th, textAlign: 'right' }}>Debit</th><th style={{ ...th, textAlign: 'right' }}>Credit</th></tr></thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.line_no}><td style={td}>{l.line_no}</td><td style={td}>{accountName.get(l.account_id)}</td><td style={td}>{fundName.get(l.fund_id)}</td>
                  <td style={td}>{l.functional_class ?? ''}</td><td style={td}>{l.description ?? ''}</td>
                  <td style={num}>{l.debit_cents ? formatCents(Number(l.debit_cents)) : ''}</td><td style={num}>{l.credit_cents ? formatCents(Number(l.credit_cents)) : ''}</td></tr>
              ))}
              <tr><td style={td} colSpan={5}><strong>Totals</strong></td><td style={num}><strong>{formatCents(dr)}</strong></td><td style={num}><strong>{formatCents(cr)}</strong></td></tr>
            </tbody>
          </table>
        </section>
      )}

      {issues.length > 0 && e.status === 'draft' ? (
        <section style={{ ...box, background: '#FFF8E6', borderColor: '#F1DCA6' }}>
          <strong>Before this can be submitted:</strong>
          <ul>{issues.map((p) => <li key={p}>{p}</li>)}</ul>
        </section>
      ) : null}

      <section style={{ ...box, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        {can.submit ? <form action={submitEntry}><input type="hidden" name="entry_id" value={e.id} /><button style={button} disabled={issues.length > 0}>Submit for approval</button></form> : null}
        {can.recall ? <form action={recallEntry}><input type="hidden" name="entry_id" value={e.id} /><button style={quietButton}>Recall to draft</button></form> : null}
        {can.approve ? <form action={approveEntry}><input type="hidden" name="entry_id" value={e.id} /><button style={button}>Approve and post</button></form> : null}
        {can.reject ? (
          <form action={rejectEntry} style={{ display: 'flex', gap: 8 }}>
            <input type="hidden" name="entry_id" value={e.id} />
            <input style={{ ...input, width: 260 }} name="reason" placeholder="Why is it rejected?" required aria-label="Reason for rejecting" />
            <button style={dangerButton}>Reject</button>
          </form>) : null}
        {can.reverse ? (
          <form action={reverseEntry} style={{ display: 'flex', gap: 8 }}>
            <input type="hidden" name="entry_id" value={e.id} />
            <input style={{ ...input, width: 150 }} type="date" name="reversal_date" required aria-label="Reversal date" />
            <input style={{ ...input, width: 260 }} name="reason" placeholder="Why is it being reversed?" required aria-label="Reason for reversing" />
            <button style={quietButton}>Reverse</button>
          </form>) : null}
        {can.remove ? <form action={deleteDraft}><input type="hidden" name="entry_id" value={e.id} /><button style={dangerButton}>Delete draft</button></form> : null}
        {e.status === 'posted' ? <p style={{ fontSize: 13, color: '#6B6475', margin: 0 }}>Posted entries cannot be edited or deleted. To fix one, reverse it and enter a new entry.</p> : null}
        {e.status === 'pending_approval' && !can.approve && role === 'approver' ? <p style={{ fontSize: 13, color: '#6B6475', margin: 0 }}>You entered or submitted this entry, so another approver has to review it.</p> : null}
      </section>

      <section style={box}>
        <h2 style={{ marginTop: 0, fontSize: 16 }}>Support documents</h2>
        {(docs ?? []).length === 0 ? <p style={{ color: '#6B6475', margin: 0 }}>None attached.</p> : (
          <ul>{(docs ?? []).map((d: { id: string; doc_type: string; file_name: string; status: string }) => <li key={d.id}>{d.file_name} ({d.doc_type}, {d.status.replace('_', ' ')})</li>)}</ul>)}
      </section>
    </BooksShell>
  )
}
