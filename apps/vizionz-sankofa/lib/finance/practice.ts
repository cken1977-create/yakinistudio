// Books practice: a safe copy of the Books screens with made-up sample data,
// plus the guided lessons that walk Khadijah and Carly through each job.
//
// Everything here is fictional. No real people, payees, amounts, checks or
// bank details belong in this file (the repo is public). The practice copy
// never reads or writes the real books: its state lives only in the browser.

import type { EntryStatus, FunctionalClass } from './ledger'
import type { BankCategory, PersonalClassification } from './banking'

export type Who = 'carly' | 'khadijah'
export type Screen = 'lessons' | 'overview' | 'banking' | 'month' | 'line' | 'entry' | 'payees' | 'payee' | 'periods' | 'reports' | 'assistant'

export const PEOPLE: Record<Who, { name: string; role: string; job: string }> = {
  carly: { name: 'Carly', role: 'Bookkeeper', job: 'brings in the bank lines, codes them, sends them for approval and prepares the bank balance' },
  khadijah: { name: 'Khadijah', role: 'Approver', job: 'approves entries, signs off the bank and closes the month' },
}

export const PRACTICE_MONTH = '2026-11'
export const PRACTICE_MONTH_LABEL = 'November 2026'
export const OPENING_CENTS = 800000
export const STATEMENT_ENDING_CENTS = 1120942

export type PracticeAccount = { id: string; code: string; name: string; kind: 'cash' | 'asset' | 'revenue' | 'expense'; form990: string }
export const ACCOUNTS: PracticeAccount[] = [
  { id: 'cash', code: '1010-4321', name: 'Cash - operating checking (practice account ending 4321)', kind: 'cash', form990: 'Part X line 1' },
  { id: 'due-officer', code: '1150', name: 'Due from officer', kind: 'asset', form990: 'Part X line 5' },
  { id: 'gov-grants', code: '4000', name: 'Government grants', kind: 'revenue', form990: 'Part VIII line 1e' },
  { id: 'contributions', code: '4200', name: 'Individual contributions', kind: 'revenue', form990: 'Part VIII line 1f' },
  { id: 'wages', code: '5000', name: 'Salaries and wages', kind: 'expense', form990: 'Part IX line 7' },
  { id: 'office', code: '5400', name: 'Office expenses and supplies', kind: 'expense', form990: 'Part IX line 13' },
  { id: 'occupancy', code: '5500', name: 'Occupancy (rent, storage, utilities)', kind: 'expense', form990: 'Part IX line 16' },
  { id: 'client-rent', code: '5800', name: 'Client assistance - rent and deposits', kind: 'expense', form990: 'Part IX line 2' },
  { id: 'client-other', code: '5810', name: 'Client assistance - other', kind: 'expense', form990: 'Part IX line 2' },
  { id: 'bank-fees', code: '5900', name: 'Bank fees', kind: 'expense', form990: 'Part IX line 24' },
]
export const FUNDS = [
  { id: 'general', name: 'General fund (no donor restrictions)' },
  { id: 'housing', name: 'Sample Housing Grant (restricted)' },
]
export const BUDGET_LINES = [
  { id: 'rent-help', label: 'Sample Housing Grant · Rental assistance' },
  { id: 'staff', label: 'Sample Housing Grant · Staff' },
]
export type PracticePayee = { id: string; name: string; kind: 'landlord' | 'vendor'; folder: { item: string; status: string }[] }
export const PAYEES: PracticePayee[] = [
  { id: 'maple', name: 'Maple Street Properties', kind: 'landlord', folder: [{ item: 'W-9', status: 'approved' }, { item: 'Lease', status: 'approved' }, { item: 'Contact details', status: 'on file' }] },
  { id: 'desert', name: 'Desert Office Supply', kind: 'vendor', folder: [{ item: 'W-9', status: 'approved' }, { item: 'Contact details', status: 'on file' }] },
  { id: 'sunrise', name: 'Sunrise Power & Light', kind: 'vendor', folder: [{ item: 'W-9', status: 'requested' }, { item: 'Contact details', status: 'on file' }] },
]
/** Checks written in the practice copy. Each has a drawn (made-up) picture of the front and back. */
export const CHECKS = [
  { number: '1000', date: '2026-10-02', payeeId: 'maple', cents: 120000, memo: 'October rent, unit 4B' },
  { number: '1001', date: '2026-11-03', payeeId: 'maple', cents: 120000, memo: 'November rent, unit 4B' },
]

export type PLine = {
  id: string; date: string; description: string; amountCents: number; checkNumber?: string
  entryId?: string; receipt?: string
  personal?: { classification: PersonalClassification | 'unclassified'; purpose: string; receipt?: string }
}
export type PJLine = { accountId: string; fundId: string; debit: number; credit: number; cls?: FunctionalClass; budgetId?: string; payeeId?: string }
export type PEntry = {
  id: string; number: number; date: string; memo: string; status: EntryStatus; enteredBy: Who
  lines: PJLine[]; receipt?: string; lineId?: string; note?: string; category?: BankCategory
}
export type CodeForm = { category: string; accountId: string; fundId: string; amount: string; cls: string; budgetId: string; payeeId: string }

export type PState = {
  who: Who; screen: Screen; lineId?: string; entryId?: string; payeeId?: string
  importForm: { accountId: string; format: string; file: string }; imported: boolean
  lines: PLine[]; entries: PEntry[]; nextNumber: number
  code: CodeForm; rejectReason: string; personalForm: { classification: string; purpose: string }
  recon: { status: 'none' | 'prepared' | 'signed_off'; input: string; endingCents?: number; preparedBy?: Who; problems: string[] }
  month: { checked: boolean; closed: boolean; closedBy?: Who }
  check?: { number: string; side: 'front' | 'back' }
  cpaClicked: boolean
  assistant: { words: string; draft: boolean; savedEntryId?: string }
  msg?: string; error?: string
}

const EARLIER_LINES: PLine[] = [
  { id: 'L1', date: '2026-11-02', description: 'DEPOSIT · SAMPLE CITY HOUSING GRANT', amountCents: 500000, entryId: 'e101' },
  { id: 'L2', date: '2026-11-03', description: 'CHECK', amountCents: -120000, checkNumber: '1001' },
  { id: 'L3', date: '2026-11-05', description: 'DESERT OFFICE SUPPLY', amountCents: -8640, entryId: 'e104' },
  { id: 'L4', date: '2026-11-12', description: 'SUNRISE POWER & LIGHT AUTOPAY', amountCents: -14218, entryId: 'e105' },
  { id: 'L5', date: '2026-11-14', description: 'ONLINE TRANSFER TO PERSONAL CHECKING ENDING 9876', amountCents: -60000 },
]
/** The two lines the sample bank file adds (the other five rows in the file are already on file). */
export const NEW_LINES: PLine[] = [
  { id: 'L6', date: '2026-11-18', description: 'DEPOSIT · ONLINE DONATION', amountCents: 25000 },
  { id: 'L7', date: '2026-11-30', description: 'MONTHLY SERVICE FEE', amountCents: -1200 },
]
/** The one sentence the practice assistant understands. The practice copy never calls a real assistant. */
export const SAMPLE_SENTENCE = 'Paid $45 to Desert Office Supply for printer ink with the debit card on November 20.'
export const SAMPLE_FILE = { name: 'practice-bank-november-2026.csv', rows: 7 }

