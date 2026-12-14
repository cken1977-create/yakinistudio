// /admin/books/reports/packets/[award] · one funder packet: budget vs actual
// for the period, every cost with its support count, requests and payments,
// and the program counts from the funder report it is tied to.

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PrintButton } from '@/app/admin/reports/PrintButton'
import { DataTable, PRINT_CSS, scopeNote } from '@/app/admin/reports/parts'
import { getAccessRole } from '@/lib/supabase/auth'
import { formatCents } from '@/lib/finance/money'
import { canEnter } from '@/lib/finance/ledger'
import { FUNDERS, funderByKey } from '@/lib/funder-reports/funders'
import { resolvePeriod } from '@/lib/funder-reports/period'
import { loadReportData, reportFrom } from '@/lib/funder-reports/load'
import { setAwardFunderReport } from '@/app/admin/actions/finance-reports'
import { loadFinanceContext, firstParam } from '../../../_data'
import { BooksShell, NoFinanceAccess, box, th, td, num, input, quietButton } from '../../../_ui'
import { loadFiscal } from '../../_fiscal'

export const dynamic = 'force-dynamic'

const ISO = /^\d{4}-\d{2}-\d{2}$/
type Award = { id: string; code: string; name: string; funder_name: string; is_federal: boolean | null; assistance_listing: string | null; external_ref: string | null;
  award_amount_cents: number; amount_confirmed: boolean; period_start: string | null; period_end: string | null; period_confirmed: boolean; payment_basis: string; funder_report_key: string | null }
type BudgetRow = { budget_line_id: string | null; line_code: string | null; name: string; is_confirmed: boolean | null; budget_cents: number | null; period_cents: number; to_date_cents: number; remaining_cents: number | null }
type Line = { entry_number: number; entry_date: string; memo: string | null; code: string; account_name: string; line_code: string | null; payee_name: string | null; amount_cents: number; doc_count: number }
type Req = { id: string; number: string; period_start: string | null; period_end: string | null; amount_cents: number; tax_cents: number; status: string; historical: boolean; submitted_on: string | null }
type Pay = { requisition_id: string; amount_cents: number; paid_on: string; historical: boolean }

