'use client'

// What the landlord sees: only their own open items. Nothing here names the
// services the site runs on. The key is taken from the address fragment, then
// removed from the address bar and kept only for this browser tab.

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { LINK_DOC_LABELS, NEED_LABELS, tokenFromHash, type LinkDocType, type NeedState } from '@/lib/finance/payee-links'

type Item = { item: string; state: NeedState; detail: string }
type Sent = { kind: 'file' | 'info'; doc_type?: LinkDocType; at: string; status: string }
type View = {
  name: string; expires_at: string; items: Item[]; doc_types: LinkDocType[]
  can_send_contact: boolean; can_send_tax_id: boolean; uploads_left: number; sent: Sent[]
}

const KEY = 'vs-records-link'
const box: React.CSSProperties = { border: '1px solid var(--brand-border, #ddd)', borderRadius: 8, padding: 20, marginBottom: 20, background: '#fff' }
const label: React.CSSProperties = { display: 'block', fontSize: 14, fontWeight: 600, marginBottom: 4 }
const input: React.CSSProperties = { width: '100%', padding: '8px 10px', border: '1px solid #bbb', borderRadius: 6, fontSize: 16, marginBottom: 12 }
const button: React.CSSProperties = { padding: '10px 18px', borderRadius: 6, border: 'none', background: 'var(--brand-primary, #5a2d0c)', color: '#fff', fontSize: 16, cursor: 'pointer' }

async function post(path: string, body: BodyInit, json: boolean) {
  const res = await fetch(path, {
    method: 'POST', body, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
    headers: json ? { 'Content-Type': 'application/json' } : undefined,
  })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  return { ok: res.ok && data.ok === true, data }
}