function exp(accountId: string, fundId: string, cents: number, cls: FunctionalClass, payeeId?: string, budgetId?: string): PJLine[] {
  return [
    { accountId, fundId, debit: cents, credit: 0, cls, payeeId, budgetId },
    { accountId: 'cash', fundId, debit: 0, credit: cents },
  ]
}
function inc(accountId: string, fundId: string, cents: number): PJLine[] {
  return [{ accountId: 'cash', fundId, debit: cents, credit: 0 }, { accountId, fundId, debit: 0, credit: cents }]
}

export function initialState(): PState {
  return {
    who: 'carly', screen: 'lessons',
    importForm: { accountId: '', format: '', file: '' }, imported: false,
    lines: EARLIER_LINES.map((l) => ({ ...l })),
    entries: [
      { id: 'e101', number: 101, date: '2026-11-02', memo: 'Sample City Housing Grant payment', status: 'posted', enteredBy: 'carly', lineId: 'L1', category: 'income', lines: inc('gov-grants', 'housing', 500000) },
      { id: 'e102', number: 102, date: '2026-10-02', memo: 'Check 1000 · October rent for a participant', status: 'posted', enteredBy: 'carly', category: 'expense', receipt: 'lease-maple-street-4B.pdf', lines: exp('client-rent', 'housing', 120000, 'program', 'maple', 'rent-help') },
      { id: 'e103', number: 103, date: '2026-10-20', memo: 'Donation at the fall open house', status: 'posted', enteredBy: 'carly', category: 'income', lines: inc('contributions', 'general', 40000) },
      { id: 'e104', number: 104, date: '2026-11-05', memo: 'Printer paper and ink', status: 'pending_approval', enteredBy: 'carly', lineId: 'L3', category: 'expense', receipt: 'receipt-desert-office-supply.pdf', lines: exp('office', 'general', 8640, 'management', 'desert') },
      { id: 'e105', number: 105, date: '2026-11-12', memo: 'Office power bill', status: 'pending_approval', enteredBy: 'carly', lineId: 'L4', category: 'expense', lines: exp('occupancy', 'general', 14218, 'management', 'sunrise') },
    ],
    nextNumber: 106,
    code: emptyCode(0), rejectReason: '', personalForm: { classification: '', purpose: '' },
    recon: { status: 'none', input: '', problems: [] },
    month: { checked: false, closed: false },
    cpaClicked: false,
    assistant: { words: '', draft: false },
  }
}

function emptyCode(amountCents: number): CodeForm {
  return { category: '', accountId: '', fundId: 'general', amount: amountCents ? (Math.abs(amountCents) / 100).toFixed(2) : '', cls: '', budgetId: '', payeeId: '' }
}

export function parseDollars(s: string): number | null {
  const t = s.replace(/[$,\s]/g, '')
  if (!/^-?\d+(\.\d{1,2})?$/.test(t)) return null
  return Math.round(Number(t) * 100)
}

export function money(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  return sign + '$' + Math.floor(abs / 100).toLocaleString('en-US') + '.' + String(abs % 100).padStart(2, '0')
}

export const accountById = (id: string) => ACCOUNTS.find((a) => a.id === id)
export const entryTotal = (e: PEntry) => e.lines.reduce((s, l) => s + l.debit, 0)
export const lineById = (s: PState, id?: string) => s.lines.find((l) => l.id === id)
export const entryById = (s: PState, id?: string) => s.entries.find((e) => e.id === id)

/** A bank line counts as cleared once its entry is posted, or its personal transfer is explained. */
export function lineCleared(s: PState, l: PLine): boolean {
  if (l.personal) return l.personal.classification !== 'unclassified' && !!l.personal.receipt
  const e = entryById(s, l.entryId)
  return !!e && e.status === 'posted'
}
export function monthLines(s: PState): PLine[] {
  return s.lines.filter((l) => l.date.startsWith(PRACTICE_MONTH)).sort((a, b) => a.date.localeCompare(b.date))
}
export function bookBalance(s: PState): number {
  return OPENING_CENTS + monthLines(s).filter((l) => lineCleared(s, l)).reduce((t, l) => t + l.amountCents, 0)
}
export function monthProblems(s: PState): string[] {
  const p: string[] = []
  const lines = monthLines(s)
  const notCoded = lines.filter((l) => !l.entryId && !l.personal).length
  if (notCoded) p.push(notCoded + ' bank line(s) are not coded yet.')
  const notPosted = lines.filter((l) => !l.personal && l.entryId && entryById(s, l.entryId)?.status !== 'posted').length
  if (notPosted) p.push(notPosted + ' coded line(s) are still waiting for approval or were sent back.')
  const loose = s.entries.filter((e) => e.date.startsWith(PRACTICE_MONTH) && !e.lineId && e.status !== 'posted').length
  if (loose) p.push(loose + ' entry(ies) this month are still drafts, waiting for approval or sent back.')
  const personal = lines.filter((l) => l.personal && !lineCleared(s, l)).length
  if (personal) p.push(personal + ' personal-account transfer(s) still need a classification and a receipt.')
  return p
}
export function openPersonal(s: PState): number {
  return s.lines.filter((l) => l.personal && !lineCleared(s, l)).length
}

export type Action =
  | { t: 'go'; screen: Screen; lineId?: string; entryId?: string; payeeId?: string }
  | { t: 'who'; who: Who }
  | { t: 'importField'; field: 'accountId' | 'format' | 'file'; value: string }
  | { t: 'import' }
  | { t: 'codeField'; field: keyof CodeForm; value: string }
  | { t: 'createDraft' }
  | { t: 'attachReceipt'; to: 'entry' | 'line' | 'personal' }
  | { t: 'submit' } | { t: 'approve' } | { t: 'rejectReason'; value: string } | { t: 'reject' }
  | { t: 'flagPersonal' } | { t: 'personalField'; field: 'classification' | 'purpose'; value: string } | { t: 'savePersonal' }
  | { t: 'reconInput'; value: string } | { t: 'prepareRecon' } | { t: 'signOff' }
  | { t: 'checkMonth' } | { t: 'closeMonth' }
  | { t: 'showCheck'; number: string; side: 'front' | 'back' }
  | { t: 'cpaPacket' }
  | { t: 'assistantWords'; value: string } | { t: 'assistantDraft' } | { t: 'assistantConfirm' } | { t: 'assistantCancel' }
  | { t: 'reset' }
  | { t: 'load'; state: PState }

const MAPS: Record<string, { debitSide: 'account' | 'cash' }> = { expense: { debitSide: 'account' }, bank_fee: { debitSide: 'account' }, income: { debitSide: 'cash' }, other: { debitSide: 'account' } }

