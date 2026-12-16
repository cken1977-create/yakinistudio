// Reads the summary box of scanned (OCR) bank statements:
//   Beginning Balance 1/01/25 288.68
//   Deposits / Misc Credits 2 4,166.71
//   Withdrawals / Misc Debits 27 4,253.68
//   ** Ending Balance 1/31/25 201.71 **
// Any value the scan did not capture stays empty (null). Nothing is inferred
// from the month before or after.
import type { StatementTotals } from './sources'

/** "4,166.71" -> 416671, "327,12" (comma read instead of a point) -> 32712. */
export function ocrAmountToCents(raw: string): number | null {
  const s = raw.trim()
  let normalized: string
  if (/^\d{1,3}(,\d{3})*\.\d{2}$/.test(s) || /^\d+\.\d{2}$/.test(s)) normalized = s.replace(/,/g, '')
  else if (/^\d+,\d{2}$/.test(s)) normalized = s.replace(',', '.')
  else return null
  const [w, f] = normalized.split('.')
  return Number(w) * 100 + Number(f)
}

const AMOUNT = '(\\d[\\d,]*[.,]\\d{2})'
const BEGIN_RE = new RegExp('^Beginning Balance\\s+(\\d{1,2})/(\\d{1,2})/(\\d{2})\\b(?:.*?\\s' + AMOUNT + ')?\\s*$')
const END_RE = new RegExp('^\\**\\s*Ending Balance\\s+(\\d{1,2})/(\\d{1,2})/(\\d{2})\\b(?:.*?\\s' + AMOUNT + ')?\\s*\\**\\s*$')
const CREDITS_RE = new RegExp('^Deposits / Misc Credits\\b\\s*(\\S+)?(?:\\s+' + AMOUNT + ')?\\s*$')
const DEBITS_RE = new RegExp('^Withdrawals / Misc Debits\\b\\s*(\\S+)?(?:\\s+' + AMOUNT + ')?\\s*$')

function count(raw: string | undefined): number | null {
  return raw && /^\d+$/.test(raw) ? Number(raw) : null
}
function amount(raw: string | undefined): number | null {
  return raw ? ocrAmountToCents(raw) : null
}

export function parseOcrStatementSummaries(text: string, accountLast4: string): StatementTotals[] {
  const out: StatementTotals[] = []
  let cur: StatementTotals | null = null
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    const b = BEGIN_RE.exec(line)
    if (b) {
      const month = Number(b[1])
      if (month < 1 || month > 12) continue
      cur = {
        accountLast4,
        periodMonth: '20' + b[3] + '-' + String(month).padStart(2, '0') + '-01',
        beginningCents: amount(b[4]),
        creditsCents: null,
        debitsCents: null,
        creditsCount: null,
        debitsCount: null,
        endingCents: null,
        note: 'Read by OCR from a scanned statement; check against the bank original.',
      }
      if (out.some((s) => s.periodMonth === cur!.periodMonth)) {
        throw new Error('Statement for ' + cur.periodMonth + ' appears twice in the scans')
      }
      out.push(cur)
      continue
    }
    if (!cur) continue
    const c = CREDITS_RE.exec(line)
    if (c && cur.creditsCents === null && cur.creditsCount === null) {
      cur.creditsCount = count(c[1])
      cur.creditsCents = amount(c[2])
      continue
    }
    const d = DEBITS_RE.exec(line)
    if (d && cur.debitsCents === null && cur.debitsCount === null) {
      cur.debitsCount = count(d[1])
      cur.debitsCents = amount(d[2])
      continue
    }
    const e = END_RE.exec(line)
    if (e && cur.endingCents === null) {
      cur.endingCents = amount(e[4])
      cur = null
    }
  }
  return out
}

/** True when beginning + credits - debits = ending (null if anything is missing). */
export function statementTies(s: StatementTotals): boolean | null {
  if (s.beginningCents === null || s.creditsCents === null || s.debitsCents === null || s.endingCents === null) return null
  return s.beginningCents + s.creditsCents - s.debitsCents === s.endingCents
}
