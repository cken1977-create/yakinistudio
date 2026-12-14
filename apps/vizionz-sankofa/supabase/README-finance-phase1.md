# Books, Phase 1: the core ledger

Run after the two Phase 0 finance migrations, one file at a time in the SQL editor:

1. `migrations/20261214000300_vs_finance_ledger.sql`

It is safe to run again (every object is created only if missing or replaced in place).

## What it adds

- **Journal entries and lines** (`vs_fin_journal_entries`, `vs_fin_journal_lines`). Amounts are whole cents. Every line names an account and a fund. Expense lines name program, management or fundraising.
- **Posting rules.** To leave draft, an entry needs two or more lines, equal debits and credits, a non-zero amount, every fund balancing on its own (accounts 1170 Due from other funds / 2170 Due to other funds carry money between funds), active accounts, open funds and an open month. A deferred check refuses any unbalanced entry outside draft, even from the database owner.
- **Approvals and separation of duties.** Entries move only through functions: submit, recall, approve, reject (reason required). Only the approver role posts. Nobody can approve or reject an entry they entered or submitted. That is also a table rule, so the record can never show it.
- **Immutable posting.** Posted and rejected entries and their lines cannot be edited or deleted by anyone, including the database owner. Mistakes are fixed with a reversal.
- **Reversals.** Creates a mirror entry (debits and credits swapped) that goes straight to approval. One live reversal per entry. A reversal cannot be reversed or edited.
- **Months and locks** (`vs_fin_periods`, `vs_fin_period_events`). The approver or the bookkeeper closes a month once it has no drafts or waiting entries. Nothing posts into a closed month. Only the approver reopens, and the reason is kept. Month history is append-only.
- **Trial balance** (`vs_fin_trial_balance(from, to, fund)`), posted entries only.
- **Support documents** can now attach to a journal entry.
- **Audit log.** All four new tables write every insert, update and delete to the existing audit log with who did it.

## Screens

`/admin/books` (overview and approval queue), `/admin/books/entries/new`, `/admin/books/entries/[id]`, `/admin/books/periods`, `/admin/books/trial-balance`. They run as the signed-in person, so the database decides what each finance role can do.

## Tests

`bash supabase/tests/run-local.sh` against a local throwaway database runs `tests/finance-ledger-tests.sql` (fake people and amounts only).
