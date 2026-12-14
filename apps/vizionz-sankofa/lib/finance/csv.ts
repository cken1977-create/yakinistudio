import Papa from 'papaparse'

export type CsvRow = Record<string, string>

/** Parses CSV text with a header row. Fails loudly on malformed rows. */
export function parseCsv(text: string): CsvRow[] {
  const result = Papa.parse<CsvRow>(text.replace(/^\uFEFF/, ''), {
    header: true,
    skipEmptyLines: true,
    transform: (v) => v.trim(),
  })
  const fatal = result.errors
  if (fatal.length > 0) {
    const e = fatal[0]
    throw new Error('CSV error on row ' + (e.row ?? '?') + ': ' + e.message)
  }
  return result.data
}

/** Throws if any of the named columns is missing from the header. */
export function requireColumns(rows: CsvRow[], columns: string[], source: string): void {
  if (rows.length === 0) throw new Error(source + ' has no rows')
  const have = new Set(Object.keys(rows[0]))
  const missing = columns.filter((c) => !have.has(c))
  if (missing.length > 0) throw new Error(source + ' is missing columns: ' + missing.join(', '))
}
