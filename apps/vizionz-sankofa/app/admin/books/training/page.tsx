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
      <p style={{ fontSize: 15 }}>
        Work through each step on the real screens, then tick it. These are the live books: approve only real entries you have checked.
        The <Link href="/admin/books/guide">guide</Link> explains the why behind each step.
      </p>
      <TrainingChecklist modules={TRAINING} />
    </BooksShell>
  )
}
