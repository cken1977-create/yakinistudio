// /admin/books/payees · every landlord and vendor folder, with what is still open.

import Link from 'next/link'
import { canEnter } from '@/lib/finance/ledger'
import { maskTaxId } from '@/lib/finance/payee-links'
import { loadFinanceContext, firstParam } from '../_data'
import { BooksShell, NoFinanceAccess, Chip, box, th, td, input, button } from '../_ui'
import { createPayee } from '@/app/admin/actions/payees'

export const dynamic = 'force-dynamic'

type Payee = {
  id: string; display_name: string; payee_kind: string; form_1099_type: string; w9_status: string; agreement_status: string
  tax_id_last4: string | null; status: string
}
type Link = { payee_id: string; expires_at: string }

export default async function PayeesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const { supabase, role } = await loadFinanceContext()
  const shell = { title: 'Landlords and vendors', trail: [{ label: 'Books', href: '/admin/books' }, { label: 'Landlords and vendors' }], role, msg: firstParam(sp.msg), error: firstParam(sp.error) }
  if (!role) return <BooksShell {...shell}><NoFinanceAccess /></BooksShell>
  const kind = firstParam(sp.kind) ?? ''
  let q = supabase.from('vs_fin_payees').select('id, display_name, payee_kind, form_1099_type, w9_status, agreement_status, tax_id_last4, status').order('display_name').limit(500)
  if (kind) q = q.eq('payee_kind', kind)
  const [{ data }, { data: links }, { data: pending }] = await Promise.all([
    q,
    supabase.from('vs_fin_upload_links').select('payee_id, expires_at').eq('status', 'active').gt('expires_at', new Date().toISOString()),
    supabase.from('vs_fin_documents').select('payee_id').eq('status', 'pending_review').not('payee_id', 'is', null),
  ])
  const payees = (data ?? []) as Payee[]
  const active = new Map(((links ?? []) as Link[]).map((l) => [l.payee_id, l.expires_at]))
  const waiting = new Map<string, number>()
  for (const d of (pending ?? []) as { payee_id: string }[]) waiting.set(d.payee_id, (waiting.get(d.payee_id) ?? 0) + 1)
  return (
    <BooksShell {...shell}>
      <div style={box}>
        <form style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
          <label htmlFor="kind" style={{ fontSize: 14 }}>Show</label>
          <select id="kind" name="kind" defaultValue={kind} style={{ ...input, width: 200 }}>
            <option value="">Everyone</option>
            {['landlord', 'vendor', 'contractor', 'individual', 'worker', 'government', 'other'].map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
          <button style={button}>Filter</button>
          <Link href="/admin/books/1099" style={{ marginLeft: 'auto', fontSize: 14 }}>1099 tracker</Link>
        </form>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Name</th><th style={th}>Kind</th><th style={th}>W-9</th><th style={th}>Agreement</th><th style={th}>Tax ID</th><th style={th}>To review</th><th style={th}>Records link</th></tr></thead>
          <tbody>{payees.map((p) => (
            <tr key={p.id} style={{ opacity: p.status === 'active' ? 1 : 0.6 }}>
              <td style={td}><Link href={'/admin/books/payees/' + p.id}>{p.display_name}</Link></td>
              <td style={td}>{p.payee_kind}</td>
              <td style={td}><Chip value={p.w9_status} /></td>
              <td style={td}><Chip value={p.agreement_status} /></td>
              <td style={td}>{maskTaxId(p.tax_id_last4) || '—'}</td>
              <td style={td}>{waiting.get(p.id) ?? ''}</td>
              <td style={td}>{active.has(p.id) ? 'open until ' + String(active.get(p.id)).slice(0, 10) : ''}</td>
            </tr>))}</tbody>
        </table>
        {payees.length === 0 ? <p>No folders yet.</p> : null}
      </div>
      {canEnter(role) ? (
        <form action={createPayee} style={{ ...box, display: 'grid', gridTemplateColumns: '2fr 1fr 1fr auto', gap: 8, alignItems: 'end' }}>
          <div><label style={{ fontSize: 13 }} htmlFor="display_name">New folder: name</label><input id="display_name" name="display_name" required maxLength={200} style={input} /></div>
          <div><label style={{ fontSize: 13 }} htmlFor="payee_kind">Kind</label>
            <select id="payee_kind" name="payee_kind" style={input} defaultValue="landlord">
              {['landlord', 'vendor', 'contractor', 'individual', 'worker', 'government', 'other'].map((k) => <option key={k} value={k}>{k}</option>)}
            </select></div>
          <div><label style={{ fontSize: 13 }} htmlFor="form_1099_type">1099 form</label>
            <select id="form_1099_type" name="form_1099_type" style={input} defaultValue="undetermined">
              <option value="undetermined">Not decided (W-9 decides)</option><option value="misc_rents">1099-MISC (rent)</option>
              <option value="nec">1099-NEC (services)</option><option value="exempt">Exempt</option><option value="not_required">Not required</option>
            </select></div>
          <button style={button}>Create folder</button>
        </form>
      ) : null}
    </BooksShell>
  )
}