export function reduce(s0: PState, a: Action): PState {
  const s: PState = { ...s0, msg: undefined, error: undefined }
  switch (a.t) {
    case 'load': return a.state
    case 'reset': return initialState()
    case 'go': {
      const entryId = a.entryId === 'ASSISTANT' ? s.assistant.savedEntryId : a.entryId
      const n: PState = { ...s, screen: a.screen, lineId: a.lineId ?? s.lineId, entryId: entryId ?? s.entryId, payeeId: a.payeeId ?? s.payeeId, check: a.screen === 'payee' ? s.check : undefined }
      if (a.screen === 'line') {
        const l = lineById(s, a.lineId)
        n.code = emptyCode(l?.amountCents ?? 0)
        n.personalForm = { classification: l?.personal?.classification === 'unclassified' ? '' : l?.personal?.classification ?? '', purpose: l?.personal?.purpose ?? '' }
      }
      if (a.screen === 'entry') n.rejectReason = ''
      return n
    }
    case 'who': return { ...s, who: a.who }
    case 'importField': return { ...s, importForm: { ...s.importForm, [a.field]: a.value } }
    case 'import': {
      const f = s.importForm
      if (!f.accountId || !f.format || !f.file) return { ...s, error: 'Choose the account, the file type and the file first.' }
      if (s.imported) return { ...s, msg: '0 new lines. All ' + SAMPLE_FILE.rows + ' lines in the file were already on file and were skipped.' }
      return { ...s, imported: true, lines: [...s.lines, ...NEW_LINES.map((l) => ({ ...l }))], importForm: { accountId: '', format: '', file: '' },
        msg: NEW_LINES.length + ' new lines imported. ' + (SAMPLE_FILE.rows - NEW_LINES.length) + ' lines were already on file and were skipped.' }
    }
    case 'codeField': return { ...s, code: { ...s.code, [a.field]: a.value } }
    case 'createDraft': {
      const l = lineById(s, s.lineId)
      if (!l || l.entryId || l.personal) return { ...s, error: 'This line is already coded.' }
      const c = s.code
      const cents = parseDollars(c.amount)
      const problems: string[] = []
      if (!c.category) problems.push('Choose what it is.')
      if (!c.accountId) problems.push('Choose the account.')
      if (!c.fundId) problems.push('Choose the fund.')
      if (cents === null || cents !== Math.abs(l.amountCents)) problems.push('The amount must match the bank line: ' + money(Math.abs(l.amountCents)) + '.')
      const acct = accountById(c.accountId)
      const isExpense = acct?.kind === 'expense'
      if (isExpense && !c.cls) problems.push('Choose the expense class (program, management or fundraising).')
      if (isExpense && c.fundId === 'housing' && !c.budgetId) problems.push('A cost on a grant fund needs that grant\'s budget line.')
      if (l.amountCents < 0 && acct && acct.kind === 'revenue') problems.push('Money going out cannot be coded to an income account.')
      if (l.amountCents > 0 && acct && acct.kind === 'expense') problems.push('Money coming in cannot be coded to an expense account.')
      if (problems.length) return { ...s, error: problems.join(' ') }
      const id = 'e' + s.nextNumber
      const amt = Math.abs(l.amountCents)
      const lines = MAPS[c.category]?.debitSide === 'cash' || l.amountCents > 0
        ? inc(c.accountId, c.fundId, amt)
        : exp(c.accountId, c.fundId, amt, (c.cls || 'management') as FunctionalClass, c.payeeId || undefined, c.budgetId || undefined)
      const e: PEntry = { id, number: s.nextNumber, date: l.date, memo: l.checkNumber ? 'Check ' + l.checkNumber + ' · ' + (PAYEES.find((p) => p.id === c.payeeId)?.name ?? 'payee unknown') : l.description, status: 'draft', enteredBy: s.who, lines, lineId: l.id, category: c.category as BankCategory }
      return { ...s, entries: [...s.entries, e], lines: s.lines.map((x) => x.id === l.id ? { ...x, entryId: id } : x), nextNumber: s.nextNumber + 1,
        screen: 'entry', entryId: id, msg: 'Draft entry #' + e.number + ' created. Attach the receipt, then submit it for approval.' }
    }
    case 'attachReceipt': {
      if (a.to === 'entry') {
        const e = entryById(s, s.entryId)
        if (!e) return s
        const file = 'receipt-' + (e.lines.find((x) => x.payeeId)?.payeeId ?? 'sample') + '-' + e.date + '.pdf'
        return { ...s, entries: s.entries.map((x) => x.id === e.id ? { ...x, receipt: file } : x), msg: 'Receipt attached: ' + file }
      }
      const l = lineById(s, s.lineId)
      if (!l) return s
      if (a.to === 'personal' && l.personal) return { ...s, lines: s.lines.map((x) => x.id === l.id ? { ...x, personal: { ...l.personal!, receipt: 'receipts-bus-passes.pdf' } } : x), msg: 'Receipt attached: receipts-bus-passes.pdf' }
      return { ...s, lines: s.lines.map((x) => x.id === l.id ? { ...x, receipt: 'receipt-' + l.date + '.pdf' } : x), msg: 'Receipt attached.' }
    }
    case 'submit': {
      const e = entryById(s, s.entryId)
      if (!e || (e.status !== 'draft' && e.status !== 'rejected')) return s
      if (s.month.closed) return { ...s, error: PRACTICE_MONTH_LABEL + ' is closed, so it takes no new entries.' }
      return { ...s, entries: s.entries.map((x) => x.id === e.id ? { ...x, status: 'pending_approval', note: undefined } : x), msg: 'Entry #' + e.number + ' sent for approval.' }
    }
    case 'approve': {
      const e = entryById(s, s.entryId)
      if (!e || e.status !== 'pending_approval') return s
      if (s.who !== 'khadijah') return { ...s, error: 'Only an approver can approve.' }
      if (e.enteredBy === 'khadijah') return { ...s, error: 'You entered this entry, so another approver has to review it.' }
      return { ...s, entries: s.entries.map((x) => x.id === e.id ? { ...x, status: 'posted' } : x), msg: 'Entry #' + e.number + ' approved and posted.' }
    }
    case 'rejectReason': return { ...s, rejectReason: a.value }
    case 'reject': {
      const e = entryById(s, s.entryId)
      if (!e || e.status !== 'pending_approval' || s.who !== 'khadijah') return s
      if (s.rejectReason.trim().length < 3) return { ...s, error: 'Write what needs fixing first.' }
      return { ...s, entries: s.entries.map((x) => x.id === e.id ? { ...x, status: 'rejected', note: s.rejectReason.trim() } : x), rejectReason: '', msg: 'Entry #' + e.number + ' sent back with your note.' }
    }
    case 'flagPersonal': {
      const l = lineById(s, s.lineId)
      if (!l || l.entryId || l.personal) return s
      return { ...s, lines: s.lines.map((x) => x.id === l.id ? { ...x, personal: { classification: 'unclassified', purpose: '' } } : x), msg: 'Flagged as a personal-account transfer. Now say what it was.' }
    }
    case 'personalField': return { ...s, personalForm: { ...s.personalForm, [a.field]: a.value } }
    case 'savePersonal': {
      const l = lineById(s, s.lineId)
      if (!l?.personal) return s
      if (!s.personalForm.classification || s.personalForm.purpose.trim().length < 3) return { ...s, error: 'Choose the classification and write the purpose.' }
      return { ...s, lines: s.lines.map((x) => x.id === l.id ? { ...x, personal: { ...l.personal!, classification: s.personalForm.classification as PersonalClassification, purpose: s.personalForm.purpose.trim() } } : x), msg: 'Classification saved.' }
    }
    case 'reconInput': return { ...s, recon: { ...s.recon, input: a.value } }
    case 'prepareRecon': {
      const ending = parseDollars(s.recon.input)
      if (ending === null) return { ...s, error: 'Type the statement ending balance, for example 11,209.42.' }
      return { ...s, recon: { ...s.recon, status: 'prepared', endingCents: ending, preparedBy: s.who, problems: monthProblems(s) } }
    }
    case 'signOff': {
      const r = s.recon
      if (r.status !== 'prepared' || s.who !== 'khadijah') return s
      if (r.preparedBy === 'khadijah') return { ...s, error: 'You prepared this, so another approver signs it off.' }
      if (reconDifference(s) !== 0 || r.problems.length) return { ...s, error: 'The difference must be zero and every line must be cleared before sign-off.' }
      return { ...s, recon: { ...r, status: 'signed_off' }, msg: 'Signed off and locked.' }
    }
    case 'checkMonth': return { ...s, month: { ...s.month, checked: true } }
    case 'closeMonth': {
      if (s.who !== 'khadijah') return { ...s, error: 'Only an approver closes a month.' }
      if (closeBlockers(s).length) return { ...s, month: { ...s.month, checked: true }, error: 'This month cannot close yet. Fix the items in the checklist first.' }
      return { ...s, month: { checked: true, closed: true, closedBy: s.who }, msg: PRACTICE_MONTH_LABEL + ' is closed.' }
    }
    case 'showCheck': return { ...s, check: { number: a.number, side: a.side } }
    case 'assistantWords': return { ...s, assistant: { ...s.assistant, words: a.value, draft: false } }
    case 'assistantDraft': {
      const w = s.assistant.words.trim()
      if (!w) return { ...s, error: 'Type or say what happened first.' }
      if (!/desert/i.test(w) || !/45/.test(w)) return { ...s, error: 'In practice the assistant only understands the sample sentence: "' + SAMPLE_SENTENCE + '" Press Show me to type it for you.' }
      return { ...s, assistant: { ...s.assistant, draft: true } }
    }
    case 'assistantCancel': return { ...s, assistant: { words: '', draft: false } }
    case 'assistantConfirm': {
      if (!s.assistant.draft) return s
      if (s.month.closed) return { ...s, error: PRACTICE_MONTH_LABEL + ' is closed, so it takes no new entries.' }
      const id = 'e' + s.nextNumber
      const e: PEntry = { id, number: s.nextNumber, date: '2026-11-20', memo: 'Printer ink (debit card)', status: 'draft', enteredBy: s.who, category: 'expense', lines: exp('office', 'general', 4500, 'management', 'desert') }
      return { ...s, entries: [...s.entries, e], nextNumber: s.nextNumber + 1, assistant: { words: '', draft: false, savedEntryId: id },
        msg: 'Saved as a draft entry in Books. It still needs to be submitted and approved there.' }
    }
    case 'cpaPacket': return { ...s, cpaClicked: true, msg: 'In the real Books this downloads one file for the CPA with every report and a list of every receipt. In practice nothing is downloaded.' }
  }
}

