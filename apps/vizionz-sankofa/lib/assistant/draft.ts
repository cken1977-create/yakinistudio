// VIZIONZ SANKOFA · Admin assistant · draft shapes and rules (pure, no I/O)
//
// Khadijah or Carly type or say what happened. The AI returns one draft in one
// of these shapes. Nothing here writes to the database: these helpers only
// check a draft, find what is missing or unclear, and turn it into plain
// words for the person to confirm. Saving happens later, only after they
// press Confirm, and only through the app's existing server actions.

export const RECORD_KINDS = [
  'books_entry',
  'bill',
  'payee',
  'client_contact',
  'new_client',
  'task',
  'office_contact',
  'organization',
  'timeline_note',
  'library_document',
  // Kupenda additions (Dec 16, 2026)
  'program_update',
  'cohort',
  'enrollment',
  'service',
  'assessment',
  'participant_document',
  'donor',
  'gift',
  'hr_job_description',
  'hr_onboarding',
  'coalition_checkin',
  'obr_evidence',
] as const
export type RecordKind = (typeof RECORD_KINDS)[number]

export const KIND_LABELS: Record<RecordKind, string> = {
  books_entry: 'Books: money in or out',
  bill: 'Books: a bill to pay later',
  payee: 'Books: a landlord or vendor folder',
  client_contact: 'Client case note or contact',
  new_client: 'New client',
  task: 'My Day: a task or reminder',
  office_contact: 'Contacts: a person',
  organization: 'Funders & Partners: an organization',
  timeline_note: 'Timeline note on a contact, organization, grant or donor',
  library_document: 'Document Library: a file',
  program_update: 'Programs: update a program description',
  cohort: 'Cohorts: a new cohort',
  enrollment: 'Enrollment: a client joins a cohort',
  service: 'Service delivered to a client',
  assessment: 'Six-area readiness assessment for a client',
  participant_document: 'Client document',
  donor: 'Donors: a new donor',
  gift: 'Donors: a gift received',
  hr_job_description: 'Staff records: a job description',
  hr_onboarding: 'Staff records: a new hire and their role',
  coalition_checkin: 'Coalition: a partner check-in',
  obr_evidence: 'OBR: a readiness checklist item',
}

export const KIND_LINKS: Record<RecordKind, string> = {
  books_entry: '/admin/books',
  bill: '/admin/books/bills',
  payee: '/admin/books/payees',
  client_contact: '/admin/participants',
  new_client: '/admin/participants',
  task: '/admin/my-day',
  office_contact: '/admin/contacts',
  organization: '/admin/organizations',
  timeline_note: '/admin/my-day',
  library_document: '/admin/documents',
  program_update: '/admin/programs',
  cohort: '/admin/cohorts',
  enrollment: '/admin/cohorts',
  service: '/admin/participants',
  assessment: '/admin/participants',
  participant_document: '/admin/participants',
  donor: '/admin/donors',
  gift: '/admin/donors',
  hr_job_description: '/admin/hr',
  hr_onboarding: '/admin/hr',
  coalition_checkin: '/admin/coalition',
  obr_evidence: '/admin/obr',
}

export type BooksLine = {
  account: string // account code or name as the AI proposed it
  fund: string
  debit: string // dollars, "250.00"
  credit: string
  expense_class: string // program | management | fundraising | ''
  budget_line: string
  note: string
}

export type DraftFields = Record<string, string> & { lines?: never }

export type AssistantDraft = {
  kind: RecordKind | 'unclear'
  fields: Record<string, string>
  lines: BooksLine[]
  /** A short question to ask when something is missing or unclear. */
  question: string
  /** Things the AI was not sure about, shown as warnings. */
  unsure: string[]
  /** Set when the person asked a question instead of describing a record. */
  intent?: 'question'
}

export type Named = { id: string; name: string }

export type Lists = {
  accounts: { id: string; code: string; name: string; account_type: string }[]
  funds: Named[]
  budgetLines: { id: string; label: string; fund_id: string }[]
  payees: Named[]
  participants: Named[]
  contacts: Named[]
  organizations: Named[]
  grants: Named[]
  donors: Named[]
  programs: Named[]
  cohorts: Named[]
  serviceTypes: Named[]
  jobDescriptions: Named[]
  handbooks: Named[]
}

