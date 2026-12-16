# Accounting Phase 0: setup and data load

Phase 0 of the in-house books (plan v2, approved Dec 14 2026). It adds the
setup tables and the tools that load existing records. It does **not** post
journal entries, close periods, reconcile, create upload links or run reports;
those are Phases 1 to 5.

## What is in this repository

| Piece | Where |
|---|---|
| Finance tables, roles, row-level security, encrypted tax IDs, private file storage | `supabase/migrations/20261214000100_vs_finance_foundation.sql` |
| Starting chart of accounts (Form 990 aligned, 51 accounts) | `supabase/migrations/20261214000200_vs_finance_chart_of_accounts.sql` |
| Database tests (fake data) | `supabase/tests/finance-foundation-tests.sql` (run by `supabase/tests/run-local.sh`) |
| Source-file parsers and load builder | `lib/finance/` (unit tests in `lib/finance/__tests__/`) |
| Builds the ready-to-paste load files | `scripts/finance/build-phase0-load.ts` |
| Copies saved check images into private storage | `scripts/finance/upload-check-images.ts` |

No organization records are kept in this repository. The load files contain
real records, so the builder refuses to write them (or read its config) inside
the repository.

## Finance roles

Separate from the participant access roles. Nobody sees finance data until a
row exists in `vs_fin_members`.

| Role | Can |
|---|---|
| finance_admin | manage finance members (never their own row) and settings; reveal a full tax ID |
| approver | approve documents; reveal a full tax ID |
| enterer | add payees and documents; record a tax ID |
| bookkeeper | everything an enterer can, plus chart of accounts, funds, bank accounts and imports; reveal a full tax ID; cannot approve |
| reviewer | read only |

No one can approve a document they uploaded. Imported bank lines cannot be
edited or deleted. A check with an unknown payee cannot carry a payee until
someone marks how it was identified. Finance rows cannot be deleted from the
app. Every change is written to the audit log; a tax ID never is.

## Order to run (SQL editor, one file at a time)

1. `20261214000100_vs_finance_foundation.sql`
2. `20261214000200_vs_finance_chart_of_accounts.sql`
3. The numbered load files built by `build-phase0-load.ts`, in order, ending
   with the read-only `*-verify.sql` (every row should say OK).

Every file is safe to run twice.

## Still open after Phase 0

- Fiscal year start and books start date (`vs_fin_settings`) are empty until
  confirmed; the opening-balance entry is posted in Phase 1 once they are.
- Grant funds are created only for grants already marked awarded or closed;
  restriction and federal status stay unconfirmed until the award documents are on file.
- Scanned statements are marked not verified until checked against bank originals.
