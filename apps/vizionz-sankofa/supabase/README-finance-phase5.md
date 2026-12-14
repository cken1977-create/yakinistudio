# Books — Phase 5: reports and audit close

Run after Phase 4 (`20261214000600_vs_finance_payee_folders.sql`), one file, in the SQL editor:

1. `supabase/migrations/20261214000700_vs_finance_reports_close.sql`

The file is idempotent (safe to run twice). It adds no data.

## What it adds

- Fiscal year helpers that read `vs_fin_settings.fiscal_year_start_month`. While that is empty, July 1 is assumed and every screen and export says so.
- The four statements as read-only functions: financial position, activities (by net-asset class), functional expenses, cash flows (indirect method).
- SEFA (federal awards; awards not yet confirmed federal or not are listed separately) with the single audit threshold ($750,000 for years starting before 2024-10-01, $1,000,000 after).
- Funder packet pieces: period budget vs actual per award and every cost with its support count. `vs_fin_awards.funder_report_key` ties an award to a program report.
- CPA packet pieces: general ledger with who entered and approved each entry, support document index, open items.
- Year close: `vs_fin_close_year` (approver only) checks blockers, then locks the year and keeps a balance snapshot. `vs_fin_reopen_year` needs a reason. History is append-only. While a year is closed its months cannot be reopened and the fiscal start month cannot change.
- No closing entries are posted; net assets roll forward by calculation.

## Before the first year close

- Confirm the fiscal year start month (finance admin, Reports screen).
- Mark every award with spending as federal or not (Grants).
- Tie each award to its program report on its funder packet (optional).

## Tests

`bash supabase/tests/run-local.sh` now includes `tests/finance-reports-tests.sql` (fake fiscal year 2031 data only).
