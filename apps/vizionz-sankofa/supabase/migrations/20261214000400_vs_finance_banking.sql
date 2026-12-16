-- VIZIONZ SANKOFA · Books, Phase 2: banking.
--
-- Runs after 20261214000300_vs_finance_ledger.sql. Safe to run again.
--
--   * Bank import in the app (any number of bank accounts), duplicates skipped.
--   * Each bank account gets its own cash account in the ledger (1010-<last 4>).
--   * Bank lines become journal entries ("coding") or are matched to entries
--     already entered. Transfers between our own accounts are booked as
--     transfers, never income or expense. Money sent to an account nobody has
--     named sits in 1190 "Transfer - destination unknown".
--   * Personal-account transfers must be classified: payroll, reimbursement
--     (receipts attached), officer advance or loan (board approval on file),
--     repayment, or due from officer (shows on every Books screen until cleared).
--   * Monthly reconciliation per bank account: prepared by one person, signed off
--     by an approver who did not prepare it, then locked.
--   * Close lock: a month cannot close while a bank account is unreconciled, a
--     bank line is uncoded, an outflow lacks payee + receipt + coded account and
--     fund, money sits in 1190 or 2900, or a personal transfer is unresolved.
--
-- Fake data only in tests. No real bank records live in this file.

-- ─── Small helpers ──────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION vs_private.fin_money(p bigint)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN p < 0 THEN '-' ELSE '' END || '$'
    || to_char(abs(p) / 100, 'FM999,999,999,990') || '.' || lpad((abs(p) % 100)::text, 2, '0')
$$;

-- ─── Bank accounts: ours vs. personal; one ledger cash account each ─────────

ALTER TABLE public.vs_fin_bank_accounts ADD COLUMN IF NOT EXISTS ownership text NOT NULL DEFAULT 'organization';
ALTER TABLE public.vs_fin_bank_accounts ADD COLUMN IF NOT EXISTS holder_label text;
ALTER TABLE public.vs_fin_bank_accounts DROP CONSTRAINT IF EXISTS vs_fin_bank_accounts_ownership_check;
ALTER TABLE public.vs_fin_bank_accounts ADD CONSTRAINT vs_fin_bank_accounts_ownership_check
  CHECK (ownership IN ('organization', 'personal'));
ALTER TABLE public.vs_fin_bank_accounts DROP CONSTRAINT IF EXISTS vs_fin_bank_accounts_personal_no_gl;
ALTER TABLE public.vs_fin_bank_accounts ADD CONSTRAINT vs_fin_bank_accounts_personal_no_gl
  CHECK (ownership = 'organization' OR gl_account_id IS NULL);
COMMENT ON COLUMN public.vs_fin_bank_accounts.ownership IS
  'organization = an account we hold and reconcile. personal = someone''s personal account that money moves to or from (never imported).';

-- Gives every organization bank account its own cash account (1010-<last 4>).
CREATE OR REPLACE FUNCTION public.vs_fin_ensure_bank_gl_accounts()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  b record;
  v_acct uuid;
  v_n integer := 0;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.vs_fin_can_setup() THEN
    RAISE EXCEPTION 'Only the finance admin or bookkeeper can set up bank accounts' USING ERRCODE = 'insufficient_privilege';
  END IF;
  FOR b IN SELECT * FROM public.vs_fin_bank_accounts WHERE ownership = 'organization' AND gl_account_id IS NULL LOOP
    INSERT INTO public.vs_fin_accounts (code, name, account_type, normal_balance, subtype, form_990_ref, description)
    VALUES ('1010-' || b.account_last4, 'Cash - ' || b.display_name, 'asset', 'debit', 'cash', 'Part X line 1',
            'Ledger cash account for one bank account.')
    ON CONFLICT (code) DO NOTHING;
    SELECT id INTO v_acct FROM public.vs_fin_accounts WHERE code = '1010-' || b.account_last4;
    UPDATE public.vs_fin_bank_accounts SET gl_account_id = v_acct WHERE id = b.id;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END $$;

-- ─── Documents can support a bank line or a personal transfer ───────────────

ALTER TABLE public.vs_fin_documents
  ADD COLUMN IF NOT EXISTS bank_transaction_id uuid REFERENCES public.vs_fin_bank_transactions(id);
ALTER TABLE public.vs_fin_documents DROP CONSTRAINT IF EXISTS vs_fin_documents_doc_type_check;
ALTER TABLE public.vs_fin_documents ADD CONSTRAINT vs_fin_documents_doc_type_check CHECK (doc_type IN (
  'w9', 'lease', 'payment_agreement', 'check_image_front', 'check_image_back',
  'invoice', 'receipt', 'board_approval', 'other'));
CREATE INDEX IF NOT EXISTS vs_fin_documents_txn_idx ON public.vs_fin_documents (bank_transaction_id);

-- ─── Matches: which journal entry accounts for which bank line ──────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_bank_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_transaction_id uuid NOT NULL REFERENCES public.vs_fin_bank_transactions(id),
  journal_entry_id uuid NOT NULL REFERENCES public.vs_fin_journal_entries(id) ON DELETE CASCADE,
  bank_category text NOT NULL CHECK (bank_category IN (
    'expense', 'income', 'own_transfer', 'unknown_destination_transfer', 'personal_transfer', 'bank_fee', 'other')),
  match_kind text NOT NULL CHECK (match_kind IN ('coded_from_bank_line', 'matched_existing_entry')),
  active boolean NOT NULL DEFAULT true,
  matched_by uuid DEFAULT auth.uid(),
  matched_at timestamptz NOT NULL DEFAULT now(),
  ended_by uuid,
  ended_at timestamptz,
  end_reason text,
  CONSTRAINT vs_fin_bank_matches_ended CHECK (active OR (ended_at IS NOT NULL AND btrim(coalesce(end_reason, '')) <> ''))
);
CREATE UNIQUE INDEX IF NOT EXISTS vs_fin_bank_matches_one_active ON public.vs_fin_bank_matches (bank_transaction_id) WHERE active;
CREATE INDEX IF NOT EXISTS vs_fin_bank_matches_entry_idx ON public.vs_fin_bank_matches (journal_entry_id);

-- A match is history: it can only be ended (with a reason), never edited.
-- It disappears only when its draft entry is deleted.
CREATE OR REPLACE FUNCTION vs_private.fin_match_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.vs_fin_journal_entries WHERE id = OLD.journal_entry_id) THEN
      RAISE EXCEPTION 'Bank matches are kept for the record; end the match instead' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.bank_transaction_id IS DISTINCT FROM OLD.bank_transaction_id
     OR NEW.journal_entry_id IS DISTINCT FROM OLD.journal_entry_id
     OR NEW.bank_category IS DISTINCT FROM OLD.bank_category
     OR NEW.match_kind IS DISTINCT FROM OLD.match_kind
     OR NEW.matched_by IS DISTINCT FROM OLD.matched_by
     OR NEW.matched_at IS DISTINCT FROM OLD.matched_at
     OR (NOT OLD.active AND (NEW.active OR NEW.ended_at IS DISTINCT FROM OLD.ended_at
         OR NEW.end_reason IS DISTINCT FROM OLD.end_reason)) THEN
    RAISE EXCEPTION 'A bank match can only be ended, not changed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS vs_fin_match_guard ON public.vs_fin_bank_matches;
CREATE TRIGGER vs_fin_match_guard BEFORE UPDATE OR DELETE ON public.vs_fin_bank_matches
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_match_guard();

