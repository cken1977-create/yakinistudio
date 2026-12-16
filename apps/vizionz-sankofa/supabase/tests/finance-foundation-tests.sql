-- Accounting Phase 0: finance roles, RLS, immutable bank lines, unknown payees,
-- encrypted tax IDs, document approval (separation of duties), storage bucket.
-- Fake people and fake money only.
\set ON_ERROR_STOP on
SET client_min_messages = notice;

CREATE SCHEMA IF NOT EXISTS vs_test;
CREATE OR REPLACE FUNCTION vs_test.ok(cond boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', label; END IF;
  RAISE NOTICE 'PASS: %', label;
END $$;
CREATE OR REPLACE FUNCTION vs_test.login(p_uid uuid, p_email text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'email', p_email, 'role', 'authenticated')::text, false);
$$;
-- Runs p_sql and passes only if it raises an error.
CREATE OR REPLACE FUNCTION vs_test.fails(p_sql text, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'PASS: % (%)', label, SQLERRM;
    RETURN;
  END;
  RAISE EXCEPTION 'FAIL: % (statement succeeded)', label;
END $$;
-- Runs p_sql (an UPDATE/INSERT) and returns how many rows it touched.
CREATE OR REPLACE FUNCTION vs_test.rows(p_sql text) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  EXECUTE p_sql;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
GRANT USAGE ON SCHEMA vs_test TO authenticated, anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA vs_test TO authenticated, anon;

-- Fake finance team.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-000000000b01', 'fin.admin@example.test'),
  ('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test'),
  ('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test'),
  ('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test'),
  ('00000000-0000-0000-0000-000000000b05', 'fin.reviewer@example.test'),
  ('00000000-0000-0000-0000-000000000b06', 'fin.approver2@example.test')
ON CONFLICT DO NOTHING;
INSERT INTO public.vs_operators (user_id, email, display_name, role, access_role) VALUES
  ('00000000-0000-0000-0000-000000000b01', 'fin.admin@example.test', 'Fin Admin', 'operator', 'operator'),
  ('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test', 'Fin Approver', 'principal', 'executive'),
  ('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test', 'Fin Enterer', 'operator', 'operator'),
  ('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test', 'Fin Bookkeeper', 'employee', NULL),
  ('00000000-0000-0000-0000-000000000b05', 'fin.reviewer@example.test', 'Fin Reviewer', 'employee', 'leadership_readonly'),
  ('00000000-0000-0000-0000-000000000b06', 'fin.approver2@example.test', 'Fin Approver Two', 'principal', 'executive')
ON CONFLICT DO NOTHING;
INSERT INTO public.vs_fin_members (user_id, finance_role) VALUES
  ('00000000-0000-0000-0000-000000000b01', 'finance_admin'),
  ('00000000-0000-0000-0000-000000000b02', 'approver'),
  ('00000000-0000-0000-0000-000000000b03', 'enterer'),
  ('00000000-0000-0000-0000-000000000b04', 'bookkeeper'),
  ('00000000-0000-0000-0000-000000000b05', 'reviewer'),
  ('00000000-0000-0000-0000-000000000b06', 'approver'),
  ('00000000-0000-0000-0000-0000000000f1', 'approver')   -- still pending in vs_operators
ON CONFLICT DO NOTHING;

INSERT INTO public.grants (id, name, slug, status) VALUES
  ('00000000-0000-0000-0000-00000000c001', 'Fake Housing Award', 'fake-housing-award', 'awarded'),
  ('00000000-0000-0000-0000-00000000c002', 'Fake Draft Proposal', 'fake-draft', 'drafting')
ON CONFLICT DO NOTHING;

-- ─── Chart of accounts and funds (as the migration owner) ───────────────────
SELECT vs_test.ok((SELECT count(*) = 51 FROM vs_fin_accounts WHERE code NOT IN ('1170', '2170', '2120')), 'starting chart of accounts has 51 accounts (Phase 1 adds 1170 and 2170, Phase 3 adds 2120)');
SELECT vs_test.ok((SELECT array_agg(code ORDER BY code) = ARRAY['1150','1190','2900','3900']
  FROM vs_fin_accounts WHERE is_holding), 'holding accounts are due-from-officer, unknown transfer, suspense and opening balance');
SELECT vs_test.ok(NOT EXISTS (SELECT 1 FROM vs_fin_accounts WHERE account_type = 'expense' AND form_990_ref IS NULL),
  'every expense account maps to a Form 990 Part IX line');
SELECT vs_test.fails($$INSERT INTO vs_fin_accounts (code, name, account_type, normal_balance) VALUES ('6999', 'Bad', 'expense', 'credit')$$,
  'an expense account cannot have a credit normal balance');
SELECT vs_test.ok((SELECT restriction = 'without_donor_restrictions' FROM vs_fin_funds WHERE code = 'unrestricted-operating'),
  'Unrestricted Operating fund exists');
SELECT vs_test.ok(vs_fin_ensure_grant_funds() = 1, 'one fund is created for the one awarded grant');
SELECT vs_test.ok(vs_fin_ensure_grant_funds() = 0, 'creating grant funds again adds nothing');
SELECT vs_test.ok((SELECT restriction = 'with_donor_restrictions' AND NOT restriction_confirmed AND is_federal IS NULL
  FROM vs_fin_funds WHERE grant_id = '00000000-0000-0000-0000-00000000c001'),
  'grant fund is restricted, with restriction and federal status left for confirmation');
SELECT vs_test.ok(NOT EXISTS (SELECT 1 FROM vs_fin_funds WHERE grant_id = '00000000-0000-0000-0000-00000000c002'),
  'a draft proposal gets no fund');
SELECT vs_test.fails($$INSERT INTO vs_fin_funds (code, name, restriction, grant_id) VALUES ('x', 'X', 'without_donor_restrictions', '00000000-0000-0000-0000-00000000c002')$$,
  'a grant fund cannot be unrestricted');

-- ─── Who can see the books ──────────────────────────────────────────────────
SET ROLE anon;
SELECT vs_test.fails($$SELECT count(*) FROM vs_fin_accounts$$, 'anonymous visitors cannot read the chart of accounts');
RESET ROLE;

SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-0000000000e1', 'test.exec@example.test');
SELECT vs_test.ok((SELECT count(*) = 0 FROM vs_fin_accounts), 'an executive with no finance role sees no finance data');
SELECT vs_test.login('00000000-0000-0000-0000-0000000000c1', 'test.cm.a@example.test');
SELECT vs_test.ok((SELECT count(*) = 0 FROM vs_fin_funds), 'a case manager sees no finance data');
SELECT vs_test.login('00000000-0000-0000-0000-0000000000f1', 'test.pending@example.test');
SELECT vs_test.ok(vs_fin_role() IS NULL AND (SELECT count(*) = 0 FROM vs_fin_accounts),
  'a finance row does nothing for a login that is still pending');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b05', 'fin.reviewer@example.test');
SELECT vs_test.ok((SELECT count(*) = 51 FROM vs_fin_accounts WHERE code NOT IN ('1170', '2170', '2120')), 'the reviewer can read the chart of accounts');
SELECT vs_test.fails($$INSERT INTO vs_fin_payees (slug, display_name, payee_kind) VALUES ('rev-payee', 'Reviewer Payee', 'vendor')$$,
  'the reviewer cannot add a payee');

-- ─── Setup data: bookkeeper yes, enterer no ─────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$INSERT INTO vs_fin_bank_accounts (code, display_name, institution, account_last4) VALUES ('fake-1111', 'Fake', 'Fake Bank', '1111')$$,
  'the enterer cannot add a bank account');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
