// /admin/books/requisitions/[id] · one requisition to a funder: drafted ->
// prepared -> signed and submitted -> paid, or denied (reason) -> fixed -> resubmitted.

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { formatCents } from '@/lib/finance/money'
import { REQUISITION_LABELS, requisitionActions, type RequisitionStatus } from '@/lib/finance/grants'
import { prepareRequisition, signRequisition, denyRequisition, resubmitRequisition, withdrawRequisition,
  recordRequisitionPayment, updateRequisition } from '../../../actions/grants'
import { uploadSupportDocument } from '../../../actions/banking'
import { loadFinanceContext, firstParam } from '../../_data'
import { BooksShell, NoFinanceAccess, box, th, td, num, input, button, quietButton, dangerButton } from '../../_ui'

export const dynamic = 'force-dynamic'

type Req = {
  id: string; award_id: string; number: string; period_start: string | null; period_end: string | null; amount_cents: number
  tax_cents: number; status: RequisitionStatus; attempt: number; prepared_by: string | null; signed_by: string | null
  submitted_on: string | null; denied_on: string | null; denial_reason: string | null; fix_note: string | null
  receivable_entry_id: string | null; historical: boolean; source_note: string | null; unconfirmed_notes: string | null
}
type Event = { action: string; event_date: string | null; amount_cents: number | null; attempt: number | null; reason: string | null; journal_entry_id: string | null; at: string }
type Pay = { amount_cents: number; paid_on: string; journal_entry_id: string | null; historical: boolean; note: string | null }

