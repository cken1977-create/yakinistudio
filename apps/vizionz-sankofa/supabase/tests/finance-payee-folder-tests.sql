-- Accounting Phase 4: payee folders, secure upload links, staff review, 1099 tracker.
-- The upload link is internet-facing, so most checks here are about abuse:
-- hashed single-purpose tokens, expiry, revocation, throttling, file checks,
-- no data across payees, every use logged, nothing complete without review.
-- Runs after finance-grants-tests.sql. Fake people, fake landlords, fake money.
\set ON_ERROR_STOP on
SET client_min_messages = notice;
\set ip1 '1111111111111111111111111111111111111111111111111111111111111111'
\set ip2 '2222222222222222222222222222222222222222222222222222222222222222'
\set ip3 '3333333333333333333333333333333333333333333333333333333333333333'
\set sha 'abababababababababababababababababababababababababababababababab'

CREATE OR REPLACE FUNCTION vs_test.payee(p_slug text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT id FROM public.vs_fin_payees WHERE slug = p_slug $$;
CREATE OR REPLACE FUNCTION vs_test.needs(p_slug text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT coalesce(string_agg(item || ':' || state, ',' ORDER BY item), '') FROM vs_private.fin_payee_needs(vs_test.payee(p_slug)) $$;
CREATE OR REPLACE FUNCTION vs_test.events(p_slug text, p_action text, p_outcome text) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT count(*) FROM public.vs_fin_link_events WHERE payee_id = vs_test.payee(p_slug) AND action = p_action AND outcome = p_outcome $$;
CREATE OR REPLACE FUNCTION vs_test.active_link(p_slug text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT id FROM public.vs_fin_upload_links WHERE payee_id = vs_test.payee(p_slug) AND status = 'active' $$;
CREATE OR REPLACE FUNCTION vs_test.participants_like(p text) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT least(10, count(*)) FROM public.participants WHERE deleted_at IS NULL
     AND (first_name ILIKE p || '%' OR last_name ILIKE p || '%' OR preferred_name ILIKE p || '%') $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA vs_test TO authenticated, service_role;
GRANT USAGE ON SCHEMA vs_test TO service_role;

-- Fake payees, a fake bank account and fake payments (2024).
INSERT INTO public.vs_fin_payees (slug, display_name, payee_kind) VALUES
  ('fake-landlord-a', 'Fake Landlord A', 'landlord'),
  ('fake-landlord-b', 'Fake Landlord B', 'landlord'),
  ('fake-vendor-c', 'Fake Vendor C', 'vendor')
ON CONFLICT (slug) DO NOTHING;
INSERT INTO public.vs_fin_payees (slug, display_name, payee_kind, w9_status, agreement_status, email, address_line1, city, state, postal_code)
VALUES ('fake-gov-d', 'Fake County D', 'government', 'not_needed', 'not_needed', 'ap@county.example.test', '1 Main St', 'Faketown', 'NM', '87101')
ON CONFLICT (slug) DO NOTHING;
INSERT INTO public.vs_fin_bank_accounts (code, display_name, institution, account_last4) VALUES ('fake-p4', 'Fake P4', 'Fake Bank', '4004')
ON CONFLICT (code) DO NOTHING;
INSERT INTO public.vs_fin_bank_transactions (bank_account_id, source_key, posted_on, description, amount_cents, txn_type, check_number) VALUES
  ((SELECT id FROM vs_fin_bank_accounts WHERE code = 'fake-p4'), 'p4-1', '2024-03-05', 'CHECK 9001', -40000, 'check', '9001'),
  ((SELECT id FROM vs_fin_bank_accounts WHERE code = 'fake-p4'), 'p4-2', '2024-03-06', 'CHECK 9002', -99900, 'check', '9002')
ON CONFLICT DO NOTHING;
INSERT INTO public.vs_fin_bank_transactions (bank_account_id, source_key, posted_on, description, amount_cents, txn_type, payee_id) VALUES
  ((SELECT id FROM vs_fin_bank_accounts WHERE code = 'fake-p4'), 'p4-3', '2024-04-05', 'ONLINE TRANSFER RENT', -30000, 'debit', vs_test.payee('fake-landlord-a')),
  ((SELECT id FROM vs_fin_bank_accounts WHERE code = 'fake-p4'), 'p4-4', '2024-05-01', 'PURCHASE AUTHORIZED ON 05/01 FAKE STORE CARD 1234', -70000, 'debit', vs_test.payee('fake-vendor-c'))
ON CONFLICT DO NOTHING;
INSERT INTO public.vs_fin_checks (bank_account_id, check_number, posted_on, amount_cents, payee_id, payee_status, bank_transaction_id, image_status)
SELECT a.id, '9001', '2024-03-05', 40000, vs_test.payee('fake-landlord-a'), 'identified_from_image', t.id, 'front_and_back'
FROM vs_fin_bank_accounts a JOIN vs_fin_bank_transactions t ON t.bank_account_id = a.id AND t.source_key = 'p4-1' WHERE a.code = 'fake-p4'
ON CONFLICT DO NOTHING;
INSERT INTO public.vs_fin_checks (bank_account_id, check_number, posted_on, amount_cents, payee_status, bank_transaction_id)
SELECT a.id, '9002', '2024-03-06', 99900, 'unknown', t.id
FROM vs_fin_bank_accounts a JOIN vs_fin_bank_transactions t ON t.bank_account_id = a.id AND t.source_key = 'p4-2' WHERE a.code = 'fake-p4'
ON CONFLICT DO NOTHING;
INSERT INTO public.vs_fin_documents (check_id, payee_id, doc_type, storage_path, file_name, status)
SELECT c.id, c.payee_id, 'check_image_front', 'checks/fake-9001/front.png', 'front.png', 'on_file'
FROM vs_fin_checks c WHERE c.check_number = '9001' ON CONFLICT DO NOTHING;

-- ─── Folder: what is missing ────────────────────────────────────────────────
SELECT vs_test.ok(vs_test.needs('fake-landlord-a') = 'agreement:missing,contact:missing,tax_id:missing,w9:missing',
  'a new landlord is missing a W-9, an agreement, contact details and a tax ID');
SELECT vs_test.ok(vs_test.needs('fake-vendor-c') = 'contact:missing,tax_id:missing,w9:missing',
  'a vendor is not asked for a lease');
SELECT vs_test.ok(vs_test.needs('fake-gov-d') = '', 'a government payee with full contact details needs nothing');

-- ─── Making links ───────────────────────────────────────────────────────────
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b05', 'fin.reviewer@example.test');
SELECT vs_test.fails($$SELECT vs_fin_create_upload_link(vs_test.payee('fake-landlord-a'))$$, 'the reviewer cannot make upload links');
SELECT vs_test.login('00000000-0000-0000-0000-0000000000e1', 'test.exec@example.test');
SELECT vs_test.fails($$SELECT vs_fin_create_upload_link(vs_test.payee('fake-landlord-a'))$$, 'staff without a finance role cannot make upload links');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$SELECT vs_fin_create_upload_link(vs_test.payee('fake-landlord-a'), NULL, 31)$$, 'a link cannot last more than 30 days');
SELECT vs_test.fails($$SELECT vs_fin_create_upload_link(vs_test.payee('fake-landlord-a'), ARRAY['bank_statements'])$$,
  'a link can only ask for W-9, agreement, contact or tax ID');
SELECT vs_test.fails($$SELECT vs_fin_create_upload_link(vs_test.payee('fake-gov-d'))$$, 'no link is made when nothing is missing');
SELECT vs_fin_create_upload_link(vs_test.payee('fake-landlord-a'), NULL, 14, 'first link') AS tok_a_old \gset
SELECT vs_fin_create_upload_link(vs_test.payee('fake-landlord-a'), NULL, 14) AS tok_a \gset
SELECT vs_fin_create_upload_link(vs_test.payee('fake-landlord-b'), ARRAY['w9', 'agreement']) AS tok_b \gset
SELECT vs_fin_create_upload_link(vs_test.payee('fake-vendor-c'), ARRAY['contact'], 7) AS tok_c \gset
SELECT vs_test.ok(:'tok_a' ~ '^[A-Za-z0-9_-]{43}$' AND :'tok_a' <> :'tok_a_old', 'each link gets a fresh 256-bit URL-safe token');
SELECT vs_test.ok((SELECT count(*) = 1 FROM vs_fin_upload_links WHERE payee_id = vs_test.payee('fake-landlord-a') AND status = 'active')
  AND (SELECT revoke_reason = 'Replaced by a new link' FROM vs_fin_upload_links WHERE note = 'first link'),
  'a new link replaces the payee''s earlier link (one active link per payee)');
SELECT vs_test.ok((SELECT requested_items @> ARRAY['w9', 'agreement', 'contact', 'tax_id'] AND cardinality(requested_items) = 4
  FROM vs_fin_upload_links WHERE id = vs_test.active_link('fake-landlord-a')), 'with no items chosen, the link asks for exactly what is missing');
SELECT vs_test.ok((SELECT expires_at BETWEEN now() + interval '13 days 23 hours' AND now() + interval '14 days 1 minute'
  FROM vs_fin_upload_links WHERE id = vs_test.active_link('fake-landlord-a')), 'the link expires after the chosen days');
SELECT vs_test.fails($$SELECT token_hash FROM vs_fin_upload_links$$, 'staff cannot read token hashes');
SELECT vs_test.fails($$SELECT vs_fin_link_view('x', NULL)$$, 'signed-in staff cannot call the public link functions directly');
RESET ROLE;
SELECT vs_test.ok((SELECT token_hash = extensions.digest(convert_to(:'tok_a', 'UTF8'), 'sha256') FROM vs_fin_upload_links
  WHERE id = vs_test.active_link('fake-landlord-a')), 'only the SHA-256 hash of the token is stored');
SELECT vs_test.ok(NOT EXISTS (SELECT 1 FROM vs_fin_upload_links l WHERE l::text LIKE '%' || :'tok_a' || '%')
  AND NOT EXISTS (SELECT 1 FROM vs_fin_link_events e WHERE e::text LIKE '%' || :'tok_a' || '%')
  AND NOT EXISTS (SELECT 1 FROM vs_audit_log a WHERE a::text LIKE '%' || :'tok_a' || '%'),
  'the token itself is not stored in the links, the link log or the audit log');
SET ROLE anon;
SELECT set_config('request.jwt.claims', '', false);
SELECT vs_test.fails($$SELECT public.vs_fin_link_view('x', NULL)$$, 'the public key cannot call the link view directly');
SELECT vs_test.fails($$SELECT public.vs_fin_link_start_upload('x', NULL, 'w9', 'a.pdf', 'application/pdf', 10, 'x')$$,
  'the public key cannot reserve uploads directly');
SELECT vs_test.fails($$SELECT public.vs_fin_link_submit_info('x', NULL, '{}')$$, 'the public key cannot send details directly');
SELECT vs_test.fails($$SELECT * FROM public.vs_fin_upload_links$$, 'the public key cannot read links');
SELECT vs_test.fails($$SELECT * FROM public.vs_fin_payees$$, 'the public key cannot read payees');

-- ─── The landlord's view (server role) ──────────────────────────────────────
SET ROLE service_role;
SELECT vs_fin_link_view(:'tok_a', :'ip1') AS view_a \gset
SELECT vs_test.ok((:'view_a')::jsonb->>'ok' = 'true' AND (:'view_a')::jsonb->>'name' = 'Fake Landlord A'
  AND jsonb_array_length((:'view_a')::jsonb->'items') = 4, 'the link shows its own payee and that payee''s 4 open items');
SELECT vs_test.ok(position('Fake Landlord B' in :'view_a') = 0 AND position(vs_test.payee('fake-landlord-a')::text in :'view_a') = 0
  AND position(vs_test.payee('fake-landlord-b')::text in :'view_a') = 0,
  'the view names no other payee and no internal record IDs');
SELECT vs_test.ok(NOT ((:'view_a')::jsonb ?| ARRAY['email', 'phone', 'tax_id', 'tax_id_last4', 'address_line1', 'notes']),
  'the view returns no contact or tax values, only what is missing');
SELECT vs_test.ok((vs_fin_link_view(:'tok_b', :'ip1')->'items')::text NOT LIKE '%contact%'
  AND (vs_fin_link_view(:'tok_b', :'ip1')->'doc_types') = '["w9", "lease", "payment_agreement"]'::jsonb,
  'a link shows only the items it asks for');
SELECT vs_test.ok(vs_fin_link_view(:'tok_a_old', :'ip1') = '{"ok": false, "error": "invalid"}'::jsonb,
  'a replaced link stops working');
SELECT vs_test.ok(vs_fin_link_view('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', :'ip1') = '{"ok": false, "error": "invalid"}'::jsonb
  AND vs_fin_link_view('<script>', :'ip1') = '{"ok": false, "error": "invalid"}'::jsonb
  AND vs_fin_link_view(NULL, :'ip1') = '{"ok": false, "error": "invalid"}'::jsonb,
  'unknown, malformed and missing tokens all get the same answer');
RESET ROLE;
UPDATE vs_fin_upload_links SET created_at = now() - interval '20 days', expires_at = now() - interval '1 minute'
  WHERE id = vs_test.active_link('fake-landlord-b');
SET ROLE service_role;
SELECT vs_test.ok(vs_fin_link_view(:'tok_b', :'ip2') = '{"ok": false, "error": "invalid"}'::jsonb,
  'an expired link gets the same answer as an unknown one');
SELECT vs_test.ok(vs_test.events('fake-landlord-b', 'view', 'expired') = 1 AND vs_test.events('fake-landlord-a', 'view', 'revoked') = 1,
  'expired and replaced-link tries are logged against their payee');
SELECT vs_test.ok((SELECT count(*) FROM vs_fin_link_events WHERE link_id IS NULL AND outcome = 'invalid' AND ip_hash = :'ip1') = 3,
  'unknown and malformed tokens are logged with the network they came from');

-- ─── Throttling ─────────────────────────────────────────────────────────────
SELECT vs_test.ok((SELECT count(*) FROM (SELECT vs_fin_link_view('BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB', :'ip1') AS v FROM generate_series(1, 6) g) x
  WHERE x.v->>'error' = 'invalid') = 6, 'six more unknown tokens from the same network');
SELECT vs_test.ok(vs_fin_link_view(:'tok_a', :'ip1') = '{"ok": false, "error": "rate_limited"}'::jsonb,
  'after 10 failed tries in 15 minutes, a network is blocked, even with a good token');
SELECT vs_test.ok(vs_fin_link_view(:'tok_a', :'ip3')->>'ok' = 'true', 'other networks are not blocked');
SELECT vs_test.ok((SELECT count(*) FROM vs_fin_link_events WHERE ip_hash = :'ip1' AND outcome = 'rate_limited') = 1,
  'blocked tries are logged too');
RESET ROLE;
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_fin_create_upload_link(vs_test.payee('fake-landlord-b'), ARRAY['w9', 'agreement'], 3) AS tok_b \gset
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false);
SET ROLE service_role;
SELECT vs_test.ok((SELECT count(*) FROM (SELECT vs_fin_link_view(:'tok_b', :'ip2') AS v FROM generate_series(1, 59) g) x
  WHERE x.v->>'ok' = 'true') = 59, 'normal use of a link works');
SELECT vs_test.ok(vs_fin_link_view(:'tok_b', :'ip3') = '{"ok": false, "error": "rate_limited"}'::jsonb,
  'more than 60 uses of one link in 10 minutes is throttled, from any network');

-- ─── Uploads: single purpose, own folder only, file checks ─────────────────
SELECT vs_test.ok(vs_fin_link_start_upload(:'tok_c', :'ip3', 'w9', 'w9.pdf', 'application/pdf', 1000, :'sha')->>'error' = 'not_requested',
  'a link that asks only for contact details cannot take files');
SELECT vs_test.ok(vs_fin_link_start_upload(:'tok_a', :'ip3', 'other', 'x.pdf', 'application/pdf', 1000, :'sha')->>'error' = 'not_requested'
  AND vs_fin_link_start_upload(:'tok_a', :'ip3', 'check_image_front', 'x.png', 'image/png', 1000, :'sha')->>'error' = 'not_requested',
  'only the requested document kinds can be sent');
SELECT vs_test.ok(vs_fin_link_start_upload(:'tok_a', :'ip3', 'w9', 'w9.html', 'text/html', 1000, :'sha')->>'error' = 'bad_file'
  AND vs_fin_link_start_upload(:'tok_a', :'ip3', 'w9', 'w9.svg', 'image/svg+xml', 1000, :'sha')->>'error' = 'bad_file',
  'only PDF, JPEG and PNG files are taken');
SELECT vs_test.ok(vs_fin_link_start_upload(:'tok_a', :'ip3', 'w9', 'w9.pdf', 'application/pdf', 0, :'sha')->>'error' = 'bad_file'
  AND vs_fin_link_start_upload(:'tok_a', :'ip3', 'w9', 'w9.pdf', 'application/pdf', 10485761, :'sha')->>'error' = 'bad_file',
  'empty files and files over 10 MB are refused');
SELECT vs_test.ok(vs_fin_link_start_upload(:'tok_a', :'ip3', 'w9', 'w9.pdf', 'application/pdf', 1000, 'not-a-hash')->>'error' = 'bad_file',
  'a file without a valid checksum is refused');
SELECT vs_fin_link_start_upload(:'tok_a', :'ip3', 'w9', '../../etc/passwd W9 form.pdf', 'application/pdf', 2048, :'sha') AS up_a \gset
SELECT vs_test.ok((:'up_a')::jsonb->>'ok' = 'true'
  AND (:'up_a')::jsonb->>'path' ~ ('^payees/' || vs_test.payee('fake-landlord-a')::text || '/link-[0-9a-f]{32}\.pdf$'),
  'the server picks the storage path, inside this payee''s folder only');
SELECT vs_test.ok((SELECT file_name !~ '[/ ]' AND file_name NOT LIKE '..%' FROM vs_fin_link_uploads WHERE id = ((:'up_a')::jsonb->>'upload_id')::uuid),
  'the sent file name is cleaned (no slashes, no path)');
SELECT vs_fin_link_start_upload(:'tok_b', :'ip3', 'lease', 'lease.pdf', 'application/pdf', 4096, :'sha') AS up_b \gset
SELECT vs_test.ok((:'up_b')::jsonb->>'ok' = 'false', 'the throttled link cannot upload either');
RESET ROLE;
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_fin_create_upload_link(vs_test.payee('fake-landlord-b'), ARRAY['w9', 'agreement'], 3) AS tok_b \gset
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false);
SET ROLE service_role;
SELECT vs_fin_link_start_upload(:'tok_b', :'ip2', 'lease', 'lease.pdf', 'application/pdf', 4096, :'sha') AS up_b \gset
SELECT vs_test.ok(vs_fin_link_finish_upload(:'tok_a', :'ip3', ((:'up_b')::jsonb->>'upload_id')::uuid)->>'error' = 'bad_input',
  'one landlord''s link cannot complete another landlord''s upload');
