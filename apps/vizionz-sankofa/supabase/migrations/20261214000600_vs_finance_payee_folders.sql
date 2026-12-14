-- Accounting Phase 4: landlord and vendor folders, secure upload links, staff
-- review, and the yearly 1099 tracker.
--
-- Folders: every payee (landlord or vendor) has W-9s, leases or payment
-- agreements, linked participants and units, payment history (checks with
-- their images, coded bank lines), contact and tax details (tax IDs encrypted,
-- shown masked) and a per-year 1099 total.
--
-- Upload links: Khadijah or Carly (anyone who enters finance records) makes a
-- link for ONE payee. It shows only that payee's missing or outdated items.
--   * The token is 256 random bits; only its SHA-256 hash is stored. The token
--     is returned once, when the link is made.
--   * Expires in 1 to 30 days; one active link per payee; can be revoked.
--   * Single purpose: it can only add files of the requested kinds to that
--     payee's folder and send contact / tax updates for staff review.
--   * The link functions run only for the server (service role), never for the
--     public API keys, so the server's own checks (file type sniffing, size)
--     cannot be skipped. They check again here.
--   * Every use (good or bad) is logged; bad tries from one network and heavy
--     use of one link are throttled.
--   * Nothing a landlord sends is complete until an approver reviews it.
-- Idempotent.

-- ─── Documents: dates, link source ──────────────────────────────────────────
ALTER TABLE public.vs_fin_documents ADD COLUMN IF NOT EXISTS signed_on date;
ALTER TABLE public.vs_fin_documents ADD COLUMN IF NOT EXISTS expires_on date;
ALTER TABLE public.vs_fin_documents ADD COLUMN IF NOT EXISTS submitted_via text NOT NULL DEFAULT 'staff';
ALTER TABLE public.vs_fin_documents DROP CONSTRAINT IF EXISTS vs_fin_documents_submitted_via_check;
ALTER TABLE public.vs_fin_documents ADD CONSTRAINT vs_fin_documents_submitted_via_check
  CHECK (submitted_via IN ('staff', 'upload_link'));
ALTER TABLE public.vs_fin_documents DROP CONSTRAINT IF EXISTS vs_fin_documents_dates_check;
ALTER TABLE public.vs_fin_documents ADD CONSTRAINT vs_fin_documents_dates_check
  CHECK (signed_on IS NULL OR expires_on IS NULL OR expires_on >= signed_on);

-- ─── Units and linked participants ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.vs_fin_payee_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payee_id uuid NOT NULL REFERENCES public.vs_fin_payees(id),
  participant_id uuid REFERENCES public.participants(id),
  unit_label text NOT NULL CHECK (btrim(unit_label) <> '' AND length(unit_label) <= 200),
  property_address text CHECK (property_address IS NULL OR length(property_address) <= 300),
  start_on date,
  end_on date,
  monthly_rent_cents bigint CHECK (monthly_rent_cents IS NULL OR monthly_rent_cents >= 0),
  notes text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vs_fin_payee_units_dates CHECK (start_on IS NULL OR end_on IS NULL OR end_on >= start_on)
);
CREATE INDEX IF NOT EXISTS vs_fin_payee_units_payee_idx ON public.vs_fin_payee_units (payee_id);

-- ─── Upload links ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.vs_fin_upload_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payee_id uuid NOT NULL REFERENCES public.vs_fin_payees(id),
  token_hash bytea NOT NULL UNIQUE CHECK (length(token_hash) = 32),
  purpose text NOT NULL DEFAULT 'payee_folder' CHECK (purpose = 'payee_folder'),
  requested_items text[] NOT NULL CHECK (cardinality(requested_items) > 0
    AND requested_items <@ ARRAY['w9', 'agreement', 'contact', 'tax_id']::text[]),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  expires_at timestamptz NOT NULL,
  max_uploads integer NOT NULL DEFAULT 10 CHECK (max_uploads BETWEEN 1 AND 25),
  max_bytes bigint NOT NULL DEFAULT 52428800 CHECK (max_bytes BETWEEN 1 AND 104857600),
  upload_count integer NOT NULL DEFAULT 0,
  bytes_uploaded bigint NOT NULL DEFAULT 0,
  info_count integer NOT NULL DEFAULT 0,
  last_used_at timestamptz,
  note text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_by uuid,
  revoked_at timestamptz,
  revoke_reason text,
  CONSTRAINT vs_fin_upload_links_expiry CHECK (expires_at > created_at AND expires_at <= created_at + interval '30 days'),
  CONSTRAINT vs_fin_upload_links_revoked CHECK (status = 'active' OR (revoked_at IS NOT NULL AND btrim(coalesce(revoke_reason, '')) <> ''))
);
CREATE UNIQUE INDEX IF NOT EXISTS vs_fin_upload_links_one_active ON public.vs_fin_upload_links (payee_id) WHERE status = 'active';
COMMENT ON COLUMN public.vs_fin_upload_links.token_hash IS 'SHA-256 of the link token. The token itself is never stored.';

CREATE TABLE IF NOT EXISTS public.vs_fin_link_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  link_id uuid REFERENCES public.vs_fin_upload_links(id),
  payee_id uuid REFERENCES public.vs_fin_payees(id),
  action text NOT NULL CHECK (action IN ('view', 'info', 'upload_start', 'upload_done', 'create', 'revoke', 'review')),
  outcome text NOT NULL CHECK (outcome IN ('ok', 'invalid', 'expired', 'revoked', 'rate_limited', 'rejected')),
  detail text,
  ip_hash text CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$'),
  actor uuid DEFAULT auth.uid(),
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vs_fin_link_events_link_idx ON public.vs_fin_link_events (link_id, at);
CREATE INDEX IF NOT EXISTS vs_fin_link_events_ip_idx ON public.vs_fin_link_events (ip_hash, at);
DROP TRIGGER IF EXISTS vs_fin_append_only ON public.vs_fin_link_events;
CREATE TRIGGER vs_fin_append_only BEFORE UPDATE OR DELETE ON public.vs_fin_link_events
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_append_only();

