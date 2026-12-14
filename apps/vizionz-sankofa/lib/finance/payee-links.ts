// Landlord / vendor folders and the secure upload link: shared rules.
// Pure functions only (no server or browser APIs) so they can be unit-tested
// and used on both sides. The database checks everything again.

export type LinkItem = 'w9' | 'agreement' | 'contact' | 'tax_id'
export type NeedState = 'missing' | 'outdated' | 'pending_review'
export type LinkDocType = 'w9' | 'lease' | 'payment_agreement'
export type LinkFileType = 'application/pdf' | 'image/jpeg' | 'image/png'

export const LINK_ITEMS: { value: LinkItem; label: string }[] = [
  { value: 'w9', label: 'W-9' },
  { value: 'agreement', label: 'Lease or payment agreement' },
  { value: 'contact', label: 'Contact details' },
  { value: 'tax_id', label: 'Tax ID number' },
]
export const LINK_DOC_LABELS: Record<LinkDocType, string> = {
  w9: 'W-9 form',
  lease: 'Lease',
  payment_agreement: 'Payment agreement',
}
export const NEED_LABELS: Record<NeedState, string> = {
  missing: 'Needed',
  outdated: 'Needs updating',
  pending_review: 'Received, being reviewed',
}

export const MAX_LINK_FILE_BYTES = 10 * 1024 * 1024
/** Multipart overhead allowance on top of the file itself. */
export const MAX_LINK_BODY_BYTES = MAX_LINK_FILE_BYTES + 64 * 1024
export const LINK_DAYS_DEFAULT = 14
export const LINK_DAYS_MAX = 30

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/
/** A link token is 32 random bytes, base64url without padding (43 characters). */
export function isTokenShape(token: unknown): token is string {
  return typeof token === 'string' && TOKEN_RE.test(token)
}

/** The landlord's link. The token rides in the fragment (#), which browsers never send to the server or in referrers. */
export function linkUrl(origin: string, token: string): string {
  return origin.replace(/\/+$/, '') + '/records-update#' + token
}

