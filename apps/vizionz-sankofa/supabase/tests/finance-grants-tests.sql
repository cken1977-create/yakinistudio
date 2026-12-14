-- Accounting Phase 3: grant control. Awards and budget lines, budget-line and
-- restricted-fund posting rules, requisitions (drafted -> submitted -> paid, or
-- denied -> fixed -> resubmitted), bills, allocation plans, release from
-- restriction, budget vs actual and the grant close-lock rule.
-- Runs after finance-banking-tests.sql. Fake people, fake funders, fake money.
\set ON_ERROR_STOP on
SET client_min_messages = notice;

CREATE OR REPLACE FUNCTION vs_test.award(p_code text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT id FROM public.vs_fin_awards WHERE code = p_code $$;
CREATE OR REPLACE FUNCTION vs_test.bl(p_award text, p_line text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT bl.id FROM public.vs_fin_budget_lines bl JOIN public.vs_fin_awards a ON a.id = bl.award_id
     WHERE a.code = p_award AND bl.line_code = p_line $$;
CREATE OR REPLACE FUNCTION vs_test.req(p_award text, p_number text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT q.id FROM public.vs_fin_requisitions q JOIN public.vs_fin_awards a ON a.id = q.award_id
     WHERE a.code = p_award AND q.number = p_number $$;
CREATE OR REPLACE FUNCTION vs_test.req_status(p_award text, p_number text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT status FROM public.vs_fin_requisitions WHERE id = vs_test.req(p_award, p_number) $$;
CREATE OR REPLACE FUNCTION vs_test.bill(p_desc text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT id FROM public.vs_fin_bills WHERE description = p_desc ORDER BY created_at DESC LIMIT 1 $$;
CREATE OR REPLACE FUNCTION vs_test.bal(p_acct text, p_fund text) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT coalesce(sum(l.debit_cents - l.credit_cents), 0)::bigint FROM public.vs_fin_journal_lines l
     JOIN public.vs_fin_journal_entries e ON e.id = l.entry_id AND e.status = 'posted'
     WHERE l.account_id = vs_test.acct(p_acct) AND l.fund_id = vs_test.fund(p_fund) $$;
CREATE OR REPLACE FUNCTION vs_test.bline(p_memo text, p_no int, p_acct text, p_fund text, p_dr bigint, p_cr bigint,
  p_class text, p_award text, p_line text)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.vs_fin_journal_lines (entry_id, line_no, account_id, fund_id, debit_cents, credit_cents, functional_class, budget_line_id)
  VALUES (vs_test.entry(p_memo), p_no, vs_test.acct(p_acct), vs_test.fund(p_fund), p_dr, p_cr, p_class, vs_test.bl(p_award, p_line));
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA vs_test TO authenticated;

INSERT INTO public.vs_fin_funds (code, name, restriction, notes) VALUES
  ('fake-grant-a', 'Fake Grant A', 'with_donor_restrictions', 'fake'),
  ('fake-contract-b', 'Fake Contract B', 'without_donor_restrictions', 'fake')
ON CONFLICT (code) DO NOTHING;
INSERT INTO public.vs_fin_payees (slug, display_name, payee_kind) VALUES ('fake-vendor-g3', 'Fake Vendor G3', 'vendor')
ON CONFLICT (slug) DO NOTHING;

SELECT vs_test.ok(vs_test.acct('2120') IS NOT NULL, 'a gross receipts tax payable account exists for contract invoices');

-- ─── Awards and budgets ─────────────────────────────────────────────────────
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$INSERT INTO vs_fin_awards (code, name, funder_name, fund_id, award_kind, payment_basis, award_amount_cents, revenue_account_id)
  VALUES ('nope', 'Nope', 'Fake Funder', vs_test.fund('fake-grant-a'), 'grant', 'reimbursement', 100, vs_test.acct('4000'))$$,
  'the enterer cannot set up awards');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
INSERT INTO vs_fin_awards (code, name, funder_name, fund_id, award_kind, payment_basis, award_amount_cents, period_start, period_end,
  revenue_account_id, is_federal)
VALUES ('fake-a', 'Fake Grant A', 'Fake Housing Funder', vs_test.fund('fake-grant-a'), 'grant', 'reimbursement', 100000,
  '2026-06-01', '2026-12-31', vs_test.acct('4000'), true);
INSERT INTO vs_fin_awards (code, name, funder_name, fund_id, award_kind, payment_basis, award_amount_cents, period_start, period_end,
  revenue_account_id, tax_rate)
VALUES ('fake-b', 'Fake Contract B', 'Fake City', vs_test.fund('fake-contract-b'), 'contract', 'fixed_monthly', 300000,
  '2026-06-01', '2027-06-30', vs_test.acct('4010'), 0.07625);
SELECT vs_test.ok((SELECT count(*) = 2 FROM vs_fin_awards WHERE budget_status = 'draft' AND NOT amount_confirmed),
  'the bookkeeper sets up awards; budgets start as drafts and amounts start unconfirmed');
SELECT vs_test.fails($$INSERT INTO vs_fin_awards (code, name, funder_name, fund_id, award_kind, payment_basis, award_amount_cents, revenue_account_id)
  VALUES ('x-op', 'X', 'X', vs_test.fund('unrestricted-operating'), 'grant', 'reimbursement', 100, vs_test.acct('4000'))$$,
  'an award needs its own fund, never Unrestricted Operating');
SELECT vs_test.fails($$UPDATE vs_fin_awards SET revenue_account_id = vs_test.acct('5800') WHERE code = 'fake-a'$$,
  'an award''s income account must be a revenue account');
SELECT vs_test.fails($$INSERT INTO vs_fin_awards (code, name, funder_name, fund_id, award_kind, payment_basis, award_amount_cents, revenue_account_id)
  VALUES ('fake-a2', 'Dup', 'X', vs_test.fund('fake-grant-a'), 'grant', 'reimbursement', 100, vs_test.acct('4000'))$$,
  'one award per fund, so grant money never mixes');
SELECT vs_test.fails($$UPDATE vs_fin_awards SET budget_status = 'approved' WHERE code = 'fake-a'$$,
  'budget approval cannot be written directly');

INSERT INTO vs_fin_budget_lines (award_id, line_code, name, category, amount_cents, functional_class, sort_order) VALUES
  (vs_test.award('fake-a'), 'personnel', 'Case manager time', 'Personnel', 50000, 'program', 1),
  (vs_test.award('fake-a'), 'supplies', 'Client supplies', 'Supplies', 40000, 'program', 2);
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$INSERT INTO vs_fin_budget_lines (award_id, line_code, name, category, amount_cents)
  VALUES (vs_test.award('fake-a'), 'x', 'X', 'X', 1)$$, 'the enterer cannot write budget lines');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_test.fails($$SELECT vs_fin_approve_budget(vs_test.award('fake-a'))$$,
  'a budget whose lines do not add up to the award cannot be approved');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
UPDATE vs_fin_budget_lines SET amount_cents = 60000 WHERE id = vs_test.bl('fake-a', 'personnel');
SELECT vs_test.fails($$SELECT vs_fin_approve_budget(vs_test.award('fake-a'))$$, 'the bookkeeper cannot approve a budget');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_approve_budget(vs_test.award('fake-a'));
SELECT vs_test.ok((SELECT budget_status = 'approved' AND budget_approved_by = '00000000-0000-0000-0000-000000000b02'
  FROM vs_fin_awards WHERE code = 'fake-a'), 'the approver approves a budget that adds up to the award');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_test.fails($$UPDATE vs_fin_budget_lines SET amount_cents = 1 WHERE id = vs_test.bl('fake-a', 'supplies')$$,
  'an approved budget''s lines cannot change');
SELECT vs_test.fails($$UPDATE vs_fin_awards SET award_amount_cents = 1 WHERE code = 'fake-a'$$,
  'an approved budget''s award amount cannot change');
SELECT vs_test.fails($$SELECT vs_fin_reopen_budget(vs_test.award('fake-a'), '')$$, 'reopening a budget needs a reason');
SELECT vs_fin_reopen_budget(vs_test.award('fake-a'), 'Funder moved money between lines');
UPDATE vs_fin_budget_lines SET amount_cents = 39000 WHERE id = vs_test.bl('fake-a', 'supplies');
INSERT INTO vs_fin_budget_lines (award_id, line_code, name, category, amount_cents, functional_class, sort_order)
  VALUES (vs_test.award('fake-a'), 'admin', 'Administration', 'Indirect', 1000, 'management', 3);
SELECT vs_test.login('00000000-0000-0000-0000-000000000b06', 'fin.approver2@example.test');
SELECT vs_fin_approve_budget(vs_test.award('fake-a'));
SELECT vs_test.ok((SELECT count(*) = 3 FROM vs_fin_award_events WHERE award_id = vs_test.award('fake-a')),
  'approvals and the reopening (with its reason) are kept as budget history');
-- An approver who wrote a budget line cannot approve that budget (line written as the owner while signed in as the approver).
RESET ROLE;
INSERT INTO vs_fin_budget_lines (award_id, line_code, name, category, amount_cents, functional_class)
  VALUES (vs_test.award('fake-b'), 'services', 'Services', 'Personnel', 300000, 'program');
SET ROLE authenticated;
SELECT vs_test.fails($$SELECT vs_fin_approve_budget(vs_test.award('fake-b'))$$, 'no one approves a budget they wrote');

-- ─── Posting rules on grant funds ───────────────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
INSERT INTO vs_fin_journal_entries (entry_date, memo) VALUES ('2026-06-10', 'Grant supplies no line');
SELECT vs_test.line('Grant supplies no line', 1, '5400', 'fake-grant-a', 5000, 0, 'program');
SELECT vs_test.line('Grant supplies no line', 2, '1010', 'fake-grant-a', 0, 5000);
SELECT vs_test.fails($$SELECT vs_fin_submit_entry(vs_test.entry('Grant supplies no line'))$$,
  'a cost on a grant fund without a budget line cannot be submitted');
SELECT vs_test.ok(EXISTS (SELECT 1 FROM unnest(vs_fin_entry_problems(vs_test.entry('Grant supplies no line'))) p WHERE p = 'Line 1 is a cost on "Fake Grant A" and needs a budget line'),
  'the problem list says which line needs a budget line');
UPDATE vs_fin_journal_lines SET budget_line_id = vs_test.bl('fake-b', 'services') WHERE entry_id = vs_test.entry('Grant supplies no line') AND line_no = 1;
SELECT vs_test.fails($$SELECT vs_fin_submit_entry(vs_test.entry('Grant supplies no line'))$$,
  'a budget line from another award is refused');
UPDATE vs_fin_journal_lines SET budget_line_id = vs_test.bl('fake-a', 'supplies') WHERE entry_id = vs_test.entry('Grant supplies no line') AND line_no = 1;
SELECT vs_fin_submit_entry(vs_test.entry('Grant supplies no line'));
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_approve_entry(vs_test.entry('Grant supplies no line'));
SELECT vs_test.ok(vs_test.status('Grant supplies no line') = 'posted', 'with the right budget line the cost posts');

SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
INSERT INTO vs_fin_journal_entries (entry_date, memo) VALUES ('2026-06-11', 'Too much supplies');
SELECT vs_test.bline('Too much supplies', 1, '5400', 'fake-grant-a', 35000, 0, 'program', 'fake-a', 'supplies');
SELECT vs_test.line('Too much supplies', 2, '1010', 'fake-grant-a', 0, 35000);
SELECT vs_test.fails($$SELECT vs_fin_submit_entry(vs_test.entry('Too much supplies'))$$, 'a cost that would overrun its budget line is refused');
SELECT vs_test.ok(EXISTS (SELECT 1 FROM unnest(vs_fin_entry_problems(vs_test.entry('Too much supplies'))) p
  WHERE p = 'Budget line "Client supplies" would be over budget by $10.00'), 'the overrun amount is shown');
DELETE FROM vs_fin_journal_entries WHERE id = vs_test.entry('Too much supplies');

INSERT INTO vs_fin_journal_entries (entry_date, memo) VALUES ('2026-05-20', 'Before the award');
SELECT vs_test.bline('Before the award', 1, '5400', 'fake-grant-a', 1000, 0, 'program', 'fake-a', 'supplies');
SELECT vs_test.line('Before the award', 2, '1010', 'fake-grant-a', 0, 1000);
SELECT vs_test.fails($$SELECT vs_fin_submit_entry(vs_test.entry('Before the award'))$$, 'a cost dated before the award period is refused');
DELETE FROM vs_fin_journal_entries WHERE id = vs_test.entry('Before the award');

INSERT INTO vs_fin_journal_entries (entry_date, memo) VALUES ('2026-06-12', 'Contract cost before budget');
SELECT vs_test.bline('Contract cost before budget', 1, '5000', 'fake-contract-b', 1000, 0, 'program', 'fake-b', 'services');
SELECT vs_test.line('Contract cost before budget', 2, '1010', 'fake-contract-b', 0, 1000);
SELECT vs_test.fails($$SELECT vs_fin_submit_entry(vs_test.entry('Contract cost before budget'))$$,
  'costs cannot post to an award whose budget is not approved');
DELETE FROM vs_fin_journal_entries WHERE id = vs_test.entry('Contract cost before budget');

INSERT INTO vs_fin_journal_entries (entry_date, memo) VALUES ('2026-06-13', 'Grant lends to operating');
SELECT vs_test.line('Grant lends to operating', 1, '1170', 'fake-grant-a', 5000, 0);
SELECT vs_test.line('Grant lends to operating', 2, '1010', 'fake-grant-a', 0, 5000);
SELECT vs_test.line('Grant lends to operating', 3, '1010', 'unrestricted-operating', 5000, 0);
SELECT vs_test.line('Grant lends to operating', 4, '2170', 'unrestricted-operating', 0, 5000);
SELECT vs_test.fails($$SELECT vs_fin_submit_entry(vs_test.entry('Grant lends to operating'))$$,
  'restricted grant money cannot be lent to another fund');
DELETE FROM vs_fin_journal_entries WHERE id = vs_test.entry('Grant lends to operating');

-- Coding a bank line onto a grant budget line.
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_fin_import_bank_lines(vs_test.bank('fake-op'), 'fake-op-june.csv', repeat('f', 64), jsonb_build_array(
  vs_test.line_json('g3-o1', '2026-06-15', 'SUPPLY STORE', -10000),
  vs_test.line_json('g3-o2', '2026-06-20', 'CHECK 900', -15000, '900'),
  vs_test.line_json('g3-o3', '2026-06-21', 'CHECK 901', -12345, '901'),
  vs_test.line_json('g3-i1', '2026-07-10', 'FAKE HOUSING FUNDER ACH', 30000),
  vs_test.line_json('g3-i2', '2026-07-11', 'FAKE CITY EDI', 5000),
  vs_test.line_json('g3-i3', '2026-07-12', 'FAKE CITY EDI', 6000)));
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$SELECT vs_fin_submit_entry(vs_fin_code_bank_line(vs_test.txn('g3-o1'), 'expense', 'Grant supplies',
  jsonb_build_array(jsonb_build_object('account_id', vs_test.acct('5400'), 'fund_id', vs_test.fund('fake-grant-a'),
  'amount_cents', 10000, 'functional_class', 'program'))))$$, 'a bank line coded to a grant fund also needs its budget line');
SELECT vs_fin_submit_entry(vs_fin_code_bank_line(vs_test.txn('g3-o1'), 'expense', 'Grant supplies',
  jsonb_build_array(jsonb_build_object('account_id', vs_test.acct('5400'), 'fund_id', vs_test.fund('fake-grant-a'),
  'amount_cents', 10000, 'functional_class', 'program', 'budget_line_id', vs_test.bl('fake-a', 'supplies')))));
SELECT vs_test.ok((SELECT budget_line_id = vs_test.bl('fake-a', 'supplies') FROM vs_fin_journal_lines
  WHERE entry_id = vs_test.entry_of('g3-o1') AND line_no = 1), 'coding a bank line keeps the budget line on the entry');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_approve_entry(vs_test.entry_of('g3-o1'));

-- ─── Requisitions ───────────────────────────────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
INSERT INTO vs_fin_requisitions (award_id, number, period_start, period_end, amount_cents)
  VALUES (vs_test.award('fake-a'), 'A-1', '2026-06-01', '2026-06-30', 30000);
SELECT vs_test.ok(vs_test.req_status('fake-a', 'A-1') = 'draft', 'the enterer drafts a requisition');
SELECT vs_test.fails($$INSERT INTO vs_fin_requisitions (award_id, number, period_start, period_end, amount_cents, status)
  VALUES (vs_test.award('fake-a'), 'A-x', '2026-07-01', '2026-07-31', 100, 'paid')$$, 'a requisition cannot be created already paid');
SELECT vs_test.fails($$INSERT INTO vs_fin_requisitions (award_id, number, amount_cents, historical)
  VALUES (vs_test.award('fake-a'), 'A-h', 100, true)$$, 'only the administrator loads past requisitions');
INSERT INTO vs_fin_requisitions (award_id, number, period_start, period_end, amount_cents)
  VALUES (vs_test.award('fake-a'), 'A-big', '2026-07-01', '2026-07-31', 90000);
SELECT vs_test.fails($$SELECT vs_fin_prepare_requisition(vs_test.req('fake-a', 'A-big'))$$, 'requisitions cannot bill past the award');
SELECT vs_test.ok(EXISTS (SELECT 1 FROM unnest(vs_fin_requisition_problems(vs_test.req('fake-a', 'A-big'))) p
  WHERE p = 'Requisitions would total $1,200.00, over the award of $1,000.00'), 'the ceiling problem is spelled out');
SELECT vs_test.fails($$SELECT vs_fin_withdraw_requisition(vs_test.req('fake-a', 'A-big'), '')$$, 'withdrawing needs a reason');
SELECT vs_fin_withdraw_requisition(vs_test.req('fake-a', 'A-big'), 'Typed the wrong amount');
SELECT vs_test.ok(vs_test.req_status('fake-a', 'A-big') = 'withdrawn', 'a draft can be withdrawn and stays on record');
SELECT vs_test.fails($$DELETE FROM vs_fin_requisitions WHERE id = vs_test.req('fake-a', 'A-big')$$, 'requisitions are never deleted');

SELECT vs_fin_prepare_requisition(vs_test.req('fake-a', 'A-1'));
SELECT vs_test.ok((SELECT q.status = 'ready' AND e.status = 'pending_approval' AND e.source_type = 'requisition'
  FROM vs_fin_requisitions q JOIN vs_fin_journal_entries e ON e.id = q.receivable_entry_id WHERE q.id = vs_test.req('fake-a', 'A-1')),
  'preparing books the receivable and sends it for signature');
SELECT vs_test.ok(vs_test.rows($$UPDATE vs_fin_requisitions SET amount_cents = 1 WHERE id = vs_test.req('fake-a', 'A-1')$$) = 0,
  'a prepared requisition cannot be edited');
SELECT vs_test.fails($$SELECT vs_fin_sign_requisition(vs_test.req('fake-a', 'A-1'), '2026-07-02')$$, 'the enterer cannot sign');
INSERT INTO vs_fin_requisitions (award_id, number, period_start, period_end, amount_cents)
  VALUES (vs_test.award('fake-a'), 'A-overlap', '2026-06-15', '2026-07-15', 1000);
SELECT vs_test.fails($$SELECT vs_fin_prepare_requisition(vs_test.req('fake-a', 'A-overlap'))$$, 'the same period cannot be billed twice');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
INSERT INTO vs_fin_requisitions (award_id, number, period_start, period_end, amount_cents)
  VALUES (vs_test.award('fake-a'), 'A-2', '2026-07-01', '2026-07-31', 20000);
SELECT vs_fin_prepare_requisition(vs_test.req('fake-a', 'A-2'));
SELECT vs_test.fails($$SELECT vs_fin_sign_requisition(vs_test.req('fake-a', 'A-2'), '2026-08-02')$$,
  'an approver cannot sign a requisition they prepared');
SELECT vs_fin_sign_requisition(vs_test.req('fake-a', 'A-1'), '2026-07-02');
SELECT vs_test.ok((SELECT status = 'submitted' AND attempt = 1 AND submitted_on = '2026-07-02' FROM vs_fin_requisitions
  WHERE id = vs_test.req('fake-a', 'A-1')), 'the approver signs; the requisition is submitted to the funder');
SELECT vs_test.ok(vs_test.bal('1100', 'fake-grant-a') = 30000 AND vs_test.bal('4000', 'fake-grant-a') = -30000,
  'signing posts the receivable: grants receivable up, grant income recognized in the grant''s fund');

SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$SELECT vs_fin_deny_requisition(vs_test.req('fake-a', 'A-1'), ' ', '2026-07-05')$$, 'a denial needs the funder''s reason');
SELECT vs_fin_deny_requisition(vs_test.req('fake-a', 'A-1'), 'Report does not match the performance report', '2026-07-05');
SELECT vs_test.ok((SELECT status = 'denied' AND denial_reason = 'Report does not match the performance report' FROM vs_fin_requisitions
  WHERE id = vs_test.req('fake-a', 'A-1')), 'the denial and its reason are recorded');
SELECT vs_test.fails($$SELECT vs_fin_record_requisition_payment(vs_test.req('fake-a', 'A-1'), vs_test.txn('g3-i1'))$$,
  'a denied requisition cannot be marked paid');
SELECT vs_test.fails($$SELECT vs_fin_resubmit_requisition(vs_test.req('fake-a', 'A-1'), '')$$, 'resubmitting needs the fix written down');
SELECT vs_fin_resubmit_requisition(vs_test.req('fake-a', 'A-1'), 'Corrected the county report to match');
SELECT vs_test.ok(vs_test.req_status('fake-a', 'A-1') = 'ready', 'after the fix it goes back for signature');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b06', 'fin.approver2@example.test');
SELECT vs_fin_sign_requisition(vs_test.req('fake-a', 'A-1'), '2026-07-06');
SELECT vs_test.ok((SELECT status = 'submitted' AND attempt = 2 FROM vs_fin_requisitions WHERE id = vs_test.req('fake-a', 'A-1')),
  'the resubmission is signed and counted as the second attempt');
SELECT vs_test.ok(vs_test.bal('1100', 'fake-grant-a') = 30000, 'resubmitting does not book the receivable twice');
SELECT vs_test.ok((SELECT string_agg(action, ',' ORDER BY at, id) FROM vs_fin_requisition_events
  WHERE requisition_id = vs_test.req('fake-a', 'A-1')) = 'prepared,submitted,denied,fixed,submitted',
  'the full history is kept: prepared, submitted, denied, fixed, submitted');

SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$SELECT vs_fin_record_requisition_payment(vs_test.req('fake-a', 'A-1'), vs_test.txn('g3-o2'))$$,
  'a payment must be a deposit');
