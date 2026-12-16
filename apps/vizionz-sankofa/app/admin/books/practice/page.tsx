// /admin/books/practice · hands-on lessons on a practice copy of Books.
// Made-up sample data only; nothing here reads or writes the real books, so
// any signed-in staff member can practice before they get a finance role.

import type { Metadata } from 'next'
import { AdminCrumbs } from '@/components/admin/nav/AdminCrumbs'
import { BooksPractice } from './Practice'

export const metadata: Metadata = { title: 'Books practice', robots: { index: false, follow: false } }

export default function BooksPracticePage() {
  return (
    <div>
      <AdminCrumbs trail={[{ label: 'Books', href: '/admin/books' }, { label: 'Practice' }]} fallbackHref="/admin/books" fallbackLabel="Books" />
      <BooksPractice />
    </div>
  )
}