-- The posted, not-reversed entry that clears a bank line (NULL = not cleared).
CREATE OR REPLACE FUNCTION vs_private.fin_cleared_entry(p_txn uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.journal_entry_id FROM public.vs_fin_bank_matches m
  JOIN public.vs_fin_journal_entries e ON e.id = m.journal_entry_id
  WHERE m.bank_transaction_id = p_txn AND m.active AND e.status = 'posted' AND e.reversed_by_entry_id IS NULL
  LIMIT 1
$$;

-- Matches whose entry was rejected or reversed no longer count; end them.
CREATE OR REPLACE FUNCTION vs_private.fin_end_stale_matches(p_txns uuid[])
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.vs_fin_bank_matches m
    SET active = false, ended_at = now(), ended_by = auth.uid(),
        end_reason = CASE WHEN e.status = 'rejected' THEN 'Entry was rejected' ELSE 'Entry was reversed' END
  FROM public.vs_fin_journal_entries e
  WHERE e.id = m.journal_entry_id AND m.active AND m.bank_transaction_id = ANY (p_txns)
    AND (e.status = 'rejected' OR e.reversed_by_entry_id IS NOT NULL)
$$;

-- ─── Personal-account transfers ─────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_personal_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_transaction_id uuid NOT NULL UNIQUE REFERENCES public.vs_fin_bank_transactions(id),
  personal_account_id uuid REFERENCES public.vs_fin_bank_accounts(id),
  person_label text,
  classification text NOT NULL DEFAULT 'unclassified' CHECK (classification IN (
    'unclassified', 'payroll', 'reimbursement', 'officer_advance', 'loan', 'repayment', 'due_from_officer')),
  purpose text,
  board_approval_document_id uuid REFERENCES public.vs_fin_documents(id),
  classified_by uuid,
  classified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.vs_fin_personal_transfers IS
  'Money between one of our bank accounts and a personal account. Must be classified and supported before its month closes.';

ALTER TABLE public.vs_fin_documents
  ADD COLUMN IF NOT EXISTS personal_transfer_id uuid REFERENCES public.vs_fin_personal_transfers(id);
CREATE INDEX IF NOT EXISTS vs_fin_documents_pt_idx ON public.vs_fin_documents (personal_transfer_id);
ALTER TABLE public.vs_fin_documents DROP CONSTRAINT IF EXISTS vs_fin_documents_has_owner;
ALTER TABLE public.vs_fin_documents ADD CONSTRAINT vs_fin_documents_has_owner CHECK (
  payee_id IS NOT NULL OR check_id IS NOT NULL OR journal_entry_id IS NOT NULL
  OR bank_transaction_id IS NOT NULL OR personal_transfer_id IS NOT NULL);

CREATE OR REPLACE FUNCTION vs_private.fin_personal_transfer_check()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.personal_account_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.vs_fin_bank_accounts WHERE id = NEW.personal_account_id AND ownership = 'personal') THEN
    RAISE EXCEPTION 'The other side of a personal transfer must be a personal account' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.vs_fin_bank_transactions t JOIN public.vs_fin_bank_accounts b ON b.id = t.bank_account_id
      WHERE t.id = NEW.bank_transaction_id AND b.ownership = 'organization') THEN
    RAISE EXCEPTION 'A personal transfer must be a line on one of our bank accounts' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.bank_transaction_id IS DISTINCT FROM OLD.bank_transaction_id THEN
    RAISE EXCEPTION 'A personal transfer cannot move to another bank line' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND public.vs_fin_period_is_closed(
      (SELECT posted_on FROM public.vs_fin_bank_transactions WHERE id = NEW.bank_transaction_id)) THEN
    RAISE EXCEPTION 'The month of this transfer is closed' USING ERRCODE = 'check_violation';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS vs_fin_personal_transfer_check ON public.vs_fin_personal_transfers;
CREATE TRIGGER vs_fin_personal_transfer_check BEFORE INSERT OR UPDATE ON public.vs_fin_personal_transfers
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_personal_transfer_check();