SELECT vs_test.ok(vs_fin_link_finish_upload(:'tok_a', :'ip3', ((:'up_a')::jsonb->>'upload_id')::uuid)->>'ok' = 'true',
  'the landlord''s file is filed after it is stored');
SELECT vs_test.ok(vs_fin_link_finish_upload(:'tok_a', :'ip3', ((:'up_a')::jsonb->>'upload_id')::uuid)->>'error' = 'bad_input',
  'an upload cannot be filed twice');
SELECT vs_test.ok(vs_fin_link_finish_upload(:'tok_b', :'ip2', ((:'up_b')::jsonb->>'upload_id')::uuid)->>'ok' = 'true',
  'the second landlord files their own lease');
RESET ROLE;
SELECT vs_test.ok((SELECT count(*) = 1 FROM vs_fin_documents WHERE payee_id = vs_test.payee('fake-landlord-a') AND submitted_via = 'upload_link'
    AND status = 'pending_review' AND uploaded_by IS NULL AND doc_type = 'w9')
  AND (SELECT count(*) = 1 FROM vs_fin_documents WHERE payee_id = vs_test.payee('fake-landlord-b') AND submitted_via = 'upload_link'
    AND doc_type = 'lease'),
  'each file lands in its own landlord''s folder, waiting for review');
