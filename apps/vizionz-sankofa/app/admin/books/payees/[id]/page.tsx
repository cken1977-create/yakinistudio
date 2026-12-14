// /admin/books/payees/[id] · one landlord or vendor folder: details, tax ID
// (masked), documents, units and participants, payments with check images,
// 1099 totals, the private records link and its log, and details waiting for review.

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { canEnter } from '@/lib/finance/ledger'
import { formatCents } from '@/lib/finance/money'
import { LINK_ITEMS, maskTaxId } from '@/lib/finance/payee-links'
import { loadFinanceContext, firstParam } from '../../_data'
import { BooksShell, NoFinanceAccess, Chip, box, th, td, num, input, button, quietButton, dangerButton } from '../../_ui'
import {
  updatePayeeDetails, setPayeeTaxId, uploadPayeeDocument, reviewPayeeDocument, addPayeeUnit, endPayeeUnit,
  revokeRecordsLink, reviewChangeRequest,
} from '@/app/admin/actions/payees'
import { RecordsLinkForm, RevealTaxId } from './_link-form'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f-]{36}$/i
type Payee = Record<string, string | null> & { id: string; display_name: string; payee_kind: string; form_1099_type: string; w9_status: string; agreement_status: string }
type Need = { item: string; state: string; detail: string }
type Doc = { id: string; doc_type: string; file_name: string; status: string; uploaded_at: string; uploaded_by: string | null; signed_on: string | null; expires_on: string | null; submitted_via: string; review_note: string | null }
type Unit = { id: string; participant_label: string | null; unit_label: string; property_address: string | null; start_on: string | null; end_on: string | null; monthly_rent_cents: number | null }
type Pay = { paid_on: string; amount_cents: number; source: string; is_card: boolean; check_id: string | null; check_number: string | null; description: string | null; has_image: boolean }
type LinkRow = { id: string; requested_items: string[]; status: string; expires_at: string; created_at: string; upload_count: number; info_count: number; last_used_at: string | null; note: string | null; revoke_reason: string | null }
type Event = { at: string; action: string; outcome: string; detail: string | null; link_id: string | null }
type Change = Record<string, string | null> & { id: string; status: string; submitted_at: string }
type T1099 = { reportable_cents: number; card_cents: number; total_cents: number; threshold_cents: number; over_threshold: boolean; over_600: boolean }

const label: React.CSSProperties = { fontSize: 12, color: '#6B6475', display: 'block' }
const CONTACT = ['legal_name', 'contact_name', 'email', 'phone', 'address_line1', 'address_line2', 'city', 'state', 'postal_code'] as const

