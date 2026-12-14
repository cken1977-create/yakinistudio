-- VIZIONZ SANKOFA · Accounting Phase 0 (1/2) · Finance foundation
--
-- Setup tables for the in-house books approved Dec 14 2026 (plan v2, Dec 11).
-- This file only creates structure. It holds no Vizionz Sankofa records; the
-- real records are loaded later from separate, ordered SQL files that are not
-- kept in this repository.
--
-- What is here (Phase 0 only):
--   vs_fin_members          who can use the books and in which finance role
--   vs_fin_settings         one row: fiscal year start, books start date
--   vs_fin_accounts         chart of accounts (seeded by 2/2)
--   vs_fin_funds            Unrestricted Operating + one fund per grant
--   vs_fin_bank_accounts    organization bank accounts (last 4 digits only)
--   vs_fin_import_batches   one row per source file loaded
--   vs_fin_bank_statements  monthly statement balances per account
--   vs_fin_bank_transactions raw bank lines as the bank reported them
--   vs_fin_payees           landlords, vendors and other payees (folders)
--   vs_fin_payee_tax_ids    encrypted tax IDs (no direct access)
--   vs_fin_checks           checks written, with payee or "unknown"
--   vs_fin_documents        W-9s, leases, check images (private storage bucket)
--
-- Not here (later phases): journal entries and posting, periods and close
-- locks, reconciliation, requisitions, upload links, reports.
--
-- Finance roles (separate from the participant access_role):
--   finance_admin  manages finance members and settings
--   approver       approves spending and documents (executive director)
--   enterer        enters payees, receipts and documents
--   bookkeeper     enters, imports and reconciles; cannot approve
--   reviewer       read-only (board / treasurer)
-- No one may approve a document they entered themselves.
-- Nobody gets finance access until a row is added to vs_fin_members.
--
-- Safe to run more than once.

CREATE SCHEMA IF NOT EXISTS vs_private;

-- ─── Finance members and role helpers ───────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_members (
  user_id uuid PRIMARY KEY REFERENCES public.vs_operators(user_id) ON DELETE CASCADE,
  finance_role text NOT NULL
    CHECK (finance_role IN ('finance_admin', 'approver', 'enterer', 'bookkeeper', 'reviewer')),
  granted_by uuid DEFAULT auth.uid(),
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  notes text
);

