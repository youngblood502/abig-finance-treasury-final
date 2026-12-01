-- ABIG Finance - Deactivating a person: hardening after the second independent review (ABIG-PMS Phase 1; P21 and P22 unchanged in meaning).
--
-- What was wrong, each reproduced on a disposable database before it was corrected:
--   1. The reason for deactivating a person could be read by the person who wrote it after they stopped being an administrator, because everyone could read
--      the audit entries they acted in. Now only system administrators read that entry, in the database; and only the database writes it.
--   2. A company that was created and activated while a person's deactivation was still open was not locked by it, and could end up active with an inactive
--      required person. Now everything a company's setup depends on first takes one lock: shared for one company, exclusive for a person, a role or its permissions.
--   3. Several people deactivated by one statement were looked at one by one. Two people who were each the other's only help (the third person holding every role)
--      made the whole statement fail at commit instead of deactivating the company. Now a statement's people are looked at together.
--   4. Who is told was decided with the start of the transaction, so someone given their role while it waited was left out. Now the clock is used.
--   5. A company inactive a second time, with no worker run in between, gave no second notice of its held payments. Now there is one for each time it is inactive.
--
-- Lock order: the setup lock, then company rows in order of id, then the row being changed. Submissions and the release of scheduled requests take company rows
-- only. Forward only. No stored row is changed: one new column without a value.

-- ---------- Pre-check ----------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'admin_deactivate_user') THEN
    RAISE EXCEPTION 'migration 20261124000100 has not been applied; stopping before anything is changed';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'audit_restricted') THEN
    RAISE EXCEPTION 'this migration is already there; stopping before anything is changed';
  END IF;
  IF EXISTS (SELECT 1 FROM audit_events WHERE action = 'USER_DEACTIVATED' AND company_id IS NOT NULL) THEN
    RAISE EXCEPTION 'an audit entry of a person''s deactivation names a company; look into it before this migration';
  END IF;
END $$;

-- ---------- 1. The reason: administrators only, and written by the database only ----------
-- Entries that only system administrators may read. The rule is on the kind of entry, not on who acted.
CREATE FUNCTION audit_restricted(p_action text) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $$ SELECT p_action = 'USER_DEACTIVATED' $$;
DROP POLICY audit_read ON audit_events;
CREATE POLICY audit_read ON audit_events FOR SELECT TO abig_app
  USING (app_is_admin() OR (NOT audit_restricted(action) AND (actor_id = app_user_id() OR company_id IN (SELECT app_member_companies('FINANCE_MANAGER')) OR company_id IN (SELECT app_group_companies()))));
DROP POLICY audit_insert ON audit_events;
CREATE POLICY audit_insert ON audit_events FOR INSERT TO abig_app WITH CHECK (actor_id = app_user_id() AND NOT audit_restricted(action));
-- Such an entry never belongs to a company, so no company's reader can come near it whatever the policies become.
ALTER TABLE audit_events ADD CONSTRAINT audit_events_restricted_chk CHECK (NOT audit_restricted(action) OR company_id IS NULL);