export default async function PayeeFolderPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  const sp = await searchParams
  if (!UUID.test(id)) notFound()
  const { supabase, role, user } = await loadFinanceContext()
  const trail = [{ label: 'Books', href: '/admin/books' }, { label: 'Landlords and vendors', href: '/admin/books/payees' }, { label: 'Folder' }]
  const shell = { title: 'Folder', trail, role, msg: firstParam(sp.msg), error: firstParam(sp.error) }
  if (!role) return <BooksShell {...shell}><NoFinanceAccess /></BooksShell>
  const thisYear = new Date().getFullYear()
  const yearParam = Number(firstParam(sp.year))
  const year = Number.isInteger(yearParam) && yearParam >= 2000 && yearParam <= thisYear + 1 ? yearParam : thisYear
  const q = (firstParam(sp.q) ?? '').trim().slice(0, 60)

  const { data: payeeData } = await supabase.from('vs_fin_payees').select('*').eq('id', id).maybeSingle()
  if (!payeeData) notFound()
  const p = payeeData as Payee
  const [needs, docs, units, pays, links, events, changes, tracker, found] = await Promise.all([
    supabase.rpc('vs_fin_payee_needs', { p_payee: id }),
    supabase.from('vs_fin_documents').select('id, doc_type, file_name, status, uploaded_at, uploaded_by, signed_on, expires_on, submitted_via, review_note').eq('payee_id', id).order('uploaded_at', { ascending: false }),
    supabase.rpc('vs_fin_payee_unit_list', { p_payee: id }),
    supabase.rpc('vs_fin_payee_payments', { p_payee: id, p_year: year }),
    supabase.from('vs_fin_upload_links').select('id, requested_items, status, expires_at, created_at, upload_count, info_count, last_used_at, note, revoke_reason').eq('payee_id', id).order('created_at', { ascending: false }).limit(20),
    supabase.from('vs_fin_link_events').select('at, action, outcome, detail, link_id').eq('payee_id', id).order('at', { ascending: false }).limit(50),
    supabase.from('vs_fin_payee_change_requests').select('id, status, submitted_at, legal_name, contact_name, email, phone, address_line1, address_line2, city, state, postal_code, tax_id_type, tax_id_last4, review_note').eq('payee_id', id).order('submitted_at', { ascending: false }).limit(20),
    supabase.rpc('vs_fin_1099_tracker', { p_year: year }),
    q.length >= 2 && canEnter(role) ? supabase.rpc('vs_fin_find_participants', { p_query: q }) : Promise.resolve({ data: [] }),
  ])
  const needList = (needs.data ?? []) as Need[]
  const docList = (docs.data ?? []) as Doc[]
  const unitList = (units.data ?? []) as Unit[]
  const payList = (pays.data ?? []) as Pay[]
  const linkList = (links.data ?? []) as LinkRow[]
  const eventList = (events.data ?? []) as Event[]
  const changeList = (changes.data ?? []) as Change[]
  const t = ((tracker.data ?? []) as (T1099 & { payee_id: string })[]).find((r) => r.payee_id === id)
  const people = (found.data ?? []) as { id: string; label: string }[]
  const checkIds = payList.map((x) => x.check_id).filter((v): v is string => !!v)
  const { data: images } = checkIds.length
    ? await supabase.from('vs_fin_documents').select('id, check_id, doc_type').in('check_id', checkIds).in('doc_type', ['check_image_front', 'check_image_back'])
    : { data: [] }
  const imagesByCheck = new Map<string, { id: string; doc_type: string }[]>()
  for (const im of (images ?? []) as { id: string; check_id: string; doc_type: string }[]) {
    imagesByCheck.set(im.check_id, [...(imagesByCheck.get(im.check_id) ?? []), im])
  }
  const isApprover = role === 'approver'
  const enter = canEnter(role)
  const canReveal = role === 'finance_admin' || role === 'approver' || role === 'bookkeeper'
  const now = new Date().toISOString()
  const activeLink = linkList.find((l) => l.status === 'active' && l.expires_at > now)
  const here = '/admin/books/payees/' + id
  const openItems = needList.filter((n) => n.state !== 'pending_review').map((n) => n.item)

  return (
    <BooksShell {...shell} title={p.display_name}>
      <div style={box}>
        <h2 style={{ fontSize: 18, marginTop: 0 }}>What is still open</h2>
        {needList.length === 0 ? <p style={{ margin: 0 }}>Nothing is missing or outdated.</p> : (
          <ul style={{ margin: 0, paddingLeft: 20 }}>{needList.map((n) => <li key={n.item}><Chip value={n.state} /> {n.detail}</li>)}</ul>
        )}
        <p style={{ fontSize: 13, color: '#6B6475', marginBottom: 0 }}>W-9 <Chip value={p.w9_status} /> · Agreement <Chip value={p.agreement_status} /> · 1099 form: {p.form_1099_type}</p>
      </div>

      <div style={box}>
        <h2 style={{ fontSize: 18, marginTop: 0 }}>Contact and tax details</h2>
        <form action={updatePayeeDetails} style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          <input type="hidden" name="payee_id" value={id} />
          <div><label style={label}>Name in the books</label><input name="display_name" defaultValue={p.display_name} style={input} disabled={!enter} required /></div>
          <div><label style={label}>Kind</label><select name="payee_kind" defaultValue={p.payee_kind} style={input} disabled={!enter}>
            {['landlord', 'vendor', 'contractor', 'individual', 'worker', 'government', 'other'].map((k) => <option key={k}>{k}</option>)}</select></div>
          <div><label style={label}>1099 form (W-9 decides; CPA confirms)</label><select name="form_1099_type" defaultValue={p.form_1099_type} style={input} disabled={!enter}>
            <option value="undetermined">Not decided</option><option value="misc_rents">1099-MISC (rent)</option><option value="nec">1099-NEC (services)</option>
            <option value="exempt">Exempt</option><option value="not_required">Not required</option></select></div>
          {CONTACT.map((k) => (
            <div key={k}><label style={label}>{k.replace(/_/g, ' ')}</label><input name={k} defaultValue={p[k] ?? ''} maxLength={200} style={input} disabled={!enter} /></div>
          ))}
          <div style={{ gridColumn: '1 / -1' }}><label style={label}>Notes</label><input name="notes" defaultValue={p.notes ?? ''} style={input} disabled={!enter} /></div>
          {enter ? <div><button style={button}>Save details</button></div> : null}
        </form>
        <div style={{ marginTop: 14, display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', fontSize: 14 }}>
          <span>Tax ID: <strong>{maskTaxId(p.tax_id_last4) || 'not on file'}</strong>{p.tax_id_type ? ' (' + p.tax_id_type.toUpperCase() + ')' : ''}</span>
          {p.tax_id_last4 && canReveal ? <RevealTaxId payeeId={id} /> : null}
          {enter ? (
            <form action={setPayeeTaxId} style={{ display: 'flex', gap: 6 }} autoComplete="off">
              <input type="hidden" name="payee_id" value={id} />
              <select name="tax_id_type" style={{ ...input, width: 90 }} defaultValue="ein"><option value="ein">EIN</option><option value="ssn">SSN</option><option value="itin">ITIN</option></select>
              <input name="tax_id" placeholder="9 digits" inputMode="numeric" maxLength={11} style={{ ...input, width: 130 }} autoComplete="off" required />
              <button style={quietButton}>Save tax ID</button>
            </form>
          ) : null}
        </div>
      </div>

      {changeList.length ? (
        <div style={box}>
          <h2 style={{ fontSize: 18, marginTop: 0 }}>Details sent through the records link</h2>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>Sent</th><th style={th}>What changed</th><th style={th}>Status</th><th style={th}></th></tr></thead>
            <tbody>{changeList.map((c) => (
              <tr key={c.id}>
                <td style={td}>{c.submitted_at.slice(0, 10)}</td>
                <td style={td}>
                  {CONTACT.filter((k) => c[k]).map((k) => <div key={k}>{k.replace(/_/g, ' ')}: {c[k]}</div>)}
                  {c.tax_id_last4 ? <div>tax ID: {maskTaxId(c.tax_id_last4)} ({String(c.tax_id_type).toUpperCase()})</div> : null}
                </td>
                <td style={td}><Chip value={c.status} />{c.review_note ? ' ' + c.review_note : ''}</td>
                <td style={td}>{c.status === 'pending' && isApprover ? (
                  <form action={reviewChangeRequest} style={{ display: 'flex', gap: 6 }}>
                    <input type="hidden" name="payee_id" value={id} /><input type="hidden" name="request_id" value={c.id} />
                    <input name="review_note" placeholder="Note (needed to reject)" style={{ ...input, width: 160 }} />
                    <button name="decision" value="approve" style={button}>Approve</button>
                    <button name="decision" value="reject" style={dangerButton}>Reject</button>
                  </form>) : c.status === 'pending' ? <span style={{ fontSize: 12, color: '#6B6475' }}>Waiting for an approver</span> : null}</td>
              </tr>))}</tbody>
          </table>
        </div>
      ) : null}

      <div style={box}>
        <h2 style={{ fontSize: 18, marginTop: 0 }}>Documents</h2>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Type</th><th style={th}>File</th><th style={th}>Signed</th><th style={th}>Ends</th><th style={th}>From</th><th style={th}>Status</th><th style={th}></th></tr></thead>
          <tbody>{docList.map((d) => (
            <tr key={d.id}>
              <td style={td}>{d.doc_type.replace(/_/g, ' ')}</td>
              <td style={td}><a href={'/admin/books/documents/' + d.id} target="_blank" rel="noreferrer">{d.file_name}</a><div style={{ fontSize: 12, color: '#6B6475' }}>{d.uploaded_at.slice(0, 10)}</div></td>
              <td style={td}>{d.signed_on ?? ''}</td><td style={td}>{d.expires_on ?? ''}</td>
              <td style={td}>{d.submitted_via === 'upload_link' ? 'records link' : 'staff'}</td>
              <td style={td}><Chip value={d.status} />{d.review_note ? <div style={{ fontSize: 12 }}>{d.review_note}</div> : null}</td>
              <td style={td}>{d.status === 'pending_review' && isApprover && d.uploaded_by !== user.id ? (
                <form action={reviewPayeeDocument} style={{ display: 'flex', gap: 6 }}>
                  <input type="hidden" name="payee_id" value={id} /><input type="hidden" name="document_id" value={d.id} />
                  <input name="review_note" placeholder="Note (needed to reject)" style={{ ...input, width: 160 }} />
                  <button name="decision" value="approved" style={button}>Approve</button>
                  <button name="decision" value="rejected" style={dangerButton}>Reject</button>
                </form>) : d.status === 'pending_review' ? <span style={{ fontSize: 12, color: '#6B6475' }}>Waiting for an approver who did not upload it</span> : null}</td>
            </tr>))}</tbody>
        </table>
        {docList.length === 0 ? <p>No documents yet.</p> : null}
        {enter ? (
          <form action={uploadPayeeDocument} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', marginTop: 12 }}>
            <input type="hidden" name="payee_id" value={id} />
            <div><label style={label}>Type</label><select name="doc_type" style={input}>
              <option value="w9">W-9</option><option value="lease">Lease</option><option value="payment_agreement">Payment agreement</option>
              <option value="invoice">Invoice</option><option value="receipt">Receipt</option><option value="other">Other</option></select></div>
            <div><label style={label}>Signed on</label><input type="date" name="signed_on" style={input} /></div>
            <div><label style={label}>Ends on (leases)</label><input type="date" name="expires_on" style={input} /></div>
            <div><label style={label}>File</label><input type="file" name="file" required accept="application/pdf,image/png,image/jpeg,image/heic,image/webp" /></div>
            <button style={quietButton}>Add document</button>
          </form>
        ) : null}
      </div>

      <div style={box}>
        <h2 style={{ fontSize: 18, marginTop: 0 }}>Units and participants</h2>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Unit</th><th style={th}>Address</th><th style={th}>Participant</th><th style={th}>From</th><th style={th}>To</th><th style={{ ...th, textAlign: 'right' }}>Monthly rent</th><th style={th}></th></tr></thead>
          <tbody>{unitList.map((u) => (
            <tr key={u.id}>
              <td style={td}>{u.unit_label}</td><td style={td}>{u.property_address ?? ''}</td><td style={td}>{u.participant_label ?? ''}</td>
              <td style={td}>{u.start_on ?? ''}</td><td style={td}>{u.end_on ?? ''}</td>
              <td style={num}>{u.monthly_rent_cents === null ? '' : formatCents(Number(u.monthly_rent_cents))}</td>
              <td style={td}>{enter && !u.end_on ? (
                <form action={endPayeeUnit} style={{ display: 'flex', gap: 4 }}>
                  <input type="hidden" name="payee_id" value={id} /><input type="hidden" name="unit_id" value={u.id} />
                  <input type="date" name="end_on" required style={{ ...input, width: 140 }} /><button style={quietButton}>End</button>
                </form>) : null}</td>
            </tr>))}</tbody>
        </table>
        {enter ? (
          <>
            <form style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <input type="hidden" name="year" value={year} />
              <input name="q" defaultValue={q} placeholder="Find a participant (2+ letters)" style={{ ...input, width: 260 }} />
              <button style={quietButton}>Search</button>
            </form>
            <form action={addPayeeUnit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', marginTop: 8 }}>
              <input type="hidden" name="payee_id" value={id} />
              <div><label style={label}>Participant</label><select name="participant_id" style={{ ...input, width: 180 }} defaultValue="">
                <option value="">None</option>{people.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></div>
              <div><label style={label}>Unit</label><input name="unit_label" required maxLength={200} style={{ ...input, width: 120 }} /></div>
              <div><label style={label}>Property address</label><input name="property_address" maxLength={300} style={{ ...input, width: 220 }} /></div>
              <div><label style={label}>From</label><input type="date" name="start_on" style={input} /></div>
              <div><label style={label}>To</label><input type="date" name="end_on" style={input} /></div>
              <div><label style={label}>Monthly rent</label><input name="monthly_rent" placeholder="0.00" style={{ ...input, width: 100 }} /></div>
              <button style={quietButton}>Link unit</button>
            </form>
          </>
        ) : null}
      </div>

      <div style={box}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <h2 style={{ fontSize: 18, marginTop: 0 }}>Payments in {year}</h2>
          <span style={{ fontSize: 14 }}>{[thisYear - 2, thisYear - 1, thisYear].map((y) => <Link key={y} href={here + '?year=' + y} style={{ marginLeft: 10 }}>{y}</Link>)}</span>
        </div>
        {t ? (
          <p style={{ fontSize: 14 }}>
            Paid {formatCents(Number(t.total_cents))}; by card {formatCents(Number(t.card_cents))} (card payments are reported by the card company, not on a 1099);
            counted toward a 1099 <strong>{formatCents(Number(t.reportable_cents))}</strong> against a {formatCents(Number(t.threshold_cents))} threshold:
            {' '}<strong>{t.over_threshold ? '1099 likely needed' : 'under the threshold'}</strong>{t.over_600 && !t.over_threshold ? ' ($600 or more)' : ''}.
          </p>
        ) : <p style={{ fontSize: 14 }}>No payments recorded for {year}.</p>}
        {payList.length ? (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>Date</th><th style={th}>How</th><th style={th}>Check</th><th style={th}>Memo</th><th style={th}>Images</th><th style={{ ...th, textAlign: 'right' }}>Amount</th></tr></thead>
            <tbody>{payList.map((x, i) => (
              <tr key={i}>
                <td style={td}>{x.paid_on}</td><td style={td}>{x.is_card ? 'card' : x.source.replace(/_/g, ' ')}</td>
                <td style={td}>{x.check_number ?? ''}</td><td style={td}>{x.description ?? ''}</td>
                <td style={td}>{(x.check_id ? imagesByCheck.get(x.check_id) ?? [] : []).map((im) => (
                  <a key={im.id} href={'/admin/books/documents/' + im.id} target="_blank" rel="noreferrer" style={{ marginRight: 8 }}>{im.doc_type === 'check_image_front' ? 'front' : 'back'}</a>))}</td>
                <td style={num}>{formatCents(Number(x.amount_cents))}</td>
              </tr>))}</tbody>
          </table>
        ) : null}
      </div>

      <div style={box}>
        <h2 style={{ fontSize: 18, marginTop: 0 }}>Private records link</h2>
        <p style={{ fontSize: 14, marginTop: 0 }}>
          The landlord sees only this folder&apos;s missing or outdated items, can send files and details, and staff approve before anything counts as complete.
          {activeLink ? <> Current link is open until <strong>{activeLink.expires_at.slice(0, 16).replace('T', ' ')}</strong> (asks for {activeLink.requested_items.map((v) => LINK_ITEMS.find((i) => i.value === v)?.label ?? v).join(', ')}).</> : ' No link is open.'}
        </p>
        {enter ? <RecordsLinkForm payeeId={id} openItems={openItems} /> : null}
        {activeLink && enter ? (
          <form action={revokeRecordsLink} style={{ display: 'flex', gap: 6, marginTop: 10 }}>
            <input type="hidden" name="payee_id" value={id} /><input type="hidden" name="link_id" value={activeLink.id} />
            <input name="reason" placeholder="Reason" style={{ ...input, width: 220 }} />
            <button style={dangerButton}>Turn off link</button>
          </form>
        ) : null}
        {linkList.length ? (
          <details style={{ marginTop: 12 }}>
            <summary style={{ cursor: 'pointer', fontSize: 14 }}>Links and every use ({eventList.length} recent events)</summary>
            <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8 }}>
              <thead><tr><th style={th}>Made</th><th style={th}>Status</th><th style={th}>Expires</th><th style={th}>Files</th><th style={th}>Details</th><th style={th}>Last used</th></tr></thead>
              <tbody>{linkList.map((l) => (
                <tr key={l.id}><td style={td}>{l.created_at.slice(0, 10)}{l.note ? ' · ' + l.note : ''}</td><td style={td}>{l.status}{l.revoke_reason ? ' (' + l.revoke_reason + ')' : ''}</td>
                  <td style={td}>{l.expires_at.slice(0, 10)}</td><td style={td}>{l.upload_count}</td><td style={td}>{l.info_count}</td><td style={td}>{l.last_used_at?.slice(0, 16).replace('T', ' ') ?? ''}</td></tr>))}</tbody>
            </table>
            <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8 }}>
              <thead><tr><th style={th}>When (UTC)</th><th style={th}>Action</th><th style={th}>Result</th><th style={th}>Detail</th></tr></thead>
              <tbody>{eventList.map((e, i) => (
                <tr key={i}><td style={td}>{e.at.slice(0, 19).replace('T', ' ')}</td><td style={td}>{e.action}</td><td style={td}>{e.outcome}</td><td style={td}>{e.detail ?? ''}</td></tr>))}</tbody>
            </table>
          </details>
        ) : null}
      </div>
    </BooksShell>
  )
}
