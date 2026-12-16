// Public records link (landlords and vendors). POST only; the token comes in
// the body, never the address, so it stays out of request logs.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { handleView } from '@/lib/finance/records-link-handlers'
import { ipHash, json, linkRpc, readJson } from '@/lib/finance/records-link-server'

export async function POST(request: Request) {
  const body = await readJson(request)
  const r = await handleView(linkRpc, body?.token, ipHash(request.headers))
  return json(r.status, r.body)
}
