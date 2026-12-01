-- ABIG Finance - Company activation: corrections after the independent review (ABIG-PMS Phase 1, Finance decisions of 24 November 2026).
--
-- What changes:
--   1. Scheduled requests of an inactive company are not submitted. They stay Scheduled with the reason recorded; the creator and the people who verify for
--      the company are told once per block; they go on by the normal rules after the company is reactivated.
--   2. Editing a company's details never changes whether it is active. Activating, deactivating and reactivating are three functions of their own, and each
--      names the state it was decided on (activation_version), so a page left open cannot overrule a newer decision.
--   3. A deliberately deactivated company takes no new members or role assignments. A company in setup does.
--   4. An active company keeps its setup: an active account or wallet of its own, and three different people who can create, verify and authenticate.
--      Whatever would take that away is refused when it commits. Reactivation needs the full setup, like activation.
--      A company that was already active without it stays active (the integrity checks report it): it can be repaired but loses nothing it has.
--
-- Lock order, everywhere below: company rows first, in order of id, then the row being changed (account, membership, assignment, user, role).
--   FOR SHARE          submitting or scheduling a request, and the automatic release
--   FOR NO KEY UPDATE  changing anything the setup depends on, and changing whether the company is active
-- So activation, deactivation, submission and setup changes of one company happen one after the other. Roles, permissions and people reach many companies:
-- changing those locks every company, because a company that is about to depend on them cannot be known beforehand.
--
-- Forward only. Nothing stored is changed: one new column with a default, and one new table that is empty outside a transaction.

-- ---------- Pre-check ----------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'activated_at') THEN
    RAISE EXCEPTION 'the company activation migration (20261123000000) has not been applied; stopping before anything is changed';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'activation_version')
     OR to_regclass('public.company_setup_baseline') IS NOT NULL THEN
    RAISE EXCEPTION 'the company activation corrections are already there; stopping before anything is changed';
  END IF;
END $$;

-- ---------- 1. A company's status, and the number that says which status a decision was made on ----------
ALTER TABLE companies ADD COLUMN activation_version integer NOT NULL DEFAULT 0;

-- As before (the record is written once), and: the version moves with every change of status and only then, and a company becomes active only with its setup
-- complete, whoever does it.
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
    f := company_activation_failures(NEW.id);
    IF jsonb_array_length(f) > 0 THEN
      RAISE EXCEPTION 'this company cannot be % yet: %', CASE WHEN OLD.activated_at IS NULL THEN 'activated' ELSE 'reactivated' END,
        (SELECT string_agg(x->>'message', '; ' ORDER BY n) FROM jsonb_array_elements(f) WITH ORDINALITY AS t(x, n)) USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- ---------- 2. Details, and the three explicit status actions ----------
DROP FUNCTION admin_update_company(uuid, text, text, text, boolean);
DROP FUNCTION admin_activate_company(uuid);

