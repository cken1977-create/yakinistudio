// /admin/assistant · type or say what happened;  the record,
// and nothing is saved until the person confirms it.

import Link from 'next/link'
import { requireOperatorOrEmployee } from '@/lib/supabase/auth'
import { AssistantClient } from './AssistantClient'

export const dynamic = 'force-dynamic'

export default async function AssistantPage() {
  await requireOperatorOrEmployee()
  return (
    <div style={{ padding: '8px 0 40px' }}>
      <p style={{ fontSize: 14 }}><Link href="/admin">← Admin home</Link></p>
      <h1 style={{ fontSize: 30, fontWeight: 600, margin: '8px 0 4px', fontFamily: '"DM Serif Display", Georgia, serif' }}>Ask Kupenda</h1>
      <p style={{ fontSize: 16, color: '#4A4453' }}>
        Hi, I&apos;m Kupenda. Say or type what happened and I draft the record in the right part of the admin. You check it, change anything that is wrong, and press Confirm. Nothing is saved before that.
      </p>
      <AssistantClient />
    </div>
  )
}
