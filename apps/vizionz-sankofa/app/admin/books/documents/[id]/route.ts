// Opens a finance document (W-9, lease, check image…) through a one-minute
// private link. The row is read as the signed-in person, so only people with
// finance access get a link.

import { requireOperatorOrEmployee } from '@/lib/supabase/auth'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'
const UUID = /^[0-9a-f-]{36}$/i

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireOperatorOrEmployee()
  const { id } = await params
  if (!UUID.test(id)) return new Response('Not found', { status: 404 })
  const supabase = await createClient()
  const { data } = await supabase.from('vs_fin_documents').select('storage_bucket, storage_path, file_name').eq('id', id).maybeSingle()
  if (!data) return new Response('Not found', { status: 404 })
  const { data: signed } = await supabase.storage.from(data.storage_bucket as string).createSignedUrl(data.storage_path as string, 60)
  if (!signed?.signedUrl) return new Response('Not available', { status: 404 })
  return new Response(null, { status: 302, headers: { Location: signed.signedUrl, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } })
}
