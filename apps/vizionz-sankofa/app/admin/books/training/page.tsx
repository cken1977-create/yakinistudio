// /admin/books/training · hands-on training on the real screens. Practice
// steps only read or act on everyday work; month and year close are explained,
// never practiced.

import Link from 'next/link'
import { TRAINING } from '@/lib/finance/guide'
import { loadFinanceContext } from '../_data'
import { BooksShell, NoFinanceAccess } from '../_ui'
import { TrainingChecklist } from './Checklist'

export const dynamic = 'force-dynamic'

export default async function TrainingPage() {
  const { role } = await loadFinanceContext()
  const shell = { title: 'Books training', trail: [{ label: 'Books', href: '/admin/books' }, { label: 'Training' }], role }
  if (!role) return <BooksShell {...shell}><NoFinanceAccess /></BooksShell>
  return (
    <BooksShell {...shell}>
      <p style={{ fontSize: 15, background: '#FFF8E1', border: '1px solid #F1D27A', borderRadius: 12, padding: 16 }}>
        New to Books? Start with the <Link href="/admin/books/practice">practice lessons</Link>: the same screens with made-up sample data,
        and a guide that shows what to click. Nothing you do there changes the real books.
      </p>
      <p style={{ fontSize: 15 }}>
        Work through each step on the real screens, then tick it. These are the live books: approve only real entries you have checked.
        The <Link href="/admin/books/guide">guide</Link> explains the why behind each step.
      </p>
      <TrainingChecklist modules={TRAINING} />
    </BooksShell>
  )
}
