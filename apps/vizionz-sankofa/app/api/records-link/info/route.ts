// Public records link (landlords and vendors). POST only; the token comes in
// the body, never the address, so it stays out of request logs.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { handleInfo } from '@/lib/finance/records-link-handlers'
import { ipHash, json, linkRpc, readJson } from '@/lib/finance/records-link-server'

export async function POST(request: Request) {
  const body = await readJson(request)
  if (!body) return json(400, { ok: false, message: 'That could not be read. Please try again.' })
  const r = await handleInfo(linkRpc, body.token, body.info, ipHash(request.headers))
  return json(r.status, r.body)
}