CREATE TABLE IF NOT EXISTS public.vs_fin_link_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  link_id uuid NOT NULL REFERENCES public.vs_fin_upload_links(id),
  payee_id uuid NOT NULL REFERENCES public.vs_fin_payees(id),
  doc_type text NOT NULL CHECK (doc_type IN ('w9', 'lease', 'payment_agreement')),
  storage_path text NOT NULL UNIQUE,
  file_name text NOT NULL,
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  file_size_bytes bigint NOT NULL CHECK (file_size_bytes BETWEEN 1 AND 10485760),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'completed')),
  document_id uuid REFERENCES public.vs_fin_documents(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS vs_fin_link_uploads_link_idx ON public.vs_fin_link_uploads (link_id);

-- Contact and tax updates sent through a link wait here for an approver.
CREATE TABLE IF NOT EXISTS public.vs_fin_payee_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payee_id uuid NOT NULL REFERENCES public.vs_fin_payees(id),
  link_id uuid REFERENCES public.vs_fin_upload_links(id),
  legal_name text,
  contact_name text,
  email text,
  phone text,
  address_line1 text,
  address_line2 text,
  city text,
  state text,
  postal_code text,
  tax_id_type text CHECK (tax_id_type IS NULL OR tax_id_type IN ('ein', 'ssn', 'itin')),
  tax_id_enc bytea,
  tax_id_last4 text CHECK (tax_id_last4 IS NULL OR tax_id_last4 ~ '^[0-9]{4}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text,
  CONSTRAINT vs_fin_pcr_tax_pair CHECK ((tax_id_enc IS NULL) = (tax_id_last4 IS NULL) AND (tax_id_enc IS NULL) = (tax_id_type IS NULL)),
  CONSTRAINT vs_fin_pcr_reject_note CHECK (status <> 'rejected' OR btrim(coalesce(review_note, '')) <> '')
);
CREATE INDEX IF NOT EXISTS vs_fin_pcr_payee_idx ON public.vs_fin_payee_change_requests (payee_id, status);

-- ─── 1099 thresholds per tax year ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.vs_fin_1099_thresholds (
  tax_year integer PRIMARY KEY CHECK (tax_year BETWEEN 2000 AND 2100),
  threshold_cents bigint NOT NULL CHECK (threshold_cents > 0),
  note text
);
INSERT INTO public.vs_fin_1099_thresholds (tax_year, threshold_cents, note) VALUES
  (2024, 60000, '$600 for 1099-NEC and 1099-MISC rents.'),
  (2025, 60000, '$600 for 1099-NEC and 1099-MISC rents.'),
  (2026, 200000, 'Federal law raised the 1099-NEC / 1099-MISC threshold to $2,000 for payments made after Dec 31 2025. CPA to confirm.')
ON CONFLICT (tax_year) DO NOTHING;

-- ─── Guards ─────────────────────────────────────────────────────────────────

-- Tax ID digits on the payee change only through the tax-ID functions, and a
-- W-9 or agreement is marked approved only by an approver (or by approving the
-- document itself).
CREATE OR REPLACE FUNCTION vs_private.fin_payee_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_internal boolean := coalesce(current_setting('vs.fin_payee_internal', true), '') = 'on';
BEGIN
  IF auth.uid() IS NULL OR v_internal THEN RETURN NEW; END IF;
  IF NEW.tax_id_last4 IS DISTINCT FROM OLD.tax_id_last4 OR NEW.tax_id_type IS DISTINCT FROM OLD.tax_id_type THEN
    RAISE EXCEPTION 'Tax IDs are recorded with the tax ID form, not edited directly' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (NEW.w9_status = 'approved' AND OLD.w9_status IS DISTINCT FROM 'approved')
     OR (NEW.agreement_status = 'approved' AND OLD.agreement_status IS DISTINCT FROM 'approved') THEN
    IF NOT public.vs_fin_has_role('approver') THEN
      RAISE EXCEPTION 'Only an approver marks a W-9 or agreement approved (approve the document itself)'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS vs_fin_payee_guard ON public.vs_fin_payees;
CREATE TRIGGER vs_fin_payee_guard BEFORE UPDATE ON public.vs_fin_payees
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_payee_guard();

-- The staff tax-ID function is unchanged except that it tells the guard it is the one writing.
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
  PERFORM set_config('vs.fin_payee_internal', 'on', true);
  UPDATE public.vs_fin_payees SET tax_id_last4 = right(v_digits, 4), tax_id_type = p_type
  WHERE id = p_payee_id;
  PERFORM set_config('vs.fin_payee_internal', 'off', true);
END $$;

-- Approving a W-9 / agreement document completes that item on the payee; a new
-- upload marks it received.
CREATE OR REPLACE FUNCTION vs_private.fin_document_payee_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.payee_id IS NULL OR NEW.doc_type NOT IN ('w9', 'lease', 'payment_agreement') THEN RETURN NULL; END IF;
  PERFORM set_config('vs.fin_payee_internal', 'on', true);
  IF NEW.status = 'approved' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'approved') THEN
    IF NEW.doc_type = 'w9' THEN
      UPDATE public.vs_fin_payees SET w9_status = 'approved' WHERE id = NEW.payee_id;
    ELSE
      UPDATE public.vs_fin_payees SET agreement_status = 'approved' WHERE id = NEW.payee_id;
    END IF;
  ELSIF NEW.status = 'pending_review' AND TG_OP = 'INSERT' THEN
    IF NEW.doc_type = 'w9' THEN
      UPDATE public.vs_fin_payees SET w9_status = 'received' WHERE id = NEW.payee_id AND w9_status IN ('missing', 'requested');
    ELSE
      UPDATE public.vs_fin_payees SET agreement_status = 'received' WHERE id = NEW.payee_id AND agreement_status IN ('missing', 'requested');
    END IF;
  END IF;
  PERFORM set_config('vs.fin_payee_internal', 'off', true);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS vs_fin_document_payee_status ON public.vs_fin_documents;
CREATE TRIGGER vs_fin_document_payee_status AFTER INSERT OR UPDATE OF status ON public.vs_fin_documents
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_document_payee_status();

-- A file sent for review is only completed by an approver's review: it cannot be
-- switched to "on file", and where it came from cannot be changed.
CREATE OR REPLACE FUNCTION vs_private.fin_document_link_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.submitted_via IS DISTINCT FROM OLD.submitted_via THEN
    RAISE EXCEPTION 'Where a document came from cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'pending_review' AND NEW.status = 'on_file' THEN
    RAISE EXCEPTION 'A document waiting for review is approved or rejected by an approver, not marked on file'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.submitted_via = 'upload_link' AND OLD.status IN ('approved', 'rejected') AND NEW.status IS DISTINCT FROM OLD.status
     AND auth.uid() IS NOT NULL AND NOT public.vs_fin_has_role('approver') THEN
    RAISE EXCEPTION 'Only an approver changes a reviewed document' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS vs_fin_document_link_guard ON public.vs_fin_documents;
CREATE TRIGGER vs_fin_document_link_guard BEFORE UPDATE ON public.vs_fin_documents
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_document_link_guard();

CREATE OR REPLACE FUNCTION vs_private.fin_unit_touch()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS vs_fin_touch ON public.vs_fin_payee_units;
CREATE TRIGGER vs_fin_touch BEFORE UPDATE ON public.vs_fin_payee_units
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_unit_touch();

