import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  isTokenShape, linkUrl, tokenFromHash, sniffFileType, checkLinkFile, clientIp, parseLinkInfo,
  linkErrorMessage, maskTaxId, csvCell, build1099Csv, MAX_LINK_FILE_BYTES, type Tracker1099Row,
} from '../payee-links'
import { handleView, handleInfo, handleUpload, type LinkRpc } from '../records-link-handlers'
import { isPrivateAnalyticsUrl } from '../../site/analytics-privacy'

const TOKEN = 'A'.repeat(20) + '-_' + 'b9'.repeat(10) + 'z' // 43 chars
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0])
const headers = (h: Record<string, string>) => ({ get: (k: string) => h[k.toLowerCase()] ?? null })

test('link tokens: exactly 43 base64url characters', () => {
  assert.equal(TOKEN.length, 43)
  assert.equal(isTokenShape(TOKEN), true)
  assert.equal(isTokenShape(TOKEN.slice(1)), false)
  assert.equal(isTokenShape(TOKEN + 'x'), false)
  assert.equal(isTokenShape(TOKEN.slice(1) + '='), false)
  assert.equal(isTokenShape(TOKEN.slice(1) + '/'), false)
  assert.equal(isTokenShape("' OR 1=1 --" + 'a'.repeat(32)), false)
  assert.equal(isTokenShape(undefined), false)
  assert.equal(isTokenShape(12), false)
})

test('the link puts the token in the fragment, never the path or query', () => {
  const url = linkUrl('https://example.org/', TOKEN)
  assert.equal(url, 'https://example.org/records-update#' + TOKEN)
  const u = new URL(url)
  assert.equal(u.pathname, '/records-update')
  assert.equal(u.search, '')
  assert.equal(tokenFromHash(u.hash), TOKEN)
  assert.equal(tokenFromHash('#short'), null)
  assert.equal(tokenFromHash(''), null)
  assert.equal(tokenFromHash(null), null)
})

test('file type comes from the first bytes, not the name', () => {
  assert.equal(sniffFileType(PDF), 'application/pdf')
  assert.equal(sniffFileType(PNG), 'image/png')
  assert.equal(sniffFileType(JPG), 'image/jpeg')
  assert.equal(sniffFileType(new TextEncoder().encode('<html><script>')), null)
  assert.equal(sniffFileType(new TextEncoder().encode('MZ\x90\x00')), null)
  assert.equal(sniffFileType(new Uint8Array([0x25, 0x50, 0x44])), null)
})

test('landlord files: type must be real, agree with the browser, and fit the size cap', () => {
  assert.deepEqual(checkLinkFile('application/pdf', PDF), { ok: true, mime: 'application/pdf' })
  assert.deepEqual(checkLinkFile('image/jpg', JPG), { ok: true, mime: 'image/jpeg' })
  assert.deepEqual(checkLinkFile('', PNG), { ok: true, mime: 'image/png' })
  assert.deepEqual(checkLinkFile('application/octet-stream', PDF), { ok: true, mime: 'application/pdf' })
  // a PNG that claims to be a PDF, and an HTML page that claims to be a PDF
  assert.equal(checkLinkFile('application/pdf', PNG).ok, false)
  assert.equal(checkLinkFile('application/pdf', new TextEncoder().encode('<html>')).ok, false)
  assert.equal(checkLinkFile('text/html', PDF).ok, false)
  assert.equal(checkLinkFile('application/pdf', new Uint8Array(0)).ok, false)
  const big = new Uint8Array(MAX_LINK_FILE_BYTES + 1); big.set(PDF)
  const r = checkLinkFile('application/pdf', big)
  assert.equal(r.ok, false)
  if (!r.ok) assert.match(r.message, /10 MB/)
  const max = new Uint8Array(MAX_LINK_FILE_BYTES); max.set(PDF)
  assert.equal(checkLinkFile('application/pdf', max).ok, true)
})

test('client address: first forwarded address, else real-ip, capped', () => {
  assert.equal(clientIp(headers({ 'x-forwarded-for': ' 203.0.113.9 , 10.0.0.1' })), '203.0.113.9')
  assert.equal(clientIp(headers({ 'x-real-ip': '198.51.100.4' })), '198.51.100.4')
  assert.equal(clientIp(headers({})), '')
  assert.equal(clientIp(headers({ 'x-forwarded-for': 'x'.repeat(500) })).length, 100)
})