export const CONTACT_METHODS = ['in_person', 'phone', 'text', 'email', 'video', 'home_visit', 'court', 'group_session', 'referral'] as const
export const CONTACT_KINDS = ['partner', 'agency', 'funder', 'donor', 'vendor', 'volunteer', 'other'] as const
export const ORG_KINDS = ['partner', 'funder', 'both', 'agency'] as const
export const ORG_TYPES = ['federal', 'state', 'county', 'city', 'foundation', 'corporate', 'coalition', 'nonprofit', 'united_way', 'faith_based', 'other'] as const
export const PAYEE_KINDS = ['landlord', 'vendor', 'contractor', 'individual', 'worker', 'government', 'other'] as const
export const PRIORITIES = ['low', 'normal', 'high'] as const
export const TIMELINE_KINDS = ['call', 'email', 'meeting', 'note'] as const
export const TIMELINE_SUBJECTS = ['contact', 'organization', 'grant', 'donor'] as const
export const DOC_CATEGORIES = ['grant_application', 'grant_award', 'budget', 'bank_statement', 'financial_report', 'tax_form', 'board_minutes', 'mou', 'contract', 'program_documentation', 'policy', 'correspondence', 'other'] as const
export const REFERRAL_SOURCES = ['self', 'walk_in', 'family', 'community_org', 'social_services', 'refugee_agency', 'acs', 'court', 'parole_probation', 'school', 'other_program', 'event', 'social_media', 'hmis', 'other'] as const
export const COUNTIES = ['bernalillo', 'lea', 'other'] as const
export const COHORT_STATUSES = ['planned', 'recruiting', 'active', 'completed', 'cancelled'] as const
export const ENROLLMENT_STATUSES = ['enrolled', 'active', 'completed', 'withdrew', 'transferred'] as const
export const SERVICE_OUTCOMES = ['completed', 'partial', 'no_show', 'cancelled', 'in_progress'] as const
export const ASSESSMENT_INTERVALS = ['baseline', '3_month', '6_month', '12_month', 'exit', 'follow_up'] as const
/** Draft field -> the six readiness areas, scored 1 (crisis) to 5 (thriving). */
export const ASSESSMENT_AREAS = [
  ['housing', 'Housing'], ['family', 'Family'], ['employment', 'Employment'],
  ['mental_wellness', 'Mental Wellness'], ['substance_recovery', 'Substance/Recovery'], ['social_support', 'Social Support'],
] as const
export const CLIENT_DOC_CATEGORIES = ['id', 'lease', 'court', 'intake', 'consent', 'medical', 'financial', 'education', 'employment', 'benefits', 'other'] as const
export const DONOR_TYPES = ['individual', 'family', 'foundation', 'corporation', 'anonymous'] as const
export const GIFT_METHODS = ['cash', 'check', 'card', 'ach', 'in_kind', 'stock', 'grant', 'other'] as const
export const ACCESS_ROLES = ['executive', 'operator', 'case_manager', 'leadership_readonly'] as const
export const CHECKIN_METHODS = ['in_person', 'phone', 'video', 'email', 'meeting', 'event', 'other'] as const
export const OBR_ITEMS = [
  ['bylaws', 'Bylaws or operating agreement'], ['org_chart', 'Organizational chart'], ['audit', 'Most recent audit'],
  ['policy_manual', 'Policy manual'], ['strategic_plan', 'Strategic plan'], ['board_minutes', 'Board minutes'], ['budget', 'Operating budget'],
] as const
export const OBR_STATUSES = ['missing', 'on_file', 'verified'] as const
const PROGRAM_FIELDS = [
  ['public_description', 'Description'], ['who_we_serve', 'Who it serves'], ['eligibility_criteria', 'Eligibility'], ['duration_description', 'Length'],
] as const

const DATE = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isKind(v: unknown): v is RecordKind {
  return typeof v === 'string' && (RECORD_KINDS as readonly string[]).includes(v)
}

export function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

