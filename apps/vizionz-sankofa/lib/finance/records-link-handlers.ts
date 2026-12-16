// The public upload link's request handling, written against small injected
// functions so it can be tested without a database or storage. The API routes
// wire these to the server-only database client.

import { isTokenShape, isLinkDocType, checkLinkFile, parseLinkInfo, linkErrorMessage, MAX_LINK_BODY_BYTES } from './payee-links'

export type LinkRpc = (fn: string, args: Record<string, unknown>) => Promise<Record<string, unknown> | null>
export type StoreFile = (path: string, bytes: Uint8Array, mime: string) => Promise<boolean>
export type Sha256Hex = (bytes: Uint8Array) => string
export type HandlerResult = { status: number; body: Record<string, unknown> }

const invalid = (): HandlerResult => ({ status: 404, body: { ok: false, message: linkErrorMessage('invalid') } })

function fromRpc(res: Record<string, unknown> | null, okBody: Record<string, unknown> = { ok: true }): HandlerResult {
  if (!res) return { status: 503, body: { ok: false, message: 'The service is busy. Please try again in a few minutes.' } }
  if (res.ok === true) return { status: 200, body: okBody }
  const code = typeof res.error === 'string' ? res.error : undefined
  const status = code === 'invalid' ? 404 : code === 'rate_limited' ? 429 : 400
  return { status, body: { ok: false, message: linkErrorMessage(code, typeof res.message === 'string' ? res.message : undefined) } }
}

export async function handleView(rpc: LinkRpc, token: unknown, ipHash: string): Promise<HandlerResult> {
  if (!isTokenShape(token)) return invalid()
  const res = await rpc('vs_fin_link_view', { p_token: token, p_ip: ipHash })
  if (res?.ok !== true) return fromRpc(res)
  const { ok: _ok, ...view } = res
  return { status: 200, body: { ok: true, ...view } }
}

export async function handleInfo(rpc: LinkRpc, token: unknown, raw: unknown, ipHash: string): Promise<HandlerResult> {
  if (!isTokenShape(token)) return invalid()
  const { info, errors } = parseLinkInfo(raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {})
  if (errors.length) return { status: 400, body: { ok: false, message: errors.join('. ') + '.' } }
  return fromRpc(await rpc('vs_fin_link_submit_info', { p_token: token, p_ip: ipHash, p_info: info }))
}

export type UploadInput = { token: unknown; docType: unknown; fileName: string; declaredType: string; bytes: Uint8Array; contentLength: number | null }

export async function handleUpload(rpc: LinkRpc, store: StoreFile, sha256: Sha256Hex, input: UploadInput, ipHash: string): Promise<HandlerResult> {
  if (input.contentLength !== null && input.contentLength > MAX_LINK_BODY_BYTES) {
    return { status: 413, body: { ok: false, message: 'Files must be 10 MB or smaller.' } }
  }
  if (!isTokenShape(input.token)) return invalid()
  if (!isLinkDocType(input.docType)) return { status: 400, body: { ok: false, message: 'Choose what the document is.' } }
  const file = checkLinkFile(input.declaredType, input.bytes)
  if (!file.ok) return { status: 400, body: { ok: false, message: file.message } }
  const start = await rpc('vs_fin_link_start_upload', {
    p_token: input.token, p_ip: ipHash, p_doc_type: input.docType, p_file_name: input.fileName.slice(0, 200),
    p_mime: file.mime, p_size: input.bytes.length, p_sha256: sha256(input.bytes),
  })
  if (start?.ok !== true || typeof start.path !== 'string' || typeof start.upload_id !== 'string') return fromRpc(start)
  const stored = await store(start.path, input.bytes, file.mime)
  if (!stored) return { status: 502, body: { ok: false, message: 'The file could not be saved. Please try again.' } }
  return fromRpc(await rpc('vs_fin_link_finish_upload', { p_token: input.token, p_ip: ipHash, p_upload_id: start.upload_id }))
}
