// Money helpers for the books. All amounts are whole cents (integers) so
// totals never drift the way floating-point dollars do.

const MONEY_RE = /^\(?-?\$?\s*\d{1,3}(?:,?\d{3})*(?:\.\d{1,2})?\)?$|^\(?-?\$?\s*\.\d{1,2}\)?$/

/** "1,234.56", "-176.21", "$40", "(12.00)" -> cents. Empty -> null. Anything else throws. */
export function toCents(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null
  const s = raw.trim()
  if (s === '') return null
  if (!MONEY_RE.test(s)) throw new Error('Not a money amount: "' + raw + '"')
  const negative = s.startsWith('-') || s.startsWith('(') || s.includes('(-')
  const digits = s.replace(/[()$,\s-]/g, '')
  const [whole, frac = ''] = digits.split('.')
  const cents = Number(whole || '0') * 100 + Number((frac + '00').slice(0, 2))
  if (!Number.isSafeInteger(cents)) throw new Error('Amount too large: "' + raw + '"')
  return negative ? -cents : cents
}

/** Like toCents but an empty value is an error. */
export function requireCents(raw: string | null | undefined, label: string): number {
  const c = toCents(raw)
  if (c === null) throw new Error(label + ' is empty')
  return c
}

/** 4841657 -> "$48,416.57" (negative -> "-$12.00"). */
export function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  const dollars = Math.floor(abs / 100).toLocaleString('en-US')
  return sign + '$' + dollars + '.' + String(abs % 100).padStart(2, '0')
}

/** Last 4 digits of an account label like "…1234", "*5678" or "000012345678". */
export function last4(label: string): string {
  const digits = label.replace(/\D/g, '')
  if (digits.length < 4) throw new Error('No account number in "' + label + '"')
  return digits.slice(-4)
}
