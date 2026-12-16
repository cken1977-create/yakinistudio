-- Accounting Phase 3: grant control.
--   1. Award records (one per grant or contract, each with its own fund).
--   2. Budget lines per award, approved by an approver who did not write them.
--   3. Grant rules on posting: costs on an award's fund need an approved budget
--      line, stay inside the award period and cannot overrun the line; restricted
--      funds cannot lend to other funds; legacy uncoded grant costs block close.
--   4. Receivables per funder: requisitions drafted -> ready -> signed/submitted ->
--      paid, or denied (reason) -> fixed -> resubmitted, with full history.
--   5. Payables: bills entered once, approved by someone else, paid and matched
--      to the bank line.
--   6. Payroll and shared-cost allocation plans (approved percentages).
--   7. Release from restriction, only up to allowable costs already posted.
--   8. Budget vs actual and award summaries.
-- Safe to run more than once. Runs after 20261214000400_vs_finance_banking.sql.

-- ─── Chart of accounts: GRT collected on invoices ───────────────────────────

INSERT INTO public.vs_fin_accounts
  (code, name, account_type, normal_balance, subtype, form_990_ref, is_holding, description)
VALUES
  ('2120', 'Gross receipts tax payable', 'liability', 'credit', 'tax', 'Part X line 25', false,
   'Gross receipts tax billed on top of a contract invoice and owed to the State.')
ON CONFLICT (code) DO NOTHING;

-- New entry kinds: bills, allocations and releases from restriction.
ALTER TABLE public.vs_fin_journal_entries DROP CONSTRAINT IF EXISTS vs_fin_journal_entries_source_type_check;
ALTER TABLE public.vs_fin_journal_entries ADD CONSTRAINT vs_fin_journal_entries_source_type_check CHECK (source_type IN (
  'manual', 'bank_transaction', 'invoice', 'receipt', 'payroll', 'requisition',
  'opening_balance', 'adjustment', 'reversal', 'bill', 'allocation', 'release'));

-- ─── Awards ─────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_awards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9][a-z0-9-]*$'),
  name text NOT NULL CHECK (btrim(name) <> ''),
  funder_name text NOT NULL CHECK (btrim(funder_name) <> ''),
  fund_id uuid NOT NULL UNIQUE REFERENCES public.vs_fin_funds(id),
  grant_id uuid REFERENCES public.grants(id),
  award_kind text NOT NULL CHECK (award_kind IN ('grant', 'contract', 'subaward', 'other')),
  payment_basis text NOT NULL CHECK (payment_basis IN ('reimbursement', 'fixed_monthly', 'fee_for_service', 'advance', 'other')),
  is_federal boolean,
  assistance_listing text,
  external_ref text,
  po_number text,
  award_amount_cents bigint NOT NULL CHECK (award_amount_cents > 0),
  amount_confirmed boolean NOT NULL DEFAULT false,
  period_start date,
  period_end date,
  period_confirmed boolean NOT NULL DEFAULT false,
  revenue_account_id uuid NOT NULL REFERENCES public.vs_fin_accounts(id),
  tax_rate numeric(7,5) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate < 1),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'closed')),
  budget_status text NOT NULL DEFAULT 'draft' CHECK (budget_status IN ('draft', 'approved')),
  budget_approved_by uuid,
  budget_approved_at timestamptz,
  unconfirmed_notes text,
  notes text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vs_fin_awards_period CHECK (period_start IS NULL OR period_end IS NULL OR period_end >= period_start),
  CONSTRAINT vs_fin_awards_budget_approved CHECK (
    budget_status = 'draft' OR (budget_approved_by IS NOT NULL AND budget_approved_at IS NOT NULL))
);
COMMENT ON COLUMN public.vs_fin_awards.is_federal IS 'NULL = not confirmed from the award document.';
COMMENT ON COLUMN public.vs_fin_awards.unconfirmed_notes IS 'What is not yet confirmed from a signed document.';

CREATE TABLE IF NOT EXISTS public.vs_fin_award_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  award_id uuid NOT NULL REFERENCES public.vs_fin_awards(id),
  action text NOT NULL CHECK (action IN ('budget_approved', 'budget_reopened')),
  reason text,
  actor uuid DEFAULT auth.uid(),
  at timestamptz NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS vs_fin_append_only ON public.vs_fin_award_events;
CREATE TRIGGER vs_fin_append_only BEFORE UPDATE OR DELETE ON public.vs_fin_award_events
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_append_only();

CREATE OR REPLACE FUNCTION vs_private.fin_award_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.vs_fin_accounts WHERE id = NEW.revenue_account_id AND account_type = 'revenue') THEN
    RAISE EXCEPTION 'An award''s income account must be a revenue account' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vs_fin_funds WHERE id = NEW.fund_id AND code = 'unrestricted-operating') THEN
    RAISE EXCEPTION 'An award needs its own fund, not Unrestricted Operating' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.fund_id <> OLD.fund_id AND EXISTS (SELECT 1 FROM public.vs_fin_journal_lines WHERE fund_id = OLD.fund_id) THEN
      RAISE EXCEPTION 'The fund of an award with ledger activity cannot change' USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.budget_status = 'approved' AND NEW.budget_status = 'approved'
       AND NEW.award_amount_cents <> OLD.award_amount_cents THEN
      RAISE EXCEPTION 'Reopen the budget before changing the award amount' USING ERRCODE = 'check_violation';
    END IF;
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS vs_fin_award_guard ON public.vs_fin_awards;
CREATE TRIGGER vs_fin_award_guard BEFORE INSERT OR UPDATE ON public.vs_fin_awards
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_award_guard();

-- ─── Budget lines ───────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_budget_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  award_id uuid NOT NULL REFERENCES public.vs_fin_awards(id),
  line_code text NOT NULL CHECK (line_code ~ '^[a-z0-9][a-z0-9-]*$'),
  name text NOT NULL CHECK (btrim(name) <> ''),
  category text NOT NULL CHECK (btrim(category) <> ''),
  amount_cents bigint NOT NULL CHECK (amount_cents >= 0),
  default_account_id uuid REFERENCES public.vs_fin_accounts(id),
  functional_class text CHECK (functional_class IN ('program', 'management', 'fundraising')),
  basis text,
  is_confirmed boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_by uuid DEFAULT auth.uid(),
  updated_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (award_id, line_code)
);
COMMENT ON COLUMN public.vs_fin_budget_lines.is_confirmed IS 'False = an estimate or placeholder, not from a signed budget.';

-- Lines change only while the award's budget is a draft.
CREATE OR REPLACE FUNCTION vs_private.fin_budget_line_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_status text;
BEGIN
  SELECT budget_status INTO v_status FROM public.vs_fin_awards
    WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.award_id ELSE NEW.award_id END;
  IF v_status = 'approved' THEN
    RAISE EXCEPTION 'This budget is approved; reopen it (with a reason) to change its lines' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' AND NEW.award_id <> OLD.award_id THEN
    RAISE EXCEPTION 'A budget line cannot move to another award' USING ERRCODE = 'check_violation';
  END IF;
  NEW.updated_by := auth.uid();
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS vs_fin_budget_line_guard ON public.vs_fin_budget_lines;
CREATE TRIGGER vs_fin_budget_line_guard BEFORE INSERT OR UPDATE OR DELETE ON public.vs_fin_budget_lines
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_budget_line_guard();

ALTER TABLE public.vs_fin_journal_lines
  ADD COLUMN IF NOT EXISTS budget_line_id uuid REFERENCES public.vs_fin_budget_lines(id);
CREATE INDEX IF NOT EXISTS vs_fin_jl_budget_line_idx ON public.vs_fin_journal_lines (budget_line_id);

