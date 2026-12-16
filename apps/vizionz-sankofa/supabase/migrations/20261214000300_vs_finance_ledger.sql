-- VIZIONZ SANKOFA · Accounting Phase 1 · Core ledger
--
-- Double-entry journal with the five controls a CPA tests in an in-house
-- system:
--   1. Balanced, immutable posting. An entry can only be submitted or posted
--      when debits equal credits overall AND within every fund (restricted
--      money is never mixed with other funds). Posted entries can never be
--      edited or deleted; a correction is a reversing entry.
--   2. Locked closed periods. Nothing posts into a closed month. Reopening a
--      month needs an approver and a written reason, and is logged.
--   3. Full audit log. Every insert, update and delete on these tables goes to
--      the append-only vs_audit_log (who, when, before, after).
--   4. Separation of duties. Only an approver can post, and never an entry
--      they entered or submitted. A bookkeeper can enter but never approve.
--   5. Support documents. Every entry records its source (bank line, invoice,
--      receipt, payroll register...) and documents can be attached to it.
--
-- Entry life cycle:  draft -> pending_approval -> posted
--                                         \-> rejected (kept, read only)
--                    pending_approval -> draft (recalled by the person who entered it)
-- Status only changes through the vs_fin_* functions below; the app cannot
-- write the status columns directly.
--
-- Requires 20261214000100 and 20261214000200. Safe to run more than once.

-- ─── Fund-to-fund accounts (keep every fund self-balancing) ─────────────────

INSERT INTO public.vs_fin_accounts
  (code, name, account_type, normal_balance, subtype, form_990_ref, is_holding, description)
VALUES
  ('1170', 'Due from other funds', 'asset', 'debit', 'interfund', NULL, false,
   'Money one fund is owed by another fund. Nets to zero across the organization.'),
  ('2170', 'Due to other funds', 'liability', 'credit', 'interfund', NULL, false,
   'Money one fund owes another fund. Nets to zero across the organization.')
ON CONFLICT (code) DO NOTHING;

-- ─── Periods ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_periods (
  period_month date PRIMARY KEY CHECK (extract(day FROM period_month) = 1),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closed_at timestamptz,
  closed_by uuid,
  close_note text,
  reopened_at timestamptz,
  reopened_by uuid,
  reopen_reason text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vs_fin_periods_closed_has_closer CHECK (status = 'open' OR (closed_at IS NOT NULL))
);
COMMENT ON TABLE public.vs_fin_periods IS
  'A month with no row is open. Closed months accept no postings.';

CREATE TABLE IF NOT EXISTS public.vs_fin_period_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_month date NOT NULL,
  action text NOT NULL CHECK (action IN ('close', 'reopen')),
  actor uuid DEFAULT auth.uid(),
  reason text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION vs_private.fin_append_only()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END $$;
DROP TRIGGER IF EXISTS vs_fin_period_events_append_only ON public.vs_fin_period_events;
CREATE TRIGGER vs_fin_period_events_append_only BEFORE UPDATE OR DELETE ON public.vs_fin_period_events
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_append_only();

CREATE OR REPLACE FUNCTION public.vs_fin_period_is_closed(p_date date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.vs_fin_periods p
    WHERE p.period_month = date_trunc('month', p_date)::date AND p.status = 'closed')
$$;

-- ─── Journal entries and lines ──────────────────────────────────────────────

CREATE SEQUENCE IF NOT EXISTS public.vs_fin_entry_number_seq;

