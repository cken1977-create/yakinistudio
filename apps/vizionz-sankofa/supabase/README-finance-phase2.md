# Books, Phase 2: banking

Run after the Phase 1 ledger migration, one file at a time in the SQL editor:

1. `migrations/20261214000400_vs_finance_banking.sql`

Safe to run again. It also replaces the Phase 1 month-close function with one that adds the banking close lock, so if the Phase 1 file is ever re-run on its own, run this file again after it.

## What it adds

- **Our accounts vs. personal accounts.** Bank accounts are marked `organization` (ours, imported and reconciled) or `personal` (someone's personal account that money moves to or from; never imported, never holds our cash). Each of our accounts gets its own ledger cash account, 1010 plus the last 4 digits.
- **Import in the app** for any bank: First National Bank export, Wells Fargo CSV download, or any CSV with Date / Description / Amount (or Debit and Credit). The same file twice is recognized. Overlapping downloads skip lines already on file. No line can land in a closed or signed-off month, not even from the database owner. Re-running an earlier load quietly skips lines that are already there.
- **Coding bank lines.** A bank line becomes a draft journal entry. The bank side is added automatically and split by fund, then it goes through the normal approval. Categories are enforced:
  - Expense: money out only.
  - Income: money in only.
  - Bank fee: 5900.
  - Transfer to an unnamed account: 1190.
  - Transfer between our accounts: must land in another of our accounts; booked as a transfer, never income or expense.
  - Personal transfer: must be flagged first.
  An existing entry can also be matched to its bank lines, which must add up exactly. Matches are history: they can only be ended with a reason, and rejected or reversed entries free the line.
- **Personal-transfer controls.** Each one must be one of these (the account it is coded to must fit):
  - Payroll (wages or accrued payroll).
  - Reimbursement (receipts attached).
  - Officer advance or loan (board approval document on file and reviewed; 1160 / 2400).
  - Repayment (1150 / 1160).
  - Due from officer (1150).
  Lines that mention a personal account's last 4 digits are suggested automatically. Due from officer, advances and open transfers show on every Books screen until cleared.
- **Reconciliation per account per month.** Prepared by an enterer or the bookkeeper. Signed off by an approver who did not prepare it, after a fresh re-check. Then locked; reopening is approver-only with a reason, and the history is append-only. It checks:
  - Book balance = statement ending + entries not yet on the statement.
  - Every bank line through month end is coded to a posted entry.
  - Beginning + imported lines = ending (catches a missing line).
  - Agreement with the imported statement totals and last month's signed ending.
- **Close lock.** A month cannot close while any of these is open:
  - Drafts or unapproved entries.
  - Any of our accounts with activity or a statement that month lacks a signed reconciliation.
  - Any bank line is uncoded.
  - Any outflow lacks payee + receipt + coded account and fund. A receipt or invoice on the entry, line or check counts, and so does a lease or payment agreement on file for the payee. Own-account transfers, bank fees and personal transfers follow their own rules.
  - Money sits in 1190 or 2900.
  - A personal transfer is unresolved.
  The Months screen shows this checklist for any month.
- **Receipts and board approvals** upload from the bank-line screen into the private finance folder.

## Screens

`/admin/books/banking`, `/admin/books/banking/[account]?month=YYYY-MM`, `/admin/books/banking/lines/[id]`, `/admin/books/banking/personal`, and the close checklist on `/admin/books/periods`.

## Tests

`bash supabase/tests/run-local.sh` runs `tests/finance-banking-tests.sql` (fake banks and amounts only).
