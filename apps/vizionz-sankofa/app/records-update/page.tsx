// Public page a landlord or vendor opens from their private link.
// The link's key is in the address fragment (#...), read in the browser only.
import type { Metadata } from 'next'
import { RecordsUpdateClient } from './RecordsUpdateClient'

export const metadata: Metadata = {
  title: 'Update your records · Vizionz Sankofa',
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: 'no-referrer',
}

export default function RecordsUpdatePage() {
  return <RecordsUpdateClient />
}