export function RecordsUpdateClient() {
  const [token, setToken] = useState<string | null>(null)
  const [view, setView] = useState<View | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let t = tokenFromHash(window.location.hash)
    if (t) {
      sessionStorage.setItem(KEY, t)
      window.history.replaceState(null, '', window.location.pathname)
    } else {
      t = tokenFromHash('#' + (sessionStorage.getItem(KEY) ?? ''))
    }
    setToken(t)
    setReady(true)
  }, [])

  const load = useCallback(async (t: string) => {
    const r = await post('/api/records-link/view', JSON.stringify({ token: t }), true)
    if (r.ok) { setView(r.data as unknown as View); setError(null) }
    else { setView(null); setError(String(r.data.message ?? 'This link is not valid or has expired.')) }
  }, [])

  useEffect(() => { if (token) void load(token) }, [token, load])

  async function onUpload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!token) return
    const form = e.currentTarget
    const fd = new FormData(form)
    const file = fd.get('file')
    if (!(file instanceof File) || file.size === 0) { setNotice('Choose a file to send.'); return }
    if (file.size > 10 * 1024 * 1024) { setNotice('Files must be 10 MB or smaller.'); return }
    fd.set('token', token)
    setBusy(true); setNotice(null)
    const r = await post('/api/records-link/upload', fd, false)
    setBusy(false)
    setNotice(r.ok ? 'Thank you. Your file was received and will be reviewed by staff.' : String(r.data.message ?? 'That could not be sent.'))
    if (r.ok) { form.reset(); await load(token) }
  }

  async function onInfo(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!token) return
    const form = e.currentTarget
    const info = Object.fromEntries(Array.from(new FormData(form).entries()).filter(([, v]) => typeof v === 'string' && v.trim() !== ''))
    setBusy(true); setNotice(null)
    const r = await post('/api/records-link/info', JSON.stringify({ token, info }), true)
    setBusy(false)
    setNotice(r.ok ? 'Thank you. Your details were received and will be reviewed by staff.' : String(r.data.message ?? 'That could not be sent.'))
    if (r.ok) { form.reset(); await load(token) }
  }

  const wrap = (children: React.ReactNode) => (
    <section style={{ maxWidth: 720, margin: '0 auto', padding: '48px 20px' }}>
      <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 32, marginBottom: 8 }}>Update your records</h1>
      {children}
    </section>
  )

  if (!ready) return wrap(<p>Loading…</p>)
  if (!token || error) {
    return wrap(<p role="alert">{error ?? 'This link is not valid or has expired. Please ask Vizionz Sankofa staff for a new link.'}</p>)
  }
  if (!view) return wrap(<p>Loading…</p>)

  const open = view.items.filter((i) => i.state !== 'pending_review')
  return wrap(
    <>
      <p style={{ color: 'var(--brand-muted)', marginBottom: 24 }}>
        Records for <strong>{view.name}</strong>. This private link works until {new Date(view.expires_at).toLocaleDateString()}.
        Please don&apos;t share it. Vizionz Sankofa staff review everything you send before it is marked complete.
      </p>
      {notice && <p role="status" style={{ ...box, background: '#f6f3ee' }}>{notice}</p>}

      <div style={box}>
        <h2 style={{ fontSize: 20, marginBottom: 12 }}>What we still need</h2>
        {view.items.length === 0 ? <p>Nothing right now. Thank you!</p> : (
          <ul style={{ paddingLeft: 20 }}>
            {view.items.map((i) => (
              <li key={i.item} style={{ marginBottom: 6 }}>{i.detail} <em style={{ color: 'var(--brand-muted)' }}>({NEED_LABELS[i.state] ?? i.state})</em></li>
            ))}
          </ul>
        )}
      </div>

      {view.doc_types.length > 0 && view.uploads_left > 0 && open.some((i) => i.item === 'w9' || i.item === 'agreement') && (
        <form style={box} onSubmit={onUpload}>
          <h2 style={{ fontSize: 20, marginBottom: 12 }}>Send a document</h2>
          <label style={label} htmlFor="doc_type">What is it?</label>
          <select id="doc_type" name="doc_type" style={input} required>
            {view.doc_types.map((d) => <option key={d} value={d}>{LINK_DOC_LABELS[d] ?? d}</option>)}
          </select>
          <label style={label} htmlFor="file">File (PDF, JPEG or PNG, up to 10 MB)</label>
          <input id="file" name="file" type="file" accept="application/pdf,image/jpeg,image/png" style={input} required />
          <button type="submit" style={button} disabled={busy}>{busy ? 'Sending…' : 'Send document'}</button>
        </form>
      )}

      {(view.can_send_contact || view.can_send_tax_id) && (
        <form style={box} onSubmit={onInfo} autoComplete="off">
          <h2 style={{ fontSize: 20, marginBottom: 12 }}>Update your details</h2>
          <p style={{ fontSize: 14, color: 'var(--brand-muted)', marginBottom: 12 }}>Fill in only what is new or missing. Blank boxes leave what we have on file.</p>
          {view.can_send_contact && (
            <>
              <label style={label} htmlFor="legal_name">Legal name (as on your W-9)</label>
              <input id="legal_name" name="legal_name" style={input} maxLength={200} />
              <label style={label} htmlFor="contact_name">Contact person</label>
              <input id="contact_name" name="contact_name" style={input} maxLength={200} />
              <label style={label} htmlFor="email">Email</label>
              <input id="email" name="email" type="email" style={input} maxLength={200} />
              <label style={label} htmlFor="phone">Phone</label>
              <input id="phone" name="phone" type="tel" style={input} maxLength={30} />
              <label style={label} htmlFor="address_line1">Mailing address</label>
              <input id="address_line1" name="address_line1" style={input} maxLength={200} />
              <input aria-label="Address line 2" name="address_line2" style={input} maxLength={200} placeholder="Suite, unit (optional)" />
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 8 }}>
                <div><label style={label} htmlFor="city">City</label><input id="city" name="city" style={input} maxLength={200} /></div>
                <div><label style={label} htmlFor="state">State</label><input id="state" name="state" style={input} maxLength={2} /></div>
                <div><label style={label} htmlFor="postal_code">ZIP</label><input id="postal_code" name="postal_code" style={input} maxLength={10} /></div>
              </div>
            </>
          )}
          {view.can_send_tax_id && (
            <>
              <label style={label} htmlFor="tax_id_type">Tax ID type</label>
              <select id="tax_id_type" name="tax_id_type" style={input} defaultValue="">
                <option value="">Choose…</option>
                <option value="ein">EIN (business)</option>
                <option value="ssn">SSN</option>
                <option value="itin">ITIN</option>
              </select>
              <label style={label} htmlFor="tax_id">Tax ID number (9 digits, as on your W-9)</label>
              <input id="tax_id" name="tax_id" style={input} inputMode="numeric" maxLength={11} autoComplete="off" />
              <p style={{ fontSize: 13, color: 'var(--brand-muted)', marginBottom: 12 }}>Your tax ID is stored encrypted and shown to staff only as the last 4 digits.</p>
            </>
          )}
          <button type="submit" style={button} disabled={busy}>{busy ? 'Sending…' : 'Send details'}</button>
        </form>
      )}

      {view.sent.length > 0 && (
        <div style={box}>
          <h2 style={{ fontSize: 20, marginBottom: 12 }}>What you sent with this link</h2>
          <ul style={{ paddingLeft: 20 }}>
            {view.sent.map((s, i) => (
              <li key={i}>{s.kind === 'file' ? (LINK_DOC_LABELS[s.doc_type as LinkDocType] ?? 'Document') : 'Details'} · {new Date(s.at).toLocaleDateString()} · {s.status}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}
