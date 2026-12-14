// Builds payee folders from the check register. A payee exists only when a
// check names it; unknown payees never become a payee row.
import type { CheckRecord, LandlordIndexRow } from './sources'

export type PayeeKind = 'landlord' | 'vendor' | 'contractor' | 'individual' | 'worker' | 'government' | 'other'

/** The self-audit's check categories, mapped one-to-one. Unmapped categories are an error. */
export const CATEGORY_TO_KIND: Record<string, PayeeKind> = {
  'Client rent / deposit (landlord or housing provider)': 'landlord',
  'Wages / bonuses to individuals (paid by check, outside ADP)': 'worker',
  'Events, sponsorships & program purchases': 'vendor',
  'Client assistance paid to an individual payee (purpose in memo)': 'individual',
  'Professional / contract fees': 'contractor',
  'Government fees': 'government',
}

/** Same slug rule as the landlord folders on disk ("A&B Management" -> "a-and-b-management"). */
export function payeeSlug(name: string): string {
  const s = name.toLowerCase().replace(/&/g, ' and ').replace(/'/g, '')
  const slug = s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  if (!slug) throw new Error('Cannot make a folder name from "' + name + '"')
  return slug
}

export type PayeeFolder = {
  slug: string
  displayName: string
  kind: PayeeKind
  sourceCategory: string
  needsReviewNote: string | null
  checkCount: number
  totalCents: number
  totalsByYear: Record<string, number>
  review1099Years: string[]
}

export const FORM_1099_REVIEW_CENTS = 60000

export function buildPayeeFolders(
  checks: CheckRecord[],
  landlordIndex: LandlordIndexRow[],
  reviewNotes: Record<string, string> = {},
): PayeeFolder[] {
  const byName = new Map<string, CheckRecord[]>()
  for (const c of checks) {
    if (c.payeeStatus === 'unknown') continue
    const name = c.payeeName as string
    byName.set(name, [...(byName.get(name) ?? []), c])
  }
  const indexByName = new Map(landlordIndex.map((l) => [l.payeeName, l]))
  const folders: PayeeFolder[] = []
  const slugs = new Set<string>()
  for (const [name, rows] of [...byName.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const categories = new Set(rows.map((r) => r.category ?? ''))
    if (categories.size !== 1) throw new Error('Payee "' + name + '" has checks in more than one category')
    const category = [...categories][0]
    const kind = CATEGORY_TO_KIND[category]
    if (!kind) throw new Error('Payee "' + name + '" has an unmapped category "' + category + '"')
    const idx = indexByName.get(name)
    if (kind === 'landlord' && !idx) throw new Error('Landlord "' + name + '" is missing from the landlord folder index')
    if (kind !== 'landlord' && idx) throw new Error('"' + name + '" is in the landlord index but its checks are not rent')
    const slug = idx ? idx.slug : payeeSlug(name)
    if (idx && idx.slug !== payeeSlug(name)) throw new Error('Folder name mismatch for "' + name + '"')
    if (slugs.has(slug)) throw new Error('Two payees share the folder name "' + slug + '"')
    slugs.add(slug)
    const totalsByYear: Record<string, number> = {}
    for (const r of rows) {
      const y = r.postedOn.slice(0, 4)
      totalsByYear[y] = (totalsByYear[y] ?? 0) + r.amountCents
    }
    const totalCents = rows.reduce((s, r) => s + r.amountCents, 0)
    if (idx && (idx.checkCount !== rows.length || idx.totalCents !== totalCents)) {
      throw new Error('Landlord "' + name + '" totals do not match the folder index')
    }
    const notes = [idx?.notes, reviewNotes[slug]].filter((n): n is string => !!n)
    folders.push({
      slug,
      displayName: name,
      kind,
      sourceCategory: category,
      needsReviewNote: notes.length ? notes.join(' ') : null,
      checkCount: rows.length,
      totalCents,
      totalsByYear,
      review1099Years: Object.keys(totalsByYear).filter((y) => totalsByYear[y] >= FORM_1099_REVIEW_CENTS).sort(),
    })
  }
  const missing = landlordIndex.filter((l) => !folders.some((f) => f.slug === l.slug))
  if (missing.length) throw new Error('Landlord folders with no checks: ' + missing.map((m) => m.slug).join(', '))
  for (const slug of Object.keys(reviewNotes)) {
    if (!slugs.has(slug)) throw new Error('Review note for unknown payee folder "' + slug + '"')
  }
  return folders
}