CREATE OR REPLACE FUNCTION public.vs_fin_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.finance_role
  FROM public.vs_fin_members m
  JOIN public.vs_operators o ON o.user_id = m.user_id
  WHERE m.user_id = auth.uid()
    AND m.revoked_at IS NULL
    AND o.revoked_at IS NULL
    AND o.role <> 'pending'
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.vs_fin_has_role(VARIADIC roles text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(public.vs_fin_role() = ANY (roles), false)
$$;

CREATE OR REPLACE FUNCTION public.vs_fin_can_read()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.vs_fin_role() IS NOT NULL
$$;

-- Enter payees, documents and receipts.
CREATE OR REPLACE FUNCTION public.vs_fin_can_enter()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.vs_fin_has_role('finance_admin', 'approver', 'enterer', 'bookkeeper')
$$;

-- Chart of accounts, funds, bank accounts, imports.
CREATE OR REPLACE FUNCTION public.vs_fin_can_setup()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.vs_fin_has_role('finance_admin', 'bookkeeper')
$$;

-- Approve something entered by p_entered_by. Only an approver, never their own.
CREATE OR REPLACE FUNCTION public.vs_fin_can_approve(p_entered_by uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.vs_fin_has_role('approver')
     AND auth.uid() IS NOT NULL
     AND p_entered_by IS DISTINCT FROM auth.uid()
$$;

REVOKE ALL ON FUNCTION public.vs_fin_role(), public.vs_fin_has_role(text[]),
  public.vs_fin_can_read(), public.vs_fin_can_enter(), public.vs_fin_can_setup(),
  public.vs_fin_can_approve(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vs_fin_role(), public.vs_fin_has_role(text[]),
  public.vs_fin_can_read(), public.vs_fin_can_enter(), public.vs_fin_can_setup(),
  public.vs_fin_can_approve(uuid) TO authenticated, service_role;

ALTER TABLE public.vs_fin_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vs_fin_members FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.vs_fin_members TO authenticated;
REVOKE DELETE, TRUNCATE ON public.vs_fin_members FROM authenticated;

DROP POLICY IF EXISTS vs_fin_members_select ON public.vs_fin_members;
CREATE POLICY vs_fin_members_select ON public.vs_fin_members
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.vs_fin_has_role('finance_admin'));
-- A finance admin manages other people's finance roles, never their own.
DROP POLICY IF EXISTS vs_fin_members_insert ON public.vs_fin_members;
CREATE POLICY vs_fin_members_insert ON public.vs_fin_members
  FOR INSERT TO authenticated
  WITH CHECK (public.vs_fin_has_role('finance_admin') AND user_id <> auth.uid());
DROP POLICY IF EXISTS vs_fin_members_update ON public.vs_fin_members;
CREATE POLICY vs_fin_members_update ON public.vs_fin_members
  FOR UPDATE TO authenticated
  USING (public.vs_fin_has_role('finance_admin') AND user_id <> auth.uid())
  WITH CHECK (public.vs_fin_has_role('finance_admin') AND user_id <> auth.uid());

-- ─── Shared trigger helpers ─────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION vs_private.fin_touch_updated()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- ─── Settings (single row) ──────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  fiscal_year_start_month smallint CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
  books_start_date date,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid DEFAULT auth.uid()
);
COMMENT ON COLUMN public.vs_fin_settings.fiscal_year_start_month IS
  'NULL until Vizionz Sankofa confirms its fiscal year. Opening balances wait on this.';
INSERT INTO public.vs_fin_settings (id, notes)
VALUES (1, 'Fiscal year and books start date not confirmed yet.')
ON CONFLICT (id) DO NOTHING;

-- ─── Chart of accounts ──────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[0-9]{4}(-[0-9A-Za-z]+)?$'),
  name text NOT NULL CHECK (btrim(name) <> ''),
  account_type text NOT NULL
    CHECK (account_type IN ('asset', 'liability', 'net_assets', 'revenue', 'expense')),
  normal_balance text NOT NULL CHECK (normal_balance IN ('debit', 'credit')),
  subtype text,
  form_990_ref text,
  default_functional_class text
    CHECK (default_functional_class IN ('program', 'management', 'fundraising')),
  is_holding boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vs_fin_accounts_normal_balance_ok CHECK (
    (account_type IN ('asset', 'expense') AND normal_balance = 'debit')
    OR (account_type IN ('liability', 'net_assets', 'revenue') AND normal_balance = 'credit')
    OR coalesce(subtype, '') = 'contra')
);
COMMENT ON COLUMN public.vs_fin_accounts.is_holding IS
  'Holding / suspense account. Anything sitting here must be cleared before a month can close (Phase 2).';

-- ─── Funds ──────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_funds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9][a-z0-9-]*$'),
  name text NOT NULL CHECK (btrim(name) <> ''),
  restriction text NOT NULL
    CHECK (restriction IN ('without_donor_restrictions', 'with_donor_restrictions')),
  grant_id uuid UNIQUE REFERENCES public.grants(id) ON DELETE RESTRICT,
  restriction_confirmed boolean NOT NULL DEFAULT false,
  is_federal boolean,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vs_fin_funds_grant_restricted CHECK (
    grant_id IS NULL OR restriction = 'with_donor_restrictions')
);
COMMENT ON COLUMN public.vs_fin_funds.is_federal IS
  'NULL = not confirmed. True for federal or federal pass-through awards (SEFA).';

INSERT INTO public.vs_fin_funds (code, name, restriction, restriction_confirmed, notes)
VALUES ('unrestricted-operating', 'Unrestricted Operating', 'without_donor_restrictions', true,
  'General operating money with no donor or grant restriction.')
ON CONFLICT (code) DO NOTHING;

-- One restricted fund per awarded (or closed) grant. Safe to call again; it
-- only adds funds for grants that do not have one yet.
CREATE OR REPLACE FUNCTION public.vs_fin_ensure_grant_funds()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_count integer;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.vs_fin_can_setup() THEN
    RAISE EXCEPTION 'Only a finance admin or bookkeeper can create grant funds'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO public.vs_fin_funds (code, name, restriction, grant_id, notes)
  SELECT left('grant-' || trim(both '-' from regexp_replace(lower(g.slug), '[^a-z0-9]+', '-', 'g')), 60)
           || '-' || left(replace(g.id::text, '-', ''), 6),
         g.name, 'with_donor_restrictions', g.id,
         'Created from the grant record. Confirm restriction and federal status with the award document.'
  FROM public.grants g
  WHERE g.status IN ('awarded', 'closed')
    AND NOT EXISTS (SELECT 1 FROM public.vs_fin_funds f WHERE f.grant_id = g.id)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION public.vs_fin_ensure_grant_funds() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vs_fin_ensure_grant_funds() TO authenticated, service_role;