-- ---------- 2. One lock for everything a setup depends on ----------
CREATE OR REPLACE FUNCTION company_setup_lock(p_companies uuid[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF p_companies IS NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('company-setup', 0)); ELSE PERFORM pg_advisory_xact_lock_shared(hashtextextended('company-setup', 0)); END IF;
  PERFORM 1 FROM companies WHERE p_companies IS NULL OR id = ANY (p_companies) ORDER BY id FOR NO KEY UPDATE;
END $$;
CREATE OR REPLACE FUNCTION company_for_status(p_company uuid, p_version integer, p_action text) RETURNS companies LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o companies;
BEGIN
  IF NOT app_is_admin() THEN RAISE EXCEPTION 'only a system administrator can % a company', p_action USING ERRCODE = '42501'; END IF;
  PERFORM company_setup_lock(ARRAY[p_company]);
  SELECT * INTO o FROM companies WHERE id = p_company;
  IF NOT FOUND THEN RAISE EXCEPTION 'company not found' USING ERRCODE = 'P0002'; END IF;
  IF p_version IS NULL OR o.activation_version <> p_version THEN
    RAISE EXCEPTION 'this company''s status was changed since you opened the page; look at it again before deciding' USING ERRCODE = '40001';
  END IF;
  RETURN o;
END $$;
-- As 20261124000000, and: a company that becomes active by any other statement also waits for a person's or a role's change that is still open.
CREATE OR REPLACE FUNCTION companies_activation_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE f jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_active AND NEW.activated_at IS NULL THEN NEW.activated_at := NEW.created_at; END IF;
    NEW.activation_version := 0;
    RETURN NEW;
  END IF;
  IF OLD.activated_at IS NOT NULL AND (NEW.activated_at IS DISTINCT FROM OLD.activated_at OR NEW.activated_by IS DISTINCT FROM OLD.activated_by) THEN
    RAISE EXCEPTION 'a company''s activation record cannot be changed' USING ERRCODE = '42501';
  END IF;
  NEW.activation_version := OLD.activation_version + (NEW.is_active IS DISTINCT FROM OLD.is_active)::int;
  IF NEW.is_active AND NOT OLD.is_active THEN
    PERFORM pg_advisory_xact_lock_shared(hashtextextended('company-setup', 0));
    f := company_activation_failures(NEW.id);
    IF jsonb_array_length(f) > 0 THEN
      RAISE EXCEPTION 'this company cannot be % yet: %', CASE WHEN OLD.activated_at IS NULL THEN 'activated' ELSE 'reactivated' END,
        (SELECT string_agg(x->>'message', '; ' ORDER BY n) FROM jsonb_array_elements(f) WITH ORDINALITY AS t(x, n)) USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- ---------- 3. The people of one statement, together ----------
DROP FUNCTION admin_user_deactivation_impact(uuid);
DROP TRIGGER users_companies_deactivated ON users;
DROP FUNCTION person_status_changed();
DROP FUNCTION company_setup_failures(uuid, uuid, uuid);   -- only company_activation_failures calls it, and that is replaced below
DROP FUNCTION company_setup_people(uuid, text, uuid, uuid);

CREATE FUNCTION company_setup_people(p_company uuid, p_perm text, p_also uuid[], p_without uuid[]) RETURNS SETOF uuid LANGUAGE sql VOLATILE ROWS 10 SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT DISTINCT m.user_id FROM company_memberships m JOIN users u ON u.id = m.user_id AND (u.is_active OR u.id = ANY (COALESCE(p_also, '{}'))) AND NOT u.id = ANY (COALESCE(p_without, '{}'))
      JOIN membership_roles mr ON mr.membership_id = m.id JOIN roles r ON r.id = mr.role_id AND r.is_active
      JOIN role_permissions rp ON rp.role_id = r.id JOIN permissions p ON p.id = rp.permission_id AND p.code = p_perm
      WHERE m.company_id = p_company AND m.revoked_at IS NULL AND m.valid_from <= clock_timestamp() AND (m.valid_to IS NULL OR m.valid_to > clock_timestamp()) $$;
CREATE FUNCTION company_setup_failures(p_company uuid, p_also uuid[], p_without uuid[]) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o companies; f jsonb := '[]'; creators uuid[]; verifiers uuid[]; authenticators uuid[];
BEGIN
  SELECT * INTO o FROM companies WHERE id = p_company;
  IF NOT FOUND THEN RAISE EXCEPTION 'company not found' USING ERRCODE = 'P0002'; END IF;
  IF length(btrim(coalesce(o.legal_name, ''))) = 0 OR length(btrim(coalesce(o.tin_number, ''))) = 0 OR length(btrim(coalesce(o.phone, ''))) = 0 THEN
    f := f || jsonb_build_object('code', 'DETAILS', 'message', 'the company name, TIN and phone are required');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM company_bank_accounts a WHERE a.is_active AND a.account_kind IN ('BANK','WALLET') AND account_owner_company(a.id) = p_company) THEN
    f := f || jsonb_build_object('code', 'ACCOUNT', 'message', 'the company needs an active bank account or Telebirr wallet that it owns; an account it only uses does not count');
  END IF;
  creators := ARRAY(SELECT company_setup_people(p_company, 'payment_request:create', p_also, p_without));
  verifiers := ARRAY(SELECT company_setup_people(p_company, 'payment_request:verify', p_also, p_without));
  authenticators := ARRAY(SELECT company_setup_people(p_company, 'payment_request:authenticate', p_also, p_without));
  IF cardinality(creators) = 0 THEN f := f || jsonb_build_object('code', 'INPUTTER', 'message', 'the company needs a person who can create payment requests (Accountant)'); END IF;
  IF cardinality(verifiers) = 0 THEN f := f || jsonb_build_object('code', 'VERIFIER', 'message', 'the company needs a person who can verify payment requests (Finance Manager)'); END IF;
  IF cardinality(authenticators) = 0 THEN f := f || jsonb_build_object('code', 'AUTHORIZER', 'message', 'the company needs a person who can authenticate payment requests (Owner)'); END IF;
  IF cardinality(creators) > 0 AND cardinality(verifiers) > 0 AND cardinality(authenticators) > 0
     AND NOT EXISTS (SELECT 1 FROM unnest(creators) c, unnest(verifiers) v, unnest(authenticators) a WHERE c <> v AND c <> a AND v <> a) THEN
    f := f || jsonb_build_object('code', 'SEPARATION', 'message', 'three different people are needed: one to create, one to verify and one to authenticate a request');
  END IF;
  RETURN f;
