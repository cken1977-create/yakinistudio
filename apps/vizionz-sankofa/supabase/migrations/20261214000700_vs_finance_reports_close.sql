-- VIZIONZ SANKOFA · Books phase 5: reports and audit close
--
-- Adds, all from the same posted ledger:
--   * fiscal year helpers (start month is a setting; while it is not confirmed the
--     reports assume July 1 and say so)
--   * the four nonprofit statements: financial position, activities, functional
--     expenses, cash flows (indirect method)
--   * SEFA (schedule of expenditures of federal awards) with the single-audit threshold
--   * funder packet pieces per award (period budget vs actual, transaction detail)
--   * CPA packet pieces (general ledger with who entered / approved, support
--     document index, open items)
--   * year-end close with lock: an approver closes a fiscal year once every month is
--     closed and nothing is left unexplained; months in a closed year cannot reopen
--     until the year is reopened (approver, with a reason, logged). A snapshot of the
--     closed year's balances is kept so any later change is visible.
--
-- No closing entries are posted: net assets roll forward by computation
-- (net asset accounts + revenue - expense), so no posting rules are bypassed.
--
-- Net asset classes:
--   revenue  -> the fund's restriction (with / without donor restrictions)
--   expense  -> without donor restrictions (as the statements require)
--   3000/3100 -> without / with; release entries move 3100 -> 3000
--   3900 (opening, to be allocated) -> shown separately as "not yet allocated"
-- Opening balance entries count as beginning balances in period statements.
--
-- Safe to run more than once.

-- ─── Fiscal year ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION vs_private.fin_fy_start_month()
RETURNS smallint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT s.fiscal_year_start_month FROM public.vs_fin_settings s WHERE s.id = 1), 7)::smallint
$$;

-- Fiscal years are named by the calendar year they end in (July 2026 - June 2027 = FY 2027).
CREATE OR REPLACE FUNCTION public.vs_fin_fiscal_year(p_fy integer)
RETURNS TABLE (fiscal_year integer, start_date date, end_date date, start_month smallint, assumed boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE m smallint := vs_private.fin_fy_start_month(); s date;
BEGIN
  IF p_fy IS NULL OR p_fy < 2000 OR p_fy > 2100 THEN
    RAISE EXCEPTION 'Choose a fiscal year between 2000 and 2100' USING ERRCODE = 'check_violation';
  END IF;
  s := make_date(p_fy - CASE WHEN m = 1 THEN 0 ELSE 1 END, m, 1);
  RETURN QUERY SELECT p_fy, s, (s + interval '1 year' - interval '1 day')::date, m,
    (SELECT st.fiscal_year_start_month IS NULL FROM public.vs_fin_settings st WHERE st.id = 1);
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_fiscal_year_of(p_date date)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN vs_private.fin_fy_start_month() = 1 THEN extract(year FROM p_date)::integer
    WHEN extract(month FROM p_date) >= vs_private.fin_fy_start_month() THEN extract(year FROM p_date)::integer + 1
    ELSE extract(year FROM p_date)::integer END
$$;

-- ─── Year closes ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.vs_fin_year_closes (
  fiscal_year integer PRIMARY KEY CHECK (fiscal_year BETWEEN 2000 AND 2100),
  start_date date NOT NULL,
  end_date date NOT NULL,
  status text NOT NULL CHECK (status IN ('closed', 'reopened')),
  closed_by uuid,
  closed_at timestamptz,
  close_note text,
  snapshot jsonb,
  reopened_by uuid,
  reopened_at timestamptz,
  reopen_reason text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vs_fin_year_closes_dates CHECK (end_date > start_date),
  CONSTRAINT vs_fin_year_closes_closed CHECK (status <> 'closed' OR (closed_by IS NOT NULL AND closed_at IS NOT NULL AND snapshot IS NOT NULL)),
  CONSTRAINT vs_fin_year_closes_reopened CHECK (status <> 'reopened' OR btrim(coalesce(reopen_reason, '')) <> '')
);

CREATE TABLE IF NOT EXISTS public.vs_fin_year_close_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year integer NOT NULL,
  action text NOT NULL CHECK (action IN ('close', 'reopen')),
  actor uuid DEFAULT auth.uid(),
  reason text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS vs_fin_append_only ON public.vs_fin_year_close_events;
CREATE TRIGGER vs_fin_append_only BEFORE UPDATE OR DELETE ON public.vs_fin_year_close_events
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_append_only();

CREATE OR REPLACE FUNCTION vs_private.fin_year_closed_on(p_date date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.vs_fin_year_closes y
    WHERE y.status = 'closed' AND p_date BETWEEN y.start_date AND y.end_date)
$$;

-- A month inside a closed fiscal year stays closed until the year is reopened.
CREATE OR REPLACE FUNCTION vs_private.fin_period_year_lock()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'closed' AND vs_private.fin_year_closed_on(OLD.period_month) THEN
      RAISE EXCEPTION '% is in a closed fiscal year; reopen the year first', to_char(OLD.period_month, 'YYYY-MM')
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'closed' AND NEW.status <> 'closed' AND vs_private.fin_year_closed_on(OLD.period_month) THEN
    RAISE EXCEPTION '% is in a closed fiscal year; reopen the year first', to_char(OLD.period_month, 'YYYY-MM')
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS vs_fin_period_year_lock ON public.vs_fin_periods;
CREATE TRIGGER vs_fin_period_year_lock BEFORE UPDATE OR DELETE ON public.vs_fin_periods
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_period_year_lock();

-- The fiscal year start cannot move under a closed year.
CREATE OR REPLACE FUNCTION vs_private.fin_settings_fy_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.fiscal_year_start_month IS DISTINCT FROM OLD.fiscal_year_start_month
     AND EXISTS (SELECT 1 FROM public.vs_fin_year_closes WHERE status = 'closed') THEN
    RAISE EXCEPTION 'The fiscal year start cannot change while a fiscal year is closed; reopen it first'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS vs_fin_settings_fy_guard ON public.vs_fin_settings;
CREATE TRIGGER vs_fin_settings_fy_guard BEFORE UPDATE ON public.vs_fin_settings
  FOR EACH ROW EXECUTE FUNCTION vs_private.fin_settings_fy_guard();

-- Which funder program report goes in an award's packet (services counted by the
-- funder engine). NULL = not chosen yet.
ALTER TABLE public.vs_fin_awards ADD COLUMN IF NOT EXISTS funder_report_key text;
ALTER TABLE public.vs_fin_awards DROP CONSTRAINT IF EXISTS vs_fin_awards_funder_report_key;
ALTER TABLE public.vs_fin_awards ADD CONSTRAINT vs_fin_awards_funder_report_key CHECK (funder_report_key IS NULL
  OR funder_report_key IN ('acf', 'bernalillo_county', 'state_nm', 'city_abq', 'medicaid', 'housing_nm'));