-- Which ledger accounts fit each classification (by account code).
CREATE OR REPLACE FUNCTION vs_private.fin_pt_account_fits(p_class text, p_code text, p_type text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE p_class
    WHEN 'payroll' THEN p_code IN ('5000', '5010', '5100', '5110', '2100', '2110')
    WHEN 'reimbursement' THEN p_type = 'expense' OR p_code = '2300'
    WHEN 'officer_advance' THEN p_code = '1160'
    WHEN 'loan' THEN p_code IN ('1160', '2400')
    WHEN 'repayment' THEN p_code IN ('1150', '1160')
    WHEN 'due_from_officer' THEN p_code = '1150'
    ELSE false END
$$;

CREATE OR REPLACE FUNCTION vs_private.fin_personal_transfer_problems(p_id uuid)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  pt public.vs_fin_personal_transfers%ROWTYPE;
  v text[] := ARRAY[]::text[];
  v_entry uuid;
  v_gl uuid;
  v_cat text;
  v_bad text;
BEGIN
  SELECT * INTO pt FROM public.vs_fin_personal_transfers WHERE id = p_id;
  IF NOT FOUND THEN RETURN ARRAY['Personal transfer not found']; END IF;
  IF pt.classification = 'unclassified' THEN
    v := v || 'Not classified yet (payroll, reimbursement, advance or loan, repayment, or due from officer)'::text;
  END IF;
  IF pt.classification = 'reimbursement' AND NOT EXISTS (SELECT 1 FROM public.vs_fin_documents d
      WHERE d.personal_transfer_id = p_id AND d.doc_type IN ('receipt', 'invoice') AND d.status <> 'rejected') THEN
    v := v || 'A reimbursement needs its receipts attached'::text;
  END IF;
  IF pt.classification IN ('officer_advance', 'loan') AND NOT EXISTS (SELECT 1 FROM public.vs_fin_documents d
      WHERE d.id = pt.board_approval_document_id AND d.doc_type = 'board_approval' AND d.status IN ('on_file', 'approved')) THEN
    v := v || 'An advance or loan needs the board approval on file'::text;
  END IF;
  v_entry := vs_private.fin_cleared_entry(pt.bank_transaction_id);
  IF v_entry IS NULL THEN
    v := v || 'Not coded to a posted entry yet'::text;
  ELSE
    SELECT m.bank_category INTO v_cat FROM public.vs_fin_bank_matches m
      WHERE m.bank_transaction_id = pt.bank_transaction_id AND m.active;
    IF v_cat <> 'personal_transfer' THEN
      v := v || format('Coded as %s; it must be coded as a personal transfer', replace(v_cat, '_', ' '));
    END IF;
    IF pt.classification <> 'unclassified' THEN
      SELECT b.gl_account_id INTO v_gl FROM public.vs_fin_bank_transactions t
        JOIN public.vs_fin_bank_accounts b ON b.id = t.bank_account_id WHERE t.id = pt.bank_transaction_id;
      SELECT string_agg(DISTINCT a.code, ', ') INTO v_bad
        FROM public.vs_fin_journal_lines l JOIN public.vs_fin_accounts a ON a.id = l.account_id
        WHERE l.entry_id = v_entry AND l.account_id IS DISTINCT FROM v_gl
          AND NOT vs_private.fin_pt_account_fits(pt.classification, a.code, a.account_type);
      IF v_bad IS NOT NULL THEN
        v := v || format('Coded to account %s, which does not fit %s', v_bad, replace(pt.classification, '_', ' '));
      END IF;
    END IF;
  END IF;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_personal_transfer_problems(p_id uuid)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.vs_fin_can_read() THEN
    RAISE EXCEPTION 'No finance access' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN vs_private.fin_personal_transfer_problems(p_id);
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_flag_personal_transfer(p_txn uuid, p_personal_account uuid, p_person_label text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot flag transfers' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF public.vs_fin_period_is_closed((SELECT posted_on FROM public.vs_fin_bank_transactions WHERE id = p_txn)) THEN
    RAISE EXCEPTION 'The month of this bank line is closed' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.vs_fin_personal_transfers (bank_transaction_id, personal_account_id, person_label)
  VALUES (p_txn, p_personal_account, nullif(btrim(coalesce(p_person_label, '')), ''))
  ON CONFLICT (bank_transaction_id) DO UPDATE
    SET personal_account_id = EXCLUDED.personal_account_id,
        person_label = coalesce(EXCLUDED.person_label, public.vs_fin_personal_transfers.person_label)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_classify_personal_transfer(p_id uuid, p_classification text, p_purpose text,
  p_board_document uuid DEFAULT NULL)
RETURNS text[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot classify transfers' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_classification IS NULL OR p_classification = 'unclassified' THEN
    RAISE EXCEPTION 'Choose a classification' USING ERRCODE = 'check_violation';
  END IF;
  IF btrim(coalesce(p_purpose, '')) = '' THEN
    RAISE EXCEPTION 'Write the purpose of the transfer' USING ERRCODE = 'check_violation';
  END IF;
  IF p_board_document IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.vs_fin_documents
      WHERE id = p_board_document AND doc_type = 'board_approval' AND personal_transfer_id = p_id) THEN
    RAISE EXCEPTION 'The board approval must be a board approval document attached to this transfer'
      USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.vs_fin_personal_transfers
    SET classification = p_classification, purpose = btrim(p_purpose),
        board_approval_document_id = p_board_document, classified_by = auth.uid(), classified_at = now()
    WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Personal transfer not found' USING ERRCODE = 'no_data_found'; END IF;
  RETURN vs_private.fin_personal_transfer_problems(p_id);
END $$;

-- Lines on our accounts that mention a personal account's last 4 digits and are not flagged yet.
CREATE OR REPLACE FUNCTION public.vs_fin_personal_transfer_candidates()
RETURNS TABLE (bank_transaction_id uuid, bank_account_id uuid, posted_on date, description text, amount_cents bigint,
               personal_account_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.vs_fin_can_read() THEN
    RAISE EXCEPTION 'No finance access' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT DISTINCT ON (t.id) t.id, t.bank_account_id, t.posted_on, t.description, t.amount_cents, p.id
  FROM public.vs_fin_bank_transactions t
  JOIN public.vs_fin_bank_accounts b ON b.id = t.bank_account_id AND b.ownership = 'organization'
  JOIN public.vs_fin_bank_accounts p ON p.ownership = 'personal'
    AND (t.description || ' ' || coalesce(t.memo, '')) ~ ('(^|[^0-9])' || p.account_last4 || '([^0-9]|$)')
  WHERE NOT EXISTS (SELECT 1 FROM public.vs_fin_personal_transfers pt WHERE pt.bank_transaction_id = t.id)
  ORDER BY t.id, p.account_last4;
END $$;

-- Due from officer and advances: shown on every Books screen until cleared.
CREATE OR REPLACE FUNCTION public.vs_fin_officer_summary()
RETURNS TABLE (due_from_officer_cents bigint, advances_cents bigint, open_transfers integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.vs_fin_can_read() THEN
    RAISE EXCEPTION 'No finance access' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT
    coalesce((SELECT sum(l.debit_cents - l.credit_cents) FROM public.vs_fin_journal_lines l
      JOIN public.vs_fin_journal_entries e ON e.id = l.entry_id AND e.status = 'posted'
      JOIN public.vs_fin_accounts a ON a.id = l.account_id AND a.code = '1150'), 0)::bigint,
    coalesce((SELECT sum(l.debit_cents - l.credit_cents) FROM public.vs_fin_journal_lines l
      JOIN public.vs_fin_journal_entries e ON e.id = l.entry_id AND e.status = 'posted'
      JOIN public.vs_fin_accounts a ON a.id = l.account_id AND a.code = '1160'), 0)::bigint,
    (SELECT count(*) FROM public.vs_fin_personal_transfers pt
      WHERE cardinality(vs_private.fin_personal_transfer_problems(pt.id)) > 0)::integer;
END $$;

-- ─── Support for outflows: payee + receipt + coded account and fund ─────────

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
  -- Transfers between our own accounts, bank fees (the statement is the
  -- support) and personal transfers (their own rules) need no payee/receipt.
  needs_support := v_amount < 0 AND coalesce(v_cat, 'expense') IN ('expense', 'other');
  has_payee := EXISTS (SELECT 1 FROM public.vs_fin_journal_lines l WHERE l.entry_id = v_entry AND l.payee_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM public.vs_fin_checks c WHERE c.bank_transaction_id = p_txn AND c.payee_id IS NOT NULL);
  has_receipt := EXISTS (
      SELECT 1 FROM public.vs_fin_documents d
      WHERE d.doc_type IN ('receipt', 'invoice', 'payment_agreement', 'lease') AND d.status <> 'rejected'
        AND (d.journal_entry_id = v_entry OR d.bank_transaction_id = p_txn
             OR d.check_id IN (SELECT c.id FROM public.vs_fin_checks c WHERE c.bank_transaction_id = p_txn)))
    -- A lease or payment agreement on file for the payee supports its rent payments.
    OR EXISTS (
      SELECT 1 FROM public.vs_fin_documents d
      WHERE d.doc_type IN ('lease', 'payment_agreement') AND d.status IN ('on_file', 'approved')
        AND d.payee_id IN (
          SELECT l.payee_id FROM public.vs_fin_journal_lines l WHERE l.entry_id = v_entry AND l.payee_id IS NOT NULL
          UNION SELECT c.payee_id FROM public.vs_fin_checks c WHERE c.bank_transaction_id = p_txn AND c.payee_id IS NOT NULL));
END $$;

-- One row per bank line with its coding and support status (for the screens).
CREATE OR REPLACE FUNCTION public.vs_fin_bank_lines(p_bank_account_id uuid, p_month date)
RETURNS TABLE (id uuid, posted_on date, description text, memo text, amount_cents bigint, check_number text,
               journal_entry_id uuid, entry_number bigint, entry_status text, bank_category text, cleared boolean,
               needs_support boolean, has_payee boolean, has_receipt boolean,
               personal_transfer_id uuid, classification text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.vs_fin_can_read() THEN
    RAISE EXCEPTION 'No finance access' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT t.id, t.posted_on, t.description, t.memo, t.amount_cents, t.check_number,
    m.journal_entry_id, e.entry_number, e.status, m.bank_category, s.cleared,
    s.needs_support, s.has_payee, s.has_receipt, pt.id, pt.classification
  FROM public.vs_fin_bank_transactions t
  LEFT JOIN public.vs_fin_bank_matches m ON m.bank_transaction_id = t.id AND m.active
  LEFT JOIN public.vs_fin_journal_entries e ON e.id = m.journal_entry_id
  LEFT JOIN public.vs_fin_personal_transfers pt ON pt.bank_transaction_id = t.id
  CROSS JOIN LATERAL vs_private.fin_outflow_support(t.id) s
  WHERE t.bank_account_id = p_bank_account_id
    AND t.posted_on >= date_trunc('month', p_month)::date
    AND t.posted_on < (date_trunc('month', p_month) + interval '1 month')::date
  ORDER BY t.posted_on, t.source_key;
END $$;

-- ─── Bank lines cannot arrive in a closed or reconciled month ───────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_reconciliations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_account_id uuid NOT NULL REFERENCES public.vs_fin_bank_accounts(id),
  period_month date NOT NULL CHECK (extract(day FROM period_month) = 1),
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'prepared', 'signed_off', 'reopened')),
  statement_beginning_cents bigint,
  statement_ending_cents bigint NOT NULL,
  bank_lines_count integer NOT NULL DEFAULT 0,
  bank_lines_net_cents bigint NOT NULL DEFAULT 0,
  uncleared_count integer NOT NULL DEFAULT 0,
  book_balance_cents bigint,
  outstanding_net_cents bigint,
  difference_cents bigint,
  problems text[] NOT NULL DEFAULT ARRAY[]::text[],
  note text,
  prepared_by uuid,
  prepared_at timestamptz,
  signed_off_by uuid,
  signed_off_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bank_account_id, period_month),
  CONSTRAINT vs_fin_recon_not_self_signed CHECK (signed_off_by IS NULL OR signed_off_by IS DISTINCT FROM prepared_by),
  CONSTRAINT vs_fin_recon_signed_is_clean CHECK (status <> 'signed_off' OR (
    signed_off_by IS NOT NULL AND signed_off_at IS NOT NULL AND difference_cents = 0
    AND uncleared_count = 0 AND cardinality(problems) = 0))
);

CREATE TABLE IF NOT EXISTS public.vs_fin_reconciliation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reconciliation_id uuid NOT NULL REFERENCES public.vs_fin_reconciliations(id),
  action text NOT NULL CHECK (action IN ('prepared', 'signed_off', 'reopened')),
  actor uuid DEFAULT auth.uid(),
  reason text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS vs_fin_append_only ON public.vs_fin_reconciliation_events;
CREATE TRIGGER vs_fin_append_only BEFORE UPDATE OR DELETE ON public.vs_fin_reconciliation_events
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_append_only();

-- A signed reconciliation is locked. Only the reopen function may change it.
CREATE OR REPLACE FUNCTION vs_private.fin_recon_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Reconciliations are kept for the record' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'signed_off' AND NOT (
       NEW.status = 'reopened' AND current_setting('vs_fin.recon_reopen', true) = OLD.id::text
       AND NEW.statement_ending_cents = OLD.statement_ending_cents
       AND NEW.statement_beginning_cents IS NOT DISTINCT FROM OLD.statement_beginning_cents) THEN
    RAISE EXCEPTION 'A signed-off reconciliation is locked; an approver must reopen it' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.bank_account_id IS DISTINCT FROM OLD.bank_account_id OR NEW.period_month IS DISTINCT FROM OLD.period_month THEN
    RAISE EXCEPTION 'A reconciliation cannot move to another account or month' USING ERRCODE = 'check_violation';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS vs_fin_recon_guard ON public.vs_fin_reconciliations;