SELECT vs_test.ok((SELECT w9_status FROM vs_fin_payees WHERE slug = 'fake-landlord-a') = 'received'
  AND vs_test.needs('fake-landlord-a') = 'agreement:missing,contact:missing,tax_id:missing,w9:pending_review',
  'a sent W-9 is received, not complete');
UPDATE vs_fin_upload_links SET max_uploads = 2 WHERE id = vs_test.active_link('fake-landlord-a');
SET ROLE service_role;
SELECT vs_test.ok(vs_fin_link_start_upload(:'tok_a', :'ip3', 'lease', 'l.pdf', 'application/pdf', 100, :'sha')->>'ok' = 'true'
  AND vs_fin_link_start_upload(:'tok_a', :'ip3', 'lease', 'l2.pdf', 'application/pdf', 100, :'sha')->>'error' = 'limit_reached',
  'each link has an upload limit');
SELECT vs_test.ok((SELECT count(*) FROM jsonb_array_elements(vs_fin_link_view(:'tok_a', :'ip3')->'sent') s
  WHERE s->>'status' = 'waiting for review' AND s->>'doc_type' = 'w9') = 1, 'the landlord sees that their W-9 is waiting for review');

-- ─── Staff review of files ──────────────────────────────────────────────────
RESET ROLE;
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$UPDATE vs_fin_documents SET status = 'approved' WHERE payee_id = vs_test.payee('fake-landlord-a') AND submitted_via = 'upload_link'$$,
  'the enterer cannot approve a landlord''s file');
