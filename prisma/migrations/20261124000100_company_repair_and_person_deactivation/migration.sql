-- ABIG Finance - Repairing a deactivated company, deactivating a required person, and who is told of a held payment
-- (ABIG-PMS Phase 1, Finance decisions P20, P21 and P22 of 24 November 2026).
--
-- What changes:
--   P20. A deactivated company takes people and role corrections, like one in setup. It stays deactivated: only admin_reactivate_company makes it active, and
--        only with its full setup. Every change of a membership or a role held is audited by the database.
--   P21. A person can be deactivated at once. Every active company that would lose a required step with them is deactivated in the same transaction, whoever
--        deactivates the person and by whatever statement. Everything else stays refused as before: ending a membership, taking a role away, switching a
--        role off or closing an account never deactivates a company by itself.
--   P22. A held scheduled payment is told to its creator, the company's Verifiers and its Finance Managers, chosen when it is held.
--
-- Also: the application can no longer write a membership's dates. No screen ever did, and an end date would end a required membership without any write.
--
-- Lock order as in 20261124000000: every company row, in order of id, then the person. Forward only; no stored row is changed.

-- ---------- Pre-check ----------
DO $$
BEGIN
  IF to_regclass('public.company_setup_baseline') IS NULL THEN
    RAISE EXCEPTION 'the company activation corrections (20261124000000) have not been applied; stopping before anything is changed';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('company_setup_failures', 'admin_deactivate_user')) THEN
    RAISE EXCEPTION 'this migration is already there; stopping before anything is changed';
  END IF;
END $$;

-- ---------- 1. The setup check, also asked as "if this person were active" or "without this person" ----------
-- Who can take a step: active people with a current membership holding an active role with the permission. Read with the clock and not with the transaction's
-- start: a replacement committed while this transaction waited for the company counts.
CREATE FUNCTION company_setup_people(p_company uuid, p_perm text, p_also uuid, p_without uuid) RETURNS SETOF uuid LANGUAGE sql VOLATILE ROWS 10 SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT DISTINCT m.user_id FROM company_memberships m JOIN users u ON u.id = m.user_id AND (u.is_active OR u.id = p_also) AND u.id IS DISTINCT FROM p_without
      JOIN membership_roles mr ON mr.membership_id = m.id JOIN roles r ON r.id = mr.role_id AND r.is_active
      JOIN role_permissions rp ON rp.role_id = r.id JOIN permissions p ON p.id = rp.permission_id AND p.code = p_perm
      WHERE m.company_id = p_company AND m.revoked_at IS NULL AND m.valid_from <= clock_timestamp() AND (m.valid_to IS NULL OR m.valid_to > clock_timestamp()) $$;

-- The same rules, codes and messages as company_activation_failures had (20261123000000).
CREATE FUNCTION company_setup_failures(p_company uuid, p_also uuid, p_without uuid) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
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

-- What `after` lacks that `before` did not, by the rule of company_setup_kept (20261124000000). NULL when nothing is lost.
CREATE FUNCTION company_setup_lost(p_before jsonb, p_after jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp
AS $$ SELECT jsonb_agg(x ORDER BY n) FROM jsonb_array_elements(p_after) WITH ORDINALITY AS t(x, n)
       WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_before) b WHERE b->>'code' = x->>'code')
         AND NOT (x->>'code' = 'SEPARATION' AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_before) b WHERE b->>'code' IN ('INPUTTER','VERIFIER','AUTHORIZER'))) $$;

-- ---------- 2. P20: a deactivated company can be repaired ----------
CREATE OR REPLACE FUNCTION company_memberships_setup_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN PERFORM company_setup_lock(ARRAY[NEW.company_id]); RETURN NEW; END IF;
  IF TG_OP = 'DELETE' THEN PERFORM company_setup_remember(ARRAY[OLD.company_id]); RETURN OLD; END IF;
  PERFORM company_setup_remember(ARRAY[OLD.company_id, NEW.company_id]);
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION membership_roles_setup_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c_old uuid; c_new uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN SELECT company_id INTO c_old FROM company_memberships WHERE id = OLD.membership_id; PERFORM company_setup_remember(ARRAY[c_old]); END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  SELECT company_id INTO c_new FROM company_memberships WHERE id = NEW.membership_id;
  PERFORM company_setup_lock(ARRAY[c_new]);
  RETURN NEW;