END $$;

CREATE OR REPLACE FUNCTION company_activation_failures(p_company uuid) RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT company_setup_failures(p_company, NULL, NULL) $$;

-- The active people who hold a role in a company now, by the clock.
CREATE FUNCTION company_role_people(p_company uuid, p_role text) RETURNS SETOF uuid LANGUAGE sql VOLATILE ROWS 10 SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT DISTINCT m.user_id FROM company_memberships m JOIN users u ON u.id = m.user_id AND u.is_active JOIN membership_roles mr ON mr.membership_id = m.id JOIN roles r ON r.id = mr.role_id AND r.is_active AND r.code = p_role
      WHERE m.company_id = p_company AND m.revoked_at IS NULL AND m.valid_from <= clock_timestamp() AND (m.valid_to IS NULL OR m.valid_to > clock_timestamp()) $$;

-- P21: active system administrators, and the affected company's active Inputters, Verifiers, Authorizers and Finance Managers; each person once.
CREATE OR REPLACE FUNCTION company_deactivation_recipients(p_company uuid) RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT COALESCE(jsonb_agg(x.id ORDER BY x.id), '[]'::jsonb) FROM (
        SELECT u.id FROM users u WHERE u.is_active AND u.is_system_admin
        UNION SELECT company_setup_people(p_company, 'payment_request:create', NULL, NULL) UNION SELECT company_setup_people(p_company, 'payment_request:verify', NULL, NULL)
        UNION SELECT company_setup_people(p_company, 'payment_request:authenticate', NULL, NULL) UNION SELECT company_role_people(p_company, 'FINANCE_MANAGER')) x $$;
-- P22: the creator, and the paying company's Verifiers and Finance Managers; active people, each once. Not P21's list.
CREATE OR REPLACE FUNCTION schedule_hold_recipients(p_request uuid) RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT COALESCE(jsonb_agg(x.id ORDER BY x.id), '[]'::jsonb) FROM payment_requests r CROSS JOIN LATERAL (
        SELECT u.id FROM users u WHERE u.id = r.created_by AND u.is_active
        UNION SELECT company_setup_people(r.debtor_company_id, 'payment_request:verify', NULL, NULL) UNION SELECT company_role_people(r.debtor_company_id, 'FINANCE_MANAGER')) x WHERE r.id = p_request $$;

