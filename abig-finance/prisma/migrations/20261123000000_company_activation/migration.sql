-- ABIG Finance - Company onboarding and activation (ABIG-PMS Phase 1).
--
-- Before this migration a new company was active from the moment it was added, and a member could create payment requests in an inactive company.
--
-- What changes:
--   1. A new company starts inactive: "setup required" (NOT is_active AND activated_at IS NULL). It may exist without accounts, wallets or people.
--      A deactivated company is NOT is_active AND activated_at IS NOT NULL. is_active keeps its meaning everywhere else.
--   2. Only a system administrator activates it, and only when the setup check finds nothing missing: an active bank account or Telebirr wallet that the
--      company legally owns (one it only uses does not count), and three different people who can create, verify and authenticate its requests.
--   3. Only an active company can create or submit (or schedule) a payment request. Requests already under way are not stopped, as deactivation never stops them.
-- Deactivating and reactivating a company that has been activated work as before.
-- Nothing stored is changed except the new columns: no request, balance, week, line, membership or existing audit event.

-- ---------- Pre-check: this migration adds the columns and functions below; anything already there is unexpected ----------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'companies' AND column_name IN ('activated_at', 'activated_by')) THEN
    RAISE EXCEPTION 'companies already has activation columns; stopping before anything is changed';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('company_activation_failures', 'admin_company_activation_check', 'admin_activate_company', 'admin_company_setup')) THEN
    RAISE EXCEPTION 'a company activation function already exists; stopping before anything is changed';
  END IF;
END $$;

-- ---------- 1. When and by whom a company was activated ----------
ALTER TABLE companies ADD COLUMN activated_at timestamptz, ADD COLUMN activated_by uuid REFERENCES users(id);

-- Companies that exist today have been in use since they were added: activated then, by someone not recorded (NULL, never invented). Inactive ones stay inactive.
UPDATE companies SET activated_at = created_at;
INSERT INTO audit_events (actor_id, company_id, action, entity_type, entity_id, metadata)
SELECT app_system_user(), c.id, 'COMPANY_ACTIVATION_BACKFILLED', 'COMPANY', c.id,
       jsonb_build_object('activation_backfilled', true, 'activated_at', c.activated_at, 'active', c.is_active)
  FROM companies c;

ALTER TABLE companies ADD CONSTRAINT companies_activation_chk CHECK (NOT is_active OR activated_at IS NOT NULL),
                      ADD CONSTRAINT companies_activated_by_chk CHECK (activated_by IS NULL OR activated_at IS NOT NULL);

-- The activation record is written once. A row inserted as already active (the development seed, as the owner role; the application cannot insert companies)
-- is recorded like the backfill above: activated when it was created, by nobody known.
CREATE FUNCTION companies_activation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_active AND NEW.activated_at IS NULL THEN NEW.activated_at := NEW.created_at; END IF;
  ELSIF OLD.activated_at IS NOT NULL AND (NEW.activated_at IS DISTINCT FROM OLD.activated_at OR NEW.activated_by IS DISTINCT FROM OLD.activated_by) THEN
    RAISE EXCEPTION 'a company''s activation record cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER companies_activation BEFORE INSERT OR UPDATE ON companies FOR EACH ROW EXECUTE FUNCTION companies_activation_guard();