CREATE OR REPLACE FUNCTION public.vs_fin_approve_budget(p_award uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  a public.vs_fin_awards%ROWTYPE;
  v_sum bigint;
  v_n integer;
BEGIN
  IF NOT public.vs_fin_has_role('approver') THEN
    RAISE EXCEPTION 'Only an approver can approve a budget' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO a FROM public.vs_fin_awards WHERE id = p_award FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Award not found' USING ERRCODE = 'no_data_found'; END IF;
  IF a.budget_status = 'approved' THEN
    RAISE EXCEPTION 'This budget is already approved' USING ERRCODE = 'check_violation';
  END IF;
  SELECT count(*), coalesce(sum(amount_cents), 0) INTO v_n, v_sum FROM public.vs_fin_budget_lines WHERE award_id = p_award;
  IF v_n = 0 THEN RAISE EXCEPTION 'Add budget lines first' USING ERRCODE = 'check_violation'; END IF;
  IF v_sum <> a.award_amount_cents THEN
    RAISE EXCEPTION 'Budget lines add up to % but the award is %', vs_private.fin_money(v_sum),
      vs_private.fin_money(a.award_amount_cents) USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vs_fin_budget_lines WHERE award_id = p_award
             AND (created_by = auth.uid() OR updated_by = auth.uid())) THEN
    RAISE EXCEPTION 'You cannot approve a budget you wrote or changed' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE public.vs_fin_awards SET budget_status = 'approved', budget_approved_by = auth.uid(), budget_approved_at = now()
    WHERE id = p_award;
  INSERT INTO public.vs_fin_award_events (award_id, action) VALUES (p_award, 'budget_approved');
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_reopen_budget(p_award uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT (public.vs_fin_has_role('approver') OR public.vs_fin_can_setup()) THEN
    RAISE EXCEPTION 'Only an approver, the bookkeeper or a finance admin can reopen a budget' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF btrim(coalesce(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Say why the budget is being reopened' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.vs_fin_awards SET budget_status = 'draft', budget_approved_by = NULL, budget_approved_at = NULL
    WHERE id = p_award AND budget_status = 'approved';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only an approved budget can be reopened' USING ERRCODE = 'check_violation'; END IF;
  INSERT INTO public.vs_fin_award_events (award_id, action, reason) VALUES (p_award, 'budget_reopened', btrim(p_reason));
END $$;

-- ─── Posting rules (replaces the Phase 1 version: same checks plus grant control) ─

-- Posted costs on a restricted fund not yet released from restriction, up to a date.
CREATE OR REPLACE FUNCTION vs_private.fin_unreleased_costs(p_fund uuid, p_through date, p_exclude uuid DEFAULT NULL)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT sum(l.debit_cents - l.credit_cents) FROM public.vs_fin_journal_lines l
      JOIN public.vs_fin_journal_entries e ON e.id = l.entry_id AND e.status = 'posted'
      JOIN public.vs_fin_accounts a ON a.id = l.account_id AND a.account_type = 'expense'
      WHERE l.fund_id = p_fund AND e.entry_date <= p_through), 0)
   - coalesce((SELECT sum(l.credit_cents - l.debit_cents) FROM public.vs_fin_journal_lines l
      JOIN public.vs_fin_journal_entries e ON e.id = l.entry_id AND e.status = 'posted' AND e.source_type = 'release'
      JOIN public.vs_fin_accounts a ON a.id = l.account_id AND a.code = '3000'
      WHERE l.fund_id = p_fund AND e.id IS DISTINCT FROM p_exclude), 0)
$$;

CREATE OR REPLACE FUNCTION vs_private.fin_entry_problems(p_entry_id uuid)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  e public.vs_fin_journal_entries%ROWTYPE;
  v text[] := ARRAY[]::text[];
  v_lines integer;
  v_dr bigint;
  v_cr bigint;
  r record;
BEGIN
  SELECT * INTO e FROM public.vs_fin_journal_entries WHERE id = p_entry_id;
  IF NOT FOUND THEN RETURN ARRAY['Entry not found']; END IF;
  SELECT count(*), coalesce(sum(debit_cents), 0), coalesce(sum(credit_cents), 0)
    INTO v_lines, v_dr, v_cr FROM public.vs_fin_journal_lines WHERE entry_id = p_entry_id;
  IF v_lines < 2 THEN v := v || 'An entry needs at least two lines'::text; END IF;
  IF v_dr <> v_cr THEN
    v := v || format('Debits (%s) and credits (%s) do not balance', v_dr, v_cr);
  END IF;
  IF v_dr = 0 THEN v := v || 'The entry has no amount'::text; END IF;
  FOR r IN
    SELECT f.name, sum(l.debit_cents) AS dr, sum(l.credit_cents) AS cr
    FROM public.vs_fin_journal_lines l JOIN public.vs_fin_funds f ON f.id = l.fund_id
    WHERE l.entry_id = p_entry_id GROUP BY f.name HAVING sum(l.debit_cents) <> sum(l.credit_cents)
  LOOP
    v := v || format('Fund "%s" does not balance on its own (use Due to / Due from other funds)', r.name);
  END LOOP;
  FOR r IN
    SELECT l.line_no FROM public.vs_fin_journal_lines l JOIN public.vs_fin_accounts a ON a.id = l.account_id
    WHERE l.entry_id = p_entry_id AND a.account_type = 'expense' AND l.functional_class IS NULL ORDER BY l.line_no
  LOOP
    v := v || format('Line %s is an expense and needs program, management or fundraising', r.line_no);
  END LOOP;
  FOR r IN
    SELECT l.line_no FROM public.vs_fin_journal_lines l JOIN public.vs_fin_accounts a ON a.id = l.account_id
    WHERE l.entry_id = p_entry_id AND NOT a.is_active ORDER BY l.line_no
  LOOP
    v := v || format('Line %s uses an inactive account', r.line_no);
  END LOOP;
  FOR r IN
    SELECT l.line_no FROM public.vs_fin_journal_lines l JOIN public.vs_fin_funds f ON f.id = l.fund_id
    WHERE l.entry_id = p_entry_id AND f.status <> 'active' ORDER BY l.line_no
  LOOP
    v := v || format('Line %s uses a closed fund', r.line_no);
  END LOOP;
  IF public.vs_fin_period_is_closed(e.entry_date) THEN
    v := v || format('%s is in a closed month', to_char(e.entry_date, 'YYYY-MM-DD'));
  END IF;

  -- Grant control (Phase 3).
  FOR r IN
    SELECT l.line_no, l.budget_line_id, bl.award_id AS line_award, aw.id AS fund_award, aw.name AS award_name,
      aw.budget_status, aw.status AS award_status, aw.period_start, aw.period_end,
      (a.account_type = 'expense' OR a.subtype = 'fixed_asset') AS is_cost, l.debit_cents > 0 AS is_debit
    FROM public.vs_fin_journal_lines l
    JOIN public.vs_fin_accounts a ON a.id = l.account_id
    LEFT JOIN public.vs_fin_awards aw ON aw.fund_id = l.fund_id
    LEFT JOIN public.vs_fin_budget_lines bl ON bl.id = l.budget_line_id
    WHERE l.entry_id = p_entry_id ORDER BY l.line_no
  LOOP
    IF r.budget_line_id IS NOT NULL AND r.line_award IS DISTINCT FROM r.fund_award THEN
      v := v || format('Line %s uses a budget line from a different award than its fund', r.line_no);
    ELSIF r.fund_award IS NOT NULL AND r.is_cost AND e.source_type <> 'reversal' THEN
      IF r.budget_line_id IS NULL THEN
        v := v || format('Line %s is a cost on "%s" and needs a budget line', r.line_no, r.award_name);
      ELSIF r.budget_status <> 'approved' THEN
        v := v || format('Line %s: the budget for "%s" is not approved yet', r.line_no, r.award_name);
      END IF;
      IF r.is_debit AND (e.entry_date < r.period_start OR e.entry_date > r.period_end) THEN
        v := v || format('Line %s is dated outside the award period (%s to %s)', r.line_no,
          coalesce(r.period_start::text, '?'), coalesce(r.period_end::text, '?'));
      END IF;
      IF r.is_debit AND r.award_status = 'closed' THEN
        v := v || format('Line %s: "%s" is closed to new costs', r.line_no, r.award_name);
      END IF;
    END IF;
  END LOOP;
  IF e.source_type <> 'reversal' THEN
    FOR r IN
      SELECT bl.name, bl.amount_cents, sum(l.debit_cents - l.credit_cents)::bigint AS this_net,
        coalesce((SELECT sum(pl.debit_cents - pl.credit_cents) FROM public.vs_fin_journal_lines pl
          JOIN public.vs_fin_journal_entries pe ON pe.id = pl.entry_id AND pe.status = 'posted'
          WHERE pl.budget_line_id = bl.id AND pe.id <> p_entry_id), 0)::bigint AS posted
      FROM public.vs_fin_journal_lines l JOIN public.vs_fin_budget_lines bl ON bl.id = l.budget_line_id
      WHERE l.entry_id = p_entry_id GROUP BY bl.id, bl.name, bl.amount_cents
      HAVING sum(l.debit_cents - l.credit_cents) > 0
    LOOP
      IF r.posted + r.this_net > r.amount_cents THEN
        v := v || format('Budget line "%s" would be over budget by %s', r.name,
          vs_private.fin_money(r.posted + r.this_net - r.amount_cents));
      END IF;
    END LOOP;
  END IF;
  -- Restricted money is not lent to other funds.
  FOR r IN
    SELECT l.line_no, f.name FROM public.vs_fin_journal_lines l
    JOIN public.vs_fin_accounts a ON a.id = l.account_id AND a.code = '1170'
    JOIN public.vs_fin_funds f ON f.id = l.fund_id AND f.restriction = 'with_donor_restrictions'
    WHERE l.entry_id = p_entry_id AND l.debit_cents > 0 ORDER BY l.line_no
  LOOP
    v := v || format('Line %s: restricted fund "%s" cannot lend to another fund', r.line_no, r.name);
  END LOOP;
  -- Releases: only net assets 3100 -> 3000 on a restricted fund, up to costs already posted.
  IF e.source_type = 'release' THEN
    IF EXISTS (SELECT 1 FROM public.vs_fin_journal_lines l JOIN public.vs_fin_accounts a ON a.id = l.account_id
               JOIN public.vs_fin_funds f ON f.id = l.fund_id
               WHERE l.entry_id = p_entry_id AND (f.restriction <> 'with_donor_restrictions'
                 OR NOT ((a.code = '3100' AND l.debit_cents > 0) OR (a.code = '3000' AND l.credit_cents > 0)))) THEN
      v := v || 'A release only moves a restricted fund''s net assets from 3100 to 3000'::text;
    END IF;
    FOR r IN
      SELECT f.id, f.name, sum(l.credit_cents)::bigint AS amt FROM public.vs_fin_journal_lines l
      JOIN public.vs_fin_accounts a ON a.id = l.account_id AND a.code = '3000'
      JOIN public.vs_fin_funds f ON f.id = l.fund_id
      WHERE l.entry_id = p_entry_id GROUP BY f.id, f.name
    LOOP
      IF r.amt > vs_private.fin_unreleased_costs(r.id, e.entry_date, p_entry_id) THEN
        v := v || format('"%s" can release at most %s (allowable costs posted through %s and not yet released)', r.name,
          vs_private.fin_money(greatest(vs_private.fin_unreleased_costs(r.id, e.entry_date, p_entry_id), 0)), e.entry_date);
      END IF;
    END LOOP;
  END IF;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION vs_private.fin_entry_problems(uuid) FROM PUBLIC;

-- ─── Coding bank lines (replaces the Phase 2 version: adds budget_line_id) ───

-- p_lines: [{account_id, fund_id, amount_cents (>0), functional_class, payee_id, budget_line_id, description}]
CREATE OR REPLACE FUNCTION public.vs_fin_code_bank_line(p_txn uuid, p_category text, p_memo text, p_lines jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  t public.vs_fin_bank_transactions%ROWTYPE;
  b public.vs_fin_bank_accounts%ROWTYPE;
  v_entry uuid;
  v_sum bigint;
  v_n integer := 0;
  v_accounts uuid[];
  x jsonb;
  r record;
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot code bank lines' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO t FROM public.vs_fin_bank_transactions WHERE id = p_txn;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bank line not found' USING ERRCODE = 'no_data_found'; END IF;
  SELECT * INTO b FROM public.vs_fin_bank_accounts WHERE id = t.bank_account_id;
  IF b.gl_account_id IS NULL THEN
    RAISE EXCEPTION 'This bank account has no ledger cash account yet; the bookkeeper sets it up on the Banking screen'
      USING ERRCODE = 'check_violation';
  END IF;
  IF public.vs_fin_period_is_closed(t.posted_on) THEN
    RAISE EXCEPTION 'The month of this bank line is closed' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM vs_private.fin_end_stale_matches(ARRAY[p_txn]);
  IF EXISTS (SELECT 1 FROM public.vs_fin_bank_matches WHERE bank_transaction_id = p_txn AND active) THEN
    RAISE EXCEPTION 'This bank line is already coded; end that match first' USING ERRCODE = 'check_violation';
  END IF;
  IF jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'Add at least one line' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(sum((e->>'amount_cents')::bigint), 0), array_agg((e->>'account_id')::uuid)
    INTO v_sum, v_accounts FROM jsonb_array_elements(p_lines) e;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_lines) e WHERE coalesce((e->>'amount_cents')::bigint, 0) <= 0) THEN
    RAISE EXCEPTION 'Every line needs an amount above zero' USING ERRCODE = 'check_violation';
  END IF;
  IF v_sum <> abs(t.amount_cents) THEN
    RAISE EXCEPTION 'Lines add up to % but the bank line is %', vs_private.fin_money(v_sum),
      vs_private.fin_money(abs(t.amount_cents)) USING ERRCODE = 'check_violation';
  END IF;
  IF b.gl_account_id = ANY (v_accounts) THEN
    RAISE EXCEPTION 'Do not code a bank line to its own cash account' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM vs_private.fin_check_category(p_category, t.amount_cents, b.id, v_accounts, p_txn);

  INSERT INTO public.vs_fin_journal_entries (entry_date, memo, source_type, source_id, source_ref, entered_by)
  VALUES (t.posted_on, coalesce(nullif(btrim(coalesce(p_memo, '')), ''), t.description), 'bank_transaction', t.id,
          b.code || ' ' || t.source_key, auth.uid())
  RETURNING id INTO v_entry;

  FOR x IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_n := v_n + 1;
    INSERT INTO public.vs_fin_journal_lines (entry_id, line_no, account_id, fund_id, debit_cents, credit_cents,
      functional_class, payee_id, budget_line_id, description)
    VALUES (v_entry, v_n, (x->>'account_id')::uuid, (x->>'fund_id')::uuid,
      CASE WHEN t.amount_cents < 0 THEN (x->>'amount_cents')::bigint ELSE 0 END,
      CASE WHEN t.amount_cents > 0 THEN (x->>'amount_cents')::bigint ELSE 0 END,
      nullif(x->>'functional_class', ''), nullif(x->>'payee_id', '')::uuid,
      nullif(x->>'budget_line_id', '')::uuid, nullif(x->>'description', ''));
  END LOOP;
  FOR r IN SELECT (e->>'fund_id')::uuid AS fund_id, sum((e->>'amount_cents')::bigint) AS amt
           FROM jsonb_array_elements(p_lines) e GROUP BY 1 LOOP
    v_n := v_n + 1;
    INSERT INTO public.vs_fin_journal_lines (entry_id, line_no, account_id, fund_id, debit_cents, credit_cents,
      bank_transaction_id, description)
    VALUES (v_entry, v_n, b.gl_account_id, r.fund_id,
      CASE WHEN t.amount_cents > 0 THEN r.amt ELSE 0 END,
      CASE WHEN t.amount_cents < 0 THEN r.amt ELSE 0 END, t.id, 'Bank line');
  END LOOP;

  INSERT INTO public.vs_fin_bank_matches (bank_transaction_id, journal_entry_id, bank_category, match_kind)
  VALUES (p_txn, v_entry, p_category, 'coded_from_bank_line');
  RETURN v_entry;