CREATE TRIGGER vs_fin_recon_guard BEFORE UPDATE OR DELETE ON public.vs_fin_reconciliations
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_recon_guard();

CREATE OR REPLACE FUNCTION vs_private.fin_bank_txn_arrival()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- A re-run of an earlier load skips rows already present (ON CONFLICT DO NOTHING).
  IF EXISTS (SELECT 1 FROM public.vs_fin_bank_transactions
             WHERE bank_account_id = NEW.bank_account_id AND source_key = NEW.source_key) THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.vs_fin_bank_accounts WHERE id = NEW.bank_account_id AND ownership = 'organization') THEN
    RAISE EXCEPTION 'Bank lines are imported only for our own accounts, not personal accounts' USING ERRCODE = 'check_violation';
  END IF;
  IF public.vs_fin_period_is_closed(NEW.posted_on) THEN
    RAISE EXCEPTION 'Bank line dated % is in a closed month', NEW.posted_on USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vs_fin_reconciliations r WHERE r.bank_account_id = NEW.bank_account_id
             AND r.period_month = date_trunc('month', NEW.posted_on)::date AND r.status = 'signed_off') THEN
    RAISE EXCEPTION 'Bank line dated % is in a month whose reconciliation is signed off', NEW.posted_on
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS vs_fin_bank_txn_arrival ON public.vs_fin_bank_transactions;
CREATE TRIGGER vs_fin_bank_txn_arrival BEFORE INSERT ON public.vs_fin_bank_transactions
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_bank_txn_arrival();

-- ─── Import (any bank) ──────────────────────────────────────────────────────