SELECT vs_test.fails($$UPDATE vs_fin_documents SET status = 'on_file' WHERE payee_id = vs_test.payee('fake-landlord-a') AND submitted_via = 'upload_link'$$,
  'a file waiting for review cannot be marked on file to skip review');
SELECT vs_test.fails($$UPDATE vs_fin_documents SET submitted_via = 'staff' WHERE payee_id = vs_test.payee('fake-landlord-a') AND submitted_via = 'upload_link'$$,
  'where a file came from cannot be changed');
SELECT vs_test.fails($$UPDATE vs_fin_payees SET w9_status = 'approved' WHERE slug = 'fake-landlord-a'$$,
  'the enterer cannot mark a W-9 approved directly');
SELECT vs_test.fails($$UPDATE vs_fin_payees SET tax_id_last4 = '1234' WHERE slug = 'fake-landlord-a'$$,
  'tax ID digits cannot be edited directly');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
UPDATE vs_fin_documents SET status = 'approved', signed_on = '2026-12-01' WHERE payee_id = vs_test.payee('fake-landlord-a') AND doc_type = 'w9';
UPDATE vs_fin_documents SET status = 'rejected', review_note = 'Unsigned' WHERE payee_id = vs_test.payee('fake-landlord-b') AND doc_type = 'lease';
RESET ROLE;
SELECT vs_test.ok((SELECT w9_status FROM vs_fin_payees WHERE slug = 'fake-landlord-a') = 'approved'
  AND vs_test.needs('fake-landlord-a') = 'agreement:missing,contact:missing,tax_id:missing',
  'approving the W-9 completes that item');
