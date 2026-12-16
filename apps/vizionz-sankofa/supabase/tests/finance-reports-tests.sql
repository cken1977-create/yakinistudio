-- Books phase 5: statements, SEFA, packets, CPA pieces, year-end close and lock.
-- Fake data only, all dated in FY 2031 (July 2030 - June 2031) so nothing from
-- earlier test files falls inside the period.
\set ON_ERROR_STOP on
SET client_min_messages = notice;

CREATE OR REPLACE FUNCTION vs_test.award(p_code text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT id FROM public.vs_fin_awards WHERE code = p_code $$;
-- Enters a balanced entry as the signed-in user and submits it.
-- p_lines: [[account, fund, debit, credit, class, award code, budget line], ...]
CREATE OR REPLACE FUNCTION vs_test.p5(p_memo text, p_date date, p_lines jsonb) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v uuid; i integer := 0; x jsonb;
BEGIN
  INSERT INTO public.vs_fin_journal_entries (entry_date, memo) VALUES (p_date, p_memo) RETURNING id INTO v;
  FOR x IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    i := i + 1;
    INSERT INTO public.vs_fin_journal_lines (entry_id, line_no, account_id, fund_id, debit_cents, credit_cents, functional_class, budget_line_id)
    VALUES (v, i, vs_test.acct(x->>0), vs_test.fund(x->>1), (x->>2)::bigint, (x->>3)::bigint, nullif(x->>4, ''),
      CASE WHEN nullif(x->>5, '') IS NULL THEN NULL ELSE vs_test.bl(x->>5, x->>6) END);
  END LOOP;
  PERFORM public.vs_fin_submit_entry(v);
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION vs_test.approve_pending() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN SELECT id FROM public.vs_fin_journal_entries WHERE status = 'pending_approval' AND entry_date >= '2030-07-01' ORDER BY entry_number LOOP
    PERFORM public.vs_fin_approve_entry(r.id); n := n + 1;
  END LOOP;
  RETURN n;
END $$;
CREATE OR REPLACE FUNCTION vs_test.pos(p_as_of date, p_key text) RETURNS bigint LANGUAGE sql STABLE AS
  $$ SELECT total_cents FROM public.vs_fin_statement_position(p_as_of) WHERE line_key = p_key $$;
CREATE OR REPLACE FUNCTION vs_test.act(p_key text, p_col text) RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT CASE p_col WHEN 'without' THEN without_cents WHEN 'with' THEN with_cents ELSE total_cents END
  FROM public.vs_fin_statement_activities('2030-07-01', '2031-06-30') WHERE line_key = p_key $$;
CREATE OR REPLACE FUNCTION vs_test.cf(p_key text) RETURNS bigint LANGUAGE sql STABLE AS
  $$ SELECT sum(amount_cents)::bigint FROM public.vs_fin_statement_cash_flows('2030-07-01', '2031-06-30') WHERE line_key = p_key $$;
CREATE OR REPLACE FUNCTION vs_test.blocks(p_fy integer) RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT coalesce(string_agg(item, ' | ' ORDER BY area, item), '') FROM public.vs_fin_open_items(p_fy) WHERE blocks_close $$;
CREATE OR REPLACE FUNCTION vs_test.unreleased(p_fund uuid, p_through date) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT vs_private.fin_unreleased_costs(p_fund, p_through) $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA vs_test TO authenticated;

SELECT vs_test.ok(NOT EXISTS (SELECT 1 FROM vs_fin_journal_entries WHERE entry_date >= '2030-07-01'),
  'no earlier test data falls in FY 2031, so the period figures below are exact');

-- ─── Fiscal year setting ────────────────────────────────────────────────────
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b01', 'fin.admin@example.test');
UPDATE vs_fin_settings SET fiscal_year_start_month = NULL;
SELECT vs_test.ok((SELECT assumed AND start_date = '2030-07-01' AND end_date = '2031-06-30' AND start_month = 7
  FROM vs_fin_fiscal_year(2031)), 'with no fiscal year set, reports assume July 1 and say the start is assumed');
SELECT vs_test.ok(vs_fin_fiscal_year_of('2030-07-01') = 2031 AND vs_fin_fiscal_year_of('2030-06-30') = 2030,
  'a fiscal year is named for the calendar year it ends in');
UPDATE vs_fin_settings SET fiscal_year_start_month = 1;
SELECT vs_test.ok((SELECT NOT assumed AND start_date = '2031-01-01' AND end_date = '2031-12-31' FROM vs_fin_fiscal_year(2031))
  AND vs_fin_fiscal_year_of('2031-12-31') = 2031, 'a January start makes the fiscal year the calendar year');
UPDATE vs_fin_settings SET fiscal_year_start_month = 10;
SELECT vs_test.ok((SELECT start_date = '2030-10-01' AND end_date = '2031-09-30' FROM vs_fin_fiscal_year(2031))
  AND vs_fin_fiscal_year_of('2030-10-01') = 2031 AND vs_fin_fiscal_year_of('2030-09-30') = 2030,
  'an October start is honored (the start month is a setting, not hard-coded)');
SELECT vs_test.fails($$SELECT * FROM vs_fin_fiscal_year(1999)$$, 'a nonsense fiscal year is refused');
UPDATE vs_fin_settings SET fiscal_year_start_month = 7;

-- ─── Fake awards for FY 2031 ────────────────────────────────────────────────
RESET ROLE;
INSERT INTO public.vs_fin_funds (code, name, restriction, notes) VALUES
  ('fake-p5-restricted', 'Fake P5 Restricted Gift', 'with_donor_restrictions', 'fake'),
  ('fake-p5-fed', 'Fake P5 Federal Award', 'with_donor_restrictions', 'fake'),
  ('fake-p5-unk', 'Fake P5 Unconfirmed Award', 'with_donor_restrictions', 'fake')
ON CONFLICT (code) DO NOTHING;
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
INSERT INTO vs_fin_awards (code, name, funder_name, fund_id, award_kind, payment_basis, award_amount_cents, period_start, period_end,
  revenue_account_id, is_federal, assistance_listing, external_ref)
VALUES ('fake-p5-fed', 'Fake Federal Pass-through', 'Fake State Agency', vs_test.fund('fake-p5-fed'), 'subaward', 'reimbursement', 500000,
  '2030-07-01', '2031-06-30', vs_test.acct('4000'), true, '14.999', 'FAKE-001');
INSERT INTO vs_fin_awards (code, name, funder_name, fund_id, award_kind, payment_basis, award_amount_cents, period_start, period_end,
  revenue_account_id)
VALUES ('fake-p5-unk', 'Fake Unconfirmed Award', 'Fake County', vs_test.fund('fake-p5-unk'), 'grant', 'reimbursement', 100000,
  '2030-07-01', '2031-06-30', vs_test.acct('4100'));
INSERT INTO vs_fin_budget_lines (award_id, line_code, name, category, amount_cents, functional_class, sort_order, is_confirmed) VALUES
  (vs_test.award('fake-p5-fed'), 'supplies', 'Client supplies', 'Supplies', 500000, 'program', 1, true),
  (vs_test.award('fake-p5-unk'), 'supplies', 'Client supplies', 'Supplies', 100000, 'program', 1, false);
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_approve_budget(vs_test.award('fake-p5-fed'));
SELECT vs_fin_approve_budget(vs_test.award('fake-p5-unk'));
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_test.fails($$UPDATE vs_fin_awards SET funder_report_key = 'not-a-funder' WHERE code = 'fake-p5-fed'$$,
  'an award''s funder report must be one of the six funder reports');
SELECT vs_test.ok(vs_test.rows($$UPDATE vs_fin_awards SET funder_report_key = 'housing_nm' WHERE code = 'fake-p5-fed'$$) = 1,
  'the bookkeeper picks which funder program report goes in the award''s packet');

-- ─── FY 2031 activity ───────────────────────────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.p5('P5 gift', '2030-07-05', '[["1010","unrestricted-operating",100000,0],["4200","unrestricted-operating",0,100000]]');
SELECT vs_test.p5('P5 restricted gift', '2030-08-01', '[["1010","fake-p5-restricted",50000,0],["4200","fake-p5-restricted",0,50000]]');
SELECT vs_test.p5('P5 federal supplies', '2030-08-15', '[["5400","fake-p5-fed",30000,0,"program","fake-p5-fed","supplies"],["1010","fake-p5-fed",0,30000]]');
SELECT vs_test.p5('P5 federal billed', '2030-09-01', '[["1100","fake-p5-fed",30000,0],["4000","fake-p5-fed",0,30000]]');
SELECT vs_test.p5('P5 federal paid', '2030-10-01', '[["1010","fake-p5-fed",30000,0],["1100","fake-p5-fed",0,30000]]');
SELECT vs_test.p5('P5 restricted spend', '2030-09-10', '[["5800","fake-p5-restricted",20000,0,"program"],["1010","fake-p5-restricted",0,20000]]');
SELECT vs_test.p5('P5 unconfirmed supplies', '2030-09-20', '[["5400","fake-p5-unk",10000,0,"program","fake-p5-unk","supplies"],["1010","fake-p5-unk",0,10000]]');
SELECT vs_test.p5('P5 unconfirmed paid', '2030-11-01', '[["1010","fake-p5-unk",10000,0],["4100","fake-p5-unk",0,10000]]');
SELECT vs_test.p5('P5 accounting bill', '2030-12-01', '[["5210","unrestricted-operating",5000,0,"management"],["2000","unrestricted-operating",0,5000]]');
SELECT vs_test.p5('P5 flyers', '2031-01-10', '[["5300","unrestricted-operating",2000,0,"fundraising"],["1010","unrestricted-operating",0,2000]]');
SELECT vs_test.p5('P5 laptop', '2031-02-01', '[["1500","unrestricted-operating",40000,0],["1010","unrestricted-operating",0,40000]]');
SELECT vs_test.p5('P5 depreciation', '2031-06-30', '[["5920","unrestricted-operating",4000,0,"management"],["1510","unrestricted-operating",0,4000]]');
SELECT vs_test.p5('P5 loan', '2031-03-01', '[["1010","unrestricted-operating",25000,0],["2400","unrestricted-operating",0,25000]]');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_test.ok(vs_test.approve_pending() = 13, 'the approver posts the 13 FY 2031 entries');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.ok(vs_fin_draft_release(vs_test.fund('fake-p5-restricted'), '2031-06-30') IS NOT NULL
  AND vs_fin_draft_release(vs_test.fund('fake-p5-fed'), '2031-06-30') IS NOT NULL
  AND vs_fin_draft_release(vs_test.fund('fake-p5-unk'), '2031-06-30') IS NOT NULL, 'releases are drafted for the three restricted funds');
SELECT vs_fin_submit_entry(id) FROM vs_fin_journal_entries WHERE source_type = 'release' AND entry_date = '2031-06-30' AND status = 'draft';
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_test.ok(vs_test.approve_pending() = 3, 'the releases are approved');

-- ─── Statement of activities (FY 2031) ──────────────────────────────────────
SELECT vs_test.ok(vs_test.act('4200', 'without') = 100000 AND vs_test.act('4200', 'with') = 50000,
  'a gift to a restricted fund is "with donor restrictions"; an unrestricted gift is "without"');
SELECT vs_test.ok(vs_test.act('4000', 'with') = 30000 AND vs_test.act('4100', 'with') = 10000 AND vs_test.act('4000', 'without') = 0,
  'award income lands in the class of its (restricted) fund');
SELECT vs_test.ok(vs_test.act('released', 'without') = 60000 AND vs_test.act('released', 'with') = -60000 AND vs_test.act('released', 'total') = 0,
  'releases move 60,000 from "with" to "without" and net to zero');
SELECT vs_test.ok(vs_test.act('program', 'without') = 60000 AND vs_test.act('management', 'without') = 9000
  AND vs_test.act('fundraising', 'without') = 2000 AND vs_test.act('unclassified', 'total') IS NULL,
  'expenses are shown by function, all as decreases in net assets without donor restrictions');
SELECT vs_test.ok(vs_test.act('change', 'without') = 89000 AND vs_test.act('change', 'with') = 30000 AND vs_test.act('change', 'total') = 119000,
  'change in net assets: 89,000 without, 30,000 with, 119,000 total (190,000 income - 71,000 expenses)');
SELECT vs_test.ok(vs_test.act('ending', 'total') - vs_test.act('beginning', 'total') = vs_test.act('change', 'total')
  AND vs_test.act('ending', 'without') - vs_test.act('beginning', 'without') = vs_test.act('change', 'without'),
  'beginning net assets + change = ending net assets, in each column');
SELECT vs_test.ok(vs_test.act('ending', 'total') = vs_test.pos('2031-06-30', 'total_net_assets')
  AND vs_test.act('ending', 'without') = (SELECT without_cents FROM vs_fin_statement_position('2031-06-30') WHERE line_key = 'without'),
  'ending net assets on the activities statement match the statement of financial position');
SELECT vs_test.fails($$SELECT * FROM vs_fin_statement_activities('2031-06-30', '2030-07-01')$$, 'a backwards period is refused');
SELECT vs_test.fails($$SELECT * FROM vs_fin_statement_activities('2020-01-01', '2031-06-30')$$, 'a period longer than two years is refused');

-- ─── Statement of financial position ────────────────────────────────────────
SELECT vs_test.ok(vs_test.pos('2031-06-30', 'difference') = 0 AND vs_test.pos('2030-06-30', 'difference') = 0
  AND vs_test.pos('2026-12-31', 'difference') = 0, 'assets always equal liabilities plus net assets (difference zero on every date)');
SELECT vs_test.ok(vs_test.pos('2031-06-30', 'total_assets') - vs_test.pos('2030-06-30', 'total_assets') = 149000
  AND vs_test.pos('2031-06-30', 'total_liabilities') - vs_test.pos('2030-06-30', 'total_liabilities') = 30000
  AND vs_test.pos('2031-06-30', 'total_net_assets') - vs_test.pos('2030-06-30', 'total_net_assets') = 119000,
  'FY 2031 adds 149,000 of assets (cash 113,000 + laptop 40,000 - depreciation 4,000), 30,000 of liabilities, 119,000 of net assets');
SELECT vs_test.ok((SELECT total_cents < 0 FROM vs_fin_statement_position('2031-06-30') WHERE line_key = '1510'),
  'accumulated depreciation reduces assets');

-- ─── Functional expenses ────────────────────────────────────────────────────
SELECT vs_test.ok((SELECT program_cents = 40000 AND management_cents = 0 AND total_cents = 40000 AND form_990_ref = 'Part IX line 13'
  FROM vs_fin_statement_functional('2030-07-01', '2031-06-30') WHERE code = '5400'), 'supplies: 40,000 program, with its 990 line');
SELECT vs_test.ok((SELECT sum(program_cents) = 60000 AND sum(management_cents) = 9000 AND sum(fundraising_cents) = 2000
  AND sum(unclassified_cents) = 0 AND sum(total_cents) = 71000 FROM vs_fin_statement_functional('2030-07-01', '2031-06-30')),
  'functional expense totals tie to the activities statement (60,000 / 9,000 / 2,000)');

-- ─── Cash flows ─────────────────────────────────────────────────────────────
SELECT vs_test.ok(vs_test.cf('change_in_net_assets') = 119000 AND vs_test.cf('2000') = 5000 AND vs_test.cf('1510') = 4000
  AND vs_test.cf('1100') IS NULL AND vs_test.cf('net_operating') = 128000,
  'operating cash: change in net assets 119,000 + payables 5,000 + depreciation 4,000 = 128,000 (receivable billed and paid nets out)');
SELECT vs_test.ok(vs_test.cf('net_investing') = -40000 AND vs_test.cf('1500') = -40000 AND vs_test.cf('net_financing') = 25000,
  'investing: laptop -40,000; financing: loan +25,000');
SELECT vs_test.ok(vs_test.cf('net_change') = 113000 AND vs_test.cf('difference') = 0
  AND vs_test.cf('ending') - vs_test.cf('beginning') = 113000, 'net change in cash is 113,000 and ties to the cash accounts (difference zero)');

-- ─── SEFA ───────────────────────────────────────────────────────────────────
SELECT vs_test.ok((SELECT federal_status = 'federal' AND expenditures_cents = 30000 AND assistance_listing = '14.999' AND subrecipient_cents IS NULL
  FROM vs_fin_sefa('2030-07-01', '2031-06-30') WHERE award_id = vs_test.award('fake-p5-fed')),
  'the federal award shows its assistance listing and 30,000 spent; pass-through to subrecipients is not tracked, so it is blank, not zero');
SELECT vs_test.ok((SELECT federal_status = 'not confirmed' AND expenditures_cents = 10000
  FROM vs_fin_sefa('2030-07-01', '2031-06-30') WHERE award_id = vs_test.award('fake-p5-unk')),
  'an award not yet confirmed federal or not is listed as "not confirmed", never assumed');
SELECT vs_test.ok((SELECT federal_cents = 30000 AND unconfirmed_cents = 10000 AND threshold_cents = 100000000 AND NOT single_audit_likely
  FROM vs_fin_sefa_summary(2031)), 'FY 2031 single-audit threshold is $1,000,000');
SELECT vs_test.ok((SELECT threshold_cents = 75000000 FROM vs_fin_sefa_summary(2024)),
  'a fiscal year that began before Oct 1 2024 uses the old $750,000 threshold');

-- ─── Funder packet pieces ───────────────────────────────────────────────────
SELECT vs_test.ok((SELECT period_cents = 30000 AND to_date_cents = 30000 AND remaining_cents = 470000 AND budget_cents = 500000
  FROM vs_fin_award_period_budget(vs_test.award('fake-p5-fed'), '2030-07-01', '2031-06-30') WHERE line_code = 'supplies'),
  'packet budget vs actual: 30,000 of 500,000 spent, 470,000 left');
SELECT vs_test.ok((SELECT period_cents = 0 AND to_date_cents = 30000
  FROM vs_fin_award_period_budget(vs_test.award('fake-p5-fed'), '2031-01-01', '2031-06-30') WHERE line_code = 'supplies'),
  'a later packet period shows nothing new this period but keeps the to-date total');
RESET ROLE;
INSERT INTO vs_fin_documents (journal_entry_id, doc_type, storage_path, file_name, mime_type, status)
  VALUES (vs_test.entry('P5 federal supplies'), 'receipt', 'receipts/p5/fake-receipt.pdf', 'fake-receipt.pdf', 'application/pdf', 'on_file');
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b05', 'fin.reviewer@example.test');
SELECT vs_test.ok((SELECT count(*) = 2 FROM vs_fin_award_packet_lines(vs_test.award('fake-p5-fed'), '2030-07-01', '2031-06-30'))
  AND (SELECT doc_count = 1 AND line_code = 'supplies' AND amount_cents = 30000
       FROM vs_fin_award_packet_lines(vs_test.award('fake-p5-fed'), '2030-07-01', '2031-06-30') WHERE code = '5400')
  AND (SELECT doc_count = 0 FROM vs_fin_award_packet_lines(vs_test.award('fake-p5-fed'), '2030-07-01', '2031-06-30') WHERE code = '4000'),
  'packet detail: the cost line shows its receipt; the billing line shows it has none');
SELECT vs_test.ok(NOT EXISTS (SELECT 1 FROM vs_fin_award_packet_lines(vs_test.award('fake-p5-fed'), '2030-07-01', '2031-06-30') WHERE code IN ('1010', '1100')),
  'packet detail lists income and costs only, not the cash side');

-- ─── CPA packet pieces ──────────────────────────────────────────────────────
SELECT vs_test.ok((SELECT count(*) = 32 FROM vs_fin_general_ledger('2030-07-01', '2031-06-30')),
  'the general ledger lists every posted line in the year (16 entries x 2 lines)');
SELECT vs_test.ok((SELECT bool_and(approved_by IS NOT NULL AND entered_by IS NOT NULL AND approved_at IS NOT NULL)
  FROM vs_fin_general_ledger('2030-07-01', '2031-06-30')), 'every ledger line shows who entered and who approved it');
SELECT vs_test.ok((SELECT sum(debit_cents) = sum(credit_cents) FROM vs_fin_general_ledger('2030-07-01', '2031-06-30')),
  'the general ledger balances');
SELECT vs_test.ok(EXISTS (SELECT 1 FROM vs_fin_support_documents('2030-07-01', '2031-06-30') WHERE file_name = 'fake-receipt.pdf' AND linked_to LIKE 'entry #%'),
  'the support document index lists the receipt and the entry it supports');
SELECT vs_test.ok(EXISTS (SELECT 1 FROM vs_fin_open_items(2031) WHERE item LIKE 'Fake County - Fake Unconfirmed Award: federal or not?' AND blocks_close),
  'open items: an award with spending but no federal answer blocks the year close');

-- ─── Who can see reports ────────────────────────────────────────────────────
SELECT vs_test.login('00000000-0000-0000-0000-0000000000e1', 'exec@example.test');
SELECT vs_test.fails($$SELECT * FROM vs_fin_statement_position('2031-06-30')$$, 'staff without a finance role cannot run statements');
SELECT vs_test.fails($$SELECT * FROM vs_fin_general_ledger('2030-07-01', '2031-06-30')$$, 'or the general ledger');
SELECT vs_test.fails($$SELECT * FROM vs_fin_open_items(2031)$$, 'or the open items');
RESET ROLE;
SET ROLE anon;
SELECT vs_test.fails($$SELECT * FROM vs_fin_statement_activities('2030-07-01', '2031-06-30')$$, 'the public key cannot run statements');
SELECT vs_test.fails($$SELECT vs_fin_close_year(2031)$$, 'or close a year');
RESET ROLE;


-- ─── Year-end close ─────────────────────────────────────────────────────────
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_test.fails($$SELECT vs_fin_close_year(2031)$$, 'the bookkeeper cannot close a fiscal year');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b01', 'fin.admin@example.test');
SELECT vs_test.fails($$SELECT vs_fin_close_year(2031)$$, 'the finance admin cannot close a fiscal year either (the approver does)');
UPDATE vs_fin_settings SET fiscal_year_start_month = NULL;
SELECT vs_test.ok(vs_test.blocks(2031) LIKE '%Fiscal year start not confirmed%', 'an unconfirmed fiscal year start blocks the year close');
UPDATE vs_fin_settings SET fiscal_year_start_month = 7;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_test.fails($$SELECT vs_fin_close_year(2031)$$, 'the approver cannot close a year whose months are still open');
SELECT vs_test.ok(vs_test.blocks(2031) LIKE '%2030-07 is not closed%' AND vs_test.blocks(2031) LIKE '%2031-06 is not closed%'
  AND vs_test.blocks(2031) NOT LIKE '%Fiscal year start%', 'the blockers name each open month');

-- Clear what earlier (fake) activity left open: officer money repaid, costs released, the federal question answered.
SELECT vs_test.ok(vs_test.blocks(2031) LIKE '%Due from officer is not zero%', 'money still due from an officer blocks the year close');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT f.code, sum(l.debit_cents - l.credit_cents)::bigint AS bal FROM public.vs_fin_journal_lines l
    JOIN public.vs_fin_journal_entries e ON e.id = l.entry_id AND e.status = 'posted'
    JOIN public.vs_fin_funds f ON f.id = l.fund_id
    WHERE l.account_id = vs_test.acct('1150') GROUP BY f.code HAVING sum(l.debit_cents - l.credit_cents) <> 0 LOOP
    PERFORM vs_test.p5('P5 officer repaid ' || r.code, '2031-06-30',
      jsonb_build_array(jsonb_build_array('1010', r.code, r.bal, 0), jsonb_build_array('1150', r.code, 0, r.bal)));
  END LOOP;
  FOR r IN SELECT f.id FROM public.vs_fin_funds f WHERE f.restriction = 'with_donor_restrictions'
    AND vs_test.unreleased(f.id, '2031-06-30') > 0 LOOP
    PERFORM public.vs_fin_submit_entry(public.vs_fin_draft_release(r.id, '2031-06-30'));
  END LOOP;
END $$;
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_test.ok(vs_test.approve_pending() >= 2, 'the repayment and releases are approved');
SELECT vs_test.ok(vs_test.blocks(2031) NOT LIKE '%Due from officer%' AND vs_test.blocks(2031) NOT LIKE '%released from restriction%',
  'once repaid and released, those blockers clear');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
UPDATE vs_fin_awards SET is_federal = true WHERE code = 'fake-p5-unk';
SELECT vs_test.ok(vs_test.blocks(2031) NOT LIKE '%federal or not%'
  AND EXISTS (SELECT 1 FROM vs_fin_open_items(2031) WHERE item LIKE '%Fake Unconfirmed Award: assistance listing number missing' AND NOT blocks_close),
  'answering "federal" clears the blocker; the missing assistance listing stays on the open-items list');
SELECT vs_fin_close_period(m::date, 'FY 2031 month-end') FROM generate_series('2030-07-01'::date, '2031-06-01'::date, interval '1 month') m;
SELECT vs_test.ok(vs_test.blocks(2031) = '', 'with every month closed and nothing unexplained, nothing blocks the close');

SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_close_year(2031, 'Year-end review done');
SELECT vs_test.ok((SELECT status = 'closed' AND closed_by = '00000000-0000-0000-0000-000000000b02' AND start_date = '2030-07-01'
  AND end_date = '2031-06-30' FROM vs_fin_year_closes WHERE fiscal_year = 2031), 'the approver closes FY 2031');
SELECT vs_test.ok((SELECT (snapshot->'net_assets'->>'without')::bigint = (SELECT without_cents FROM vs_fin_statement_position('2031-06-30') WHERE line_key = 'without')
  AND (snapshot->'net_assets'->>'with')::bigint = (SELECT with_cents FROM vs_fin_statement_position('2031-06-30') WHERE line_key = 'with')
  FROM vs_fin_year_closes WHERE fiscal_year = 2031), 'the close keeps a snapshot of year-end balances that matches the statements');
SELECT vs_test.ok(vs_fin_year_drift(2031) = false AND vs_fin_year_drift(2030) IS NULL, 'nothing has changed since the close; an unclosed year has no snapshot');
SELECT vs_test.fails($$SELECT vs_fin_close_year(2031)$$, 'a closed year cannot be closed again');

-- The lock
SELECT vs_test.fails($$SELECT vs_fin_reopen_period('2031-03-01', 'fix a typo')$$, 'a month in a closed year cannot be reopened');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b03', 'fin.enterer@example.test');
SELECT vs_test.fails($$SELECT vs_test.p5('P5 late', '2031-03-15', '[["5400","unrestricted-operating",100,0,"program"],["1010","unrestricted-operating",0,100]]')$$,
  'nothing new can go into a closed year');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b01', 'fin.admin@example.test');
SELECT vs_test.fails($$UPDATE vs_fin_settings SET fiscal_year_start_month = 1$$, 'the fiscal year start cannot move under a closed year');
SELECT vs_test.fails($$UPDATE vs_fin_year_closes SET status = 'reopened', reopen_reason = 'x' WHERE fiscal_year = 2031$$,
  'the close record cannot be edited directly');
SELECT vs_test.fails($$INSERT INTO vs_fin_year_closes (fiscal_year, start_date, end_date, status, reopen_reason) VALUES (2032, '2031-07-01', '2032-06-30', 'reopened', 'x')$$,
  'or written directly');
RESET ROLE;
SELECT vs_test.fails($$UPDATE vs_fin_periods SET status = 'open' WHERE period_month = '2031-03-01'$$,
  'even the database owner cannot reopen a month inside a closed year');
SELECT vs_test.fails($$UPDATE vs_fin_year_close_events SET reason = 'changed'$$, 'year close history is append-only');
SELECT vs_test.ok((SELECT count(*) >= 1 FROM vs_audit_log WHERE table_name = 'vs_fin_year_closes'), 'the close is in the audit log');
SET ROLE authenticated;

-- Reopening (approver, with a reason) and closing again
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_test.fails($$SELECT vs_fin_reopen_year(2031, 'CPA adjustment')$$, 'the bookkeeper cannot reopen a year');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_test.fails($$SELECT vs_fin_reopen_year(2031, '  ')$$, 'reopening a year needs a reason');
SELECT vs_fin_reopen_year(2031, 'CPA adjustment to depreciation');
SELECT vs_test.ok((SELECT status = 'reopened' AND reopen_reason = 'CPA adjustment to depreciation' FROM vs_fin_year_closes WHERE fiscal_year = 2031),
  'the approver reopens the year with a reason');
SELECT vs_fin_reopen_period('2031-06-01', 'CPA adjustment to depreciation');
SELECT vs_test.ok(NOT vs_fin_period_is_closed('2031-06-15'), 'after the year is reopened, its months can be reopened');
SELECT vs_test.fails($$SELECT vs_fin_close_year(2031)$$, 'the year cannot close again while a month is open');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b04', 'fin.bookkeeper@example.test');
SELECT vs_fin_close_period('2031-06-01', 'Re-closed after CPA adjustment');
SELECT vs_test.login('00000000-0000-0000-0000-000000000b02', 'fin.approver@example.test');
SELECT vs_fin_close_year(2031, 'Closed again after CPA adjustment');
SELECT vs_test.ok((SELECT array_agg(action ORDER BY occurred_at, action DESC) = ARRAY['close', 'reopen', 'close'] FROM vs_fin_year_close_events WHERE fiscal_year = 2031)
  AND (SELECT reason FROM vs_fin_year_close_events WHERE fiscal_year = 2031 AND action = 'reopen') = 'CPA adjustment to depreciation',
  'every close and reopen is kept, with the reason');
SELECT vs_test.login('00000000-0000-0000-0000-0000000000e1', 'test.exec@example.test');
SELECT vs_test.ok((SELECT count(*) = 0 FROM vs_fin_year_closes) AND (SELECT count(*) = 0 FROM vs_fin_year_close_events),
  'staff without a finance role see no year closes');
RESET ROLE;