SELECT vs_fin_record_requisition_payment(vs_test.req('fake-a', 'A-1'), vs_test.txn('g3-i1'));
SELECT vs_test.ok(vs_test.req_status('fake-a', 'A-1') = 'paid', 'the funder''s deposit marks the requisition paid');
SELECT vs_test.fails($$SELECT vs_fin_record_requisition_payment(vs_test.req('fake-a', 'A-2'), vs_test.txn('g3-i1'))$$,
  'one deposit cannot pay two requisitions');
SELECT vs_test.ok(vs_test.bal('1100', 'fake-grant-a') = 30000, 'until its entry is approved the payment does not touch the receivable');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_approve_entry(vs_test.entry_of('g3-i1'));
SELECT vs_test.ok(vs_test.bal('1100', 'fake-grant-a') = 0, 'once posted, the deposit clears the receivable');

-- Contract with gross receipts tax, partial payment and overpayment.
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
INSERT INTO vs_fin_requisitions (award_id, number, period_start, period_end, amount_cents, tax_cents)
  VALUES (vs_test.award('fake-b'), 'B-1', '2026-06-01', '2026-06-30', 10000, 700);
SELECT vs_test.fails($$SELECT vs_fin_prepare_requisition(vs_test.req('fake-b', 'B-1'))$$, 'the tax must match the award''s tax rate');
UPDATE vs_fin_requisitions SET tax_cents = 763 WHERE id = vs_test.req('fake-b', 'B-1');
SELECT vs_fin_prepare_requisition(vs_test.req('fake-b', 'B-1'));
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_sign_requisition(vs_test.req('fake-b', 'B-1'), '2026-07-01');
SELECT vs_test.ok(vs_test.bal('1100', 'fake-contract-b') = 10763 AND vs_test.bal('2120', 'fake-contract-b') = -763
  AND vs_test.bal('4010', 'fake-contract-b') = -10000, 'the invoice books tax as owed to the State, not as income');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_fin_record_requisition_payment(vs_test.req('fake-b', 'B-1'), vs_test.txn('g3-i2'));