END $$;

-- ─── Receivables: requisitions per funder ───────────────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_requisitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  award_id uuid NOT NULL REFERENCES public.vs_fin_awards(id),
  number text NOT NULL CHECK (btrim(number) <> ''),
  period_start date,
  period_end date,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  tax_cents bigint NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'ready', 'submitted', 'denied', 'partially_paid', 'paid', 'withdrawn')),
  attempt integer NOT NULL DEFAULT 0 CHECK (attempt >= 0),
  prepared_by uuid,
  prepared_at timestamptz,
  signed_by uuid,
  signed_at timestamptz,
  submitted_on date,
  denied_on date,
  denial_reason text,
  fix_note text,
  receivable_entry_id uuid REFERENCES public.vs_fin_journal_entries(id),
  historical boolean NOT NULL DEFAULT false,
  source_note text,
  unconfirmed_notes text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (award_id, number),
  CONSTRAINT vs_fin_req_period CHECK (
    (historical OR (period_start IS NOT NULL AND period_end IS NOT NULL))
    AND (period_start IS NULL OR period_end IS NULL OR period_end >= period_start)),
  CONSTRAINT vs_fin_req_no_self_sign CHECK (signed_by IS NULL OR signed_by IS DISTINCT FROM prepared_by),
  CONSTRAINT vs_fin_req_denied_reason CHECK (status <> 'denied' OR btrim(coalesce(denial_reason, '')) <> '')
);
COMMENT ON COLUMN public.vs_fin_requisitions.historical IS
  'Recorded from past paperwork before the ledger existed; its receivable was never booked in the ledger.';

CREATE TABLE IF NOT EXISTS public.vs_fin_requisition_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requisition_id uuid NOT NULL REFERENCES public.vs_fin_requisitions(id),
  action text NOT NULL CHECK (action IN ('prepared', 'submitted', 'denied', 'fixed', 'payment', 'withdrawn', 'history')),
  event_date date,
  amount_cents bigint,
  attempt integer,
  reason text,
  bank_transaction_id uuid REFERENCES public.vs_fin_bank_transactions(id),
  -- No foreign key: a withdrawn requisition's draft receivable is deleted, and
  -- its history (and the audit log) still names the entry that existed.
  journal_entry_id uuid,
  actor uuid DEFAULT auth.uid(),
  at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.vs_fin_requisition_events DROP CONSTRAINT IF EXISTS vs_fin_requisition_events_journal_entry_id_fkey;
CREATE INDEX IF NOT EXISTS vs_fin_req_events_idx ON public.vs_fin_requisition_events (requisition_id);
DROP TRIGGER IF EXISTS vs_fin_append_only ON public.vs_fin_requisition_events;
CREATE TRIGGER vs_fin_append_only BEFORE UPDATE OR DELETE ON public.vs_fin_requisition_events
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_append_only();