-- ─── Bank accounts ──────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_bank_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9][a-z0-9-]*$'),
  display_name text NOT NULL,
  institution text NOT NULL,
  account_last4 text NOT NULL CHECK (account_last4 ~ '^[0-9]{4}$'),
  account_kind text NOT NULL DEFAULT 'checking'
    CHECK (account_kind IN ('checking', 'savings', 'other')),
  gl_account_id uuid REFERENCES public.vs_fin_accounts(id),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'unknown')),
  opened_on date,
  closed_on date,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (institution, account_last4)
);
COMMENT ON TABLE public.vs_fin_bank_accounts IS
  'Organization bank accounts only. Full account numbers are never stored, only the last 4 digits.';

-- ─── Import batches ─────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_key text NOT NULL UNIQUE,
  source_kind text NOT NULL CHECK (source_kind IN (
    'bank_statement_ledger', 'bank_export', 'bank_statement_ocr', 'check_register',
    'payee_index', 'check_images', 'manual')),
  bank_account_id uuid REFERENCES public.vs_fin_bank_accounts(id),
  source_file text NOT NULL,
  source_sha256 text CHECK (source_sha256 IS NULL OR source_sha256 ~ '^[0-9a-f]{64}$'),
  row_count integer NOT NULL DEFAULT 0 CHECK (row_count >= 0),
  period_start date,
  period_end date,
  notes text,
  imported_at timestamptz NOT NULL DEFAULT now(),
  imported_by uuid DEFAULT auth.uid()
);

-- ─── Monthly statement balances ─────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_bank_statements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_account_id uuid NOT NULL REFERENCES public.vs_fin_bank_accounts(id),
  period_month date NOT NULL CHECK (extract(day FROM period_month) = 1),
  source text NOT NULL CHECK (source IN ('statement_text', 'statement_ocr', 'bank_export')),
  beginning_cents bigint,
  credits_cents bigint,
  debits_cents bigint,
  credits_count integer,
  debits_count integer,
  ending_cents bigint,
  ties boolean GENERATED ALWAYS AS (
    CASE WHEN beginning_cents IS NULL OR credits_cents IS NULL
           OR debits_cents IS NULL OR ending_cents IS NULL THEN NULL
         ELSE beginning_cents + credits_cents - debits_cents = ending_cents END) STORED,
  verified_against_original boolean NOT NULL DEFAULT false,
  import_batch_id uuid REFERENCES public.vs_fin_import_batches(id),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bank_account_id, period_month, source)
);
COMMENT ON COLUMN public.vs_fin_bank_statements.verified_against_original IS
  'False for OCR-read statements until someone checks them against the bank original.';