INSERT INTO vs_fin_bank_accounts (code, display_name, institution, account_last4)
  VALUES ('fake-1111', 'Fake Checking', 'Fake Bank', '1111');
SELECT vs_test.ok((SELECT count(*) = 1 FROM vs_fin_bank_accounts WHERE code = 'fake-1111'), 'the bookkeeper can add a bank account');
SELECT vs_test.fails($$INSERT INTO vs_fin_bank_accounts (code, display_name, institution, account_last4) VALUES ('fake-full', 'Full', 'Fake Bank', '123456789')$$,
  'a full account number is refused; only the last 4 digits are stored');
INSERT INTO vs_fin_import_batches (batch_key, source_kind, bank_account_id, source_file, row_count)
  SELECT 'fake-batch-1', 'bank_export', id, 'fake.csv', 2 FROM vs_fin_bank_accounts WHERE code = 'fake-1111';
INSERT INTO vs_fin_bank_transactions (bank_account_id, import_batch_id, source_key, posted_on, description, amount_cents, check_number)
  SELECT a.id, b.id, k, d::date, ds, amt, cn
  FROM vs_fin_bank_accounts a, vs_fin_import_batches b,
    (VALUES ('row-1', '2026-01-05', 'CHECK', -12500, '101'), ('row-2', '2026-01-06', 'Deposit', 50000, NULL))
      AS v(k, d, ds, amt, cn)
  WHERE a.code = 'fake-1111' AND b.batch_key = 'fake-batch-1';
