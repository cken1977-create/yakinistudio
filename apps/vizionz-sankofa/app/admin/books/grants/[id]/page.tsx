// /admin/books/grants/[id] · one award: budget vs actual, budget lines and
// approval, requisitions to the funder, and release from restriction.

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { formatCents } from '@/lib/finance/money'
import { canEnter, FUNCTIONAL_CLASSES } from '@/lib/finance/ledger'
import { REQUISITION_LABELS, burn, budgetGap, canSetUpAwards, taxFor, type RequisitionStatus } from '@/lib/finance/grants'
import { saveBudgetLine, deleteBudgetLine, approveBudget, reopenBudget, createRequisition, draftRelease } from '../../../actions/grants'
import { loadFinanceContext, firstParam } from '../../_data'
import { BooksShell, NoFinanceAccess, box, th, td, num, input, button, quietButton, dangerButton } from '../../_ui'

export const dynamic = 'force-dynamic'

type Award = {
  id: string; code: string; name: string; funder_name: string; fund_id: string; award_kind: string; payment_basis: string
  is_federal: boolean | null; external_ref: string | null; po_number: string | null; award_amount_cents: number
  amount_confirmed: boolean; period_start: string | null; period_end: string | null; period_confirmed: boolean
  tax_rate: number; status: string; budget_status: string; unconfirmed_notes: string | null; notes: string | null
}
type Line = { id: string; line_code: string; name: string; category: string; amount_cents: number; functional_class: string | null; basis: string | null; is_confirmed: boolean; sort_order: number }
type Bva = { budget_line_id: string | null; line_code: string; name: string; is_confirmed: boolean; budget_cents: number; actual_cents: number; pending_cents: number; remaining_cents: number }
type Req = { id: string; number: string; period_start: string | null; period_end: string | null; amount_cents: number; tax_cents: number; status: RequisitionStatus; attempt: number; historical: boolean; submitted_on: string | null }