-- Name, TIN and phone. It has no way to change the status.
CREATE FUNCTION admin_update_company(p_id uuid, p_name text, p_tin text, p_phone text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o companies;
BEGIN
  IF NOT app_is_admin() THEN RAISE EXCEPTION 'only a system administrator can edit companies' USING ERRCODE = '42501'; END IF;
  SELECT * INTO o FROM companies WHERE id = p_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'company not found' USING ERRCODE = 'P0002'; END IF;
  IF length(btrim(coalesce(p_name, ''))) = 0 THEN RAISE EXCEPTION 'the company name is required' USING ERRCODE = '23514'; END IF;
  IF length(btrim(coalesce(p_tin, ''))) = 0 THEN RAISE EXCEPTION 'the TIN number is required' USING ERRCODE = '23514'; END IF;
  IF length(btrim(coalesce(p_phone, ''))) = 0 THEN RAISE EXCEPTION 'the phone number is required' USING ERRCODE = '23514'; END IF;
  UPDATE companies SET legal_name = btrim(p_name), tin_number = upper(btrim(p_tin)), phone = btrim(p_phone) WHERE id = p_id;
  PERFORM treasury_audit(p_id, 'COMPANY_UPDATED', 'COMPANY', p_id,
    jsonb_build_object('name', jsonb_build_array(o.legal_name, btrim(p_name)), 'tin', jsonb_build_array(o.tin_number, upper(btrim(p_tin))),
                       'phone', jsonb_build_array(o.phone, btrim(p_phone))));
END $$;

-- The company row, locked, for a status action decided on p_version. Internal.
CREATE FUNCTION company_for_status(p_company uuid, p_version integer, p_action text) RETURNS companies LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o companies;
BEGIN
  IF NOT app_is_admin() THEN RAISE EXCEPTION 'only a system administrator can % a company', p_action USING ERRCODE = '42501'; END IF;
  SELECT * INTO o FROM companies WHERE id = p_company FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'company not found' USING ERRCODE = 'P0002'; END IF;
  IF p_version IS NULL OR o.activation_version <> p_version THEN
    RAISE EXCEPTION 'this company''s status was changed since you opened the page; look at it again before deciding' USING ERRCODE = '40001';
  END IF;
  RETURN o;
END $$;

CREATE FUNCTION admin_activate_company(p_company uuid, p_version integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o companies;
BEGIN
  o := company_for_status(p_company, p_version, 'activate');
  IF o.is_active THEN RAISE EXCEPTION 'this company is already active' USING ERRCODE = '23514'; END IF;
  IF o.activated_at IS NOT NULL THEN RAISE EXCEPTION 'this company was deactivated; reactivate it instead' USING ERRCODE = '23514'; END IF;
  UPDATE companies SET is_active = true, activated_at = clock_timestamp(), activated_by = app_user_id() WHERE id = p_company;   -- the guard checks the setup, under this lock
  PERFORM treasury_audit(p_company, 'COMPANY_ACTIVATED', 'COMPANY', p_company, jsonb_build_object('active', jsonb_build_array(false, true)));
END $$;

CREATE FUNCTION admin_reactivate_company(p_company uuid, p_version integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o companies;
BEGIN
  o := company_for_status(p_company, p_version, 'reactivate');
  IF o.is_active THEN RAISE EXCEPTION 'this company is already active' USING ERRCODE = '23514'; END IF;
  IF o.activated_at IS NULL THEN RAISE EXCEPTION 'this company has not been activated yet; finish its setup and activate it' USING ERRCODE = '23514'; END IF;
  UPDATE companies SET is_active = true WHERE id = p_company;
  PERFORM treasury_audit(p_company, 'COMPANY_REACTIVATED', 'COMPANY', p_company, jsonb_build_object('active', jsonb_build_array(false, true)));
END $$;

-- The same refusals as before (20261109000400).
CREATE FUNCTION admin_deactivate_company(p_company uuid, p_version integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o companies; n int; s int;
BEGIN
  o := company_for_status(p_company, p_version, 'deactivate');
  IF NOT o.is_active THEN RAISE EXCEPTION 'this company is not active' USING ERRCODE = '23514'; END IF;
  IF EXISTS (SELECT 1 FROM payment_requests WHERE debtor_company_id = p_company AND workflow_state IN ('RESERVED','VERIFIED')) THEN
    RAISE EXCEPTION 'this company has payment requests waiting for approval; finish or cancel them before deactivating it' USING ERRCODE = '23514';
  END IF;
  SELECT count(*) INTO n FROM payment_requests WHERE debtor_company_id = p_company AND workflow_state = 'AUTHENTICATED';
  IF n > 0 THEN
    RAISE EXCEPTION 'this company has % authenticated payment(s) not yet paid; they must be paid and reconciled before it is deactivated', n USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM treasury_weeks w JOIN company_bank_account_access g ON g.account_id = w.account_id AND g.is_owner AND g.revoked_at IS NULL
              WHERE g.company_id = p_company AND w.status = 'RECONCILING') THEN
    RAISE EXCEPTION 'a reconciliation is in progress on an account this company owns; lock it before deactivating the company' USING ERRCODE = '23514';
  END IF;
  SELECT count(*) INTO s FROM payment_requests WHERE debtor_company_id = p_company AND workflow_state = 'SCHEDULED';   -- they stay Scheduled and are held
  UPDATE companies SET is_active = false WHERE id = p_company;
  PERFORM treasury_audit(p_company, 'COMPANY_DEACTIVATED', 'COMPANY', p_company, jsonb_build_object('active', jsonb_build_array(true, false), 'scheduled_requests_held', s));
END $$;

-- What the administration page shows: now also the version, and what a deactivated company lacks.
DROP FUNCTION admin_company_setup();
CREATE FUNCTION admin_company_setup() RETURNS TABLE (company_id uuid, activated_at timestamptz, activated_by_name text, activation_version integer, missing jsonb)
LANGUAGE sql STABLE ROWS 20 SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT c.id, c.activated_at, u.full_name, c.activation_version, CASE WHEN c.is_active THEN '[]'::jsonb ELSE company_activation_failures(c.id) END
        FROM companies c LEFT JOIN users u ON u.id = c.activated_by WHERE app_is_admin() $$;

-- ---------- 3. Keeping an active company's setup ----------
-- Before anything a company's setup depends on is changed, the company is locked and what it lacks at that moment is written here; when the transaction
-- commits, what it lacks then is compared and the row is removed. Nobody but these functions reads or writes it, and it is empty between transactions.
CREATE TABLE company_setup_baseline (
  xid bigint NOT NULL DEFAULT (pg_current_xact_id()::text::bigint),   -- the transaction it belongs to
  company_id uuid NOT NULL REFERENCES companies(id),
  failed text[] NOT NULL,
  PRIMARY KEY (xid, company_id)
);
ALTER TABLE company_setup_baseline ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON company_setup_baseline FROM PUBLIC, abig_app, abig_worker, abig_auth;

CREATE FUNCTION company_setup_lock(p_companies uuid[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN PERFORM 1 FROM companies WHERE p_companies IS NULL OR id = ANY (p_companies) ORDER BY id FOR NO KEY UPDATE; END $$;

CREATE FUNCTION company_setup_failed(p_company uuid) RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT ARRAY(SELECT x->>'code' FROM jsonb_array_elements(company_activation_failures(p_company)) x) $$;

-- Locks first; the next statement then sees everything committed before the lock was given.
CREATE FUNCTION company_setup_remember(p_companies uuid[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM company_setup_lock(p_companies);
  INSERT INTO company_setup_baseline (company_id, failed)
  SELECT c.id, company_setup_failed(c.id) FROM companies c WHERE c.is_active AND (p_companies IS NULL OR c.id = ANY (p_companies)) ORDER BY c.id
  ON CONFLICT DO NOTHING;   -- the first state in this transaction is the one to compare with
END $$;

-- At commit (or sooner, if the transaction asks): an active company may not lack anything it had. Lacking one of the three steps altogether explains why
-- three different people cannot be found, so that is not a new loss for a company already short of one.
CREATE FUNCTION company_setup_kept() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE b record; o companies; now_failed jsonb; lost text;
BEGIN
  FOR b IN DELETE FROM company_setup_baseline WHERE xid = pg_current_xact_id()::text::bigint RETURNING company_id, failed LOOP
    SELECT * INTO o FROM companies WHERE id = b.company_id;
    CONTINUE WHEN NOT FOUND OR NOT o.is_active;
    now_failed := company_activation_failures(o.id);
    SELECT string_agg(x->>'message', '; ' ORDER BY n) INTO lost FROM jsonb_array_elements(now_failed) WITH ORDINALITY AS t(x, n)
     WHERE NOT (x->>'code') = ANY (b.failed)
       AND NOT (x->>'code' = 'SEPARATION' AND b.failed && ARRAY['INPUTTER','VERIFIER','AUTHORIZER']);
    IF lost IS NOT NULL THEN
      RAISE EXCEPTION '% is active and would lose part of its setup: %. Put the replacement in place first, or deactivate the company.', o.legal_name, lost USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NULL;
END $$;

-- Is this company deliberately deactivated? (In setup is not.) Called with the company locked.
CREATE FUNCTION assert_company_takes_people(p_company uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o companies;
BEGIN
  SELECT * INTO o FROM companies WHERE id = p_company;
  IF FOUND AND NOT o.is_active AND o.activated_at IS NOT NULL THEN
    RAISE EXCEPTION '% is deactivated, so nobody can be added to it or given a role in it', o.legal_name USING ERRCODE = '23514';
  END IF;
END $$;

CREATE FUNCTION company_memberships_setup_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t timestamptz := now(); was boolean := false; is_now boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN PERFORM company_setup_lock(ARRAY[NEW.company_id]);
  ELSIF TG_OP = 'DELETE' THEN PERFORM company_setup_remember(ARRAY[OLD.company_id]); RETURN OLD;
  ELSE
    PERFORM company_setup_remember(ARRAY[OLD.company_id, NEW.company_id]);
    was := OLD.company_id = NEW.company_id AND OLD.user_id = NEW.user_id AND OLD.revoked_at IS NULL AND (OLD.valid_to IS NULL OR OLD.valid_to > t);
  END IF;
  is_now := NEW.revoked_at IS NULL AND (NEW.valid_to IS NULL OR NEW.valid_to > t);
  IF is_now AND NOT was THEN PERFORM assert_company_takes_people(NEW.company_id); END IF;   -- a new membership, or an ended one given back
  RETURN NEW;
END $$;
CREATE TRIGGER company_memberships_setup BEFORE INSERT OR UPDATE OR DELETE ON company_memberships FOR EACH ROW EXECUTE FUNCTION company_memberships_setup_guard();
CREATE CONSTRAINT TRIGGER company_memberships_setup_kept AFTER UPDATE OR DELETE ON company_memberships DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION company_setup_kept();

CREATE FUNCTION membership_roles_setup_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c_old uuid; c_new uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN SELECT company_id INTO c_old FROM company_memberships WHERE id = OLD.membership_id; PERFORM company_setup_remember(ARRAY[c_old]); END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  SELECT company_id INTO c_new FROM company_memberships WHERE id = NEW.membership_id;
  PERFORM company_setup_lock(ARRAY[c_new]);
  -- Saving what is already there is not a new assignment.
  IF NOT EXISTS (SELECT 1 FROM membership_roles WHERE membership_id = NEW.membership_id AND role_id = NEW.role_id) THEN PERFORM assert_company_takes_people(c_new); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER membership_roles_setup BEFORE INSERT OR UPDATE OR DELETE ON membership_roles FOR EACH ROW EXECUTE FUNCTION membership_roles_setup_guard();
CREATE CONSTRAINT TRIGGER membership_roles_setup_kept AFTER UPDATE OR DELETE ON membership_roles DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION company_setup_kept();

-- People, roles and what roles may do: every company is locked before the first row is (a statement trigger), and remembered when a row really changes.
CREATE FUNCTION company_setup_lock_all() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN PERFORM company_setup_lock(NULL); RETURN NULL; END $$;
CREATE FUNCTION company_setup_remember_all() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN PERFORM company_setup_remember(NULL); IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW; END $$;

CREATE TRIGGER users_setup_lock BEFORE UPDATE OF is_active ON users FOR EACH STATEMENT EXECUTE FUNCTION company_setup_lock_all();
CREATE TRIGGER users_setup BEFORE UPDATE OF is_active ON users FOR EACH ROW WHEN (OLD.is_active AND NOT NEW.is_active) EXECUTE FUNCTION company_setup_remember_all();
CREATE CONSTRAINT TRIGGER users_setup_kept AFTER UPDATE OF is_active ON users DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.is_active AND NOT NEW.is_active) EXECUTE FUNCTION company_setup_kept();

CREATE TRIGGER roles_setup_lock BEFORE UPDATE OF is_active ON roles FOR EACH STATEMENT EXECUTE FUNCTION company_setup_lock_all();
CREATE TRIGGER roles_setup BEFORE UPDATE OF is_active ON roles FOR EACH ROW WHEN (OLD.is_active AND NOT NEW.is_active) EXECUTE FUNCTION company_setup_remember_all();
CREATE CONSTRAINT TRIGGER roles_setup_kept AFTER UPDATE OF is_active ON roles DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.is_active AND NOT NEW.is_active) EXECUTE FUNCTION company_setup_kept();

CREATE TRIGGER role_permissions_setup_lock BEFORE UPDATE OR DELETE ON role_permissions FOR EACH STATEMENT EXECUTE FUNCTION company_setup_lock_all();
CREATE TRIGGER role_permissions_setup BEFORE UPDATE OR DELETE ON role_permissions FOR EACH ROW EXECUTE FUNCTION company_setup_remember_all();
CREATE CONSTRAINT TRIGGER role_permissions_setup_kept AFTER UPDATE OR DELETE ON role_permissions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION company_setup_kept();

-- Accounts. deactivate_account (below) locks the company before the account, as a submission does.
CREATE FUNCTION company_bank_accounts_setup_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN PERFORM company_setup_remember(ARRAY[account_owner_company(OLD.id)]); RETURN NEW; END $$;
CREATE TRIGGER company_bank_accounts_setup BEFORE UPDATE OF is_active, account_kind ON company_bank_accounts FOR EACH ROW
  WHEN ((OLD.is_active AND NOT NEW.is_active) OR OLD.account_kind IS DISTINCT FROM NEW.account_kind) EXECUTE FUNCTION company_bank_accounts_setup_guard();
CREATE CONSTRAINT TRIGGER company_bank_accounts_setup_kept AFTER UPDATE OF is_active, account_kind ON company_bank_accounts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN ((OLD.is_active AND NOT NEW.is_active) OR OLD.account_kind IS DISTINCT FROM NEW.account_kind) EXECUTE FUNCTION company_setup_kept();

-- The link that makes a company the owner. The application cannot end it (account_access_guard); this covers whoever can.
CREATE FUNCTION account_owner_setup_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN PERFORM company_setup_remember(ARRAY[OLD.company_id]); IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW; END $$;
CREATE TRIGGER account_access_owner_setup BEFORE UPDATE OR DELETE ON company_bank_account_access FOR EACH ROW WHEN (OLD.is_owner) EXECUTE FUNCTION account_owner_setup_guard();
CREATE CONSTRAINT TRIGGER account_access_owner_setup_kept AFTER UPDATE OR DELETE ON company_bank_account_access DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.is_owner) EXECUTE FUNCTION company_setup_kept();

-- For the administration screens: takes the company lock before any membership row is touched, so the lock order holds there too.
CREATE FUNCTION admin_lock_company_setup(p_company uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app_is_admin() THEN RAISE EXCEPTION 'only a system administrator can change who works for a company' USING ERRCODE = '42501'; END IF;
  PERFORM company_setup_lock(ARRAY[p_company]);
END $$;

-- As 20261111000000, plus the company lock before the account lock.
CREATE OR REPLACE FUNCTION deactivate_account(p_account uuid, p_reason text, p_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a company_bank_accounts; why account_deactivation_reason; n text := NULLIF(btrim(coalesce(p_note, '')), ''); items jsonb; me uuid := app_user_id(); owner_c uuid;
BEGIN
  IF me IS NULL OR NOT app_can_manage_access(p_account) THEN RAISE EXCEPTION 'only a manager of the company that owns this account can deactivate it' USING ERRCODE = '42501'; END IF;
  IF p_reason IS NULL OR p_reason NOT IN ('PROVIDER_SUSPENDED','COMPANY_DECISION','PERMANENTLY_CLOSED','OTHER') THEN
    RAISE EXCEPTION 'choose why the account is being deactivated' USING ERRCODE = '23514';
  END IF;
  why := p_reason::account_deactivation_reason;
  IF why = 'OTHER' AND length(coalesce(n, '')) < 3 THEN RAISE EXCEPTION 'explain why the account is being deactivated' USING ERRCODE = '23514'; END IF;
  IF length(coalesce(n, '')) > 1000 THEN RAISE EXCEPTION 'the explanation is too long' USING ERRCODE = '23514'; END IF;
  PERFORM company_setup_lock(ARRAY[account_owner_company(p_account)]);
  -- The same lock every reservation, verification, debit and execution record takes: they have committed and are counted below, or they wait and then see it inactive.
  SELECT * INTO a FROM company_bank_accounts WHERE id = p_account FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'account not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT a.is_active THEN RAISE EXCEPTION 'this account is already inactive' USING ERRCODE = '23514'; END IF;
  items := account_open_items(p_account);
  owner_c := account_owner_company(p_account);
  UPDATE company_bank_accounts SET is_active = false, deactivated_at = clock_timestamp(), deactivated_by = me, deactivation_reason = why, deactivation_note = n WHERE id = p_account;
  INSERT INTO account_status_events (account_id, owner_company_id, action, previous_active, new_active, reason, note, open_items, actor_id)
  VALUES (p_account, owner_c, 'DEACTIVATED', true, false, why, n, items, me);
  PERFORM treasury_audit(owner_c, 'BANK_ACCOUNT_DEACTIVATED', 'BANK_ACCOUNT', p_account,
    jsonb_build_object('label', a.account_label, 'kind', a.account_kind, 'reason', why, 'note', n, 'previous_status', 'ACTIVE', 'new_status', 'INACTIVE', 'open_items', items));
  INSERT INTO notification_outbox (event_type, payload)
  VALUES ('ACCOUNT_DEACTIVATED', jsonb_build_object('account_id', p_account, 'account_label', a.account_label, 'path', '/accounts',
          'reason', account_deactivation_label(why) || COALESCE(': ' || n, ''),
          'open_items', (items->>'reserved_count')::int + (items->>'unpaid_count')::int + (items->>'scheduled_count')::int + (items->>'recurring_count')::int + (items->>'reconciling_count')::int));
  RETURN items;
END $$;

-- ---------- 4. Scheduled requests of an inactive company ----------
-- The boundary: nothing reserves money for an inactive company out of Draft or out of Scheduled, whoever does it.
CREATE OR REPLACE FUNCTION payment_request_active_company_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE ok boolean;
BEGIN
  IF TG_OP = 'UPDATE' AND NOT (OLD.workflow_state = 'DRAFT' AND NEW.workflow_state IN ('RESERVED','SCHEDULED'))
                      AND NOT (OLD.workflow_state = 'SCHEDULED' AND NEW.workflow_state = 'RESERVED') THEN
    RETURN NEW;
  END IF;
  SELECT is_active INTO ok FROM companies WHERE id = NEW.debtor_company_id FOR SHARE;
  IF NOT coalesce(ok, false) THEN
    RAISE EXCEPTION 'this company is not active, so it cannot create or submit payment requests' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

-- As 20261111000000, plus: a request of an inactive company is held before anything else is tried. It stays Scheduled with its date, the reason is written
-- when the block begins, the block is audited and told once, and later runs leave it alone. Being held does not use up the creator's one notice about other
-- reasons. Once the company is active again the next run tries it by the rules below, and clears the reason when it is submitted.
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
          PERFORM wf_notify(r.id, 'REQUEST_SCHEDULE_BLOCKED', jsonb_build_object('reason', held, 'scheduled_for', r.scheduled_for, 'company_inactive', true));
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

-- Who is told: as 20261116000400, plus, for a request held because its company is inactive, its creator and the people who verify for the company.
CREATE OR REPLACE FUNCTION outbox_recipients(p_event uuid) RETURNS TABLE(user_id uuid, email text) LANGUAGE plpgsql STABLE SECURITY DEFINER ROWS 10 SET search_path = public, pg_temp AS $$
DECLARE e notification_outbox; r payment_requests; ids uuid[]; w treasury_weeks; owner_c uuid; acct uuid; sd supplier_bank_details; pd person_payment_details; pc uuid;
BEGIN
  SELECT * INTO e FROM notification_outbox WHERE id = p_event;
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
  ELSIF e.event_type = 'REQUEST_SCHEDULE_BLOCKED' AND (e.payload->>'company_inactive')::boolean IS TRUE THEN
    ids := ARRAY(SELECT x FROM company_permission_users(r.debtor_company_id, 'payment_request:verify') x) || r.created_by;
  ELSIF e.event_type IN ('REQUEST_AUTHORIZED','REQUEST_RESCHEDULE_NEEDED') THEN
    ids := ARRAY(SELECT x FROM company_role_users(r.debtor_company_id, 'TREASURY') x) || r.created_by;
  ELSE
    ids := ARRAY[r.created_by];
  END IF;
  RETURN QUERY SELECT u.id, u.email FROM users u WHERE u.is_active AND u.id = ANY (ids) ORDER BY u.email;
END $$;

REVOKE EXECUTE ON FUNCTION admin_update_company(uuid, text, text, text), company_for_status(uuid, integer, text), admin_activate_company(uuid, integer),
  admin_reactivate_company(uuid, integer), admin_deactivate_company(uuid, integer), admin_company_setup(), company_setup_lock(uuid[]), company_setup_failed(uuid),
  company_setup_remember(uuid[]), company_setup_kept(), assert_company_takes_people(uuid), company_memberships_setup_guard(), membership_roles_setup_guard(),
  company_setup_lock_all(), company_setup_remember_all(), company_bank_accounts_setup_guard(), account_owner_setup_guard(), admin_lock_company_setup(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_update_company(uuid, text, text, text), admin_activate_company(uuid, integer), admin_reactivate_company(uuid, integer),
  admin_deactivate_company(uuid, integer), admin_company_setup(), admin_lock_company_setup(uuid) TO abig_app;