export function reconDifference(s: PState): number {
  if (s.recon.endingCents === undefined) return 0
  return s.recon.endingCents - bookBalance(s)
}
export function closeBlockers(s: PState): string[] {
  const b = [...monthProblems(s)]
  if (s.recon.status !== 'signed_off') b.push('The bank reconciliation is not signed off yet.')
  return b
}

// ---------- the lessons ----------

export type Step = {
  id: string
  title: string
  body: string
  /** The exact thing to click or type. */
  click?: string
  /** Why it matters, in one line. */
  why?: string
  /** data-practice id to spotlight. */
  target?: string
  /** When set, the step moves on by itself once this is true; otherwise the learner presses Next. */
  done?: (s: PState) => boolean
  /** What "Show me" does for this step (the same thing the click would do). */
  auto?: Action[]
}
export type Lesson = { id: string; title: string; who: Who | 'both'; minutes: number; summary: string; start: (s: PState) => PState; steps: Step[] }

const L2_ = (s: PState) => lineById(s, 'L2')
const entryFor = (s: PState, lineId: string) => entryById(s, lineById(s, lineId)?.entryId)

/** Put the sample data in the shape a lesson needs, whatever order lessons are taken in. */
function ensureImported(s: PState): PState {
  return s.imported ? s : { ...s, imported: true, lines: [...s.lines, ...NEW_LINES.map((l) => ({ ...l }))] }
}
function resetLine(s: PState, id: string): PState {
  const l = lineById(s, id)
  if (!l) return s
  return { ...s, entries: s.entries.filter((e) => e.id !== l.entryId), lines: s.lines.map((x) => x.id === id ? { ...x, entryId: undefined, personal: undefined, receipt: undefined } : x) }
}
function codeAndPostEverything(s0: PState): PState {
  let s = ensureImported(s0)
  const auto: Record<string, { acct: string; fund: string; cls?: FunctionalClass; payee?: string; budget?: string }> = {
    L2: { acct: 'client-rent', fund: 'housing', cls: 'program', payee: 'maple', budget: 'rent-help' },
    L6: { acct: 'contributions', fund: 'general' },
    L7: { acct: 'bank-fees', fund: 'general', cls: 'management' },
  }
  s = { ...s, entries: s.entries.map((e) => e.date.startsWith(PRACTICE_MONTH) && !e.lineId && e.status !== 'posted' ? { ...e, status: 'posted', note: undefined } : e) }
  for (const l of monthLines(s)) {
    if (l.id === 'L5') {
      if (!lineCleared(s, l)) s = { ...s, lines: s.lines.map((x) => x.id === 'L5' ? { ...x, entryId: undefined, personal: { classification: 'reimbursement', purpose: 'Bus passes for participants, paid with a personal card', receipt: 'receipts-bus-passes.pdf' } } : x) }
      continue
    }
    const e = entryById(s, l.entryId)
    if (e) {
      if (e.status !== 'posted') s = { ...s, entries: s.entries.map((x) => x.id === e.id ? { ...x, status: 'posted', receipt: x.receipt ?? 'receipt-' + l.date + '.pdf', note: undefined } : x) }
      continue
    }
    const m = auto[l.id]
    if (!m) continue
    const id = 'e' + s.nextNumber
    const amt = Math.abs(l.amountCents)
    const ne: PEntry = { id, number: s.nextNumber, date: l.date, memo: l.description, status: 'posted', enteredBy: 'carly', lineId: l.id,
      receipt: l.amountCents < 0 ? 'receipt-' + l.date + '.pdf' : undefined,
      lines: l.amountCents > 0 ? inc(m.acct, m.fund, amt) : exp(m.acct, m.fund, amt, m.cls ?? 'management', m.payee, m.budget) }
    s = { ...s, entries: [...s.entries, ne], nextNumber: s.nextNumber + 1, lines: s.lines.map((x) => x.id === l.id ? { ...x, entryId: id } : x) }
  }
  return s
}
const base = (s: PState, who: Who, screen: Screen, extra: Partial<PState> = {}): PState =>
  ({ ...s, who, screen, msg: undefined, error: undefined, check: undefined, ...extra })