/** Reads the token from a location hash like "#abc". Anything else is ignored. */
export function tokenFromHash(hash: string | null | undefined): string | null {
  const t = (hash ?? '').replace(/^#/, '')
  return isTokenShape(t) ? t : null
}

/** What kind of file this really is, from its first bytes (never from its name or the browser's claim). */
export function sniffFileType(bytes: Uint8Array): LinkFileType | null {
  const b = bytes
  if (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return 'application/pdf'
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
      && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png'
  return null
}

/** Checks a landlord's file: real type must be PDF/JPEG/PNG, agree with what the browser said, and be 1 byte to 10 MB. */
export function checkLinkFile(declaredType: string, bytes: Uint8Array): { ok: true; mime: LinkFileType } | { ok: false; message: string } {
  if (bytes.length === 0) return { ok: false, message: 'The file is empty.' }
  if (bytes.length > MAX_LINK_FILE_BYTES) return { ok: false, message: 'Files must be 10 MB or smaller.' }
  const real = sniffFileType(bytes)
  if (!real) return { ok: false, message: 'Send a PDF, JPEG or PNG file.' }
  const declared = (declaredType || '').toLowerCase()
  const said = declared === 'image/jpg' ? 'image/jpeg' : declared
  if (said && said !== 'application/octet-stream' && said !== real) {
    return { ok: false, message: 'The file does not match its type. Send a PDF, JPEG or PNG file.' }
  }
  return { ok: true, mime: real }
}

export function isLinkDocType(v: unknown): v is LinkDocType {
  return v === 'w9' || v === 'lease' || v === 'payment_agreement'
}

/** First address in X-Forwarded-For (set by the hosting proxy), else X-Real-IP. */
export function clientIp(headers: { get(name: string): string | null }): string {
  const fwd = headers.get('x-forwarded-for')
  const first = fwd ? fwd.split(',')[0].trim() : ''
  return (first || headers.get('x-real-ip') || '').trim().slice(0, 100)
}

export type LinkInfo = {
  legal_name?: string; contact_name?: string; email?: string; phone?: string
  address_line1?: string; address_line2?: string; city?: string; state?: string; postal_code?: string
  tax_id?: string; tax_id_type?: 'ein' | 'ssn' | 'itin'
}
const INFO_FIELDS = ['legal_name', 'contact_name', 'email', 'phone', 'address_line1', 'address_line2', 'city', 'state', 'postal_code'] as const

/** Validates the landlord's details form. Blank fields are left out (blank never erases what is on file). */
export function parseLinkInfo(raw: Record<string, unknown>): { info: LinkInfo; errors: string[] } {
  const info: LinkInfo = {}
  const errors: string[] = []
  const str = (k: string) => (typeof raw[k] === 'string' ? (raw[k] as string).trim() : '')
  for (const f of INFO_FIELDS) {
    const v = str(f)
    if (!v) continue
    // eslint-disable-next-line no-control-regex
    if (v.length > 200 || /[\u0000-\u001f\u007f]/.test(v)) { errors.push('Check the ' + f.replace(/_/g, ' ')); continue }
    if (f === 'email' && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v)) { errors.push('Check the email address'); continue }
    if (f === 'phone') {
      const d = v.replace(/\D/g, '')
      if (d.length < 10 || d.length > 15) { errors.push('Check the phone number'); continue }
    }
    if (f === 'state' && !/^[A-Za-z]{2}$/.test(v)) { errors.push('Use the 2-letter state code, like NM'); continue }
    if (f === 'postal_code' && !/^\d{5}(-\d{4})?$/.test(v)) { errors.push('Check the ZIP code'); continue }
    info[f] = f === 'state' ? v.toUpperCase() : f === 'email' ? v.toLowerCase() : v
  }
  const tax = str('tax_id').replace(/\D/g, '')
  const type = str('tax_id_type')
  if (tax || str('tax_id')) {
    if (tax.length !== 9 || /^(\d)\1{8}$/.test(tax)) errors.push('A tax ID has 9 digits')
    else if (type !== 'ein' && type !== 'ssn' && type !== 'itin') errors.push('Choose EIN, SSN or ITIN')
    else { info.tax_id = tax; info.tax_id_type = type }
  }
  if (errors.length === 0 && Object.keys(info).length === 0) errors.push('Fill in at least one field')
  return { info, errors }
}

/** Plain words for the landlord. Never says whether a link existed, expired or was turned off. */
export function linkErrorMessage(code: string | undefined, message?: string): string {
  if (code === 'rate_limited') return 'Too many tries. Please wait 15 minutes and try again.'
  if (code === 'invalid' || !code) return 'This link is not valid or has expired. Please ask Vizionz Sankofa staff for a new link.'
  if (message && message.length < 200) return message
  return 'That could not be saved. Please check it and try again.'
}

export function maskTaxId(last4: string | null | undefined): string {
  return last4 && /^\d{4}$/.test(last4) ? '***-**-' + last4 : ''
}

// ─── 1099 export ──────────────────────────────────────────────────────────────

export type Tracker1099Row = {
  display_name: string; legal_name: string | null; payee_kind: string; form_1099_type: string; w9_status: string
  tax_id_type: string | null; tax_id_masked: string | null; tax_id_on_file: boolean; address_complete: boolean
  total_cents: number; card_cents: number; reportable_cents: number; threshold_cents: number
  over_threshold: boolean; over_600: boolean; open_items: string[]
}

/** One CSV cell: quoted, and a leading = + - @ is neutralized so spreadsheets never run it as a formula. */
export function csvCell(v: string | number | boolean | null | undefined): string {
  let s = v === null || v === undefined ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s
  return '"' + s.replace(/"/g, '""') + '"'
}

const dollars = (c: number) => (Number(c) / 100).toFixed(2)

/** Year-end 1099 worksheet for the CPA. Tax IDs are masked; full numbers are revealed one at a time in the app (logged). */
export function build1099Csv(year: number, rows: Tracker1099Row[]): string {
  const head = ['Tax year', 'Payee', 'Legal name', 'Kind', 'Form (W-9 decides; CPA confirms)', 'Paid in year', 'Paid by card (not counted)',
    'Counted toward 1099', 'Threshold', 'Over threshold', 'Over $600', 'W-9', 'Tax ID type', 'Tax ID (masked)', 'Address complete', 'Open items']
  const lines = [head.map(csvCell).join(',')]
  for (const r of rows) {
    lines.push([year, r.display_name, r.legal_name ?? '', r.payee_kind, r.form_1099_type, dollars(r.total_cents), dollars(r.card_cents),
      dollars(r.reportable_cents), dollars(r.threshold_cents), r.over_threshold ? 'yes' : 'no', r.over_600 ? 'yes' : 'no', r.w9_status,
      r.tax_id_type ?? '', r.tax_id_masked ?? '', r.address_complete ? 'yes' : 'no', r.open_items.join('; ')].map(csvCell).join(','))
  }
  return lines.join('\r\n') + '\r\n'
}
