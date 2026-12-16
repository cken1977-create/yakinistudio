// A tiny ZIP writer (stored, no compression) for the CPA packet: text files
// only, built in memory. Enough for CSVs; no outside package needed.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export type ZipEntry = { name: string; content: string | Uint8Array }

/** File names: letters, digits, dot, dash, underscore and one level of folders. */
export function isSafeZipName(name: string): boolean {
  return /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)?$/.test(name) && !name.split('/').some((p) => p === '..' || p === '.')
}

function dosDateTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | Math.floor(d.getUTCSeconds() / 2),
    date: ((d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate(),
  }
}

export function buildZip(entries: ZipEntry[], when: Date = new Date()): Uint8Array {
  const enc = new TextEncoder()
  const names = new Set<string>()
  const { time, date } = dosDateTime(when)
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0
  for (const e of entries) {
    if (!isSafeZipName(e.name)) throw new Error('Unsafe file name in packet: ' + e.name)
    if (names.has(e.name)) throw new Error('Duplicate file name in packet: ' + e.name)
    names.add(e.name)
    const name = enc.encode(e.name)
    const data = typeof e.content === 'string' ? enc.encode(e.content) : e.content
    const crc = crc32(data)
    const local = new Uint8Array(30 + name.length + data.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(8, 0, true)
    lv.setUint16(10, time, true); lv.setUint16(12, date, true); lv.setUint32(14, crc, true)
    lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true); lv.setUint16(26, name.length, true); lv.setUint16(28, 0, true)
    local.set(name, 30); local.set(data, 30 + name.length)
    const central = new Uint8Array(46 + name.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true); cv.setUint16(12, time, true); cv.setUint16(14, date, true); cv.setUint32(16, crc, true)
    cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true); cv.setUint16(28, name.length, true)
    cv.setUint32(42, offset, true)
    central.set(name, 46)
    locals.push(local); centrals.push(central)
    offset += local.length
  }
  const cdSize = centrals.reduce((n, c) => n + c.length, 0)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true)
  ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true)
  const out = new Uint8Array(offset + cdSize + 22)
  let o = 0
  for (const p of [...locals, ...centrals, end]) { out.set(p, o); o += p.length }
  return out
}

/** Reads back a stored ZIP (used by tests to prove the packet opens). */
export function readZip(bytes: Uint8Array): { name: string; content: string; crcOk: boolean }[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let e = bytes.length - 22
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--
  if (e < 0) throw new Error('Not a zip')
  const count = v.getUint16(e + 10, true)
  let p = v.getUint32(e + 16, true)
  const dec = new TextDecoder()
  const out: { name: string; content: string; crcOk: boolean }[] = []
  for (let i = 0; i < count; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Bad central directory')
    const crc = v.getUint32(p + 16, true)
    const size = v.getUint32(p + 20, true)
    const nl = v.getUint16(p + 28, true)
    const xl = v.getUint16(p + 30, true)
    const cl = v.getUint16(p + 32, true)
    const lo = v.getUint32(p + 42, true)
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nl))
    const lnl = v.getUint16(lo + 26, true)
    const lxl = v.getUint16(lo + 28, true)
    const data = bytes.subarray(lo + 30 + lnl + lxl, lo + 30 + lnl + lxl + size)
    out.push({ name, content: dec.decode(data), crcOk: crc32(data) === crc })
    p += 46 + nl + xl + cl
  }
  return out
}