SELECT vs_test.ok((SELECT count(*) = 2 FROM vs_fin_bank_transactions), 'the bookkeeper can import bank lines');
SELECT vs_test.ok((SELECT direction = 'debit' FROM vs_fin_bank_transactions WHERE source_key = 'row-1'),
  'money out is recorded as a debit');
SELECT vs_test.ok(vs_test.rows($$INSERT INTO vs_fin_bank_transactions (bank_account_id, source_key, posted_on, description, amount_cents)
  SELECT id, 'row-1', '2026-01-05', 'CHECK', -12500 FROM vs_fin_bank_accounts WHERE code = 'fake-1111'
  ON CONFLICT (bank_account_id, source_key) DO NOTHING$$) = 0, 're-importing the same bank line adds nothing');
SELECT vs_test.fails($$UPDATE vs_fin_bank_transactions SET amount_cents = -1 WHERE source_key = 'row-1'$$,
  'an imported bank amount cannot be changed');
SELECT vs_test.fails($$UPDATE vs_fin_bank_transactions SET posted_on = '2026-02-01' WHERE source_key = 'row-1'$$,
  'an imported bank date cannot be changed');
SELECT vs_test.ok(vs_test.rows($$UPDATE vs_fin_bank_transactions SET review_status = 'reviewed' WHERE source_key = 'row-2'$$) = 1,
  'review status on a bank line can be updated');
SELECT vs_test.fails($$DELETE FROM vs_fin_bank_transactions WHERE source_key = 'row-2'$$,
  'imported bank lines cannot be deleted');

-- ─── Checks: an unknown payee stays unknown ─────────────────────────────────
INSERT INTO vs_fin_checks (bank_account_id, check_number, posted_on, amount_cents, payee_status, bank_transaction_id)
  SELECT a.id, '101', '2026-01-05', 12500, 'unknown', t.id
  FROM vs_fin_bank_accounts a JOIN vs_fin_bank_transactions t ON t.bank_account_id = a.id AND t.source_key = 'row-1'
  WHERE a.code = 'fake-1111';
SELECT vs_test.ok((SELECT payee_id IS NULL FROM vs_fin_checks WHERE check_number = '101'), 'a check can be recorded with payee unknown');
SELECT vs_test.fails($$UPDATE vs_fin_checks SET payee_status = 'identified_from_image' WHERE check_number = '101'$$,
  'a check cannot be marked identified without a payee');
RESET ROLE;

SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
INSERT INTO vs_fin_payees (slug, display_name, payee_kind) VALUES ('fake-landlord', 'Fake Landlord LLC', 'landlord');
SELECT vs_test.ok((SELECT w9_status = 'missing' AND form_1099_type = 'undetermined' FROM vs_fin_payees WHERE slug = 'fake-landlord'),
  'the enterer can add a payee folder; W-9 starts missing and 1099 type undetermined');
SELECT vs_test.ok((SELECT count(*) >= 1 FROM vs_fin_payees WHERE slug = 'fake-landlord'), 'payee is visible to the enterer');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_test.fails($$UPDATE vs_fin_checks SET payee_id = (SELECT id FROM vs_fin_payees WHERE slug = 'fake-landlord') WHERE check_number = '101'$$,
  'a payee cannot be attached while the check still says unknown');
SELECT vs_test.ok(vs_test.rows($$UPDATE vs_fin_checks SET payee_id = (SELECT id FROM vs_fin_payees WHERE slug = 'fake-landlord'),
  payee_status = 'identified_by_staff' WHERE check_number = '101'$$) = 1, 'staff can identify a payee once they have evidence');

-- ─── Encrypted tax IDs ──────────────────────────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_fin_set_payee_tax_id((SELECT id FROM vs_fin_payees WHERE slug = 'fake-landlord'), '12-3456789', 'ein');
SELECT vs_test.ok((SELECT tax_id_last4 = '6789' AND tax_id_type = 'ein' FROM vs_fin_payees WHERE slug = 'fake-landlord'),
  'only the last 4 digits of the tax ID are kept on the payee');