test('details form: validates, normalizes, and never sends blanks', () => {
  const ok = parseLinkInfo({ email: ' Owner@Example.ORG ', phone: '(505) 555-0100', state: 'nm', postal_code: '87102', city: '', tax_id: '12-3456789', tax_id_type: 'ein' })
  assert.deepEqual(ok.errors, [])
  assert.deepEqual(ok.info, { email: 'owner@example.org', phone: '(505) 555-0100', state: 'NM', postal_code: '87102', tax_id: '123456789', tax_id_type: 'ein' })
  assert.ok(!('city' in ok.info))
  assert.deepEqual(parseLinkInfo({ email: 'nope' }).errors, ['Check the email address'])
  assert.deepEqual(parseLinkInfo({ phone: '555' }).errors, ['Check the phone number'])
  assert.deepEqual(parseLinkInfo({ state: 'New Mexico' }).errors, ['Use the 2-letter state code, like NM'])
  assert.deepEqual(parseLinkInfo({ postal_code: '871' }).errors, ['Check the ZIP code'])
  assert.deepEqual(parseLinkInfo({ city: 'a\u0000b' }).errors, ['Check the city'])
  assert.deepEqual(parseLinkInfo({ legal_name: 'x'.repeat(201) }).errors, ['Check the legal name'])
  assert.deepEqual(parseLinkInfo({ tax_id: '1234' , tax_id_type: 'ein' }).errors, ['A tax ID has 9 digits'])
  assert.deepEqual(parseLinkInfo({ tax_id: '111111111', tax_id_type: 'ssn' }).errors, ['A tax ID has 9 digits'])
  assert.deepEqual(parseLinkInfo({ tax_id: '123456789' }).errors, ['Choose EIN, SSN or ITIN'])
  assert.deepEqual(parseLinkInfo({ is_admin: true, payee_id: 'x' }).errors, ['Fill in at least one field'])
  assert.deepEqual(parseLinkInfo({}).info, {})
})

test('error wording never tells a stranger whether a link existed', () => {
  assert.equal(linkErrorMessage('invalid'), linkErrorMessage(undefined))
  assert.match(linkErrorMessage('invalid'), /not valid or has expired/)
  assert.match(linkErrorMessage('rate_limited'), /wait 15 minutes/)
  assert.equal(linkErrorMessage('bad_file', 'Send a PDF, JPEG or PNG file'), 'Send a PDF, JPEG or PNG file')
  assert.match(linkErrorMessage('bad_input', 'x'.repeat(300)), /could not be saved/)
})

test('tax IDs are only ever shown masked', () => {
  assert.equal(maskTaxId('6789'), '***-**-6789')
  assert.equal(maskTaxId(null), '')
  assert.equal(maskTaxId('123456789'), '')
})

test('1099 CSV: masked TIN, money in dollars, formulas neutralized', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"')
  assert.equal(csvCell('+1'), '"\'+1"')
  assert.equal(csvCell('@SUM'), '"\'@SUM"')
  assert.equal(csvCell(null), '""')
  const row: Tracker1099Row = {
    display_name: '=cmd|calc', legal_name: 'Fake Landlord A LLC', payee_kind: 'landlord', form_1099_type: 'misc', w9_status: 'approved',
    tax_id_type: 'ein', tax_id_masked: '***-**-6789', tax_id_on_file: true, address_complete: true,
    total_cents: 70000, card_cents: 0, reportable_cents: 70000, threshold_cents: 60000, over_threshold: true, over_600: true, open_items: ['agreement:missing'],
  }
  const csv = build1099Csv(2024, [row])
  const lines = csv.trim().split('\r\n')
  assert.equal(lines.length, 2)
  assert.match(lines[0], /Tax ID \(masked\)/)
  assert.match(lines[1], /"'=cmd\|calc"/)
  assert.match(lines[1], /"700\.00"/)
  assert.match(lines[1], /"\*\*\*-\*\*-6789"/)
  assert.match(lines[1], /"agreement:missing"/)
  assert.doesNotMatch(csv, /\d{9}/)
})

test('analytics skip the private link page only', () => {
  assert.equal(isPrivateAnalyticsUrl('https://site.example/records-update#' + TOKEN), true)
  assert.equal(isPrivateAnalyticsUrl('/records-update'), true)
  assert.equal(isPrivateAnalyticsUrl('/records-update/x'), true)
  assert.equal(isPrivateAnalyticsUrl('/records-updates'), false)
  assert.equal(isPrivateAnalyticsUrl('https://site.example/programs'), false)
})

// ─── request handling ────────────────────────────────────────────────────────

function fakeRpc(replies: Record<string, Record<string, unknown> | null>) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const rpc: LinkRpc = async (fn, args) => { calls.push({ fn, args }); return fn in replies ? replies[fn] : null }
  return { rpc, calls }
}

test('a malformed token never reaches the database', async () => {
  const { rpc, calls } = fakeRpc({})
  const v = await handleView(rpc, 'abc', 'h')
  assert.equal(v.status, 404)
  assert.equal(v.body.message, linkErrorMessage('invalid'))
  assert.equal((await handleInfo(rpc, null, { email: 'a@b.co' }, 'h')).status, 404)
  const u = await handleUpload(rpc, async () => true, () => 'x', { token: 'abc', docType: 'w9', fileName: 'a.pdf', declaredType: 'application/pdf', bytes: PDF, contentLength: 100 }, 'h')
  assert.equal(u.status, 404)
  assert.equal(calls.length, 0)
})