SELECT vs_test.ok(vs_test.req_status('fake-b', 'B-1') = 'partially_paid', 'a short payment leaves it partially paid');
SELECT vs_test.fails($$SELECT vs_fin_record_requisition_payment(vs_test.req('fake-b', 'B-1'), vs_test.txn('g3-i3'))$$,
  'a deposit larger than what is owed needs a note');
SELECT vs_fin_record_requisition_payment(vs_test.req('fake-b', 'B-1'), vs_test.txn('g3-i3'), 'City paid $2.37 extra; ask whether to refund');
SELECT vs_test.ok(vs_test.req_status('fake-b', 'B-1') = 'paid'
  AND (SELECT sum(amount_cents) = 10763 FROM vs_fin_requisition_payments WHERE requisition_id = vs_test.req('fake-b', 'B-1')),
  'the rest pays it off; only what was owed counts as paid');
SELECT vs_test.ok((SELECT l.credit_cents = 237 FROM vs_fin_journal_lines l WHERE l.entry_id = vs_test.entry_of('g3-i3')
  AND l.account_id = vs_test.acct('2200')), 'the extra is held as a refundable advance, not income');
SELECT vs_test.fails($$SELECT vs_fin_withdraw_requisition(vs_test.req('fake-b', 'B-1'), 'oops')$$, 'a paid requisition cannot be withdrawn');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_approve_entry(vs_test.entry_of('g3-i2'));
SELECT vs_fin_approve_entry(vs_test.entry_of('g3-i3'));
SELECT vs_test.ok(vs_test.bal('1100', 'fake-contract-b') = 0 AND vs_test.bal('2200', 'fake-contract-b') = -237,
  'after both deposits post the contract receivable is zero and the extra is a liability');