-- After any statement that changes whether people are active, once, with all of them: every active company that lacks, without them, something it would have with
-- all of them, is deactivated. The statement trigger users_setup_lock holds the setup lock and every company by now. At the end no active company may be short
-- because of them; if one were, the statement is refused. The companies' requests, accounts, memberships and history are left as they are.
-- It replaces the check at commit for people (users_setup, users_setup_kept), which would refuse what P21 allows; whatever else the transaction changes is still
-- checked at commit by its own triggers, and is not excused: a person counts as present when their loss is measured.
DROP TRIGGER users_setup ON users;
DROP TRIGGER users_setup_kept ON users;
CREATE FUNCTION people_status_changed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE off_ids uuid[]; c companies; lost jsonb; who uuid[]; done jsonb := '[]'; corr uuid := gen_random_uuid(); actor uuid := COALESCE(app_user_id(), app_system_user());
        reason text := NULLIF(current_setting('app.person_status_reason', true), ''); p record;
BEGIN
  -- Most updates of users (a sign-in, a password) change nobody's status.
  IF NOT EXISTS (SELECT 1 FROM old_people o JOIN new_people n ON n.id = o.id WHERE n.is_active <> o.is_active) THEN RETURN NULL; END IF;
  off_ids := ARRAY(SELECT n.id FROM old_people o JOIN new_people n ON n.id = o.id WHERE o.is_active AND NOT n.is_active ORDER BY n.id);
  IF cardinality(off_ids) > 0 THEN
    FOR c IN SELECT * FROM companies WHERE is_active ORDER BY id LOOP
      lost := company_setup_lost(company_setup_failures(c.id, off_ids, NULL), company_setup_failures(c.id, NULL, NULL));
      CONTINUE WHEN lost IS NULL;
      -- Those of them who could take a step in this company.
      who := ARRAY(SELECT x FROM unnest(off_ids) x WHERE x IN (SELECT company_setup_people(c.id, 'payment_request:create', off_ids, NULL) UNION SELECT company_setup_people(c.id, 'payment_request:verify', off_ids, NULL)
                                                         UNION SELECT company_setup_people(c.id, 'payment_request:authenticate', off_ids, NULL)) ORDER BY x);
      UPDATE companies SET is_active = false WHERE id = c.id;
      INSERT INTO audit_events (actor_id, company_id, action, entity_type, entity_id, correlation_id, metadata)
      SELECT actor, c.id, 'COMPANY_DEACTIVATED', 'COMPANY', c.id, corr, jsonb_strip_nulls(jsonb_build_object('active', jsonb_build_array(true, false), 'automatic', true, 'cause', 'PERSON_DEACTIVATED',
               'person', CASE WHEN cardinality(who) = 1 THEN who[1] END, 'people', CASE WHEN cardinality(who) > 1 THEN to_jsonb(who) END,
               'lost', (SELECT jsonb_agg(x->'code') FROM jsonb_array_elements(lost) x),
               'scheduled_requests_held', count(*) FILTER (WHERE workflow_state = 'SCHEDULED'), 'requests_waiting_for_approval', count(*) FILTER (WHERE workflow_state IN ('RESERVED','VERIFIED')),
               'authenticated_not_paid', count(*) FILTER (WHERE workflow_state = 'AUTHENTICATED')))
        FROM payment_requests WHERE debtor_company_id = c.id;
      INSERT INTO notification_outbox (event_type, payload)
      VALUES ('COMPANY_DEACTIVATED', jsonb_build_object('company_id', c.id, 'company_name', c.legal_name, 'person_name', (SELECT string_agg(full_name, ', ' ORDER BY full_name) FROM users WHERE id = ANY (who)),
              'path', '/requests', 'recipients', company_deactivation_recipients(c.id), 'reason', (SELECT string_agg(x->>'message', '; ' ORDER BY n) FROM jsonb_array_elements(lost) WITH ORDINALITY AS t(x, n))));
      done := done || jsonb_build_object('id', c.id, 'name', c.legal_name, 'lost', (SELECT jsonb_agg(x->'code') FROM jsonb_array_elements(lost) x), 'who', to_jsonb(who));
    END LOOP;
    IF EXISTS (SELECT 1 FROM companies x WHERE x.is_active AND company_setup_lost(company_setup_failures(x.id, off_ids, NULL), company_setup_failures(x.id, NULL, NULL)) IS NOT NULL) THEN
      RAISE EXCEPTION 'a company that depends on a deactivated person is still active; nothing was changed' USING ERRCODE = '40001';
    END IF;
  END IF;
  -- The administrator's reason is kept with the person, in an entry only administrators read; the companies' entries carry the same correlation id.
  FOR p IN SELECT n.id, n.is_active FROM old_people o JOIN new_people n ON n.id = o.id WHERE n.is_active <> o.is_active ORDER BY n.id LOOP
    INSERT INTO audit_events (actor_id, action, entity_type, entity_id, correlation_id, metadata)
    VALUES (actor, CASE WHEN p.is_active THEN 'USER_REACTIVATED' ELSE 'USER_DEACTIVATED' END, 'USER', p.id, corr,
            jsonb_strip_nulls(jsonb_build_object('reason', CASE WHEN NOT p.is_active THEN reason END, 'companies_deactivated', CASE WHEN NOT p.is_active THEN
              COALESCE((SELECT jsonb_agg(d - 'who') FROM jsonb_array_elements(done) d WHERE d->'who' ? p.id::text), '[]'::jsonb) END)));
  END LOOP;
  RETURN NULL;
