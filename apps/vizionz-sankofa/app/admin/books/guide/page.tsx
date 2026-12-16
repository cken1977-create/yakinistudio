// /admin/books/guide · the Books admin guide (who does what, weekly, monthly,
// year-end). Content lives in lib/finance/guide.ts.

import Link from 'next/link'
import { GUIDE_SECTIONS } from '@/lib/finance/guide'
import { loadFinanceContext } from '../_data'
import { BooksShell, NoFinanceAccess, box } from '../_ui'

export const dynamic = 'force-dynamic'

export default async function GuidePage() {
  const { role } = await loadFinanceContext()
  const shell = { title: 'Books guide', trail: [{ label: 'Books', href: '/admin/books' }, { label: 'Guide' }], role }
  if (!role) return <BooksShell {...shell}><NoFinanceAccess /></BooksShell>
  return (
    <BooksShell {...shell}>
      <p style={{ fontSize: 15 }}>How the books run, step by step. For practice on the real screens, use the <Link href="/admin/books/training">training</Link>.</p>
      <nav style={{ ...box, display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 14 }}>
        {GUIDE_SECTIONS.map((s) => <a key={s.id} href={'#' + s.id}>{s.title}</a>)}
      </nav>
      {GUIDE_SECTIONS.map((s) => (
        <section key={s.id} id={s.id} style={box}>
          <h2 style={{ fontSize: 20, marginTop: 0, marginBottom: 4 }}>{s.title}</h2>
          <p style={{ fontSize: 13, color: '#6B6475', marginTop: 0 }}>{s.who}</p>
          <ul style={{ paddingLeft: 20 }}>{s.body.map((b) => <li key={b} style={{ marginBottom: 6, fontSize: 15 }}>{b}</li>)}</ul>
          <p style={{ fontSize: 14, marginBottom: 0 }}>{s.links.map((l, i) => <span key={l.href}>{i ? ' · ' : ''}<Link href={l.href}>{l.label}</Link></span>)}</p>
        </section>
      ))}
    </BooksShell>
  )
}