SELECT vs_test.fails($$SELECT vs_fin_set_payee_tax_id((SELECT id FROM vs_fin_payees WHERE slug = 'fake-landlord'), '123', 'ein')$$,
  'a tax ID without 9 digits is refused');
SELECT vs_test.fails($$SELECT * FROM vs_fin_payee_tax_ids$$, 'nobody can read the encrypted tax ID table directly');
SELECT vs_test.ok((SELECT vs_fin_get_payee_tax_id(id) = '{"on_file": true, "type": "ein", "masked": "***-**-6789", "revealed": false}'::jsonb
  FROM vs_fin_payees WHERE slug = 'fake-landlord'), 'tax ID is masked by default');
SELECT vs_test.fails($$SELECT vs_fin_get_payee_tax_id((SELECT id FROM vs_fin_payees WHERE slug = 'fake-landlord'), true)$$,
  'the enterer cannot reveal a full tax ID');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b05', 'fin.reviewer@example.test');
SELECT vs_test.fails($$SELECT vs_fin_set_payee_tax_id((SELECT id FROM vs_fin_payees WHERE slug = 'fake-landlord'), '987654321', 'ein')$$,
  'the reviewer cannot record a tax ID');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_test.ok((SELECT vs_fin_get_payee_tax_id(id, true)->>'value' = '123456789' FROM vs_fin_payees WHERE slug = 'fake-landlord'),
  'the approver can reveal the full tax ID');
RESET ROLE;
SELECT vs_test.ok((SELECT count(*) = 1 FROM vs_audit_log WHERE action = 'REVEAL_SENSITIVE' AND table_name = 'vs_fin_payee_tax_ids'),
  'revealing a tax ID is written to the audit log');
SELECT vs_test.ok(NOT EXISTS (SELECT 1 FROM vs_audit_log WHERE table_name LIKE 'vs_fin%'
    AND (coalesce(after_json::text, '') || coalesce(before_json::text, '') || coalesce(details::text, '')) ~ '(123456789|tax_id_enc)'),
  'no tax ID or ciphertext ever lands in the audit log');
SELECT vs_test.ok(EXISTS (SELECT 1 FROM vs_audit_log WHERE table_name = 'vs_fin_payees' AND action = 'INSERT'
    AND actor_email = 'fin.enterer@example.test'), 'adding a payee is written to the audit log with who did it');
SELECT vs_test.ok((SELECT tax_id_enc IS NOT NULL AND encode(tax_id_enc, 'escape') NOT LIKE '%123456789%' FROM vs_fin_payee_tax_ids),
  'the stored tax ID is encrypted');

-- ─── Documents: separation of duties ────────────────────────────────────────
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
INSERT INTO vs_fin_documents (payee_id, doc_type, storage_path, file_name)
  SELECT id, 'w9', 'payees/fake-landlord/w9-2026.pdf', 'w9-2026.pdf' FROM vs_fin_payees WHERE slug = 'fake-landlord';
SELECT vs_test.ok((SELECT status = 'pending_review' FROM vs_fin_documents WHERE file_name = 'w9-2026.pdf'),
  'a new document waits for review');
SELECT vs_test.fails($$UPDATE vs_fin_documents SET status = 'approved' WHERE file_name = 'w9-2026.pdf'$$,
  'the enterer cannot approve a document');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_test.fails($$UPDATE vs_fin_documents SET status = 'approved' WHERE file_name = 'w9-2026.pdf'$$,
  'the bookkeeper cannot approve a document');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
UPDATE vs_fin_documents SET status = 'approved' WHERE file_name = 'w9-2026.pdf';
SELECT vs_test.ok((SELECT status = 'approved' AND reviewed_by = '00000000-0000-0000-0000-000000000b02' AND reviewed_at IS NOT NULL
  FROM vs_fin_documents WHERE file_name = 'w9-2026.pdf'), 'the approver approves a document someone else entered');
INSERT INTO vs_fin_documents (payee_id, doc_type, storage_path, file_name)
  SELECT id, 'lease', 'payees/fake-landlord/lease.pdf', 'lease.pdf' FROM vs_fin_payees WHERE slug = 'fake-landlord';
