-- Accounting Phase 1: double-entry journal, posting rules, approvals and
-- separation of duties, reversals, closed periods, audit trail.
-- Runs after finance-foundation-tests.sql. Fake people and fake money only.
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
CREATE OR REPLACE FUNCTION vs_test.rows(p_sql text) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  EXECUTE p_sql;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
GRANT USAGE ON SCHEMA vs_test TO authenticated, anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA vs_test TO authenticated, anon;

-- Shorthands for ids (as the owner; fake chart and funds).
CREATE OR REPLACE FUNCTION vs_test.acct(p_code text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT id FROM public.vs_fin_accounts WHERE code = p_code $$;
CREATE OR REPLACE FUNCTION vs_test.fund(p_code text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT id FROM public.vs_fin_funds WHERE code = p_code $$;
CREATE OR REPLACE FUNCTION vs_test.entry(p_memo text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT id FROM public.vs_fin_journal_entries WHERE memo = p_memo ORDER BY entry_number DESC LIMIT 1 $$;
CREATE OR REPLACE FUNCTION vs_test.status(p_memo text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT status FROM public.vs_fin_journal_entries WHERE memo = p_memo ORDER BY entry_number DESC LIMIT 1 $$;
-- Adds a line to a draft as the signed-in user.
CREATE OR REPLACE FUNCTION vs_test.line(p_memo text, p_no int, p_acct text, p_fund text, p_dr bigint, p_cr bigint, p_class text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.vs_fin_journal_lines (entry_id, line_no, account_id, fund_id, debit_cents, credit_cents, functional_class)
  VALUES (vs_test.entry(p_memo), p_no, vs_test.acct(p_acct), vs_test.fund(p_fund), p_dr, p_cr, p_class);
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA vs_test TO authenticated;

INSERT INTO public.vs_fin_funds (code, name, restriction, notes)
VALUES ('test-restricted', 'Test Restricted Fund', 'with_donor_restrictions', 'fake')
ON CONFLICT (code) DO NOTHING;

SELECT vs_test.ok(vs_test.acct('1170') IS NOT NULL AND vs_test.acct('2170') IS NOT NULL AND (SELECT count(*) = 53 FROM public.vs_fin_accounts WHERE code <> '2120'),
  'due to / due from other funds accounts exist so every fund can balance on its own');

-- ─── Drafts and posting rules ───────────────────────────────────────────────
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
INSERT INTO vs_fin_journal_entries (entry_date, memo, source_type) VALUES ('2025-11-15', 'Rent help for unit 4', 'manual');
SELECT vs_test.ok(vs_test.status('Rent help for unit 4') = 'draft', 'the enterer starts a draft entry');
SELECT vs_test.ok((SELECT entered_by = '00000000-0000-0000-0000-000000000b03' FROM vs_fin_journal_entries
  WHERE id = vs_test.entry('Rent help for unit 4')), 'the draft records who entered it');
SELECT vs_test.line('Rent help for unit 4', 1, '5800', 'unrestricted-operating', 10000, 0);
SELECT vs_test.fails($$SELECT vs_fin_submit_entry(vs_test.entry('Rent help for unit 4'))$$,
  'a one-line, unbalanced draft cannot be submitted');
SELECT vs_test.line('Rent help for unit 4', 2, '1010', 'unrestricted-operating', 0, 10000);
SELECT vs_test.ok((SELECT 'Line 1 is an expense and needs program, management or fundraising' = ANY (vs_fin_entry_problems(id))
  FROM vs_fin_journal_entries WHERE id = vs_test.entry('Rent help for unit 4')), 'an expense line needs a functional class');
SELECT vs_test.fails($$SELECT vs_fin_submit_entry(vs_test.entry('Rent help for unit 4'))$$,
  'an expense without program / management / fundraising cannot be submitted');
UPDATE vs_fin_journal_lines SET functional_class = 'program' WHERE entry_id = vs_test.entry('Rent help for unit 4') AND line_no = 1;
SELECT vs_test.fails($$INSERT INTO vs_fin_journal_lines (entry_id, line_no, account_id, fund_id, debit_cents, credit_cents)
  VALUES (vs_test.entry('Rent help for unit 4'), 3, vs_test.acct('1010'), vs_test.fund('unrestricted-operating'), 100, 100)$$,
  'a line cannot be both a debit and a credit');
SELECT vs_test.fails($$UPDATE vs_fin_journal_entries SET status = 'posted' WHERE id = vs_test.entry('Rent help for unit 4')$$,
  'the app cannot write an entry''s status directly');
SELECT vs_test.fails($$INSERT INTO vs_fin_journal_entries (entry_date, memo, status) VALUES ('2025-11-15', 'sneaky', 'posted')$$,
  'an entry cannot be created already posted');
SELECT vs_test.ok(cardinality(vs_fin_entry_problems(vs_test.entry('Rent help for unit 4'))) = 0, 'the balanced entry has no problems');
SELECT vs_fin_submit_entry(vs_test.entry('Rent help for unit 4'));
SELECT vs_test.ok(vs_test.status('Rent help for unit 4') = 'pending_approval', 'the enterer submits it for approval');
SELECT vs_test.ok(vs_test.rows($$UPDATE vs_fin_journal_entries SET memo = 'changed' WHERE id = vs_test.entry('Rent help for unit 4')$$) = 0,
  'a submitted entry cannot be edited');
SELECT vs_test.fails($$SELECT vs_test.line('Rent help for unit 4', 3, '1010', 'unrestricted-operating', 1, 0)$$,
  'lines cannot be added to a submitted entry');
SELECT vs_test.fails($$SELECT vs_fin_approve_entry(vs_test.entry('Rent help for unit 4'))$$, 'the enterer cannot approve');

-- Per-fund balance: restricted money never mixes.
INSERT INTO vs_fin_journal_entries (entry_date, memo) VALUES ('2025-11-16', 'Cross-fund mistake');
SELECT vs_test.line('Cross-fund mistake', 1, '5800', 'test-restricted', 5000, 0, 'program');
SELECT vs_test.line('Cross-fund mistake', 2, '1010', 'unrestricted-operating', 0, 5000);
SELECT vs_test.fails($$SELECT vs_fin_submit_entry(vs_test.entry('Cross-fund mistake'))$$,
  'an entry that moves money between funds without due-to / due-from lines cannot be submitted');
SELECT vs_test.line('Cross-fund mistake', 3, '2170', 'test-restricted', 0, 5000);
SELECT vs_test.line('Cross-fund mistake', 4, '1170', 'unrestricted-operating', 5000, 0);
SELECT vs_fin_submit_entry(vs_test.entry('Cross-fund mistake'));
SELECT vs_test.ok(vs_test.status('Cross-fund mistake') = 'pending_approval', 'with due-to / due-from lines every fund balances and it can be submitted');

-- ─── Approval and separation of duties ──────────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_test.fails($$SELECT vs_fin_approve_entry(vs_test.entry('Rent help for unit 4'))$$, 'the bookkeeper cannot approve');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b01', 'fin.admin@example.test');
SELECT vs_test.fails($$SELECT vs_fin_approve_entry(vs_test.entry('Rent help for unit 4'))$$, 'the finance admin cannot approve');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_approve_entry(vs_test.entry('Rent help for unit 4'));
SELECT vs_test.ok((SELECT status = 'posted' AND approved_by = '00000000-0000-0000-0000-000000000b02' AND posted_at IS NOT NULL
  FROM vs_fin_journal_entries WHERE id = vs_test.entry('Rent help for unit 4')), 'the approver posts it');
SELECT vs_fin_approve_entry(vs_test.entry('Cross-fund mistake'));

INSERT INTO vs_fin_journal_entries (entry_date, memo) VALUES ('2025-11-20', 'Approver own entry');
SELECT vs_test.line('Approver own entry', 1, '5900', 'unrestricted-operating', 1200, 0, 'management');
SELECT vs_test.line('Approver own entry', 2, '1010', 'unrestricted-operating', 0, 1200);
SELECT vs_fin_submit_entry(vs_test.entry('Approver own entry'));
SELECT vs_test.fails($$SELECT vs_fin_approve_entry(vs_test.entry('Approver own entry'))$$,
  'an approver cannot approve an entry they entered');
SELECT vs_test.fails($$SELECT vs_fin_reject_entry(vs_test.entry('Approver own entry'), 'self review')$$,
  'an approver cannot review their own entry');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b06', 'fin.approver2@example.test');
SELECT vs_fin_approve_entry(vs_test.entry('Approver own entry'));
SELECT vs_test.ok(vs_test.status('Approver own entry') = 'posted', 'a second approver can approve it');

-- Reject and recall.
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
INSERT INTO vs_fin_journal_entries (entry_date, memo) VALUES ('2025-11-22', 'Wrong account entry');
SELECT vs_test.line('Wrong account entry', 1, '5400', 'unrestricted-operating', 700, 0, 'management');
SELECT vs_test.line('Wrong account entry', 2, '1010', 'unrestricted-operating', 0, 700);
SELECT vs_fin_submit_entry(vs_test.entry('Wrong account entry'));
SELECT vs_fin_recall_entry(vs_test.entry('Wrong account entry'));
SELECT vs_test.ok(vs_test.status('Wrong account entry') = 'draft', 'the person who entered it can recall it to a draft');
SELECT vs_fin_submit_entry(vs_test.entry('Wrong account entry'));
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$SELECT vs_fin_recall_entry(vs_test.entry('Wrong account entry'))$$, 'someone else cannot recall it');
SELECT vs_test.fails($$SELECT vs_fin_submit_entry(vs_test.entry('Approver own entry'))$$, 'a posted entry cannot be submitted again');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_test.fails($$SELECT vs_fin_reject_entry(vs_test.entry('Wrong account entry'), '  ')$$, 'a rejection needs a reason');
SELECT vs_fin_reject_entry(vs_test.entry('Wrong account entry'), 'Supplies should be coded to IT');
SELECT vs_test.ok((SELECT status = 'rejected' AND reject_reason = 'Supplies should be coded to IT'
  FROM vs_fin_journal_entries WHERE id = vs_test.entry('Wrong account entry')), 'the approver rejects it with a reason');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_test.ok(vs_test.rows($$DELETE FROM vs_fin_journal_entries WHERE id = vs_test.entry('Wrong account entry')$$) = 0,
  'a rejected entry is kept for the record');
RESET ROLE;

-- ─── Posted entries are frozen, even for the database owner ────────────────
SELECT vs_test.fails($$UPDATE vs_fin_journal_entries SET memo = 'edited' WHERE memo = 'Rent help for unit 4'$$,
  'a posted entry cannot be edited, even by the database owner');
SELECT vs_test.fails($$DELETE FROM vs_fin_journal_entries WHERE memo = 'Rent help for unit 4'$$,
  'a posted entry cannot be deleted, even by the database owner');
SELECT vs_test.fails($$UPDATE vs_fin_journal_lines SET debit_cents = 1 WHERE entry_id = vs_test.entry('Rent help for unit 4') AND line_no = 1$$,
  'a posted line cannot be changed, even by the database owner');
SELECT vs_test.fails($$DELETE FROM vs_fin_journal_lines WHERE entry_id = vs_test.entry('Rent help for unit 4')$$,
  'a posted line cannot be deleted, even by the database owner');
SELECT vs_test.fails($$UPDATE vs_fin_journal_entries SET reject_reason = 'x' WHERE memo = 'Wrong account entry'$$,
  'a rejected entry cannot be changed');
SELECT vs_test.fails($$UPDATE vs_fin_journal_entries SET approved_by = entered_by WHERE memo = 'Approver own entry'$$,
  'the record can never show someone approving their own entry');

-- Even the owner cannot push an unbalanced entry past draft.
INSERT INTO vs_fin_journal_entries (entry_date, memo, entered_by) VALUES ('2025-11-25', 'Owner unbalanced', '00000000-0000-0000-0000-000000000b04');
INSERT INTO vs_fin_journal_lines (entry_id, line_no, account_id, fund_id, debit_cents, credit_cents)
  VALUES (vs_test.entry('Owner unbalanced'), 1, vs_test.acct('1010'), vs_test.fund('unrestricted-operating'), 999, 0);
BEGIN;
SET CONSTRAINTS ALL IMMEDIATE;
SELECT vs_test.fails($$UPDATE vs_fin_journal_entries SET status = 'pending_approval' WHERE memo = 'Owner unbalanced'$$,
  'an unbalanced entry cannot be saved as submitted, even by the database owner');
COMMIT;

-- ─── Reversals ──────────────────────────────────────────────────────────────
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$SELECT vs_fin_reverse_entry(vs_test.entry('Rent help for unit 4'), '2025-12-03', '')$$,
  'a reversal needs a reason');
SELECT vs_fin_reverse_entry(vs_test.entry('Rent help for unit 4'), '2025-12-03', 'Landlord returned the check');
SELECT vs_test.ok((SELECT status = 'pending_approval' AND source_type = 'reversal' AND reverses_entry_id = vs_test.entry('Rent help for unit 4')
  FROM vs_fin_journal_entries WHERE memo LIKE 'Reversal of entry #%Landlord returned the check'),
  'reversing creates a mirror entry that waits for approval');
SELECT vs_test.ok((SELECT sum(l.debit_cents) = 10000 AND bool_and((a.code = '1010') = (l.debit_cents > 0))
  FROM vs_fin_journal_lines l JOIN vs_fin_accounts a ON a.id = l.account_id
  JOIN vs_fin_journal_entries e ON e.id = l.entry_id WHERE e.memo LIKE 'Reversal of entry #%Landlord%'),
  'the reversal swaps every debit and credit');
SELECT vs_test.fails($$SELECT vs_fin_reverse_entry(vs_test.entry('Rent help for unit 4'), '2025-12-04', 'again')$$,
  'an entry cannot get a second reversal');
SELECT vs_test.fails($$SELECT vs_fin_recall_entry((SELECT id FROM vs_fin_journal_entries WHERE memo LIKE 'Reversal of entry #%Landlord%'))$$,
  'a reversal cannot be pulled back and edited');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_approve_entry((SELECT id FROM vs_fin_journal_entries WHERE memo LIKE 'Reversal of entry #%Landlord%'));
SELECT vs_test.ok((SELECT reversed_by_entry_id IS NOT NULL AND status = 'posted' FROM vs_fin_journal_entries
  WHERE id = vs_test.entry('Rent help for unit 4')), 'once the reversal posts, the original shows it was reversed and stays posted');
SELECT vs_test.ok((SELECT balance_cents FROM vs_fin_trial_balance('2025-11-01', '2026-12-31', vs_test.fund('unrestricted-operating')) WHERE code = '5800') = 0,
  'the original and its reversal net to zero in the unrestricted fund');
SELECT vs_test.fails($$SELECT vs_fin_reverse_entry((SELECT id FROM vs_fin_journal_entries WHERE memo LIKE 'Reversal of entry #%Landlord%'), '2025-12-05', 'undo')$$,
  'a reversal cannot itself be reversed');

-- ─── Trial balance ──────────────────────────────────────────────────────────
SELECT vs_test.ok((SELECT sum(debit_cents) = sum(credit_cents) FROM vs_fin_trial_balance()),
  'total debits equal total credits in the trial balance');
SELECT vs_test.ok((SELECT balance_cents FROM vs_fin_trial_balance(NULL, NULL, vs_test.fund('test-restricted')) WHERE code = '5800') = 5000,
  'the trial balance can be run for one fund');
SELECT vs_test.ok(NOT EXISTS (SELECT 1 FROM vs_fin_trial_balance() WHERE code = '5400'),
  'rejected entries never reach the trial balance');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b05', 'fin.reviewer@example.test');
SELECT vs_test.ok((SELECT count(*) > 0 FROM vs_fin_trial_balance()), 'the reviewer can read the trial balance');
SELECT vs_test.fails($$INSERT INTO vs_fin_journal_entries (entry_date, memo) VALUES ('2025-11-30', 'reviewer entry')$$,
  'the reviewer cannot enter journal entries');
SELECT vs_test.login('00000000-0000-0000-0000-0000000000e1', 'test.exec@example.test');
SELECT vs_test.fails($$SELECT * FROM vs_fin_trial_balance()$$, 'staff without a finance role cannot run the trial balance');
SELECT vs_test.ok((SELECT count(*) = 0 FROM vs_fin_journal_entries), 'staff without a finance role see no journal entries');

-- ─── Closed periods ─────────────────────────────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$SELECT vs_fin_close_period('2025-11-01', 'enterer')$$, 'the enterer cannot close a month');
SELECT vs_test.fails($$INSERT INTO vs_fin_periods (period_month, status, closed_at) VALUES ('2025-11-01', 'closed', now())$$,
  'months cannot be closed by writing the table directly');
INSERT INTO vs_fin_journal_entries (entry_date, memo) VALUES ('2025-11-28', 'Late November draft');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_test.fails($$SELECT vs_fin_close_period('2025-11-01', 'month end')$$, 'a month with an open draft cannot close');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.ok(vs_test.rows($$DELETE FROM vs_fin_journal_entries WHERE memo = 'Late November draft'$$) = 1,
  'the person who entered a draft can delete it');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_test.ok(vs_test.rows($$DELETE FROM vs_fin_journal_entries WHERE memo = 'Owner unbalanced'$$) = 1,
  'its owner can still delete an unsubmitted draft');
SELECT vs_fin_close_period('2025-11-01', 'November reconciled');
SELECT vs_test.ok(vs_fin_period_is_closed('2025-11-30'), 'the bookkeeper closes November');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
INSERT INTO vs_fin_journal_entries (entry_date, memo) VALUES ('2025-11-30', 'Backdated entry');
SELECT vs_test.line('Backdated entry', 1, '5900', 'unrestricted-operating', 300, 0, 'management');
SELECT vs_test.line('Backdated entry', 2, '1010', 'unrestricted-operating', 0, 300);
SELECT vs_test.fails($$SELECT vs_fin_submit_entry(vs_test.entry('Backdated entry'))$$, 'nothing can be submitted into a closed month');
SELECT vs_test.fails($$SELECT vs_fin_reverse_entry(vs_test.entry('Approver own entry'), '2025-11-30', 'fix')$$,
  'a reversal cannot be dated in a closed month');
UPDATE vs_fin_journal_entries SET entry_date = '2025-12-02' WHERE memo = 'Backdated entry';
SELECT vs_fin_submit_entry(vs_test.entry('Backdated entry'));
RESET ROLE;
-- Close December with the entry pending is refused; the owner forcing a post into a closed month is refused too.
SELECT vs_test.fails($$UPDATE vs_fin_journal_entries SET status = 'posted', approved_by = entered_by,
  approved_at = now(), posted_at = now() WHERE memo = 'Backdated entry'$$,
  'the database refuses to record anyone approving their own entry, even from the owner');
BEGIN;
INSERT INTO vs_fin_periods (period_month, status, closed_at, closed_by) VALUES ('2025-12-01', 'closed', now(), '00000000-0000-0000-0000-000000000b04');
SELECT vs_test.fails($$UPDATE vs_fin_journal_entries SET status = 'posted', approved_by = '00000000-0000-0000-0000-000000000b02',
  approved_at = now(), posted_at = now() WHERE memo = 'Backdated entry'$$,
  'nothing can post into a closed month, even by the database owner');
ROLLBACK;
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_test.fails($$SELECT vs_fin_close_period('2025-12-01', 'early')$$, 'a month with an entry waiting for approval cannot close');
SELECT vs_test.fails($$SELECT vs_fin_reopen_period('2025-11-01', 'need a fix')$$, 'the bookkeeper cannot reopen a month');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_test.fails($$SELECT vs_fin_reopen_period('2025-11-01', '')$$, 'reopening needs a reason');
SELECT vs_fin_reopen_period('2025-11-01', 'Bank found a missed fee');
SELECT vs_test.ok(NOT vs_fin_period_is_closed('2025-11-15'), 'the approver reopens November with a reason');
SELECT vs_test.ok((SELECT count(*) = 2 FROM vs_fin_period_events WHERE period_month = '2025-11-01'),
  'the close and the reopen are both on record');
SELECT vs_test.ok((SELECT reopen_reason = 'Bank found a missed fee' AND reopened_by = '00000000-0000-0000-0000-000000000b02'
  FROM vs_fin_periods WHERE period_month = '2025-11-01'), 'the period shows who reopened it and why');
RESET ROLE;
SELECT vs_test.fails($$UPDATE vs_fin_period_events SET reason = 'edited'$$, 'period history cannot be edited');
SELECT vs_test.fails($$DELETE FROM vs_fin_period_events$$, 'period history cannot be deleted');

-- ─── Support documents and audit trail ──────────────────────────────────────
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
INSERT INTO vs_fin_documents (journal_entry_id, doc_type, storage_path, file_name)
  VALUES (vs_test.entry('Rent help for unit 4'), 'receipt', 'receipts/je-test/receipt.pdf', 'receipt.pdf');
SELECT vs_test.ok((SELECT count(*) = 1 FROM vs_fin_documents WHERE journal_entry_id = vs_test.entry('Rent help for unit 4')),
  'a support document can be attached to a posted entry');
RESET ROLE;
SELECT vs_test.ok(EXISTS (SELECT 1 FROM vs_audit_log WHERE table_name = 'vs_fin_journal_entries' AND action = 'UPDATE'
    AND actor_email = 'fin.approver@example.test' AND after_json->>'status' = 'posted'),
  'posting is in the audit log with the approver''s name');
SELECT vs_test.ok(EXISTS (SELECT 1 FROM vs_audit_log WHERE table_name = 'vs_fin_journal_lines' AND action = 'INSERT'
    AND actor_email = 'fin.enterer@example.test'), 'every journal line is in the audit log with who entered it');
SELECT vs_test.ok(EXISTS (SELECT 1 FROM vs_audit_log WHERE table_name = 'vs_fin_period_events' AND actor_email = 'fin.approver@example.test'),
  'reopening a month is in the audit log');
SELECT vs_test.ok(EXISTS (SELECT 1 FROM vs_audit_log WHERE table_name = 'vs_fin_journal_entries' AND action = 'DELETE'
    AND actor_email = 'fin.enterer@example.test'), 'deleting a draft is in the audit log');