SELECT vs_test.ok(vs_test.needs('fake-landlord-b') LIKE '%agreement:missing%', 'a rejected lease leaves the agreement missing');
INSERT INTO vs_fin_documents (payee_id, doc_type, storage_path, file_name, status, signed_on, expires_on)
VALUES (vs_test.payee('fake-landlord-b'), 'lease', 'payees/fake-b-old/lease-2023.pdf', 'lease-2023.pdf', 'on_file', '2023-01-01', '2023-12-31');
SELECT vs_test.ok(vs_test.needs('fake-landlord-b') LIKE '%agreement:outdated%', 'a lease that has ended shows as outdated');
INSERT INTO vs_fin_documents (payee_id, doc_type, storage_path, file_name, status, signed_on)
VALUES (vs_test.payee('fake-landlord-b'), 'w9', 'payees/fake-b-old/w9-2020.pdf', 'w9-2020.pdf', 'on_file', '2020-02-01');
SELECT vs_test.ok(vs_test.needs('fake-landlord-b') LIKE '%w9:outdated%', 'a W-9 more than 3 years old shows as outdated');

-- ─── Contact and tax details from the landlord ─────────────────────────────
SET ROLE service_role;
SELECT vs_test.ok(vs_fin_link_submit_info(:'tok_c', :'ip3', '{"tax_id": "12-3456789", "tax_id_type": "ein"}')->>'error' = 'not_requested',
  'a link that does not ask for a tax ID cannot send one');
