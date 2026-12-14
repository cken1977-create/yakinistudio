# Books, Phase 3: grant control

Run after the Phase 2 banking migration, one file at a time in the SQL editor:

1. `migrations/20261214000500_vs_finance_grants.sql`

Safe to run again. It replaces three earlier functions: the posting rules (`fin_entry_problems`), bank-line coding (`vs_fin_code_bank_line`) and the month-close blockers. If an earlier phase's file is ever re-run by itself, run this file again afterward.

## What it adds

- **Awards.** Each grant or contract gets one award tied to one fund. An award records:
  - funder, kind, how it pays, amount and period;
  - the income account and any gross receipts tax rate;
  - whether the amount and dates are confirmed. "Federal" can be left unknown.
- **Budgets.** Budget lines per award, each marked confirmed or an estimate.
  - The lines must add up to the award.
  - An approver who did not write or change any line approves the budget. After that, the lines and the award amount are locked. Reopening takes an approver or bookkeeper and a reason, and every approve and reopen is kept.
- **Rules on every posted cost** (expense or equipment), whether from a journal entry, a coded bank line, a bill or a split:
  - A cost on an award's fund needs one of that award's approved budget lines.
  - The cost has to fall inside the award period, and the award can't be closed.
  - A line can't go over its budget. The message names the line and the amount over.
  - Restricted funds can't lend money to other funds.
  - Reversals are exempt so mistakes can always be undone.
- **Requisitions and reimbursement requests**, one per funder billing:
  1. Drafted.
  2. Prepared, which books the receivable (Dr 1100, Cr income, Cr 2120 tax).
  3. Signed and submitted by an approver who did not prepare it.
  4. Paid in full or in part.
  - **If denied,** the funder's reason is recorded, then the fix, then it is resubmitted. Every step is kept in order. The attempt count goes up each time.
  - **Checks before submitting:** billing period inside the award, total requests not over the award, no billing the same period twice, and tax equal to the award's rate.
  - **Payments** are picked from the imported deposit, which codes that bank line. Overpayments need a note and go to 2200.
  - **Past requisitions** from before the books can be loaded by the administrator. They are marked "from past records", since their receivable was never booked. Their payment is recorded as income when it arrives.
- **Bills (payables).**
  1. Entered once, with an invoice number checked for duplicates per payee.
  2. Approved by someone other than the person who entered them. Approval posts Dr cost, Cr 2000.
  3. Paid by matching the bank payment of exactly the bill amount. The invoice on the bill counts as the receipt for that payment.
  - Bills can be sent back or voided at any step before payment.
- **Payroll and shared-cost splits.** A plan gives each grant a percent share, with its budget line. The shares must total 100%. The plan is approved by someone other than its author. Using a plan moves that share of a cost already booked onto each grant: the grant fund owes the paying fund (2170/1170).
- **Release from restriction.** Drafted from allowable costs already posted to a restricted fund and not yet released (Dr 3100, Cr 3000). It can never be more than those costs.
- **Reports.** Budget vs actual per award: budget, posted, waiting approval, left, and percent used against percent of the period gone. Plus an award summary of spent, requested, received, owed and denials.
- **Close lock.** A month can't close while any grant cost there has no budget line. This is added to the Phase 1 and 2 blockers.
- **Security.** RLS and the audit log cover every new table. Event and payment history can only be added to, never changed.

## Screens

- **Books → Grants:** the award list and a set-up form.
- **Award page:** budget vs actual, budget lines, approve or reopen, requisitions, and release.
- **Requisition page:** prepare, sign, deny, fix and resubmit, record payment, withdraw, attach support.
- **Books → Bills:** enter, submit, approve, send back, pay, void, attach the invoice.
- **Books → Splits:** allocation plans.
- **Entry form and bank-line coding:** both now have a grant budget line column.

## Loading real figures

Real awards, budgets and past invoices are **not** in this repo. They are in a private setup file kept with the other private load files. Run it after this migration.