CREATE TABLE IF NOT EXISTS public.vs_fin_journal_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_number bigint NOT NULL UNIQUE DEFAULT nextval('public.vs_fin_entry_number_seq'),
  entry_date date NOT NULL,
  memo text NOT NULL CHECK (btrim(memo) <> ''),
  source_type text NOT NULL DEFAULT 'manual' CHECK (source_type IN (
    'manual', 'bank_transaction', 'invoice', 'receipt', 'payroll', 'requisition',
    'opening_balance', 'adjustment', 'reversal')),
  source_id uuid,
  source_ref text,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'posted', 'rejected')),
  entered_by uuid DEFAULT auth.uid(),
  submitted_by uuid,
  submitted_at timestamptz,
  approved_by uuid,
  approved_at timestamptz,
  posted_at timestamptz,
  rejected_by uuid,
  rejected_at timestamptz,
  reject_reason text,
  reverses_entry_id uuid REFERENCES public.vs_fin_journal_entries(id),
  reversed_by_entry_id uuid UNIQUE REFERENCES public.vs_fin_journal_entries(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vs_fin_je_posted_is_approved CHECK (
    status <> 'posted' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL AND posted_at IS NOT NULL)),
  CONSTRAINT vs_fin_je_no_self_approval CHECK (
    approved_by IS NULL OR (approved_by IS DISTINCT FROM entered_by AND approved_by IS DISTINCT FROM submitted_by)),
  CONSTRAINT vs_fin_je_rejected_has_reason CHECK (
    status <> 'rejected' OR (rejected_by IS NOT NULL AND btrim(coalesce(reject_reason, '')) <> '')),
  CONSTRAINT vs_fin_je_reversal_link CHECK ((source_type = 'reversal') = (reverses_entry_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS vs_fin_je_date_idx ON public.vs_fin_journal_entries (entry_date);
CREATE INDEX IF NOT EXISTS vs_fin_je_status_idx ON public.vs_fin_journal_entries (status);
-- One live reversal per entry (a rejected reversal can be tried again).
CREATE UNIQUE INDEX IF NOT EXISTS vs_fin_je_one_reversal
  ON public.vs_fin_journal_entries (reverses_entry_id)
  WHERE reverses_entry_id IS NOT NULL AND status <> 'rejected';

CREATE TABLE IF NOT EXISTS public.vs_fin_journal_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES public.vs_fin_journal_entries(id) ON DELETE CASCADE,
  line_no integer NOT NULL CHECK (line_no > 0),
  account_id uuid NOT NULL REFERENCES public.vs_fin_accounts(id),
  fund_id uuid NOT NULL REFERENCES public.vs_fin_funds(id),
  debit_cents bigint NOT NULL DEFAULT 0 CHECK (debit_cents >= 0),
  credit_cents bigint NOT NULL DEFAULT 0 CHECK (credit_cents >= 0),
  functional_class text CHECK (functional_class IN ('program', 'management', 'fundraising')),
  payee_id uuid REFERENCES public.vs_fin_payees(id),
  bank_transaction_id uuid REFERENCES public.vs_fin_bank_transactions(id),
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entry_id, line_no),
  CONSTRAINT vs_fin_jl_one_side CHECK ((debit_cents > 0) <> (credit_cents > 0))
);
CREATE INDEX IF NOT EXISTS vs_fin_jl_account_idx ON public.vs_fin_journal_lines (account_id);
CREATE INDEX IF NOT EXISTS vs_fin_jl_fund_idx ON public.vs_fin_journal_lines (fund_id);

-- Support documents can be attached to an entry.
ALTER TABLE public.vs_fin_documents
  ADD COLUMN IF NOT EXISTS journal_entry_id uuid REFERENCES public.vs_fin_journal_entries(id);