-- Withdrawing a prepared requisition takes its unposted receivable back out.
SELECT vs_fin_withdraw_requisition(vs_test.req('fake-a', 'A-2'), 'Funder asked for one combined July request');
SELECT vs_test.ok(vs_test.req_status('fake-a', 'A-2') = 'withdrawn'
  AND NOT EXISTS (SELECT 1 FROM vs_fin_journal_entries WHERE source_type = 'requisition' AND source_ref = 'A-2'),
  'a withdrawn prepared requisition leaves no receivable behind');

-- Past requisitions are loaded by the administrator (outside the ledger).
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false);
INSERT INTO vs_fin_requisitions (award_id, number, amount_cents, status, attempt, submitted_on, historical, source_note)
  VALUES (vs_test.award('fake-a'), 'A-0', 1000, 'submitted', 1, '2026-06-05', true, 'Fake past invoice');
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b05', 'fin.reviewer@example.test');
SELECT vs_test.ok((SELECT count(*) = 1 FROM vs_fin_requisitions WHERE historical AND receivable_entry_id IS NULL),
  'past requisitions are visible to finance readers and are not in the ledger');
SELECT vs_test.fails($$INSERT INTO vs_fin_requisitions (award_id, number, period_start, period_end, amount_cents)
  VALUES (vs_test.award('fake-a'), 'R-1', '2026-08-01', '2026-08-31', 100)$$, 'the reviewer cannot draft requisitions');

