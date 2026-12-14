// Tiny SQL text helpers for generated, ready-to-paste load files.

export type SqlValue = string | number | boolean | null

/** A safe SQL literal. Strings are single-quoted with quotes doubled. */
export function lit(v: SqlValue): string {
  if (v === null) return 'NULL'
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v)) throw new Error('Only whole numbers are written to SQL (got ' + v + ')')
    return String(v)
  }
  if (v.includes('\u0000')) throw new Error('Text contains a NUL character')
  return "'" + v.replace(/'/g, "''") + "'"
}

/** Multi-row VALUES lists, chunked so no single statement is huge. */
export function valuesChunks(rows: SqlValue[][], chunkSize = 200): string[] {
  const out: string[] = []
  for (let i = 0; i < rows.length; i += chunkSize) {
    out.push(rows.slice(i, i + chunkSize).map((r) => '  (' + r.map(lit).join(', ') + ')').join(',\n'))
  }
  return out
}

/** Stops the file with a clear message if the accounting migrations have not run yet. */
export const REQUIRE_MIGRATIONS = [
  'DO $guard$',
  'BEGIN',
  "  IF to_regclass('public.vs_fin_checks') IS NULL OR to_regclass('public.vs_fin_documents') IS NULL THEN",
  "    RAISE EXCEPTION 'Run the two accounting migrations (20261214000100 and 20261214000200) first';",
  '  END IF;',
  'END $guard$;',
].join('\n')
