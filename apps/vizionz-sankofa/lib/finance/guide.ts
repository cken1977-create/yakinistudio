// The Books admin guide and hands-on training, as plain data so the screens
// render it and tests can check every link and every word.
//
// Written for Khadijah (approver) and whoever enters and keeps the books.
// No real people's records, amounts or account numbers belong in here.

export type GuideSection = { id: string; title: string; who: string; body: string[]; links: { label: string; href: string }[] }
export type TrainingStep = { id: string; title: string; href: string; doThis: string[]; check: string; practice: boolean }
export type TrainingModule = { id: string; title: string; minutes: number; steps: TrainingStep[] }

export const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: 'roles', title: 'Who does what', who: 'Everyone',
    body: [
      'Approver (Khadijah): approves entries, signs off bank reconciliations, closes months and the year, and is the only one who can reopen them.',
      'Enterer (Carly): types in entries, bills and receipts and sends them for approval. Nothing an enterer types counts until an approver approves it.',
      'Bookkeeper: enters, matches bank lines, prepares reconciliations and closes months. A bookkeeper can never approve their own work.',
      'Reviewer: can read everything and change nothing (for a board treasurer or the CPA).',
      'Finance admin (Clarence): gives people their finance role and sets the fiscal year. The admin role alone does not approve money.',
    ],
    links: [{ label: 'Books overview', href: '/admin/books' }, { label: 'Practice lessons (sample data)', href: '/admin/books/practice' }],
  },
  {
    id: 'weekly', title: 'Every week', who: 'Enterer or bookkeeper, then the approver',
    body: [
      'Bring in the bank lines and match each one to an entry, a bill payment or a grant payment.',
      'Attach the receipt, invoice or lease to every cost. A cost with no support shows "none" in red on funder packets.',
      'Code each cost to a grant budget line and to program, management or fundraising.',
      'Approver: open the overview, read each entry waiting for you, then approve or send it back with a reason.',
    ],
    links: [{ label: 'Banking', href: '/admin/books/banking' }, { label: 'New entry', href: '/admin/books/entries/new' }, { label: 'Bills', href: '/admin/books/bills' }],
  },
  {
    id: 'monthly', title: 'Every month', who: 'Bookkeeper prepares, approver signs off',
    body: [
      'Reconcile each bank account to its statement. The difference must be zero and every bank line must be matched.',
      'A different person signs off than the one who prepared it.',
      'Send grant requests (requisitions) for the month and record each payment when it lands in the bank.',
      'Close the month. A closed month takes no new entries; fixing it means the approver reopens it with a reason, and that is logged.',
    ],
    links: [{ label: 'Banking', href: '/admin/books/banking' }, { label: 'Grants', href: '/admin/books/grants' }, { label: 'Months', href: '/admin/books/periods' }],
  },
  {
    id: 'personal', title: 'Personal money and the organization', who: 'Approver',
    body: [
      'Never pay a personal cost from the organization account. If it happens, record it as a personal transfer; it shows as money owed back to the organization until it is repaid.',
      'The year cannot close while anything is still owed back.',
    ],
    links: [{ label: 'Personal transfers', href: '/admin/books/banking/personal' }],
  },
  {
    id: 'payees', title: 'Landlords, vendors and 1099s', who: 'Bookkeeper',
    body: [
      'Every landlord and vendor has a folder: W-9, lease or agreement, and contact details. Send them a secure upload link instead of collecting papers by text or email.',
      'Tax ID numbers are hidden. Seeing a full number is logged.',
      'In January, open the 1099 tracker for the calendar year and download the worksheet for the CPA.',
    ],
    links: [{ label: 'Landlords and vendors', href: '/admin/books/payees' }, { label: '1099 tracker', href: '/admin/books/1099' }],
  },
  {
    id: 'reports', title: 'Reports for the board, funders and the CPA', who: 'Approver',
    body: [
      'Financial statements: financial position, activities, functional expenses and cash flows for the fiscal year. Yellow warnings at the top mean something must be fixed before anyone else sees them.',
      'SEFA: spending on federal awards. If federal spending reaches the single audit threshold, tell the CPA right away. Awards nobody has confirmed as federal or not are listed separately.',
      'Funder packet: for one award and any dates, budget vs actual, each cost with its support, requests and payments, and program counts.',
      'CPA packet: one download with everything the CPA asks for. The support files themselves stay in the app; the packet lists each one.',
    ],
    links: [{ label: 'Reports', href: '/admin/books/reports' }, { label: 'Financial statements', href: '/admin/books/reports/statements' }, { label: 'SEFA', href: '/admin/books/reports/sefa' }],
  },
  {
    id: 'year-end', title: 'Closing the year', who: 'Approver',
    body: [
      'The fiscal year start month must be confirmed first (from the last Form 990 or board records). Until then every report says July 1 is assumed.',
      'Open Reports and read the open items for the year. Everything marked as blocking the close must be fixed: every month closed, nothing waiting for approval, nothing owed back, restricted spending released, and every award with spending marked federal or not.',
      'Type CLOSE and close the year. All of its months lock and a snapshot of every balance is kept.',
      'If the CPA needs a change after the close, reopen the year with a reason, make the change, and close it again. Both steps are kept in the history.',
      'Then download the CPA packet for that year.',
    ],
    links: [{ label: 'Reports and year-end', href: '/admin/books/reports' }, { label: 'Months', href: '/admin/books/periods' }],
  },
]