END $$;
CREATE TRIGGER users_companies_deactivated AFTER UPDATE ON users REFERENCING OLD TABLE AS old_people NEW TABLE AS new_people FOR EACH STATEMENT EXECUTE FUNCTION people_status_changed();

CREATE FUNCTION admin_user_deactivation_impact(p_user uuid) RETURNS TABLE (company_id uuid, company text, lost text) LANGUAGE sql VOLATILE ROWS 10 SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT c.id, c.legal_name, (SELECT string_agg(x->>'message', '; ' ORDER BY n) FROM jsonb_array_elements(l.lost) WITH ORDINALITY AS t(x, n))
        FROM companies c CROSS JOIN LATERAL (SELECT company_setup_lost(company_setup_failures(c.id, NULL, NULL), company_setup_failures(c.id, NULL, ARRAY[p_user])) AS lost) l
       WHERE app_is_admin() AND c.is_active AND l.lost IS NOT NULL ORDER BY c.legal_name $$;

-- The caller is asked again once the lock is held: two administrators who deactivated each other at the same moment both succeeded, and none was left.
CREATE OR REPLACE FUNCTION admin_deactivate_user(p_user uuid, p_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE u users; r text := NULLIF(btrim(coalesce(p_reason, '')), ''); affected jsonb;
BEGIN
  IF NOT app_is_admin() THEN RAISE EXCEPTION 'only a system administrator can deactivate a person' USING ERRCODE = '42501'; END IF;
  IF p_user = app_user_id() THEN RAISE EXCEPTION 'You cannot deactivate yourself.' USING ERRCODE = '23514'; END IF;
  IF length(coalesce(r, '')) < 3 THEN RAISE EXCEPTION 'explain why the person is being deactivated' USING ERRCODE = '23514'; END IF;
  IF length(r) > 1000 THEN RAISE EXCEPTION 'the explanation is too long' USING ERRCODE = '23514'; END IF;
  PERFORM company_setup_lock(NULL);
  IF NOT app_is_admin() THEN RAISE EXCEPTION 'only a system administrator can deactivate a person' USING ERRCODE = '42501'; END IF;
  SELECT * INTO u FROM users WHERE id = p_user FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'person not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT u.is_active THEN RAISE EXCEPTION 'this person is already deactivated' USING ERRCODE = '23514'; END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', i.company_id, 'name', i.company)), '[]'::jsonb) INTO affected FROM admin_user_deactivation_impact(p_user) i;
  PERFORM set_config('app.person_status_reason', r, true);
  UPDATE users SET is_active = false WHERE id = p_user;   -- the trigger deactivates the companies and writes the audit entries and notices
  PERFORM set_config('app.person_status_reason', '', true);
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(affected) x JOIN companies c ON c.id = (x->>'id')::uuid WHERE c.is_active) THEN
    RAISE EXCEPTION 'a company that depends on this person was not deactivated; nothing was changed' USING ERRCODE = '40001';
  END IF;
  RETURN affected;