test('view: passes the hashed address and returns only the view', async () => {
  const { rpc, calls } = fakeRpc({ vs_fin_link_view: { ok: true, name: 'Fake A', items: [] } })
  const v = await handleView(rpc, TOKEN, 'iphash')
  assert.equal(v.status, 200)
  assert.deepEqual(v.body, { ok: true, name: 'Fake A', items: [] })
  assert.deepEqual(calls, [{ fn: 'vs_fin_link_view', args: { p_token: TOKEN, p_ip: 'iphash' } }])
  const bad = await handleView(fakeRpc({ vs_fin_link_view: { ok: false, error: 'invalid' } }).rpc, TOKEN, 'h')
  assert.equal(bad.status, 404)
  const slow = await handleView(fakeRpc({ vs_fin_link_view: { ok: false, error: 'rate_limited' } }).rpc, TOKEN, 'h')
  assert.equal(slow.status, 429)
  const down = await handleView(fakeRpc({}).rpc, TOKEN, 'h')
  assert.equal(down.status, 503)
})

test('details: bad input is refused before the database; good input is sent cleaned', async () => {
  const a = fakeRpc({ vs_fin_link_submit_info: { ok: true } })
  assert.equal((await handleInfo(a.rpc, TOKEN, { email: 'bad' }, 'h')).status, 400)
  assert.equal(a.calls.length, 0)
  const r = await handleInfo(a.rpc, TOKEN, { email: 'A@B.co', payee_id: 'other' }, 'h')
  assert.equal(r.status, 200)
  assert.deepEqual(a.calls[0].args, { p_token: TOKEN, p_ip: 'h', p_info: { email: 'a@b.co' } })
})

test('upload: oversize, wrong type and unknown document kinds never reach the database or storage', async () => {
  const { rpc, calls } = fakeRpc({})
  let stored = 0
  const store = async () => { stored++; return true }
  const base = { token: TOKEN, docType: 'w9', fileName: 'w9.pdf', declaredType: 'application/pdf', bytes: PDF, contentLength: 100 }
  assert.equal((await handleUpload(rpc, store, () => 'x', { ...base, contentLength: 20 * 1024 * 1024 }, 'h')).status, 413)
  assert.equal((await handleUpload(rpc, store, () => 'x', { ...base, bytes: PNG }, 'h')).status, 400)
  assert.equal((await handleUpload(rpc, store, () => 'x', { ...base, bytes: new TextEncoder().encode('<svg onload=alert(1)>'), declaredType: 'image/svg+xml' }, 'h')).status, 400)
  assert.equal((await handleUpload(rpc, store, () => 'x', { ...base, docType: 'bank_statement' }, 'h')).status, 400)
  const big = new Uint8Array(MAX_LINK_FILE_BYTES + 1); big.set(PDF)
  assert.equal((await handleUpload(rpc, store, () => 'x', { ...base, bytes: big, contentLength: null }, 'h')).status, 400)
  assert.equal(calls.length, 0)
  assert.equal(stored, 0)
})

test('upload: stores at the path the database chose, then finishes; a failed store does not finish', async () => {
  const replies = { vs_fin_link_start_upload: { ok: true, upload_id: 'u1', path: 'payees/p/link-abc.pdf' }, vs_fin_link_finish_upload: { ok: true } }
  const a = fakeRpc(replies)
  const paths: string[] = []
  const r = await handleUpload(a.rpc, async (p, b, m) => { paths.push(p + '|' + b.length + '|' + m); return true }, () => 'f'.repeat(64),
    { token: TOKEN, docType: 'lease', fileName: '../../lease.pdf', declaredType: '', bytes: PDF, contentLength: 500 }, 'h')
  assert.equal(r.status, 200)
  assert.deepEqual(paths, ['payees/p/link-abc.pdf|8|application/pdf'])
  assert.deepEqual(a.calls.map((c) => c.fn), ['vs_fin_link_start_upload', 'vs_fin_link_finish_upload'])
  assert.equal(a.calls[0].args.p_mime, 'application/pdf')
  assert.equal(a.calls[0].args.p_size, 8)
  assert.equal(a.calls[0].args.p_sha256, 'f'.repeat(64))
  assert.deepEqual(a.calls[1].args, { p_token: TOKEN, p_ip: 'h', p_upload_id: 'u1' })

  const b = fakeRpc(replies)
  const f = await handleUpload(b.rpc, async () => false, () => 'f'.repeat(64), { token: TOKEN, docType: 'w9', fileName: 'w.pdf', declaredType: '', bytes: PDF, contentLength: 1 }, 'h')
  assert.equal(f.status, 502)
  assert.deepEqual(b.calls.map((c) => c.fn), ['vs_fin_link_start_upload'])

  const c = fakeRpc({ vs_fin_link_start_upload: { ok: false, error: 'limit_reached', message: 'This link has reached its upload limit' } })
  let stored = 0
  const l = await handleUpload(c.rpc, async () => { stored++; return true }, () => 'x', { token: TOKEN, docType: 'w9', fileName: 'w.pdf', declaredType: '', bytes: PDF, contentLength: 1 }, 'h')
  assert.equal(l.status, 400)
  assert.equal(l.body.message, 'This link has reached its upload limit')
  assert.equal(stored, 0)
})