CREATE TABLE IF NOT EXISTS public.vs_fin_requisition_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requisition_id uuid NOT NULL REFERENCES public.vs_fin_requisitions(id),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  paid_on date NOT NULL,
  bank_transaction_id uuid UNIQUE REFERENCES public.vs_fin_bank_transactions(id),
  journal_entry_id uuid REFERENCES public.vs_fin_journal_entries(id),
  historical boolean NOT NULL DEFAULT false,
  note text,
  recorded_by uuid DEFAULT auth.uid(),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vs_fin_req_pay_source CHECK (historical OR journal_entry_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS vs_fin_req_pay_idx ON public.vs_fin_requisition_payments (requisition_id);
DROP TRIGGER IF EXISTS vs_fin_append_only ON public.vs_fin_requisition_payments;
CREATE TRIGGER vs_fin_append_only BEFORE UPDATE OR DELETE ON public.vs_fin_requisition_payments
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_append_only();

CREATE OR REPLACE FUNCTION vs_private.fin_requisition_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Requisitions are kept for the record; withdraw it instead' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.historical THEN
      IF auth.uid() IS NOT NULL THEN
        RAISE EXCEPTION 'Past requisitions are loaded by the administrator only' USING ERRCODE = 'insufficient_privilege';
      END IF;
    ELSIF NEW.status <> 'draft' OR NEW.prepared_by IS NOT NULL OR NEW.signed_by IS NOT NULL
          OR NEW.receivable_entry_id IS NOT NULL OR NEW.attempt <> 0 THEN
      RAISE EXCEPTION 'A new requisition starts as a draft' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.historical <> OLD.historical OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Requisition identity cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status <> 'draft' AND (NEW.award_id <> OLD.award_id OR NEW.number <> OLD.number
     OR NEW.period_start IS DISTINCT FROM OLD.period_start OR NEW.period_end IS DISTINCT FROM OLD.period_end
     OR NEW.amount_cents <> OLD.amount_cents OR NEW.tax_cents <> OLD.tax_cents) THEN
    RAISE EXCEPTION 'A requisition that has left draft cannot be edited; withdraw it and make a new one'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'withdrawn' THEN
    RAISE EXCEPTION 'A withdrawn requisition cannot change' USING ERRCODE = 'check_violation';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS vs_fin_requisition_guard ON public.vs_fin_requisitions;
CREATE TRIGGER vs_fin_requisition_guard BEFORE INSERT OR UPDATE OR DELETE ON public.vs_fin_requisitions
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_requisition_guard();

-- Money received against a requisition (payments whose entry was rejected or reversed do not count).
CREATE OR REPLACE FUNCTION vs_private.fin_requisition_paid(p_id uuid)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(sum(p.amount_cents), 0)::bigint FROM public.vs_fin_requisition_payments p
  LEFT JOIN public.vs_fin_journal_entries e ON e.id = p.journal_entry_id
  WHERE p.requisition_id = p_id
    AND (p.journal_entry_id IS NULL OR (e.status <> 'rejected' AND e.reversed_by_entry_id IS NULL))
$$;

CREATE OR REPLACE FUNCTION vs_private.fin_requisition_problems(p_id uuid)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  q public.vs_fin_requisitions%ROWTYPE;
  a public.vs_fin_awards%ROWTYPE;
  v text[] := ARRAY[]::text[];
  v_billed bigint;
  r record;
BEGIN
  SELECT * INTO q FROM public.vs_fin_requisitions WHERE id = p_id;
  IF NOT FOUND THEN RETURN ARRAY['Requisition not found']; END IF;
  SELECT * INTO a FROM public.vs_fin_awards WHERE id = q.award_id;
  IF a.status <> 'active' THEN v := v || format('The award is %s', a.status); END IF;
  IF q.period_start < a.period_start OR q.period_end > a.period_end THEN
    v := v || format('The billing period is outside the award period (%s to %s)',
      coalesce(a.period_start::text, '?'), coalesce(a.period_end::text, '?'));
  END IF;
  SELECT coalesce(sum(amount_cents), 0) INTO v_billed FROM public.vs_fin_requisitions
    WHERE award_id = q.award_id AND status <> 'withdrawn';
  IF v_billed > a.award_amount_cents THEN
    v := v || format('Requisitions would total %s, over the award of %s', vs_private.fin_money(v_billed),
      vs_private.fin_money(a.award_amount_cents));
  END IF;
  FOR r IN SELECT number FROM public.vs_fin_requisitions o
    WHERE o.award_id = q.award_id AND o.id <> q.id AND o.status NOT IN ('draft', 'withdrawn')
      AND o.period_start IS NOT NULL AND o.period_end IS NOT NULL
      AND o.period_start <= q.period_end AND o.period_end >= q.period_start
  LOOP
    v := v || format('The period overlaps requisition %s (no billing the same period twice)', r.number);
  END LOOP;
  IF a.tax_rate > 0 AND q.tax_cents <> round(q.amount_cents * a.tax_rate) THEN
    v := v || format('Tax should be %s (%s%% of %s)', vs_private.fin_money(round(q.amount_cents * a.tax_rate)::bigint),
      round(a.tax_rate * 100, 3), vs_private.fin_money(q.amount_cents));
  END IF;
  IF a.tax_rate = 0 AND q.tax_cents > 0 THEN
    v := v || 'This award has no tax rate set, but the requisition adds tax'::text;
  END IF;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_requisition_problems(p_id uuid)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.vs_fin_can_read() THEN
    RAISE EXCEPTION 'No finance access' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN vs_private.fin_requisition_problems(p_id);
END $$;

-- Draft (or denied and fixed) -> ready: books the receivable and sends it for signature.
CREATE OR REPLACE FUNCTION public.vs_fin_prepare_requisition(p_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  q public.vs_fin_requisitions%ROWTYPE;
  a public.vs_fin_awards%ROWTYPE;
  v_problems text[];
  v_entry uuid;
  v_n integer := 2;
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot prepare requisitions' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO q FROM public.vs_fin_requisitions WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Requisition not found' USING ERRCODE = 'no_data_found'; END IF;
  IF q.status <> 'draft' THEN
    RAISE EXCEPTION 'Only a draft can be prepared (this one is %)', q.status USING ERRCODE = 'check_violation';
  END IF;
  v_problems := vs_private.fin_requisition_problems(p_id);
  IF cardinality(v_problems) > 0 THEN
    RAISE EXCEPTION 'Requisition is not ready: %', array_to_string(v_problems, '; ') USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO a FROM public.vs_fin_awards WHERE id = q.award_id;
  INSERT INTO public.vs_fin_journal_entries (entry_date, memo, source_type, source_id, source_ref, entered_by)
  VALUES (q.period_end, format('Requisition %s - %s', q.number, a.name), 'requisition', q.id, q.number, auth.uid())
  RETURNING id INTO v_entry;
  INSERT INTO public.vs_fin_journal_lines (entry_id, line_no, account_id, fund_id, debit_cents, credit_cents, description)
  VALUES (v_entry, 1, (SELECT id FROM public.vs_fin_accounts WHERE code = '1100'), a.fund_id, q.amount_cents + q.tax_cents, 0,
          'Billed to ' || a.funder_name),
         (v_entry, 2, a.revenue_account_id, a.fund_id, 0, q.amount_cents, 'Requisition ' || q.number);
  IF q.tax_cents > 0 THEN
    v_n := 3;
    INSERT INTO public.vs_fin_journal_lines (entry_id, line_no, account_id, fund_id, debit_cents, credit_cents, description)
    VALUES (v_entry, v_n, (SELECT id FROM public.vs_fin_accounts WHERE code = '2120'), a.fund_id, 0, q.tax_cents,
            'Gross receipts tax billed');
  END IF;
  PERFORM public.vs_fin_submit_entry(v_entry);
  UPDATE public.vs_fin_requisitions
    SET status = 'ready', prepared_by = auth.uid(), prepared_at = now(), receivable_entry_id = v_entry
    WHERE id = p_id;
  INSERT INTO public.vs_fin_requisition_events (requisition_id, action, amount_cents, journal_entry_id)
  VALUES (p_id, 'prepared', q.amount_cents + q.tax_cents, v_entry);
  RETURN v_entry;
END $$;

-- The approver signs (never their own): posts the receivable and marks it submitted to the funder.
CREATE OR REPLACE FUNCTION public.vs_fin_sign_requisition(p_id uuid, p_submitted_on date DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  q public.vs_fin_requisitions%ROWTYPE;
  v_status text;
BEGIN
  IF NOT public.vs_fin_has_role('approver') THEN
    RAISE EXCEPTION 'Only an approver can sign requisitions' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO q FROM public.vs_fin_requisitions WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Requisition not found' USING ERRCODE = 'no_data_found'; END IF;
  IF q.status <> 'ready' THEN
    RAISE EXCEPTION 'Only a prepared requisition can be signed (this one is %)', q.status USING ERRCODE = 'check_violation';
  END IF;
  IF q.prepared_by IS NOT DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You cannot sign a requisition you prepared' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT status INTO v_status FROM public.vs_fin_journal_entries WHERE id = q.receivable_entry_id;
  IF v_status = 'pending_approval' THEN
    PERFORM public.vs_fin_approve_entry(q.receivable_entry_id);
  ELSIF v_status IS DISTINCT FROM 'posted' AND NOT q.historical THEN
    RAISE EXCEPTION 'The receivable entry is %; prepare the requisition again', coalesce(v_status, 'missing')
      USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.vs_fin_requisitions
    SET status = 'submitted', signed_by = auth.uid(), signed_at = now(),
        submitted_on = coalesce(p_submitted_on, current_date), attempt = attempt + 1
    WHERE id = p_id;
  INSERT INTO public.vs_fin_requisition_events (requisition_id, action, event_date, attempt)
  VALUES (p_id, 'submitted', coalesce(p_submitted_on, current_date), q.attempt + 1);
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_deny_requisition(p_id uuid, p_reason text, p_denied_on date DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot record denials' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF btrim(coalesce(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Record the funder''s reason for the denial' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.vs_fin_requisitions
    SET status = 'denied', denial_reason = btrim(p_reason), denied_on = coalesce(p_denied_on, current_date), fix_note = NULL
    WHERE id = p_id AND status = 'submitted';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only a submitted requisition can be denied' USING ERRCODE = 'check_violation'; END IF;
  INSERT INTO public.vs_fin_requisition_events (requisition_id, action, event_date, reason)
  VALUES (p_id, 'denied', coalesce(p_denied_on, current_date), btrim(p_reason));
END $$;

-- Denied -> ready again with the fix written down; the approver signs the resubmission.
CREATE OR REPLACE FUNCTION public.vs_fin_resubmit_requisition(p_id uuid, p_fix text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot resubmit requisitions' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF btrim(coalesce(p_fix, '')) = '' THEN
    RAISE EXCEPTION 'Say what was fixed before resubmitting' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.vs_fin_requisitions
    SET status = 'ready', fix_note = btrim(p_fix), prepared_by = auth.uid(), prepared_at = now(),
        signed_by = NULL, signed_at = NULL
    WHERE id = p_id AND status = 'denied';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only a denied requisition can be resubmitted' USING ERRCODE = 'check_violation'; END IF;
  INSERT INTO public.vs_fin_requisition_events (requisition_id, action, reason) VALUES (p_id, 'fixed', btrim(p_fix));
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_withdraw_requisition(p_id uuid, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  q public.vs_fin_requisitions%ROWTYPE;
  e public.vs_fin_journal_entries%ROWTYPE;
  v_rev uuid;
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot withdraw requisitions' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF btrim(coalesce(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Say why the requisition is withdrawn' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO q FROM public.vs_fin_requisitions WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Requisition not found' USING ERRCODE = 'no_data_found'; END IF;
  IF q.status NOT IN ('draft', 'ready', 'denied') THEN
    RAISE EXCEPTION 'Only a draft, prepared or denied requisition can be withdrawn' USING ERRCODE = 'check_violation';
  END IF;
  IF vs_private.fin_requisition_paid(p_id) > 0 THEN
    RAISE EXCEPTION 'Money was received on this requisition; it cannot be withdrawn' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO e FROM public.vs_fin_journal_entries WHERE id = q.receivable_entry_id;
  IF FOUND AND e.status = 'pending_approval' THEN
    IF e.entered_by IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Ask the person who prepared it to withdraw it, or the approver to reject its entry'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    PERFORM public.vs_fin_recall_entry(e.id);
    UPDATE public.vs_fin_requisitions SET receivable_entry_id = NULL WHERE id = p_id;
    DELETE FROM public.vs_fin_journal_entries WHERE id = e.id;
  ELSIF FOUND AND e.status = 'posted' AND e.reversed_by_entry_id IS NULL THEN
    v_rev := public.vs_fin_reverse_entry(e.id, greatest(current_date, e.entry_date), 'Requisition withdrawn: ' || btrim(p_reason));
  END IF;
  UPDATE public.vs_fin_requisitions SET status = 'withdrawn' WHERE id = p_id;
  INSERT INTO public.vs_fin_requisition_events (requisition_id, action, reason, journal_entry_id)
  VALUES (p_id, 'withdrawn', btrim(p_reason), v_rev);
  RETURN v_rev;
END $$;

-- Records a funder deposit against a requisition: codes the bank line (cash /
-- receivable) and sends the entry for approval. Anything paid beyond what is
-- owed goes to 2200 Refundable advances and needs a note.
CREATE OR REPLACE FUNCTION public.vs_fin_record_requisition_payment(p_id uuid, p_txn uuid, p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  q public.vs_fin_requisitions%ROWTYPE;
  a public.vs_fin_awards%ROWTYPE;
  t public.vs_fin_bank_transactions%ROWTYPE;
  v_owed bigint;
  v_apply bigint;
  v_over bigint;
  v_rev bigint;
  v_tax bigint;
  v_lines jsonb := '[]'::jsonb;
  v_entry uuid;
  v_paid bigint;
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot record payments' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO q FROM public.vs_fin_requisitions WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Requisition not found' USING ERRCODE = 'no_data_found'; END IF;
  IF q.status NOT IN ('submitted', 'partially_paid') THEN
    RAISE EXCEPTION 'Only a submitted requisition can be paid (this one is %)', q.status USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO a FROM public.vs_fin_awards WHERE id = q.award_id;
  SELECT * INTO t FROM public.vs_fin_bank_transactions WHERE id = p_txn;
  IF NOT FOUND OR t.amount_cents <= 0 THEN
    RAISE EXCEPTION 'Pick a deposit (money coming in)' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.vs_fin_bank_accounts WHERE id = t.bank_account_id AND ownership = 'organization') THEN
    RAISE EXCEPTION 'The deposit must be in one of our bank accounts' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vs_fin_requisition_payments WHERE bank_transaction_id = p_txn) THEN
    RAISE EXCEPTION 'This deposit is already recorded against a requisition' USING ERRCODE = 'check_violation';
  END IF;
  v_owed := q.amount_cents + q.tax_cents - vs_private.fin_requisition_paid(p_id);
  v_apply := least(t.amount_cents, v_owed);
  v_over := t.amount_cents - v_apply;
  IF v_over > 0 AND btrim(coalesce(p_note, '')) = '' THEN
    RAISE EXCEPTION 'The deposit is % more than is owed; add a note (the extra is held as a refundable advance)',
      vs_private.fin_money(v_over) USING ERRCODE = 'check_violation';
  END IF;
  IF q.receivable_entry_id IS NOT NULL THEN
    v_lines := v_lines || jsonb_build_object('account_id', (SELECT id FROM public.vs_fin_accounts WHERE code = '1100'),
      'fund_id', a.fund_id, 'amount_cents', v_apply, 'description', 'Requisition ' || q.number);
  ELSE
    -- Past requisition whose receivable was never booked: the income is recognized now.
    v_tax := CASE WHEN q.tax_cents = 0 THEN 0 ELSE round(v_apply::numeric * q.tax_cents / (q.amount_cents + q.tax_cents))::bigint END;
    v_rev := v_apply - v_tax;
    v_lines := v_lines || jsonb_build_object('account_id', a.revenue_account_id, 'fund_id', a.fund_id,
      'amount_cents', v_rev, 'description', 'Requisition ' || q.number || ' (past requisition)');
    IF v_tax > 0 THEN
      v_lines := v_lines || jsonb_build_object('account_id', (SELECT id FROM public.vs_fin_accounts WHERE code = '2120'),
        'fund_id', a.fund_id, 'amount_cents', v_tax, 'description', 'Gross receipts tax collected');
    END IF;
  END IF;
  IF v_over > 0 THEN
    v_lines := v_lines || jsonb_build_object('account_id', (SELECT id FROM public.vs_fin_accounts WHERE code = '2200'),
      'fund_id', a.fund_id, 'amount_cents', v_over, 'description', 'Paid beyond requisition ' || q.number || ': ' || btrim(p_note));
  END IF;
  v_entry := public.vs_fin_code_bank_line(p_txn, 'income', format('Payment of requisition %s - %s', q.number, a.name), v_lines);
  PERFORM public.vs_fin_submit_entry(v_entry);
  INSERT INTO public.vs_fin_requisition_payments (requisition_id, amount_cents, paid_on, bank_transaction_id, journal_entry_id, note)
  VALUES (p_id, v_apply, t.posted_on, p_txn, v_entry, nullif(btrim(coalesce(p_note, '')), ''));
  v_paid := vs_private.fin_requisition_paid(p_id);
  UPDATE public.vs_fin_requisitions
    SET status = CASE WHEN v_paid >= q.amount_cents + q.tax_cents THEN 'paid' ELSE 'partially_paid' END
    WHERE id = p_id;
  INSERT INTO public.vs_fin_requisition_events (requisition_id, action, event_date, amount_cents, bank_transaction_id, journal_entry_id, reason)
  VALUES (p_id, 'payment', t.posted_on, t.amount_cents, p_txn, v_entry, nullif(btrim(coalesce(p_note, '')), ''));
  RETURN v_entry;
END $$;

-- ─── Payables: bills ────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payee_id uuid NOT NULL REFERENCES public.vs_fin_payees(id),
  bill_number text,
  bill_date date NOT NULL,
  due_date date,
  description text NOT NULL CHECK (btrim(description) <> ''),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'approved', 'paid', 'void')),
  entered_by uuid DEFAULT auth.uid(),
  payable_entry_id uuid REFERENCES public.vs_fin_journal_entries(id),
  approved_by uuid,
  approved_at timestamptz,
  last_reject_reason text,
  paid_bank_transaction_id uuid UNIQUE REFERENCES public.vs_fin_bank_transactions(id),
  payment_entry_id uuid REFERENCES public.vs_fin_journal_entries(id),
  paid_on date,
  void_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vs_fin_bills_no_self_approval CHECK (approved_by IS NULL OR approved_by IS DISTINCT FROM entered_by),
  CONSTRAINT vs_fin_bills_due CHECK (due_date IS NULL OR due_date >= bill_date),
  CONSTRAINT vs_fin_bills_void_reason CHECK (status <> 'void' OR btrim(coalesce(void_reason, '')) <> '')
);
CREATE UNIQUE INDEX IF NOT EXISTS vs_fin_bills_no_duplicate ON public.vs_fin_bills (payee_id, lower(bill_number))
  WHERE bill_number IS NOT NULL AND status <> 'void';

CREATE TABLE IF NOT EXISTS public.vs_fin_bill_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id uuid NOT NULL REFERENCES public.vs_fin_bills(id) ON DELETE CASCADE,
  line_no integer NOT NULL CHECK (line_no > 0),
  account_id uuid NOT NULL REFERENCES public.vs_fin_accounts(id),
  fund_id uuid NOT NULL REFERENCES public.vs_fin_funds(id),
  budget_line_id uuid REFERENCES public.vs_fin_budget_lines(id),
  functional_class text CHECK (functional_class IN ('program', 'management', 'fundraising')),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  description text,
  UNIQUE (bill_id, line_no)
);

CREATE OR REPLACE FUNCTION vs_private.fin_bill_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Bills are kept for the record; void it instead' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' OR NEW.payable_entry_id IS NOT NULL OR NEW.approved_by IS NOT NULL
       OR NEW.paid_bank_transaction_id IS NOT NULL THEN
      RAISE EXCEPTION 'A new bill starts as a draft' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.entered_by IS DISTINCT FROM OLD.entered_by OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Bill identity cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status IN ('paid', 'void') THEN
    RAISE EXCEPTION 'A % bill cannot change', OLD.status USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status <> 'draft' AND (NEW.payee_id <> OLD.payee_id OR NEW.bill_number IS DISTINCT FROM OLD.bill_number
     OR NEW.bill_date <> OLD.bill_date OR NEW.due_date IS DISTINCT FROM OLD.due_date
     OR NEW.description <> OLD.description OR NEW.amount_cents <> OLD.amount_cents) THEN
    RAISE EXCEPTION 'A submitted bill cannot be edited' USING ERRCODE = 'check_violation';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS vs_fin_bill_guard ON public.vs_fin_bills;
CREATE TRIGGER vs_fin_bill_guard BEFORE INSERT OR UPDATE OR DELETE ON public.vs_fin_bills
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_bill_guard();

CREATE OR REPLACE FUNCTION vs_private.fin_bill_line_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_status text;
BEGIN
  SELECT status INTO v_status FROM public.vs_fin_bills WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.bill_id ELSE NEW.bill_id END;
  IF FOUND AND v_status <> 'draft' THEN
    RAISE EXCEPTION 'Lines of a % bill cannot change', v_status USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
DROP TRIGGER IF EXISTS vs_fin_bill_line_guard ON public.vs_fin_bill_lines;
CREATE TRIGGER vs_fin_bill_line_guard BEFORE INSERT OR UPDATE OR DELETE ON public.vs_fin_bill_lines
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_bill_line_guard();

-- Draft -> waiting for approval: books the payable (cost / 2000 Accounts payable, per fund).
CREATE OR REPLACE FUNCTION public.vs_fin_submit_bill(p_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  b public.vs_fin_bills%ROWTYPE;
  v_sum bigint;
  v_entry uuid;
  v_n integer := 0;
  r record;
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot submit bills' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO b FROM public.vs_fin_bills WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bill not found' USING ERRCODE = 'no_data_found'; END IF;
  IF b.status <> 'draft' THEN RAISE EXCEPTION 'Only a draft bill can be submitted' USING ERRCODE = 'check_violation'; END IF;
  IF b.entered_by IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Only the person who entered a bill can submit it' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT coalesce(sum(amount_cents), 0) INTO v_sum FROM public.vs_fin_bill_lines WHERE bill_id = p_id;
  IF v_sum <> b.amount_cents THEN
    RAISE EXCEPTION 'Bill lines add up to % but the bill is %', vs_private.fin_money(v_sum), vs_private.fin_money(b.amount_cents)
      USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.vs_fin_journal_entries (entry_date, memo, source_type, source_id, source_ref, entered_by)
  VALUES (b.bill_date, 'Bill: ' || b.description, 'bill', b.id, b.bill_number, auth.uid()) RETURNING id INTO v_entry;
  FOR r IN SELECT * FROM public.vs_fin_bill_lines WHERE bill_id = p_id ORDER BY line_no LOOP
    v_n := v_n + 1;
    INSERT INTO public.vs_fin_journal_lines (entry_id, line_no, account_id, fund_id, debit_cents, credit_cents,
      functional_class, payee_id, budget_line_id, description)
    VALUES (v_entry, v_n, r.account_id, r.fund_id, r.amount_cents, 0, r.functional_class, b.payee_id, r.budget_line_id, r.description);
  END LOOP;
  FOR r IN SELECT fund_id, sum(amount_cents) AS amt FROM public.vs_fin_bill_lines WHERE bill_id = p_id GROUP BY fund_id LOOP
    v_n := v_n + 1;
    INSERT INTO public.vs_fin_journal_lines (entry_id, line_no, account_id, fund_id, debit_cents, credit_cents, payee_id, description)
    VALUES (v_entry, v_n, (SELECT id FROM public.vs_fin_accounts WHERE code = '2000'), r.fund_id, 0, r.amt, b.payee_id, 'Owed to payee');
  END LOOP;
  PERFORM public.vs_fin_submit_entry(v_entry);
  UPDATE public.vs_fin_bills SET status = 'pending_approval', payable_entry_id = v_entry WHERE id = p_id;
  RETURN v_entry;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_approve_bill(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE b public.vs_fin_bills%ROWTYPE;
BEGIN
  IF NOT public.vs_fin_has_role('approver') THEN
    RAISE EXCEPTION 'Only an approver can approve bills' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO b FROM public.vs_fin_bills WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bill not found' USING ERRCODE = 'no_data_found'; END IF;
  IF b.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'Only a bill waiting for approval can be approved' USING ERRCODE = 'check_violation';
  END IF;
  IF b.entered_by IS NOT DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You cannot approve a bill you entered' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM public.vs_fin_approve_entry(b.payable_entry_id);
  UPDATE public.vs_fin_bills SET status = 'approved', approved_by = auth.uid(), approved_at = now() WHERE id = p_id;
END $$;

-- Rejected bills go back to their author as drafts, with the reason.
CREATE OR REPLACE FUNCTION public.vs_fin_reject_bill(p_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE b public.vs_fin_bills%ROWTYPE;
BEGIN
  IF NOT public.vs_fin_has_role('approver') THEN
    RAISE EXCEPTION 'Only an approver can reject bills' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO b FROM public.vs_fin_bills WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR b.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'Only a bill waiting for approval can be rejected' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM public.vs_fin_reject_entry(b.payable_entry_id, p_reason);
  UPDATE public.vs_fin_bills SET status = 'draft', payable_entry_id = NULL, last_reject_reason = btrim(p_reason) WHERE id = p_id;
END $$;

-- Pays an approved bill with a bank outflow of the same amount (cash / AP).
CREATE OR REPLACE FUNCTION public.vs_fin_pay_bill(p_id uuid, p_txn uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  b public.vs_fin_bills%ROWTYPE;
  t public.vs_fin_bank_transactions%ROWTYPE;
  v_lines jsonb;
  v_entry uuid;
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot pay bills' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO b FROM public.vs_fin_bills WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bill not found' USING ERRCODE = 'no_data_found'; END IF;
  IF b.status <> 'approved' THEN
    RAISE EXCEPTION 'Only an approved bill can be paid (this one is %)', b.status USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO t FROM public.vs_fin_bank_transactions WHERE id = p_txn;
  IF NOT FOUND OR t.amount_cents <> -b.amount_cents THEN
    RAISE EXCEPTION 'Pick the bank payment of exactly %', vs_private.fin_money(b.amount_cents) USING ERRCODE = 'check_violation';
  END IF;
  SELECT jsonb_agg(jsonb_build_object('account_id', (SELECT id FROM public.vs_fin_accounts WHERE code = '2000'),
      'fund_id', x.fund_id, 'amount_cents', x.amt, 'payee_id', b.payee_id, 'description', 'Bill paid'))
    INTO v_lines
    FROM (SELECT fund_id, sum(amount_cents) AS amt FROM public.vs_fin_bill_lines WHERE bill_id = p_id GROUP BY fund_id) x;
  v_entry := public.vs_fin_code_bank_line(p_txn, 'expense', 'Payment: ' || b.description, v_lines);
  PERFORM public.vs_fin_submit_entry(v_entry);
  UPDATE public.vs_fin_bills SET status = 'paid', paid_bank_transaction_id = p_txn, payment_entry_id = v_entry,
    paid_on = t.posted_on WHERE id = p_id;
  RETURN v_entry;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_void_bill(p_id uuid, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  b public.vs_fin_bills%ROWTYPE;
  v_rev uuid;
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot void bills' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF btrim(coalesce(p_reason, '')) = '' THEN RAISE EXCEPTION 'Say why the bill is void' USING ERRCODE = 'check_violation'; END IF;
  SELECT * INTO b FROM public.vs_fin_bills WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bill not found' USING ERRCODE = 'no_data_found'; END IF;
  IF b.status NOT IN ('draft', 'approved') THEN
    RAISE EXCEPTION 'Only a draft or an approved, unpaid bill can be voided' USING ERRCODE = 'check_violation';
  END IF;
  IF b.status = 'approved' THEN
    v_rev := public.vs_fin_reverse_entry(b.payable_entry_id, greatest(current_date, b.bill_date), 'Bill voided: ' || btrim(p_reason));
  END IF;
  UPDATE public.vs_fin_bills SET status = 'void', void_reason = btrim(p_reason) WHERE id = p_id;
  RETURN v_rev;
END $$;

-- Support documents can hang off a bill or a requisition.
ALTER TABLE public.vs_fin_documents ADD COLUMN IF NOT EXISTS bill_id uuid REFERENCES public.vs_fin_bills(id);
ALTER TABLE public.vs_fin_documents ADD COLUMN IF NOT EXISTS requisition_id uuid REFERENCES public.vs_fin_requisitions(id);
CREATE INDEX IF NOT EXISTS vs_fin_documents_bill_idx ON public.vs_fin_documents (bill_id);
CREATE INDEX IF NOT EXISTS vs_fin_documents_req_idx ON public.vs_fin_documents (requisition_id);
ALTER TABLE public.vs_fin_documents DROP CONSTRAINT IF EXISTS vs_fin_documents_has_owner;
ALTER TABLE public.vs_fin_documents ADD CONSTRAINT vs_fin_documents_has_owner CHECK (
  payee_id IS NOT NULL OR check_id IS NOT NULL OR journal_entry_id IS NOT NULL OR bank_transaction_id IS NOT NULL
  OR personal_transfer_id IS NOT NULL OR bill_id IS NOT NULL OR requisition_id IS NOT NULL);

-- Outflow support (replaces the Phase 2 version): a paid bill's payee and documents count too.
CREATE OR REPLACE FUNCTION vs_private.fin_outflow_support(p_txn uuid,
  OUT cleared boolean, OUT needs_support boolean, OUT has_payee boolean, OUT has_receipt boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_amount bigint;
  v_entry uuid;
  v_cat text;
BEGIN
  SELECT amount_cents INTO v_amount FROM public.vs_fin_bank_transactions WHERE id = p_txn;
  v_entry := vs_private.fin_cleared_entry(p_txn);
  cleared := v_entry IS NOT NULL;
  SELECT m.bank_category INTO v_cat FROM public.vs_fin_bank_matches m WHERE m.bank_transaction_id = p_txn AND m.active;
  needs_support := v_amount < 0 AND coalesce(v_cat, 'expense') IN ('expense', 'other');
  has_payee := EXISTS (SELECT 1 FROM public.vs_fin_journal_lines l WHERE l.entry_id = v_entry AND l.payee_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM public.vs_fin_checks c WHERE c.bank_transaction_id = p_txn AND c.payee_id IS NOT NULL);
  has_receipt := EXISTS (
      SELECT 1 FROM public.vs_fin_documents d
      WHERE d.doc_type IN ('receipt', 'invoice', 'payment_agreement', 'lease') AND d.status <> 'rejected'
        AND (d.journal_entry_id = v_entry OR d.bank_transaction_id = p_txn
             OR d.check_id IN (SELECT c.id FROM public.vs_fin_checks c WHERE c.bank_transaction_id = p_txn)
             OR d.bill_id IN (SELECT x.id FROM public.vs_fin_bills x WHERE x.paid_bank_transaction_id = p_txn)))
    OR EXISTS (
      SELECT 1 FROM public.vs_fin_documents d
      WHERE d.doc_type IN ('lease', 'payment_agreement') AND d.status IN ('on_file', 'approved')
        AND d.payee_id IN (
          SELECT l.payee_id FROM public.vs_fin_journal_lines l WHERE l.entry_id = v_entry AND l.payee_id IS NOT NULL
          UNION SELECT c.payee_id FROM public.vs_fin_checks c WHERE c.bank_transaction_id = p_txn AND c.payee_id IS NOT NULL));
END $$;

-- ─── Payroll and shared-cost allocation ─────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_allocation_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9][a-z0-9-]*$'),
  name text NOT NULL CHECK (btrim(name) <> ''),
  basis text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'retired')),
  approved_by uuid,
  approved_at timestamptz,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vs_fin_alloc_approved CHECK (status = 'draft' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)),
  CONSTRAINT vs_fin_alloc_no_self CHECK (approved_by IS NULL OR approved_by IS DISTINCT FROM created_by)
);
CREATE TABLE IF NOT EXISTS public.vs_fin_allocation_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES public.vs_fin_allocation_plans(id),
  fund_id uuid NOT NULL REFERENCES public.vs_fin_funds(id),
  budget_line_id uuid REFERENCES public.vs_fin_budget_lines(id),
  percent numeric(7,4) NOT NULL CHECK (percent > 0 AND percent <= 100),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plan_id, fund_id, budget_line_id)
);

