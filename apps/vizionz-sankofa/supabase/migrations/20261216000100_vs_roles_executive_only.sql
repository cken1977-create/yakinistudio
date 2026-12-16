-- VIZIONZ SANKOFA · Rule 1 (Clarence, Dec 16 2026): only executives assign or change roles.
--
-- Executives are Clarence, Khadijah and Carly (all three admin accounts are
-- executive today). Before this change, operators could also invite people
-- with a role, change roles and remove access, and two older policies let any
-- account whose account role is 'operator' insert or update vs_operators.
--
-- After this change:
--   * vs_operators: only executives may insert or update rows from the app.
--     (Everyone still reads their own row; executives and operators read all.
--     Self-service settings and last-active times go through their own
--     functions and are not affected.)
--   * vs_invites: executives and operators can read invites; only executives
--     create, change or withdraw them (an invite carries a role).
--   * A guard trigger refuses any change to access_role, account role or
--     revoked access unless an executive makes it, or a person is accepting
--     their own open invite. It now also checks new rows.
--   * The last active executive cannot be demoted or removed, so the
--     organization can never lock itself out of role management.
-- Safe to run more than once. No data is changed.

DROP POLICY IF EXISTS "Operators can invite new operators" ON public.vs_operators;
DROP POLICY IF EXISTS "Operators can update vs_operators" ON public.vs_operators;

DROP POLICY IF EXISTS vs_operators_admin_insert ON public.vs_operators;
CREATE POLICY vs_operators_admin_insert ON public.vs_operators
  FOR INSERT TO authenticated WITH CHECK (public.vs_has_role('executive'));

DROP POLICY IF EXISTS vs_operators_admin_update ON public.vs_operators;
CREATE POLICY vs_operators_admin_update ON public.vs_operators
  FOR UPDATE TO authenticated USING (public.vs_has_role('executive'))
  WITH CHECK (public.vs_has_role('executive'));

DROP POLICY IF EXISTS vs_invites_manage ON public.vs_invites;
DROP POLICY IF EXISTS vs_invites_select ON public.vs_invites;
CREATE POLICY vs_invites_select ON public.vs_invites
  FOR SELECT TO authenticated USING (public.vs_has_role('executive', 'operator'));
DROP POLICY IF EXISTS vs_invites_insert ON public.vs_invites;
CREATE POLICY vs_invites_insert ON public.vs_invites
  FOR INSERT TO authenticated WITH CHECK (public.vs_has_role('executive'));
DROP POLICY IF EXISTS vs_invites_update ON public.vs_invites;
CREATE POLICY vs_invites_update ON public.vs_invites
  FOR UPDATE TO authenticated USING (public.vs_has_role('executive'))
  WITH CHECK (public.vs_has_role('executive'));

CREATE OR REPLACE FUNCTION vs_private.guard_access_role_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- Only app sign-ins (signed-in users) are limited here. Server jobs and direct
  -- database work run under other roles and are not affected.
  IF auth.uid() IS NULL
     OR coalesce(current_setting('role', true), '') NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- A new account waiting for a role carries no role.
    IF NEW.access_role IS NULL AND NEW.role = 'pending' AND NEW.revoked_at IS NULL THEN RETURN NEW; END IF;
  ELSIF NEW.access_role IS NOT DISTINCT FROM OLD.access_role
    AND NEW.role IS NOT DISTINCT FROM OLD.role
    AND NEW.revoked_at IS NOT DISTINCT FROM OLD.revoked_at THEN
    RETURN NEW;
  END IF;

  -- Never demote or remove the last active executive.
  IF TG_OP = 'UPDATE' AND OLD.access_role = 'executive' AND OLD.revoked_at IS NULL
     AND (NEW.access_role IS DISTINCT FROM 'executive' OR NEW.revoked_at IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM public.vs_operators o
       WHERE o.user_id <> OLD.user_id AND o.access_role = 'executive'
         AND o.revoked_at IS NULL AND o.role <> 'pending') THEN
    RAISE EXCEPTION 'The last executive cannot be demoted or removed' USING ERRCODE = '42501';
  END IF;

  IF public.vs_has_role('executive') THEN RETURN NEW; END IF;

  -- A person accepting their own open invite gets exactly the invite's role.
  IF EXISTS (SELECT 1 FROM public.vs_invites i
       WHERE i.id::text = current_setting('vs.invite_accept', true)
         AND i.email = lower(NEW.email) AND i.access_role IS NOT DISTINCT FROM NEW.access_role
         AND i.accepted_at IS NULL AND i.revoked_at IS NULL)
     AND NEW.user_id = auth.uid() AND NEW.revoked_at IS NULL THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Only an executive can assign or change roles' USING ERRCODE = '42501';
END $$;

DROP TRIGGER IF EXISTS vs_operators_guard_access_role ON public.vs_operators;
CREATE TRIGGER vs_operators_guard_access_role BEFORE INSERT OR UPDATE ON public.vs_operators
  FOR EACH ROW EXECUTE FUNCTION vs_private.guard_access_role_change();

-- Rollback (restores the Oct 17 behavior, executives and operators):
--   re-run supabase/migrations/20261017000100_vs_roles_and_scoped_rls.sql (vs_operators section)
--   and 20261017001000_vs_invites.sql, then
--   DROP POLICY vs_invites_select, vs_invites_insert, vs_invites_update ON public.vs_invites.