-- ─── Bills (payables) ───────────────────────────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
INSERT INTO vs_fin_bills (payee_id, bill_number, bill_date, due_date, description, amount_cents)
  VALUES ((SELECT id FROM vs_fin_payees WHERE slug = 'fake-vendor-g3'), 'INV-77', '2026-06-18', '2026-07-18', 'Fake supplies bill', 15000);
INSERT INTO vs_fin_bill_lines (bill_id, line_no, account_id, fund_id, budget_line_id, functional_class, amount_cents)
  VALUES (vs_test.bill('Fake supplies bill'), 1, vs_test.acct('5400'), vs_test.fund('fake-grant-a'), vs_test.bl('fake-a', 'supplies'), 'program', 14000);
SELECT vs_test.fails($$SELECT vs_fin_submit_bill(vs_test.bill('Fake supplies bill'))$$, 'bill lines must add up to the bill');
UPDATE vs_fin_bill_lines SET amount_cents = 15000 WHERE bill_id = vs_test.bill('Fake supplies bill');
SELECT vs_fin_submit_bill(vs_test.bill('Fake supplies bill'));
SELECT vs_test.fails($$INSERT INTO vs_fin_bills (payee_id, bill_number, bill_date, description, amount_cents)
  VALUES ((SELECT id FROM vs_fin_payees WHERE slug = 'fake-vendor-g3'), 'inv-77', '2026-06-19', 'Same bill again', 15000)$$,
  'the same bill number from the same payee cannot be entered twice');