/** Dollar text to cents, or null when it is not a positive amount. */
export function moneyToCents(raw: string): number | null {
  const cleaned = (raw ?? '').replace(/[$,\s]/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null
  const cents = Math.round(Number(cleaned) * 100)
  return cents > 0 ? cents : null
}

export function centsToDollars(cents: number): string {
  return (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
}

export type Match =
  | { status: 'one'; id: string; name: string }
  | { status: 'many'; options: Named[] }
  | { status: 'none' }

/**
 * Finds a record by the name the person said. An exact id (chosen from a
 * follow-up list) wins. Otherwise exact name, then "starts with", then
 * "contains". More than one hit is reported as many, never guessed.
 */
export function matchNamed(query: string, list: Named[]): Match {
  const q = (query ?? '').trim()
  if (!q) return { status: 'none' }
  if (UUID.test(q)) {
    const byId = list.find((x) => x.id.toLowerCase() === q.toLowerCase())
    return byId ? { status: 'one', id: byId.id, name: byId.name } : { status: 'none' }
  }
  const nq = norm(q)
  if (!nq) return { status: 'none' }
  const exact = list.filter((x) => norm(x.name) === nq)
  if (exact.length === 1) return { status: 'one', ...exact[0] }
  if (exact.length > 1) return { status: 'many', options: exact }
  const words = nq.split(' ')
  const allWords = list.filter((x) => {
    const nx = norm(x.name)
    return words.every((w) => nx.split(' ').some((xw) => xw.startsWith(w)))
  })
  if (allWords.length === 1) return { status: 'one', ...allWords[0] }
  if (allWords.length > 1) return { status: 'many', options: allWords.slice(0, 8) }
  return { status: 'none' }
}

export function matchAccount(query: string, accounts: Lists['accounts']): Match {
  const q = (query ?? '').trim()
  if (!q) return { status: 'none' }
  if (UUID.test(q)) {
    const a = accounts.find((x) => x.id === q)
    return a ? { status: 'one', id: a.id, name: a.code + ' · ' + a.name } : { status: 'none' }
  }
  const code = /^(\d{4}(?:-\d{4})?)/.exec(q)?.[1]
  const named = accounts.map((a) => ({ id: a.id, name: a.code + ' · ' + a.name }))
  if (code) {
    const hits = accounts.filter((a) => a.code === code)
    if (hits.length === 1) return { status: 'one', id: hits[0].id, name: hits[0].code + ' · ' + hits[0].name }
    if (hits.length > 1) return { status: 'many', options: hits.map((a) => ({ id: a.id, name: a.code + ' · ' + a.name })) }
  }
  return matchNamed(q.replace(/^\d{4}(-\d{4})?\s*·?\s*/, '') || q, accounts.map((a) => ({ id: a.id, name: a.name }))).status === 'none'
    ? matchNamed(q, named)
    : matchNamed(q.replace(/^\d{4}(-\d{4})?\s*·?\s*/, '') || q, accounts.map((a) => ({ id: a.id, name: a.name })))
}

export type ResolvedLine = {
  account_id: string; account_label: string
  fund_id: string; fund_label: string
  debit_cents: number; credit_cents: number
  functional_class: string
  budget_line_id: string; budget_label: string
  note: string
}

export type Resolved = {
  kind: RecordKind
  /** ids the save step needs, keyed by field */
  ids: Record<string, string>
  lines: ResolvedLine[]
}

export type CheckResult =
  | { status: 'ready'; draft: AssistantDraft; resolved: Resolved; summary: string[] }
  | { status: 'question'; draft: AssistantDraft; question: string; options: Named[]; field: string }
  | { status: 'unsupported'; message: string }

function f(d: AssistantDraft, k: string): string {
  const v = d.fields[k]
  return typeof v === 'string' ? v.trim() : ''
}

function ask(draft: AssistantDraft, field: string, question: string, options: Named[] = []): CheckResult {
  return { status: 'question', draft, question, options, field }
}

function needMatch(
  draft: AssistantDraft, field: string, list: Named[], what: string, ids: Record<string, string>,
  opts: { required: boolean; missingQuestion?: string },
): CheckResult | null {
  const q = f(draft, field)
  if (!q) {
    if (!opts.required) return null
    return ask(draft, field, opts.missingQuestion ?? 'Which ' + what + ' is this for?')
  }
  const m = matchNamed(q, list)
  if (m.status === 'one') {
    ids[field] = m.id
    draft.fields[field + '_label'] = m.name
    return null
  }
  if (m.status === 'many') return ask(draft, field, 'More than one ' + what + ' matches "' + q + '". Which one?', m.options)
  return ask(draft, field, 'I could not find a ' + what + ' called "' + q + '". Which ' + what + ' did you mean?')
}

function oneOf(value: string, allowed: readonly string[], fallback = ''): string {
  const v = norm(value).replace(/ /g, '_')
  return allowed.includes(v) ? v : fallback
}

function resolveBooksLines(draft: AssistantDraft, lists: Lists, forBill: boolean): { lines: ResolvedLine[]; problem: CheckResult | null } {
  const out: ResolvedLine[] = []
  const lines = Array.isArray(draft.lines) ? draft.lines : []
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const n = i + 1
    const acct = matchAccount(l.account ?? '', lists.accounts)
    if (acct.status !== 'one') {
      return { lines: out, problem: ask(draft, 'line_account_' + i,
        acct.status === 'many' ? 'Line ' + n + ': more than one account matches "' + l.account + '". Which one?'
          : 'Line ' + n + ': which account should this go to?' + (l.account ? ' I could not match "' + l.account + '".' : ''),
        acct.status === 'many' ? acct.options : lists.accounts.map((a) => ({ id: a.id, name: a.code + ' · ' + a.name }))) }
    }
    const fund = matchNamed(l.fund ?? '', lists.funds)
    if (fund.status !== 'one') {
      return { lines: out, problem: ask(draft, 'line_fund_' + i,
        fund.status === 'many' ? 'Line ' + n + ': more than one fund matches "' + l.fund + '". Which fund or program?'
          : 'Line ' + n + ': which fund or program does this belong to?' + (l.fund ? ' I could not match "' + l.fund + '".' : ''),
        fund.status === 'many' ? fund.options : lists.funds) }
    }
    const debit = (l.debit ?? '').trim() ? moneyToCents(l.debit) : 0
    const credit = (l.credit ?? '').trim() ? moneyToCents(l.credit) : 0
    if (debit === null || credit === null || (!forBill && (debit > 0) === (credit > 0))) {
      return { lines: out, problem: ask(draft, 'line_amount_' + i, 'Line ' + n + ': what is the amount?') }
    }
    let budgetId = ''
    let budgetLabel = ''
    if ((l.budget_line ?? '').trim()) {
      const opts = lists.budgetLines.filter((b) => b.fund_id === fund.id).map((b) => ({ id: b.id, name: b.label }))
      const b = matchNamed(l.budget_line, opts.length ? opts : lists.budgetLines.map((x) => ({ id: x.id, name: x.label })))
      if (b.status === 'one') { budgetId = b.id; budgetLabel = b.name }
      else {
        return { lines: out, problem: ask(draft, 'line_budget_' + i, 'Line ' + n + ': which grant budget line?',
          b.status === 'many' ? b.options : opts) }
      }
    }
    const acctType = lists.accounts.find((a) => a.id === acct.id)?.account_type ?? ''
    let cls = oneOf(l.expense_class ?? '', ['program', 'management', 'fundraising'])
    if (acctType === 'expense' && !cls) {
      return { lines: out, problem: ask(draft, 'line_class_' + i, 'Line ' + n + ': is this a program, management, or fundraising cost?',
        [{ id: 'program', name: 'program' }, { id: 'management', name: 'management' }, { id: 'fundraising', name: 'fundraising' }]) }
    }
    if (acctType !== 'expense') cls = ''
    out.push({
      account_id: acct.id, account_label: acct.name, fund_id: fund.id, fund_label: fund.name,
      debit_cents: forBill ? (debit || credit || 0) : debit, credit_cents: forBill ? 0 : credit,
      functional_class: cls, budget_line_id: budgetId, budget_label: budgetLabel, note: (l.note ?? '').trim().slice(0, 300),
    })
  }
  return { lines: out, problem: null }
}

/** Checks a draft against the lists the signed-in person can see. */
export function checkDraft(input: AssistantDraft, lists: Lists): CheckResult {
  const draft: AssistantDraft = {
    kind: input.kind,
    fields: { ...(input.fields ?? {}) },
    lines: Array.isArray(input.lines) ? input.lines.map((l) => ({ ...l })) : [],
    question: input.question ?? '',
    unsure: Array.isArray(input.unsure) ? input.unsure.filter((s) => typeof s === 'string').slice(0, 6) : [],
  }
  if (draft.kind === 'unclear' || !isKind(draft.kind)) {
    return ask(draft, 'kind', draft.question || 'I am not sure where this belongs. Is it money in or out, a client note, a task, a contact, or a document?',
      RECORD_KINDS.map((k) => ({ id: k, name: KIND_LABELS[k] })))
  }
  const ids: Record<string, string> = {}
  const summary: string[] = []
  const kind = draft.kind

  if (kind === 'books_entry') {
    if (!DATE.test(f(draft, 'date'))) return ask(draft, 'date', 'What date was this?')
    if (!f(draft, 'memo')) return ask(draft, 'memo', 'In a few words, what was this payment or deposit for?')
    if (draft.lines.length < 2) return ask(draft, 'lines', draft.question || 'What was the amount, and was it money paid out or money received?')
    const r = resolveBooksLines(draft, lists, false)
    if (r.problem) return r.problem
    const debits = r.lines.reduce((s, l) => s + l.debit_cents, 0)
    const credits = r.lines.reduce((s, l) => s + l.credit_cents, 0)
    if (debits !== credits) draft.unsure.push('The two sides do not add up yet (' + centsToDollars(debits) + ' and ' + centsToDollars(credits) + '). It can be saved as a draft, but it must balance before it is submitted.')
    if (f(draft, 'payee')) {
      const p = matchNamed(f(draft, 'payee'), lists.payees)
      if (p.status === 'one') draft.fields.payee_note = 'Known landlord or vendor: ' + p.name
      else draft.fields.payee_note = 'Not matched to a landlord or vendor folder: ' + f(draft, 'payee')
    }
    summary.push('Books draft entry dated ' + f(draft, 'date'))
    summary.push('Memo: ' + f(draft, 'memo'))
    if (f(draft, 'payee')) summary.push('Paid to / received from: ' + f(draft, 'payee'))
    if (f(draft, 'payment_method')) summary.push('Paid by: ' + f(draft, 'payment_method'))
    if (f(draft, 'check_number')) summary.push('Check number: ' + f(draft, 'check_number'))
    for (const l of r.lines) {
      summary.push((l.debit_cents ? 'Debit ' + centsToDollars(l.debit_cents) : 'Credit ' + centsToDollars(l.credit_cents)) +
        ' · ' + l.account_label + ' · ' + l.fund_label + (l.functional_class ? ' · ' + l.functional_class : '') +
        (l.budget_label ? ' · ' + l.budget_label : ''))
    }
    summary.push('Saves as a draft only. It still goes through the normal submit and approval.')
    return { status: 'ready', draft, resolved: { kind, ids, lines: r.lines }, summary }
  }

  if (kind === 'bill') {
    const p = needMatch(draft, 'payee', lists.payees, 'landlord or vendor', ids, { required: true, missingQuestion: 'Who is the bill from?' })
    if (p) return p
    if (!DATE.test(f(draft, 'date'))) return ask(draft, 'date', 'What is the date on the bill?')
    if (!f(draft, 'description')) return ask(draft, 'description', 'What is the bill for?')
    const amount = moneyToCents(f(draft, 'amount'))
    if (!amount) return ask(draft, 'amount', 'How much is the bill?')
    if (draft.lines.length < 1) return ask(draft, 'lines', 'Which account and fund should this bill go to?')
    const r = resolveBooksLines(draft, lists, true)
    if (r.problem) return r.problem
    const total = r.lines.reduce((s, l) => s + l.debit_cents, 0)
    if (total !== amount) draft.unsure.push('The bill lines add up to ' + centsToDollars(total) + ' but the bill is ' + centsToDollars(amount) + '.')
    summary.push('Draft bill from ' + draft.fields.payee_label + ' for ' + centsToDollars(amount) + ', dated ' + f(draft, 'date'))
    summary.push('For: ' + f(draft, 'description'))
    if (f(draft, 'due_date')) summary.push('Due: ' + f(draft, 'due_date'))
    for (const l of r.lines) summary.push(centsToDollars(l.debit_cents) + ' · ' + l.account_label + ' · ' + l.fund_label)
    summary.push('Saves as a draft bill only.')
    if (total !== amount) return ask(draft, 'lines', 'The bill lines add up to ' + centsToDollars(total) + ' but the bill is ' + centsToDollars(amount) + '. Which is right?')
    return { status: 'ready', draft, resolved: { kind, ids, lines: r.lines }, summary }
  }

  if (kind === 'payee') {
    if (!f(draft, 'name')) return ask(draft, 'name', 'What is the landlord or vendor called?')
    const existing = matchNamed(f(draft, 'name'), lists.payees)
    if (existing.status === 'one') draft.unsure.push('A folder called "' + existing.name + '" already exists.')
    const k = oneOf(f(draft, 'payee_kind'), PAYEE_KINDS)
    if (!k) return ask(draft, 'payee_kind', 'Is ' + f(draft, 'name') + ' a landlord, vendor, contractor, or something else?',
      PAYEE_KINDS.map((x) => ({ id: x, name: x })))
    draft.fields.payee_kind = k
    summary.push('New landlord or vendor folder: ' + f(draft, 'name') + ' (' + k + ')')
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  if (kind === 'client_contact') {
    const p = needMatch(draft, 'client', lists.participants, 'client', ids, { required: true, missingQuestion: 'Which client is this about?' })
    if (p) return p
    if (!f(draft, 'content')) return ask(draft, 'content', 'What should the note say?')
    const m = oneOf(f(draft, 'contact_method'), CONTACT_METHODS)
    if (!m) return ask(draft, 'contact_method', 'How was the contact made: in person, phone, text, email, video, home visit, court, group session, or referral?',
      CONTACT_METHODS.map((x) => ({ id: x, name: x.replace(/_/g, ' ') })))
    draft.fields.contact_method = m
    summary.push('Case note for ' + draft.fields.client_label + ' (' + m.replace(/_/g, ' ') + ')')
    summary.push('Note: ' + f(draft, 'content'))
    if (f(draft, 'next_action')) summary.push('Next step: ' + f(draft, 'next_action') + (f(draft, 'next_action_due') ? ' by ' + f(draft, 'next_action_due') : ''))
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  if (kind === 'new_client') {
    if (!f(draft, 'first_name') || !f(draft, 'last_name')) return ask(draft, 'first_name', 'What is the new client\'s first and last name?')
    summary.push('New client: ' + f(draft, 'first_name') + ' ' + f(draft, 'last_name'))
    for (const [k, label] of [['date_of_birth', 'Date of birth'], ['phone_primary', 'Phone'], ['email', 'Email'], ['service_county', 'County'], ['referral_source', 'Referred by'], ['intake_notes', 'Notes']] as const) {
      if (f(draft, k)) summary.push(label + ': ' + f(draft, k))
    }
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  if (kind === 'task') {
    if (!f(draft, 'title')) return ask(draft, 'title', 'What is the task?')
    draft.fields.priority = oneOf(f(draft, 'priority'), PRIORITIES, 'normal')
    summary.push('Task: ' + f(draft, 'title'))
    if (f(draft, 'due_on')) summary.push('Due: ' + f(draft, 'due_on'))
    summary.push('Priority: ' + draft.fields.priority)
    if (f(draft, 'notes')) summary.push('Notes: ' + f(draft, 'notes'))
    summary.push('Assigned to you.')
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  if (kind === 'office_contact') {
    if (!f(draft, 'name')) return ask(draft, 'name', 'What is the person\'s name?')
    const k = oneOf(f(draft, 'contact_kind'), CONTACT_KINDS)
    if (!k) return ask(draft, 'contact_kind', 'What kind of contact is ' + f(draft, 'name') + ': partner, agency, funder, donor, vendor, volunteer, or other?',
      CONTACT_KINDS.map((x) => ({ id: x, name: x })))
    draft.fields.contact_kind = k
    summary.push('New contact: ' + f(draft, 'name') + ' (' + k + ')')
    for (const [key, label] of [['organization', 'Organization'], ['email', 'Email'], ['phone', 'Phone'], ['title', 'Title'], ['notes', 'Notes']] as const) {
      if (f(draft, key)) summary.push(label + ': ' + f(draft, key))
    }
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  if (kind === 'organization') {
    if (!f(draft, 'name')) return ask(draft, 'name', 'What is the organization called?')
    const k = oneOf(f(draft, 'relationship_kind'), ORG_KINDS)
    if (!k) return ask(draft, 'relationship_kind', 'Is ' + f(draft, 'name') + ' a partner, a funder, both, or an agency?', ORG_KINDS.map((x) => ({ id: x, name: x })))
    draft.fields.relationship_kind = k
    draft.fields.type = oneOf(f(draft, 'type'), ORG_TYPES, 'other')
    summary.push('New organization: ' + f(draft, 'name') + ' (' + k + ', ' + draft.fields.type.replace(/_/g, ' ') + ')')
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  if (kind === 'timeline_note') {
    const subjectType = oneOf(f(draft, 'subject_type'), TIMELINE_SUBJECTS)
    if (!subjectType) return ask(draft, 'subject_type', 'Is this note about a contact, an organization, a grant, or a donor?', TIMELINE_SUBJECTS.map((x) => ({ id: x, name: x })))
    draft.fields.subject_type = subjectType
    const list = subjectType === 'contact' ? lists.contacts : subjectType === 'organization' ? lists.organizations : subjectType === 'grant' ? lists.grants : lists.donors
    const p = needMatch(draft, 'subject', list, subjectType, ids, { required: true, missingQuestion: 'Which ' + subjectType + ' is this note about?' })
    if (p) return p
    if (!f(draft, 'summary')) return ask(draft, 'summary', 'What should the note say?')
    draft.fields.timeline_kind = oneOf(f(draft, 'timeline_kind'), TIMELINE_KINDS, 'note')
    summary.push(draft.fields.timeline_kind + ' with ' + draft.fields.subject_label + ' (' + subjectType + ')')
    summary.push('Summary: ' + f(draft, 'summary'))
    if (f(draft, 'details')) summary.push('Details: ' + f(draft, 'details'))
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  if (kind === 'program_update') {
    const p = needMatch(draft, 'program', lists.programs, 'program', ids, { required: true, missingQuestion: 'Which program should be updated?' })
    if (p) return p
    const changed = PROGRAM_FIELDS.filter(([k]) => f(draft, k))
    if (!changed.length) return ask(draft, 'public_description', 'What should change: the description, who it serves, eligibility, or length?')
    summary.push('Update program: ' + draft.fields.program_label)
    for (const [k, label] of changed) summary.push(label + ': ' + f(draft, k))
    summary.push('Programs marked public show this wording on the public website.')
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  if (kind === 'cohort') {
    const p = needMatch(draft, 'program', lists.programs, 'program', ids, { required: true, missingQuestion: 'Which program is the cohort for?' })
    if (p) return p
    if (!f(draft, 'name')) return ask(draft, 'name', 'What is the cohort called?')
    if (!DATE.test(f(draft, 'start_date'))) return ask(draft, 'start_date', 'When does the cohort start?')
    if (f(draft, 'end_date') && (!DATE.test(f(draft, 'end_date')) || f(draft, 'end_date') < f(draft, 'start_date'))) return ask(draft, 'end_date', 'When does the cohort end? It must be after the start.')
    if (f(draft, 'capacity') && !/^\d{1,4}$/.test(f(draft, 'capacity'))) return ask(draft, 'capacity', 'How many people can the cohort hold?')
    draft.fields.cohort_status = oneOf(f(draft, 'cohort_status'), COHORT_STATUSES, 'planned')
    summary.push('New cohort: ' + f(draft, 'name') + ' in ' + draft.fields.program_label)
    summary.push('Starts ' + f(draft, 'start_date') + (f(draft, 'end_date') ? ', ends ' + f(draft, 'end_date') : ''))
    if (f(draft, 'meeting_schedule')) summary.push('Meets: ' + f(draft, 'meeting_schedule'))
    if (f(draft, 'capacity')) summary.push('Capacity: ' + f(draft, 'capacity'))
    summary.push('Status: ' + draft.fields.cohort_status)
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  if (kind === 'enrollment') {
    const c = needMatch(draft, 'client', lists.participants, 'client', ids, { required: true, missingQuestion: 'Which client is enrolling?' })
    if (c) return c
    const h = needMatch(draft, 'cohort', lists.cohorts, 'cohort', ids, { required: true, missingQuestion: 'Which cohort are they joining?' })
    if (h) return h
    if (!DATE.test(f(draft, 'enrolled_at'))) return ask(draft, 'enrolled_at', 'What date did they enroll?')
    draft.fields.enrollment_status = oneOf(f(draft, 'enrollment_status'), ENROLLMENT_STATUSES, 'enrolled')
    summary.push('Enroll ' + draft.fields.client_label + ' in ' + draft.fields.cohort_label + ' on ' + f(draft, 'enrolled_at'))
    summary.push('Status: ' + draft.fields.enrollment_status)
    if (f(draft, 'notes')) summary.push('Notes: ' + f(draft, 'notes'))
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  if (kind === 'service') {
    const c = needMatch(draft, 'client', lists.participants, 'client', ids, { required: true, missingQuestion: 'Which client received the service?' })
    if (c) return c
    const t = needMatch(draft, 'service_type', lists.serviceTypes, 'service type', ids, { required: true, missingQuestion: 'What kind of service was it?' })
    if (t) return t
    if (!DATE.test(f(draft, 'delivered_on'))) return ask(draft, 'delivered_on', 'What date was the service given?')
    const units = f(draft, 'units') || '1'
    if (!/^\d{1,4}(\.\d{1,2})?$/.test(units) || Number(units) <= 0) return ask(draft, 'units', 'How many units (for example sessions or hours)?')
    draft.fields.units = units
    draft.fields.outcome = oneOf(f(draft, 'outcome'), SERVICE_OUTCOMES, 'completed')
    summary.push('Service for ' + draft.fields.client_label + ': ' + draft.fields.service_type_label + ' on ' + f(draft, 'delivered_on'))
    summary.push('Units: ' + units + ' · Outcome: ' + draft.fields.outcome.replace(/_/g, ' '))
    if (f(draft, 'notes')) summary.push('Notes: ' + f(draft, 'notes'))
    summary.push('Recorded as given by you.')
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  if (kind === 'assessment') {
    const c = needMatch(draft, 'client', lists.participants, 'client', ids, { required: true, missingQuestion: 'Which client was assessed?' })
    if (c) return c
    if (!DATE.test(f(draft, 'assessed_at'))) return ask(draft, 'assessed_at', 'What date was the assessment?')
    const interval = oneOf(f(draft, 'interval'), ASSESSMENT_INTERVALS)
    if (!interval) return ask(draft, 'interval', 'Is this the baseline, 3-month, 6-month, 12-month, exit, or a follow-up assessment?',
      ASSESSMENT_INTERVALS.map((x) => ({ id: x, name: x.replace(/_/g, ' ') })))
    draft.fields.interval = interval
    for (const [k, label] of ASSESSMENT_AREAS) {
      if (!/^[1-5]$/.test(f(draft, k))) return ask(draft, k, label + ': what score from 1 (crisis) to 5 (thriving)?',
        ['1', '2', '3', '4', '5'].map((x) => ({ id: x, name: x })))
    }
    const scores = ASSESSMENT_AREAS.map(([k]) => Number(f(draft, k)))
    const composite = Math.round((scores.reduce((s, x) => s + x, 0) / scores.length) * 100) / 100
    summary.push(interval.replace(/_/g, ' ') + ' assessment for ' + draft.fields.client_label + ' on ' + f(draft, 'assessed_at'))
    summary.push(ASSESSMENT_AREAS.map(([k, label]) => label + ' ' + f(draft, k)).join(' · '))
    summary.push('Overall: ' + composite)
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  if (kind === 'participant_document') {
    const c = needMatch(draft, 'client', lists.participants, 'client', ids, { required: true, missingQuestion: 'Which client is this document for?' })
    if (c) return c
    draft.fields.doc_category = oneOf(f(draft, 'doc_category'), CLIENT_DOC_CATEGORIES, 'other')
    const confidential = /^(yes|true|y)$/i.test(f(draft, 'confidential'))
    draft.fields.confidential = confidential ? 'yes' : 'no'
    summary.push('Document for ' + draft.fields.client_label + ' (' + draft.fields.doc_category + ')' + (confidential ? ', confidential' : ''))
    if (f(draft, 'description')) summary.push('Description: ' + f(draft, 'description'))
    summary.push('The attached file is saved on the client\'s record.')
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  if (kind === 'donor') {
    const name = f(draft, 'name') || [f(draft, 'first_name'), f(draft, 'last_name')].filter(Boolean).join(' ')
    if (!name) return ask(draft, 'name', 'What is the donor\'s name?')
    draft.fields.name = name
    const existing = matchNamed(name, lists.donors)
    if (existing.status === 'one') draft.unsure.push('A donor called "' + existing.name + '" already exists.')
    const t = oneOf(f(draft, 'donor_type'), DONOR_TYPES)
    if (!t) return ask(draft, 'donor_type', 'Is ' + name + ' an individual, family, foundation, corporation, or anonymous?', DONOR_TYPES.map((x) => ({ id: x, name: x })))
    draft.fields.donor_type = t
    summary.push('New donor: ' + name + ' (' + t + ')')
    for (const [k, label] of [['email', 'Email'], ['phone', 'Phone'], ['notes', 'Notes']] as const) if (f(draft, k)) summary.push(label + ': ' + f(draft, k))
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  if (kind === 'gift') {
    const p = needMatch(draft, 'donor', lists.donors, 'donor', ids, { required: true, missingQuestion: 'Which donor gave the gift?' })
    if (p) return p
    if (!moneyToCents(f(draft, 'amount'))) return ask(draft, 'amount', 'How much was the gift?')
    if (!DATE.test(f(draft, 'gift_date'))) return ask(draft, 'gift_date', 'What date was the gift received?')
    const m = oneOf(f(draft, 'method'), GIFT_METHODS)
    if (!m) return ask(draft, 'method', 'How was it given: cash, check, card, bank transfer, in kind, stock, grant or other?', GIFT_METHODS.map((x) => ({ id: x, name: x.replace(/_/g, ' ') })))
    draft.fields.method = m
    summary.push('Gift from ' + draft.fields.donor_label + ': ' + centsToDollars(moneyToCents(f(draft, 'amount')) ?? 0) + ' on ' + f(draft, 'gift_date') + ' by ' + m.replace(/_/g, ' '))
    if (f(draft, 'designation')) summary.push('For: ' + f(draft, 'designation'))
    if (f(draft, 'notes')) summary.push('Notes: ' + f(draft, 'notes'))
    summary.push('This records the gift on the donor. Deposits still go into the Books separately.')
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  if (kind === 'hr_job_description') {
    if (!f(draft, 'title')) return ask(draft, 'title', 'What is the job title?')
    summary.push('Job description: ' + f(draft, 'title'))
    for (const [k, label] of [['summary', 'Summary'], ['duties', 'Duties'], ['qualifications', 'Qualifications'], ['reports_to', 'Reports to']] as const) if (f(draft, k)) summary.push(label + ': ' + f(draft, k))
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  if (kind === 'hr_onboarding') {
    if (!f(draft, 'full_name')) return ask(draft, 'full_name', 'What is the new hire\'s full name?')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f(draft, 'email'))) return ask(draft, 'email', 'What email will they sign in with?')
    const r = oneOf(f(draft, 'access_role'), ACCESS_ROLES)
    if (!r) return ask(draft, 'access_role', 'What role should ' + f(draft, 'full_name') + ' have?', [
      { id: 'case_manager', name: 'case manager (their own clients only)' }, { id: 'operator', name: 'operator' },
      { id: 'leadership_readonly', name: 'leadership, read only' }, { id: 'executive', name: 'executive (full access)' }])
    draft.fields.access_role = r
    const jd = needMatch(draft, 'job_description', lists.jobDescriptions, 'job description', ids, { required: false })
    if (jd) return jd
    const hb = needMatch(draft, 'handbook', lists.handbooks, 'handbook', ids, { required: false })
    if (hb) return hb
    summary.push('New hire: ' + f(draft, 'full_name') + ' · ' + f(draft, 'email'))
    summary.push('Role: ' + r.replace(/_/g, ' '))
    if (f(draft, 'start_date')) summary.push('Starts: ' + f(draft, 'start_date'))
    if (draft.fields.job_description_label) summary.push('Job description: ' + draft.fields.job_description_label)
    if (draft.fields.handbook_label) summary.push('Handbook: ' + draft.fields.handbook_label)
    summary.push('This saves the invite with that role. No email is sent; they sign in at the admin with that email.')
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  if (kind === 'coalition_checkin') {
    const o = needMatch(draft, 'organization', lists.organizations, 'organization', ids, { required: true, missingQuestion: 'Which partner organization was the check-in with?' })
    if (o) return o
    if (!f(draft, 'summary')) return ask(draft, 'summary', 'In a sentence, what was discussed?')
    if (!DATE.test(f(draft, 'occurred_on'))) return ask(draft, 'occurred_on', 'What date was the check-in?')
    draft.fields.checkin_method = oneOf(f(draft, 'checkin_method'), CHECKIN_METHODS, 'meeting')
    summary.push('Partner check-in with ' + draft.fields.organization_label + ' on ' + f(draft, 'occurred_on') + ' (' + draft.fields.checkin_method.replace(/_/g, ' ') + ')')
    summary.push('Summary: ' + f(draft, 'summary'))
    if (f(draft, 'next_steps')) summary.push('Next steps: ' + f(draft, 'next_steps'))
    if (DATE.test(f(draft, 'next_checkin_due'))) summary.push('Next check-in: ' + f(draft, 'next_checkin_due'))
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  if (kind === 'obr_evidence') {
    const item = matchNamed(f(draft, 'item'), OBR_ITEMS.map(([id, name]) => ({ id, name })))
    const key = (OBR_ITEMS as readonly (readonly [string, string])[]).find(([k]) => k === norm(f(draft, 'item')).replace(/ /g, '_'))?.[0] ?? (item.status === 'one' ? item.id : '')
    if (!key) return ask(draft, 'item', 'Which OBR checklist item is this?', OBR_ITEMS.map(([id, name]) => ({ id, name })))
    draft.fields.item = key
    draft.fields.item_label = OBR_ITEMS.find(([k]) => k === key)?.[1] ?? key
    draft.fields.obr_status = oneOf(f(draft, 'obr_status'), OBR_STATUSES, 'on_file')
    summary.push('OBR checklist: ' + draft.fields.item_label + ' marked ' + draft.fields.obr_status.replace(/_/g, ' '))
    if (f(draft, 'source')) summary.push('Where it is: ' + f(draft, 'source'))
    if (f(draft, 'notes')) summary.push('Notes: ' + f(draft, 'notes'))
    return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
  }

  // library_document
  if (!f(draft, 'title')) return ask(draft, 'title', 'What should this document be called?')
  draft.fields.category = oneOf(f(draft, 'category'), DOC_CATEGORIES, 'other')
  summary.push('Document Library file: ' + f(draft, 'title') + ' (' + draft.fields.category.replace(/_/g, ' ') + ')')
  if (f(draft, 'description')) summary.push('Description: ' + f(draft, 'description'))
  summary.push('The attached file is saved with it.')
  return { status: 'ready', draft, resolved: { kind, ids, lines: [] }, summary }
}

/** Builds the memo saved on a Books draft, keeping the payment details the entry form has no field for. */
export function booksMemo(draft: AssistantDraft): string {
  const parts = [f(draft, 'memo')]
  if (f(draft, 'payee')) parts.push((f(draft, 'direction') === 'in' ? 'From: ' : 'To: ') + f(draft, 'payee'))
  if (f(draft, 'payment_method')) parts.push('Paid by ' + f(draft, 'payment_method'))
  if (f(draft, 'check_number')) parts.push('Check #' + f(draft, 'check_number'))
  return parts.filter(Boolean).join(' · ').slice(0, 500)
}

/** Plain-language text of the final saved version, for the audit trail. */
export function finalVersionText(kind: RecordKind, summary: string[]): string {
  return KIND_LABELS[kind] + '\n' + summary.join('\n')
}