-- ─── What a payee is missing ────────────────────────────────────────────────
-- item: w9 | agreement | contact | tax_id; state: missing | outdated | pending_review.
-- Items that are complete are not listed. No values are returned, only labels.
CREATE OR REPLACE FUNCTION vs_private.fin_payee_needs(p_payee uuid)
RETURNS TABLE (item text, state text, detail text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  p public.vs_fin_payees%ROWTYPE;
  v_date date;
  v_missing text[];
BEGIN
  SELECT * INTO p FROM public.vs_fin_payees WHERE id = p_payee;
  IF NOT FOUND THEN RETURN; END IF;

  IF p.w9_status <> 'not_needed' THEN
    IF EXISTS (SELECT 1 FROM public.vs_fin_documents d WHERE d.payee_id = p_payee AND d.doc_type = 'w9' AND d.status = 'pending_review') THEN
      item := 'w9'; state := 'pending_review'; detail := 'A W-9 was received and is waiting for staff review'; RETURN NEXT;
    ELSE
      SELECT max(coalesce(d.signed_on, d.uploaded_at::date)) INTO v_date FROM public.vs_fin_documents d
        WHERE d.payee_id = p_payee AND d.doc_type = 'w9' AND d.status IN ('approved', 'on_file');
      IF v_date IS NULL THEN
        item := 'w9'; state := 'missing'; detail := 'Signed W-9 (Request for Taxpayer Identification Number)'; RETURN NEXT;
      ELSIF v_date < current_date - interval '3 years' THEN
        item := 'w9'; state := 'outdated'; detail := 'The W-9 on file is more than 3 years old'; RETURN NEXT;
      END IF;
    END IF;
  END IF;

  IF p.agreement_status <> 'not_needed' AND (p.payee_kind = 'landlord' OR p.agreement_status <> 'missing') THEN
    IF EXISTS (SELECT 1 FROM public.vs_fin_documents d WHERE d.payee_id = p_payee
               AND d.doc_type IN ('lease', 'payment_agreement') AND d.status = 'pending_review') THEN
      item := 'agreement'; state := 'pending_review'; detail := 'A lease or payment agreement is waiting for staff review'; RETURN NEXT;
    ELSIF NOT EXISTS (SELECT 1 FROM public.vs_fin_documents d WHERE d.payee_id = p_payee
               AND d.doc_type IN ('lease', 'payment_agreement') AND d.status IN ('approved', 'on_file')) THEN
      item := 'agreement'; state := 'missing'; detail := 'Signed lease or payment agreement'; RETURN NEXT;
    ELSIF NOT EXISTS (SELECT 1 FROM public.vs_fin_documents d WHERE d.payee_id = p_payee
               AND d.doc_type IN ('lease', 'payment_agreement') AND d.status IN ('approved', 'on_file')
               AND (d.expires_on IS NULL OR d.expires_on >= current_date)) THEN
      item := 'agreement'; state := 'outdated'; detail := 'The lease or payment agreement on file has ended'; RETURN NEXT;
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM public.vs_fin_payee_change_requests r WHERE r.payee_id = p_payee AND r.status = 'pending'
             AND (r.email IS NOT NULL OR r.phone IS NOT NULL OR r.address_line1 IS NOT NULL)) THEN
    item := 'contact'; state := 'pending_review'; detail := 'Contact details were sent and are waiting for staff review'; RETURN NEXT;
  ELSE
    v_missing := ARRAY[]::text[];
    IF p.email IS NULL AND p.phone IS NULL THEN v_missing := v_missing || 'phone or email'::text; END IF;
    IF p.address_line1 IS NULL OR p.city IS NULL OR p.state IS NULL OR p.postal_code IS NULL THEN
      v_missing := v_missing || 'mailing address'::text;
    END IF;
    IF cardinality(v_missing) > 0 THEN
      item := 'contact'; state := 'missing'; detail := 'Contact details: ' || array_to_string(v_missing, ', '); RETURN NEXT;
    END IF;
  END IF;

  IF p.w9_status <> 'not_needed' THEN
    IF EXISTS (SELECT 1 FROM public.vs_fin_payee_change_requests r WHERE r.payee_id = p_payee AND r.status = 'pending'
               AND r.tax_id_enc IS NOT NULL) THEN
      item := 'tax_id'; state := 'pending_review'; detail := 'A tax ID was sent and is waiting for staff review'; RETURN NEXT;
    ELSIF NOT EXISTS (SELECT 1 FROM public.vs_fin_payee_tax_ids t WHERE t.payee_id = p_payee) THEN
      item := 'tax_id'; state := 'missing'; detail := 'Taxpayer ID number (as on the W-9)'; RETURN NEXT;
    END IF;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_payee_needs(p_payee uuid)