export default async function RequisitionPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  const sp = await searchParams
  const { user, supabase, role } = await loadFinanceContext()
  const trail = [{ label: 'Books', href: '/admin/books' }, { label: 'Grants', href: '/admin/books/grants' }, { label: 'Requisition' }]
  if (!role) return <BooksShell title="Requisition" trail={trail} role={role}><NoFinanceAccess /></BooksShell>
  const { data } = await supabase.from('vs_fin_requisitions').select('*').eq('id', id).maybeSingle()
  if (!data) notFound()
  const q = data as Req
  const [{ data: aw }, { data: ev }, { data: pays }, { data: probs }, { data: docs }] = await Promise.all([
    supabase.from('vs_fin_awards').select('name, funder_name, period_start').eq('id', q.award_id).maybeSingle(),
    supabase.from('vs_fin_requisition_events').select('action, event_date, amount_cents, attempt, reason, journal_entry_id, at').eq('requisition_id', id).order('at'),
    supabase.from('vs_fin_requisition_payments').select('amount_cents, paid_on, journal_entry_id, historical, note').eq('requisition_id', id).order('paid_on'),
    supabase.rpc('vs_fin_requisition_problems', { p_id: id }),
    supabase.from('vs_fin_documents').select('id, doc_type, file_name, status').eq('requisition_id', id),
  ])
  const award = aw as { name: string; funder_name: string; period_start: string | null } | null
  const can = requisitionActions(q, role, user.id)
  const total = Number(q.amount_cents) + Number(q.tax_cents)
  const payRows = (pays ?? []) as Pay[]
  const problems = (probs ?? []) as string[]
  let deposits: { id: string; posted_on: string; description: string; amount_cents: number }[] = []
  if (can.includes('record_payment')) {
    const { data: banks } = await supabase.from('vs_fin_bank_accounts').select('id').eq('ownership', 'organization')
    const { data: dep } = await supabase.from('vs_fin_bank_transactions').select('id, posted_on, description, amount_cents')
      .in('bank_account_id', ((banks ?? []) as { id: string }[]).map((b) => b.id)).gt('amount_cents', 0)
      .gte('posted_on', q.period_start ?? q.submitted_on ?? award?.period_start ?? '2000-01-01').order('posted_on').limit(500)
    const ids = ((dep ?? []) as { id: string }[]).map((d) => d.id)
    const [{ data: m }, { data: used }] = ids.length ? await Promise.all([
      supabase.from('vs_fin_bank_matches').select('bank_transaction_id').in('bank_transaction_id', ids).eq('active', true),
      supabase.from('vs_fin_requisition_payments').select('bank_transaction_id').in('bank_transaction_id', ids),
    ]) : [{ data: [] }, { data: [] }]
    const taken = new Set([...((m ?? []) as { bank_transaction_id: string }[]), ...((used ?? []) as { bank_transaction_id: string }[])].map((x) => x.bank_transaction_id))
    const owed = total - payRows.reduce((s, p) => s + Number(p.amount_cents), 0)
    // Deposits of exactly what is owed come first; the rest follow by date.
    deposits = ((dep ?? []) as typeof deposits).filter((d) => !taken.has(d.id))
      .sort((x, y) => Number(Number(y.amount_cents) === owed) - Number(Number(x.amount_cents) === owed))
  }
  const here = '/admin/books/requisitions/' + id

  return (
    <BooksShell title={'Requisition ' + q.number} trail={[...trail.slice(0, 2), { label: award?.name ?? 'Award', href: '/admin/books/grants/' + q.award_id }, { label: q.number }]}
      role={role} msg={firstParam(sp.msg)} error={firstParam(sp.error)}>
      <section style={box}>
        <p style={{ marginTop: 0 }}><strong>{REQUISITION_LABELS[q.status]}</strong> · {award?.funder_name} · {q.period_start ?? '?'} to {q.period_end ?? '?'}
          {' '}· {formatCents(Number(q.amount_cents))}{Number(q.tax_cents) ? ' + tax ' + formatCents(Number(q.tax_cents)) + ' = ' + formatCents(total) : ''}</p>
        <ul style={{ fontSize: 13, color: '#6B6475', margin: 0, paddingLeft: 18 }}>
          <li>Submission attempts: {q.attempt}{q.submitted_on ? ' · last submitted ' + q.submitted_on : ''}</li>
          {q.denial_reason ? <li style={{ color: '#9B1C1C' }}>Denied {q.denied_on ?? ''}: {q.denial_reason}</li> : null}
          {q.fix_note ? <li>Fix: {q.fix_note}</li> : null}
          {q.historical ? <li>Loaded from past records; its receivable was never booked in these books, so a payment is recorded as income when it arrives.</li> : null}
          {q.source_note ? <li>Source: {q.source_note}</li> : null}
          {q.unconfirmed_notes ? <li style={{ color: '#9B5C00' }}>Not confirmed: {q.unconfirmed_notes}</li> : null}
          {q.receivable_entry_id ? <li><Link href={'/admin/books/entries/' + q.receivable_entry_id}>Receivable entry</Link></li> : null}
        </ul>
        {problems.length && (q.status === 'draft') ? <ul style={{ color: '#9B1C1C', fontSize: 14 }}>{problems.map((p) => <li key={p}>{p}</li>)}</ul> : null}
      </section>

      {can.includes('edit') ? (
        <form action={updateRequisition} style={{ ...box, display: 'grid', gridTemplateColumns: 'repeat(6, 1fr) auto', gap: 8, alignItems: 'end' }}>
          <input type="hidden" name="requisition_id" value={id} />
          <label style={{ fontSize: 13 }}>Number<input style={input} name="number" defaultValue={q.number} /></label>
          <label style={{ fontSize: 13 }}>From<input style={input} type="date" name="period_start" defaultValue={q.period_start ?? ''} /></label>
          <label style={{ fontSize: 13 }}>To<input style={input} type="date" name="period_end" defaultValue={q.period_end ?? ''} /></label>
          <label style={{ fontSize: 13 }}>Amount<input style={input} name="amount" defaultValue={(Number(q.amount_cents) / 100).toFixed(2)} /></label>
          <label style={{ fontSize: 13 }}>Tax<input style={input} name="tax" defaultValue={(Number(q.tax_cents) / 100).toFixed(2)} /></label>
          <label style={{ fontSize: 13 }}>Note<input style={input} name="source_note" defaultValue={q.source_note ?? ''} /></label>
          <button style={quietButton}>Save</button>
        </form>) : null}

      <section style={{ ...box, display: 'grid', gap: 12 }}>
        {can.includes('prepare') ? <form action={prepareRequisition}><input type="hidden" name="requisition_id" value={id} /><button style={button}>Prepare for signature (books the receivable)</button></form> : null}
        {can.includes('sign') ? (
          <form action={signRequisition} style={{ display: 'flex', gap: 8, alignItems: 'end' }}><input type="hidden" name="requisition_id" value={id} />
            <label style={{ fontSize: 13 }}>Date sent to the funder<input style={input} type="date" name="submitted_on" /></label>
            <button style={button}>Sign and mark submitted</button></form>) : null}
        {can.includes('deny') ? (
          <form action={denyRequisition} style={{ display: 'flex', gap: 8, alignItems: 'end' }}><input type="hidden" name="requisition_id" value={id} />
            <label style={{ fontSize: 13, flex: 1 }}>Funder's reason for denial<input style={input} name="reason" required /></label>
            <label style={{ fontSize: 13 }}>Denied on<input style={input} type="date" name="denied_on" /></label>
            <button style={dangerButton}>Record denial</button></form>) : null}
        {can.includes('resubmit') ? (
          <form action={resubmitRequisition} style={{ display: 'flex', gap: 8, alignItems: 'end' }}><input type="hidden" name="requisition_id" value={id} />
            <label style={{ fontSize: 13, flex: 1 }}>What was fixed<input style={input} name="fix" required /></label>
            <button style={button}>Send back for signature</button></form>) : null}
        {can.includes('record_payment') ? (
          deposits.length ? (
            <form action={recordRequisitionPayment} style={{ display: 'flex', gap: 8, alignItems: 'end' }}><input type="hidden" name="requisition_id" value={id} />
              <label style={{ fontSize: 13, flex: 1 }}>Deposit<select style={input} name="txn_id" required defaultValue="">
                <option value="" disabled>Choose the deposit</option>
                {deposits.map((d) => <option key={d.id} value={d.id}>{d.posted_on} · {d.description} · {formatCents(Number(d.amount_cents))}</option>)}</select></label>
              <label style={{ fontSize: 13 }}>Note (needed if more than is owed)<input style={input} name="note" /></label>
              <button style={button}>Record payment</button></form>
          ) : <p style={{ margin: 0, fontSize: 14, color: '#6B6475' }}>No uncoded deposits since the period started. Import the bank file first.</p>) : null}
        {can.includes('withdraw') ? (
          <form action={withdrawRequisition} style={{ display: 'flex', gap: 8 }}><input type="hidden" name="requisition_id" value={id} />
            <input style={{ ...input, width: 300 }} name="reason" required placeholder="Why withdraw it?" aria-label="Reason" />
            <button style={dangerButton}>Withdraw</button></form>) : null}
        {can.length === 0 ? <p style={{ margin: 0, color: '#6B6475' }}>Nothing for you to do here.</p> : null}
      </section>

      <section style={box}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>History</h2>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>When</th><th style={th}>What</th><th style={th}>Detail</th><th style={{ ...th, textAlign: 'right' }}>Amount</th></tr></thead>
          <tbody>{((ev ?? []) as Event[]).map((e, i) => (
            <tr key={i}><td style={td}>{e.event_date ?? e.at.slice(0, 10)}</td><td style={td}>{e.action}{e.attempt ? ' (try ' + e.attempt + ')' : ''}</td>
              <td style={td}>{e.reason ?? ''}{e.journal_entry_id ? <> · <Link href={'/admin/books/entries/' + e.journal_entry_id}>entry</Link></> : null}</td>
              <td style={num}>{e.amount_cents !== null ? formatCents(Number(e.amount_cents)) : ''}</td></tr>))}</tbody>
        </table>
        {((pays ?? []) as Pay[]).length ? (
          <p style={{ fontSize: 14 }}>Received: {((pays ?? []) as Pay[]).map((p) => p.paid_on + ' ' + formatCents(Number(p.amount_cents)) + (p.historical ? ' (past record)' : '')).join('; ')}</p>) : null}
      </section>

      <section style={box}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Support (invoice, sign-in sheets, reports)</h2>
        <ul>{((docs ?? []) as { id: string; doc_type: string; file_name: string; status: string }[]).map((d) => <li key={d.id}>{d.doc_type} · {d.file_name} · {d.status}</li>)}</ul>
        {role !== 'reviewer' ? (
          <form action={uploadSupportDocument} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="hidden" name="owner" value="requisition" /><input type="hidden" name="owner_id" value={id} /><input type="hidden" name="back" value={here} />
            <select style={{ ...input, width: 160 }} name="doc_type" defaultValue="invoice" aria-label="Kind"><option value="invoice">Invoice</option><option value="other">Other support</option></select>
            <input type="file" name="file" required aria-label="File" /><button style={quietButton}>Attach</button>
          </form>) : null}
      </section>
    </BooksShell>
  )
}