ALTER TABLE public.vs_fin_documents DROP CONSTRAINT IF EXISTS vs_fin_documents_has_owner;
ALTER TABLE public.vs_fin_documents ADD CONSTRAINT vs_fin_documents_has_owner
  CHECK (payee_id IS NOT NULL OR check_id IS NOT NULL OR journal_entry_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS vs_fin_documents_entry_idx ON public.vs_fin_documents (journal_entry_id);

-- ─── What is wrong with an entry (empty array = ready) ──────────────────────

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
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION vs_private.fin_entry_problems(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.vs_fin_entry_problems(p_entry_id uuid)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.vs_fin_can_read() THEN
    RAISE EXCEPTION 'No finance access' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN vs_private.fin_entry_problems(p_entry_id);
END $$;

-- ─── Guard rails (apply to everyone, including the table owner) ─────────────

-- Submitted and posted entries must balance. Checked at the end of the
-- transaction so lines and header can be written together.
CREATE OR REPLACE FUNCTION vs_private.fin_enforce_balanced()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_id uuid;
  v_status text;
  v_problems text[];
BEGIN
  IF TG_TABLE_NAME = 'vs_fin_journal_lines' THEN
    v_id := coalesce(NEW.entry_id, OLD.entry_id);
  ELSE
    v_id := NEW.id;
  END IF;
  SELECT status INTO v_status FROM public.vs_fin_journal_entries WHERE id = v_id;
  IF v_status IN ('pending_approval', 'posted') THEN
    SELECT array_agg(p) INTO v_problems FROM unnest(vs_private.fin_entry_problems(v_id)) p
      WHERE p NOT LIKE '%closed month%';
    IF coalesce(array_length(v_problems, 1), 0) > 0 THEN
      RAISE EXCEPTION 'Entry cannot be saved: %', array_to_string(v_problems, '; ')
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS vs_fin_je_balanced ON public.vs_fin_journal_entries;
CREATE CONSTRAINT TRIGGER vs_fin_je_balanced AFTER INSERT OR UPDATE ON public.vs_fin_journal_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION vs_private.fin_enforce_balanced();
DROP TRIGGER IF EXISTS vs_fin_jl_balanced ON public.vs_fin_journal_lines;
CREATE CONSTRAINT TRIGGER vs_fin_jl_balanced AFTER INSERT OR UPDATE OR DELETE ON public.vs_fin_journal_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION vs_private.fin_enforce_balanced();

-- Posted and rejected entries are frozen. Only drafts change content.
CREATE OR REPLACE FUNCTION vs_private.fin_entry_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'Only a draft entry can be deleted; % entries are kept for the record', OLD.status
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' AND NEW.source_type <> 'reversal' THEN
      RAISE EXCEPTION 'New entries start as drafts' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'posted' THEN
      RAISE EXCEPTION 'An entry cannot be created already posted' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  -- UPDATE
  IF NEW.id <> OLD.id OR NEW.entry_number <> OLD.entry_number OR NEW.entered_by IS DISTINCT FROM OLD.entered_by
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Entry identity cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status IN ('posted', 'rejected') THEN
    IF OLD.status = 'posted' AND OLD.reversed_by_entry_id IS NULL AND NEW.reversed_by_entry_id IS NOT NULL
       AND (to_jsonb(NEW) - ARRAY['reversed_by_entry_id', 'updated_at'])
         = (to_jsonb(OLD) - ARRAY['reversed_by_entry_id', 'updated_at']) THEN
      NEW.updated_at := now();
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'A % entry cannot be changed; record a reversing entry instead', OLD.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status <> 'draft' AND (NEW.entry_date IS DISTINCT FROM OLD.entry_date OR NEW.memo IS DISTINCT FROM OLD.memo
     OR NEW.source_type IS DISTINCT FROM OLD.source_type OR NEW.source_id IS DISTINCT FROM OLD.source_id
     OR NEW.source_ref IS DISTINCT FROM OLD.source_ref OR NEW.reverses_entry_id IS DISTINCT FROM OLD.reverses_entry_id) THEN
    RAISE EXCEPTION 'A submitted entry cannot be edited; recall it to a draft first' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'posted' AND OLD.status <> 'posted' AND public.vs_fin_period_is_closed(NEW.entry_date) THEN
    RAISE EXCEPTION 'Nothing can post into a closed month (%)', to_char(NEW.entry_date, 'YYYY-MM')
      USING ERRCODE = 'check_violation';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS vs_fin_je_guard ON public.vs_fin_journal_entries;
CREATE TRIGGER vs_fin_je_guard BEFORE INSERT OR UPDATE OR DELETE ON public.vs_fin_journal_entries
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_entry_guard();

-- Lines can only change while their entry is a draft.
CREATE OR REPLACE FUNCTION vs_private.fin_line_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_status text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.entry_id <> OLD.entry_id THEN
    RAISE EXCEPTION 'A line cannot move to another entry' USING ERRCODE = 'check_violation';
  END IF;
  SELECT status INTO v_status FROM public.vs_fin_journal_entries
    WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.entry_id ELSE NEW.entry_id END;
  -- (no row: the draft entry itself is being deleted)
  IF FOUND AND v_status <> 'draft'
     AND NOT (TG_OP = 'INSERT' AND current_setting('vs_fin.building_reversal', true) = NEW.entry_id::text) THEN
    RAISE EXCEPTION 'Lines of a % entry cannot be changed', v_status USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
DROP TRIGGER IF EXISTS vs_fin_jl_guard ON public.vs_fin_journal_lines;
CREATE TRIGGER vs_fin_jl_guard BEFORE INSERT OR UPDATE OR DELETE ON public.vs_fin_journal_lines
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_line_guard();

-- Periods and their history change only through the functions below.
CREATE OR REPLACE FUNCTION vs_private.fin_period_touch()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS vs_fin_period_touch ON public.vs_fin_periods;
CREATE TRIGGER vs_fin_period_touch BEFORE UPDATE ON public.vs_fin_periods
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_period_touch();

-- ─── Life-cycle functions ───────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.vs_fin_submit_entry(p_entry_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  e public.vs_fin_journal_entries%ROWTYPE;
  v_problems text[];
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot submit entries' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO e FROM public.vs_fin_journal_entries WHERE id = p_entry_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Entry not found' USING ERRCODE = 'no_data_found'; END IF;
  IF e.status <> 'draft' THEN
    RAISE EXCEPTION 'Only a draft can be submitted (this entry is %)', e.status USING ERRCODE = 'check_violation';
  END IF;
  IF e.entered_by IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Only the person who entered a draft can submit it' USING ERRCODE = 'insufficient_privilege';
  END IF;
  v_problems := vs_private.fin_entry_problems(p_entry_id);
  IF array_length(v_problems, 1) > 0 THEN
    RAISE EXCEPTION 'Entry is not ready: %', array_to_string(v_problems, '; ') USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.vs_fin_journal_entries
    SET status = 'pending_approval', submitted_by = auth.uid(), submitted_at = now()
    WHERE id = p_entry_id;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_recall_entry(p_entry_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE e public.vs_fin_journal_entries%ROWTYPE;
BEGIN
  SELECT * INTO e FROM public.vs_fin_journal_entries WHERE id = p_entry_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Entry not found' USING ERRCODE = 'no_data_found'; END IF;
  IF e.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'Only an entry waiting for approval can be recalled' USING ERRCODE = 'check_violation';
  END IF;
  IF e.entered_by IS DISTINCT FROM auth.uid() OR NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Only the person who entered it can recall it' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF e.source_type = 'reversal' THEN
    RAISE EXCEPTION 'A reversal cannot be edited; ask the approver to reject it instead' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.vs_fin_journal_entries
    SET status = 'draft', submitted_by = NULL, submitted_at = NULL WHERE id = p_entry_id;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_approve_entry(p_entry_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  e public.vs_fin_journal_entries%ROWTYPE;
  v_problems text[];
  v_orig public.vs_fin_journal_entries%ROWTYPE;
BEGIN
  IF NOT public.vs_fin_has_role('approver') THEN
    RAISE EXCEPTION 'Only an approver can post entries' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO e FROM public.vs_fin_journal_entries WHERE id = p_entry_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Entry not found' USING ERRCODE = 'no_data_found'; END IF;
  IF e.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'Only an entry waiting for approval can be posted (this entry is %)', e.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF e.entered_by IS NOT DISTINCT FROM auth.uid() OR e.submitted_by IS NOT DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You cannot approve an entry you entered or submitted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  v_problems := vs_private.fin_entry_problems(p_entry_id);
  IF array_length(v_problems, 1) > 0 THEN
    RAISE EXCEPTION 'Entry cannot post: %', array_to_string(v_problems, '; ') USING ERRCODE = 'check_violation';
  END IF;
  IF e.reverses_entry_id IS NOT NULL THEN
    SELECT * INTO v_orig FROM public.vs_fin_journal_entries WHERE id = e.reverses_entry_id FOR UPDATE;
    IF v_orig.status <> 'posted' OR v_orig.reversed_by_entry_id IS NOT NULL THEN
      RAISE EXCEPTION 'The original entry is no longer open to reversal' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  UPDATE public.vs_fin_journal_entries
    SET status = 'posted', approved_by = auth.uid(), approved_at = now(), posted_at = now()
    WHERE id = p_entry_id;
  IF e.reverses_entry_id IS NOT NULL THEN
    UPDATE public.vs_fin_journal_entries SET reversed_by_entry_id = p_entry_id WHERE id = e.reverses_entry_id;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_reject_entry(p_entry_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE e public.vs_fin_journal_entries%ROWTYPE;
BEGIN
  IF NOT public.vs_fin_has_role('approver') THEN
    RAISE EXCEPTION 'Only an approver can reject entries' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF btrim(coalesce(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Say why the entry is rejected' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO e FROM public.vs_fin_journal_entries WHERE id = p_entry_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Entry not found' USING ERRCODE = 'no_data_found'; END IF;
  IF e.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'Only an entry waiting for approval can be rejected' USING ERRCODE = 'check_violation';
  END IF;
  IF e.entered_by IS NOT DISTINCT FROM auth.uid() OR e.submitted_by IS NOT DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You cannot review an entry you entered or submitted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE public.vs_fin_journal_entries
    SET status = 'rejected', rejected_by = auth.uid(), rejected_at = now(), reject_reason = btrim(p_reason)
    WHERE id = p_entry_id;
END $$;

-- Builds the mirror-image entry and sends it straight to approval.
CREATE OR REPLACE FUNCTION public.vs_fin_reverse_entry(p_entry_id uuid, p_reversal_date date, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  e public.vs_fin_journal_entries%ROWTYPE;
  v_new uuid;
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot record reversals' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF btrim(coalesce(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Say why the entry is being reversed' USING ERRCODE = 'check_violation';
  END IF;
  IF p_reversal_date IS NULL THEN
    RAISE EXCEPTION 'Choose a date for the reversal' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO e FROM public.vs_fin_journal_entries WHERE id = p_entry_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Entry not found' USING ERRCODE = 'no_data_found'; END IF;
  IF e.status <> 'posted' THEN
    RAISE EXCEPTION 'Only a posted entry can be reversed' USING ERRCODE = 'check_violation';
  END IF;
  IF e.reversed_by_entry_id IS NOT NULL OR EXISTS (SELECT 1 FROM public.vs_fin_journal_entries
       WHERE reverses_entry_id = p_entry_id AND status <> 'rejected') THEN
    RAISE EXCEPTION 'This entry already has a reversal' USING ERRCODE = 'check_violation';
  END IF;
  IF e.source_type = 'reversal' THEN
    RAISE EXCEPTION 'A reversal cannot itself be reversed; enter a new correcting entry' USING ERRCODE = 'check_violation';
  END IF;
  IF public.vs_fin_period_is_closed(p_reversal_date) THEN
    RAISE EXCEPTION 'The reversal date is in a closed month' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.vs_fin_journal_entries
    (entry_date, memo, source_type, source_ref, reverses_entry_id, status, entered_by, submitted_by, submitted_at)
  VALUES (p_reversal_date, format('Reversal of entry #%s: %s', e.entry_number, btrim(p_reason)), 'reversal',
    'entry #' || e.entry_number, p_entry_id, 'pending_approval', auth.uid(), auth.uid(), now())
  RETURNING id INTO v_new;
  PERFORM set_config('vs_fin.building_reversal', v_new::text, true);
  INSERT INTO public.vs_fin_journal_lines
    (entry_id, line_no, account_id, fund_id, debit_cents, credit_cents, functional_class, payee_id, description)
  SELECT v_new, l.line_no, l.account_id, l.fund_id, l.credit_cents, l.debit_cents, l.functional_class, l.payee_id,
    'Reverses line ' || l.line_no
  FROM public.vs_fin_journal_lines l WHERE l.entry_id = p_entry_id;
  PERFORM set_config('vs_fin.building_reversal', '', true);
  RETURN v_new;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_close_period(p_month date, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_month date := date_trunc('month', p_month)::date;
  v_open integer;
BEGIN
  IF NOT public.vs_fin_has_role('approver', 'bookkeeper') THEN
    RAISE EXCEPTION 'Only an approver or the bookkeeper can close a month' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF public.vs_fin_period_is_closed(v_month) THEN
    RAISE EXCEPTION '% is already closed', to_char(v_month, 'YYYY-MM') USING ERRCODE = 'check_violation';
  END IF;
  SELECT count(*) INTO v_open FROM public.vs_fin_journal_entries
    WHERE date_trunc('month', entry_date)::date = v_month AND status IN ('draft', 'pending_approval');
  IF v_open > 0 THEN
    RAISE EXCEPTION '% has % draft or unapproved entries; post, reject or delete them first',
      to_char(v_month, 'YYYY-MM'), v_open USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.vs_fin_periods AS p (period_month, status, closed_at, closed_by, close_note)
  VALUES (v_month, 'closed', now(), auth.uid(), p_note)
  ON CONFLICT (period_month) DO UPDATE
    SET status = 'closed', closed_at = now(), closed_by = auth.uid(), close_note = p_note;
  INSERT INTO public.vs_fin_period_events (period_month, action, reason) VALUES (v_month, 'close', p_note);
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_reopen_period(p_month date, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_month date := date_trunc('month', p_month)::date;
BEGIN
  IF NOT public.vs_fin_has_role('approver') THEN
    RAISE EXCEPTION 'Only an approver can reopen a closed month' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF btrim(coalesce(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Say why the month is being reopened' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT public.vs_fin_period_is_closed(v_month) THEN
    RAISE EXCEPTION '% is not closed', to_char(v_month, 'YYYY-MM') USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.vs_fin_periods
    SET status = 'open', reopened_at = now(), reopened_by = auth.uid(), reopen_reason = btrim(p_reason)
    WHERE period_month = v_month;
  INSERT INTO public.vs_fin_period_events (period_month, action, reason) VALUES (v_month, 'reopen', btrim(p_reason));
END $$;

-- Posted balances by account (and fund) for a date range. Only posted lines count.
CREATE OR REPLACE FUNCTION public.vs_fin_trial_balance(p_from date DEFAULT NULL, p_to date DEFAULT NULL, p_fund_id uuid DEFAULT NULL)
RETURNS TABLE (account_id uuid, code text, name text, account_type text, normal_balance text,
               debit_cents bigint, credit_cents bigint, balance_cents bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.vs_fin_can_read() THEN
    RAISE EXCEPTION 'No finance access' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT a.id, a.code, a.name, a.account_type, a.normal_balance,
    sum(l.debit_cents)::bigint, sum(l.credit_cents)::bigint,
    (CASE WHEN a.normal_balance = 'debit' THEN sum(l.debit_cents) - sum(l.credit_cents)
          ELSE sum(l.credit_cents) - sum(l.debit_cents) END)::bigint
  FROM public.vs_fin_journal_lines l
  JOIN public.vs_fin_journal_entries e ON e.id = l.entry_id AND e.status = 'posted'
  JOIN public.vs_fin_accounts a ON a.id = l.account_id
  WHERE (p_from IS NULL OR e.entry_date >= p_from)
    AND (p_to IS NULL OR e.entry_date <= p_to)
    AND (p_fund_id IS NULL OR l.fund_id = p_fund_id)
  GROUP BY a.id, a.code, a.name, a.account_type, a.normal_balance
  ORDER BY a.code;
END $$;

REVOKE ALL ON FUNCTION public.vs_fin_period_is_closed(date), public.vs_fin_entry_problems(uuid),
  public.vs_fin_submit_entry(uuid), public.vs_fin_recall_entry(uuid), public.vs_fin_approve_entry(uuid),
  public.vs_fin_reject_entry(uuid, text), public.vs_fin_reverse_entry(uuid, date, text),
  public.vs_fin_close_period(date, text), public.vs_fin_reopen_period(date, text),
  public.vs_fin_trial_balance(date, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vs_fin_period_is_closed(date), public.vs_fin_entry_problems(uuid),
  public.vs_fin_submit_entry(uuid), public.vs_fin_recall_entry(uuid), public.vs_fin_approve_entry(uuid),
  public.vs_fin_reject_entry(uuid, text), public.vs_fin_reverse_entry(uuid, date, text),
  public.vs_fin_close_period(date, text), public.vs_fin_reopen_period(date, text),
  public.vs_fin_trial_balance(date, date, uuid) TO authenticated, service_role;

-- ─── Privileges and row-level security ──────────────────────────────────────

ALTER TABLE public.vs_fin_journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vs_fin_journal_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vs_fin_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vs_fin_period_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.vs_fin_journal_entries, public.vs_fin_journal_lines,
  public.vs_fin_periods, public.vs_fin_period_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.vs_fin_entry_number_seq FROM PUBLIC, anon;
GRANT USAGE ON SEQUENCE public.vs_fin_entry_number_seq TO authenticated;

-- The app may write only the descriptive columns of an entry; status,
-- approvals and reversal links are written only by the functions above.
GRANT SELECT ON public.vs_fin_journal_entries TO authenticated;
GRANT INSERT (entry_date, memo, source_type, source_id, source_ref) ON public.vs_fin_journal_entries TO authenticated;
GRANT UPDATE (entry_date, memo, source_type, source_id, source_ref) ON public.vs_fin_journal_entries TO authenticated;
GRANT DELETE ON public.vs_fin_journal_entries TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vs_fin_journal_lines TO authenticated;
GRANT SELECT ON public.vs_fin_periods, public.vs_fin_period_events TO authenticated;

DROP POLICY IF EXISTS vs_fin_read ON public.vs_fin_journal_entries;
CREATE POLICY vs_fin_read ON public.vs_fin_journal_entries FOR SELECT TO authenticated
  USING (public.vs_fin_can_read());
DROP POLICY IF EXISTS vs_fin_insert ON public.vs_fin_journal_entries;
CREATE POLICY vs_fin_insert ON public.vs_fin_journal_entries FOR INSERT TO authenticated
  WITH CHECK (public.vs_fin_can_enter() AND entered_by = auth.uid() AND status = 'draft');
DROP POLICY IF EXISTS vs_fin_update ON public.vs_fin_journal_entries;
CREATE POLICY vs_fin_update ON public.vs_fin_journal_entries FOR UPDATE TO authenticated
  USING (public.vs_fin_can_enter() AND status = 'draft' AND entered_by = auth.uid())
  WITH CHECK (public.vs_fin_can_enter() AND status = 'draft' AND entered_by = auth.uid());
DROP POLICY IF EXISTS vs_fin_delete ON public.vs_fin_journal_entries;
CREATE POLICY vs_fin_delete ON public.vs_fin_journal_entries FOR DELETE TO authenticated
  USING (public.vs_fin_can_enter() AND status = 'draft' AND entered_by = auth.uid());

DROP POLICY IF EXISTS vs_fin_read ON public.vs_fin_journal_lines;
CREATE POLICY vs_fin_read ON public.vs_fin_journal_lines FOR SELECT TO authenticated
  USING (public.vs_fin_can_read());
DROP POLICY IF EXISTS vs_fin_write ON public.vs_fin_journal_lines;
CREATE POLICY vs_fin_write ON public.vs_fin_journal_lines FOR ALL TO authenticated
  USING (public.vs_fin_can_enter() AND EXISTS (SELECT 1 FROM public.vs_fin_journal_entries e
    WHERE e.id = entry_id AND e.status = 'draft' AND e.entered_by = auth.uid()))
  WITH CHECK (public.vs_fin_can_enter() AND EXISTS (SELECT 1 FROM public.vs_fin_journal_entries e
    WHERE e.id = entry_id AND e.status = 'draft' AND e.entered_by = auth.uid()));

DROP POLICY IF EXISTS vs_fin_read ON public.vs_fin_periods;
CREATE POLICY vs_fin_read ON public.vs_fin_periods FOR SELECT TO authenticated USING (public.vs_fin_can_read());
DROP POLICY IF EXISTS vs_fin_read ON public.vs_fin_period_events;
CREATE POLICY vs_fin_read ON public.vs_fin_period_events FOR SELECT TO authenticated USING (public.vs_fin_can_read());

-- ─── Audit trail ────────────────────────────────────────────────────────────

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['vs_fin_journal_entries', 'vs_fin_journal_lines', 'vs_fin_periods', 'vs_fin_period_events']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS vs_audit ON public.%I', t);
    EXECUTE format('CREATE TRIGGER vs_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION vs_private.audit_row_change()', t);
  END LOOP;
END $$;