CREATE OR REPLACE FUNCTION vs_private.fin_alloc_share_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_status text;
BEGIN
  SELECT status INTO v_status FROM public.vs_fin_allocation_plans
    WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.plan_id ELSE NEW.plan_id END;
  IF v_status <> 'draft' THEN
    RAISE EXCEPTION 'Shares of an % plan cannot change; make a new plan', v_status USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.budget_line_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.vs_fin_budget_lines bl JOIN public.vs_fin_awards a ON a.id = bl.award_id
      WHERE bl.id = NEW.budget_line_id AND a.fund_id = NEW.fund_id) THEN
    RAISE EXCEPTION 'The budget line must belong to the award of that fund' USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
DROP TRIGGER IF EXISTS vs_fin_alloc_share_guard ON public.vs_fin_allocation_shares;
CREATE TRIGGER vs_fin_alloc_share_guard BEFORE INSERT OR UPDATE OR DELETE ON public.vs_fin_allocation_shares
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_alloc_share_guard();

CREATE OR REPLACE FUNCTION vs_private.fin_alloc_plan_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Allocation plans are kept; retire it instead' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status <> 'draft' AND (NEW.code <> OLD.code OR NEW.name <> OLD.name OR NEW.basis IS DISTINCT FROM OLD.basis
     OR NEW.created_by IS DISTINCT FROM OLD.created_by) THEN
    RAISE EXCEPTION 'An approved plan cannot be edited' USING ERRCODE = 'check_violation';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS vs_fin_alloc_plan_guard ON public.vs_fin_allocation_plans;