export default async function PacketPage({ params, searchParams }: { params: Promise<{ award: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { award: id } = await params
  const sp = await searchParams
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const { user, supabase, role } = await loadFinanceContext()
  const trail = [{ label: 'Books', href: '/admin/books' }, { label: 'Reports', href: '/admin/books/reports' }, { label: 'Funder packet' }]
  const shell = { title: 'Funder packet', trail, role, msg: firstParam(sp.msg), error: firstParam(sp.error) }
  if (!role) return <BooksShell {...shell}><NoFinanceAccess /></BooksShell>
  const { data: a } = await supabase.from('vs_fin_awards')
    .select('id, code, name, funder_name, is_federal, assistance_listing, external_ref, award_amount_cents, amount_confirmed, period_start, period_end, period_confirmed, payment_basis, funder_report_key')
    .eq('id', id).maybeSingle()
  if (!a) notFound()
  const award = a as Award
  const f = await loadFiscal(supabase, undefined)
  const from = ISO.test(firstParam(sp.from)) ? firstParam(sp.from) : f.range.start
  const to = ISO.test(firstParam(sp.to)) ? firstParam(sp.to) : f.range.end
  const [budget, lines, reqs] = await Promise.all([
    supabase.rpc('vs_fin_award_period_budget', { p_award: id, p_from: from, p_to: to }),
    supabase.rpc('vs_fin_award_packet_lines', { p_award: id, p_from: from, p_to: to }),
    supabase.from('vs_fin_requisitions').select('id, number, period_start, period_end, amount_cents, tax_cents, status, historical, submitted_on').eq('award_id', id).order('period_start'),
  ])
  const err = budget.error ?? lines.error
  const requests = ((reqs.data ?? []) as Req[]).filter((r) =>
    r.period_start && r.period_end ? r.period_start <= to && r.period_end >= from : !!r.submitted_on && r.submitted_on >= from && r.submitted_on <= to)
  const { data: pays } = requests.length
    ? await supabase.from('vs_fin_requisition_payments').select('requisition_id, amount_cents, paid_on, historical').in('requisition_id', requests.map((r) => r.id))
    : { data: [] }
  const payments = ((pays ?? []) as Pay[]).filter((p) => p.paid_on >= from && p.paid_on <= to)
  const reqNumber = new Map(requests.map((r) => [r.id, r.number]))
  const budgetRows = (budget.data ?? []) as BudgetRow[]
  const costLines = (lines.data ?? []) as Line[]
  const noSupport = costLines.filter((l) => l.doc_count === 0).length

  // Program counts: the funder report this award is tied to, for the same dates.
  const funder = funderByKey(award.funder_report_key)
  const period = resolvePeriod({ period: 'custom', from, to }, f.today)
  const program = funder ? await loadReportData(supabase, funder, period) : null
  const report = funder && program?.data ? reportFrom(program.data, funder, period) : null
  const accessRole = getAccessRole(user)
  const qs = 'from=' + from + '&to=' + to

  return (
    <BooksShell {...shell} title={'Funder packet: ' + award.name}>
      <style>{PRINT_CSS}</style>
      <div className="vs-no-print" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <form style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <label>From <input type="date" name="from" defaultValue={from} style={{ ...input, width: 160 }} /></label>
          <label>To <input type="date" name="to" defaultValue={to} style={{ ...input, width: 160 }} /></label>
          <button style={quietButton}>Show</button>
        </form>
        <PrintButton />
        <Link href={'/admin/books/grants/' + id}>Open the award</Link>
      </div>
      <section style={box}>
        <p style={{ margin: 0 }}><strong>Vizionz Sankofa</strong> · {award.funder_name} · {award.name} · {from} to {to}</p>
        <p style={{ fontSize: 14, marginBottom: 0 }}>
          Award amount {formatCents(Number(award.award_amount_cents))}{award.amount_confirmed ? '' : ' (not confirmed)'} · award period {award.period_start ?? 'unknown'} to {award.period_end ?? 'unknown'}{award.period_confirmed ? '' : ' (not confirmed)'}
          {' '}· federal: {award.is_federal === null ? 'not confirmed' : award.is_federal ? 'yes' + (award.assistance_listing ? ', assistance listing ' + award.assistance_listing : '') : 'no'}
          {award.external_ref ? ' · award number ' + award.external_ref : ''}
        </p>
      </section>
      {err ? <p role="alert" style={box}>{err.message}</p> : null}

      <section style={box} data-testid="packet-budget">
        <h2 style={{ fontSize: 18, marginTop: 0 }}>Budget vs actual</h2>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Budget line</th><th style={{ ...th, textAlign: 'right' }}>Budget</th><th style={{ ...th, textAlign: 'right' }}>This period</th><th style={{ ...th, textAlign: 'right' }}>Award to date</th><th style={{ ...th, textAlign: 'right' }}>Remaining</th></tr></thead>
          <tbody>{budgetRows.map((b, i) => <tr key={b.budget_line_id ?? 'u' + i}><td style={td}>{b.line_code ? b.line_code + ' ' : ''}{b.name}{b.is_confirmed === false ? ' (budget not confirmed)' : ''}</td>
            <td style={num}>{b.budget_cents === null ? '' : formatCents(Number(b.budget_cents))}</td><td style={num}>{formatCents(Number(b.period_cents))}</td>
            <td style={num}>{formatCents(Number(b.to_date_cents))}</td><td style={{ ...num, color: b.remaining_cents !== null && Number(b.remaining_cents) < 0 ? '#9B1C1C' : undefined }}>{b.remaining_cents === null ? '' : formatCents(Number(b.remaining_cents))}</td></tr>)}</tbody>
        </table>
        {budgetRows.length === 0 ? <p>No budget lines yet.</p> : null}
      </section>

      <section style={box} data-testid="packet-lines">
        <h2 style={{ fontSize: 18, marginTop: 0 }}>Costs and income in this period</h2>
        {noSupport ? <p style={{ color: '#9B1C1C', fontSize: 14 }}>{noSupport} line(s) have no support document attached.</p> : null}
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Date</th><th style={th}>Entry</th><th style={th}>Account</th><th style={th}>Budget line</th><th style={th}>Paid to</th><th style={th}>Memo</th><th style={{ ...th, textAlign: 'right' }}>Amount</th><th style={th}>Support</th></tr></thead>
          <tbody>{costLines.map((l, i) => <tr key={i}><td style={td}>{l.entry_date}</td><td style={td}>#{l.entry_number}</td><td style={td}>{l.code} {l.account_name}</td><td style={td}>{l.line_code ?? ''}</td>
            <td style={td}>{l.payee_name ?? ''}</td><td style={td}>{l.memo ?? ''}</td><td style={num}>{formatCents(Number(l.amount_cents))}</td><td style={td}>{l.doc_count ? l.doc_count + ' file(s)' : <strong style={{ color: '#9B1C1C' }}>none</strong>}</td></tr>)}</tbody>
        </table>
        {costLines.length === 0 ? <p>No posted lines for this award in the period.</p> : null}
      </section>

      <section style={box} data-testid="packet-requests">
        <h2 style={{ fontSize: 18, marginTop: 0 }}>Requests and payments</h2>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Request</th><th style={th}>Covers</th><th style={th}>Status</th><th style={{ ...th, textAlign: 'right' }}>Amount</th></tr></thead>
          <tbody>{requests.map((r) => <tr key={r.id}><td style={td}><Link href={'/admin/books/requisitions/' + r.id}>{r.number}</Link>{r.historical ? ' (from past paperwork)' : ''}</td>
            <td style={td}>{r.period_start ?? '?'} to {r.period_end ?? '?'}</td><td style={td}>{r.status.replace(/_/g, ' ')}</td><td style={num}>{formatCents(Number(r.amount_cents) + Number(r.tax_cents))}</td></tr>)}</tbody>
        </table>
        {requests.length === 0 ? <p>No requests cover this period.</p> : null}
        {payments.length ? <ul style={{ fontSize: 14 }}>{payments.map((p, i) => <li key={i}>{p.paid_on}: {formatCents(Number(p.amount_cents))} paid on {reqNumber.get(p.requisition_id)}{p.historical ? ' (from past paperwork)' : ''}</li>)}</ul> : null}
      </section>

      <section style={box} data-testid="packet-program">
        <h2 style={{ fontSize: 18, marginTop: 0 }}>Program counts</h2>
        {funder && report ? (
          <>
            <p style={{ fontSize: 14, marginTop: 0 }}>{funder.name} · {scopeNote(accessRole)}. Participants served {report.participantsServed} · new {report.newParticipants} · services {report.services} · units {report.units}.</p>
            {funder.byCounty || report.byCounty.length > 1 ? <DataTable title="By service county" head={['County', 'Participants', 'Services', 'Units']} rows={report.byCounty.map((c) => [c.label, c.participants, c.services, c.units])} /> : null}
            <DataTable title="Services by type" head={['Service', 'Participants', 'Services', 'Units']} rows={report.byServiceType.map((t) => [t.name + ' (' + t.unit + ')', t.participants, t.services, t.units])} />
          </>
        ) : funder ? <p>Program counts could not be loaded{program?.error ? ': ' + program.error.message : ''}.</p>
          : <p>This award is not tied to a funder report yet, so no program counts are shown.</p>}
        {canEnter(role) ? (
          <form action={setAwardFunderReport} className="vs-no-print" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input type="hidden" name="award_id" value={id} />
            <input type="hidden" name="qs" value={qs} />
            <label style={{ fontSize: 14 }}>Program report for this award</label>
            <select name="funder_report_key" defaultValue={award.funder_report_key ?? ''} style={{ ...input, width: 260 }}>
              <option value="">None</option>
              {FUNDERS.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}
            </select>
            <button style={quietButton}>Save</button>
          </form>
        ) : null}
      </section>
    </BooksShell>
  )
}