-- ─── Bank transactions (as the bank reported them) ──────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_bank_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_account_id uuid NOT NULL REFERENCES public.vs_fin_bank_accounts(id),
  import_batch_id uuid REFERENCES public.vs_fin_import_batches(id),
  source_key text NOT NULL,
  posted_on date NOT NULL,
  description text NOT NULL,
  memo text,
  amount_cents bigint NOT NULL CHECK (amount_cents <> 0),
  direction text GENERATED ALWAYS AS (CASE WHEN amount_cents > 0 THEN 'credit' ELSE 'debit' END) STORED,
  txn_type text,
  check_number text,
  running_balance_cents bigint,
  bank_reference text,
  statement_month text,
  source_category text,
  source_funder text,
  source_flag text,
  source_support_status text,
  payee_id uuid,
  review_status text NOT NULL DEFAULT 'unreviewed' CHECK (review_status IN ('unreviewed', 'reviewed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bank_account_id, source_key)
);
COMMENT ON COLUMN public.vs_fin_bank_transactions.amount_cents IS
  'Signed: money in is positive, money out is negative. Never edited after import.';
COMMENT ON COLUMN public.vs_fin_bank_transactions.source_category IS
  'Best-effort hint from the self-audit, not a book coding. Coding happens in the ledger (Phase 1-2).';
CREATE INDEX IF NOT EXISTS vs_fin_bank_txn_account_date_idx
  ON public.vs_fin_bank_transactions (bank_account_id, posted_on);
CREATE INDEX IF NOT EXISTS vs_fin_bank_txn_check_idx
  ON public.vs_fin_bank_transactions (bank_account_id, check_number) WHERE check_number IS NOT NULL;

-- What the bank said never changes after import.
CREATE OR REPLACE FUNCTION vs_private.fin_bank_txn_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.bank_account_id IS DISTINCT FROM OLD.bank_account_id
     OR NEW.import_batch_id IS DISTINCT FROM OLD.import_batch_id
     OR NEW.source_key IS DISTINCT FROM OLD.source_key
     OR NEW.posted_on IS DISTINCT FROM OLD.posted_on
     OR NEW.description IS DISTINCT FROM OLD.description
     OR NEW.memo IS DISTINCT FROM OLD.memo
     OR NEW.amount_cents IS DISTINCT FROM OLD.amount_cents
     OR NEW.check_number IS DISTINCT FROM OLD.check_number
     OR NEW.running_balance_cents IS DISTINCT FROM OLD.running_balance_cents
     OR NEW.bank_reference IS DISTINCT FROM OLD.bank_reference THEN
    RAISE EXCEPTION 'Imported bank lines cannot be changed; record a correction instead'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS vs_fin_bank_txn_immutable ON public.vs_fin_bank_transactions;
CREATE TRIGGER vs_fin_bank_txn_immutable BEFORE UPDATE ON public.vs_fin_bank_transactions
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_bank_txn_immutable();

-- ─── Payees (landlord / vendor folders) ─────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_payees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]*$'),
  display_name text NOT NULL CHECK (btrim(display_name) <> ''),
  legal_name text,
  payee_kind text NOT NULL CHECK (payee_kind IN (
    'landlord', 'vendor', 'contractor', 'individual', 'worker', 'government', 'other')),
  source_category text,
  form_1099_type text NOT NULL DEFAULT 'undetermined' CHECK (form_1099_type IN (
    'undetermined', 'misc_rents', 'nec', 'exempt', 'not_required')),
  w9_status text NOT NULL DEFAULT 'missing'
    CHECK (w9_status IN ('missing', 'requested', 'received', 'approved', 'not_needed')),
  agreement_status text NOT NULL DEFAULT 'missing'
    CHECK (agreement_status IN ('missing', 'requested', 'received', 'approved', 'not_needed')),
  contact_name text,
  email text,
  phone text,
  address_line1 text,
  address_line2 text,
  city text,
  state text,
  postal_code text,
  tax_id_type text CHECK (tax_id_type IN ('ein', 'ssn', 'itin')),
  tax_id_last4 text CHECK (tax_id_last4 IS NULL OR tax_id_last4 ~ '^[0-9]{4}$'),
  needs_review_note text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON COLUMN public.vs_fin_payees.tax_id_last4 IS
  'Masked display only. The full tax ID lives encrypted in vs_fin_payee_tax_ids.';

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vs_fin_bank_txn_payee_fk') THEN
    ALTER TABLE public.vs_fin_bank_transactions
      ADD CONSTRAINT vs_fin_bank_txn_payee_fk FOREIGN KEY (payee_id) REFERENCES public.vs_fin_payees(id);
  END IF;
END $$;

-- ─── Encrypted tax IDs ──────────────────────────────────────────────────────
-- Same key and pgcrypto helpers as participant SSNs (vs_private.enc / dec).

CREATE TABLE IF NOT EXISTS public.vs_fin_payee_tax_ids (
  payee_id uuid PRIMARY KEY REFERENCES public.vs_fin_payees(id) ON DELETE CASCADE,
  tax_id_enc bytea NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid DEFAULT auth.uid()
);
ALTER TABLE public.vs_fin_payee_tax_ids ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vs_fin_payee_tax_ids FROM PUBLIC, anon, authenticated, service_role;
-- (no policies: direct access is denied to every API role)