-- ---------- 2. Adding a company: inactive, setup required ----------
CREATE OR REPLACE FUNCTION admin_create_company(p_code text, p_name text, p_tin text, p_phone text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT app_is_admin() THEN RAISE EXCEPTION 'only a system administrator can add companies' USING ERRCODE = '42501'; END IF;
  IF p_code !~ '^[A-Z0-9_]{2,20}$' THEN RAISE EXCEPTION 'the company code must be 2 to 20 capital letters, digits or underscores' USING ERRCODE = '23514'; END IF;
  IF length(btrim(coalesce(p_name, ''))) = 0 THEN RAISE EXCEPTION 'the company name is required' USING ERRCODE = '23514'; END IF;
  IF length(btrim(coalesce(p_tin, ''))) = 0 THEN RAISE EXCEPTION 'the TIN number is required' USING ERRCODE = '23514'; END IF;
  IF length(btrim(coalesce(p_phone, ''))) = 0 THEN RAISE EXCEPTION 'the phone number is required' USING ERRCODE = '23514'; END IF;
  INSERT INTO companies (code, legal_name, tin_number, phone, is_active) VALUES (p_code, btrim(p_name), upper(btrim(p_tin)), btrim(p_phone), false) RETURNING companies.id INTO v_id;
  PERFORM treasury_audit(v_id, 'COMPANY_CREATED', 'COMPANY', v_id, jsonb_build_object('code', p_code, 'name', p_name, 'tin', upper(btrim(p_tin)), 'setup_required', true));
  RETURN v_id;
END $$;

-- ---------- 3. What is still missing before a company can be activated ----------
-- Each failed rule as {"code", "message"}, in a fixed order; an empty list means the company can be activated. Internal: callers below check who asks.
-- People: active members of the company whose roles give the permission. A system administrator counts only as a member holding the role, like anyone else.
CREATE FUNCTION company_activation_failures(p_company uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
  creators := ARRAY(SELECT company_permission_users(p_company, 'payment_request:create'));
  verifiers := ARRAY(SELECT company_permission_users(p_company, 'payment_request:verify'));
  authenticators := ARRAY(SELECT company_permission_users(p_company, 'payment_request:authenticate'));
  IF cardinality(creators) = 0 THEN f := f || jsonb_build_object('code', 'INPUTTER', 'message', 'the company needs a person who can create payment requests (Accountant)'); END IF;
  IF cardinality(verifiers) = 0 THEN f := f || jsonb_build_object('code', 'VERIFIER', 'message', 'the company needs a person who can verify payment requests (Finance Manager)'); END IF;
  IF cardinality(authenticators) = 0 THEN f := f || jsonb_build_object('code', 'AUTHORIZER', 'message', 'the company needs a person who can authenticate payment requests (Owner)'); END IF;
  -- Separation of duties on one request: the creator, the verifier and the authenticator are three different people.
  IF cardinality(creators) > 0 AND cardinality(verifiers) > 0 AND cardinality(authenticators) > 0
     AND NOT EXISTS (SELECT 1 FROM unnest(creators) c, unnest(verifiers) v, unnest(authenticators) a WHERE c <> v AND c <> a AND v <> a) THEN
    f := f || jsonb_build_object('code', 'SEPARATION', 'message', 'three different people are needed: one to create, one to verify and one to authenticate a request');
  END IF;
  RETURN f;
END $$;

-- The check a system administrator asks for. It changes nothing and is recorded in the audit trail with what it found.
CREATE FUNCTION admin_company_activation_check(p_company uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE f jsonb;
BEGIN
  IF NOT app_is_admin() THEN RAISE EXCEPTION 'only a system administrator can check a company''s setup' USING ERRCODE = '42501'; END IF;
  f := company_activation_failures(p_company);
  PERFORM treasury_audit(p_company, 'COMPANY_ACTIVATION_CHECKED', 'COMPANY', p_company,
    jsonb_build_object('ready', jsonb_array_length(f) = 0, 'failed', (SELECT coalesce(jsonb_agg(x->'code'), '[]'::jsonb) FROM jsonb_array_elements(f) x)));
  RETURN f;
END $$;

-- What the administration page shows for each company. Administrators only: anyone else gets no rows.
CREATE FUNCTION admin_company_setup() RETURNS TABLE (company_id uuid, activated_at timestamptz, activated_by_name text, missing jsonb)
LANGUAGE sql STABLE ROWS 20 SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT c.id, c.activated_at, u.full_name, CASE WHEN c.activated_at IS NULL THEN company_activation_failures(c.id) ELSE '[]'::jsonb END
        FROM companies c LEFT JOIN users u ON u.id = c.activated_by WHERE app_is_admin() $$;

-- ---------- 4. Activation ----------
CREATE FUNCTION admin_activate_company(p_company uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o companies; f jsonb;
BEGIN
  IF NOT app_is_admin() THEN RAISE EXCEPTION 'only a system administrator can activate a company' USING ERRCODE = '42501'; END IF;
  SELECT * INTO o FROM companies WHERE id = p_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'company not found' USING ERRCODE = 'P0002'; END IF;
  IF o.is_active THEN RAISE EXCEPTION 'this company is already active' USING ERRCODE = '23514'; END IF;
  IF o.activated_at IS NOT NULL THEN RAISE EXCEPTION 'this company was deactivated; reactivate it instead' USING ERRCODE = '23514'; END IF;
  f := company_activation_failures(p_company);
  IF jsonb_array_length(f) > 0 THEN
    RAISE EXCEPTION 'this company cannot be activated yet: %', (SELECT string_agg(x->>'message', '; ' ORDER BY n) FROM jsonb_array_elements(f) WITH ORDINALITY AS t(x, n)) USING ERRCODE = '23514';
  END IF;
  UPDATE companies SET is_active = true, activated_at = clock_timestamp(), activated_by = app_user_id() WHERE id = p_company;
  PERFORM treasury_audit(p_company, 'COMPANY_ACTIVATED', 'COMPANY', p_company, jsonb_build_object('active', jsonb_build_array(false, true)));
END $$;

-- Editing a company: as before, except that a company never activated cannot be made active this way, around the setup check.
CREATE OR REPLACE FUNCTION admin_update_company(p_id uuid, p_name text, p_tin text, p_phone text, p_active boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o companies; n int;
BEGIN
  IF NOT app_is_admin() THEN RAISE EXCEPTION 'only a system administrator can edit companies' USING ERRCODE = '42501'; END IF;
  SELECT * INTO o FROM companies WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'company not found' USING ERRCODE = 'P0002'; END IF;
  IF length(btrim(coalesce(p_name, ''))) = 0 THEN RAISE EXCEPTION 'the company name is required' USING ERRCODE = '23514'; END IF;
  IF length(btrim(coalesce(p_tin, ''))) = 0 THEN RAISE EXCEPTION 'the TIN number is required' USING ERRCODE = '23514'; END IF;
  IF length(btrim(coalesce(p_phone, ''))) = 0 THEN RAISE EXCEPTION 'the phone number is required' USING ERRCODE = '23514'; END IF;
  IF p_active AND o.activated_at IS NULL THEN
    RAISE EXCEPTION 'this company has not been activated yet; finish its setup and activate it' USING ERRCODE = '23514';
  END IF;
  IF NOT p_active AND o.is_active THEN
    IF EXISTS (SELECT 1 FROM payment_requests WHERE debtor_company_id = p_id AND workflow_state IN ('RESERVED','VERIFIED')) THEN
      RAISE EXCEPTION 'this company has payment requests waiting for approval; finish or cancel them before deactivating it' USING ERRCODE = '23514';
    END IF;
    SELECT count(*) INTO n FROM payment_requests WHERE debtor_company_id = p_id AND workflow_state = 'AUTHENTICATED';
    IF n > 0 THEN
      RAISE EXCEPTION 'this company has % authenticated payment(s) not yet paid; they must be paid and reconciled before it is deactivated', n USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM treasury_weeks w JOIN company_bank_account_access g ON g.account_id = w.account_id AND g.is_owner AND g.revoked_at IS NULL
                WHERE g.company_id = p_id AND w.status = 'RECONCILING') THEN
      RAISE EXCEPTION 'a reconciliation is in progress on an account this company owns; lock it before deactivating the company' USING ERRCODE = '23514';
    END IF;
  END IF;
  UPDATE companies SET legal_name = btrim(p_name), tin_number = upper(btrim(p_tin)), phone = btrim(p_phone), is_active = p_active WHERE id = p_id;
  PERFORM treasury_audit(p_id, 'COMPANY_UPDATED', 'COMPANY', p_id,
    jsonb_build_object('name', jsonb_build_array(o.legal_name, btrim(p_name)), 'tin', jsonb_build_array(o.tin_number, upper(btrim(p_tin))),
                       'phone', jsonb_build_array(o.phone, btrim(p_phone)), 'active', jsonb_build_array(o.is_active, p_active)));
END $$;

-- ---------- 5. Only an active company creates, submits or schedules a payment request ----------
-- The company row is locked FOR SHARE, so a deactivation (which takes it FOR UPDATE) and a submission happen one after the other, never half of each.
-- Leaving DRAFT is the submission (or scheduling); the company of a request never changes. Every later step of a request is left alone.
CREATE FUNCTION payment_request_active_company_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE ok boolean;
BEGIN
  IF TG_OP = 'UPDATE' AND NOT (OLD.workflow_state = 'DRAFT' AND NEW.workflow_state IN ('RESERVED','SCHEDULED')) THEN
    RETURN NEW;
  END IF;
  SELECT is_active INTO ok FROM companies WHERE id = NEW.debtor_company_id FOR SHARE;
  IF NOT coalesce(ok, false) THEN
    RAISE EXCEPTION 'this company is not active, so it cannot create or submit payment requests' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_requests_active_company BEFORE INSERT OR UPDATE OF workflow_state ON payment_requests
  FOR EACH ROW EXECUTE FUNCTION payment_request_active_company_guard();

REVOKE EXECUTE ON FUNCTION companies_activation_guard(), payment_request_active_company_guard(), company_activation_failures(uuid),
  admin_company_activation_check(uuid), admin_activate_company(uuid), admin_company_setup() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_company_activation_check(uuid), admin_activate_company(uuid), admin_company_setup() TO abig_app;