END $$;
DROP FUNCTION assert_company_takes_people(uuid);

-- Every change of who works for a company, whoever makes it: what, for whom, and what the company's status was. Without a signed-in person (a migration, a seed)
-- the actor is System.
CREATE FUNCTION company_status_of(p_company uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT CASE WHEN is_active THEN 'ACTIVE' WHEN activated_at IS NULL THEN 'SETUP_REQUIRED' ELSE 'DEACTIVATED' END FROM companies WHERE id = p_company $$;
CREATE FUNCTION audit_membership() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE m company_memberships; what text;
BEGIN
  IF TG_OP = 'DELETE' THEN m := OLD; what := 'MEMBERSHIP_DELETED';
  ELSIF TG_OP = 'INSERT' THEN m := NEW; what := 'MEMBERSHIP_ADDED';
  ELSE
    IF to_jsonb(NEW) = to_jsonb(OLD) THEN RETURN NULL; END IF;
    m := NEW; what := CASE WHEN OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN 'MEMBERSHIP_ENDED' WHEN OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NULL THEN 'MEMBERSHIP_RESTORED' ELSE 'MEMBERSHIP_CHANGED' END;
  END IF;
  INSERT INTO audit_events (actor_id, company_id, action, entity_type, entity_id, metadata)
  VALUES (COALESCE(app_user_id(), app_system_user()), m.company_id, what, 'MEMBERSHIP', m.id, jsonb_build_object('person', m.user_id, 'company_status', company_status_of(m.company_id)));
  RETURN NULL;
END $$;
CREATE TRIGGER company_memberships_audit AFTER INSERT OR UPDATE OR DELETE ON company_memberships FOR EACH ROW EXECUTE FUNCTION audit_membership();
CREATE FUNCTION audit_membership_role() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    INSERT INTO audit_events (actor_id, company_id, action, entity_type, entity_id, metadata)
    SELECT COALESCE(app_user_id(), app_system_user()), m.company_id, 'ROLE_TAKEN', 'MEMBERSHIP', m.id, jsonb_build_object('person', m.user_id, 'role', (SELECT code FROM roles WHERE id = OLD.role_id), 'company_status', company_status_of(m.company_id))
      FROM company_memberships m WHERE m.id = OLD.membership_id;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    INSERT INTO audit_events (actor_id, company_id, action, entity_type, entity_id, metadata)
    SELECT COALESCE(app_user_id(), app_system_user()), m.company_id, 'ROLE_GIVEN', 'MEMBERSHIP', m.id, jsonb_build_object('person', m.user_id, 'role', (SELECT code FROM roles WHERE id = NEW.role_id), 'company_status', company_status_of(m.company_id))
      FROM company_memberships m WHERE m.id = NEW.membership_id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER membership_roles_audit AFTER INSERT OR UPDATE OR DELETE ON membership_roles FOR EACH ROW EXECUTE FUNCTION audit_membership_role();

-- ---------- 3. P21: deactivating a person ----------
-- Who is told that a company was deactivated with a person: system administrators, and the company's people who create, verify or authenticate requests.
CREATE FUNCTION company_deactivation_recipients(p_company uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT COALESCE(jsonb_agg(DISTINCT u.id), '[]'::jsonb) FROM users u WHERE u.is_active AND (u.is_system_admin
        OR u.id IN (SELECT company_permission_users(p_company, 'payment_request:create')) OR u.id IN (SELECT company_permission_users(p_company, 'payment_request:verify'))
        OR u.id IN (SELECT company_permission_users(p_company, 'payment_request:authenticate')) OR u.id IN (SELECT company_role_users(p_company, 'VERIFIER'))) $$;

-- Fires for every statement that deactivates a person, before the check at commit: each active company that lacks, without this person, something it would have
-- with them is deactivated. Compared with "if this person were active", so nothing else in the transaction is blamed on them. The statement trigger
-- (users_setup_lock) holds every company by now. The companies' requests, accounts, memberships and history are left as they are.
CREATE FUNCTION person_status_changed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c companies; lost jsonb; done jsonb := '[]'; corr uuid := gen_random_uuid(); actor uuid := COALESCE(app_user_id(), app_system_user());
        reason text := NULLIF(current_setting('app.person_status_reason', true), '');
BEGIN
  IF NOT NEW.is_active THEN
    FOR c IN SELECT * FROM companies WHERE is_active ORDER BY id LOOP
      lost := company_setup_lost(company_setup_failures(c.id, NEW.id, NULL), company_setup_failures(c.id, NULL, NULL));
      CONTINUE WHEN lost IS NULL;
      UPDATE companies SET is_active = false WHERE id = c.id;
      INSERT INTO audit_events (actor_id, company_id, action, entity_type, entity_id, correlation_id, metadata)
      SELECT actor, c.id, 'COMPANY_DEACTIVATED', 'COMPANY', c.id, corr, jsonb_build_object('active', jsonb_build_array(true, false), 'automatic', true, 'cause', 'PERSON_DEACTIVATED', 'person', NEW.id,
               'lost', (SELECT jsonb_agg(x->'code') FROM jsonb_array_elements(lost) x),
               'scheduled_requests_held', count(*) FILTER (WHERE workflow_state = 'SCHEDULED'), 'requests_waiting_for_approval', count(*) FILTER (WHERE workflow_state IN ('RESERVED','VERIFIED')),
               'authenticated_not_paid', count(*) FILTER (WHERE workflow_state = 'AUTHENTICATED'))
        FROM payment_requests WHERE debtor_company_id = c.id;
      INSERT INTO notification_outbox (event_type, payload)
      VALUES ('COMPANY_DEACTIVATED', jsonb_build_object('company_id', c.id, 'company_name', c.legal_name, 'person_name', NEW.full_name, 'path', '/requests', 'recipients', company_deactivation_recipients(c.id),
              'reason', (SELECT string_agg(x->>'message', '; ' ORDER BY n) FROM jsonb_array_elements(lost) WITH ORDINALITY AS t(x, n))));
      done := done || jsonb_build_object('id', c.id, 'name', c.legal_name, 'lost', (SELECT jsonb_agg(x->'code') FROM jsonb_array_elements(lost) x));
    END LOOP;
  END IF;
  -- The administrator's reason is kept with the person, which only administrators read; the companies' entries carry the same correlation id.
  INSERT INTO audit_events (actor_id, action, entity_type, entity_id, correlation_id, metadata)
  VALUES (actor, CASE WHEN NEW.is_active THEN 'USER_REACTIVATED' ELSE 'USER_DEACTIVATED' END, 'USER', NEW.id, corr,
          jsonb_strip_nulls(jsonb_build_object('reason', reason, 'companies_deactivated', CASE WHEN NOT NEW.is_active THEN done END)));
  RETURN NULL;
END $$;
CREATE TRIGGER users_companies_deactivated AFTER UPDATE OF is_active ON users FOR EACH ROW WHEN (OLD.is_active IS DISTINCT FROM NEW.is_active) EXECUTE FUNCTION person_status_changed();

-- What the screen shows before it asks: the active companies that would be deactivated with this person, and what each would lack. Administrators only.
CREATE FUNCTION admin_user_deactivation_impact(p_user uuid) RETURNS TABLE (company_id uuid, company text, lost text) LANGUAGE sql VOLATILE ROWS 10 SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT c.id, c.legal_name, (SELECT string_agg(x->>'message', '; ' ORDER BY n) FROM jsonb_array_elements(l.lost) WITH ORDINALITY AS t(x, n))
        FROM companies c CROSS JOIN LATERAL (SELECT company_setup_lost(company_setup_failures(c.id, NULL, NULL), company_setup_failures(c.id, NULL, p_user)) AS lost) l
       WHERE app_is_admin() AND c.is_active AND l.lost IS NOT NULL ORDER BY c.legal_name $$;

-- The application's way to deactivate a person. One transaction: the person, the companies, the audit entries and the notices, or nothing.
CREATE FUNCTION admin_deactivate_user(p_user uuid, p_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE u users; r text := NULLIF(btrim(coalesce(p_reason, '')), ''); affected jsonb;
BEGIN
  IF NOT app_is_admin() THEN RAISE EXCEPTION 'only a system administrator can deactivate a person' USING ERRCODE = '42501'; END IF;
  IF p_user = app_user_id() THEN RAISE EXCEPTION 'You cannot deactivate yourself.' USING ERRCODE = '23514'; END IF;
  IF length(coalesce(r, '')) < 3 THEN RAISE EXCEPTION 'explain why the person is being deactivated' USING ERRCODE = '23514'; END IF;
  IF length(r) > 1000 THEN RAISE EXCEPTION 'the explanation is too long' USING ERRCODE = '23514'; END IF;
  PERFORM company_setup_lock(NULL);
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
CREATE FUNCTION admin_reactivate_user(p_user uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE u users;
BEGIN
  IF NOT app_is_admin() THEN RAISE EXCEPTION 'only a system administrator can reactivate a person' USING ERRCODE = '42501'; END IF;
  PERFORM company_setup_lock(NULL);
  SELECT * INTO u FROM users WHERE id = p_user FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'person not found' USING ERRCODE = 'P0002'; END IF;
  IF u.is_active THEN RAISE EXCEPTION 'this person is already active' USING ERRCODE = '23514'; END IF;
  UPDATE users SET is_active = true WHERE id = p_user;   -- no company is activated by it
END $$;
-- No other application path: the column itself is out of its reach.
REVOKE UPDATE (is_active) ON users FROM abig_app;

-- ---------- 4. P22: who is told of a held scheduled payment ----------
-- Its creator; the Verifiers of the company that pays (not of the company that owns the account); and that company's Finance Managers, who are already told
-- of its submissions. Active people only, chosen now.
CREATE FUNCTION schedule_hold_recipients(p_request uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT COALESCE(jsonb_agg(DISTINCT u.id), '[]'::jsonb) FROM payment_requests r JOIN users u ON u.is_active AND (u.id = r.created_by
        OR u.id IN (SELECT company_permission_users(r.debtor_company_id, 'payment_request:verify')) OR u.id IN (SELECT company_role_users(r.debtor_company_id, 'VERIFIER')))
       WHERE r.id = p_request $$;

-- As 20261124000000, plus the company and the recipients on the notice.
CREATE OR REPLACE FUNCTION release_scheduled_requests() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET "TimeZone" = 'Africa/Addis_Ababa' AS $$
DECLARE r payment_requests; v int; n int := 0; why text; company_on boolean;
        held constant text := 'the company is not active, so this was not submitted; it is tried again after the company is reactivated.';
BEGIN
  -- Company rows before account rows, as everywhere: a deactivation commits first and is seen, or waits for this run.
  PERFORM 1 FROM companies WHERE id IN (SELECT debtor_company_id FROM payment_requests WHERE workflow_state = 'SCHEDULED' AND scheduled_for <= addis_day(treasury_now()))
    ORDER BY id FOR SHARE;
  FOR r IN SELECT * FROM payment_requests WHERE workflow_state = 'SCHEDULED' AND scheduled_for <= addis_day(treasury_now())
            ORDER BY scheduled_for, created_at, id FOR UPDATE SKIP LOCKED LOOP
    BEGIN
      SELECT is_active INTO company_on FROM companies WHERE id = r.debtor_company_id FOR SHARE;
      IF NOT company_on THEN
        IF r.schedule_error IS DISTINCT FROM held THEN
          PERFORM set_config('app.wf', 'on', true);
          UPDATE payment_requests SET schedule_error = held, schedule_error_at = clock_timestamp() WHERE id = r.id;
          PERFORM set_config('app.wf', 'off', true);
          INSERT INTO audit_events (actor_id, company_id, action, entity_type, entity_id, metadata)
          VALUES (app_system_user(), r.debtor_company_id, 'REQUEST_SCHEDULE_HELD', 'PAYMENT_REQUEST', r.id,
                  jsonb_build_object('reason', 'COMPANY_INACTIVE', 'detail', held, 'scheduled_for', r.scheduled_for));
          PERFORM wf_notify(r.id, 'REQUEST_SCHEDULE_BLOCKED', jsonb_build_object('reason', held, 'scheduled_for', r.scheduled_for, 'company_inactive', true,
            'company_id', r.debtor_company_id, 'company_name', (SELECT legal_name FROM companies WHERE id = r.debtor_company_id), 'recipients', schedule_hold_recipients(r.id)));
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

-- As 20261124000000, except that recipients chosen when the event was made are used.
CREATE OR REPLACE FUNCTION outbox_recipients(p_event uuid) RETURNS TABLE(user_id uuid, email text) LANGUAGE plpgsql STABLE SECURITY DEFINER ROWS 10 SET search_path = public, pg_temp AS $$
DECLARE e notification_outbox; r payment_requests; ids uuid[]; w treasury_weeks; owner_c uuid; acct uuid; sd supplier_bank_details; pd person_payment_details; pc uuid;
BEGIN
  SELECT * INTO e FROM notification_outbox WHERE id = p_event;
  -- Decided when the event was made (a held scheduled request, a company deactivated with a person): whoever was chosen then and is still active.
  IF jsonb_typeof(e.payload->'recipients') = 'array' THEN
    RETURN QUERY SELECT u.id, u.email FROM users u WHERE u.is_active AND u.id IN (SELECT x::uuid FROM jsonb_array_elements_text(e.payload->'recipients') x) ORDER BY u.email;
    RETURN;
  END IF;
  IF e.event_type = 'ACCOUNT_SHORTFALL' THEN
    -- Finance Managers of every company linked to the account: a shared account's shortfall affects all of them.
    ids := ARRAY(SELECT DISTINCT x FROM company_bank_account_access g CROSS JOIN LATERAL company_role_users(g.company_id, 'VERIFIER') x
                  WHERE g.account_id = (e.payload->>'account_id')::uuid AND g.revoked_at IS NULL);
    RETURN QUERY SELECT u.id, u.email FROM users u WHERE u.is_active AND u.id = ANY (ids) ORDER BY u.email;
    RETURN;
  END IF;
  IF e.event_type IN ('ACCOUNT_DEACTIVATED','ACCOUNT_REACTIVATED') THEN
    acct := (e.payload->>'account_id')::uuid;
    ids := ARRAY(SELECT DISTINCT x FROM company_bank_account_access g CROSS JOIN LATERAL company_role_users(g.company_id, 'VERIFIER') x
                  WHERE g.account_id = acct AND g.revoked_at IS NULL)
        || ARRAY(SELECT x FROM company_permission_users(account_owner_company(acct), 'bank_account:manage') x);
    RETURN QUERY SELECT DISTINCT u.id, u.email FROM users u WHERE u.is_active AND u.id = ANY (ids) ORDER BY u.email;
    RETURN;
  END IF;
  IF e.event_type IN ('RECONCILIATION_SUBMITTED','RECONCILIATION_RETURNED','RECONCILIATION_LOCKED') THEN
    SELECT * INTO w FROM treasury_weeks WHERE id = (e.payload->>'week_id')::uuid;
    owner_c := account_owner_company(w.account_id);
    IF e.event_type = 'RECONCILIATION_SUBMITTED' THEN
      -- Reviewers who may lock it: not anyone who worked on it, and nobody once it was returned or locked. A submission that was returned and
      -- sent again has a newer revision and its own event, so the older one goes to nobody.
      ids := CASE WHEN w.status = 'RECONCILING' AND w.prepared_at IS NOT NULL AND w.revision = (e.payload->>'revision')::int THEN
               ARRAY(SELECT x FROM company_permission_users(owner_c, 'reconciliation:lock') x
                      WHERE x IS DISTINCT FROM w.prepared_by AND x IS DISTINCT FROM w.started_by
                        AND NOT EXISTS (SELECT 1 FROM reconciliation_lines l WHERE l.week_id = w.id AND l.created_by = x))
             ELSE '{}'::uuid[] END;
    ELSE
      ids := ARRAY(SELECT x FROM company_permission_users(owner_c, 'reconciliation:prepare') x
                    WHERE x = (e.payload->>'prepared_by')::uuid OR x = w.prepared_by OR x = w.started_by);
    END IF;
    RETURN QUERY SELECT u.id, u.email FROM users u WHERE u.is_active AND u.id = ANY (ids) ORDER BY u.email;
    RETURN;
  END IF;
  IF e.event_type = 'ACCOUNT_OPENING_OVERDUE' THEN
    acct := (e.payload->>'account_id')::uuid;
    IF NOT EXISTS (SELECT 1 FROM company_bank_accounts a WHERE a.id = acct AND a.is_active)
       OR EXISTS (SELECT 1 FROM treasury_weeks t WHERE t.account_id = acct AND t.week_start = (e.payload->>'week_start')::date AND t.opening_entry_id IS NOT NULL) THEN
      RETURN;
    END IF;
    ids := ARRAY(SELECT DISTINCT x FROM app_granted_companies(acct, 'RECORD_SNAPSHOT') g CROSS JOIN LATERAL company_permission_users(g, 'bank_balance:update') x);
    RETURN QUERY SELECT u.id, u.email FROM users u WHERE u.is_active AND u.id = ANY (ids) ORDER BY u.email;
    RETURN;
  END IF;
  IF e.event_type = 'SUPPLIER_BANK_DETAILS_PENDING' THEN
    SELECT * INTO sd FROM supplier_bank_details WHERE id = (e.payload->>'detail_id')::uuid;
    IF NOT FOUND OR sd.status <> 'PENDING' OR NOT sd.is_active THEN RETURN; END IF;
    ids := ARRAY(SELECT DISTINCT x FROM company_suppliers cs CROSS JOIN LATERAL company_permission_users(cs.company_id, 'payment_request:verify') x
                  WHERE cs.supplier_id = sd.supplier_id AND app_supplier_active_for(cs.company_id, sd.supplier_id) AND x <> sd.created_by);
    RETURN QUERY SELECT u.id, u.email FROM users u WHERE u.is_active AND u.id = ANY (ids) ORDER BY u.email;
    RETURN;
  END IF;
  IF e.event_type IN ('SUPPLIER_BANK_DETAILS_DEACTIVATED','SUPPLIER_BANK_DETAILS_REACTIVATED') THEN
    SELECT * INTO sd FROM supplier_bank_details WHERE id = (e.payload->>'detail_id')::uuid;
    IF NOT FOUND THEN RETURN; END IF;
    ids := ARRAY(SELECT DISTINCT x FROM company_suppliers cs CROSS JOIN LATERAL company_permission_users(cs.company_id, 'payment_request:verify') x
                  WHERE cs.supplier_id = sd.supplier_id AND cs.status = 'ACTIVE')
        || ARRAY(SELECT DISTINCT q.created_by FROM payment_requests q
                  WHERE q.supplier_bank_detail_id = sd.id AND q.workflow_state IN ('DRAFT','SCHEDULED','RESERVED','VERIFIED','AUTHENTICATED'));
    RETURN QUERY SELECT DISTINCT u.id, u.email FROM users u WHERE u.is_active AND u.id = ANY (ids) ORDER BY u.email;
    RETURN;
  END IF;
  IF e.event_type = 'PERSON_DETAILS_PENDING' THEN
    SELECT * INTO pd FROM person_payment_details WHERE id = (e.payload->>'detail_id')::uuid;
    IF NOT FOUND OR pd.status <> 'PENDING' THEN RETURN; END IF;
    SELECT company_id INTO pc FROM person_payees WHERE id = pd.person_id;
    ids := ARRAY(SELECT x FROM company_permission_users(pc, 'payment_request:verify') x WHERE x <> pd.created_by);
    RETURN QUERY SELECT u.id, u.email FROM users u WHERE u.is_active AND u.id = ANY (ids) ORDER BY u.email;
    RETURN;
  END IF;
  IF e.event_type IN ('ACCOUNT_ACCESS_GRANTED','ACCOUNT_ACCESS_WITHDRAWN') THEN
    ids := ARRAY(SELECT x FROM company_permission_users((e.payload->>'company_id')::uuid, 'bank_account:view') x);
    RETURN QUERY SELECT u.id, u.email FROM users u WHERE u.is_active AND u.id = ANY (ids) ORDER BY u.email;
    RETURN;
  END IF;
  IF e.event_type IN ('USER_LOCKED','PASSWORD_RESET_COMPLETED') THEN
    RETURN QUERY SELECT u.id, u.email FROM users u WHERE u.is_active AND u.id = (e.payload->>'user_id')::uuid;
    RETURN;
  END IF;
  SELECT * INTO r FROM payment_requests WHERE id = e.request_id;
  IF e.event_type IN ('REQUEST_SUBMITTED','REQUEST_RESTARTED') THEN
    ids := ARRAY(SELECT x FROM company_role_users(r.debtor_company_id, 'VERIFIER') x
                 WHERE x <> r.created_by AND x NOT IN (SELECT wf_stage_actors(r.id, 'AUTHORIZATION')));
  ELSIF e.event_type = 'REQUEST_VERIFIED' THEN
    ids := ARRAY(SELECT x FROM company_role_users(r.debtor_company_id, 'AUTHENTICATOR') x
                 WHERE x <> r.created_by AND x NOT IN (SELECT wf_stage_actors(r.id, 'VERIFICATION')));
  ELSIF e.event_type = 'REQUEST_OVERDUE' THEN
    ids := ARRAY(SELECT x FROM company_permission_users(r.debtor_company_id,
                   CASE r.workflow_state WHEN 'RESERVED' THEN 'payment_request:verify' ELSE 'payment_request:authenticate' END) x WHERE x <> r.created_by) || r.created_by;
  ELSIF e.event_type IN ('REQUEST_AUTHORIZED','REQUEST_RESCHEDULE_NEEDED') THEN
    ids := ARRAY(SELECT x FROM company_role_users(r.debtor_company_id, 'TREASURY') x) || r.created_by;
  ELSE
    ids := ARRAY[r.created_by];
  END IF;
  RETURN QUERY SELECT u.id, u.email FROM users u WHERE u.is_active AND u.id = ANY (ids) ORDER BY u.email;
END $$;

ALTER TABLE notification_outbox DROP CONSTRAINT notification_outbox_subject_chk;
ALTER TABLE notification_outbox ADD CONSTRAINT notification_outbox_subject_chk CHECK (request_id IS NOT NULL OR event_type IN (
  'ACCOUNT_SHORTFALL', 'RECONCILIATION_SUBMITTED', 'RECONCILIATION_RETURNED', 'RECONCILIATION_LOCKED', 'ACCOUNT_OPENING_OVERDUE',
  'SUPPLIER_BANK_DETAILS_PENDING', 'PERSON_DETAILS_PENDING', 'ACCOUNT_ACCESS_GRANTED', 'ACCOUNT_ACCESS_WITHDRAWN', 'USER_LOCKED', 'PASSWORD_RESET_COMPLETED',
  'ACCOUNT_DEACTIVATED', 'ACCOUNT_REACTIVATED', 'SUPPLIER_BANK_DETAILS_DEACTIVATED', 'SUPPLIER_BANK_DETAILS_REACTIVATED', 'COMPANY_DEACTIVATED'));
CREATE OR REPLACE FUNCTION in_app_event(p_type text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT p_type IN ('REQUEST_SUBMITTED','REQUEST_RESTARTED','REQUEST_VERIFIED','REQUEST_RETURNED','REQUEST_REJECTED','REQUEST_OVERDUE','REQUEST_PAID',
                    'REQUEST_SCHEDULE_BLOCKED','ACCOUNT_SHORTFALL','ACCOUNT_OPENING_OVERDUE','RECONCILIATION_SUBMITTED','RECONCILIATION_RETURNED',
                    'SUPPLIER_BANK_DETAILS_PENDING','PERSON_DETAILS_PENDING','ACCOUNT_DEACTIVATED','ACCOUNT_REACTIVATED',
                    'SUPPLIER_BANK_DETAILS_DEACTIVATED','SUPPLIER_BANK_DETAILS_REACTIVATED','COMPANY_DEACTIVATED') $$;

-- ---------- 5. A membership's dates ----------
-- The application adds a member (company and person) and ends a membership (revoked_at). It never wrote the dates; now it cannot.
REVOKE INSERT ON company_memberships FROM abig_app;
GRANT INSERT (company_id, user_id) ON company_memberships TO abig_app;
REVOKE UPDATE (valid_to) ON company_memberships FROM abig_app;

REVOKE EXECUTE ON FUNCTION company_setup_people(uuid, text, uuid, uuid), company_setup_failures(uuid, uuid, uuid), company_setup_lost(jsonb, jsonb), company_status_of(uuid), audit_membership(),
  audit_membership_role(), company_deactivation_recipients(uuid), person_status_changed(), admin_user_deactivation_impact(uuid), admin_deactivate_user(uuid, text), admin_reactivate_user(uuid),
  schedule_hold_recipients(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_user_deactivation_impact(uuid), admin_deactivate_user(uuid, text), admin_reactivate_user(uuid) TO abig_app;