CREATE OR REPLACE FUNCTION public.vs_fin_set_payee_tax_id(p_payee_id uuid, p_tax_id text, p_type text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_digits text := regexp_replace(coalesce(p_tax_id, ''), '[^0-9]', '', 'g');
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Not allowed to record a tax ID' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF length(v_digits) <> 9 THEN
    RAISE EXCEPTION 'A tax ID must have 9 digits' USING ERRCODE = 'check_violation';
  END IF;
  IF p_type NOT IN ('ein', 'ssn', 'itin') THEN
    RAISE EXCEPTION 'Tax ID type must be ein, ssn or itin' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.vs_fin_payees WHERE id = p_payee_id) THEN
    RAISE EXCEPTION 'Payee not found' USING ERRCODE = 'no_data_found';
  END IF;
  INSERT INTO public.vs_fin_payee_tax_ids AS t (payee_id, tax_id_enc)
  VALUES (p_payee_id, vs_private.enc(v_digits))
  ON CONFLICT (payee_id) DO UPDATE SET tax_id_enc = EXCLUDED.tax_id_enc,
    updated_at = now(), updated_by = auth.uid();
  UPDATE public.vs_fin_payees SET tax_id_last4 = right(v_digits, 4), tax_id_type = p_type
  WHERE id = p_payee_id;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_get_payee_tax_id(p_payee_id uuid, p_reveal boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_last4 text;
  v_type text;
  v_enc bytea;
  v_clear text;
BEGIN
  IF NOT public.vs_fin_can_read() THEN
    RAISE EXCEPTION 'Not allowed to view payee tax IDs' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT p.tax_id_last4, p.tax_id_type INTO v_last4, v_type FROM public.vs_fin_payees p WHERE p.id = p_payee_id;
  SELECT t.tax_id_enc INTO v_enc FROM public.vs_fin_payee_tax_ids t WHERE t.payee_id = p_payee_id;
  IF v_enc IS NULL THEN
    RETURN jsonb_build_object('on_file', false, 'type', NULL, 'masked', NULL, 'revealed', false);
  END IF;
  IF p_reveal THEN
    IF NOT public.vs_fin_has_role('finance_admin', 'approver', 'bookkeeper') THEN
      RAISE EXCEPTION 'Your finance role cannot reveal tax IDs' USING ERRCODE = 'insufficient_privilege';
    END IF;
    v_clear := vs_private.dec(v_enc);
    INSERT INTO public.vs_audit_log (actor_email, actor_user_id, actor_role, action, table_name, record_id, details)
    VALUES (vs_private.audit_actor_email(), auth.uid(), public.vs_fin_role(), 'REVEAL_SENSITIVE',
      'vs_fin_payee_tax_ids', p_payee_id::text, jsonb_build_object('field', 'tax_id'));
    RETURN jsonb_build_object('on_file', true, 'type', v_type, 'masked', '***-**-' || v_last4,
      'value', v_clear, 'revealed', true);
  END IF;
  RETURN jsonb_build_object('on_file', true, 'type', v_type, 'masked', '***-**-' || v_last4, 'revealed', false);
END $$;

REVOKE ALL ON FUNCTION public.vs_fin_set_payee_tax_id(uuid, text, text),
  public.vs_fin_get_payee_tax_id(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vs_fin_set_payee_tax_id(uuid, text, text),
  public.vs_fin_get_payee_tax_id(uuid, boolean) TO authenticated, service_role;

-- Tax ID changes are logged without ciphertext (the generic row trigger is not
-- attached to this table so the encrypted value never reaches the audit log).
CREATE OR REPLACE FUNCTION vs_private.fin_tax_id_audit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.vs_audit_log (actor_email, actor_user_id, actor_role, action, table_name, record_id, details)
  VALUES (vs_private.audit_actor_email(), auth.uid(), public.vs_fin_role(), TG_OP,
    'vs_fin_payee_tax_ids', coalesce(NEW.payee_id, OLD.payee_id)::text,
    jsonb_build_object('field', 'tax_id'));
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS vs_fin_tax_id_audit ON public.vs_fin_payee_tax_ids;
CREATE TRIGGER vs_fin_tax_id_audit AFTER INSERT OR UPDATE OR DELETE ON public.vs_fin_payee_tax_ids
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_tax_id_audit();

-- ─── Checks ─────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_account_id uuid NOT NULL REFERENCES public.vs_fin_bank_accounts(id),
  check_number text NOT NULL CHECK (check_number ~ '^[0-9]+$'),
  posted_on date NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  payee_id uuid REFERENCES public.vs_fin_payees(id),
  payee_status text NOT NULL CHECK (payee_status IN (
    'identified_from_image', 'identified_online_no_image', 'identified_by_staff', 'unknown')),
  payee_name_as_written text,
  memo text,
  endorsement text,
  bank_status text,
  image_status text NOT NULL DEFAULT 'none'
    CHECK (image_status IN ('front_and_back', 'read_online_not_saved', 'none')),
  source_category text,
  bank_transaction_id uuid UNIQUE REFERENCES public.vs_fin_bank_transactions(id),
  import_batch_id uuid REFERENCES public.vs_fin_import_batches(id),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bank_account_id, check_number),
  -- An unknown payee is never filled in by guesswork: unknown means no payee.
  CONSTRAINT vs_fin_checks_unknown_has_no_payee CHECK ((payee_status = 'unknown') = (payee_id IS NULL))
);
CREATE INDEX IF NOT EXISTS vs_fin_checks_payee_idx ON public.vs_fin_checks (payee_id, posted_on);

