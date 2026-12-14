// Small building blocks for the Books screens.

import Link from 'next/link'
import type { ReactNode } from 'react'
import { AdminCrumbs, type Crumb } from '@/components/admin/nav/AdminCrumbs'
import { ROLE_LABELS, type FinanceRole } from '@/lib/finance/ledger'

export const box: React.CSSProperties = {
  background: '#fff', border: '1px solid #E7E2EE', borderRadius: 12, padding: 20, marginBottom: 20,
}
export const th: React.CSSProperties = {
  textAlign: 'left', fontSize: 12, color: '#6B6475', fontWeight: 600, padding: '6px 8px', borderBottom: '1px solid #E7E2EE',
}
export const td: React.CSSProperties = { padding: '6px 8px', borderBottom: '1px solid #F2EFF6', fontSize: 14 }
export const num: React.CSSProperties = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }
export const input: React.CSSProperties = {
  border: '1px solid #D6D0DF', borderRadius: 8, padding: '6px 8px', fontSize: 14, width: '100%', boxSizing: 'border-box',
}
export const button: React.CSSProperties = {
  background: '#5B2C8F', color: '#fff', border: 0, borderRadius: 8, padding: '8px 14px', fontSize: 14, cursor: 'pointer',
}
export const quietButton: React.CSSProperties = { ...button, background: '#fff', color: '#5B2C8F', border: '1px solid #5B2C8F' }
export const dangerButton: React.CSSProperties = { ...button, background: '#9B1C1C' }

export function BooksShell({ title, trail, role, msg, error, children }: {
  title: string; trail: Crumb[]; role: FinanceRole | null; msg?: string; error?: string; children: ReactNode
}) {
  return (
    <div>
      <AdminCrumbs trail={trail} fallbackHref="/admin" fallbackLabel="Operations" />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 16, flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: 30, fontWeight: 600, margin: '8px 0 4px', fontFamily: '"DM Serif Display", Georgia, serif' }}>{title}</h1>
        <span style={{ fontSize: 13, color: '#6B6475' }}>Your finance role: <strong>{role ? ROLE_LABELS[role] : 'none'}</strong></span>
      </div>
      <nav style={{ display: 'flex', gap: 16, fontSize: 14, margin: '8px 0 20px', flexWrap: 'wrap' }}>
        <Link href="/admin/books">Overview</Link>
        <Link href="/admin/books/entries/new">New entry</Link>
        <Link href="/admin/books/periods">Months</Link>
        <Link href="/admin/books/trial-balance">Trial balance</Link>
      </nav>
      {msg ? <p role="status" style={{ ...box, background: '#EEF8F0', borderColor: '#B7DFC0' }}>{msg}</p> : null}
      {error ? <p role="alert" style={{ ...box, background: '#FDEEEE', borderColor: '#F2C1C1' }}>{error}</p> : null}
      {children}
    </div>
  )
}

export function NoFinanceAccess() {
  return (
    <div style={box}>
      <p style={{ margin: 0 }}>You do not have access to the books. A finance admin can add you with a finance role.</p>
    </div>
  )
}