-- p_lines: [{source_key, posted_on, description, memo, amount_cents, txn_type,
--            check_number, running_balance_cents, bank_reference}]
CREATE OR REPLACE FUNCTION public.vs_fin_import_bank_lines(p_bank_account_id uuid, p_source_file text,
  p_sha256 text, p_lines jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  b public.vs_fin_bank_accounts%ROWTYPE;
  v_batch uuid;
  v_key text;
  v_total integer;
  v_inserted integer;
BEGIN
  IF NOT public.vs_fin_can_setup() THEN
    RAISE EXCEPTION 'Only the finance admin or bookkeeper can import bank lines' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO b FROM public.vs_fin_bank_accounts WHERE id = p_bank_account_id;
  IF NOT FOUND OR b.ownership <> 'organization' THEN
    RAISE EXCEPTION 'Choose one of our bank accounts' USING ERRCODE = 'check_violation';
  END IF;
  IF p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'File fingerprint missing' USING ERRCODE = 'check_violation';
  END IF;
  IF jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'The file has no bank lines' USING ERRCODE = 'check_violation';
  END IF;
  v_key := 'upload:' || b.code || ':' || p_sha256;
  IF EXISTS (SELECT 1 FROM public.vs_fin_import_batches WHERE batch_key = v_key) THEN
    RETURN jsonb_build_object('batch_id', NULL, 'inserted', 0, 'skipped', jsonb_array_length(p_lines),
                              'already_imported', true);
  END IF;
  v_total := jsonb_array_length(p_lines);
  INSERT INTO public.vs_fin_import_batches (batch_key, source_kind, bank_account_id, source_file, source_sha256,
    row_count, period_start, period_end)
  SELECT v_key, 'bank_export', b.id, left(p_source_file, 300), p_sha256, 0,
    min((x->>'posted_on')::date), max((x->>'posted_on')::date)
  FROM jsonb_array_elements(p_lines) x
  RETURNING id INTO v_batch;

  WITH ins AS (
    INSERT INTO public.vs_fin_bank_transactions (bank_account_id, import_batch_id, source_key, posted_on, description,
      memo, amount_cents, txn_type, check_number, running_balance_cents, bank_reference)
    SELECT b.id, v_batch, x->>'source_key', (x->>'posted_on')::date, x->>'description', nullif(x->>'memo', ''),
      (x->>'amount_cents')::bigint, nullif(x->>'txn_type', ''), nullif(x->>'check_number', ''),
      (x->>'running_balance_cents')::bigint, nullif(x->>'bank_reference', '')
    FROM jsonb_array_elements(p_lines) x
    ON CONFLICT (bank_account_id, source_key) DO NOTHING
    RETURNING 1)
  SELECT count(*) INTO v_inserted FROM ins;
  UPDATE public.vs_fin_import_batches SET row_count = v_inserted WHERE id = v_batch;
  RETURN jsonb_build_object('batch_id', v_batch, 'inserted', v_inserted, 'skipped', v_total - v_inserted,
                            'already_imported', false);
END $$;

-- ─── Coding a bank line into a journal entry ────────────────────────────────

CREATE OR REPLACE FUNCTION vs_private.fin_check_category(p_category text, p_amount bigint, p_bank uuid,
  p_accounts uuid[], p_txn uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_category = 'expense' AND p_amount > 0 THEN
    RAISE EXCEPTION 'Money coming in cannot be coded as an expense' USING ERRCODE = 'check_violation';
  END IF;
  IF p_category = 'income' AND p_amount < 0 THEN
    RAISE EXCEPTION 'Money going out cannot be coded as income' USING ERRCODE = 'check_violation';
  END IF;
  IF p_category IN ('expense', 'income', 'other') AND EXISTS (
      SELECT 1 FROM public.vs_fin_bank_accounts ob WHERE ob.gl_account_id = ANY (p_accounts)) THEN
    RAISE EXCEPTION 'Money moved to another of our bank accounts is a transfer, not income or expense'
      USING ERRCODE = 'check_violation';
  END IF;
  IF p_category = 'own_transfer' AND EXISTS (
      SELECT 1 FROM unnest(p_accounts) a(id)
      WHERE NOT EXISTS (SELECT 1 FROM public.vs_fin_bank_accounts ob
                        WHERE ob.gl_account_id = a.id AND ob.id <> p_bank AND ob.ownership = 'organization')) THEN
    RAISE EXCEPTION 'A transfer between our accounts must go to another of our bank accounts'
      USING ERRCODE = 'check_violation';
  END IF;
  IF p_category = 'unknown_destination_transfer' AND EXISTS (
      SELECT 1 FROM unnest(p_accounts) a(id) JOIN public.vs_fin_accounts x ON x.id = a.id WHERE x.code <> '1190') THEN
    RAISE EXCEPTION 'A transfer to an unnamed account goes to 1190 Transfer - destination unknown'
      USING ERRCODE = 'check_violation';
  END IF;
  IF p_category = 'bank_fee' AND EXISTS (
      SELECT 1 FROM unnest(p_accounts) a(id) JOIN public.vs_fin_accounts x ON x.id = a.id WHERE x.code <> '5900') THEN
    RAISE EXCEPTION 'A bank fee goes to 5900 Bank fees' USING ERRCODE = 'check_violation';
  END IF;
  IF p_category = 'personal_transfer'
     AND NOT EXISTS (SELECT 1 FROM public.vs_fin_personal_transfers WHERE bank_transaction_id = p_txn) THEN
    RAISE EXCEPTION 'Flag the line as a personal-account transfer first' USING ERRCODE = 'check_violation';
  END IF;
END $$;

-- p_lines: [{account_id, fund_id, amount_cents (>0), functional_class, payee_id, description}]
-- The cash side is added automatically, split by fund, so every fund balances.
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
      functional_class, payee_id, description)
    VALUES (v_entry, v_n, (x->>'account_id')::uuid, (x->>'fund_id')::uuid,
      CASE WHEN t.amount_cents < 0 THEN (x->>'amount_cents')::bigint ELSE 0 END,
      CASE WHEN t.amount_cents > 0 THEN (x->>'amount_cents')::bigint ELSE 0 END,
      nullif(x->>'functional_class', ''), nullif(x->>'payee_id', '')::uuid, nullif(x->>'description', ''));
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

-- Net effect of an entry on one bank account's cash account (debit +, credit -).
CREATE OR REPLACE FUNCTION vs_private.fin_entry_cash_net(p_entry uuid, p_gl uuid)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(sum(debit_cents - credit_cents), 0)::bigint FROM public.vs_fin_journal_lines
  WHERE entry_id = p_entry AND account_id = p_gl
$$;

-- Matches bank lines to an entry already entered. For every bank account
-- involved, the bank lines must add up exactly to the entry's cash lines.
CREATE OR REPLACE FUNCTION public.vs_fin_match_bank_lines(p_entry uuid, p_txns uuid[], p_category text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  e public.vs_fin_journal_entries%ROWTYPE;
  r record;
  v_cash_accounts integer;
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot match bank lines' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO e FROM public.vs_fin_journal_entries WHERE id = p_entry;
  IF NOT FOUND THEN RAISE EXCEPTION 'Entry not found' USING ERRCODE = 'no_data_found'; END IF;
  IF e.status = 'rejected' OR e.reversed_by_entry_id IS NOT NULL OR e.source_type = 'reversal' THEN
    RAISE EXCEPTION 'Rejected, reversed and reversing entries cannot be matched' USING ERRCODE = 'check_violation';
  END IF;
  IF e.status = 'draft' AND e.entered_by IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Only the person who entered a draft can match it' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF coalesce(cardinality(p_txns), 0) = 0 THEN
    RAISE EXCEPTION 'Choose at least one bank line' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT count(*) FROM public.vs_fin_bank_transactions WHERE id = ANY (p_txns)) <> cardinality(p_txns) THEN
    RAISE EXCEPTION 'Bank line not found' USING ERRCODE = 'no_data_found';
  END IF;
  PERFORM vs_private.fin_end_stale_matches(p_txns);
  IF EXISTS (SELECT 1 FROM public.vs_fin_bank_matches m
             JOIN public.vs_fin_journal_entries x ON x.id = m.journal_entry_id
             WHERE m.active AND (m.bank_transaction_id = ANY (p_txns) OR m.journal_entry_id = p_entry)) THEN
    RAISE EXCEPTION 'A bank line or the entry is already matched; end that match first' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vs_fin_bank_transactions WHERE id = ANY (p_txns)
             AND public.vs_fin_period_is_closed(posted_on)) THEN
    RAISE EXCEPTION 'A bank line is in a closed month' USING ERRCODE = 'check_violation';
  END IF;
  FOR r IN
    SELECT b.id AS bank_id, b.code, b.gl_account_id, sum(t.amount_cents)::bigint AS bank_total
    FROM public.vs_fin_bank_transactions t JOIN public.vs_fin_bank_accounts b ON b.id = t.bank_account_id
    WHERE t.id = ANY (p_txns) GROUP BY b.id, b.code, b.gl_account_id
  LOOP
    IF r.gl_account_id IS NULL THEN
      RAISE EXCEPTION 'Bank account % has no ledger cash account yet', r.code USING ERRCODE = 'check_violation';
    END IF;
    IF vs_private.fin_entry_cash_net(p_entry, r.gl_account_id) <> r.bank_total THEN
      RAISE EXCEPTION 'The entry moves % through % but the bank lines total %',
        vs_private.fin_money(vs_private.fin_entry_cash_net(p_entry, r.gl_account_id)), r.code,
        vs_private.fin_money(r.bank_total) USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  -- Every bank cash account the entry touches must be covered by these lines.
  SELECT count(*) INTO v_cash_accounts FROM public.vs_fin_bank_accounts b
    WHERE b.gl_account_id IS NOT NULL AND vs_private.fin_entry_cash_net(p_entry, b.gl_account_id) <> 0
      AND NOT EXISTS (SELECT 1 FROM public.vs_fin_bank_transactions t WHERE t.id = ANY (p_txns) AND t.bank_account_id = b.id);
  IF v_cash_accounts > 0 THEN
    RAISE EXCEPTION 'The entry also moves cash in another bank account; include that bank line too'
      USING ERRCODE = 'check_violation';
  END IF;
  IF p_category NOT IN ('expense', 'income', 'own_transfer', 'unknown_destination_transfer', 'personal_transfer',
                        'bank_fee', 'other') THEN
    RAISE EXCEPTION 'Unknown category' USING ERRCODE = 'check_violation';
  END IF;
  IF p_category = 'own_transfer' AND (SELECT count(DISTINCT bank_account_id) FROM public.vs_fin_bank_transactions
                                      WHERE id = ANY (p_txns)) < 2 THEN
    RAISE EXCEPTION 'A transfer between our accounts is matched to the line on each account' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.vs_fin_bank_matches (bank_transaction_id, journal_entry_id, bank_category, match_kind)
  SELECT unnest(p_txns), p_entry, p_category, 'matched_existing_entry';
