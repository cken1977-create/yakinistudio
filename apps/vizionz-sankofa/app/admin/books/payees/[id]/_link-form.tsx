'use client'

// Makes a landlord's private records link. The link is shown here once and
// never stored; nothing is sent. Staff decide how to pass it on.

import { useActionState, useState } from 'react'
import { createRecordsLink, revealPayeeTaxId, type LinkState, type RevealState } from '@/app/admin/actions/payees'

const input: React.CSSProperties = { border: '1px solid #D6D0DF', borderRadius: 8, padding: '6px 8px', fontSize: 14, boxSizing: 'border-box' }
const button: React.CSSProperties = { background: '#5B2C8F', color: '#fff', border: 0, borderRadius: 8, padding: '8px 14px', fontSize: 14, cursor: 'pointer' }

export function RecordsLinkForm({ payeeId, openItems }: { payeeId: string; openItems: string[] }) {
  const [state, action, pending] = useActionState<LinkState, FormData>(createRecordsLink, {})
  const [copied, setCopied] = useState(false)
  const items: [string, string][] = [['w9', 'W-9'], ['agreement', 'Lease or payment agreement'], ['contact', 'Contact details'], ['tax_id', 'Tax ID']]
  return (
    <div>
      <form action={action} style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <input type="hidden" name="payee_id" value={payeeId} />
        {items.map(([v, l]) => (
          <label key={v} style={{ fontSize: 14 }}><input type="checkbox" name="items" value={v} defaultChecked={openItems.includes(v)} /> {l}</label>
        ))}
        <label style={{ fontSize: 14 }}>Days <input name="days" type="number" min={1} max={30} defaultValue={14} style={{ ...input, width: 70 }} /></label>
        <input name="note" placeholder="Note (optional)" maxLength={200} style={{ ...input, width: 200 }} />
        <button style={button} disabled={pending}>{pending ? 'Making…' : 'Make records link'}</button>
      </form>
      <p style={{ fontSize: 12, color: '#6B6475', margin: '6px 0 0' }}>Making a new link turns off any earlier link for this folder. Leave all boxes unticked to ask for whatever is missing or outdated.</p>
      {state.error ? <p role="alert" style={{ color: '#9B1C1C' }}>{state.error}</p> : null}
      {state.url ? (
        <div role="status" style={{ background: '#FFF8E5', border: '1px solid #F3C98B', borderRadius: 8, padding: 12, marginTop: 10 }}>
          <p style={{ margin: '0 0 6px', fontSize: 14 }}>Copy this link now. It is shown only once and works until {state.expires}. Nothing has been sent.</p>
          <input readOnly value={state.url} style={{ ...input, width: '100%' }} onFocus={(e) => e.currentTarget.select()} />
          <button type="button" style={{ ...button, marginTop: 6 }} onClick={() => { void navigator.clipboard.writeText(state.url ?? '').then(() => setCopied(true)) }}>{copied ? 'Copied' : 'Copy link'}</button>
        </div>
      ) : null}
    </div>
  )
}

export function RevealTaxId({ payeeId }: { payeeId: string }) {
  const [state, action, pending] = useActionState<RevealState, FormData>(revealPayeeTaxId, {})
  if (state.value) return <span style={{ fontFamily: 'monospace' }}>{state.value} <small style={{ color: '#6B6475' }}>(this view was logged)</small></span>
  return (
    <form action={action} style={{ display: 'inline' }}>
      <input type="hidden" name="payee_id" value={payeeId} />
      <button style={{ ...button, padding: '2px 8px', fontSize: 12 }} disabled={pending}>Reveal</button>
      {state.error ? <span role="alert" style={{ color: '#9B1C1C', fontSize: 12 }}> {state.error}</span> : null}
    </form>
  )
}