SELECT vs_test.ok(vs_fin_link_submit_info(:'tok_b', :'ip2', '{"email": "b@example.test"}')->>'error' = 'not_requested',
  'a link that asks only for files cannot send contact details');
SELECT vs_test.ok(vs_fin_link_submit_info(:'tok_a', :'ip3', '{"email": "not an email"}')->>'field' = 'email'
  AND vs_fin_link_submit_info(:'tok_a', :'ip3', '{"tax_id": "12345678", "tax_id_type": "ssn"}')->>'field' = 'tax_id'
  AND vs_fin_link_submit_info(:'tok_a', :'ip3', '{"tax_id": "111111111", "tax_id_type": "ssn"}')->>'field' = 'tax_id'
  AND vs_fin_link_submit_info(:'tok_a', :'ip3', '{"state": "New Mexico"}')->>'field' = 'state'
  AND vs_fin_link_submit_info(:'tok_a', :'ip3', '{"payee_kind": "government"}')->>'error' = 'bad_input'
  AND vs_fin_link_submit_info(:'tok_a', :'ip3', '{}')->>'error' = 'bad_input',
  'bad emails, tax IDs, states, unknown fields and empty forms are refused');
SELECT vs_test.ok(vs_fin_link_submit_info(:'tok_a', :'ip3', '{"email": "Owner@Example.Test", "phone": "505-555-0199",
  "address_line1": "10 Fake Rd", "city": "Faketown", "state": "nm", "postal_code": "87102",
  "tax_id": "98-7656789", "tax_id_type": "ein"}')->>'ok' = 'true', 'the landlord sends contact details and a tax ID');
RESET ROLE;
SELECT vs_test.ok((SELECT tax_id_enc IS NOT NULL AND position(convert_to('987656789', 'UTF8') in tax_id_enc) = 0
    AND tax_id_last4 = '6789' AND email = 'owner@example.test' AND state = 'NM'
  FROM vs_fin_payee_change_requests WHERE payee_id = vs_test.payee('fake-landlord-a')),
  'the tax ID is stored encrypted at once, with only the last 4 in clear');
SELECT vs_test.ok(NOT EXISTS (SELECT 1 FROM vs_fin_link_events WHERE detail LIKE '%987656789%' OR detail LIKE '%6789%' OR detail LIKE '%@%'
    OR detail LIKE '%Fake Rd%') AND NOT EXISTS (SELECT 1 FROM vs_audit_log WHERE table_name = 'vs_fin_payee_change_requests'
    AND (after_json::text LIKE '%987656789%' OR after_json ? 'tax_id_enc')),
  'the link log names fields only, and no clear or encrypted tax ID reaches the logs');
SELECT vs_test.ok((SELECT email IS NULL AND tax_id_last4 IS NULL FROM vs_fin_payees WHERE slug = 'fake-landlord-a')
  AND vs_test.needs('fake-landlord-a') = 'agreement:missing,contact:pending_review,tax_id:pending_review',
  'nothing the landlord sends changes the folder before review');
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$SELECT tax_id_enc FROM vs_fin_payee_change_requests$$, 'staff cannot read the encrypted tax ID');
SELECT vs_test.ok((SELECT tax_id_last4 FROM vs_fin_payee_change_requests WHERE payee_id = vs_test.payee('fake-landlord-a')) = '6789',
  'staff see the last 4 digits for review');