END $$;
CREATE OR REPLACE FUNCTION admin_reactivate_user(p_user uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE u users;
BEGIN
  IF NOT app_is_admin() THEN RAISE EXCEPTION 'only a system administrator can reactivate a person' USING ERRCODE = '42501'; END IF;
  PERFORM company_setup_lock(NULL);
  IF NOT app_is_admin() THEN RAISE EXCEPTION 'only a system administrator can reactivate a person' USING ERRCODE = '42501'; END IF;
  SELECT * INTO u FROM users WHERE id = p_user FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'person not found' USING ERRCODE = 'P0002'; END IF;
  IF u.is_active THEN RAISE EXCEPTION 'this person is already active' USING ERRCODE = '23514'; END IF;
  UPDATE users SET is_active = true WHERE id = p_user;   -- no company is activated by it
END $$;

-- ---------- 4. Held scheduled requests: one notice for each time the company is inactive ----------
ALTER TABLE payment_requests ADD COLUMN schedule_held_version integer;   -- the company's activation_version when this was last held and told
-- As 20261124000100 otherwise.
CREATE OR REPLACE FUNCTION release_scheduled_requests() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET "TimeZone" = 'Africa/Addis_Ababa' AS $$
DECLARE r payment_requests; v int; n int := 0; why text; co companies;
        held constant text := 'the company is not active, so this was not submitted; it is tried again after the company is reactivated.';
BEGIN
  -- Company rows before account rows, as everywhere: a deactivation commits first and is seen, or waits for this run.
  PERFORM 1 FROM companies WHERE id IN (SELECT debtor_company_id FROM payment_requests WHERE workflow_state = 'SCHEDULED' AND scheduled_for <= addis_day(treasury_now()))
    ORDER BY id FOR SHARE;
  FOR r IN SELECT * FROM payment_requests WHERE workflow_state = 'SCHEDULED' AND scheduled_for <= addis_day(treasury_now())
            ORDER BY scheduled_for, created_at, id FOR UPDATE SKIP LOCKED LOOP
    BEGIN
      SELECT * INTO co FROM companies WHERE id = r.debtor_company_id FOR SHARE;
      IF NOT co.is_active THEN
        -- Once for each time the company is inactive: its status version says which time this is.
        IF r.schedule_held_version IS DISTINCT FROM co.activation_version THEN
          PERFORM set_config('app.wf', 'on', true);
          UPDATE payment_requests SET schedule_error = held, schedule_error_at = clock_timestamp(), schedule_held_version = co.activation_version WHERE id = r.id;
          PERFORM set_config('app.wf', 'off', true);
          INSERT INTO audit_events (actor_id, company_id, action, entity_type, entity_id, metadata)
          VALUES (app_system_user(), r.debtor_company_id, 'REQUEST_SCHEDULE_HELD', 'PAYMENT_REQUEST', r.id,
                  jsonb_build_object('reason', 'COMPANY_INACTIVE', 'detail', held, 'scheduled_for', r.scheduled_for));
          PERFORM wf_notify(r.id, 'REQUEST_SCHEDULE_BLOCKED', jsonb_build_object('reason', held, 'scheduled_for', r.scheduled_for, 'company_inactive', true,
            'company_id', r.debtor_company_id, 'company_name', co.legal_name, 'recipients', schedule_hold_recipients(r.id)));
        END IF;
        CONTINUE;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = r.created_by AND u.is_active
                       AND (u.is_system_admin OR u.id IN (SELECT company_permission_users(r.debtor_company_id, 'payment_request:create')))) THEN
        RAISE EXCEPTION 'the person who scheduled it can no longer submit payment requests for this company' USING ERRCODE = '42501';
      END IF;
      IF EXISTS (SELECT 1 FROM company_bank_accounts a WHERE a.id = r.debit_account_id AND NOT a.is_active) THEN
        RAISE EXCEPTION 'the debit account is not available: it is inactive, so it was not submitted' USING ERRCODE = '23514';
      END IF;
      IF EXISTS (SELECT 1 FROM account_status_events e WHERE e.account_id = r.debit_account_id AND e.action = 'DEACTIVATED'
                    AND e.occurred_at > COALESCE((SELECT max(x.occurred_at) FROM approval_events x WHERE x.request_id = r.id AND x.action = 'SCHEDULE'), '-infinity'::timestamptz)) THEN
        RAISE EXCEPTION 'the debit account was deactivated after this was scheduled, so it is not submitted automatically: change it and schedule it again' USING ERRCODE = '23514';
      END IF;
      PERFORM assert_submittable(r.id);
      PERFORM set_config('app.wf', 'on', true);
      -- The funds guard reserves the money here, under the account lock, exactly as for a person's submission, and refuses if it cannot.
      UPDATE payment_requests SET workflow_state = 'RESERVED', schedule_error = NULL, schedule_error_at = NULL WHERE id = r.id RETURNING version INTO v;
      PERFORM set_config('app.wf', 'off', true);
      PERFORM schedule_log(r.id, v, 'SUBMIT', app_system_user(), 'SYSTEM', 'Submitted automatically on its scheduled date (' || r.scheduled_for || ')', NULL);
      PERFORM wf_notify(r.id, 'REQUEST_SUBMITTED');
      n := n + 1;
    EXCEPTION
      WHEN serialization_failure OR deadlock_detected OR lock_not_available THEN NULL;   -- tried again next run
      WHEN OTHERS THEN
        why := SQLERRM;
        PERFORM set_config('app.wf', 'on', true);
        -- Kept current for the request page, but the row is only touched when the reason changes, and the creator is told only the first time.
        UPDATE payment_requests SET schedule_error = why, schedule_error_at = clock_timestamp(), schedule_notified_at = COALESCE(schedule_notified_at, clock_timestamp())
         WHERE id = r.id AND (schedule_error IS DISTINCT FROM why OR schedule_notified_at IS NULL);
        PERFORM set_config('app.wf', 'off', true);
        IF r.schedule_notified_at IS NULL THEN
          PERFORM wf_notify(r.id, 'REQUEST_SCHEDULE_BLOCKED', jsonb_build_object('reason', why, 'scheduled_for', r.scheduled_for));
        END IF;
    END;
  END LOOP;
  RETURN n;
END $$;

REVOKE EXECUTE ON FUNCTION audit_restricted(text), company_setup_people(uuid, text, uuid[], uuid[]), company_setup_failures(uuid, uuid[], uuid[]), company_role_people(uuid, text), people_status_changed(),
  admin_user_deactivation_impact(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION audit_restricted(text), admin_user_deactivation_impact(uuid) TO abig_app;   -- the policies call the first as the reader