SELECT vs_test.fails($$SELECT vs_fin_approve_bill(vs_test.bill('Fake supplies bill'))$$, 'the enterer cannot approve bills');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_approve_bill(vs_test.bill('Fake supplies bill'));
SELECT vs_test.ok((SELECT b.status = 'approved' AND e.status = 'posted' FROM vs_fin_bills b JOIN vs_fin_journal_entries e ON e.id = b.payable_entry_id
  WHERE b.id = vs_test.bill('Fake supplies bill')), 'the approver approves the bill and its payable posts');
SELECT vs_test.ok(vs_test.bal('2000', 'fake-grant-a') = -15000, 'accounts payable shows what the grant fund owes');
INSERT INTO vs_fin_bills (payee_id, bill_date, description, amount_cents)
  VALUES ((SELECT id FROM vs_fin_payees WHERE slug = 'fake-vendor-g3'), '2026-06-19', 'Approver own bill', 500);
INSERT INTO vs_fin_bill_lines (bill_id, line_no, account_id, fund_id, functional_class, amount_cents)
  VALUES (vs_test.bill('Approver own bill'), 1, vs_test.acct('5400'), vs_test.fund('unrestricted-operating'), 'management', 500);
SELECT vs_fin_submit_bill(vs_test.bill('Approver own bill'));
SELECT vs_test.fails($$SELECT vs_fin_approve_bill(vs_test.bill('Approver own bill'))$$, 'no one approves a bill they entered');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b06', 'fin.approver2@example.test');
SELECT vs_test.fails($$SELECT vs_fin_reject_bill(vs_test.bill('Approver own bill'), '')$$, 'rejecting a bill needs a reason');
SELECT vs_fin_reject_bill(vs_test.bill('Approver own bill'), 'Attach the receipt');
SELECT vs_test.ok((SELECT status = 'draft' AND payable_entry_id IS NULL AND last_reject_reason = 'Attach the receipt' FROM vs_fin_bills
  WHERE id = vs_test.bill('Approver own bill')), 'a rejected bill goes back to its author with the reason');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_test.fails($$SELECT vs_fin_void_bill(vs_test.bill('Approver own bill'), '')$$, 'voiding needs a reason');
SELECT vs_fin_void_bill(vs_test.bill('Approver own bill'), 'Duplicate of a card purchase');
SELECT vs_test.ok((SELECT status = 'void' FROM vs_fin_bills WHERE id = vs_test.bill('Approver own bill')), 'a draft bill can be voided');
SELECT vs_test.fails($$DELETE FROM vs_fin_bills WHERE id = vs_test.bill('Approver own bill')$$, 'bills are never deleted');

SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.ok(vs_test.rows($$UPDATE vs_fin_bills SET amount_cents = 1 WHERE id = vs_test.bill('Fake supplies bill')$$) = 0,
  'an approved bill cannot be edited');
SELECT vs_test.fails($$SELECT vs_fin_pay_bill(vs_test.bill('Fake supplies bill'), vs_test.txn('g3-o3'))$$,
  'a bill is paid only by a bank payment of the same amount');
SELECT vs_fin_pay_bill(vs_test.bill('Fake supplies bill'), vs_test.txn('g3-o2'));
SELECT vs_test.ok((SELECT status = 'paid' AND paid_on = '2026-06-20' FROM vs_fin_bills WHERE id = vs_test.bill('Fake supplies bill')),
  'paying the bill matches it to the bank line');
SELECT vs_test.fails($$SELECT vs_fin_void_bill(vs_test.bill('Fake supplies bill'), 'nope')$$, 'a paid bill cannot be voided');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_approve_entry(vs_test.entry_of('g3-o2'));
SELECT vs_test.ok((SELECT cleared AND needs_support AND has_payee AND NOT has_receipt FROM vs_fin_bank_lines(vs_test.bank('fake-op'), '2026-06-01')
  WHERE id = vs_test.txn('g3-o2')), 'the paid bill clears the bank line and supplies its payee, but no invoice is on file yet');