export const TRAINING: TrainingModule[] = [
  {
    id: 'find-your-way', title: 'Find your way around', minutes: 10,
    steps: [
      { id: 'overview', title: 'Open the Books overview', href: '/admin/books', doThis: ['Find your finance role at the top right.', 'Look at the list of entries waiting for approval.'], check: 'You can say which role you have.', practice: true },
      { id: 'trial', title: 'Read the trial balance', href: '/admin/books/trial-balance', doThis: ['Pick this month.', 'Find the bank account line and compare it with what the bank shows today.'], check: 'Debits equal credits at the bottom.', practice: true },
    ],
  },
  {
    id: 'approve', title: 'Approve or send back an entry', minutes: 15,
    steps: [
      { id: 'open-entry', title: 'Open an entry waiting for you', href: '/admin/books', doThis: ['Open one entry waiting for approval.', 'Check the date, the accounts, the grant line and that a receipt is attached.'], check: 'You know what the money was for and have seen its support.', practice: true },
      { id: 'decide', title: 'Approve it, or send it back with a reason', href: '/admin/books', doThis: ['If anything is missing, send it back and write what to fix.', 'If it is right, approve it.'], check: 'The entry shows as posted or sent back.', practice: true },
    ],
  },
  {
    id: 'bank', title: 'Sign off a bank reconciliation', minutes: 20,
    steps: [
      { id: 'bank-open', title: 'Open the bank month', href: '/admin/books/banking', doThis: ['Open last month for the main account.', 'Compare the statement ending balance with the paper or downloaded statement.'], check: 'The difference is zero and no lines are unmatched.', practice: true },
      { id: 'bank-sign', title: 'Sign off', href: '/admin/books/banking', doThis: ['Sign off only a reconciliation someone else prepared.'], check: 'It shows as signed off with your name.', practice: true },
    ],
  },
  {
    id: 'grants', title: 'Grants and funder packets', minutes: 20,
    steps: [
      { id: 'award', title: 'Read an award', href: '/admin/books/grants', doThis: ['Open one award.', 'Check the amount, the dates and whether the money is federal. "Not confirmed" means someone must check the award letter.'], check: 'You know which items still need the award letter.', practice: true },
      { id: 'packet', title: 'Build a funder packet', href: '/admin/books/reports', doThis: ['Under Funder packets, open the packet for one award.', 'Set the dates to one month and print it.'], check: 'Every cost shows its support, or you have a list of what is missing.', practice: true },
    ],
  },
  {
    id: 'reports', title: 'Statements and the CPA packet', minutes: 20,
    steps: [
      { id: 'statements', title: 'Read the four statements', href: '/admin/books/reports/statements', doThis: ['Read any yellow warnings first.', 'Find total assets, the change in net assets, and the program share of expenses.'], check: 'There are no warnings, or you know who will fix each one.', practice: true },
      { id: 'sefa', title: 'Check the SEFA', href: '/admin/books/reports/sefa', doThis: ['Compare federal spending with the single audit threshold.'], check: 'You know whether to warn the CPA about a single audit.', practice: true },
      { id: 'cpa', title: 'Download the CPA packet', href: '/admin/books/reports', doThis: ['Download the packet for last fiscal year and open the README.'], check: 'The README lists every file and any open items.', practice: true },
    ],
  },
  {
    id: 'close', title: 'Month and year close (read, do not practice)', minutes: 15,
    steps: [
      { id: 'month-close', title: 'How a month closes', href: '/admin/books/periods', doThis: ['Read which months are closed and who closed them.', 'Do not reopen a month for practice; every reopen is logged and needs a reason.'], check: 'You can explain why a closed month takes no new entries.', practice: false },
      { id: 'year-close', title: 'How the year closes', href: '/admin/books/reports', doThis: ['Read the open items for the year.', 'Do not close the year for practice. Close it only once the CPA is ready and nothing blocks it.'], check: 'You can name what still blocks the close.', practice: false },
    ],
  },
]

/** Every in-app link the guide and training point at (for tests and the screens). */
export function guideHrefs(): string[] {
  return [...new Set([...GUIDE_SECTIONS.flatMap((s) => s.links.map((l) => l.href)), ...TRAINING.flatMap((m) => m.steps.map((s) => s.href))])]
}

/** All the words in the guide and training, for checks. */
export function guideText(): string {
  return JSON.stringify({ GUIDE_SECTIONS, TRAINING })
}