-- ─── Documents (W-9s, leases, check images) ─────────────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payee_id uuid REFERENCES public.vs_fin_payees(id),
  check_id uuid REFERENCES public.vs_fin_checks(id),
  doc_type text NOT NULL CHECK (doc_type IN (
    'w9', 'lease', 'payment_agreement', 'check_image_front', 'check_image_back',
    'invoice', 'receipt', 'other')),
  storage_bucket text NOT NULL DEFAULT 'vs-finance' CHECK (storage_bucket = 'vs-finance'),
  storage_path text NOT NULL UNIQUE CHECK (position('..' in storage_path) = 0 AND storage_path !~ '^/'),
  file_name text NOT NULL,
  mime_type text,
  file_size_bytes bigint CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  sha256 text CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('on_file', 'pending_review', 'approved', 'rejected')),
  uploaded_by uuid DEFAULT auth.uid(),
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text,
  notes text,
  CONSTRAINT vs_fin_documents_has_owner CHECK (payee_id IS NOT NULL OR check_id IS NOT NULL),
  CONSTRAINT vs_fin_documents_check_image_has_check CHECK (
    doc_type NOT IN ('check_image_front', 'check_image_back') OR check_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS vs_fin_documents_payee_idx ON public.vs_fin_documents (payee_id);
CREATE INDEX IF NOT EXISTS vs_fin_documents_check_idx ON public.vs_fin_documents (check_id);

-- Approving or rejecting a document needs an approver who did not upload it.
CREATE OR REPLACE FUNCTION vs_private.fin_document_review()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.status IN ('approved', 'rejected')
     AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status) THEN
    IF NOT public.vs_fin_can_approve(NEW.uploaded_by) THEN
      RAISE EXCEPTION 'Only an approver who did not upload this document can approve or reject it'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    NEW.reviewed_by := auth.uid();
    NEW.reviewed_at := now();
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by
      OR NEW.storage_path IS DISTINCT FROM OLD.storage_path
      OR NEW.sha256 IS DISTINCT FROM OLD.sha256) THEN
    RAISE EXCEPTION 'A document''s file and uploader cannot be changed; upload a new document'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS vs_fin_document_review ON public.vs_fin_documents;
CREATE TRIGGER vs_fin_document_review BEFORE INSERT OR UPDATE ON public.vs_fin_documents
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_document_review();