export default async function AwardPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  const sp = await searchParams
  const { supabase, role } = await loadFinanceContext()
  const trail = [{ label: 'Books', href: '/admin/books' }, { label: 'Grants', href: '/admin/books/grants' }, { label: 'Award' }]
  if (!role) return <BooksShell title="Award" trail={trail} role={role}><NoFinanceAccess /></BooksShell>
  const { data: a } = await supabase.from('vs_fin_awards').select('*').eq('id', id).maybeSingle()
  if (!a) notFound()
  const award = a as Award
  const [{ data: l }, { data: b }, { data: r }, { data: f }, { data: ev }] = await Promise.all([
    supabase.from('vs_fin_budget_lines').select('id, line_code, name, category, amount_cents, functional_class, basis, is_confirmed, sort_order').eq('award_id', id).order('sort_order'),
    supabase.rpc('vs_fin_budget_vs_actual', { p_award: id }),
    supabase.from('vs_fin_requisitions').select('id, number, period_start, period_end, amount_cents, tax_cents, status, attempt, historical, submitted_on').eq('award_id', id).order('period_start', { ascending: false, nullsFirst: false }),
    supabase.from('vs_fin_funds').select('name, restriction, restriction_confirmed').eq('id', award.fund_id).maybeSingle(),
    supabase.from('vs_fin_award_events').select('action, reason, at').eq('award_id', id).order('at', { ascending: false }).limit(10),
  ])
  const lines = (l ?? []) as Line[]
  const bva = (b ?? []) as Bva[]
  const reqs = (r ?? []) as Req[]
  const fund = f as { name: string; restriction: string; restriction_confirmed: boolean } | null
  const today = new Date().toISOString().slice(0, 10)
  const totalBudget = bva.reduce((s, x) => s + Number(x.budget_cents), 0)
  const totalActual = bva.reduce((s, x) => s + Number(x.actual_cents), 0)
  const overall = burn(Number(award.award_amount_cents), totalActual, award.period_start, award.period_end, today)
  const gap = budgetGap(Number(award.award_amount_cents), lines.map((x) => Number(x.amount_cents)))
  const draft = award.budget_status === 'draft'
  const setup = canSetUpAwards(role)
  const here = '/admin/books/grants/' + id

  return (
    <BooksShell title={award.name} trail={[...trail.slice(0, 2), { label: award.name }]} role={role} msg={firstParam(sp.msg)} error={firstParam(sp.error)}>
      <section style={box}>
        <p style={{ marginTop: 0 }}><strong>{award.funder_name}</strong> · {formatCents(Number(award.award_amount_cents))}{award.amount_confirmed ? '' : ' (amount not confirmed)'}
          {' '}· {award.period_start ?? '?'} to {award.period_end ?? '?'}{award.period_confirmed ? '' : ' (dates not confirmed)'}</p>
        <ul style={{ fontSize: 13, color: '#6B6475', margin: 0, paddingLeft: 18 }}>
          <li>Fund: {fund?.name} ({fund?.restriction === 'with_donor_restrictions' ? 'restricted' : 'not restricted'}{fund?.restriction_confirmed ? '' : ', restriction not confirmed'})</li>
          <li>{award.award_kind} · pays by {award.payment_basis.replace('_', ' ')}{award.tax_rate > 0 ? ' · tax ' + (Number(award.tax_rate) * 100).toFixed(3) + '% added to invoices' : ''}</li>
          <li>Federal: {award.is_federal === null ? 'not confirmed' : award.is_federal ? 'yes' : 'no'}{award.external_ref ? ' · ref ' + award.external_ref : ''}{award.po_number ? ' · PO ' + award.po_number : ''}</li>
          {award.unconfirmed_notes ? <li style={{ color: '#9B5C00' }}>Not confirmed: {award.unconfirmed_notes}</li> : null}
          <li>Spent {formatCents(totalActual)} of {formatCents(Number(award.award_amount_cents))}{overall.usedPct !== null ? ' (' + overall.usedPct + '%)' : ''}
            {overall.elapsedPct !== null ? ' with ' + overall.elapsedPct + '% of the award period gone' : ''}</li>
        </ul>
      </section>

      <section style={box}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Budget vs actual · budget {draft ? 'draft' : 'approved'}</h2>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Line</th><th style={{ ...th, textAlign: 'right' }}>Budget</th><th style={{ ...th, textAlign: 'right' }}>Posted</th>
            <th style={{ ...th, textAlign: 'right' }}>Waiting approval</th><th style={{ ...th, textAlign: 'right' }}>Left</th><th style={th}>Used</th></tr></thead>
          <tbody>{bva.filter((x) => x.budget_line_id || Number(x.actual_cents) || Number(x.pending_cents)).map((x) => {
            const u = burn(Number(x.budget_cents), Number(x.actual_cents), null, null, today)
            return (
              <tr key={x.budget_line_id ?? 'none'}>
                <td style={td}>{x.name}{x.budget_line_id && !x.is_confirmed ? <span style={{ fontSize: 12, color: '#9B5C00' }}> (estimate)</span> : null}</td>
                <td style={num}>{formatCents(Number(x.budget_cents))}</td><td style={num}>{formatCents(Number(x.actual_cents))}</td>
                <td style={num}>{formatCents(Number(x.pending_cents))}</td>
                <td style={{ ...num, color: u.overspent ? '#9B1C1C' : undefined }}>{formatCents(Number(x.remaining_cents))}</td>
                <td style={td}>{u.usedPct === null ? '' : u.usedPct + '%'}</td>
              </tr>)
          })}
            <tr><td style={{ ...td, fontWeight: 600 }}>Total</td><td style={num}>{formatCents(totalBudget)}</td><td style={num}>{formatCents(totalActual)}</td><td style={td}></td><td style={td}></td><td style={td}></td></tr>
          </tbody>
        </table>
        {gap !== 0 ? <p style={{ fontSize: 13, color: '#9B5C00' }}>Budget lines are {formatCents(Math.abs(gap))} {gap > 0 ? 'short of' : 'over'} the award. They must add up exactly before approval.</p> : null}
        {!draft ? <p style={{ fontSize: 13, color: '#6B6475' }}>Costs on this award's fund must use one of these lines; a cost that would overrun a line is refused.</p>
          : <p style={{ fontSize: 13, color: '#6B6475' }}>Costs cannot post to this award until an approver approves the budget.</p>}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {draft && role === 'approver' ? <form action={approveBudget}><input type="hidden" name="award_id" value={id} /><button style={button}>Approve budget</button></form> : null}
          {!draft && (role === 'approver' || setup) ? (
            <form action={reopenBudget} style={{ display: 'flex', gap: 8 }}><input type="hidden" name="award_id" value={id} />
              <input style={{ ...input, width: 280 }} name="reason" required placeholder="Why reopen the budget?" aria-label="Reason" />
              <button style={quietButton}>Reopen budget</button></form>) : null}
        </div>
        {(ev ?? []).length ? <ul style={{ fontSize: 13, color: '#6B6475' }}>{((ev ?? []) as { action: string; reason: string | null; at: string }[]).map((e, i) => <li key={i}>{e.at.slice(0, 10)} · {e.action.replace('_', ' ')}{e.reason ? ': ' + e.reason : ''}</li>)}</ul> : null}
      </section>

      {draft && setup ? (
        <section style={box}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>Budget lines</h2>
          {lines.map((x) => (
            <div key={x.id} style={{ display: 'flex', gap: 8, alignItems: 'end', marginBottom: 8 }}>
              <form action={saveBudgetLine} style={{ display: 'grid', gridTemplateColumns: '120px 1fr 140px 110px 120px 1fr 80px auto', gap: 6, alignItems: 'end', flex: 1 }}>
                <input type="hidden" name="award_id" value={id} /><input type="hidden" name="line_id" value={x.id} />
                <input style={input} name="line_code" defaultValue={x.line_code} aria-label="Code" />
                <input style={input} name="name" defaultValue={x.name} aria-label="Name" />
                <input style={input} name="category" defaultValue={x.category} aria-label="Category" />
                <input style={input} name="amount" defaultValue={(Number(x.amount_cents) / 100).toFixed(2)} aria-label="Amount" />
                <select style={input} name="functional_class" defaultValue={x.functional_class ?? ''} aria-label="Class"><option value=""></option>{FUNCTIONAL_CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}</select>
                <input style={input} name="basis" defaultValue={x.basis ?? ''} aria-label="Basis" />
                <label style={{ fontSize: 12 }}><input type="checkbox" name="is_confirmed" defaultChecked={x.is_confirmed} /> Confirmed</label>
                <button style={quietButton}>Save</button>
              </form>
              <form action={deleteBudgetLine}><input type="hidden" name="award_id" value={id} /><input type="hidden" name="line_id" value={x.id} /><button style={dangerButton}>Remove</button></form>
            </div>))}
          <form action={saveBudgetLine} style={{ display: 'grid', gridTemplateColumns: '120px 1fr 140px 110px 120px 1fr 80px auto', gap: 6, alignItems: 'end' }}>
            <input type="hidden" name="award_id" value={id} /><input type="hidden" name="sort_order" value={lines.length + 1} />
            <input style={input} name="line_code" placeholder="code" required aria-label="Code" />
            <input style={input} name="name" placeholder="Name" required aria-label="Name" />
            <input style={input} name="category" placeholder="Category" required aria-label="Category" />
            <input style={input} name="amount" placeholder="0.00" required aria-label="Amount" />
            <select style={input} name="functional_class" defaultValue="program" aria-label="Class">{FUNCTIONAL_CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}</select>
            <input style={input} name="basis" placeholder="How it was figured" aria-label="Basis" />
            <label style={{ fontSize: 12 }}><input type="checkbox" name="is_confirmed" /> Confirmed</label>
            <button style={button}>Add line</button>
          </form>
        </section>) : null}

      <section style={box}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Requisitions and reimbursement requests</h2>
        {reqs.length === 0 ? <p style={{ color: '#6B6475' }}>None yet.</p> : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>Number</th><th style={th}>Period</th><th style={th}>Status</th><th style={th}>Tries</th><th style={{ ...th, textAlign: 'right' }}>Amount</th><th style={{ ...th, textAlign: 'right' }}>With tax</th></tr></thead>
            <tbody>{reqs.map((q) => (
              <tr key={q.id}>
                <td style={td}><Link href={'/admin/books/requisitions/' + q.id}>{q.number}</Link>{q.historical ? <span style={{ fontSize: 12, color: '#6B6475' }}> (from past records)</span> : null}</td>
                <td style={td}>{q.period_start ?? '?'} to {q.period_end ?? '?'}</td>
                <td style={{ ...td, color: q.status === 'denied' ? '#9B1C1C' : undefined }}>{REQUISITION_LABELS[q.status]}</td>
                <td style={td}>{q.attempt}</td>
                <td style={num}>{formatCents(Number(q.amount_cents))}</td><td style={num}>{formatCents(Number(q.amount_cents) + Number(q.tax_cents))}</td>
              </tr>))}</tbody>
          </table>)}
        {canEnter(role) ? (
          <form action={createRequisition} style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr) auto', gap: 8, alignItems: 'end', marginTop: 12 }}>
            <input type="hidden" name="award_id" value={id} />
            <label style={{ fontSize: 13 }}>Number<input style={input} name="number" required /></label>
            <label style={{ fontSize: 13 }}>From<input style={input} type="date" name="period_start" required /></label>
            <label style={{ fontSize: 13 }}>To<input style={input} type="date" name="period_end" required /></label>
            <label style={{ fontSize: 13 }}>Amount<input style={input} name="amount" required inputMode="decimal" /></label>
            <label style={{ fontSize: 13 }}>Tax{award.tax_rate > 0 ? ' (' + (Number(award.tax_rate) * 100).toFixed(3) + '%)' : ''}<input style={input} name="tax" inputMode="decimal" placeholder={award.tax_rate > 0 ? 'e.g. ' + (taxFor(833333, Number(award.tax_rate)) / 100).toFixed(2) + ' on 8,333.33' : '0'} /></label>
            <label style={{ fontSize: 13 }}>Note<input style={input} name="source_note" /></label>
            <button style={button}>Draft requisition</button>
          </form>) : null}
      </section>

      {fund?.restriction === 'with_donor_restrictions' && canEnter(role) ? (
        <form action={draftRelease} style={box}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>Release from restriction</h2>
          <p style={{ fontSize: 13, color: '#6B6475' }}>Moves restricted net assets to unrestricted for allowable costs already posted to this fund and not yet released. The release goes to an approver like any entry.</p>
          <input type="hidden" name="award_id" value={id} /><input type="hidden" name="fund_id" value={award.fund_id} />
          <label style={{ fontSize: 13 }}>Through<input style={{ ...input, width: 180, marginLeft: 8 }} type="date" name="through" required defaultValue={today} /></label>{' '}
          <button style={button}>Draft release</button>
        </form>) : null}
      <p><Link href={here.replace(/\/[^/]+$/, '')}>All awards</Link></p>
    </BooksShell>
  )
}
