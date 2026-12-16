-- Accounting Phase 2: bank import, coding bank lines into entries, matching,
-- own-account and unknown-destination transfers, personal-transfer controls,
-- reconciliation sign-off and the close lock.
-- Runs after finance-ledger-tests.sql. Fake people, fake banks, fake money.
\set ON_ERROR_STOP on
SET client_min_messages = notice;

CREATE OR REPLACE FUNCTION vs_test.txn(p_key text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT id FROM public.vs_fin_bank_transactions WHERE source_key = p_key $$;
CREATE OR REPLACE FUNCTION vs_test.bank(p_code text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT id FROM public.vs_fin_bank_accounts WHERE code = p_code $$;
CREATE OR REPLACE FUNCTION vs_test.entry_of(p_key text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT m.journal_entry_id FROM public.vs_fin_bank_matches m WHERE m.bank_transaction_id = vs_test.txn(p_key) AND m.active $$;
CREATE OR REPLACE FUNCTION vs_test.one(p_acct text, p_cents bigint, p_class text DEFAULT NULL, p_payee uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_array(jsonb_build_object('account_id', vs_test.acct(p_acct), 'fund_id', vs_test.fund('unrestricted-operating'),
    'amount_cents', p_cents, 'functional_class', p_class, 'payee_id', p_payee))
$$;
CREATE OR REPLACE FUNCTION vs_test.line_json(p_key text, p_date text, p_desc text, p_cents bigint, p_check text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object('source_key', p_key, 'posted_on', p_date, 'description', p_desc, 'amount_cents', p_cents,
    'check_number', p_check)
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA vs_test TO authenticated;

-- ─── Bank accounts and their ledger cash accounts ───────────────────────────
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
INSERT INTO vs_fin_bank_accounts (code, display_name, institution, account_last4) VALUES
  ('fake-op', 'Fake Operating', 'Fake Bank', '2001'), ('fake-save', 'Fake Savings', 'Other Fake Bank', '2002');
INSERT INTO vs_fin_bank_accounts (code, display_name, institution, account_last4, ownership, holder_label)
  VALUES ('fake-personal', 'Personal account ...7001', 'Fake Bank', '7001', 'personal', 'holder not yet identified');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$SELECT vs_fin_ensure_bank_gl_accounts()$$, 'the enterer cannot set up ledger cash accounts');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_test.ok(vs_fin_ensure_bank_gl_accounts() >= 2, 'the bookkeeper gives each of our bank accounts a ledger cash account');
SELECT vs_test.ok((SELECT a.code = '1010-2001' FROM vs_fin_bank_accounts b JOIN vs_fin_accounts a ON a.id = b.gl_account_id
  WHERE b.code = 'fake-op'), 'the cash account is 1010 plus the last 4 digits');
SELECT vs_test.ok((SELECT gl_account_id IS NULL FROM vs_fin_bank_accounts WHERE code = 'fake-personal'),
  'a personal account gets no cash account on our books');
SELECT vs_test.fails($$UPDATE vs_fin_bank_accounts SET gl_account_id = vs_test.acct('1010') WHERE code = 'fake-personal'$$,
  'a personal account can never hold our cash');

-- ─── Import ─────────────────────────────────────────────────────────────────
SELECT vs_test.ok((vs_fin_import_bank_lines(vs_test.bank('fake-op'), 'fake-op-march.csv', repeat('a', 64), jsonb_build_array(
    vs_test.line_json('b2-l1', '2026-03-02', 'GRANT DEPOSIT', 100000),
    vs_test.line_json('b2-l2', '2026-03-05', 'CHECK', -30000, '501'),
    vs_test.line_json('b2-l3', '2026-03-06', 'ONLINE TRANSFER TO SAVINGS', -5000),
    vs_test.line_json('b2-l4', '2026-03-07', 'ZELLE TO UNNAMED ACCOUNT', -2400),
    vs_test.line_json('b2-l5', '2026-03-08', 'ONLINE TRANSFER TO XXXXXX7001', -2050),
    vs_test.line_json('b2-l6', '2026-03-09', 'MONTHLY SERVICE FEE', -1500),
    vs_test.line_json('b2-l7', '2026-03-10', 'OFFICE SUPPLY STORE', -800)))->>'inserted')::int = 7,
  'the bookkeeper imports a month of bank lines');
SELECT vs_test.ok((vs_fin_import_bank_lines(vs_test.bank('fake-save'), 'fake-save-march.csv', repeat('b', 64), jsonb_build_array(
    vs_test.line_json('b2-s1', '2026-03-06', 'ONLINE TRANSFER FROM CHECKING', 5000)))->>'inserted')::int = 1,
  'a second bank imports through the same screen');
SELECT vs_test.ok((vs_fin_import_bank_lines(vs_test.bank('fake-op'), 'fake-op-march.csv', repeat('a', 64),
    jsonb_build_array(vs_test.line_json('b2-l1', '2026-03-02', 'GRANT DEPOSIT', 100000)))->>'already_imported')::boolean,
  'the same file twice is recognized and skipped');
SELECT vs_test.ok((SELECT (x->>'inserted')::int = 0 AND (x->>'skipped')::int = 1 FROM (SELECT vs_fin_import_bank_lines(vs_test.bank('fake-op'),
    'overlap.csv', repeat('c', 64), jsonb_build_array(vs_test.line_json('b2-l1', '2026-03-02', 'GRANT DEPOSIT', 100000))) x) q),
  'an overlapping download skips lines already imported');
SELECT vs_test.fails($$SELECT vs_fin_import_bank_lines(vs_test.bank('fake-personal'), 'p.csv', repeat('d', 64),
    jsonb_build_array(vs_test.line_json('p-1', '2026-03-02', 'X', 100)))$$, 'personal accounts are never imported');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$SELECT vs_fin_import_bank_lines(vs_test.bank('fake-op'), 'e.csv', repeat('e', 64),
    jsonb_build_array(vs_test.line_json('e-1', '2026-03-02', 'X', 100)))$$, 'the enterer cannot import bank lines');

-- ─── Coding bank lines into entries ─────────────────────────────────────────
INSERT INTO vs_fin_payees (slug, display_name, payee_kind) VALUES ('fake-landlord-b2', 'Fake Landlord B2', 'landlord');
SELECT vs_fin_code_bank_line(vs_test.txn('b2-l1'), 'income', 'Fake grant draw', vs_test.one('4000', 100000));
SELECT vs_test.ok((SELECT count(*) = 2 AND sum(debit_cents) = 100000 FROM vs_fin_journal_lines WHERE entry_id = vs_test.entry_of('b2-l1')),
  'coding a deposit builds a two-line draft with the cash side added');
SELECT vs_test.ok((SELECT l.debit_cents = 100000 FROM vs_fin_journal_lines l JOIN vs_fin_accounts a ON a.id = l.account_id
  WHERE l.entry_id = vs_test.entry_of('b2-l1') AND a.code = '1010-2001'), 'the deposit debits that bank''s own cash account');
SELECT vs_test.ok((SELECT status = 'draft' AND source_type = 'bank_transaction' AND entry_date = '2026-03-02'
  FROM vs_fin_journal_entries WHERE id = vs_test.entry_of('b2-l1')), 'the entry is a draft dated on the bank date');
SELECT vs_test.fails($$SELECT vs_fin_code_bank_line(vs_test.txn('b2-l1'), 'income', NULL, vs_test.one('4000', 100000))$$,
  'a bank line cannot be coded twice');
SELECT vs_test.fails($$SELECT vs_fin_code_bank_line(vs_test.txn('b2-l2'), 'income', NULL, vs_test.one('4000', 30000))$$,
  'money going out cannot be income');
SELECT vs_test.fails($$SELECT vs_fin_code_bank_line(vs_test.txn('b2-l2'), 'expense', NULL, vs_test.one('5800', 29999, 'program'))$$,
  'the coded lines must add up to the bank line');
SELECT vs_test.fails($$SELECT vs_fin_code_bank_line(vs_test.txn('b2-l3'), 'expense', NULL, vs_test.one('1010-2002', 5000))$$,
  'money moved to our other bank account cannot be coded as an expense');
SELECT vs_test.fails($$SELECT vs_fin_code_bank_line(vs_test.txn('b2-l4'), 'unknown_destination_transfer', NULL, vs_test.one('5990', 2400, 'management'))$$,
  'a transfer to an unnamed account must go to 1190');
SELECT vs_test.fails($$SELECT vs_fin_code_bank_line(vs_test.txn('b2-l6'), 'bank_fee', NULL, vs_test.one('5400', 1500, 'management'))$$,
  'a bank fee must go to 5900');
SELECT vs_test.fails($$SELECT vs_fin_code_bank_line(vs_test.txn('b2-l5'), 'personal_transfer', NULL, vs_test.one('1150', 2050))$$,
  'a personal transfer must be flagged before it is coded');
SELECT vs_fin_code_bank_line(vs_test.txn('b2-l2'), 'expense', 'Rent for a client', vs_test.one('5800', 30000, 'program',
  (SELECT id FROM vs_fin_payees WHERE slug = 'fake-landlord-b2')));
SELECT vs_fin_code_bank_line(vs_test.txn('b2-l4'), 'unknown_destination_transfer', NULL, vs_test.one('1190', 2400));
SELECT vs_fin_code_bank_line(vs_test.txn('b2-l6'), 'bank_fee', NULL, vs_test.one('5900', 1500, 'management'));
SELECT vs_fin_code_bank_line(vs_test.txn('b2-l7'), 'expense', NULL, vs_test.one('5400', 800, 'management'));
SELECT vs_test.ok(vs_fin_record_own_transfer(vs_test.txn('b2-l3'), vs_test.txn('b2-s1'), vs_test.fund('unrestricted-operating'), NULL) IS NOT NULL,
  'a transfer between our accounts is one entry matched to both bank lines');
SELECT vs_test.ok((SELECT count(*) = 2 AND bool_and(bank_category = 'own_transfer') FROM vs_fin_bank_matches
  WHERE bank_transaction_id IN (vs_test.txn('b2-l3'), vs_test.txn('b2-s1')) AND active), 'both sides are booked as a transfer');
SELECT vs_test.ok(NOT EXISTS (SELECT 1 FROM vs_fin_journal_lines l JOIN vs_fin_accounts a ON a.id = l.account_id
  WHERE l.entry_id = vs_test.entry_of('b2-l3') AND a.account_type IN ('revenue', 'expense')), 'the transfer is never income or expense');

-- Personal-account transfers.
SELECT vs_test.ok((SELECT count(*) = 1 FROM vs_fin_personal_transfer_candidates() WHERE bank_transaction_id = vs_test.txn('b2-l5')),
  'a line naming a personal account''s last 4 digits is suggested as a personal transfer');
SELECT vs_fin_flag_personal_transfer(vs_test.txn('b2-l5'), vs_test.bank('fake-personal'), NULL);
SELECT vs_test.fails($$SELECT vs_fin_flag_personal_transfer(vs_test.txn('b2-l5'), vs_test.bank('fake-save'), NULL)$$,
  'the other side of a personal transfer must be a personal account');
SELECT vs_fin_code_bank_line(vs_test.txn('b2-l5'), 'personal_transfer', NULL, vs_test.one('1150', 2050));
SELECT vs_test.ok(EXISTS (SELECT 1 FROM vs_fin_personal_transfers WHERE bank_transaction_id = vs_test.txn('b2-l5') AND classification = 'unclassified'),
  'a flagged transfer starts unclassified');

-- Approve everything coded so far.
SELECT vs_fin_submit_entry(id) FROM vs_fin_journal_entries
  WHERE status = 'draft' AND entered_by = auth.uid() AND entry_date BETWEEN '2026-03-01' AND '2026-03-31';
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_approve_entry(id) FROM vs_fin_journal_entries
  WHERE status = 'pending_approval' AND entry_date BETWEEN '2026-03-01' AND '2026-03-31';
SELECT vs_test.ok((SELECT bool_and(cleared) AND count(*) = 7 FROM vs_fin_bank_lines(vs_test.bank('fake-op'), '2026-03-01')),
  'once approved, every bank line shows as cleared');

-- ─── Close lock ─────────────────────────────────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_test.ok((SELECT count(*) = 2 FROM unnest(vs_fin_close_blockers('2026-03-01')) b WHERE b LIKE '%reconciliation is not signed off'),
  'both banks need a signed reconciliation before the month closes');
SELECT vs_test.ok((SELECT count(*) = 1 FROM unnest(vs_fin_close_blockers('2026-03-01')) b
  WHERE b LIKE '2 outflow(s) totaling $308.00 (%) lack a payee, a receipt or a coded account and fund'),
  'outflows without payee + receipt block the close, with amount and share');
SELECT vs_test.ok((SELECT count(*) = 1 FROM unnest(vs_fin_close_blockers('2026-03-01')) b WHERE b LIKE '$24.00 is held in 1190%'),
  'money in Transfer - destination unknown blocks the close');
SELECT vs_test.ok((SELECT count(*) = 1 FROM unnest(vs_fin_close_blockers('2026-03-01')) b WHERE b LIKE '1 personal-account transfer(s)%'),
  'an unclassified personal transfer blocks the close');
SELECT vs_test.fails($$SELECT vs_fin_close_period('2026-03-01', 'too early')$$, 'the month cannot close with any of these open');
SELECT vs_test.login('00000000-0000-0000-0000-0000000000e1', 'test.exec@example.test');
SELECT vs_test.fails($$SELECT vs_fin_close_blockers('2026-03-01')$$, 'staff without a finance role cannot see the close checklist');

-- ─── Personal-transfer classification ───────────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$SELECT vs_fin_classify_personal_transfer((SELECT id FROM vs_fin_personal_transfers WHERE bank_transaction_id = vs_test.txn('b2-l5')), 'reimbursement', '')$$,
  'a classification needs a written purpose');
SELECT vs_test.ok((SELECT 'A reimbursement needs its receipts attached' = ANY (p) AND EXISTS (SELECT 1 FROM unnest(p) x WHERE x LIKE '%does not fit reimbursement')
  FROM (SELECT vs_fin_classify_personal_transfer((SELECT id FROM vs_fin_personal_transfers WHERE bank_transaction_id = vs_test.txn('b2-l5')),
    'reimbursement', 'Supplies bought personally') p) q), 'a reimbursement without receipts, coded to due-from-officer, is flagged');
SELECT vs_test.ok((SELECT 'An advance or loan needs the board approval on file' = ANY (vs_fin_classify_personal_transfer(
    (SELECT id FROM vs_fin_personal_transfers WHERE bank_transaction_id = vs_test.txn('b2-l5')), 'officer_advance', 'Advance'))),
  'an officer advance without board approval is flagged');
INSERT INTO vs_fin_documents (personal_transfer_id, doc_type, storage_path, file_name)
  SELECT id, 'board_approval', 'approvals/' || id || '/minutes.pdf', 'minutes.pdf' FROM vs_fin_personal_transfers
  WHERE bank_transaction_id = vs_test.txn('b2-l5');
SELECT vs_test.ok((SELECT 'An advance or loan needs the board approval on file' = ANY (vs_fin_classify_personal_transfer(
    (SELECT id FROM vs_fin_personal_transfers WHERE bank_transaction_id = vs_test.txn('b2-l5')), 'officer_advance', 'Advance',
    (SELECT id FROM vs_fin_documents WHERE file_name = 'minutes.pdf')))), 'an unreviewed board approval does not count yet');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
UPDATE vs_fin_documents SET status = 'approved' WHERE file_name = 'minutes.pdf';
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.ok((SELECT p = ARRAY['Coded to account 1150, which does not fit officer advance'] FROM (SELECT vs_fin_classify_personal_transfer(
    (SELECT id FROM vs_fin_personal_transfers WHERE bank_transaction_id = vs_test.txn('b2-l5')), 'officer_advance', 'Advance',
    (SELECT id FROM vs_fin_documents WHERE file_name = 'minutes.pdf')) p) q),
  'with board approval on file, the only remaining problem is coding it to 1160');
SELECT vs_test.ok(cardinality(vs_fin_classify_personal_transfer(
    (SELECT id FROM vs_fin_personal_transfers WHERE bank_transaction_id = vs_test.txn('b2-l5')), 'due_from_officer',
    'Purpose not documented; owed back')) = 0, 'anything else is classified as due from officer');
SELECT vs_test.ok((SELECT due_from_officer_cents = 2050 AND open_transfers = 0 FROM vs_fin_officer_summary()),
  'due from officer shows its balance until it is cleared');

-- ─── Support: receipts, leases and fixing a coding with a reversal ─────────
INSERT INTO vs_fin_documents (payee_id, doc_type, storage_path, file_name, status)
  SELECT id, 'lease', 'payees/fake-landlord-b2/lease.pdf', 'lease.pdf', 'on_file' FROM vs_fin_payees WHERE slug = 'fake-landlord-b2';
-- The supplies line was coded without a payee: reverse it and code it again.
SELECT vs_fin_reverse_entry(vs_test.entry_of('b2-l7'), '2026-03-10', 'Payee was left off');
SELECT vs_test.fails($$SELECT vs_fin_code_bank_line(vs_test.txn('b2-l7'), 'expense', NULL, vs_test.one('5400', 800, 'management'))$$,
  'a line stays coded until its reversal is approved');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_approve_entry(id) FROM vs_fin_journal_entries WHERE status = 'pending_approval' AND source_type = 'reversal'
  AND entry_date = '2026-03-10';
SELECT vs_test.ok((SELECT NOT cleared FROM vs_fin_bank_lines(vs_test.bank('fake-op'), '2026-03-01') WHERE id = vs_test.txn('b2-l7')),
  'after the reversal posts, the bank line is uncleared again');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
INSERT INTO vs_fin_payees (slug, display_name, payee_kind) VALUES ('fake-supply-store', 'Fake Supply Store', 'vendor');
SELECT vs_fin_code_bank_line(vs_test.txn('b2-l7'), 'expense', 'Supplies', vs_test.one('5400', 800, 'management',
  (SELECT id FROM vs_fin_payees WHERE slug = 'fake-supply-store')));
SELECT vs_test.ok((SELECT end_reason = 'Entry was reversed' FROM vs_fin_bank_matches WHERE bank_transaction_id = vs_test.txn('b2-l7') AND NOT active),
  'the old match is ended with the reason kept');
INSERT INTO vs_fin_documents (bank_transaction_id, doc_type, storage_path, file_name)
  VALUES (vs_test.txn('b2-l7'), 'receipt', 'receipts/b2-l7/receipt.jpg', 'receipt.jpg');
-- Name where the unknown transfer went: it paid a client's bill.
INSERT INTO vs_fin_journal_entries (entry_date, memo) VALUES ('2026-03-20', 'Unknown Zelle identified as client bill');
SELECT vs_test.line('Unknown Zelle identified as client bill', 1, '5810', 'unrestricted-operating', 2400, 0, 'program');
SELECT vs_test.line('Unknown Zelle identified as client bill', 2, '1190', 'unrestricted-operating', 0, 2400);
SELECT vs_fin_submit_entry(id) FROM vs_fin_journal_entries
  WHERE status = 'draft' AND entered_by = auth.uid() AND entry_date BETWEEN '2026-03-01' AND '2026-03-31';
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_approve_entry(id) FROM vs_fin_journal_entries
  WHERE status = 'pending_approval' AND entry_date BETWEEN '2026-03-01' AND '2026-03-31';
SELECT vs_test.ok((SELECT bool_and(has_payee AND has_receipt) FROM vs_fin_bank_lines(vs_test.bank('fake-op'), '2026-03-01') WHERE needs_support),
  'every outflow that needs support now has a payee and a receipt (a lease counts for rent)');
SELECT vs_test.ok(NOT EXISTS (SELECT 1 FROM unnest(vs_fin_close_blockers('2026-03-01')) b WHERE b LIKE '%1190%' OR b LIKE '%outflow%' OR b LIKE '%personal%'),
  'support, 1190 and personal-transfer blockers are cleared');

-- ─── Reconciliation ─────────────────────────────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-000000000b05', 'fin.reviewer@example.test');
SELECT vs_test.fails($$SELECT vs_fin_prepare_reconciliation(vs_test.bank('fake-op'), '2026-03-01', 0, 58250)$$,
  'the reviewer cannot prepare a reconciliation');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_fin_prepare_reconciliation(vs_test.bank('fake-op'), '2026-03-01', 0, 58000);
SELECT vs_test.ok((SELECT status = 'in_progress' AND difference_cents = 250 FROM vs_fin_reconciliations
  WHERE bank_account_id = vs_test.bank('fake-op') AND period_month = '2026-03-01'), 'a wrong ending balance leaves it in progress with the difference shown');
SELECT vs_test.fails($$SELECT vs_fin_signoff_reconciliation((SELECT id FROM vs_fin_reconciliations WHERE bank_account_id = vs_test.bank('fake-op')))$$,
  'the bookkeeper cannot sign off');
SELECT vs_fin_prepare_reconciliation(vs_test.bank('fake-op'), '2026-03-01', 0, 58250, 'March tie-out');
SELECT vs_test.ok((SELECT status = 'prepared' AND difference_cents = 0 AND book_balance_cents = 58250 AND cardinality(problems) = 0
  FROM vs_fin_reconciliations WHERE bank_account_id = vs_test.bank('fake-op') AND period_month = '2026-03-01'),
  'books equal the bank and it is prepared');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_signoff_reconciliation((SELECT id FROM vs_fin_reconciliations WHERE bank_account_id = vs_test.bank('fake-op') AND period_month = '2026-03-01'));
SELECT vs_test.ok((SELECT status = 'signed_off' AND signed_off_by = '00000000-0000-0000-0000-000000000b02' FROM vs_fin_reconciliations
  WHERE bank_account_id = vs_test.bank('fake-op') AND period_month = '2026-03-01'), 'the approver signs it off');
SELECT vs_fin_prepare_reconciliation(vs_test.bank('fake-save'), '2026-03-01', 0, 5000);
SELECT vs_test.fails($$SELECT vs_fin_signoff_reconciliation((SELECT id FROM vs_fin_reconciliations WHERE bank_account_id = vs_test.bank('fake-save')))$$,
  'an approver cannot sign off a reconciliation they prepared');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b06', 'fin.approver2@example.test');
SELECT vs_fin_signoff_reconciliation((SELECT id FROM vs_fin_reconciliations WHERE bank_account_id = vs_test.bank('fake-save')));

-- Signed means locked.
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_test.fails($$SELECT vs_fin_import_bank_lines(vs_test.bank('fake-op'), 'late.csv', repeat('f', 64),
    jsonb_build_array(vs_test.line_json('b2-late', '2026-03-30', 'LATE FEE', -100)))$$,
  'no new bank lines can arrive in a signed-off month');
SELECT vs_test.fails($$SELECT vs_fin_prepare_reconciliation(vs_test.bank('fake-op'), '2026-03-01', 0, 58250)$$,
  'a signed-off reconciliation cannot be prepared again until it is reopened');
SELECT vs_test.fails($$SELECT vs_fin_unmatch_entry(vs_test.entry_of('b2-l1'), 'oops')$$,
  'matches in a signed-off month cannot be ended');
SELECT vs_test.fails($$SELECT vs_fin_reopen_reconciliation((SELECT id FROM vs_fin_reconciliations WHERE bank_account_id = vs_test.bank('fake-op') AND period_month = '2026-03-01'), 'x')$$,
  'the bookkeeper cannot reopen a reconciliation');
RESET ROLE;
SELECT vs_test.fails($$UPDATE vs_fin_reconciliations SET statement_ending_cents = 1 WHERE period_month = '2026-03-01'$$,
  'a signed-off reconciliation cannot be edited, even by the database owner');
SELECT vs_test.fails($$DELETE FROM vs_fin_reconciliations$$, 'reconciliations cannot be deleted');
SELECT vs_test.fails($$UPDATE vs_fin_reconciliation_events SET reason = 'x'$$, 'reconciliation history cannot be edited');
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_test.fails($$SELECT vs_fin_reopen_reconciliation((SELECT id FROM vs_fin_reconciliations WHERE bank_account_id = vs_test.bank('fake-op') AND period_month = '2026-03-01'), '')$$,
  'reopening a reconciliation needs a reason');
SELECT vs_fin_reopen_reconciliation((SELECT id FROM vs_fin_reconciliations WHERE bank_account_id = vs_test.bank('fake-op') AND period_month = '2026-03-01'),
  'Statement re-checked');
SELECT vs_test.ok((SELECT count(*) = 2 FROM vs_fin_reconciliation_events e JOIN vs_fin_reconciliations r ON r.id = e.reconciliation_id
  WHERE r.bank_account_id = vs_test.bank('fake-op') AND r.period_month = '2026-03-01' AND e.action IN ('signed_off', 'reopened')),
  'sign-off and reopen are both on record');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_fin_prepare_reconciliation(vs_test.bank('fake-op'), '2026-03-01', 0, 58250, 'Re-checked');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_signoff_reconciliation((SELECT id FROM vs_fin_reconciliations WHERE bank_account_id = vs_test.bank('fake-op') AND period_month = '2026-03-01'));

-- ─── Close and stay closed ──────────────────────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_test.ok(cardinality(vs_fin_close_blockers('2026-03-01')) = 0, 'with everything reconciled and supported, nothing blocks the close');
SELECT vs_fin_close_period('2026-03-01', 'March closed');
SELECT vs_test.ok(vs_fin_period_is_closed('2026-03-15'), 'the bookkeeper closes the month');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_test.fails($$SELECT vs_fin_reopen_reconciliation((SELECT id FROM vs_fin_reconciliations WHERE bank_account_id = vs_test.bank('fake-op') AND period_month = '2026-03-01'), 'x')$$,
  'a reconciliation in a closed month cannot be reopened until the month is');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$SELECT vs_fin_classify_personal_transfer((SELECT id FROM vs_fin_personal_transfers WHERE bank_transaction_id = vs_test.txn('b2-l5')), 'loan', 'changed')$$,
  'a personal transfer in a closed month cannot be reclassified');
RESET ROLE;
SELECT vs_test.fails($$INSERT INTO vs_fin_bank_transactions (bank_account_id, source_key, posted_on, description, amount_cents)
  VALUES (vs_test.bank('fake-op'), 'b2-closed', '2026-03-31', 'X', -1)$$, 'no bank line can be added to a closed month, even by the database owner');
SELECT vs_test.ok(vs_test.rows($$INSERT INTO vs_fin_bank_transactions (bank_account_id, source_key, posted_on, description, amount_cents)
  VALUES (vs_test.bank('fake-op'), 'b2-l1', '2026-03-02', 'GRANT DEPOSIT', 100000) ON CONFLICT DO NOTHING$$) = 0,
  're-running an earlier load into a closed month skips quietly instead of failing');

-- ─── Matching an entry that was entered by hand ─────────────────────────────
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_fin_import_bank_lines(vs_test.bank('fake-op'), 'fake-op-april.csv', repeat('9', 64), jsonb_build_array(
  vs_test.line_json('b2-a1', '2026-04-02', 'DEPOSIT', 2500), vs_test.line_json('b2-a2', '2026-04-03', 'POS PURCHASE', -999)));
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
INSERT INTO vs_fin_journal_entries (entry_date, memo) VALUES ('2026-04-02', 'Donation deposited');
SELECT vs_test.line('Donation deposited', 1, '1010-2001', 'unrestricted-operating', 2400, 0);
SELECT vs_test.line('Donation deposited', 2, '4200', 'unrestricted-operating', 0, 2400);
SELECT vs_test.fails($$SELECT vs_fin_match_bank_lines(vs_test.entry('Donation deposited'), ARRAY[vs_test.txn('b2-a1')], 'income')$$,
  'an entry whose cash lines differ from the bank line cannot be matched');
UPDATE vs_fin_journal_lines SET debit_cents = 2500 WHERE entry_id = vs_test.entry('Donation deposited') AND line_no = 1;
UPDATE vs_fin_journal_lines SET credit_cents = 2500 WHERE entry_id = vs_test.entry('Donation deposited') AND line_no = 2;
SELECT vs_fin_match_bank_lines(vs_test.entry('Donation deposited'), ARRAY[vs_test.txn('b2-a1')], 'income');
SELECT vs_test.ok(vs_test.entry_of('b2-a1') = vs_test.entry('Donation deposited'), 'an entry entered by hand can be matched to its bank line');
SELECT vs_test.fails($$SELECT vs_fin_match_bank_lines(vs_test.entry('Donation deposited'), ARRAY[vs_test.txn('b2-a1')], 'income')$$,
  'a bank line cannot be matched twice');
SELECT vs_test.fails($$SELECT vs_fin_unmatch_entry(vs_test.entry('Donation deposited'), '')$$, 'ending a match needs a reason');
SELECT vs_test.ok(vs_fin_unmatch_entry(vs_test.entry('Donation deposited'), 'Wrong deposit') = 1, 'a match can be ended with a reason');
SELECT vs_test.ok((SELECT count(*) = 1 FROM vs_fin_bank_matches WHERE bank_transaction_id = vs_test.txn('b2-a1') AND NOT active AND end_reason = 'Wrong deposit'),
  'the ended match stays on record');
-- Deleting a coded draft removes its match, and the audit log keeps it.
SELECT vs_fin_code_bank_line(vs_test.txn('b2-a2'), 'expense', 'Purchase', vs_test.one('5400', 999, 'management'));
DELETE FROM vs_fin_journal_entries WHERE id = vs_test.entry_of('b2-a2');
SELECT vs_test.ok(vs_test.entry_of('b2-a2') IS NULL, 'deleting a coded draft frees the bank line');
SELECT vs_test.fails($$INSERT INTO vs_fin_bank_matches (bank_transaction_id, journal_entry_id, bank_category, match_kind)
  VALUES (vs_test.txn('b2-a2'), vs_test.entry('Donation deposited'), 'income', 'matched_existing_entry')$$,
  'matches cannot be written directly, only through the matching steps');
SELECT vs_test.login('00000000-0000-0000-0000-0000000000e1', 'test.exec@example.test');
SELECT vs_test.ok((SELECT count(*) = 0 FROM vs_fin_bank_matches) AND (SELECT count(*) = 0 FROM vs_fin_reconciliations),
  'staff without a finance role see no matches or reconciliations');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b05', 'fin.reviewer@example.test');
SELECT vs_test.ok((SELECT count(*) >= 2 FROM vs_fin_reconciliations), 'the reviewer can read reconciliations');
RESET ROLE;
SELECT vs_test.fails($$UPDATE vs_fin_bank_matches SET bank_category = 'other' WHERE bank_transaction_id = vs_test.txn('b2-l1')$$,
  'a match cannot be edited, even by the database owner');
SELECT vs_test.fails($$DELETE FROM vs_fin_bank_matches WHERE bank_transaction_id = vs_test.txn('b2-l1')$$,
  'a match cannot be deleted, even by the database owner');
SELECT vs_test.ok(EXISTS (SELECT 1 FROM vs_audit_log WHERE table_name = 'vs_fin_bank_matches' AND action = 'DELETE'
  AND actor_email = 'fin.enterer@example.test'), 'the removed match of a deleted draft is in the audit log');
SELECT vs_test.ok(EXISTS (SELECT 1 FROM vs_audit_log WHERE table_name = 'vs_fin_reconciliations' AND action = 'UPDATE'
  AND actor_email = 'fin.approver@example.test' AND after_json->>'status' = 'signed_off'), 'reconciliation sign-off is in the audit log');
SELECT vs_test.ok(EXISTS (SELECT 1 FROM vs_audit_log WHERE table_name = 'vs_fin_personal_transfers' AND action = 'UPDATE'
  AND actor_email = 'fin.enterer@example.test' AND after_json->>'classification' = 'due_from_officer'), 'personal-transfer classification is in the audit log');
