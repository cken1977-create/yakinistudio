// Public records link (landlords and vendors). POST only; the token comes in
// the body, never the address, so it stays out of request logs.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { handleUpload } from '@/lib/finance/records-link-handlers'
import { MAX_LINK_BODY_BYTES } from '@/lib/finance/payee-links'
import { ipHash, json, linkRpc, readCapped, sha256Hex, storeLinkFile } from '@/lib/finance/records-link-server'

export async function POST(request: Request) {
  const tooBig = json(413, { ok: false, message: 'Files must be 10 MB or smaller.' })
  const len = Number(request.headers.get('content-length'))
  if (Number.isFinite(len) && len > MAX_LINK_BODY_BYTES) return tooBig
  const type = request.headers.get('content-type') ?? ''
  if (!type.startsWith('multipart/form-data')) return json(400, { ok: false, message: 'Send the file with the form.' })
  const raw = await readCapped(request, MAX_LINK_BODY_BYTES)
  if (!raw) return tooBig
  let form: FormData
  try {
    form = await new Response(raw as BodyInit, { headers: { 'content-type': type } }).formData()
  } catch {
    return json(400, { ok: false, message: 'That could not be read. Please try again.' })
  }
  const file = form.get('file')
  if (!(file instanceof Blob)) return json(400, { ok: false, message: 'Choose a file to send.' })
  const bytes = new Uint8Array(await file.arrayBuffer())
  const r = await handleUpload(linkRpc, storeLinkFile, sha256Hex, {
    token: form.get('token'),
    docType: form.get('doc_type'),
    fileName: file instanceof File ? file.name : 'upload',
    declaredType: file.type,
    bytes,
    contentLength: raw.length,
  }, ipHash(request.headers))
  return json(r.status, r.body)
}