RESET ROLE;
INSERT INTO vs_fin_documents (bill_id, doc_type, storage_path, file_name, status)
  VALUES (vs_test.bill('Fake supplies bill'), 'invoice', 'receipts/fake-g3/inv-77.pdf', 'inv-77.pdf', 'on_file');
SET ROLE authenticated;
SELECT vs_test.ok((SELECT cleared AND has_payee AND has_receipt FROM vs_fin_bank_lines(vs_test.bank('fake-op'), '2026-06-01')
  WHERE id = vs_test.txn('g3-o2')), 'the invoice filed on the bill supports the bank payment');
SELECT vs_test.ok(vs_test.bal('2000', 'fake-grant-a') = 0, 'paying the bill clears accounts payable');

-- ─── Payroll / shared-cost allocation ───────────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
INSERT INTO vs_fin_allocation_plans (code, name, basis) VALUES ('fake-payroll', 'Fake case manager time split', 'Fake time sheets');
INSERT INTO vs_fin_allocation_shares (plan_id, fund_id, budget_line_id, percent) VALUES
  ((SELECT id FROM vs_fin_allocation_plans WHERE code = 'fake-payroll'), vs_test.fund('fake-grant-a'), vs_test.bl('fake-a', 'personnel'), 40),
  ((SELECT id FROM vs_fin_allocation_plans WHERE code = 'fake-payroll'), vs_test.fund('unrestricted-operating'), NULL, 50);
SELECT vs_test.fails($$INSERT INTO vs_fin_allocation_shares (plan_id, fund_id, budget_line_id, percent)
  VALUES ((SELECT id FROM vs_fin_allocation_plans WHERE code = 'fake-payroll'), vs_test.fund('fake-contract-b'), vs_test.bl('fake-a', 'admin'), 1)$$,
  'a share''s budget line must belong to that fund''s award');
SELECT vs_test.fails($$SELECT vs_fin_approve_allocation_plan((SELECT id FROM vs_fin_allocation_plans WHERE code = 'fake-payroll'))$$,
  'the bookkeeper cannot approve an allocation plan');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_test.fails($$SELECT vs_fin_approve_allocation_plan((SELECT id FROM vs_fin_allocation_plans WHERE code = 'fake-payroll'))$$,
  'shares must add up to 100 percent');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
UPDATE vs_fin_allocation_shares SET percent = 60 WHERE fund_id = vs_test.fund('unrestricted-operating')
  AND plan_id = (SELECT id FROM vs_fin_allocation_plans WHERE code = 'fake-payroll');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_approve_allocation_plan((SELECT id FROM vs_fin_allocation_plans WHERE code = 'fake-payroll'));
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_test.fails($$UPDATE vs_fin_allocation_shares SET percent = 50 WHERE fund_id = vs_test.fund('unrestricted-operating')$$,
  'an approved plan''s shares cannot change');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_fin_submit_entry(vs_fin_draft_allocation((SELECT id FROM vs_fin_allocation_plans WHERE code = 'fake-payroll'),
  '2026-06-30', vs_test.acct('5000'), 10000, vs_test.fund('unrestricted-operating'), 'program', 'Fake June payroll split'));
SELECT vs_test.ok((SELECT count(*) = 4 FROM vs_fin_journal_lines WHERE entry_id = vs_test.entry('Fake June payroll split')),
  'the allocation moves the grant''s share with due-to / due-from lines');
SELECT vs_test.ok((SELECT debit_cents = 4000 AND budget_line_id = vs_test.bl('fake-a', 'personnel') FROM vs_fin_journal_lines
  WHERE entry_id = vs_test.entry('Fake June payroll split') AND fund_id = vs_test.fund('fake-grant-a') AND account_id = vs_test.acct('5000')),
  '40 percent of the payroll lands on the grant''s personnel line');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_approve_entry(vs_test.entry('Fake June payroll split'));
SELECT vs_test.ok(vs_test.bal('2170', 'fake-grant-a') = -4000, 'the grant fund owes operating for its share of payroll');

-- ─── Release from restriction ───────────────────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$SELECT vs_fin_draft_release(vs_test.fund('fake-contract-b'), '2026-06-30')$$,
  'only a restricted fund is released from restriction');
SELECT vs_fin_submit_entry(vs_fin_draft_release(vs_test.fund('fake-grant-a'), '2026-06-30'));
SELECT vs_test.ok((SELECT sum(debit_cents) = 34000 FROM vs_fin_journal_lines l JOIN vs_fin_journal_entries e ON e.id = l.entry_id
  WHERE e.source_type = 'release' AND e.status = 'pending_approval'), 'the release equals the allowable costs posted (5 + 100 + 150 + 40 dollars)');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_approve_entry((SELECT id FROM vs_fin_journal_entries WHERE source_type = 'release' AND status = 'pending_approval'));
SELECT vs_test.ok(vs_test.bal('3100', 'fake-grant-a') = 34000 AND vs_test.bal('3000', 'fake-grant-a') = -34000,
  'restricted net assets are released to unrestricted as costs are met');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$SELECT vs_fin_draft_release(vs_test.fund('fake-grant-a'), '2026-06-30')$$, 'nothing is released twice');
INSERT INTO vs_fin_journal_entries (entry_date, memo, source_type) VALUES ('2026-06-30', 'Release ahead of costs', 'release');
SELECT vs_test.line('Release ahead of costs', 1, '3100', 'fake-grant-a', 1000, 0);
SELECT vs_test.line('Release ahead of costs', 2, '3000', 'fake-grant-a', 0, 1000);
SELECT vs_test.fails($$SELECT vs_fin_submit_entry(vs_test.entry('Release ahead of costs'))$$,
  'a release larger than the costs already posted is refused');
DELETE FROM vs_fin_journal_entries WHERE id = vs_test.entry('Release ahead of costs');