SELECT vs_test.fails($$UPDATE vs_fin_documents SET status = 'approved' WHERE file_name = 'lease.pdf'$$,
  'an approver cannot approve a document they uploaded themselves');
SELECT vs_test.fails($$INSERT INTO vs_fin_documents (payee_id, doc_type, storage_path, file_name, status)
  SELECT id, 'other', 'payees/fake-landlord/self.pdf', 'self.pdf', 'approved' FROM vs_fin_payees WHERE slug = 'fake-landlord'$$,
  'an approver cannot upload a document already approved');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b06', 'fin.approver2@example.test');
UPDATE vs_fin_documents SET status = 'approved' WHERE file_name = 'lease.pdf';
SELECT vs_test.ok((SELECT status = 'approved' FROM vs_fin_documents WHERE file_name = 'lease.pdf'),
  'a second approver can approve it');
SELECT vs_test.fails($$UPDATE vs_fin_documents SET storage_path = 'payees/fake-landlord/other.pdf' WHERE file_name = 'lease.pdf'$$,
  'a document''s stored file cannot be swapped');
SELECT vs_test.fails($$INSERT INTO vs_fin_documents (doc_type, storage_path, file_name, payee_id)
  SELECT 'check_image_front', 'checks/fake-1111/999_front.png', '999_front.png', id FROM vs_fin_payees WHERE slug = 'fake-landlord'$$,
  'a check image must belong to a check');

-- ─── Finance members and settings ───────────────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$INSERT INTO vs_fin_members (user_id, finance_role) VALUES ('00000000-0000-0000-0000-0000000000a1', 'approver')$$,
  'the enterer cannot grant finance roles');
SELECT vs_test.ok((SELECT count(*) = 1 FROM vs_fin_members), 'members see only their own finance row');
SELECT vs_test.ok(vs_test.rows($$UPDATE vs_fin_settings SET fiscal_year_start_month = 7$$) = 0,
  'only the finance admin can change settings');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b01', 'fin.admin@example.test');
INSERT INTO vs_fin_members (user_id, finance_role) VALUES ('00000000-0000-0000-0000-0000000000a1', 'reviewer');
SELECT vs_test.ok((SELECT count(*) = 8 FROM vs_fin_members), 'the finance admin adds a member and sees everyone');
SELECT vs_test.ok(vs_test.rows($$UPDATE vs_fin_members SET finance_role = 'approver' WHERE user_id = '00000000-0000-0000-0000-000000000b01'$$) = 0,
  'the finance admin cannot change their own role');
SELECT vs_test.ok(vs_test.rows($$UPDATE vs_fin_settings SET fiscal_year_start_month = 7$$) = 1,
  'the finance admin can set the fiscal year');
SELECT vs_test.fails($$DELETE FROM vs_fin_payees WHERE slug = 'fake-landlord'$$, 'payee folders cannot be deleted');
SELECT vs_test.fails($$UPDATE vs_fin_settings SET fiscal_year_start_month = 13$$, 'fiscal year start must be a real month');

-- ─── Storage bucket ─────────────────────────────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
INSERT INTO storage.objects (bucket_id, name) VALUES ('vs-finance', 'payees/fake-landlord/w9-2026.pdf');
SELECT vs_test.ok((SELECT count(*) = 1 FROM storage.objects WHERE bucket_id = 'vs-finance'), 'the enterer can upload to the finance bucket');
SELECT vs_test.fails($$INSERT INTO storage.objects (bucket_id, name) VALUES ('vs-finance', 'payees/../escape.pdf')$$,
  'finance uploads cannot escape their folder');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b05', 'fin.reviewer@example.test');
SELECT vs_test.fails($$INSERT INTO storage.objects (bucket_id, name) VALUES ('vs-finance', 'payees/fake-landlord/r.pdf')$$,
  'the reviewer cannot upload');
SELECT vs_test.ok((SELECT count(*) = 1 FROM storage.objects WHERE bucket_id = 'vs-finance'), 'the reviewer can open finance files');
SELECT vs_test.login('00000000-0000-0000-0000-0000000000e1', 'test.exec@example.test');
SELECT vs_test.ok((SELECT count(*) = 0 FROM storage.objects WHERE bucket_id = 'vs-finance'), 'staff without a finance role cannot open finance files');
RESET ROLE;
SELECT vs_test.ok((SELECT NOT public FROM storage.buckets WHERE id = 'vs-finance'), 'the finance bucket is private');
