-- VIZIONZ SANKOFA · Rule 1: only executives assign or change roles (FAKE data).
-- Runs after rls-audit-tests.sql and hr-chat-tests.sql (reuses vs_test.ok / vs_test.login).
\set ON_ERROR_STOP on
SET client_min_messages = notice;

-- ── Operator: may read the team, may not touch roles, invites or access ─────
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-0000000000a1', 'test.operator@example.test');
SELECT vs_test.ok((SELECT count(*) FROM vs_operators) >= 5, 'an operator can still see the team list');
DO $$ BEGIN
  BEGIN
    UPDATE vs_operators SET access_role = 'executive' WHERE user_id = '00000000-0000-0000-0000-0000000000c1';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF NOT (SELECT access_role = 'case_manager' FROM vs_operators WHERE user_id = '00000000-0000-0000-0000-0000000000c1') THEN
    RAISE EXCEPTION 'FAIL: an operator cannot change a case manager''s role';
  END IF;
  RAISE NOTICE 'PASS: an operator cannot change a case manager''s role';
END $$;
DO $$ BEGIN
  BEGIN
    UPDATE vs_operators SET revoked_at = now() WHERE user_id = '00000000-0000-0000-0000-0000000000c2';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF NOT (SELECT revoked_at IS NULL FROM vs_operators WHERE user_id = '00000000-0000-0000-0000-0000000000c2') THEN
    RAISE EXCEPTION 'FAIL: an operator cannot remove someone''s access';
  END IF;
  RAISE NOTICE 'PASS: an operator cannot remove someone''s access';
END $$;
DO $$ BEGIN
  BEGIN
    UPDATE vs_operators SET access_role = 'executive' WHERE user_id = '00000000-0000-0000-0000-0000000000a1';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF NOT (SELECT access_role = 'operator' FROM vs_operators WHERE user_id = '00000000-0000-0000-0000-0000000000a1') THEN
    RAISE EXCEPTION 'FAIL: an operator cannot promote themselves';
  END IF;
  RAISE NOTICE 'PASS: an operator cannot promote themselves';
END $$;
DO $$ BEGIN
  INSERT INTO vs_invites (email, display_name, access_role) VALUES ('test.sneak@example.test', 'Sneak', 'executive');
  RAISE EXCEPTION 'FAIL: an operator created an invite with a role';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS: an operator cannot invite someone with a role';
END $$;
DO $$ BEGIN
  INSERT INTO vs_operators (user_id, email, display_name, role, access_role)
  VALUES ('00000000-0000-0000-0000-0000000000b9', 'test.ghost@example.test', 'Ghost', 'operator', 'executive');
  RAISE EXCEPTION 'FAIL: an operator inserted an executive account';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS: an operator cannot add an account with a role';
END $$;
SELECT vs_test.ok((SELECT count(*) FROM vs_invites) >= 1, 'an operator can still read invites');

-- ── Case manager and read-only leadership: no role changes ─────────────────
SELECT vs_test.login('00000000-0000-0000-0000-0000000000c1', 'test.cm.a@example.test');
DO $$ BEGIN
  BEGIN
    UPDATE vs_operators SET access_role = 'executive' WHERE user_id = '00000000-0000-0000-0000-0000000000c1';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF NOT (SELECT access_role = 'case_manager' FROM vs_operators WHERE user_id = '00000000-0000-0000-0000-0000000000c1') THEN
    RAISE EXCEPTION 'FAIL: a case manager cannot promote themselves';
  END IF;
  RAISE NOTICE 'PASS: a case manager cannot promote themselves';
END $$;
SELECT vs_test.login('00000000-0000-0000-0000-0000000000d1', 'test.leadership@example.test');
DO $$ BEGIN
  BEGIN
    UPDATE vs_operators SET access_role = 'executive' WHERE user_id = '00000000-0000-0000-0000-0000000000d1';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF NOT (SELECT access_role = 'leadership_readonly' FROM vs_operators WHERE user_id = '00000000-0000-0000-0000-0000000000d1') THEN
    RAISE EXCEPTION 'FAIL: read-only leadership cannot promote themselves';
  END IF;
  RAISE NOTICE 'PASS: read-only leadership cannot promote themselves';
END $$;

-- ── Executive: may assign roles, invite and remove access ──────────────────
SELECT vs_test.login('00000000-0000-0000-0000-0000000000e1', 'test.exec@example.test');
UPDATE vs_operators SET access_role = 'operator' WHERE user_id = '00000000-0000-0000-0000-0000000000d1';
SELECT vs_test.ok((SELECT access_role = 'operator' FROM vs_operators WHERE user_id = '00000000-0000-0000-0000-0000000000d1'), 'an executive can change a role');
UPDATE vs_operators SET access_role = 'leadership_readonly' WHERE user_id = '00000000-0000-0000-0000-0000000000d1';
INSERT INTO vs_invites (id, email, display_name, access_role)
  VALUES ('00000000-0000-0000-0000-0000000096a1', 'test.invited@example.test', 'Test Invited', 'case_manager');
SELECT vs_test.ok((SELECT count(*) FROM vs_invites WHERE email = 'test.invited@example.test') = 1, 'an executive can invite someone with a role');
DO $$ BEGIN
  UPDATE vs_operators SET access_role = 'operator' WHERE user_id = '00000000-0000-0000-0000-0000000000e1';
  RAISE EXCEPTION 'FAIL: the last executive was demoted';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS: the last executive cannot be demoted';
END $$;
RESET ROLE;

-- ── Accepting your own invite still applies exactly the invited role ───────
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000cb', 'test.invited@example.test');
SET ROLE authenticated;
SELECT vs_test.login('00000000-0000-0000-0000-0000000000cb', 'test.invited@example.test');
SELECT vs_test.ok(vs_accept_invite() = 'case_manager', 'a new person accepting their invite gets the invited role');
SELECT vs_test.ok((SELECT access_role = 'case_manager' FROM vs_operators WHERE user_id = '00000000-0000-0000-0000-0000000000cb'),
  'the accepted role is the one an executive chose');
DO $$ BEGIN
  BEGIN
    UPDATE vs_operators SET access_role = 'executive' WHERE user_id = '00000000-0000-0000-0000-0000000000cb';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF NOT (SELECT access_role = 'case_manager' FROM vs_operators WHERE user_id = '00000000-0000-0000-0000-0000000000cb') THEN
    RAISE EXCEPTION 'FAIL: after accepting, they still cannot change their own role';
  END IF;
  RAISE NOTICE 'PASS: after accepting, they still cannot change their own role';
END $$;
RESET ROLE;