SELECT vs_test.fails($$SELECT vs_fin_review_change_request((SELECT id FROM vs_fin_payee_change_requests LIMIT 1), true)$$,
  'the enterer cannot accept a landlord''s details');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_test.fails($$SELECT vs_fin_review_change_request((SELECT id FROM vs_fin_payee_change_requests LIMIT 1), false)$$,
  'turning details down needs a reason');
SELECT vs_fin_review_change_request((SELECT id FROM vs_fin_payee_change_requests WHERE payee_id = vs_test.payee('fake-landlord-a')), true);
SELECT vs_test.ok((SELECT email = 'owner@example.test' AND city = 'Faketown' AND tax_id_last4 = '6789' AND tax_id_type = 'ein'
  FROM vs_fin_payees WHERE slug = 'fake-landlord-a')
  AND vs_fin_get_payee_tax_id(vs_test.payee('fake-landlord-a'))->>'masked' = '***-**-6789',
  'approved details are applied; the tax ID is shown masked');
SELECT vs_test.ok(vs_fin_get_payee_tax_id(vs_test.payee('fake-landlord-a'), true)->>'value' = '987656789',
  'the approver can reveal the full tax ID (logged)');
RESET ROLE;
SELECT vs_test.ok(vs_test.needs('fake-landlord-a') = 'agreement:missing', 'after review only the agreement is still open');
SELECT vs_test.ok(EXISTS (SELECT 1 FROM vs_audit_log WHERE action = 'REVEAL_SENSITIVE' AND record_id = vs_test.payee('fake-landlord-a')::text),
  'the reveal is in the audit log');

-- ─── Revoking ───────────────────────────────────────────────────────────────
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$SELECT vs_fin_revoke_upload_link(vs_test.active_link('fake-vendor-c'), '')$$, 'turning a link off needs a reason');
SELECT vs_fin_revoke_upload_link(vs_test.active_link('fake-vendor-c'), 'Sent to the wrong person');
RESET ROLE;
SET ROLE service_role;
SELECT vs_test.ok(vs_fin_link_view(:'tok_c', :'ip3') = '{"ok": false, "error": "invalid"}'::jsonb
  AND vs_fin_link_submit_info(:'tok_c', :'ip3', '{"email": "c@example.test"}') = '{"ok": false, "error": "invalid"}'::jsonb,
  'a revoked link stops working for every action');
RESET ROLE;

-- ─── Every use is logged ────────────────────────────────────────────────────
SELECT vs_test.ok(vs_test.events('fake-vendor-c', 'create', 'ok') = 1 AND vs_test.events('fake-vendor-c', 'revoke', 'ok') = 1
  AND vs_test.events('fake-vendor-c', 'view', 'revoked') = 1 AND vs_test.events('fake-vendor-c', 'info', 'revoked') = 1
  AND vs_test.events('fake-vendor-c', 'info', 'rejected') = 1 AND vs_test.events('fake-vendor-c', 'upload_start', 'rejected') = 1,
  'creating, revoking, refused and blocked uses are all logged');
SELECT vs_test.ok(vs_test.events('fake-landlord-a', 'upload_done', 'ok') = 1 AND vs_test.events('fake-landlord-a', 'info', 'ok') = 1
  AND vs_test.events('fake-landlord-a', 'review', 'ok') = 1 AND vs_test.events('fake-landlord-a', 'info', 'rejected') = 6,
  'uploads, details sent, refusals and reviews are logged one for one');