export const LESSONS: Lesson[] = [
  {
    id: 'find-your-way', title: 'Find your way around', who: 'both', minutes: 3,
    summary: 'Where things are, what your role means, and how the menu works.',
    start: (s) => base(s, 'carly', 'overview'),
    steps: [
      { id: 'welcome', title: 'Welcome to Books practice', body: 'This is a practice copy of Books, the Vizionz Sankofa bookkeeping screens. Everything here is made up. Nothing you click can touch the real books, so you cannot break anything.', why: 'Practice here first. The real Books looks the same.' },
      { id: 'role', target: 'role', title: 'Your finance role', body: 'This shows what you are allowed to do. Carly is the bookkeeper: she brings in the bank lines and enters entries. Khadijah is the approver. Nothing Carly enters counts until Khadijah approves it.', why: 'Two people on every dollar keeps the books honest.' },
      { id: 'menu', target: 'nav', title: 'The menu', body: 'Every job starts from this row of links: Overview, Banking, Landlords & vendors, Months, Reports and more.', why: 'If you get lost, come back to this row.' },
      { id: 'waiting', target: 'all-waiting', title: 'Entries waiting for approval', body: 'The Overview lists every entry that is waiting for Khadijah. These two were entered earlier by Carly.' },
      { id: 'go-banking', target: 'nav-banking', title: 'Open Banking', body: 'Banking is where the bank lines come in each week.', click: 'Click Banking.', done: (s) => s.screen === 'banking', auto: [{ t: 'go', screen: 'banking' }] },
      { id: 'end', title: 'That is the map', body: 'You know where the menu is, what your role means and where entries wait. The next lessons do one job each.' },
    ],
  },
  {
    id: 'import', title: 'Bring in the bank lines', who: 'carly', minutes: 4,
    summary: 'Each week, bring the bank download into Books.',
    start: (s) => base({ ...s, imported: false, lines: s.lines.filter((l) => !NEW_LINES.some((n) => n.id === l.id)), entries: s.entries.filter((e) => !NEW_LINES.some((n) => n.id === e.lineId)), importForm: { accountId: '', format: '', file: '' } }, 'carly', 'overview'),
    steps: [
      { id: 'intro', title: 'Every week: bring in the bank lines', body: 'Once a week, download the account activity from the bank website as a CSV file, then bring it into Books. Here we use a sample file.', why: 'Books can only check what it can see.' },
      { id: 'banking', target: 'nav-banking', title: 'Open Banking', body: 'Start from Banking.', click: 'Click Banking.', done: (s) => s.screen === 'banking', auto: [{ t: 'go', screen: 'banking' }] },
      { id: 'account', target: 'import-account', title: 'Pick the account', body: 'Choose which bank account the file came from.', click: 'Choose Practice checking (ending 4321).', done: (s) => s.importForm.accountId === 'cash', auto: [{ t: 'importField', field: 'accountId', value: 'cash' }] },
      { id: 'format', target: 'import-format', title: 'Pick the file type', body: 'Choose the kind of file the bank gave you.', click: 'Choose Bank CSV with a header row.', done: (s) => s.importForm.format === 'generic_csv', auto: [{ t: 'importField', field: 'format', value: 'generic_csv' }] },
      { id: 'file', target: 'import-file', title: 'Choose the file', body: 'In the real Books this opens your computer\'s files. In practice the sample file is ready for you.', click: 'Click Choose the sample file.', done: (s) => s.importForm.file !== '', auto: [{ t: 'importField', field: 'file', value: SAMPLE_FILE.name }] },
      { id: 'go', target: 'import-button', title: 'Import', body: 'Now bring the lines in.', click: 'Click Import.', done: (s) => s.imported, auto: [{ t: 'import' }] },
      { id: 'skipped', target: 'msg', title: 'Repeats are skipped for you', body: 'Only the 2 new lines came in. The other 5 lines were already on file and were skipped, so downloading dates that overlap is safe.', why: 'You never have to worry about bringing the same line in twice.' },
      { id: 'open', target: 'open-month', title: 'Open the month', body: 'Now look at the month\'s lines.', click: 'Click Open month.', done: (s) => s.screen === 'month', auto: [{ t: 'go', screen: 'month' }] },
      { id: 'summary', target: 'month-summary', title: 'What still needs work', body: 'This line counts how many bank lines are not coded yet and how many payments are missing a payee or receipt. Your goal each week: get both to zero.' },
    ],
  },
  {
    id: 'code-expense', title: 'Record a payment that went out', who: 'carly', minutes: 6,
    summary: 'Say what a check or payment was for, attach the receipt and send it for approval.',
    start: (s) => base(resetLine(ensureImported(s), 'L2'), 'carly', 'month', { month: { checked: false, closed: false }, recon: { status: 'none', input: '', problems: [] } }),
    steps: [
      { id: 'intro', title: 'A check went out', body: 'The bank only says "CHECK 1001" for $1,200.00. The check picture shows it paid November rent to Maple Street Properties for a participant, from the Sample Housing Grant.', why: 'Every dollar out needs a reason, a payee and a receipt.' },
      { id: 'open', target: 'open-L2', title: 'Open the line', body: 'Find the $1,200.00 check line.', click: 'Click Open on the CHECK 1001 line.', done: (s) => s.screen === 'line' && s.lineId === 'L2', auto: [{ t: 'go', screen: 'line', lineId: 'L2' }] },
      { id: 'what', target: 'code-category', title: 'What is it?', body: 'Money went out to pay for something, so it is an expense.', click: 'Choose Expense.', done: (s) => s.code.category === 'expense', auto: [{ t: 'codeField', field: 'category', value: 'expense' }] },
      { id: 'account', target: 'code-account', title: 'Which account?', body: 'Rent paid for a participant is client assistance.', click: 'Choose 5800 · Client assistance - rent and deposits.', done: (s) => s.code.accountId === 'client-rent', auto: [{ t: 'codeField', field: 'accountId', value: 'client-rent' }] },
      { id: 'fund', target: 'code-fund', title: 'Which fund paid?', body: 'The grant paid for it, so choose the grant\'s fund.', click: 'Choose Sample Housing Grant (restricted).', done: (s) => s.code.fundId === 'housing', auto: [{ t: 'codeField', field: 'fundId', value: 'housing' }] },
      { id: 'amount', target: 'code-amount', title: 'The amount fills in', body: 'The amount is copied from the bank line. Leave it as it is.' },
      { id: 'class', target: 'code-class', title: 'Program, management or fundraising?', body: 'Helping a participant is program work.', click: 'Choose program.', why: 'The Form 990 splits every cost this way.', done: (s) => s.code.cls === 'program', auto: [{ t: 'codeField', field: 'cls', value: 'program' }] },
      { id: 'budget', target: 'code-budget', title: 'Grant budget line', body: 'Grant money must go to a line in the grant\'s budget.', click: 'Choose Sample Housing Grant · Rental assistance.', done: (s) => s.code.budgetId === 'rent-help', auto: [{ t: 'codeField', field: 'budgetId', value: 'rent-help' }] },
      { id: 'payee', target: 'code-payee', title: 'Who was paid?', body: 'Choose the landlord.', click: 'Choose Maple Street Properties.', done: (s) => s.code.payeeId === 'maple', auto: [{ t: 'codeField', field: 'payeeId', value: 'maple' }] },
      { id: 'create', target: 'create-draft', title: 'Create the draft', body: 'Books adds the bank side for you.', click: 'Click Create draft entry.', done: (s) => !!L2_(s)?.entryId, auto: [{ t: 'createDraft' }] },
      { id: 'receipt', target: 'attach-receipt', title: 'Attach the receipt', body: 'In the real Books you pick the receipt, invoice or lease from your computer or take a photo. In practice a sample receipt is attached for you.', click: 'Click Attach the sample receipt.', done: (s) => !!entryFor(s, 'L2')?.receipt, auto: [{ t: 'attachReceipt', to: 'entry' }] },
      { id: 'submit', target: 'submit', title: 'Send it for approval', body: 'Everything is filled in.', click: 'Click Submit for approval.', done: (s) => entryFor(s, 'L2')?.status === 'pending_approval', auto: [{ t: 'submit' }] },
      { id: 'end', title: 'Done. Now it waits for Khadijah', body: 'The entry now waits for an approver. It does not count in the books until Khadijah approves it.' },
    ],
  },
  {
    id: 'code-income', title: 'Record money that came in', who: 'carly', minutes: 4,
    summary: 'Code a deposit (a donation) and send it for approval.',
    start: (s) => base(resetLine(ensureImported(s), 'L6'), 'carly', 'month', { month: { checked: false, closed: false }, recon: { status: 'none', input: '', problems: [] } }),
    steps: [
      { id: 'intro', title: 'A donation came in', body: 'A $250.00 online donation was deposited on November 18. It has no restrictions from the donor.' },
      { id: 'open', target: 'open-L6', title: 'Open the line', body: 'Find the $250.00 deposit.', click: 'Click Open on the ONLINE DONATION line.', done: (s) => s.screen === 'line' && s.lineId === 'L6', auto: [{ t: 'go', screen: 'line', lineId: 'L6' }] },
      { id: 'what', target: 'code-category', title: 'What is it?', body: 'Money came in.', click: 'Choose Income.', done: (s) => s.code.category === 'income', auto: [{ t: 'codeField', field: 'category', value: 'income' }] },
      { id: 'account', target: 'code-account', title: 'Which account?', body: 'A gift from a person is an individual contribution. A grant payment would go to a grants account instead.', click: 'Choose 4200 · Individual contributions.', done: (s) => s.code.accountId === 'contributions', auto: [{ t: 'codeField', field: 'accountId', value: 'contributions' }] },
      { id: 'fund', target: 'code-fund', title: 'Which fund?', body: 'The donor set no restrictions, so the General fund is right. It is already chosen.' },
      { id: 'create', target: 'create-draft', title: 'Create the draft', body: 'Books adds the bank side for you.', click: 'Click Create draft entry.', done: (s) => !!lineById(s, 'L6')?.entryId, auto: [{ t: 'createDraft' }] },
      { id: 'submit', target: 'submit', title: 'Send it for approval', body: 'A thank-you letter or donation record can be attached the same way as a receipt.', click: 'Click Submit for approval.', done: (s) => entryFor(s, 'L6')?.status === 'pending_approval', auto: [{ t: 'submit' }] },
      { id: 'end', title: 'Done', body: 'Money in and money out work the same way: open the line, say what it is, create the draft, submit it.' },
    ],
  },
  {
    id: 'assistant', title: 'Tell the assistant what happened', who: 'carly', minutes: 4,
    summary: 'Type or say it in your own words, check the draft, then press Confirm and save.',
    start: (s) => base({ ...s, entries: s.entries.filter((e) => e.id !== s.assistant.savedEntryId), assistant: { words: '', draft: false } }, 'carly', 'assistant', { month: { checked: false, closed: false }, recon: { status: 'none', input: '', problems: [] } }),
    steps: [
      { id: 'intro', title: 'Say it in your own words', body: 'Instead of filling in the form, you can tell the assistant what happened. It writes a draft for you. You check it and press Confirm and save. Nothing is saved before that. In practice the draft is written ahead of time.', why: 'It saves typing, and you still check every word.' },
      { id: 'words', target: 'assistant-words', title: 'Type what happened', body: 'Write it the way you would tell a friend: what was paid, to whom, how much, and when.', click: 'Type: ' + SAMPLE_SENTENCE, done: (s) => /desert/i.test(s.assistant.words) && /45/.test(s.assistant.words), auto: [{ t: 'assistantWords', value: SAMPLE_SENTENCE }] },
      { id: 'speak', target: 'assistant-speak', title: 'Or say it out loud', body: 'In the real Books you can press Speak and say it instead. Always read the words it heard before going on.' },
      { id: 'make', target: 'assistant-make', title: 'Make a draft', body: 'Ask the assistant to write the draft.', click: 'Click Make a draft.', done: (s) => s.assistant.draft || !!s.assistant.savedEntryId, auto: [{ t: 'assistantDraft' }] },
      { id: 'check', target: 'assistant-draft', title: 'Check the draft', body: 'Read every line. Is the amount right? The payee? The date? If anything is wrong, press Edit and fix it.' },
      { id: 'unsure', target: 'assistant-unsure', title: 'Things it guessed', body: 'The yellow box lists anything the assistant was not sure about. Printer ink for the office is management, so its guess is right.' },
      { id: 'confirm', target: 'assistant-confirm', title: 'Confirm and save', body: 'Only now is anything saved.', click: 'Click Confirm and save.', done: (s) => !!s.assistant.savedEntryId, auto: [{ t: 'assistantConfirm' }] },
      { id: 'saved', target: 'assistant-saved', title: 'Saved as a draft', body: 'It is saved as a draft entry in Books. Like any entry, it still has to be sent for approval.' },
      { id: 'open', target: 'assistant-open', title: 'Open the saved entry', body: 'Open it to send it on.', click: 'Click Open the saved record.', done: (s) => s.screen === 'entry' && !!s.assistant.savedEntryId && s.entryId === s.assistant.savedEntryId, auto: [{ t: 'go', screen: 'entry', entryId: 'ASSISTANT' }] },
      { id: 'submit', target: 'submit', title: 'Send it for approval', body: 'Attach the receipt if you have it, then send it.', click: 'Click Submit for approval.', done: (s) => entryById(s, s.assistant.savedEntryId)?.status === 'pending_approval', auto: [{ t: 'submit' }] },
      { id: 'end', title: 'Done', body: 'The assistant writes the draft. You check it, you confirm it, and Khadijah still approves it.' },
    ],
  },
  {
    id: 'approve', title: 'Approve an entry or send it back', who: 'khadijah', minutes: 5,
    summary: 'Check each waiting entry, then approve it or send it back with a note.',
    start: (s) => base({ ...s, entries: s.entries.map((e) => e.id === 'e104' ? { ...e, status: 'pending_approval', receipt: 'receipt-desert-office-supply.pdf', note: undefined } : e.id === 'e105' ? { ...e, status: 'pending_approval', receipt: undefined, note: undefined } : e), month: { checked: false, closed: false }, recon: { status: 'none', input: '', problems: [] } }, 'khadijah', 'overview'),
    steps: [
      { id: 'intro', title: 'Khadijah approves', body: 'Now you are Khadijah, the approver. Your job is to look at each entry Carly sent and decide: approve it, or send it back with a note.', why: 'Nothing counts in the books until you approve it.' },
      { id: 'list', target: 'for-me', title: 'Waiting for your approval', body: 'These entries are waiting for you.' },
      { id: 'open', target: 'entry-104', title: 'Open the first one', body: 'Open entry 104, the printer paper.', click: 'Click 104.', done: (s) => s.screen === 'entry' && s.entryId === 'e104', auto: [{ t: 'go', screen: 'entry', entryId: 'e104' }] },
      { id: 'lines', target: 'entry-lines', title: 'Read the entry', body: 'Check the date, the account and the amount. The amount should match the bank: $86.40.' },
      { id: 'docs', target: 'entry-docs', title: 'Is there a receipt?', body: 'Yes, a receipt is attached. That is what you want to see on every payment.' },
      { id: 'approve', target: 'approve', title: 'Approve it', body: 'Everything checks out.', click: 'Click Approve and post.', done: (s) => entryById(s, 'e104')?.status === 'posted', auto: [{ t: 'approve' }] },
      { id: 'back', target: 'nav-overview', title: 'Back to the list', body: 'Go back to see what is still waiting.', click: 'Click Overview.', done: (s) => s.screen === 'overview', auto: [{ t: 'go', screen: 'overview' }] },
      { id: 'open2', target: 'entry-105', title: 'Open the next one', body: 'Open entry 105, the power bill.', click: 'Click 105.', done: (s) => s.screen === 'entry' && s.entryId === 'e105', auto: [{ t: 'go', screen: 'entry', entryId: 'e105' }] },
      { id: 'docs2', target: 'entry-docs', title: 'No receipt', body: 'This one has no bill attached. Do not approve a payment you cannot see support for. Send it back.' },
      { id: 'reason', target: 'reject-reason', title: 'Write what to fix', body: 'Say plainly what is missing.', click: 'Type: Please attach the power bill.', done: (s) => s.rejectReason.trim().length >= 5 || entryById(s, 'e105')?.status === 'rejected', auto: [{ t: 'rejectReason', value: 'Please attach the power bill.' }] },
      { id: 'reject', target: 'reject', title: 'Send it back', body: 'The button says Reject. It sends the entry back to Carly with your note. Nothing is lost.', click: 'Click Reject.', done: (s) => entryById(s, 'e105')?.status === 'rejected', auto: [{ t: 'reject' }] },
      { id: 'end', title: 'Done', body: 'Carly will see your note, attach the bill and send it again. You approve it the next time.' },
    ],
  },
  {
    id: 'check-image', title: 'Find a check and its picture', who: 'both', minutes: 3,
    summary: 'See who a check was written to and look at the front and back.',
    start: (s) => base(s, 'khadijah', 'overview'),
    steps: [
      { id: 'intro', title: 'Check pictures', body: 'The bank statement often says only "CHECK 1001". The picture of the check shows who it was paid to. Books keeps the front and back of each check in the payee\'s folder.' },
      { id: 'payees', target: 'nav-payees', title: 'Open Landlords & vendors', body: 'Every landlord and vendor has a folder.', click: 'Click Landlords & vendors.', done: (s) => s.screen === 'payees', auto: [{ t: 'go', screen: 'payees' }] },
      { id: 'folder', target: 'payee-maple', title: 'Open a folder', body: 'Open the landlord.', click: 'Click Maple Street Properties.', done: (s) => s.screen === 'payee' && s.payeeId === 'maple', auto: [{ t: 'go', screen: 'payee', payeeId: 'maple' }] },
      { id: 'papers', target: 'payee-folder', title: 'Their papers', body: 'The W-9 and the lease live here, with their status.' },
      { id: 'payments', target: 'payee-payments', title: 'Payments and checks', body: 'Every payment to this landlord, with the check number and amount.' },
      { id: 'front', target: 'check-1001-front', title: 'Look at the front', body: 'Open the picture of check 1001.', click: 'Click front on check 1001.', done: (s) => s.check?.number === '1001' && s.check.side === 'front', auto: [{ t: 'showCheck', number: '1001', side: 'front' }] },
      { id: 'read', target: 'check-image', title: 'Read the check', body: 'You can see who it was paid to, the amount, the date and the memo. This is a made-up practice check.' },
      { id: 'backside', target: 'check-1001-back', title: 'Look at the back', body: 'The back shows how it was deposited.', click: 'Click back on check 1001.', done: (s) => s.check?.number === '1001' && s.check.side === 'back', auto: [{ t: 'showCheck', number: '1001', side: 'back' }] },
      { id: 'end', title: 'Done', body: 'If a check shows no picture, ask the bank for a copy and add it to the folder.' },
    ],
  },
  {
    id: 'personal', title: 'When money went to a personal account', who: 'carly', minutes: 5,
    summary: 'Flag it, say what it was, and attach the receipts.',
    start: (s) => base(resetLine(ensureImported(s), 'L5'), 'carly', 'month', { month: { checked: false, closed: false }, recon: { status: 'none', input: '', problems: [] } }),
    steps: [
      { id: 'intro', title: 'Organization money, personal account', body: 'Vizionz Sankofa money should not pay personal costs. If money moved to a personal account, Books needs to know what it was for: payroll, a reimbursement with receipts, or money owed back.', why: 'The year cannot close while money is owed back.' },
      { id: 'open', target: 'open-L5', title: 'Open the transfer', body: 'Find the $600.00 transfer to a personal checking account.', click: 'Click Open on the ONLINE TRANSFER line.', done: (s) => s.screen === 'line' && s.lineId === 'L5', auto: [{ t: 'go', screen: 'line', lineId: 'L5' }] },
      { id: 'flag', target: 'flag-personal', title: 'Flag it', body: 'This is not a normal expense. Mark it as a personal-account transfer.', click: 'Click Flag as personal transfer.', done: (s) => !!lineById(s, 'L5')?.personal, auto: [{ t: 'flagPersonal' }] },
      { id: 'banner', target: 'officer-banner', title: 'The orange note', body: 'An orange note now shows at the top of every Books screen until this transfer is explained.' },
      { id: 'class', target: 'personal-class', title: 'What was it?', body: 'Here the money paid back someone who bought bus passes for participants with a personal card.', click: 'Choose Reimbursement (receipts attached).', done: (s) => s.personalForm.classification === 'reimbursement', auto: [{ t: 'personalField', field: 'classification', value: 'reimbursement' }] },
      { id: 'purpose', target: 'personal-purpose', title: 'Write the purpose', body: 'One plain sentence.', click: 'Type: Bus passes for participants, paid with a personal card.', done: (s) => s.personalForm.purpose.trim().length >= 5 || lineById(s, 'L5')?.personal?.classification === 'reimbursement', auto: [{ t: 'personalField', field: 'purpose', value: 'Bus passes for participants, paid with a personal card' }] },
      { id: 'save', target: 'personal-save', title: 'Save it', body: 'Save the classification.', click: 'Click Save classification.', done: (s) => lineById(s, 'L5')?.personal?.classification === 'reimbursement', auto: [{ t: 'savePersonal' }] },
      { id: 'receipt', target: 'personal-receipt', title: 'Attach the receipts', body: 'A reimbursement needs the receipts.', click: 'Click Attach the sample receipt.', done: (s) => !!lineById(s, 'L5')?.personal?.receipt, auto: [{ t: 'attachReceipt', to: 'personal' }] },
      { id: 'end', title: 'Done', body: 'The orange note is gone. If you are ever unsure what a transfer was, flag it anyway and ask Khadijah.' },
    ],
  },
  {
    id: 'reconcile', title: 'Balance the bank account', who: 'both', minutes: 5,
    summary: 'Once a month, make sure Books and the bank statement agree to the penny.',
    start: (s) => base(codeAndPostEverything(s), 'carly', 'month', { recon: { status: 'none', input: '', problems: [] }, month: { checked: false, closed: false } }),
    steps: [
      { id: 'intro', title: 'Once a month: balance the bank', body: 'When the bank statement comes, compare it with Books. Every line should be coded and approved. For this lesson, all of November\'s lines are done for you.', why: 'If the bank and the books agree, the numbers can be trusted.' },
      { id: 'statement', target: 'statement', title: 'The bank statement', body: 'The November statement says the ending balance is $11,209.42.' },
      { id: 'type', target: 'recon-ending', title: 'Type the ending balance', body: 'Type the number exactly as it is on the statement.', click: 'Type 11,209.42', done: (s) => parseDollars(s.recon.input) === STATEMENT_ENDING_CENTS || s.recon.status !== 'none', auto: [{ t: 'reconInput', value: '11,209.42' }] },
      { id: 'prepare', target: 'recon-prepare', title: 'Prepare', body: 'Books compares the statement with the books.', click: 'Click Prepare.', done: (s) => s.recon.status !== 'none' && reconDifference(s) === 0, auto: [{ t: 'prepareRecon' }] },
      { id: 'zero', target: 'recon-result', title: 'Difference: $0.00', body: 'Zero means Books and the bank agree to the penny. If it is not zero, a line is missing or coded wrong. Find it before going on.' },
      { id: 'switch', target: 'who-khadijah', title: 'Hand it to Khadijah', body: 'A different person signs off than the one who prepared it.', click: 'Click Practice as Khadijah.', done: (s) => s.who === 'khadijah', auto: [{ t: 'who', who: 'khadijah' }] },
      { id: 'sign', target: 'recon-signoff', title: 'Sign off', body: 'Khadijah checks the difference is zero and signs off. This locks the month\'s bank lines.', click: 'Click Sign off and lock.', done: (s) => s.recon.status === 'signed_off', auto: [{ t: 'signOff' }] },
      { id: 'end', title: 'Done', body: 'The bank is balanced and locked for November.' },
    ],
  },
  {
    id: 'close-month', title: 'Close the month', who: 'khadijah', minutes: 3,
    summary: 'Lock a finished month so nothing changes by accident.',
    start: (s) => {
      const t = codeAndPostEverything(s)
      return base(t, 'khadijah', 'overview', { recon: { status: 'signed_off', input: '11,209.42', endingCents: STATEMENT_ENDING_CENTS, preparedBy: 'carly', problems: [] }, month: { checked: false, closed: false } })
    },
    steps: [
      { id: 'intro', title: 'Close the month', body: 'When the bank is signed off and nothing is waiting, Khadijah closes the month. A closed month takes no new entries.', why: 'Closed months keep last month\'s numbers from changing by accident.' },
      { id: 'months', target: 'nav-periods', title: 'Open Months', body: 'Months are listed here.', click: 'Click Months.', done: (s) => s.screen === 'periods', auto: [{ t: 'go', screen: 'periods' }] },
      { id: 'check', target: 'check-month', title: 'Check the month', body: 'Books lists anything that would stop the close.', click: 'Click Check month.', done: (s) => s.month.checked, auto: [{ t: 'checkMonth' }] },
      { id: 'list', target: 'month-checklist', title: 'All clear', body: 'Every item has a check mark, so the month is ready.' },
      { id: 'close', target: 'close-month', title: 'Close it', body: 'In practice this is safe to do.', click: 'Click Close month.', done: (s) => s.month.closed, auto: [{ t: 'closeMonth' }] },
      { id: 'end', title: 'Done', body: 'In the real Books, a closed month can only be reopened by an approver, with a written reason, and that is recorded. Never reopen a real month just to practice.' },
    ],
  },
  {
    id: 'reports', title: 'Reports and the Form 990 numbers', who: 'both', minutes: 4,
    summary: 'Read the yearly statements and find the numbers the CPA uses for the Form 990.',
    start: (s) => base(s, 'khadijah', 'overview', { cpaClicked: false }),
    steps: [
      { id: 'intro', title: 'Reports', body: 'Books turns approved entries into the reports the board, funders and the CPA need. The Vizionz Sankofa year runs January through December.' },
      { id: 'open', target: 'nav-reports', title: 'Open Reports', body: 'Reports are in the menu.', click: 'Click Reports.', done: (s) => s.screen === 'reports', auto: [{ t: 'go', screen: 'reports' }] },
      { id: 'warnings', target: 'report-warnings', title: 'Read the yellow notes first', body: 'Anything listed here must be fixed before anyone else sees the reports, like entries still waiting for approval.' },
      { id: 'activities', target: 'activities', title: 'Money in and money out', body: 'This shows what came in, what went out, and the change for the year so far.' },
      { id: 'functional', target: 'functional', title: 'The Form 990 table', body: 'Each cost is split into program, management and fundraising, next to the Form 990 line it goes on. This is the table the CPA uses.' },
      { id: 'share', target: 'program-share', title: 'Program share', body: 'The share of spending that went to programs. Funders and the board often ask for this number.' },
      { id: 'cpa', target: 'cpa-packet', title: 'The CPA packet', body: 'One download with everything the CPA asks for.', click: 'Click Download the CPA packet.', done: (s) => s.cpaClicked, auto: [{ t: 'cpaPacket' }] },
      { id: 'end', title: 'You finished the lessons', body: 'You have practiced every everyday job in Books. Go back to the lesson list to repeat any of them, or start over with fresh sample data.' },
    ],
  },
]

/** All words shown to the learner, for checks. */
export function practiceText(): string {
  return JSON.stringify({ SAMPLE_SENTENCE, LESSONS: LESSONS.map((l) => ({ ...l, start: undefined, steps: l.steps.map((s) => ({ ...s, done: undefined, auto: undefined })) })), PEOPLE, ACCOUNTS, FUNDS, BUDGET_LINES, PAYEES, CHECKS, EARLIER_LINES, NEW_LINES, SAMPLE_FILE })
}