END $$;

-- Transfer between two of our accounts: one entry, matched to both bank lines.
CREATE OR REPLACE FUNCTION public.vs_fin_record_own_transfer(p_out_txn uuid, p_in_txn uuid, p_fund uuid, p_memo text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  o public.vs_fin_bank_transactions%ROWTYPE;
  i public.vs_fin_bank_transactions%ROWTYPE;
  ob public.vs_fin_bank_accounts%ROWTYPE;
  ib public.vs_fin_bank_accounts%ROWTYPE;
  v_entry uuid;
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot record transfers' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO o FROM public.vs_fin_bank_transactions WHERE id = p_out_txn;
  SELECT * INTO i FROM public.vs_fin_bank_transactions WHERE id = p_in_txn;
  IF o.id IS NULL OR i.id IS NULL THEN RAISE EXCEPTION 'Bank line not found' USING ERRCODE = 'no_data_found'; END IF;
  IF o.amount_cents >= 0 OR i.amount_cents <> -o.amount_cents THEN
    RAISE EXCEPTION 'Pick the money-out line and the matching money-in line of the same amount' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO ob FROM public.vs_fin_bank_accounts WHERE id = o.bank_account_id;
  SELECT * INTO ib FROM public.vs_fin_bank_accounts WHERE id = i.bank_account_id;
  IF ob.id = ib.id THEN RAISE EXCEPTION 'Both lines are on the same account' USING ERRCODE = 'check_violation'; END IF;
  IF ob.gl_account_id IS NULL OR ib.gl_account_id IS NULL THEN
    RAISE EXCEPTION 'Both bank accounts need a ledger cash account first' USING ERRCODE = 'check_violation';
  END IF;
  IF public.vs_fin_period_is_closed(o.posted_on) OR public.vs_fin_period_is_closed(i.posted_on) THEN
    RAISE EXCEPTION 'A bank line is in a closed month' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM vs_private.fin_end_stale_matches(ARRAY[p_out_txn, p_in_txn]);
  IF EXISTS (SELECT 1 FROM public.vs_fin_bank_matches WHERE active AND bank_transaction_id IN (p_out_txn, p_in_txn)) THEN
    RAISE EXCEPTION 'A bank line is already coded; end that match first' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.vs_fin_journal_entries (entry_date, memo, source_type, source_id, source_ref, entered_by)
  VALUES (o.posted_on, coalesce(nullif(btrim(coalesce(p_memo, '')), ''), 'Transfer ' || ob.code || ' to ' || ib.code),
          'bank_transaction', o.id, ob.code || ' ' || o.source_key, auth.uid())
  RETURNING id INTO v_entry;
  INSERT INTO public.vs_fin_journal_lines (entry_id, line_no, account_id, fund_id, debit_cents, credit_cents, bank_transaction_id, description)
  VALUES (v_entry, 1, ib.gl_account_id, p_fund, i.amount_cents, 0, i.id, 'Transfer in'),
         (v_entry, 2, ob.gl_account_id, p_fund, 0, -o.amount_cents, o.id, 'Transfer out');
  INSERT INTO public.vs_fin_bank_matches (bank_transaction_id, journal_entry_id, bank_category, match_kind)
  VALUES (p_out_txn, v_entry, 'own_transfer', 'coded_from_bank_line'), (p_in_txn, v_entry, 'own_transfer', 'coded_from_bank_line');
  RETURN v_entry;
END $$;

-- Ends every match of an entry (the entry itself is reversed separately if posted).
CREATE OR REPLACE FUNCTION public.vs_fin_unmatch_entry(p_entry uuid, p_reason text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_n integer;
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot change bank matches' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF btrim(coalesce(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Say why the match is being ended' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vs_fin_bank_matches m JOIN public.vs_fin_bank_transactions t ON t.id = m.bank_transaction_id
             WHERE m.journal_entry_id = p_entry AND m.active AND (public.vs_fin_period_is_closed(t.posted_on)
               OR EXISTS (SELECT 1 FROM public.vs_fin_reconciliations r WHERE r.bank_account_id = t.bank_account_id
                          AND r.period_month = date_trunc('month', t.posted_on)::date AND r.status = 'signed_off'))) THEN
    RAISE EXCEPTION 'A matched bank line is in a closed or signed-off month' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.vs_fin_bank_matches SET active = false, ended_at = now(), ended_by = auth.uid(), end_reason = btrim(p_reason)
    WHERE journal_entry_id = p_entry AND active;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;

-- ─── Reconciliation ─────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION vs_private.fin_recon_compute(p_bank uuid, p_month date, p_beginning bigint, p_ending bigint,
  OUT lines_count integer, OUT lines_net bigint, OUT uncleared integer, OUT book bigint, OUT outstanding bigint,
  OUT difference bigint, OUT problems text[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  b public.vs_fin_bank_accounts%ROWTYPE;
  v_start date := date_trunc('month', p_month)::date;
  v_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_stmt bigint;
  v_prior bigint;
  v_late integer;
  v_mismatch integer;
BEGIN
  problems := ARRAY[]::text[];
  SELECT * INTO b FROM public.vs_fin_bank_accounts WHERE id = p_bank;
  IF NOT FOUND OR b.ownership <> 'organization' THEN
    problems := ARRAY['Not one of our bank accounts']; RETURN;
  END IF;
  SELECT count(*), coalesce(sum(amount_cents), 0) INTO lines_count, lines_net
    FROM public.vs_fin_bank_transactions WHERE bank_account_id = p_bank AND posted_on BETWEEN v_start AND v_end;
  SELECT count(*) INTO uncleared FROM public.vs_fin_bank_transactions t
    WHERE t.bank_account_id = p_bank AND t.posted_on <= v_end AND vs_private.fin_cleared_entry(t.id) IS NULL;
  IF uncleared > 0 THEN
    problems := problems || format('%s bank line(s) through %s are not coded to a posted entry', uncleared, v_end);
  END IF;
  IF b.gl_account_id IS NULL THEN
    problems := problems || 'This bank account has no ledger cash account yet'::text;
    RETURN;
  END IF;
  -- Book balance: posted cash lines through month end.
  SELECT coalesce(sum(l.debit_cents - l.credit_cents), 0) INTO book
    FROM public.vs_fin_journal_lines l JOIN public.vs_fin_journal_entries e ON e.id = l.entry_id
    WHERE l.account_id = b.gl_account_id AND e.status = 'posted' AND e.entry_date <= v_end;
  -- Outstanding: posted cash lines the bank has not shown yet (opening balances excluded).
  SELECT coalesce(sum(l.debit_cents - l.credit_cents), 0) INTO outstanding
    FROM public.vs_fin_journal_lines l JOIN public.vs_fin_journal_entries e ON e.id = l.entry_id
    WHERE l.account_id = b.gl_account_id AND e.status = 'posted' AND e.entry_date <= v_end
      AND e.source_type <> 'opening_balance'
      AND NOT EXISTS (SELECT 1 FROM public.vs_fin_bank_matches m JOIN public.vs_fin_bank_transactions t ON t.id = m.bank_transaction_id
                      WHERE m.journal_entry_id = e.id AND m.active AND t.bank_account_id = p_bank AND t.posted_on <= v_end);
  difference := book - (p_ending + outstanding);
  IF difference <> 0 THEN
    problems := problems || format('Books and bank differ by %s (book %s; bank %s; not yet on the bank statement %s)',
      vs_private.fin_money(difference), vs_private.fin_money(book), vs_private.fin_money(p_ending),
      vs_private.fin_money(outstanding));
  END IF;
  SELECT count(*) INTO v_late FROM public.vs_fin_bank_transactions t
    JOIN public.vs_fin_bank_matches m ON m.bank_transaction_id = t.id AND m.active
    JOIN public.vs_fin_journal_entries e ON e.id = m.journal_entry_id
    WHERE t.bank_account_id = p_bank AND t.posted_on BETWEEN v_start AND v_end AND e.entry_date > v_end;
  IF v_late > 0 THEN
    problems := problems || format('%s bank line(s) are matched to entries dated after the month', v_late);
  END IF;
  SELECT count(*) INTO v_mismatch FROM (
    SELECT m.journal_entry_id, sum(t.amount_cents) AS bank_total
    FROM public.vs_fin_bank_matches m JOIN public.vs_fin_bank_transactions t ON t.id = m.bank_transaction_id
    WHERE m.active AND t.bank_account_id = p_bank AND t.posted_on BETWEEN v_start AND v_end
    GROUP BY m.journal_entry_id) x
    WHERE vs_private.fin_entry_cash_net(x.journal_entry_id, b.gl_account_id) <> x.bank_total;
  IF v_mismatch > 0 THEN
    problems := problems || format('%s entr(ies) no longer equal their matched bank lines', v_mismatch);
  END IF;
  IF p_beginning IS NOT NULL AND p_beginning + lines_net <> p_ending THEN
    problems := problems || format('Statement beginning %s plus imported lines %s is %s, not the ending %s; a bank line may be missing',
      vs_private.fin_money(p_beginning), vs_private.fin_money(lines_net), vs_private.fin_money(p_beginning + lines_net),
      vs_private.fin_money(p_ending));
  END IF;
  SELECT ending_cents INTO v_stmt FROM public.vs_fin_bank_statements
    WHERE bank_account_id = p_bank AND period_month = v_start AND ending_cents IS NOT NULL
    ORDER BY verified_against_original DESC, source LIMIT 1;
  IF v_stmt IS NOT NULL AND v_stmt <> p_ending THEN
    problems := problems || format('The imported statement shows an ending balance of %s', vs_private.fin_money(v_stmt));
  END IF;
  SELECT statement_ending_cents INTO v_prior FROM public.vs_fin_reconciliations
    WHERE bank_account_id = p_bank AND period_month = (v_start - interval '1 month')::date AND status = 'signed_off';
  IF v_prior IS NOT NULL AND p_beginning IS NOT NULL AND v_prior <> p_beginning THEN
    problems := problems || format('Last month''s signed ending balance was %s', vs_private.fin_money(v_prior));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_prepare_reconciliation(p_bank uuid, p_month date, p_beginning bigint,
  p_ending bigint, p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_month date := date_trunc('month', p_month)::date;
  c record;
  v_id uuid;
  v_status text;
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Your finance role cannot prepare reconciliations' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_ending IS NULL THEN
    RAISE EXCEPTION 'Enter the statement ending balance' USING ERRCODE = 'check_violation';
  END IF;
  IF public.vs_fin_period_is_closed(v_month) THEN
    RAISE EXCEPTION '% is closed', to_char(v_month, 'YYYY-MM') USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vs_fin_reconciliations WHERE bank_account_id = p_bank AND period_month = v_month
             AND status = 'signed_off') THEN
    RAISE EXCEPTION 'This reconciliation is signed off; an approver must reopen it first' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO c FROM vs_private.fin_recon_compute(p_bank, v_month, p_beginning, p_ending);
  IF c.problems = ARRAY['Not one of our bank accounts'] THEN
    RAISE EXCEPTION 'Choose one of our bank accounts' USING ERRCODE = 'check_violation';
  END IF;
  v_status := CASE WHEN cardinality(c.problems) = 0 AND c.difference = 0 THEN 'prepared' ELSE 'in_progress' END;
  INSERT INTO public.vs_fin_reconciliations AS r (bank_account_id, period_month, status, statement_beginning_cents,
    statement_ending_cents, bank_lines_count, bank_lines_net_cents, uncleared_count, book_balance_cents,
    outstanding_net_cents, difference_cents, problems, note, prepared_by, prepared_at)
  VALUES (p_bank, v_month, v_status, p_beginning, p_ending, c.lines_count, c.lines_net, c.uncleared, c.book,
    c.outstanding, c.difference, c.problems, p_note, auth.uid(), now())
  ON CONFLICT (bank_account_id, period_month) DO UPDATE SET
    status = EXCLUDED.status, statement_beginning_cents = EXCLUDED.statement_beginning_cents,
    statement_ending_cents = EXCLUDED.statement_ending_cents, bank_lines_count = EXCLUDED.bank_lines_count,
    bank_lines_net_cents = EXCLUDED.bank_lines_net_cents, uncleared_count = EXCLUDED.uncleared_count,
    book_balance_cents = EXCLUDED.book_balance_cents, outstanding_net_cents = EXCLUDED.outstanding_net_cents,
    difference_cents = EXCLUDED.difference_cents, problems = EXCLUDED.problems, note = EXCLUDED.note,
    prepared_by = auth.uid(), prepared_at = now(), signed_off_by = NULL, signed_off_at = NULL
  RETURNING id INTO v_id;
  INSERT INTO public.vs_fin_reconciliation_events (reconciliation_id, action, reason) VALUES (v_id, 'prepared', p_note);
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_signoff_reconciliation(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r public.vs_fin_reconciliations%ROWTYPE;
  c record;
BEGIN
  IF NOT public.vs_fin_has_role('approver') THEN
    RAISE EXCEPTION 'Only an approver can sign off a reconciliation' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO r FROM public.vs_fin_reconciliations WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reconciliation not found' USING ERRCODE = 'no_data_found'; END IF;
  IF r.status <> 'prepared' THEN
    RAISE EXCEPTION 'Only a prepared reconciliation with no differences can be signed off' USING ERRCODE = 'check_violation';
  END IF;
  IF r.prepared_by = auth.uid() THEN
    RAISE EXCEPTION 'You cannot sign off a reconciliation you prepared' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF public.vs_fin_period_is_closed(r.period_month) THEN
    RAISE EXCEPTION 'The month is closed' USING ERRCODE = 'check_violation';
  END IF;
  -- Re-check now: something may have changed since it was prepared.
  SELECT * INTO c FROM vs_private.fin_recon_compute(r.bank_account_id, r.period_month, r.statement_beginning_cents,
    r.statement_ending_cents);
  IF cardinality(c.problems) > 0 OR c.difference <> 0 THEN
    RAISE EXCEPTION 'Things changed since it was prepared: %', array_to_string(c.problems, '; ')
      USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.vs_fin_reconciliations SET status = 'signed_off', signed_off_by = auth.uid(), signed_off_at = now(),
    bank_lines_count = c.lines_count, bank_lines_net_cents = c.lines_net, uncleared_count = c.uncleared,
    book_balance_cents = c.book, outstanding_net_cents = c.outstanding, difference_cents = c.difference,
    problems = c.problems
  WHERE id = p_id;
  INSERT INTO public.vs_fin_reconciliation_events (reconciliation_id, action) VALUES (p_id, 'signed_off');
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_reopen_reconciliation(p_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.vs_fin_reconciliations%ROWTYPE;
BEGIN
  IF NOT public.vs_fin_has_role('approver') THEN
    RAISE EXCEPTION 'Only an approver can reopen a reconciliation' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF btrim(coalesce(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Say why the reconciliation is being reopened' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO r FROM public.vs_fin_reconciliations WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reconciliation not found' USING ERRCODE = 'no_data_found'; END IF;
  IF r.status <> 'signed_off' THEN
    RAISE EXCEPTION 'Only a signed-off reconciliation can be reopened' USING ERRCODE = 'check_violation';
  END IF;
  IF public.vs_fin_period_is_closed(r.period_month) THEN
    RAISE EXCEPTION 'Reopen the month first' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM set_config('vs_fin.recon_reopen', p_id::text, true);
  UPDATE public.vs_fin_reconciliations SET status = 'reopened' WHERE id = p_id;
  PERFORM set_config('vs_fin.recon_reopen', '', true);
  INSERT INTO public.vs_fin_reconciliation_events (reconciliation_id, action, reason) VALUES (p_id, 'reopened', btrim(p_reason));
END $$;

-- ─── Close lock ─────────────────────────────────────────────────────────────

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

  -- Every one of our bank accounts with activity or a statement this month must be reconciled and signed.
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

  -- Outflows must have payee + receipt + a coded account and fund.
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
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_close_blockers(p_month date)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.vs_fin_can_read() THEN
    RAISE EXCEPTION 'No finance access' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN vs_private.fin_close_blockers(p_month);
END $$;

-- Replaces the Phase 1 version: same roles, plus the banking close lock.
CREATE OR REPLACE FUNCTION public.vs_fin_close_period(p_month date, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_month date := date_trunc('month', p_month)::date;
  v_blockers text[];
BEGIN
  IF NOT public.vs_fin_has_role('approver', 'bookkeeper') THEN
    RAISE EXCEPTION 'Only an approver or the bookkeeper can close a month' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF public.vs_fin_period_is_closed(v_month) THEN
    RAISE EXCEPTION '% is already closed', to_char(v_month, 'YYYY-MM') USING ERRCODE = 'check_violation';
  END IF;
  v_blockers := vs_private.fin_close_blockers(v_month);
  IF cardinality(v_blockers) > 0 THEN
    RAISE EXCEPTION '% cannot close: %', to_char(v_month, 'YYYY-MM'), array_to_string(v_blockers, '; ')
      USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.vs_fin_periods AS p (period_month, status, closed_at, closed_by, close_note)
  VALUES (v_month, 'closed', now(), auth.uid(), p_note)
  ON CONFLICT (period_month) DO UPDATE
    SET status = 'closed', closed_at = now(), closed_by = auth.uid(), close_note = p_note;
  INSERT INTO public.vs_fin_period_events (period_month, action, reason) VALUES (v_month, 'close', p_note);
END $$;

-- ─── Storage: board approvals folder ────────────────────────────────────────

DO $$
BEGIN
  IF to_regclass('storage.objects') IS NULL THEN
    RAISE NOTICE 'storage schema not present; skipping finance bucket policy';
    RETURN;
  END IF;
  EXECUTE 'DROP POLICY IF EXISTS vs_finance_insert ON storage.objects';
  EXECUTE $p$CREATE POLICY vs_finance_insert ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
      bucket_id = 'vs-finance'
      AND public.vs_fin_can_enter()
      AND position('..' in name) = 0
      AND name ~ '^(payees|checks|receipts|approvals)/[a-z0-9-]+/[A-Za-z0-9._-]+$'
    )$p$;
END $$;

-- ─── Privileges, row-level security, audit ──────────────────────────────────

REVOKE ALL ON FUNCTION vs_private.fin_money(bigint), vs_private.fin_cleared_entry(uuid),
  vs_private.fin_end_stale_matches(uuid[]), vs_private.fin_personal_transfer_problems(uuid),
  vs_private.fin_outflow_support(uuid), vs_private.fin_entry_cash_net(uuid, uuid),
  vs_private.fin_recon_compute(uuid, date, bigint, bigint), vs_private.fin_close_blockers(date),
  vs_private.fin_check_category(text, bigint, uuid, uuid[], uuid), vs_private.fin_pt_account_fits(text, text, text)
  FROM PUBLIC;

REVOKE ALL ON FUNCTION public.vs_fin_ensure_bank_gl_accounts(), public.vs_fin_personal_transfer_problems(uuid),
  public.vs_fin_flag_personal_transfer(uuid, uuid, text), public.vs_fin_classify_personal_transfer(uuid, text, text, uuid),
  public.vs_fin_personal_transfer_candidates(), public.vs_fin_officer_summary(), public.vs_fin_bank_lines(uuid, date),
  public.vs_fin_import_bank_lines(uuid, text, text, jsonb), public.vs_fin_code_bank_line(uuid, text, text, jsonb),
  public.vs_fin_match_bank_lines(uuid, uuid[], text), public.vs_fin_record_own_transfer(uuid, uuid, uuid, text),
  public.vs_fin_unmatch_entry(uuid, text), public.vs_fin_prepare_reconciliation(uuid, date, bigint, bigint, text),
  public.vs_fin_signoff_reconciliation(uuid), public.vs_fin_reopen_reconciliation(uuid, text),
  public.vs_fin_close_blockers(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vs_fin_ensure_bank_gl_accounts(), public.vs_fin_personal_transfer_problems(uuid),
  public.vs_fin_flag_personal_transfer(uuid, uuid, text), public.vs_fin_classify_personal_transfer(uuid, text, text, uuid),
  public.vs_fin_personal_transfer_candidates(), public.vs_fin_officer_summary(), public.vs_fin_bank_lines(uuid, date),
  public.vs_fin_import_bank_lines(uuid, text, text, jsonb), public.vs_fin_code_bank_line(uuid, text, text, jsonb),
  public.vs_fin_match_bank_lines(uuid, uuid[], text), public.vs_fin_record_own_transfer(uuid, uuid, uuid, text),
  public.vs_fin_unmatch_entry(uuid, text), public.vs_fin_prepare_reconciliation(uuid, date, bigint, bigint, text),
  public.vs_fin_signoff_reconciliation(uuid), public.vs_fin_reopen_reconciliation(uuid, text),
  public.vs_fin_close_blockers(date) TO authenticated, service_role;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['vs_fin_bank_matches', 'vs_fin_personal_transfers', 'vs_fin_reconciliations',
    'vs_fin_reconciliation_events']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    -- Written only by the functions above.
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS vs_fin_read ON public.%I', t);
    EXECUTE format('CREATE POLICY vs_fin_read ON public.%I FOR SELECT TO authenticated USING (public.vs_fin_can_read())', t);
    EXECUTE format('DROP TRIGGER IF EXISTS vs_audit ON public.%I', t);
    EXECUTE format('CREATE TRIGGER vs_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION vs_private.audit_row_change()', t);
  END LOOP;
END $$;

-- Existing bank accounts get their ledger cash accounts now (no-op when there are none).
SELECT public.vs_fin_ensure_bank_gl_accounts();