GRANT INSERT (funder_report_key), UPDATE (funder_report_key) ON public.vs_fin_awards TO authenticated;

-- ─── Classified posted lines (the base of every statement) ──────────────────

CREATE OR REPLACE FUNCTION vs_private.fin_lines(p_to date)
RETURNS TABLE (entry_id uuid, entry_date date, source_type text, is_opening boolean, account_id uuid, code text,
  name text, account_type text, subtype text, form_990_ref text, fund_id uuid, restriction text,
  functional_class text, net_dr bigint, na_class text, na_kind text, budget_line_id uuid,
  payee_id uuid, bank_transaction_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT e.id, e.entry_date, e.source_type, e.source_type = 'opening_balance', a.id, a.code, a.name, a.account_type,
    a.subtype, a.form_990_ref, f.id, f.restriction, l.functional_class, (l.debit_cents - l.credit_cents)::bigint,
    CASE a.account_type
      WHEN 'revenue' THEN CASE WHEN f.restriction = 'with_donor_restrictions' THEN 'with' ELSE 'without' END
      WHEN 'expense' THEN 'without'
      WHEN 'net_assets' THEN CASE a.subtype WHEN 'restricted' THEN 'with' WHEN 'unrestricted' THEN 'without' ELSE 'unallocated' END
    END,
    CASE a.account_type
      WHEN 'revenue' THEN CASE WHEN a.subtype = 'release' THEN 'release' ELSE 'revenue' END
      WHEN 'expense' THEN 'expense'
      WHEN 'net_assets' THEN CASE WHEN e.source_type = 'release' THEN 'release'
        WHEN e.source_type = 'opening_balance' THEN 'opening' ELSE 'direct' END
    END,
    l.budget_line_id, l.payee_id, l.bank_transaction_id
  FROM public.vs_fin_journal_lines l
  JOIN public.vs_fin_journal_entries e ON e.id = l.entry_id AND e.status = 'posted'
  JOIN public.vs_fin_accounts a ON a.id = l.account_id
  JOIN public.vs_fin_funds f ON f.id = l.fund_id
  WHERE p_to IS NULL OR e.entry_date <= p_to
$$;

CREATE OR REPLACE FUNCTION vs_private.fin_require_read()
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.vs_fin_can_read() THEN
    RAISE EXCEPTION 'No finance access' USING ERRCODE = 'insufficient_privilege';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION vs_private.fin_check_range(p_from date, p_to date)
RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to > p_from + 731 THEN
    RAISE EXCEPTION 'Choose a period of up to two years' USING ERRCODE = 'check_violation';
  END IF;
END $$;

-- ─── Statement of financial position ────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.vs_fin_statement_position(p_as_of date)
RETURNS TABLE (section text, line_key text, label text, without_cents bigint, with_cents bigint,
  unallocated_cents bigint, total_cents bigint, sort integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM vs_private.fin_require_read();
  IF p_as_of IS NULL THEN RAISE EXCEPTION 'Choose a date' USING ERRCODE = 'check_violation'; END IF;
  RETURN QUERY
  WITH t AS (
    SELECT x.code, x.name, x.account_type, sum(x.net_dr)::bigint AS bal, x.na_class
    FROM vs_private.fin_lines(p_as_of) x GROUP BY x.code, x.name, x.account_type, x.na_class
  ), k AS (
    SELECT coalesce(sum(t.bal) FILTER (WHERE t.account_type = 'asset'), 0)::bigint AS assets,
      coalesce(-sum(t.bal) FILTER (WHERE t.account_type = 'liability'), 0)::bigint AS liab,
      coalesce(-sum(t.bal) FILTER (WHERE t.na_class = 'without'), 0)::bigint AS wo,
      coalesce(-sum(t.bal) FILTER (WHERE t.na_class = 'with'), 0)::bigint AS wi,
      coalesce(-sum(t.bal) FILTER (WHERE t.na_class = 'unallocated'), 0)::bigint AS un
    FROM t
  )
  SELECT u.* FROM (
    SELECT 'assets'::text, t.code, t.name, NULL::bigint, NULL::bigint, NULL::bigint, t.bal, 100
      FROM t WHERE t.account_type = 'asset' AND t.bal <> 0
    UNION ALL SELECT 'assets', 'total_assets', 'Total assets', NULL, NULL, NULL, k.assets, 199 FROM k
    UNION ALL SELECT 'liabilities', t.code, t.name, NULL, NULL, NULL, -t.bal, 200
      FROM t WHERE t.account_type = 'liability' AND t.bal <> 0
    UNION ALL SELECT 'liabilities', 'total_liabilities', 'Total liabilities', NULL, NULL, NULL, k.liab, 299 FROM k
    UNION ALL SELECT 'net_assets', 'without', 'Without donor restrictions', k.wo, NULL, NULL, k.wo, 300 FROM k
    UNION ALL SELECT 'net_assets', 'with', 'With donor restrictions', NULL, k.wi, NULL, k.wi, 301 FROM k
    UNION ALL SELECT 'net_assets', 'unallocated', 'Opening balance not yet allocated (to confirm)', NULL, NULL, k.un, k.un, 302
      FROM k WHERE k.un <> 0
    UNION ALL SELECT 'net_assets', 'total_net_assets', 'Total net assets', k.wo, k.wi, k.un, k.wo + k.wi + k.un, 399 FROM k
    UNION ALL SELECT 'check', 'total_liabilities_and_net_assets', 'Total liabilities and net assets', NULL, NULL, NULL,
      k.liab + k.wo + k.wi + k.un, 400 FROM k
    UNION ALL SELECT 'check', 'difference', 'Difference (must be zero)', NULL, NULL, NULL, k.assets - (k.liab + k.wo + k.wi + k.un), 401 FROM k
  ) u(section, line_key, label, without_cents, with_cents, unallocated_cents, total_cents, sort)
  ORDER BY u.sort, u.line_key;
END $$;

-- ─── Statement of activities ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.vs_fin_statement_activities(p_from date, p_to date)
RETURNS TABLE (section text, line_key text, label text, without_cents bigint, with_cents bigint,
  unallocated_cents bigint, total_cents bigint, sort integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM vs_private.fin_require_read();
  PERFORM vs_private.fin_check_range(p_from, p_to);
  RETURN QUERY
  WITH x AS (
    SELECT l.*, (l.entry_date >= p_from AND NOT l.is_opening) AS in_period
    FROM vs_private.fin_lines(p_to) l WHERE l.na_class IS NOT NULL
  ), per AS (SELECT * FROM x WHERE in_period),
  rows AS (
    SELECT 'revenue' AS s, p.code AS k, p.name AS lb,
      -sum(p.net_dr) FILTER (WHERE p.na_class = 'without') AS wo, -sum(p.net_dr) FILTER (WHERE p.na_class = 'with') AS wi,
      NULL::numeric AS un, 100 AS so
    FROM per p WHERE p.na_kind = 'revenue' GROUP BY p.code, p.name HAVING sum(p.net_dr) <> 0
    UNION ALL
    SELECT 'revenue', 'released', 'Net assets released from restrictions',
      -sum(p.net_dr) FILTER (WHERE p.na_class = 'without'), -sum(p.net_dr) FILTER (WHERE p.na_class = 'with'), NULL, 150
    FROM per p WHERE p.na_kind = 'release' HAVING count(*) > 0
    UNION ALL
    SELECT 'expenses', coalesce(p.functional_class, 'unclassified'),
      CASE p.functional_class WHEN 'program' THEN 'Program services' WHEN 'management' THEN 'Management and general'
        WHEN 'fundraising' THEN 'Fundraising' ELSE 'Not classified (fix before reporting)' END,
      sum(p.net_dr), NULL, NULL,
      200 + CASE p.functional_class WHEN 'program' THEN 0 WHEN 'management' THEN 1 WHEN 'fundraising' THEN 2 ELSE 3 END
    FROM per p WHERE p.na_kind = 'expense' GROUP BY p.functional_class HAVING sum(p.net_dr) <> 0
    UNION ALL
    SELECT 'other', 'direct', 'Other changes recorded directly to net assets',
      -sum(p.net_dr) FILTER (WHERE p.na_class = 'without'), -sum(p.net_dr) FILTER (WHERE p.na_class = 'with'),
      -sum(p.net_dr) FILTER (WHERE p.na_class = 'unallocated'), 300
    FROM per p WHERE p.na_kind = 'direct' HAVING sum(p.net_dr) <> 0
    UNION ALL
    SELECT 'totals', 'change', 'Change in net assets',
      coalesce(-sum(p.net_dr) FILTER (WHERE p.na_class = 'without'), 0), coalesce(-sum(p.net_dr) FILTER (WHERE p.na_class = 'with'), 0),
      coalesce(-sum(p.net_dr) FILTER (WHERE p.na_class = 'unallocated'), 0), 400 FROM per p
    UNION ALL
    SELECT 'totals', 'beginning', 'Net assets, beginning of period',
      coalesce(-sum(b.net_dr) FILTER (WHERE b.na_class = 'without'), 0), coalesce(-sum(b.net_dr) FILTER (WHERE b.na_class = 'with'), 0),
      coalesce(-sum(b.net_dr) FILTER (WHERE b.na_class = 'unallocated'), 0), 401 FROM x b WHERE NOT b.in_period
    UNION ALL
    SELECT 'totals', 'ending', 'Net assets, end of period',
      coalesce(-sum(e.net_dr) FILTER (WHERE e.na_class = 'without'), 0), coalesce(-sum(e.net_dr) FILTER (WHERE e.na_class = 'with'), 0),
      coalesce(-sum(e.net_dr) FILTER (WHERE e.na_class = 'unallocated'), 0), 402 FROM x e
  )
  SELECT r.s, r.k, r.lb, coalesce(r.wo, 0)::bigint, coalesce(r.wi, 0)::bigint, coalesce(r.un, 0)::bigint,
    (coalesce(r.wo, 0) + coalesce(r.wi, 0) + coalesce(r.un, 0))::bigint, r.so
  FROM rows r ORDER BY r.so, r.k;
END $$;

-- ─── Statement of functional expenses ───────────────────────────────────────

CREATE OR REPLACE FUNCTION public.vs_fin_statement_functional(p_from date, p_to date)
RETURNS TABLE (code text, name text, form_990_ref text, program_cents bigint, management_cents bigint,
  fundraising_cents bigint, unclassified_cents bigint, total_cents bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM vs_private.fin_require_read();
  PERFORM vs_private.fin_check_range(p_from, p_to);
  RETURN QUERY
  SELECT l.code, l.name, l.form_990_ref,
    coalesce(sum(l.net_dr) FILTER (WHERE l.functional_class = 'program'), 0)::bigint,
    coalesce(sum(l.net_dr) FILTER (WHERE l.functional_class = 'management'), 0)::bigint,
    coalesce(sum(l.net_dr) FILTER (WHERE l.functional_class = 'fundraising'), 0)::bigint,
    coalesce(sum(l.net_dr) FILTER (WHERE l.functional_class IS NULL), 0)::bigint,
    sum(l.net_dr)::bigint
  FROM vs_private.fin_lines(p_to) l
  WHERE l.account_type = 'expense' AND l.entry_date >= p_from AND NOT l.is_opening
  GROUP BY l.code, l.name, l.form_990_ref HAVING bool_or(l.net_dr <> 0)
  ORDER BY l.code;
END $$;

-- ─── Statement of cash flows (indirect) ─────────────────────────────────────

CREATE OR REPLACE FUNCTION public.vs_fin_statement_cash_flows(p_from date, p_to date)
RETURNS TABLE (section text, line_key text, label text, amount_cents bigint, sort integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM vs_private.fin_require_read();
  PERFORM vs_private.fin_check_range(p_from, p_to);
  RETURN QUERY
  WITH x AS (
    SELECT l.*, (l.entry_date >= p_from AND NOT l.is_opening) AS in_period FROM vs_private.fin_lines(p_to) l
  ), per AS (SELECT * FROM x WHERE in_period),
  bs AS (
    SELECT p.code, p.name, p.account_type, p.subtype, (-sum(p.net_dr))::bigint AS effect
    FROM per p WHERE p.account_type IN ('asset', 'liability') AND coalesce(p.subtype, '') <> 'cash'
    GROUP BY p.code, p.name, p.account_type, p.subtype HAVING sum(p.net_dr) <> 0
  ), rows AS (
    SELECT 'operating' AS s, 'change_in_net_assets' AS k, 'Change in net assets' AS lb,
      coalesce(-sum(p.net_dr) FILTER (WHERE p.na_class IS NOT NULL), 0)::bigint AS amt, 100 AS so FROM per p
    UNION ALL
    SELECT CASE WHEN b.subtype = 'fixed_asset' THEN 'investing' WHEN b.subtype = 'loan' THEN 'financing' ELSE 'operating' END,
      b.code,
      CASE WHEN b.subtype = 'contra' THEN 'Depreciation (non-cash): ' || b.name
        WHEN b.subtype = 'fixed_asset' THEN (CASE WHEN b.effect < 0 THEN 'Purchases: ' ELSE 'Sales: ' END) || b.name
        WHEN b.subtype = 'loan' THEN (CASE WHEN b.effect > 0 THEN 'Borrowed: ' ELSE 'Repaid: ' END) || b.name
        WHEN b.account_type = 'asset' THEN (CASE WHEN b.effect < 0 THEN 'Increase in ' ELSE 'Decrease in ' END) || b.name
        ELSE (CASE WHEN b.effect > 0 THEN 'Increase in ' ELSE 'Decrease in ' END) || b.name END,
      b.effect,
      CASE WHEN b.subtype = 'fixed_asset' THEN 300 WHEN b.subtype = 'loan' THEN 400 ELSE 110 END
    FROM bs b
  ), totals AS (
    SELECT coalesce(sum(r.amt) FILTER (WHERE r.s = 'operating'), 0) AS op, coalesce(sum(r.amt) FILTER (WHERE r.s = 'investing'), 0) AS inv,
      coalesce(sum(r.amt) FILTER (WHERE r.s = 'financing'), 0) AS fin FROM rows r
  ), cash AS (
    SELECT coalesce(sum(c.net_dr) FILTER (WHERE NOT c.in_period), 0) AS beg, coalesce(sum(c.net_dr) FILTER (WHERE c.in_period), 0) AS chg
    FROM x c WHERE c.subtype = 'cash'
  )
  SELECT r.s, r.k, r.lb, r.amt, r.so FROM rows r
  UNION ALL SELECT 'operating', 'net_operating', 'Net cash from operating activities', t.op::bigint, 199 FROM totals t
  UNION ALL SELECT 'investing', 'net_investing', 'Net cash from investing activities', t.inv::bigint, 399 FROM totals t
  UNION ALL SELECT 'financing', 'net_financing', 'Net cash from financing activities', t.fin::bigint, 499 FROM totals t
  UNION ALL SELECT 'cash', 'net_change', 'Net change in cash', c.chg::bigint, 500 FROM cash c
  UNION ALL SELECT 'cash', 'beginning', 'Cash, beginning of period', c.beg::bigint, 501 FROM cash c
  UNION ALL SELECT 'cash', 'ending', 'Cash, end of period', (c.beg + c.chg)::bigint, 502 FROM cash c
  UNION ALL SELECT 'check', 'difference', 'Difference (must be zero)', (t.op + t.inv + t.fin - c.chg)::bigint, 600 FROM totals t, cash c
  ORDER BY 5, 2;
END $$;

-- ─── SEFA ───────────────────────────────────────────────────────────────────

-- Awards marked federal, or not yet confirmed either way (shown as "not confirmed").
CREATE OR REPLACE FUNCTION public.vs_fin_sefa(p_from date, p_to date)
RETURNS TABLE (award_id uuid, funder_name text, award_name text, assistance_listing text, external_ref text,
  federal_status text, expenditures_cents bigint, subrecipient_cents bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM vs_private.fin_require_read();
  PERFORM vs_private.fin_check_range(p_from, p_to);
  RETURN QUERY
  SELECT a.id, a.funder_name, a.name, a.assistance_listing, a.external_ref,
    CASE WHEN coalesce(a.is_federal, f.is_federal) IS TRUE THEN 'federal' ELSE 'not confirmed' END,
    coalesce((SELECT sum(l.net_dr) FROM vs_private.fin_lines(p_to) l
      WHERE l.fund_id = a.fund_id AND l.entry_date >= p_from AND NOT l.is_opening
        AND (l.account_type = 'expense' OR l.subtype = 'fixed_asset')), 0)::bigint,
    NULL::bigint
  FROM public.vs_fin_awards a JOIN public.vs_fin_funds f ON f.id = a.fund_id
  WHERE coalesce(a.is_federal, f.is_federal) IS DISTINCT FROM false
  ORDER BY 6 DESC, a.funder_name, a.name;
END $$;

-- Single audit threshold: $1,000,000 for fiscal years starting on or after Oct 1 2024, $750,000 before.
CREATE OR REPLACE FUNCTION public.vs_fin_sefa_summary(p_fy integer)
RETURNS TABLE (fiscal_year integer, start_date date, end_date date, assumed boolean, federal_cents bigint,
  unconfirmed_cents bigint, threshold_cents bigint, single_audit_likely boolean, single_audit_possible boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE y record; v_fed bigint; v_unc bigint; v_th bigint;
BEGIN
  PERFORM vs_private.fin_require_read();
  SELECT * INTO y FROM public.vs_fin_fiscal_year(p_fy);
  SELECT coalesce(sum(s.expenditures_cents) FILTER (WHERE s.federal_status = 'federal'), 0),
    coalesce(sum(s.expenditures_cents) FILTER (WHERE s.federal_status <> 'federal'), 0)
    INTO v_fed, v_unc FROM public.vs_fin_sefa(y.start_date, y.end_date) s;
  v_th := CASE WHEN y.start_date >= DATE '2024-10-01' THEN 100000000 ELSE 75000000 END;
  RETURN QUERY SELECT p_fy, y.start_date, y.end_date, y.assumed, v_fed, v_unc, v_th, v_fed >= v_th, v_fed + v_unc >= v_th;
END $$;

-- ─── Funder packet pieces ───────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.vs_fin_award_period_budget(p_award uuid, p_from date, p_to date)
RETURNS TABLE (budget_line_id uuid, line_code text, name text, is_confirmed boolean, budget_cents bigint,
  period_cents bigint, to_date_cents bigint, remaining_cents bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_fund uuid;
BEGIN
  PERFORM vs_private.fin_require_read();
  PERFORM vs_private.fin_check_range(p_from, p_to);
  SELECT a.fund_id INTO v_fund FROM public.vs_fin_awards a WHERE a.id = p_award;
  IF v_fund IS NULL THEN RAISE EXCEPTION 'Award not found' USING ERRCODE = 'no_data_found'; END IF;
  RETURN QUERY
  WITH c AS (
    SELECT l.budget_line_id AS bl, l.net_dr, (l.entry_date >= p_from AND NOT l.is_opening) AS in_period
    FROM vs_private.fin_lines(p_to) l
    WHERE l.fund_id = v_fund AND (l.account_type = 'expense' OR l.subtype = 'fixed_asset')
  )
  SELECT b.id, b.line_code, b.name, b.is_confirmed, b.amount_cents,
    coalesce((SELECT sum(c.net_dr) FROM c WHERE c.bl = b.id AND c.in_period), 0)::bigint,
    coalesce((SELECT sum(c.net_dr) FROM c WHERE c.bl = b.id), 0)::bigint,
    (b.amount_cents - coalesce((SELECT sum(c.net_dr) FROM c WHERE c.bl = b.id), 0))::bigint
  FROM public.vs_fin_budget_lines b WHERE b.award_id = p_award
  UNION ALL
  SELECT NULL::uuid, 'unbudgeted', 'Costs with no budget line', true, 0::bigint,
    coalesce((SELECT sum(c.net_dr) FROM c WHERE c.bl IS NULL AND c.in_period), 0)::bigint,
    coalesce((SELECT sum(c.net_dr) FROM c WHERE c.bl IS NULL), 0)::bigint,
    (0 - coalesce((SELECT sum(c.net_dr) FROM c WHERE c.bl IS NULL), 0))::bigint;
END $$;

CREATE OR REPLACE FUNCTION vs_private.fin_doc_count(p_entry uuid, p_bank_txn uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT count(DISTINCT d.id)::integer FROM public.vs_fin_documents d
  WHERE d.status <> 'rejected' AND (d.journal_entry_id = p_entry
    OR (p_bank_txn IS NOT NULL AND d.bank_transaction_id = p_bank_txn)
    OR (p_bank_txn IS NOT NULL AND d.check_id IN (SELECT k.id FROM public.vs_fin_checks k WHERE k.bank_transaction_id = p_bank_txn)))
$$;

CREATE OR REPLACE FUNCTION public.vs_fin_award_packet_lines(p_award uuid, p_from date, p_to date)
RETURNS TABLE (entry_number bigint, entry_date date, memo text, code text, account_name text, line_code text,
  payee_name text, amount_cents bigint, doc_count integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_fund uuid;
BEGIN
  PERFORM vs_private.fin_require_read();
  PERFORM vs_private.fin_check_range(p_from, p_to);
  SELECT a.fund_id INTO v_fund FROM public.vs_fin_awards a WHERE a.id = p_award;
  IF v_fund IS NULL THEN RAISE EXCEPTION 'Award not found' USING ERRCODE = 'no_data_found'; END IF;
  RETURN QUERY
  SELECT e.entry_number, l.entry_date, e.memo, l.code, l.name, bl.line_code, p.display_name, l.net_dr,
    vs_private.fin_doc_count(l.entry_id, l.bank_transaction_id)
  FROM vs_private.fin_lines(p_to) l
  JOIN public.vs_fin_journal_entries e ON e.id = l.entry_id
  LEFT JOIN public.vs_fin_budget_lines bl ON bl.id = l.budget_line_id
  LEFT JOIN public.vs_fin_payees p ON p.id = l.payee_id
  WHERE l.fund_id = v_fund AND l.entry_date >= p_from AND NOT l.is_opening
    AND (l.account_type IN ('expense', 'revenue') OR l.subtype = 'fixed_asset')
  ORDER BY l.entry_date, e.entry_number;
END $$;

-- ─── CPA packet pieces ──────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.vs_fin_general_ledger(p_from date, p_to date)
RETURNS TABLE (entry_number bigint, entry_date date, source_type text, memo text, line_no integer, code text,
  account_name text, fund_code text, functional_class text, budget_line text, payee_name text,
  debit_cents bigint, credit_cents bigint, description text, entered_by text, approved_by text,
  approved_at timestamptz, doc_count integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM vs_private.fin_require_read();
  PERFORM vs_private.fin_check_range(p_from, p_to);
  RETURN QUERY
  SELECT e.entry_number, e.entry_date, e.source_type, e.memo, l.line_no, a.code, a.name, f.code, l.functional_class,
    bl.line_code, p.display_name, l.debit_cents, l.credit_cents, l.description,
    coalesce(oe.display_name, oe.email, CASE WHEN e.entered_by IS NULL THEN 'system' END),
    coalesce(oa.display_name, oa.email), e.approved_at,
    vs_private.fin_doc_count(e.id, l.bank_transaction_id)
  FROM public.vs_fin_journal_entries e
  JOIN public.vs_fin_journal_lines l ON l.entry_id = e.id
  JOIN public.vs_fin_accounts a ON a.id = l.account_id
  JOIN public.vs_fin_funds f ON f.id = l.fund_id
  LEFT JOIN public.vs_fin_budget_lines bl ON bl.id = l.budget_line_id
  LEFT JOIN public.vs_fin_payees p ON p.id = l.payee_id
  LEFT JOIN public.vs_operators oe ON oe.user_id = e.entered_by
  LEFT JOIN public.vs_operators oa ON oa.user_id = e.approved_by
  WHERE e.status = 'posted' AND e.entry_date BETWEEN p_from AND p_to
  ORDER BY e.entry_date, e.entry_number, l.line_no;
END $$;

-- Every support document tied to the period (entries, bank lines, checks, bills,
-- requisitions) plus payee W-9s and agreements. File names and fingerprints only.
CREATE OR REPLACE FUNCTION public.vs_fin_support_documents(p_from date, p_to date)
RETURNS TABLE (document_id uuid, doc_type text, file_name text, status text, sha256 text, uploaded_at timestamptz,
  linked_to text, linked_date date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM vs_private.fin_require_read();
  PERFORM vs_private.fin_check_range(p_from, p_to);
  RETURN QUERY
  SELECT d.id, d.doc_type, d.file_name, d.status, d.sha256, d.uploaded_at,
    CASE WHEN e.id IS NOT NULL THEN 'entry #' || e.entry_number
      WHEN t.id IS NOT NULL THEN 'bank line ' || t.posted_on || ' ' || left(coalesce(t.description, ''), 60)
      WHEN k.id IS NOT NULL THEN 'check ' || coalesce(k.check_number, '?')
      WHEN b.id IS NOT NULL THEN 'bill ' || coalesce(b.bill_number, '') || ' ' || left(b.description, 60)
      WHEN q.id IS NOT NULL THEN 'requisition ' || q.number
      WHEN p.id IS NOT NULL THEN 'payee ' || p.display_name
      ELSE 'other' END,
    coalesce(e.entry_date, t.posted_on, k.posted_on, b.bill_date, q.period_end, d.uploaded_at::date)
  FROM public.vs_fin_documents d
  LEFT JOIN public.vs_fin_journal_entries e ON e.id = d.journal_entry_id
  LEFT JOIN public.vs_fin_bank_transactions t ON t.id = d.bank_transaction_id
  LEFT JOIN public.vs_fin_checks k ON k.id = d.check_id
  LEFT JOIN public.vs_fin_bills b ON b.id = d.bill_id
  LEFT JOIN public.vs_fin_requisitions q ON q.id = d.requisition_id
  LEFT JOIN public.vs_fin_payees p ON p.id = d.payee_id
  WHERE coalesce(e.entry_date, t.posted_on, k.posted_on, b.bill_date, q.period_end) BETWEEN p_from AND p_to
     OR (d.payee_id IS NOT NULL AND d.doc_type IN ('w9', 'lease', 'payment_agreement')
         AND d.journal_entry_id IS NULL AND d.bank_transaction_id IS NULL AND d.check_id IS NULL)
  ORDER BY 8, 7;
END $$;

-- What is still unconfirmed or open for a fiscal year (the packet lists these; nothing is guessed).
CREATE OR REPLACE FUNCTION public.vs_fin_open_items(p_fy integer)
RETURNS TABLE (area text, item text, detail text, blocks_close boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE y record; m date; v bigint; r record;
BEGIN
  PERFORM vs_private.fin_require_read();
  SELECT * INTO y FROM public.vs_fin_fiscal_year(p_fy);
  IF y.assumed THEN
    area := 'Settings'; item := 'Fiscal year start not confirmed';
    detail := 'Reports assume the year starts ' || to_char(y.start_date, 'FMMonth FMDD') || '. A finance admin sets the real start month.';
    blocks_close := true; RETURN NEXT;
  END IF;
  IF (SELECT books_start_date FROM public.vs_fin_settings WHERE id = 1) IS NULL THEN
    area := 'Settings'; item := 'Books start date not set'; detail := 'Opening balances are dated from it.'; blocks_close := false; RETURN NEXT;
  END IF;
  m := y.start_date;
  WHILE m <= y.end_date LOOP
    IF NOT public.vs_fin_period_is_closed(m) THEN
      area := 'Months'; item := to_char(m, 'YYYY-MM') || ' is not closed'; detail := 'Close every month of the year first.';
      blocks_close := true; RETURN NEXT;
    END IF;
    m := (m + interval '1 month')::date;
  END LOOP;
  SELECT count(*) INTO v FROM public.vs_fin_journal_entries
    WHERE entry_date BETWEEN y.start_date AND y.end_date AND status IN ('draft', 'pending_approval');
  IF v > 0 THEN
    area := 'Entries'; item := v || ' draft or unapproved entries'; detail := 'Post, reject or delete them.'; blocks_close := true; RETURN NEXT;
  END IF;
  FOR r IN SELECT l.code, l.name, l.subtype, sum(l.net_dr)::bigint AS bal FROM vs_private.fin_lines(y.end_date) l
    JOIN public.vs_fin_accounts a ON a.id = l.account_id
    WHERE a.is_holding GROUP BY l.code, l.name, l.subtype HAVING sum(l.net_dr) <> 0 ORDER BY l.code LOOP
    area := 'Balances'; item := r.code || ' ' || r.name || ' is not zero at year end';
    detail := CASE WHEN r.subtype = 'opening' THEN 'Opening balances still need to be allocated to net asset classes.'
      ELSE 'Holding and suspense accounts must be cleared.' END;
    blocks_close := true; RETURN NEXT;
  END LOOP;
  FOR r IN SELECT f.name, vs_private.fin_unreleased_costs(f.id, y.end_date) AS amt FROM public.vs_fin_funds f
    WHERE f.restriction = 'with_donor_restrictions' LOOP
    IF r.amt > 0 THEN
      area := 'Restrictions'; item := r.name || ': costs not yet released from restriction';
      detail := 'Draft and approve the release through ' || y.end_date || '.'; blocks_close := true; RETURN NEXT;
    END IF;
  END LOOP;
  FOR r IN SELECT s.funder_name, s.award_name FROM public.vs_fin_sefa(y.start_date, y.end_date) s
    WHERE s.federal_status <> 'federal' AND s.expenditures_cents <> 0 LOOP
    area := 'Awards'; item := r.funder_name || ' - ' || r.award_name || ': federal or not?';
    detail := 'Confirm from the award document so the SEFA is right.'; blocks_close := true; RETURN NEXT;
  END LOOP;
  FOR r IN SELECT s.funder_name, s.award_name FROM public.vs_fin_sefa(y.start_date, y.end_date) s
    WHERE s.federal_status = 'federal' AND s.assistance_listing IS NULL AND s.expenditures_cents <> 0 LOOP
    area := 'Awards'; item := r.funder_name || ' - ' || r.award_name || ': assistance listing number missing';
    detail := 'Needed on the SEFA.'; blocks_close := false; RETURN NEXT;
  END LOOP;
  FOR r IN SELECT a.funder_name, a.name, a.amount_confirmed, a.period_confirmed, a.unconfirmed_notes FROM public.vs_fin_awards a
    WHERE NOT a.amount_confirmed OR NOT a.period_confirmed OR a.unconfirmed_notes IS NOT NULL ORDER BY a.funder_name LOOP
    area := 'Awards'; item := r.funder_name || ' - ' || r.name || ': not confirmed from a signed document';
    detail := concat_ws('; ', CASE WHEN NOT r.amount_confirmed THEN 'amount' END, CASE WHEN NOT r.period_confirmed THEN 'period' END, r.unconfirmed_notes);
    blocks_close := false; RETURN NEXT;
  END LOOP;
  FOR r IN SELECT f.name FROM public.vs_fin_funds f WHERE NOT f.restriction_confirmed ORDER BY f.name LOOP
    area := 'Funds'; item := r.name || ': restriction not confirmed'; detail := 'Confirm with the donor or award document.';
    blocks_close := false; RETURN NEXT;
  END LOOP;
  SELECT count(*) INTO v FROM public.vs_fin_bank_accounts ba CROSS JOIN generate_series(y.start_date, y.end_date, interval '1 month') g
    WHERE ba.status = 'open' AND (ba.opened_on IS NULL OR ba.opened_on <= (g + interval '1 month - 1 day')::date) AND NOT EXISTS (SELECT 1 FROM public.vs_fin_reconciliations rc
      WHERE rc.bank_account_id = ba.id AND rc.period_month = g::date AND rc.status = 'signed_off');
  IF v > 0 THEN
    area := 'Banking'; item := v || ' bank account-months without a signed reconciliation';
    detail := 'Each account and month needs a signed reconciliation for the CPA.'; blocks_close := false; RETURN NEXT;
  END IF;
  IF EXISTS (SELECT 1 FROM public.vs_fin_year_closes yc WHERE yc.fiscal_year = p_fy AND yc.status = 'closed') THEN
    area := 'Year'; item := 'FY ' || p_fy || ' is closed'; detail := 'Reopen it to change anything.'; blocks_close := true; RETURN NEXT;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION vs_private.fin_year_snapshot(p_end date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'as_of', p_end,
    'accounts', coalesce((SELECT jsonb_object_agg(t.code, t.bal) FROM (
      SELECT l.code, sum(l.net_dr)::bigint AS bal FROM vs_private.fin_lines(p_end) l GROUP BY l.code HAVING sum(l.net_dr) <> 0) t), '{}'::jsonb),
    'net_assets', jsonb_build_object(
      'without', coalesce((SELECT -sum(l.net_dr) FROM vs_private.fin_lines(p_end) l WHERE l.na_class = 'without'), 0),
      'with', coalesce((SELECT -sum(l.net_dr) FROM vs_private.fin_lines(p_end) l WHERE l.na_class = 'with'), 0),
      'unallocated', coalesce((SELECT -sum(l.net_dr) FROM vs_private.fin_lines(p_end) l WHERE l.na_class = 'unallocated'), 0)))
$$;

CREATE OR REPLACE FUNCTION public.vs_fin_close_year(p_fy integer, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE y record; v text[];
BEGIN
  IF NOT public.vs_fin_has_role('approver') OR auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Only an approver can close a fiscal year' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO y FROM public.vs_fin_fiscal_year(p_fy);
  SELECT array_agg(o.item ORDER BY o.area, o.item) INTO v FROM public.vs_fin_open_items(p_fy) o WHERE o.blocks_close;
  IF cardinality(v) > 0 THEN
    RAISE EXCEPTION 'FY % cannot close yet: %', p_fy, array_to_string(v, '; ') USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.vs_fin_year_closes AS c (fiscal_year, start_date, end_date, status, closed_by, closed_at, close_note, snapshot)
  VALUES (p_fy, y.start_date, y.end_date, 'closed', auth.uid(), now(), nullif(btrim(coalesce(p_note, '')), ''),
    vs_private.fin_year_snapshot(y.end_date))
  ON CONFLICT (fiscal_year) DO UPDATE SET start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date, status = 'closed',
    closed_by = EXCLUDED.closed_by, closed_at = EXCLUDED.closed_at, close_note = EXCLUDED.close_note,
    snapshot = EXCLUDED.snapshot, updated_at = now();
  INSERT INTO public.vs_fin_year_close_events (fiscal_year, action, reason) VALUES (p_fy, 'close', nullif(btrim(coalesce(p_note, '')), ''));
END $$;

CREATE OR REPLACE FUNCTION public.vs_fin_reopen_year(p_fy integer, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.vs_fin_has_role('approver') OR auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Only an approver can reopen a fiscal year' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF btrim(coalesce(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Say why the year is being reopened' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.vs_fin_year_closes SET status = 'reopened', reopened_by = auth.uid(), reopened_at = now(),
    reopen_reason = btrim(p_reason), updated_at = now()
  WHERE fiscal_year = p_fy AND status = 'closed';
  IF NOT FOUND THEN RAISE EXCEPTION 'FY % is not closed', p_fy USING ERRCODE = 'check_violation'; END IF;
  INSERT INTO public.vs_fin_year_close_events (fiscal_year, action, reason) VALUES (p_fy, 'reopen', btrim(p_reason));
END $$;

-- Has anything changed in a closed year since it was closed? (Should never be true.)
CREATE OR REPLACE FUNCTION public.vs_fin_year_drift(p_fy integer)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE c record;
BEGIN
  PERFORM vs_private.fin_require_read();
  SELECT * INTO c FROM public.vs_fin_year_closes WHERE fiscal_year = p_fy AND status = 'closed';
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN c.snapshot IS DISTINCT FROM vs_private.fin_year_snapshot(c.end_date);
END $$;

-- ─── Privileges, row-level security, audit ──────────────────────────────────

ALTER TABLE public.vs_fin_year_closes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vs_fin_year_close_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vs_fin_year_closes, public.vs_fin_year_close_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.vs_fin_year_closes, public.vs_fin_year_close_events TO authenticated;
DROP POLICY IF EXISTS vs_fin_read ON public.vs_fin_year_closes;
CREATE POLICY vs_fin_read ON public.vs_fin_year_closes FOR SELECT TO authenticated USING (public.vs_fin_can_read());
DROP POLICY IF EXISTS vs_fin_read ON public.vs_fin_year_close_events;
CREATE POLICY vs_fin_read ON public.vs_fin_year_close_events FOR SELECT TO authenticated USING (public.vs_fin_can_read());
DROP TRIGGER IF EXISTS vs_audit ON public.vs_fin_year_closes;
CREATE TRIGGER vs_audit AFTER INSERT OR UPDATE OR DELETE ON public.vs_fin_year_closes
  FOR EACH ROW EXECUTE FUNCTION vs_private.audit_row_change();
DROP TRIGGER IF EXISTS vs_audit ON public.vs_fin_year_close_events;
CREATE TRIGGER vs_audit AFTER INSERT OR UPDATE OR DELETE ON public.vs_fin_year_close_events
  FOR EACH ROW EXECUTE FUNCTION vs_private.audit_row_change();

REVOKE ALL ON FUNCTION vs_private.fin_fy_start_month(), vs_private.fin_year_closed_on(date),
  vs_private.fin_lines(date), vs_private.fin_require_read(), vs_private.fin_check_range(date, date),
  vs_private.fin_doc_count(uuid, uuid), vs_private.fin_year_snapshot(date) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.vs_fin_fiscal_year(integer), public.vs_fin_fiscal_year_of(date),
  public.vs_fin_statement_position(date), public.vs_fin_statement_activities(date, date),
  public.vs_fin_statement_functional(date, date), public.vs_fin_statement_cash_flows(date, date),
  public.vs_fin_sefa(date, date), public.vs_fin_sefa_summary(integer),
  public.vs_fin_award_period_budget(uuid, date, date), public.vs_fin_award_packet_lines(uuid, date, date),
  public.vs_fin_general_ledger(date, date), public.vs_fin_support_documents(date, date),
  public.vs_fin_open_items(integer), public.vs_fin_close_year(integer, text), public.vs_fin_reopen_year(integer, text),
  public.vs_fin_year_drift(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vs_fin_fiscal_year(integer), public.vs_fin_fiscal_year_of(date),
  public.vs_fin_statement_position(date), public.vs_fin_statement_activities(date, date),
  public.vs_fin_statement_functional(date, date), public.vs_fin_statement_cash_flows(date, date),
  public.vs_fin_sefa(date, date), public.vs_fin_sefa_summary(integer),
  public.vs_fin_award_period_budget(uuid, date, date), public.vs_fin_award_packet_lines(uuid, date, date),
  public.vs_fin_general_ledger(date, date), public.vs_fin_support_documents(date, date),
  public.vs_fin_open_items(integer), public.vs_fin_close_year(integer, text), public.vs_fin_reopen_year(integer, text),
  public.vs_fin_year_drift(integer) TO authenticated, service_role;