SELECT vs_test.ok(NOT EXISTS (SELECT 1 FROM vs_fin_link_events WHERE action IN ('view', 'info', 'upload_start', 'upload_done') AND ip_hash IS NULL),
  'every public use records the (hashed) network address');
SELECT vs_test.fails($$UPDATE vs_fin_link_events SET outcome = 'ok'$$, 'the link log cannot be edited, even by the database owner');
SELECT vs_test.fails($$DELETE FROM vs_fin_link_events$$, 'the link log cannot be deleted, even by the database owner');

-- ─── Units and participants ─────────────────────────────────────────────────
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
INSERT INTO vs_fin_payee_units (payee_id, participant_id, unit_label, property_address, start_on, monthly_rent_cents)
VALUES (vs_test.payee('fake-landlord-a'), '00000000-0000-0000-0000-000000000001', 'Unit 4B', '10 Fake Rd', '2024-03-01', 40000);
SELECT vs_test.ok((SELECT participant_label FROM vs_fin_payee_unit_list(vs_test.payee('fake-landlord-a'))) = 'Test C.',
  'the folder shows the linked participant as first name and last initial only');
SELECT vs_test.ok((SELECT count(*) FROM vs_fin_find_participants('Test')) = vs_test.participants_like('Test') AND (SELECT count(*) FROM vs_fin_find_participants('T')) = 0
  AND NOT EXISTS (SELECT 1 FROM vs_fin_find_participants('Test') WHERE label LIKE '%Client%'),
  'participant search needs 2+ letters and returns short labels only');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b05', 'fin.reviewer@example.test');
SELECT vs_test.fails($$SELECT * FROM vs_fin_find_participants('Test')$$, 'the reviewer cannot search participants');
SELECT vs_test.fails($$INSERT INTO vs_fin_payee_units (payee_id, unit_label) VALUES (vs_test.payee('fake-landlord-a'), 'X')$$,
  'the reviewer cannot add units');
SELECT vs_test.login('00000000-0000-0000-0000-0000000000e1', 'test.exec@example.test');
SELECT vs_test.ok((SELECT count(*) FROM vs_fin_payee_units) + (SELECT count(*) FROM vs_fin_link_events) + (SELECT count(*) FROM vs_fin_upload_links)
  + (SELECT count(*) FROM vs_fin_payee_change_requests) = 0, 'staff without a finance role see no units, links, link log or requests');
SELECT vs_test.fails($$SELECT * FROM vs_fin_1099_tracker(2024)$$, 'staff without a finance role cannot read the 1099 tracker');

-- ─── Payment history and the 1099 tracker ───────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-000000000b05', 'fin.reviewer@example.test');
SELECT vs_test.ok((SELECT count(*) = 2 AND sum(amount_cents) = 70000 FROM vs_fin_payee_payments(vs_test.payee('fake-landlord-a'), 2024))
  AND (SELECT has_image FROM vs_fin_payee_payments(vs_test.payee('fake-landlord-a'), 2024) WHERE source = 'check'),
  'payment history shows the check (with its image) and the named bank payment');
SELECT vs_test.ok((SELECT reportable_cents = 70000 AND over_threshold AND over_600 AND threshold_cents = 60000
    AND tax_id_masked = '***-**-6789' AND tax_id_on_file AND address_complete
  FROM vs_fin_1099_tracker(2024) WHERE payee_id = vs_test.payee('fake-landlord-a')),
  'the 1099 tracker totals the year, flags $600+, and shows the tax ID masked');
SELECT vs_test.ok((SELECT total_cents = 70000 AND card_cents = 70000 AND reportable_cents = 0 AND NOT over_threshold
  FROM vs_fin_1099_tracker(2024) WHERE payee_id = vs_test.payee('fake-vendor-c')),
  'card purchases are shown but not counted toward the 1099');
SELECT vs_test.ok(NOT EXISTS (SELECT 1 FROM vs_fin_1099_tracker(2024) WHERE total_cents = 99900),
  'a check with an unknown payee is never put on anyone''s 1099');
SELECT vs_test.ok((SELECT threshold_cents FROM vs_fin_1099_thresholds WHERE tax_year = 2026) = 200000,
  'the 2026 threshold follows the new $2,000 rule');
SELECT vs_test.ok(NOT EXISTS (SELECT 1 FROM vs_fin_1099_tracker(2023)), 'a year with no payments has no rows');
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false);
