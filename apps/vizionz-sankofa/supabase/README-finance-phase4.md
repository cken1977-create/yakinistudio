# Books, phase 4: landlord and vendor folders, private records links, 1099 tracker

Run after the phase 0–3 finance files, one file at a time, in the SQL editor:

1. `migrations/20261214000600_vs_finance_payee_folders.sql`

The file is idempotent (safe to run twice). It adds no real records.

## What it adds

- Folder pieces: signed/ends dates on documents, linked units and participants (`vs_fin_payee_units`),
  details sent by a landlord waiting for review (`vs_fin_payee_change_requests`, tax ID encrypted).
- Private records links (`vs_fin_upload_links`): only a SHA-256 of the token is stored; one open link per folder;
  30 days at most; can be turned off; upload count and size caps. Every use is written to `vs_fin_link_events`
  (append-only, hashed caller address, never field values).
- Link functions (`vs_fin_link_view / submit_info / start_upload / finish_upload`) can be called only by the
  server (service role), never with the public key. Unknown, expired and turned-off links get the same answer.
  Throttling: 60 uses per link per 10 minutes; an address with 10 bad-link tries in 15 minutes is blocked.
- Staff approval: link uploads land as "pending review"; only an approver (not the uploader) approves; approving a
  W-9 or agreement marks the folder's status. Landlord details apply only when an approver approves them.
- `vs_fin_1099_tracker(year)` and `vs_fin_payee_payments`: checks, coded bank lines and posted entries per payee;
  card payments are left out. Thresholds: 2024 and 2025 $600; 2026 $2,000 (federal change for payments after
  Dec 31 2025; CPA to confirm). The $600 flag is kept beside it.

## Server setting

The public link API uses the server-only database key that the app already uses. Optional:
`RECORDS_LINK_IP_KEY` (any long random value) keys the caller-address hash; without it the server key is used.

## Nothing is sent

Staff make a link on the folder page; it is shown once to copy. The app does not email or text anyone.
