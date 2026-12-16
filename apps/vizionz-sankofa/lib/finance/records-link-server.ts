// Server-only wiring for the public records link: hashed client address,
// capped body reading, and the database/storage functions the handlers use.
// Imports the server-only database client: never import from a client component.

import { createHash, createHmac } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { clientIp } from './payee-links'
import type { LinkRpc, StoreFile } from './records-link-handlers'

export const LINK_BUCKET = 'vs-finance'

/** Keyed hash of the caller's address (64 hex). The raw address is never stored. */
export function ipHash(headers: Headers): string {
  const key = process.env.RECORDS_LINK_IP_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || 'vs-records-link'
  return createHmac('sha256', key).update('vs-link-ip:' + (clientIp(headers) || 'unknown')).digest('hex')
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export const linkRpc: LinkRpc = async (fn, args) => {
  const { data, error } = await createAdminClient().rpc(fn, args)
  if (error || !data || typeof data !== 'object') return null
  return data as Record<string, unknown>
}

export const storeLinkFile: StoreFile = async (path, bytes, mime) => {
  const { error } = await createAdminClient().storage.from(LINK_BUCKET).upload(path, bytes, { contentType: mime, upsert: false })
  return !error
}

/** Reads at most max bytes of the body; returns null when it is bigger (so a huge upload is never buffered). */
export async function readCapped(request: Request, max: number): Promise<Uint8Array | null> {
  const reader = request.body?.getReader()
  if (!reader) return new Uint8Array(0)
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > max) { await reader.cancel().catch(() => {}); return null }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let o = 0
  for (const c of chunks) { out.set(c, o); o += c.length }
  return out
}

export const LINK_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store, max-age=0',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
}

export function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...LINK_HEADERS } })
}

/** Small JSON body only (the view and details calls). */
export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const buf = await readCapped(request, 16 * 1024)
  if (!buf) return null
  try {
    const v = JSON.parse(new TextDecoder().decode(buf))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null
  } catch { return null }
}