RETURNS TABLE (item text, state text, detail text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.vs_fin_can_read() THEN
    RAISE EXCEPTION 'Finance access required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY SELECT * FROM vs_private.fin_payee_needs(p_payee);
END $$;

-- ─── Link events and the gate every link call passes ───────────────────────
CREATE OR REPLACE FUNCTION vs_private.fin_link_log(p_link uuid, p_payee uuid, p_action text, p_outcome text,
  p_detail text, p_ip text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.vs_fin_link_events (link_id, payee_id, action, outcome, detail, ip_hash)
  VALUES (p_link, p_payee, p_action, p_outcome, left(p_detail, 300),
          CASE WHEN p_ip ~ '^[0-9a-f]{64}$' THEN p_ip END);
$$;

-- Returns the link when the token is good and not throttled; otherwise logs the
-- failure and returns err = 'invalid' (unknown, expired and revoked look the
-- same to the caller) or 'rate_limited'.
CREATE OR REPLACE FUNCTION vs_private.fin_link_gate(p_token text, p_ip text, p_action text,
  OUT link public.vs_fin_upload_links, OUT err text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_ip text := CASE WHEN p_ip ~ '^[0-9a-f]{64}$' THEN p_ip END;
  l public.vs_fin_upload_links%ROWTYPE;
BEGIN
  IF v_ip IS NOT NULL AND (SELECT count(*) FROM public.vs_fin_link_events e
      WHERE e.ip_hash = v_ip AND e.outcome IN ('invalid', 'expired', 'revoked') AND e.at > now() - interval '15 minutes') >= 10 THEN
    PERFORM vs_private.fin_link_log(NULL, NULL, p_action, 'rate_limited', 'too many failed tries from this network', v_ip);
    err := 'rate_limited'; RETURN;
  END IF;
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{43}$' THEN
    PERFORM vs_private.fin_link_log(NULL, NULL, p_action, 'invalid', 'malformed token', v_ip);
    err := 'invalid'; RETURN;
  END IF;
  SELECT * INTO l FROM public.vs_fin_upload_links u
    WHERE u.token_hash = extensions.digest(convert_to(p_token, 'UTF8'), 'sha256');
  IF NOT FOUND THEN
    PERFORM vs_private.fin_link_log(NULL, NULL, p_action, 'invalid', 'unknown token', v_ip);
    err := 'invalid'; RETURN;
  END IF;
  IF l.status = 'revoked' THEN
    PERFORM vs_private.fin_link_log(l.id, l.payee_id, p_action, 'revoked', NULL, v_ip);
    err := 'invalid'; RETURN;
  END IF;
  IF l.expires_at <= now() THEN
    PERFORM vs_private.fin_link_log(l.id, l.payee_id, p_action, 'expired', NULL, v_ip);
    err := 'invalid'; RETURN;
  END IF;
  IF (SELECT count(*) FROM public.vs_fin_link_events e WHERE e.link_id = l.id AND e.at > now() - interval '10 minutes') >= 60 THEN
    PERFORM vs_private.fin_link_log(l.id, l.payee_id, p_action, 'rate_limited', 'too many requests on this link', v_ip);
    err := 'rate_limited'; RETURN;
  END IF;
  UPDATE public.vs_fin_upload_links SET last_used_at = now() WHERE id = l.id;
  link := l;
END $$;

CREATE OR REPLACE FUNCTION vs_private.fin_link_doc_types(p_items text[])
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT (CASE WHEN 'w9' = ANY (p_items) THEN ARRAY['w9'] ELSE ARRAY[]::text[] END)
      || (CASE WHEN 'agreement' = ANY (p_items) THEN ARRAY['lease', 'payment_agreement'] ELSE ARRAY[]::text[] END)
$$;

-- ─── Link functions (server only) ───────────────────────────────────────────

-- What the landlord sees: their own open items, nothing else.
CREATE OR REPLACE FUNCTION public.vs_fin_link_view(p_token text, p_ip text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE g record; v_items jsonb; v_sent jsonb;
BEGIN
  SELECT * INTO g FROM vs_private.fin_link_gate(p_token, p_ip, 'view');
  IF g.err IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', g.err); END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('item', n.item, 'state', n.state, 'detail', n.detail) ORDER BY n.item), '[]'::jsonb)
    INTO v_items FROM vs_private.fin_payee_needs((g.link).payee_id) n WHERE n.item = ANY ((g.link).requested_items);
  SELECT coalesce(jsonb_agg(x.j ORDER BY x.at), '[]'::jsonb) INTO v_sent FROM (
    SELECT u.completed_at AS at, jsonb_build_object('kind', 'file', 'doc_type', u.doc_type, 'at', u.completed_at,
      'status', CASE d.status WHEN 'approved' THEN 'accepted' WHEN 'rejected' THEN 'not accepted' ELSE 'waiting for review' END) AS j
    FROM public.vs_fin_link_uploads u JOIN public.vs_fin_documents d ON d.id = u.document_id
    WHERE u.link_id = (g.link).id AND u.status = 'completed'
    UNION ALL
    SELECT r.submitted_at, jsonb_build_object('kind', 'info', 'at', r.submitted_at,
      'status', CASE r.status WHEN 'approved' THEN 'accepted' WHEN 'rejected' THEN 'not accepted' ELSE 'waiting for review' END)
    FROM public.vs_fin_payee_change_requests r WHERE r.link_id = (g.link).id) x;
  PERFORM vs_private.fin_link_log((g.link).id, (g.link).payee_id, 'view', 'ok', NULL, p_ip);
  RETURN jsonb_build_object('ok', true,
    'name', (SELECT display_name FROM public.vs_fin_payees WHERE id = (g.link).payee_id),
    'expires_at', (g.link).expires_at,
    'items', v_items,
    'doc_types', to_jsonb(vs_private.fin_link_doc_types((g.link).requested_items)),
    'can_send_contact', 'contact' = ANY ((g.link).requested_items),
    'can_send_tax_id', 'tax_id' = ANY ((g.link).requested_items),
    'uploads_left', greatest((g.link).max_uploads - (g.link).upload_count, 0),
    'sent', v_sent);
END $$;

-- Contact and tax details from the landlord: validated, tax ID encrypted at once,
-- held for review. Field values are never logged.
CREATE OR REPLACE FUNCTION public.vs_fin_link_submit_info(p_token text, p_ip text, p_info jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  g record;
  v jsonb := coalesce(p_info, '{}'::jsonb);
  f text;
  v_val text;
  v_clean jsonb := '{}'::jsonb;
  v_tax text;
  v_type text;
  v_fields text[] := ARRAY[]::text[];
  k text;
BEGIN
  SELECT * INTO g FROM vs_private.fin_link_gate(p_token, p_ip, 'info');
  IF g.err IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', g.err); END IF;
  IF jsonb_typeof(v) <> 'object' THEN v := '{}'::jsonb; END IF;
  FOR k IN SELECT jsonb_object_keys(v) LOOP
    IF k NOT IN ('legal_name', 'contact_name', 'email', 'phone', 'address_line1', 'address_line2', 'city', 'state',
                 'postal_code', 'tax_id', 'tax_id_type') THEN
      PERFORM vs_private.fin_link_log((g.link).id, (g.link).payee_id, 'info', 'rejected', 'unknown field', p_ip);
      RETURN jsonb_build_object('ok', false, 'error', 'bad_input', 'message', 'Unknown field');
    END IF;
  END LOOP;
  IF NOT ('contact' = ANY ((g.link).requested_items) OR 'tax_id' = ANY ((g.link).requested_items)) THEN
    PERFORM vs_private.fin_link_log((g.link).id, (g.link).payee_id, 'info', 'rejected', 'details not requested', p_ip);
    RETURN jsonb_build_object('ok', false, 'error', 'not_requested', 'message', 'This link does not ask for contact or tax details');
  END IF;
  IF (g.link).info_count >= 5 THEN
    PERFORM vs_private.fin_link_log((g.link).id, (g.link).payee_id, 'info', 'rejected', 'limit reached', p_ip);
    RETURN jsonb_build_object('ok', false, 'error', 'limit_reached', 'message', 'This link has already been used to send details 5 times');
  END IF;
  FOREACH f IN ARRAY ARRAY['legal_name', 'contact_name', 'email', 'phone', 'address_line1', 'address_line2', 'city', 'state', 'postal_code'] LOOP
    v_val := nullif(btrim(coalesce(v->>f, '')), '');
    IF v_val IS NULL THEN CONTINUE; END IF;
    IF NOT ('contact' = ANY ((g.link).requested_items)) THEN
      PERFORM vs_private.fin_link_log((g.link).id, (g.link).payee_id, 'info', 'rejected', 'contact not requested', p_ip);
      RETURN jsonb_build_object('ok', false, 'error', 'not_requested', 'message', 'This link does not ask for contact details');
    END IF;
    IF length(v_val) > 200 OR v_val ~ '[[:cntrl:]]'
       OR (f = 'email' AND v_val !~* '^[^@[:space:]]+@[^@[:space:]]+\.[a-z]{2,}$')
       OR (f = 'phone' AND length(regexp_replace(v_val, '[^0-9]', '', 'g')) NOT BETWEEN 10 AND 15)
       OR (f = 'state' AND upper(v_val) !~ '^[A-Z]{2}$')
       OR (f = 'postal_code' AND v_val !~ '^[0-9]{5}(-[0-9]{4})?$') THEN
      PERFORM vs_private.fin_link_log((g.link).id, (g.link).payee_id, 'info', 'rejected', 'invalid ' || f, p_ip);
      RETURN jsonb_build_object('ok', false, 'error', 'bad_input', 'field', f, 'message', 'Check the ' || replace(f, '_', ' '));
    END IF;
    v_clean := v_clean || jsonb_build_object(f, CASE WHEN f = 'state' THEN upper(v_val) WHEN f = 'email' THEN lower(v_val) ELSE v_val END);
    v_fields := v_fields || f;
  END LOOP;
  v_tax := nullif(regexp_replace(coalesce(v->>'tax_id', ''), '[^0-9]', '', 'g'), '');
  v_type := nullif(btrim(coalesce(v->>'tax_id_type', '')), '');
  IF v_tax IS NOT NULL OR v_type IS NOT NULL THEN
    IF NOT ('tax_id' = ANY ((g.link).requested_items)) THEN
      PERFORM vs_private.fin_link_log((g.link).id, (g.link).payee_id, 'info', 'rejected', 'tax id not requested', p_ip);
      RETURN jsonb_build_object('ok', false, 'error', 'not_requested', 'message', 'This link does not ask for a tax ID');
    END IF;
    IF v_tax IS NULL OR length(v_tax) <> 9 OR v_type IS NULL OR v_type NOT IN ('ein', 'ssn', 'itin')
       OR v_tax ~ '^(.)\1{8}$' THEN
      PERFORM vs_private.fin_link_log((g.link).id, (g.link).payee_id, 'info', 'rejected', 'invalid tax id', p_ip);
      RETURN jsonb_build_object('ok', false, 'error', 'bad_input', 'field', 'tax_id',
        'message', 'A tax ID has 9 digits; choose EIN, SSN or ITIN');
    END IF;
    v_fields := v_fields || 'tax_id'::text;
  END IF;
  IF cardinality(v_fields) = 0 THEN
    PERFORM vs_private.fin_link_log((g.link).id, (g.link).payee_id, 'info', 'rejected', 'nothing sent', p_ip);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_input', 'message', 'Fill in at least one field');
  END IF;
  INSERT INTO public.vs_fin_payee_change_requests (payee_id, link_id, legal_name, contact_name, email, phone,
    address_line1, address_line2, city, state, postal_code, tax_id_type, tax_id_enc, tax_id_last4)
  VALUES ((g.link).payee_id, (g.link).id, v_clean->>'legal_name', v_clean->>'contact_name', v_clean->>'email',
    v_clean->>'phone', v_clean->>'address_line1', v_clean->>'address_line2', v_clean->>'city', v_clean->>'state',
    v_clean->>'postal_code', CASE WHEN v_tax IS NOT NULL THEN v_type END,
    CASE WHEN v_tax IS NOT NULL THEN vs_private.enc(v_tax) END, CASE WHEN v_tax IS NOT NULL THEN right(v_tax, 4) END);
  UPDATE public.vs_fin_upload_links SET info_count = info_count + 1 WHERE id = (g.link).id;
  PERFORM vs_private.fin_link_log((g.link).id, (g.link).payee_id, 'info', 'ok', 'fields: ' || array_to_string(v_fields, ', '), p_ip);
  RETURN jsonb_build_object('ok', true);
END $$;

-- Step 1 of a file upload: checks the request and reserves a storage path in
-- this payee's folder. The server then stores the bytes and calls step 2.
CREATE OR REPLACE FUNCTION public.vs_fin_link_start_upload(p_token text, p_ip text, p_doc_type text, p_file_name text,
  p_mime text, p_size bigint, p_sha256 text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  g record;
  v_ext text;
  v_name text;
  v_path text;
  v_id uuid;
  v_pending integer;
  v_bytes bigint;
BEGIN
  SELECT * INTO g FROM vs_private.fin_link_gate(p_token, p_ip, 'upload_start');
  IF g.err IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', g.err); END IF;
  IF p_doc_type IS NULL OR NOT (p_doc_type = ANY (vs_private.fin_link_doc_types((g.link).requested_items))) THEN
    PERFORM vs_private.fin_link_log((g.link).id, (g.link).payee_id, 'upload_start', 'rejected', 'document type not requested', p_ip);
    RETURN jsonb_build_object('ok', false, 'error', 'not_requested', 'message', 'This link does not ask for that document');
  END IF;
  v_ext := CASE p_mime WHEN 'application/pdf' THEN 'pdf' WHEN 'image/jpeg' THEN 'jpg' WHEN 'image/png' THEN 'png' END;
  IF v_ext IS NULL THEN
    PERFORM vs_private.fin_link_log((g.link).id, (g.link).payee_id, 'upload_start', 'rejected', 'file type', p_ip);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_file', 'message', 'Send a PDF, JPEG or PNG file');
  END IF;
  IF p_size IS NULL OR p_size < 1 OR p_size > 10485760 THEN
    PERFORM vs_private.fin_link_log((g.link).id, (g.link).payee_id, 'upload_start', 'rejected', 'file size', p_ip);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_file', 'message', 'Files must be 10 MB or smaller');
  END IF;
  IF p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$' THEN
    PERFORM vs_private.fin_link_log((g.link).id, (g.link).payee_id, 'upload_start', 'rejected', 'checksum', p_ip);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_file', 'message', 'The file could not be read');
  END IF;
  SELECT count(*), coalesce(sum(file_size_bytes), 0) INTO v_pending, v_bytes FROM public.vs_fin_link_uploads
    WHERE link_id = (g.link).id AND (status = 'completed' OR created_at > now() - interval '1 hour');
  IF v_pending >= (g.link).max_uploads OR v_bytes + p_size > (g.link).max_bytes THEN
    PERFORM vs_private.fin_link_log((g.link).id, (g.link).payee_id, 'upload_start', 'rejected', 'limit reached', p_ip);
    RETURN jsonb_build_object('ok', false, 'error', 'limit_reached', 'message', 'This link has reached its upload limit');
  END IF;
  v_name := left(regexp_replace(regexp_replace(coalesce(p_file_name, ''), '[^A-Za-z0-9._-]+', '_', 'g'), '^[._-]+', ''), 100);
  IF v_name = '' THEN v_name := 'upload.' || v_ext; END IF;
  v_path := 'payees/' || (g.link).payee_id::text || '/link-' || replace(gen_random_uuid()::text, '-', '') || '.' || v_ext;
  INSERT INTO public.vs_fin_link_uploads (link_id, payee_id, doc_type, storage_path, file_name, mime_type, file_size_bytes, sha256)
  VALUES ((g.link).id, (g.link).payee_id, p_doc_type, v_path, v_name, p_mime, p_size, p_sha256)
  RETURNING id INTO v_id;
  PERFORM vs_private.fin_link_log((g.link).id, (g.link).payee_id, 'upload_start', 'ok', p_doc_type || ' ' || p_size || ' bytes', p_ip);
  RETURN jsonb_build_object('ok', true, 'upload_id', v_id, 'path', v_path);
END $$;

-- Step 2: the file is stored; file it in the folder for staff review.
CREATE OR REPLACE FUNCTION public.vs_fin_link_finish_upload(p_token text, p_ip text, p_upload_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE g record; u public.vs_fin_link_uploads%ROWTYPE; v_doc uuid;
BEGIN
  SELECT * INTO g FROM vs_private.fin_link_gate(p_token, p_ip, 'upload_done');
  IF g.err IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', g.err); END IF;
  SELECT * INTO u FROM public.vs_fin_link_uploads WHERE id = p_upload_id AND link_id = (g.link).id FOR UPDATE;
  IF NOT FOUND OR u.status <> 'reserved' THEN
    PERFORM vs_private.fin_link_log((g.link).id, (g.link).payee_id, 'upload_done', 'rejected', 'unknown upload', p_ip);
    RETURN jsonb_build_object('ok', false, 'error', 'bad_input', 'message', 'Upload not found');
  END IF;
  INSERT INTO public.vs_fin_documents (payee_id, doc_type, storage_path, file_name, mime_type, file_size_bytes, sha256,
    status, submitted_via, notes)
  VALUES (u.payee_id, u.doc_type, u.storage_path, u.file_name, u.mime_type, u.file_size_bytes, u.sha256,
    'pending_review', 'upload_link', 'Sent through upload link')
  RETURNING id INTO v_doc;
  UPDATE public.vs_fin_link_uploads SET status = 'completed', completed_at = now(), document_id = v_doc WHERE id = u.id;
  UPDATE public.vs_fin_upload_links SET upload_count = upload_count + 1, bytes_uploaded = bytes_uploaded + u.file_size_bytes
    WHERE id = (g.link).id;
  PERFORM vs_private.fin_link_log((g.link).id, (g.link).payee_id, 'upload_done', 'ok', u.doc_type, p_ip);
  RETURN jsonb_build_object('ok', true);
END $$;

-- ─── Staff functions ────────────────────────────────────────────────────────

-- Make a link for one payee. Returns the token ONCE; only its hash is kept.
-- A new link replaces (revokes) the payee's earlier active link.
CREATE OR REPLACE FUNCTION public.vs_fin_create_upload_link(p_payee uuid, p_items text[] DEFAULT NULL,
  p_days integer DEFAULT 14, p_note text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_items text[];
  v_token text;
  v_id uuid;
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Only staff who enter finance records can make upload links' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.vs_fin_payees WHERE id = p_payee AND status = 'active') THEN
    RAISE EXCEPTION 'Payee not found or inactive' USING ERRCODE = 'check_violation';
  END IF;
  IF p_days IS NULL OR p_days < 1 OR p_days > 30 THEN
    RAISE EXCEPTION 'A link lasts 1 to 30 days' USING ERRCODE = 'check_violation';
  END IF;
  IF p_items IS NULL OR cardinality(p_items) = 0 THEN
    SELECT array_agg(DISTINCT n.item) INTO v_items FROM vs_private.fin_payee_needs(p_payee) n WHERE n.state IN ('missing', 'outdated');
  ELSE
    SELECT array_agg(DISTINCT x) INTO v_items FROM unnest(p_items) x;
  END IF;
  IF v_items IS NULL OR cardinality(v_items) = 0 THEN
    RAISE EXCEPTION 'Nothing is missing or outdated for this payee' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT v_items <@ ARRAY['w9', 'agreement', 'contact', 'tax_id']::text[] THEN
    RAISE EXCEPTION 'A link can ask for: w9, agreement, contact, tax_id' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.vs_fin_upload_links SET status = 'revoked', revoked_by = auth.uid(), revoked_at = now(),
    revoke_reason = 'Replaced by a new link' WHERE payee_id = p_payee AND status = 'active';
  v_token := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
  INSERT INTO public.vs_fin_upload_links (payee_id, token_hash, requested_items, expires_at, note)
  VALUES (p_payee, extensions.digest(convert_to(v_token, 'UTF8'), 'sha256'), v_items,
          now() + make_interval(days => p_days), nullif(btrim(coalesce(p_note, '')), ''))
  RETURNING id INTO v_id;
  INSERT INTO public.vs_fin_link_events (link_id, payee_id, action, outcome, detail)
  VALUES (v_id, p_payee, 'create', 'ok', 'asks for ' || array_to_string(v_items, ', ') || '; ' || p_days || ' days');
  RETURN v_token;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_revoke_upload_link(p_link uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_payee uuid;
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Only finance staff can revoke upload links' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF btrim(coalesce(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Say why the link is being turned off' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.vs_fin_upload_links SET status = 'revoked', revoked_by = auth.uid(), revoked_at = now(), revoke_reason = btrim(p_reason)
    WHERE id = p_link AND status = 'active' RETURNING payee_id INTO v_payee;
  IF v_payee IS NULL THEN
    RAISE EXCEPTION 'That link is not active' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.vs_fin_link_events (link_id, payee_id, action, outcome, detail) VALUES (p_link, v_payee, 'revoke', 'ok', btrim(p_reason));
END $$;

-- An approver accepts or turns down contact / tax details sent through a link.
CREATE OR REPLACE FUNCTION public.vs_fin_review_change_request(p_id uuid, p_approve boolean, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.vs_fin_payee_change_requests%ROWTYPE;
BEGIN
  IF NOT public.vs_fin_can_approve(NULL) THEN
    RAISE EXCEPTION 'Only an approver reviews details sent by a payee' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO r FROM public.vs_fin_payee_change_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR r.status <> 'pending' THEN
    RAISE EXCEPTION 'That request is not waiting for review' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT p_approve THEN
    IF btrim(coalesce(p_note, '')) = '' THEN
      RAISE EXCEPTION 'Say why the details were not accepted' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE public.vs_fin_payee_change_requests SET status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(),
      review_note = btrim(p_note) WHERE id = p_id;
  ELSE
    PERFORM set_config('vs.fin_payee_internal', 'on', true);
    UPDATE public.vs_fin_payees SET
      legal_name = coalesce(r.legal_name, legal_name), contact_name = coalesce(r.contact_name, contact_name),
      email = coalesce(r.email, email), phone = coalesce(r.phone, phone),
      address_line1 = coalesce(r.address_line1, address_line1),
      address_line2 = CASE WHEN r.address_line1 IS NOT NULL THEN r.address_line2 ELSE address_line2 END,
      city = coalesce(r.city, city), state = coalesce(r.state, state), postal_code = coalesce(r.postal_code, postal_code),
      tax_id_last4 = coalesce(r.tax_id_last4, tax_id_last4), tax_id_type = coalesce(r.tax_id_type, tax_id_type)
    WHERE id = r.payee_id;
    PERFORM set_config('vs.fin_payee_internal', 'off', true);
    IF r.tax_id_enc IS NOT NULL THEN
      INSERT INTO public.vs_fin_payee_tax_ids AS t (payee_id, tax_id_enc) VALUES (r.payee_id, r.tax_id_enc)
      ON CONFLICT (payee_id) DO UPDATE SET tax_id_enc = EXCLUDED.tax_id_enc, updated_at = now(), updated_by = auth.uid();
    END IF;
    UPDATE public.vs_fin_payee_change_requests SET status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(),
      review_note = nullif(btrim(coalesce(p_note, '')), '') WHERE id = p_id;
  END IF;
  INSERT INTO public.vs_fin_link_events (link_id, payee_id, action, outcome, detail)
  VALUES (r.link_id, r.payee_id, 'review', CASE WHEN p_approve THEN 'ok' ELSE 'rejected' END, 'details request ' || p_id::text);
END $$;

-- Participants: finance staff see only a short label (first name, last initial)
-- of participants linked to a payee's unit, and can search by name to link one.
CREATE OR REPLACE FUNCTION public.vs_fin_payee_unit_list(p_payee uuid)
RETURNS TABLE (id uuid, participant_id uuid, participant_label text, unit_label text, property_address text,
  start_on date, end_on date, monthly_rent_cents bigint, notes text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.vs_fin_can_read() THEN
    RAISE EXCEPTION 'Finance access required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY SELECT u.id, u.participant_id,
    CASE WHEN p.id IS NULL THEN NULL ELSE coalesce(nullif(p.preferred_name, ''), p.first_name) || ' ' || left(p.last_name, 1) || '.' END,
    u.unit_label, u.property_address, u.start_on, u.end_on, u.monthly_rent_cents, u.notes
  FROM public.vs_fin_payee_units u LEFT JOIN public.participants p ON p.id = u.participant_id
  WHERE u.payee_id = p_payee ORDER BY u.end_on NULLS FIRST, u.start_on DESC NULLS LAST;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_find_participants(p_query text)
RETURNS TABLE (id uuid, label text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_q text := btrim(coalesce(p_query, ''));
BEGIN
  IF NOT public.vs_fin_can_enter() THEN
    RAISE EXCEPTION 'Finance access required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF length(v_q) < 2 THEN RETURN; END IF;
  RETURN QUERY SELECT p.id, coalesce(nullif(p.preferred_name, ''), p.first_name) || ' ' || left(p.last_name, 1) || '.'
  FROM public.participants p
  WHERE p.deleted_at IS NULL
    AND (p.first_name ILIKE v_q || '%' OR p.last_name ILIKE v_q || '%' OR p.preferred_name ILIKE v_q || '%')
  ORDER BY p.last_name, p.first_name LIMIT 10;
END $$;

-- ─── Payments to a payee (cash basis) and the 1099 tracker ─────────────────
-- A payment is: a check with a named payee; or an outgoing bank line (our
-- accounts) with no such check, named either on the line itself or, once
-- coded, on the posted entry's lines. Card purchases are flagged because the
-- card company usually reports those (CPA confirms).
CREATE OR REPLACE FUNCTION vs_private.fin_payee_payments()
RETURNS TABLE (payee_id uuid, paid_on date, amount_cents bigint, source text, is_card boolean,
  check_id uuid, check_number text, bank_transaction_id uuid, description text, has_image boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.payee_id, c.posted_on, c.amount_cents, 'check', false, c.id, c.check_number, c.bank_transaction_id,
    coalesce(c.memo, c.payee_name_as_written),
    EXISTS (SELECT 1 FROM public.vs_fin_documents d WHERE d.check_id = c.id AND d.doc_type IN ('check_image_front', 'check_image_back'))
  FROM public.vs_fin_checks c WHERE c.payee_id IS NOT NULL
  UNION ALL
  SELECT t.payee_id, t.posted_on, -t.amount_cents, 'bank_line',
    t.description ~* '(purchase authorized|recurring payment authorized|card [0-9]{4})', NULL, NULL, t.id, t.description, false
  FROM public.vs_fin_bank_transactions t
  JOIN public.vs_fin_bank_accounts b ON b.id = t.bank_account_id AND b.ownership = 'organization'
  WHERE t.amount_cents < 0 AND t.payee_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.vs_fin_checks c WHERE c.bank_transaction_id = t.id AND c.payee_id IS NOT NULL)
  UNION ALL
  SELECT l.payee_id, t.posted_on, sum(l.debit_cents - l.credit_cents)::bigint, 'coded_bank_line',
    t.description ~* '(purchase authorized|recurring payment authorized|card [0-9]{4})', NULL, NULL, t.id, t.description, false
  FROM public.vs_fin_bank_transactions t
  JOIN public.vs_fin_bank_accounts b ON b.id = t.bank_account_id AND b.ownership = 'organization'
  JOIN public.vs_fin_bank_matches m ON m.bank_transaction_id = t.id AND m.active
  JOIN public.vs_fin_journal_entries e ON e.id = m.journal_entry_id AND e.status = 'posted' AND e.reversed_by_entry_id IS NULL
  JOIN public.vs_fin_journal_lines l ON l.entry_id = e.id AND l.payee_id IS NOT NULL
  WHERE t.amount_cents < 0 AND t.payee_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.vs_fin_checks c WHERE c.bank_transaction_id = t.id AND c.payee_id IS NOT NULL)
  GROUP BY l.payee_id, t.posted_on, t.id, t.description
  HAVING sum(l.debit_cents - l.credit_cents) > 0
$$;

CREATE OR REPLACE FUNCTION public.vs_fin_payee_payments(p_payee uuid, p_year integer DEFAULT NULL)
RETURNS TABLE (paid_on date, amount_cents bigint, source text, is_card boolean, check_id uuid, check_number text,
  bank_transaction_id uuid, description text, has_image boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.vs_fin_can_read() THEN
    RAISE EXCEPTION 'Finance access required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY SELECT x.paid_on, x.amount_cents, x.source, x.is_card, x.check_id, x.check_number, x.bank_transaction_id,
    x.description, x.has_image
  FROM vs_private.fin_payee_payments() x
  WHERE x.payee_id = p_payee AND (p_year IS NULL OR extract(year FROM x.paid_on) = p_year)
  ORDER BY x.paid_on DESC;
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_1099_tracker(p_year integer)
RETURNS TABLE (payee_id uuid, display_name text, legal_name text, payee_kind text, form_1099_type text, w9_status text,
  tax_id_type text, tax_id_masked text, tax_id_on_file boolean, address_complete boolean,
  total_cents bigint, card_cents bigint, reportable_cents bigint, threshold_cents bigint,
  over_threshold boolean, over_600 boolean, open_items text[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_threshold bigint;
BEGIN
  IF NOT public.vs_fin_can_read() THEN
    RAISE EXCEPTION 'Finance access required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT t.threshold_cents INTO v_threshold FROM public.vs_fin_1099_thresholds t WHERE t.tax_year = p_year;
  v_threshold := coalesce(v_threshold, 60000);
  RETURN QUERY
  WITH pay AS (
    SELECT x.payee_id, sum(x.amount_cents)::bigint AS total,
      sum(CASE WHEN x.is_card THEN x.amount_cents ELSE 0 END)::bigint AS card
    FROM vs_private.fin_payee_payments() x WHERE extract(year FROM x.paid_on) = p_year GROUP BY x.payee_id)
  SELECT p.id, p.display_name, p.legal_name, p.payee_kind, p.form_1099_type, p.w9_status, p.tax_id_type,
    CASE WHEN p.tax_id_last4 IS NULL THEN NULL ELSE '***-**-' || p.tax_id_last4 END,
    EXISTS (SELECT 1 FROM public.vs_fin_payee_tax_ids ti WHERE ti.payee_id = p.id),
    (p.address_line1 IS NOT NULL AND p.city IS NOT NULL AND p.state IS NOT NULL AND p.postal_code IS NOT NULL),
    pay.total, pay.card, pay.total - pay.card, v_threshold,
    pay.total - pay.card >= v_threshold, pay.total - pay.card >= 60000,
    coalesce((SELECT array_agg(n.item || ':' || n.state ORDER BY n.item) FROM vs_private.fin_payee_needs(p.id) n), ARRAY[]::text[])
  FROM pay JOIN public.vs_fin_payees p ON p.id = pay.payee_id
  ORDER BY pay.total - pay.card DESC, p.display_name;
END $$;

-- ─── Grants, RLS, audit ─────────────────────────────────────────────────────
-- Audit copy without secrets: no encrypted tax ID, no token hash.
CREATE OR REPLACE FUNCTION vs_private.fin_redacted_audit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_before jsonb; v_after jsonb;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN v_before := to_jsonb(OLD) - ARRAY['tax_id_enc', 'token_hash']; END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN v_after := to_jsonb(NEW) - ARRAY['tax_id_enc', 'token_hash']; END IF;
  IF TG_OP = 'UPDATE' AND v_before - 'last_used_at' = v_after - 'last_used_at' THEN RETURN NULL; END IF;
  INSERT INTO public.vs_audit_log (actor_email, actor_user_id, actor_role, action, table_name, record_id, before_json, after_json)
  VALUES (vs_private.audit_actor_email(), auth.uid(), public.vs_current_access_role(), TG_OP, TG_TABLE_NAME,
    coalesce(v_after->>'id', v_before->>'id'), v_before, v_after);
  RETURN NULL;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['vs_fin_payee_units', 'vs_fin_upload_links', 'vs_fin_link_events', 'vs_fin_link_uploads',
    'vs_fin_payee_change_requests', 'vs_fin_1099_thresholds']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS vs_fin_read ON public.%I', t);
    EXECUTE format('CREATE POLICY vs_fin_read ON public.%I FOR SELECT TO authenticated USING (public.vs_fin_can_read())', t);
    EXECUTE format('DROP TRIGGER IF EXISTS vs_audit ON public.%I', t);
    IF t IN ('vs_fin_upload_links', 'vs_fin_payee_change_requests') THEN
      EXECUTE format('CREATE TRIGGER vs_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I
        FOR EACH ROW EXECUTE FUNCTION vs_private.fin_redacted_audit()', t);
    ELSIF t <> 'vs_fin_link_events' THEN
      EXECUTE format('CREATE TRIGGER vs_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I
        FOR EACH ROW EXECUTE FUNCTION vs_private.audit_row_change()', t);
    END IF;
  END LOOP;
END $$;
-- The link log is itself the audit trail for link use (append-only).

GRANT SELECT ON public.vs_fin_payee_units, public.vs_fin_link_events, public.vs_fin_link_uploads, public.vs_fin_1099_thresholds
  TO authenticated;
-- Links: never the token hash.
GRANT SELECT (id, payee_id, purpose, requested_items, status, expires_at, max_uploads, max_bytes, upload_count,
  bytes_uploaded, info_count, last_used_at, note, created_by, created_at, revoked_by, revoked_at, revoke_reason)
  ON public.vs_fin_upload_links TO authenticated;
-- Change requests: never the encrypted tax ID, only its last 4.
GRANT SELECT (id, payee_id, link_id, legal_name, contact_name, email, phone, address_line1, address_line2, city, state,
  postal_code, tax_id_type, tax_id_last4, status, submitted_at, reviewed_by, reviewed_at, review_note)
  ON public.vs_fin_payee_change_requests TO authenticated;

GRANT INSERT (payee_id, participant_id, unit_label, property_address, start_on, end_on, monthly_rent_cents, notes),
  UPDATE (participant_id, unit_label, property_address, start_on, end_on, monthly_rent_cents, notes)
  ON public.vs_fin_payee_units TO authenticated;
DROP POLICY IF EXISTS vs_fin_insert ON public.vs_fin_payee_units;
CREATE POLICY vs_fin_insert ON public.vs_fin_payee_units FOR INSERT TO authenticated WITH CHECK (public.vs_fin_can_enter());
DROP POLICY IF EXISTS vs_fin_update ON public.vs_fin_payee_units;
CREATE POLICY vs_fin_update ON public.vs_fin_payee_units FOR UPDATE TO authenticated
  USING (public.vs_fin_can_enter()) WITH CHECK (public.vs_fin_can_enter());

GRANT UPDATE (tax_year, threshold_cents, note), INSERT (tax_year, threshold_cents, note) ON public.vs_fin_1099_thresholds TO authenticated;
DROP POLICY IF EXISTS vs_fin_setup_write ON public.vs_fin_1099_thresholds;
CREATE POLICY vs_fin_setup_write ON public.vs_fin_1099_thresholds FOR ALL TO authenticated
  USING (public.vs_fin_has_role('finance_admin')) WITH CHECK (public.vs_fin_has_role('finance_admin'));

-- Link functions: the server only. Staff functions: signed-in staff (the functions check the finance role).
REVOKE ALL ON FUNCTION public.vs_fin_link_view(text, text), public.vs_fin_link_submit_info(text, text, jsonb),
  public.vs_fin_link_start_upload(text, text, text, text, text, bigint, text),
  public.vs_fin_link_finish_upload(text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vs_fin_link_view(text, text), public.vs_fin_link_submit_info(text, text, jsonb),
  public.vs_fin_link_start_upload(text, text, text, text, text, bigint, text),
  public.vs_fin_link_finish_upload(text, text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.vs_fin_payee_needs(uuid), public.vs_fin_create_upload_link(uuid, text[], integer, text),
  public.vs_fin_revoke_upload_link(uuid, text), public.vs_fin_review_change_request(uuid, boolean, text),
  public.vs_fin_payee_unit_list(uuid), public.vs_fin_find_participants(text),
  public.vs_fin_payee_payments(uuid, integer), public.vs_fin_1099_tracker(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vs_fin_payee_needs(uuid), public.vs_fin_create_upload_link(uuid, text[], integer, text),
  public.vs_fin_revoke_upload_link(uuid, text), public.vs_fin_review_change_request(uuid, boolean, text),
  public.vs_fin_payee_unit_list(uuid), public.vs_fin_find_participants(text),
  public.vs_fin_payee_payments(uuid, integer), public.vs_fin_1099_tracker(integer) TO authenticated;

REVOKE ALL ON FUNCTION vs_private.fin_payee_needs(uuid), vs_private.fin_link_gate(text, text, text),
  vs_private.fin_link_log(uuid, uuid, text, text, text, text), vs_private.fin_payee_payments() FROM PUBLIC;

-- Documents gain signed / expiry dates staff can set.
GRANT UPDATE (signed_on, expires_on) ON public.vs_fin_documents TO authenticated;