CREATE TRIGGER vs_fin_alloc_plan_guard BEFORE UPDATE OR DELETE ON public.vs_fin_allocation_plans
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_alloc_plan_guard();

CREATE OR REPLACE FUNCTION public.vs_fin_approve_allocation_plan(p_plan uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  p public.vs_fin_allocation_plans%ROWTYPE;
  v_sum numeric;
BEGIN
  IF NOT public.vs_fin_has_role('approver') THEN
    RAISE EXCEPTION 'Only an approver can approve an allocation plan' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO p FROM public.vs_fin_allocation_plans WHERE id = p_plan FOR UPDATE;
  IF NOT FOUND OR p.status <> 'draft' THEN
    RAISE EXCEPTION 'Only a draft plan can be approved' USING ERRCODE = 'check_violation';
  END IF;
  IF p.created_by IS NOT DISTINCT FROM auth.uid() OR EXISTS (
      SELECT 1 FROM public.vs_fin_allocation_shares WHERE plan_id = p_plan AND created_by = auth.uid()) THEN
    RAISE EXCEPTION 'You cannot approve a plan you wrote' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT coalesce(sum(percent), 0) INTO v_sum FROM public.vs_fin_allocation_shares WHERE plan_id = p_plan;
  IF v_sum <> 100 THEN
    RAISE EXCEPTION 'Shares add up to % percent, not 100 percent', v_sum USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.vs_fin_allocation_plans SET status = 'approved', approved_by = auth.uid(), approved_at = now() WHERE id = p_plan;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_retire_allocation_plan(p_plan uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT (public.vs_fin_has_role('approver') OR public.vs_fin_can_setup()) THEN
    RAISE EXCEPTION 'Your finance role cannot retire allocation plans' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE public.vs_fin_allocation_plans SET status = 'retired' WHERE id = p_plan AND status = 'approved';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only an approved plan can be retired' USING ERRCODE = 'check_violation'; END IF;
END $$;

-- Moves a cost already booked in one fund to the plan's funds and budget lines.
-- Each receiving fund owes the paying fund (2170 / 1170), so every fund balances.
CREATE OR REPLACE FUNCTION public.vs_fin_draft_allocation(p_plan uuid, p_entry_date date, p_account uuid,
  p_amount_cents bigint, p_from_fund uuid, p_class text, p_memo text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  p public.vs_fin_allocation_plans%ROWTYPE;
  v_entry uuid;
  v_n integer := 0;
  v_left bigint := p_amount_cents;
  v_moved bigint := 0;
  v_amt bigint;
  v_count integer;
  v_i integer := 0;
  r record;
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot draft allocations' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO p FROM public.vs_fin_allocation_plans WHERE id = p_plan;
  IF NOT FOUND OR p.status <> 'approved' THEN
    RAISE EXCEPTION 'Only an approved allocation plan can be used' USING ERRCODE = 'check_violation';
  END IF;
  IF coalesce(p_amount_cents, 0) <= 0 THEN RAISE EXCEPTION 'The amount must be above zero' USING ERRCODE = 'check_violation'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.vs_fin_accounts WHERE id = p_account AND account_type = 'expense') THEN
    RAISE EXCEPTION 'Allocate an expense account' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.vs_fin_journal_entries (entry_date, memo, source_type, source_id, source_ref, entered_by)
  VALUES (p_entry_date, coalesce(nullif(btrim(coalesce(p_memo, '')), ''), 'Allocation: ' || p.name), 'allocation', p.id, p.code, auth.uid())
  RETURNING id INTO v_entry;
  SELECT count(*) INTO v_count FROM public.vs_fin_allocation_shares WHERE plan_id = p_plan;
  FOR r IN SELECT * FROM public.vs_fin_allocation_shares WHERE plan_id = p_plan ORDER BY percent, id LOOP
    v_i := v_i + 1;
    -- The last share takes the rounding so the parts add up exactly.
    v_amt := CASE WHEN v_i = v_count THEN v_left ELSE round(p_amount_cents * r.percent / 100)::bigint END;
    v_left := v_left - v_amt;
    CONTINUE WHEN r.fund_id = p_from_fund OR v_amt = 0;
    v_moved := v_moved + v_amt;
    INSERT INTO public.vs_fin_journal_lines (entry_id, line_no, account_id, fund_id, debit_cents, credit_cents, functional_class, budget_line_id, description)
    VALUES (v_entry, v_n + 1, p_account, r.fund_id, v_amt, 0, p_class, r.budget_line_id, r.percent || '% share'),
           (v_entry, v_n + 2, (SELECT id FROM public.vs_fin_accounts WHERE code = '2170'), r.fund_id, 0, v_amt, NULL, NULL, 'Owed to the paying fund');
    v_n := v_n + 2;
  END LOOP;
  IF v_moved = 0 THEN RAISE EXCEPTION 'Nothing to move: every share is in the paying fund' USING ERRCODE = 'check_violation'; END IF;
  INSERT INTO public.vs_fin_journal_lines (entry_id, line_no, account_id, fund_id, debit_cents, credit_cents, functional_class, description)
  VALUES (v_entry, v_n + 1, (SELECT id FROM public.vs_fin_accounts WHERE code = '1170'), p_from_fund, v_moved, 0, NULL, 'Owed by grant funds'),
         (v_entry, v_n + 2, p_account, p_from_fund, 0, v_moved, p_class, 'Moved to grant funds');
  RETURN v_entry;
END $$;

-- ─── Release from restriction ───────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.vs_fin_draft_release(p_fund uuid, p_through date)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  f public.vs_fin_funds%ROWTYPE;
  v_amt bigint;
  v_entry uuid;
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot draft releases' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO f FROM public.vs_fin_funds WHERE id = p_fund;
  IF NOT FOUND OR f.restriction <> 'with_donor_restrictions' THEN
    RAISE EXCEPTION 'Only a restricted fund is released from restriction' USING ERRCODE = 'check_violation';
  END IF;
  v_amt := vs_private.fin_unreleased_costs(p_fund, p_through);
  IF v_amt <= 0 THEN
    RAISE EXCEPTION 'No posted costs through % are waiting to be released', p_through USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.vs_fin_journal_entries (entry_date, memo, source_type, source_id, entered_by)
  VALUES (p_through, 'Release from restriction: ' || f.name || ' (allowable costs posted through ' || p_through || ')',
          'release', p_fund, auth.uid())
  RETURNING id INTO v_entry;
  INSERT INTO public.vs_fin_journal_lines (entry_id, line_no, account_id, fund_id, debit_cents, credit_cents, description)
  VALUES (v_entry, 1, (SELECT id FROM public.vs_fin_accounts WHERE code = '3100'), p_fund, v_amt, 0, 'Restriction met by costs'),
         (v_entry, 2, (SELECT id FROM public.vs_fin_accounts WHERE code = '3000'), p_fund, 0, v_amt, 'Released');
  RETURN v_entry;
END $$;

-- ─── Budget vs actual and award summaries ───────────────────────────────────

CREATE OR REPLACE FUNCTION public.vs_fin_budget_vs_actual(p_award uuid)
RETURNS TABLE (budget_line_id uuid, line_code text, name text, category text, is_confirmed boolean,
               budget_cents bigint, actual_cents bigint, pending_cents bigint, remaining_cents bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.vs_fin_can_read() THEN
    RAISE EXCEPTION 'No finance access' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT u.c1, u.c2, u.c3, u.c4, u.c5, u.c6, u.c7, u.c8, u.c9 FROM (
  WITH lines AS (
    SELECT l.budget_line_id AS bl, l.fund_id, e.status, (l.debit_cents - l.credit_cents) AS net,
      (a.account_type = 'expense' OR a.subtype = 'fixed_asset') AS is_cost
    FROM public.vs_fin_journal_lines l
    JOIN public.vs_fin_journal_entries e ON e.id = l.entry_id AND e.status IN ('posted', 'pending_approval')
    JOIN public.vs_fin_accounts a ON a.id = l.account_id
    WHERE l.fund_id = (SELECT fund_id FROM public.vs_fin_awards WHERE id = p_award)
  )
  SELECT bl.id, bl.line_code, bl.name, bl.category, bl.is_confirmed, bl.amount_cents,
    coalesce((SELECT sum(x.net) FROM lines x WHERE x.bl = bl.id AND x.status = 'posted'), 0)::bigint,
    coalesce((SELECT sum(x.net) FROM lines x WHERE x.bl = bl.id AND x.status = 'pending_approval'), 0)::bigint,
    (bl.amount_cents - coalesce((SELECT sum(x.net) FROM lines x WHERE x.bl = bl.id AND x.status = 'posted'), 0))::bigint,
    bl.sort_order, bl.line_code
  FROM public.vs_fin_budget_lines bl WHERE bl.award_id = p_award
  UNION ALL
  SELECT NULL::uuid, 'unbudgeted', 'Costs with no budget line', 'none', true, 0::bigint,
    coalesce((SELECT sum(x.net) FROM lines x WHERE x.bl IS NULL AND x.is_cost AND x.status = 'posted'), 0)::bigint,
    coalesce((SELECT sum(x.net) FROM lines x WHERE x.bl IS NULL AND x.is_cost AND x.status = 'pending_approval'), 0)::bigint,
    (0 - coalesce((SELECT sum(x.net) FROM lines x WHERE x.bl IS NULL AND x.is_cost AND x.status = 'posted'), 0))::bigint,
    2147483647, 'zzz'
  ) AS u(c1, c2, c3, c4, c5, c6, c7, c8, c9, so, lc)
  ORDER BY u.so, u.lc;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_award_summary()
RETURNS TABLE (award_id uuid, code text, name text, funder_name text, fund_id uuid, fund_restriction text, status text,
               budget_status text, award_amount_cents bigint, budget_total_cents bigint, spent_cents bigint,
               requested_cents bigint, received_cents bigint, receivable_cents bigint, denied_count integer,
               period_start date, period_end date, amount_confirmed boolean, unconfirmed_notes text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.vs_fin_can_read() THEN
    RAISE EXCEPTION 'No finance access' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT a.id, a.code, a.name, a.funder_name, a.fund_id, f.restriction, a.status, a.budget_status, a.award_amount_cents,
    coalesce((SELECT sum(bl.amount_cents) FROM public.vs_fin_budget_lines bl WHERE bl.award_id = a.id), 0)::bigint,
    coalesce((SELECT sum(l.debit_cents - l.credit_cents) FROM public.vs_fin_journal_lines l
      JOIN public.vs_fin_journal_entries e ON e.id = l.entry_id AND e.status = 'posted'
      JOIN public.vs_fin_accounts x ON x.id = l.account_id AND (x.account_type = 'expense' OR x.subtype = 'fixed_asset')
      WHERE l.fund_id = a.fund_id), 0)::bigint,
    coalesce((SELECT sum(q.amount_cents) FROM public.vs_fin_requisitions q WHERE q.award_id = a.id AND q.status <> 'withdrawn'), 0)::bigint,
    coalesce((SELECT sum(vs_private.fin_requisition_paid(q.id)) FROM public.vs_fin_requisitions q WHERE q.award_id = a.id), 0)::bigint,
    coalesce((SELECT sum(l.debit_cents - l.credit_cents) FROM public.vs_fin_journal_lines l
      JOIN public.vs_fin_journal_entries e ON e.id = l.entry_id AND e.status = 'posted'
      JOIN public.vs_fin_accounts x ON x.id = l.account_id AND x.code = '1100'
      WHERE l.fund_id = a.fund_id), 0)::bigint,
    (SELECT count(*)::integer FROM public.vs_fin_requisitions q WHERE q.award_id = a.id AND q.status = 'denied'),
    a.period_start, a.period_end, a.amount_confirmed, a.unconfirmed_notes
  FROM public.vs_fin_awards a JOIN public.vs_fin_funds f ON f.id = a.fund_id
  ORDER BY a.status, a.name;
END $$;

-- ─── Close lock (replaces the Phase 2 version: adds grant costs with no budget line) ─

CREATE OR REPLACE FUNCTION vs_private.fin_close_blockers(p_month date)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_month date := date_trunc('month', p_month)::date;
  v_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v text[] := ARRAY[]::text[];
  v_n integer;
  v_amt bigint;
  v_all bigint;
  r record;
BEGIN
  SELECT count(*) INTO v_n FROM public.vs_fin_journal_entries
    WHERE date_trunc('month', entry_date)::date = v_month AND status IN ('draft', 'pending_approval');
  IF v_n > 0 THEN
    v := v || format('%s has %s draft or unapproved entries; post, reject or delete them first', to_char(v_month, 'YYYY-MM'), v_n);
  END IF;

  FOR r IN
    SELECT b.id, b.display_name FROM public.vs_fin_bank_accounts b
    WHERE b.ownership = 'organization' AND (
      EXISTS (SELECT 1 FROM public.vs_fin_bank_transactions t WHERE t.bank_account_id = b.id
              AND t.posted_on BETWEEN v_month AND v_end)
      OR EXISTS (SELECT 1 FROM public.vs_fin_bank_statements s WHERE s.bank_account_id = b.id AND s.period_month = v_month))
      AND NOT EXISTS (SELECT 1 FROM public.vs_fin_reconciliations x WHERE x.bank_account_id = b.id
                      AND x.period_month = v_month AND x.status = 'signed_off')
    ORDER BY b.display_name
  LOOP
    v := v || format('%s: the %s reconciliation is not signed off', r.display_name, to_char(v_month, 'YYYY-MM'));
  END LOOP;

  SELECT count(*), coalesce(sum(t.amount_cents), 0) INTO v_n, v_amt
    FROM public.vs_fin_bank_transactions t JOIN public.vs_fin_bank_accounts b ON b.id = t.bank_account_id
    WHERE b.ownership = 'organization' AND t.posted_on BETWEEN v_month AND v_end
      AND vs_private.fin_cleared_entry(t.id) IS NULL;
  IF v_n > 0 THEN
    v := v || format('%s bank line(s) (net %s) are not coded to a posted entry', v_n, vs_private.fin_money(v_amt));
  END IF;

  SELECT count(*), coalesce(sum(-t.amount_cents), 0) INTO v_n, v_amt
    FROM public.vs_fin_bank_transactions t JOIN public.vs_fin_bank_accounts b ON b.id = t.bank_account_id
    CROSS JOIN LATERAL vs_private.fin_outflow_support(t.id) s
    WHERE b.ownership = 'organization' AND t.amount_cents < 0 AND t.posted_on BETWEEN v_month AND v_end
      AND (NOT s.cleared OR (s.needs_support AND NOT (s.has_payee AND s.has_receipt)));
  IF v_n > 0 THEN
    SELECT coalesce(sum(-t.amount_cents), 0) INTO v_all
      FROM public.vs_fin_bank_transactions t JOIN public.vs_fin_bank_accounts b ON b.id = t.bank_account_id
      WHERE b.ownership = 'organization' AND t.amount_cents < 0 AND t.posted_on BETWEEN v_month AND v_end;
    v := v || format('%s outflow(s) totaling %s (%s%% of the month''s outflows) lack a payee, a receipt or a coded account and fund',
      v_n, vs_private.fin_money(v_amt), round(100.0 * v_amt / nullif(v_all, 0)));
  END IF;

  FOR r IN
    SELECT a.code, a.name, sum(l.debit_cents - l.credit_cents)::bigint AS bal
    FROM public.vs_fin_journal_lines l JOIN public.vs_fin_journal_entries e ON e.id = l.entry_id AND e.status = 'posted'
    JOIN public.vs_fin_accounts a ON a.id = l.account_id AND a.code IN ('1190', '2900')
    WHERE e.entry_date <= v_end GROUP BY a.code, a.name HAVING sum(l.debit_cents - l.credit_cents) <> 0
  LOOP
    IF r.code = '1190' THEN
      v := v || format('%s is held in 1190 Transfer - destination unknown; name the receiving account and move it',
        vs_private.fin_money(r.bal));
    ELSE
      v := v || format('%s is held in 2900 Suspense; code it to the right account and fund', vs_private.fin_money(-r.bal));
    END IF;
  END LOOP;

  SELECT count(*) INTO v_n FROM public.vs_fin_personal_transfers pt
    JOIN public.vs_fin_bank_transactions t ON t.id = pt.bank_transaction_id
    WHERE t.posted_on BETWEEN v_month AND v_end AND cardinality(vs_private.fin_personal_transfer_problems(pt.id)) > 0;
  IF v_n > 0 THEN
    v := v || format('%s personal-account transfer(s) need classification, support or coding', v_n);
  END IF;

  -- Grant control: every cost posted to an award's fund this month carries a budget line.
  SELECT count(*), coalesce(sum(l.debit_cents - l.credit_cents), 0) INTO v_n, v_amt
    FROM public.vs_fin_journal_lines l
    JOIN public.vs_fin_journal_entries e ON e.id = l.entry_id AND e.status = 'posted' AND e.source_type <> 'reversal'
      AND e.reversed_by_entry_id IS NULL
    JOIN public.vs_fin_accounts a ON a.id = l.account_id AND (a.account_type = 'expense' OR a.subtype = 'fixed_asset')
    JOIN public.vs_fin_awards aw ON aw.fund_id = l.fund_id
    WHERE e.entry_date BETWEEN v_month AND v_end AND l.budget_line_id IS NULL;
  IF v_n > 0 THEN
    v := v || format('%s grant cost line(s) totaling %s have no budget line; reverse and re-enter them with one',
      v_n, vs_private.fin_money(v_amt));
  END IF;
  RETURN v;
END $$;

-- ─── Privileges, row-level security, audit ──────────────────────────────────

REVOKE ALL ON FUNCTION vs_private.fin_award_guard(), vs_private.fin_budget_line_guard(),
  vs_private.fin_unreleased_costs(uuid, date, uuid), vs_private.fin_requisition_guard(),
  vs_private.fin_requisition_paid(uuid), vs_private.fin_requisition_problems(uuid), vs_private.fin_bill_guard(),
  vs_private.fin_bill_line_guard(), vs_private.fin_alloc_share_guard(), vs_private.fin_alloc_plan_guard() FROM PUBLIC;

REVOKE ALL ON FUNCTION public.vs_fin_approve_budget(uuid), public.vs_fin_reopen_budget(uuid, text),
  public.vs_fin_requisition_problems(uuid), public.vs_fin_prepare_requisition(uuid),
  public.vs_fin_sign_requisition(uuid, date), public.vs_fin_deny_requisition(uuid, text, date),
  public.vs_fin_resubmit_requisition(uuid, text), public.vs_fin_withdraw_requisition(uuid, text),
  public.vs_fin_record_requisition_payment(uuid, uuid, text), public.vs_fin_submit_bill(uuid),
  public.vs_fin_approve_bill(uuid), public.vs_fin_reject_bill(uuid, text), public.vs_fin_pay_bill(uuid, uuid),
  public.vs_fin_void_bill(uuid, text), public.vs_fin_approve_allocation_plan(uuid), public.vs_fin_retire_allocation_plan(uuid),
  public.vs_fin_draft_allocation(uuid, date, uuid, bigint, uuid, text, text), public.vs_fin_draft_release(uuid, date),
  public.vs_fin_budget_vs_actual(uuid), public.vs_fin_award_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vs_fin_approve_budget(uuid), public.vs_fin_reopen_budget(uuid, text),
  public.vs_fin_requisition_problems(uuid), public.vs_fin_prepare_requisition(uuid),
  public.vs_fin_sign_requisition(uuid, date), public.vs_fin_deny_requisition(uuid, text, date),
  public.vs_fin_resubmit_requisition(uuid, text), public.vs_fin_withdraw_requisition(uuid, text),
  public.vs_fin_record_requisition_payment(uuid, uuid, text), public.vs_fin_submit_bill(uuid),
  public.vs_fin_approve_bill(uuid), public.vs_fin_reject_bill(uuid, text), public.vs_fin_pay_bill(uuid, uuid),
  public.vs_fin_void_bill(uuid, text), public.vs_fin_approve_allocation_plan(uuid), public.vs_fin_retire_allocation_plan(uuid),
  public.vs_fin_draft_allocation(uuid, date, uuid, bigint, uuid, text, text), public.vs_fin_draft_release(uuid, date),
  public.vs_fin_budget_vs_actual(uuid), public.vs_fin_award_summary() TO authenticated, service_role;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['vs_fin_awards', 'vs_fin_award_events', 'vs_fin_budget_lines', 'vs_fin_requisitions',
    'vs_fin_requisition_events', 'vs_fin_requisition_payments', 'vs_fin_bills', 'vs_fin_bill_lines',
    'vs_fin_allocation_plans', 'vs_fin_allocation_shares']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS vs_fin_read ON public.%I', t);
    EXECUTE format('CREATE POLICY vs_fin_read ON public.%I FOR SELECT TO authenticated USING (public.vs_fin_can_read())', t);
    EXECUTE format('DROP TRIGGER IF EXISTS vs_audit ON public.%I', t);
    EXECUTE format('CREATE TRIGGER vs_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION vs_private.audit_row_change()', t);
  END LOOP;
END $$;

-- Awards: the bookkeeper or finance admin sets them up; budget approval only through the functions.
GRANT INSERT (code, name, funder_name, fund_id, grant_id, award_kind, payment_basis, is_federal, assistance_listing,
  external_ref, po_number, award_amount_cents, amount_confirmed, period_start, period_end, period_confirmed,
  revenue_account_id, tax_rate, status, unconfirmed_notes, notes) ON public.vs_fin_awards TO authenticated;
GRANT UPDATE (code, name, funder_name, fund_id, grant_id, award_kind, payment_basis, is_federal, assistance_listing,
  external_ref, po_number, award_amount_cents, amount_confirmed, period_start, period_end, period_confirmed,
  revenue_account_id, tax_rate, status, unconfirmed_notes, notes) ON public.vs_fin_awards TO authenticated;
DROP POLICY IF EXISTS vs_fin_setup_insert ON public.vs_fin_awards;
CREATE POLICY vs_fin_setup_insert ON public.vs_fin_awards FOR INSERT TO authenticated
  WITH CHECK (public.vs_fin_can_setup() AND budget_status = 'draft');
DROP POLICY IF EXISTS vs_fin_setup_update ON public.vs_fin_awards;
CREATE POLICY vs_fin_setup_update ON public.vs_fin_awards FOR UPDATE TO authenticated
  USING (public.vs_fin_can_setup()) WITH CHECK (public.vs_fin_can_setup());

GRANT INSERT (award_id, line_code, name, category, amount_cents, default_account_id, functional_class, basis, is_confirmed, sort_order),
  UPDATE (line_code, name, category, amount_cents, default_account_id, functional_class, basis, is_confirmed, sort_order),
  DELETE ON public.vs_fin_budget_lines TO authenticated;
DROP POLICY IF EXISTS vs_fin_setup_write ON public.vs_fin_budget_lines;
CREATE POLICY vs_fin_setup_write ON public.vs_fin_budget_lines FOR ALL TO authenticated
  USING (public.vs_fin_can_setup()) WITH CHECK (public.vs_fin_can_setup());

-- Requisitions: anyone who enters can draft; everything after draft goes through the functions.
GRANT INSERT (award_id, number, period_start, period_end, amount_cents, tax_cents, source_note),
  UPDATE (number, period_start, period_end, amount_cents, tax_cents, source_note) ON public.vs_fin_requisitions TO authenticated;
DROP POLICY IF EXISTS vs_fin_insert ON public.vs_fin_requisitions;
CREATE POLICY vs_fin_insert ON public.vs_fin_requisitions FOR INSERT TO authenticated
  WITH CHECK (public.vs_fin_can_enter() AND status = 'draft' AND NOT historical);
DROP POLICY IF EXISTS vs_fin_update ON public.vs_fin_requisitions;
CREATE POLICY vs_fin_update ON public.vs_fin_requisitions FOR UPDATE TO authenticated
  USING (public.vs_fin_can_enter() AND status = 'draft') WITH CHECK (public.vs_fin_can_enter() AND status = 'draft');

-- Bills: the person who enters a draft edits it; status moves only through the functions.
GRANT INSERT (payee_id, bill_number, bill_date, due_date, description, amount_cents),
  UPDATE (payee_id, bill_number, bill_date, due_date, description, amount_cents) ON public.vs_fin_bills TO authenticated;
DROP POLICY IF EXISTS vs_fin_insert ON public.vs_fin_bills;
CREATE POLICY vs_fin_insert ON public.vs_fin_bills FOR INSERT TO authenticated
  WITH CHECK (public.vs_fin_can_enter() AND entered_by = auth.uid() AND status = 'draft');
DROP POLICY IF EXISTS vs_fin_update ON public.vs_fin_bills;
CREATE POLICY vs_fin_update ON public.vs_fin_bills FOR UPDATE TO authenticated
  USING (public.vs_fin_can_enter() AND entered_by = auth.uid() AND status = 'draft')
  WITH CHECK (public.vs_fin_can_enter() AND entered_by = auth.uid() AND status = 'draft');
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vs_fin_bill_lines TO authenticated;
DROP POLICY IF EXISTS vs_fin_write ON public.vs_fin_bill_lines;
CREATE POLICY vs_fin_write ON public.vs_fin_bill_lines FOR ALL TO authenticated
  USING (public.vs_fin_can_enter() AND EXISTS (SELECT 1 FROM public.vs_fin_bills b
    WHERE b.id = bill_id AND b.status = 'draft' AND b.entered_by = auth.uid()))
  WITH CHECK (public.vs_fin_can_enter() AND EXISTS (SELECT 1 FROM public.vs_fin_bills b
    WHERE b.id = bill_id AND b.status = 'draft' AND b.entered_by = auth.uid()));

-- Allocation plans: written by the bookkeeper or finance admin, approved by an approver.
GRANT INSERT (code, name, basis), UPDATE (code, name, basis) ON public.vs_fin_allocation_plans TO authenticated;
DROP POLICY IF EXISTS vs_fin_setup_insert ON public.vs_fin_allocation_plans;
CREATE POLICY vs_fin_setup_insert ON public.vs_fin_allocation_plans FOR INSERT TO authenticated
  WITH CHECK (public.vs_fin_can_setup() AND status = 'draft' AND created_by = auth.uid());
DROP POLICY IF EXISTS vs_fin_setup_update ON public.vs_fin_allocation_plans;
CREATE POLICY vs_fin_setup_update ON public.vs_fin_allocation_plans FOR UPDATE TO authenticated
  USING (public.vs_fin_can_setup() AND status = 'draft') WITH CHECK (public.vs_fin_can_setup() AND status = 'draft');
GRANT INSERT (plan_id, fund_id, budget_line_id, percent), UPDATE (percent), DELETE ON public.vs_fin_allocation_shares TO authenticated;
DROP POLICY IF EXISTS vs_fin_setup_write ON public.vs_fin_allocation_shares;
CREATE POLICY vs_fin_setup_write ON public.vs_fin_allocation_shares FOR ALL TO authenticated
  USING (public.vs_fin_can_setup()) WITH CHECK (public.vs_fin_can_setup());