-- ─── updated_at, audit, grants and row-level security ───────────────────────

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['vs_fin_accounts', 'vs_fin_funds', 'vs_fin_bank_accounts',
    'vs_fin_bank_transactions', 'vs_fin_payees', 'vs_fin_checks']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS vs_fin_touch ON public.%I', t);
    EXECUTE format('CREATE TRIGGER vs_fin_touch BEFORE UPDATE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION vs_private.fin_touch_updated()', t);
  END LOOP;

  FOREACH t IN ARRAY ARRAY['vs_fin_members', 'vs_fin_settings', 'vs_fin_accounts', 'vs_fin_funds',
    'vs_fin_bank_accounts', 'vs_fin_import_batches', 'vs_fin_bank_statements',
    'vs_fin_bank_transactions', 'vs_fin_payees', 'vs_fin_checks', 'vs_fin_documents']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS vs_audit ON public.%I', t);
    EXECUTE format('CREATE TRIGGER vs_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION vs_private.audit_row_change()', t);
  END LOOP;

  -- Finance records are never deleted through the app.
  FOREACH t IN ARRAY ARRAY['vs_fin_settings', 'vs_fin_accounts', 'vs_fin_funds',
    'vs_fin_bank_accounts', 'vs_fin_import_batches', 'vs_fin_bank_statements',
    'vs_fin_bank_transactions', 'vs_fin_payees', 'vs_fin_checks', 'vs_fin_documents']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.%I TO authenticated', t);
    EXECUTE format('REVOKE DELETE, TRUNCATE ON public.%I FROM authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS vs_fin_read ON public.%I', t);
    EXECUTE format('CREATE POLICY vs_fin_read ON public.%I FOR SELECT TO authenticated
      USING (public.vs_fin_can_read())', t);
  END LOOP;

  -- Setup data and imports: finance admin or bookkeeper.
  FOREACH t IN ARRAY ARRAY['vs_fin_accounts', 'vs_fin_funds', 'vs_fin_bank_accounts',
    'vs_fin_import_batches', 'vs_fin_bank_statements', 'vs_fin_bank_transactions', 'vs_fin_checks']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS vs_fin_insert ON public.%I', t);
    EXECUTE format('CREATE POLICY vs_fin_insert ON public.%I FOR INSERT TO authenticated
      WITH CHECK (public.vs_fin_can_setup())', t);
    EXECUTE format('DROP POLICY IF EXISTS vs_fin_update ON public.%I', t);
    EXECUTE format('CREATE POLICY vs_fin_update ON public.%I FOR UPDATE TO authenticated
      USING (public.vs_fin_can_setup()) WITH CHECK (public.vs_fin_can_setup())', t);
  END LOOP;

  -- Payees and documents: anyone who enters finance records.
  FOREACH t IN ARRAY ARRAY['vs_fin_payees', 'vs_fin_documents']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS vs_fin_insert ON public.%I', t);
    EXECUTE format('CREATE POLICY vs_fin_insert ON public.%I FOR INSERT TO authenticated
      WITH CHECK (public.vs_fin_can_enter())', t);
    EXECUTE format('DROP POLICY IF EXISTS vs_fin_update ON public.%I', t);
    EXECUTE format('CREATE POLICY vs_fin_update ON public.%I FOR UPDATE TO authenticated
      USING (public.vs_fin_can_enter()) WITH CHECK (public.vs_fin_can_enter())', t);
  END LOOP;
END $$;

-- Settings: finance admin only.
DROP POLICY IF EXISTS vs_fin_insert ON public.vs_fin_settings;
DROP POLICY IF EXISTS vs_fin_update ON public.vs_fin_settings;
CREATE POLICY vs_fin_update ON public.vs_fin_settings FOR UPDATE TO authenticated
  USING (public.vs_fin_has_role('finance_admin')) WITH CHECK (public.vs_fin_has_role('finance_admin'));
REVOKE INSERT ON public.vs_fin_settings FROM authenticated;

-- ─── Private storage bucket for finance documents ───────────────────────────

DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NULL OR to_regclass('storage.objects') IS NULL THEN
    RAISE NOTICE 'storage schema not present; skipping finance bucket';
    RETURN;
  END IF;

  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('vs-finance', 'vs-finance', false, 26214400,
    ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/heic', 'image/webp'])
  ON CONFLICT (id) DO UPDATE SET public = false;

  EXECUTE 'DROP POLICY IF EXISTS vs_finance_select ON storage.objects';
  EXECUTE $p$CREATE POLICY vs_finance_select ON storage.objects
    FOR SELECT TO authenticated
    USING (bucket_id = 'vs-finance' AND public.vs_fin_can_read())$p$;
  -- New uploads only; nothing in this bucket is replaced or deleted from the app.
  EXECUTE 'DROP POLICY IF EXISTS vs_finance_insert ON storage.objects';
  EXECUTE $p$CREATE POLICY vs_finance_insert ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
      bucket_id = 'vs-finance'
      AND public.vs_fin_can_enter()
      AND position('..' in name) = 0
      AND name ~ '^(payees|checks|receipts)/[a-z0-9-]+/[A-Za-z0-9._-]+$'
    )$p$;
END $$;