-- ─── Budget vs actual and award summary ─────────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-000000000b05', 'fin.reviewer@example.test');
SELECT vs_test.ok((SELECT actual_cents = 30000 AND remaining_cents = 9000 FROM vs_fin_budget_vs_actual(vs_test.award('fake-a'))
  WHERE line_code = 'supplies'), 'budget vs actual: supplies spent $300 of $390');
SELECT vs_test.ok((SELECT actual_cents = 4000 AND remaining_cents = 56000 FROM vs_fin_budget_vs_actual(vs_test.award('fake-a'))
  WHERE line_code = 'personnel'), 'budget vs actual: personnel shows the payroll share');
SELECT vs_test.ok((SELECT actual_cents = 0 FROM vs_fin_budget_vs_actual(vs_test.award('fake-a')) WHERE budget_line_id IS NULL),
  'no grant cost is outside a budget line');
SELECT vs_test.ok((SELECT spent_cents = 34000 AND requested_cents = 32000 AND received_cents = 30000 AND receivable_cents = 0
  AND denied_count = 0 FROM vs_fin_award_summary() WHERE code = 'fake-a'), 'the award summary ties spent, requested and received');

-- ─── Close lock: grant costs without a budget line ──────────────────────────
-- A cost posted before its fund had an award (so before budget lines applied).
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false);
INSERT INTO vs_fin_funds (code, name, restriction, notes) VALUES ('fake-legacy', 'Fake Legacy Grant', 'with_donor_restrictions', 'fake')
ON CONFLICT (code) DO NOTHING;
INSERT INTO vs_fin_journal_entries (entry_date, memo) VALUES ('2026-08-05', 'Legacy grant cost');
INSERT INTO vs_fin_journal_lines (entry_id, line_no, account_id, fund_id, debit_cents, credit_cents, functional_class) VALUES
  (vs_test.entry('Legacy grant cost'), 1, vs_test.acct('5400'), vs_test.fund('fake-legacy'), 100, 0, 'program'),
  (vs_test.entry('Legacy grant cost'), 2, vs_test.acct('1010'), vs_test.fund('fake-legacy'), 0, 100, NULL);
UPDATE vs_fin_journal_entries SET status = 'posted', approved_by = '00000000-0000-0000-0000-000000000b02',
  approved_at = now(), posted_at = now() WHERE id = vs_test.entry('Legacy grant cost');
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
INSERT INTO vs_fin_awards (code, name, funder_name, fund_id, award_kind, payment_basis, award_amount_cents, revenue_account_id)
VALUES ('fake-legacy', 'Fake Legacy Grant', 'Fake Old Funder', vs_test.fund('fake-legacy'), 'grant', 'reimbursement', 5000, vs_test.acct('4000'));
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_test.ok(EXISTS (SELECT 1 FROM unnest(vs_fin_close_blockers('2026-08-01')) b
  WHERE b = '1 grant cost line(s) totaling $1.00 have no budget line; reverse and re-enter them with one'),
  'a month with grant costs that have no budget line cannot close');
SELECT vs_test.fails($$SELECT vs_fin_close_period('2026-08-01', 'try')$$, 'closing that month is refused');
SELECT vs_test.ok((SELECT actual_cents = 100 FROM vs_fin_budget_vs_actual(vs_test.award('fake-legacy')) WHERE budget_line_id IS NULL),
  'budget vs actual shows the cost with no budget line');

-- ─── Access, audit and permanence ───────────────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-0000000000e1', 'test.exec@example.test');
SELECT vs_test.ok((SELECT count(*) FROM vs_fin_awards) + (SELECT count(*) FROM vs_fin_requisitions) + (SELECT count(*) FROM vs_fin_bills)
  + (SELECT count(*) FROM vs_fin_budget_lines) = 0, 'staff without a finance role see no awards, budgets, requisitions or bills');
SELECT vs_test.fails($$SELECT * FROM vs_fin_award_summary()$$, 'staff without a finance role cannot read award summaries');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b05', 'fin.reviewer@example.test');
SELECT vs_test.fails($$INSERT INTO vs_fin_bills (payee_id, bill_date, description, amount_cents)
  VALUES ((SELECT id FROM vs_fin_payees WHERE slug = 'fake-vendor-g3'), '2026-06-01', 'Reviewer bill', 100)$$, 'the reviewer cannot enter bills');
RESET ROLE;
SELECT vs_test.fails($$UPDATE vs_fin_requisition_events SET reason = 'changed'$$, 'requisition history cannot be edited, even by the database owner');
SELECT vs_test.fails($$DELETE FROM vs_fin_requisition_payments$$, 'payment records cannot be deleted, even by the database owner');
SELECT vs_test.fails($$DELETE FROM vs_fin_award_events$$, 'budget history cannot be deleted, even by the database owner');
SELECT vs_test.ok(EXISTS (SELECT 1 FROM vs_audit_log WHERE table_name = 'vs_fin_requisitions' AND action = 'UPDATE'
  AND actor_email = 'fin.enterer@example.test' AND after_json->>'status' = 'denied'), 'the denial is in the audit log');
SELECT vs_test.ok(EXISTS (SELECT 1 FROM vs_audit_log WHERE table_name = 'vs_fin_awards' AND action = 'UPDATE'
  AND actor_email = 'fin.approver@example.test' AND after_json->>'budget_status' = 'approved'), 'budget approval is in the audit log');
SELECT vs_test.ok(EXISTS (SELECT 1 FROM vs_audit_log WHERE table_name = 'vs_fin_bills' AND action = 'UPDATE'
  AND actor_email = 'fin.approver@example.test' AND after_json->>'status' = 'approved'), 'bill approval is in the audit log');
