-- ABIG-PMS Phase 2c and 2d, in one migration so that no moment has neither the old control nor the new one.
-- DM1, DM2, DM3, DM5, DM7, DM10, DM11, DM12 (register section 12b); 01 section 4; 03 section 4.
--   Out: a second person verifying payment details; "the VERIFIED row". What was verified, rejected or replaced stays on record as it was.
--   In:  one CURRENT row for each payee and kind of destination. Entering details makes them current at once; the ones before stay, no longer current. Audited, old and new.
--        Supplier changes are told to the Finance Managers of every linked company.
--   In:  the review of the REQUEST. Changing a request's destination (an Accountant): RESERVED and VERIFIED go back to RESERVED, the reservation stays; AUTHENTICATED stays,
--        held until it is verified and authorized again, by people who neither chose nor entered it (DM10, DM12), with no balance entry; SCHEDULED stays, with its date. Other requests are never redirected: if their
--        details are no longer current they are shown, and neither approved nor sent until someone chooses the current ones or the earlier ones are confirmed.
--        Deactivated details are refused as before and cannot be confirmed.
-- One-time payees keep what they have; their part follows its own design.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_requests_route_chk') THEN RAISE EXCEPTION '20261125000100_destination_routes has not been applied; stopping before anything is changed'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND column_name IN ('is_current','destination_confirmed_against','first_sent_at')) THEN
    RAISE EXCEPTION 'part of this migration is already there; stopping before anything is changed';
  END IF;
  IF EXISTS (SELECT 1 FROM payment_requests WHERE destination_review IS NOT NULL AND workflow_state <> 'AUTHENTICATED') THEN RAISE EXCEPTION 'a destination review on a request that is not authorized; stopping before anything is changed'; END IF;
END $$;

-- Nothing is written to these tables while this runs: what the gate counts is what the backfill sees (the independent review, finding A).
LOCK TABLE payment_requests, supplier_bank_details, person_payment_details IN SHARE ROW EXCLUSIVE MODE;
-- The release gate (decision of 25 November 2026, register section 12b, DM13): details that were never verified or were rejected do not become current by this release. They are verified, or
-- replaced by verified ones, in the application before it; nothing is activated or changed here. The list: ops/destination-preflight.sql.
DO $$
DECLARE n int;
BEGIN
  SELECT (SELECT count(*) FROM (SELECT DISTINCT ON (supplier_id, kind) status FROM supplier_bank_details WHERE is_active AND status <> 'SUPERSEDED' ORDER BY supplier_id, kind, version DESC) s WHERE s.status IN ('PENDING','REJECTED'))
       + (SELECT count(*) FROM (SELECT DISTINCT ON (person_id, kind) status FROM person_payment_details WHERE status <> 'SUPERSEDED' ORDER BY person_id, kind, version DESC) p WHERE p.status IN ('PENDING','REJECTED')) INTO n;
  IF n > 0 THEN RAISE EXCEPTION '% version(s) of payment details that were never verified or were rejected would become current; verify them, or enter and verify others, in the application before this release (ops/destination-preflight.sql lists them); stopping before anything is changed', n; END IF;
END $$;

-- ---------- 1. Current rows ----------
ALTER TABLE supplier_bank_details ADD COLUMN is_current boolean NOT NULL DEFAULT false, ADD COLUMN replaces_id uuid REFERENCES supplier_bank_details(id),
  ALTER COLUMN status DROP NOT NULL, ALTER COLUMN status DROP DEFAULT;
ALTER TABLE person_payment_details ADD COLUMN is_current boolean NOT NULL DEFAULT false, ADD COLUMN replaces_id uuid REFERENCES person_payment_details(id),
  ALTER COLUMN status DROP NOT NULL, ALTER COLUMN status DROP DEFAULT;
-- DM13 as a rule of the tables, whoever writes them and however the migrations are run: details that were never verified or were rejected are never current.
ALTER TABLE supplier_bank_details ADD CONSTRAINT supplier_bank_details_current_verified_chk CHECK (NOT (is_current AND status IN ('PENDING','REJECTED')));
ALTER TABLE person_payment_details ADD CONSTRAINT person_payment_details_current_verified_chk CHECK (NOT (is_current AND status IN ('PENDING','REJECTED')));
ALTER TABLE supplier_bank_detail_status_events ALTER COLUMN detail_status DROP NOT NULL;   -- the status a version had when it was deactivated or reactivated; later versions have none
COMMENT ON COLUMN supplier_bank_details.status IS 'History: the verification of versions entered before 25 November 2026. Empty on later ones; it decides nothing.';
COMMENT ON COLUMN person_payment_details.status IS 'History: the verification of versions entered before 25 November 2026. Empty on later ones; it decides nothing.';
-- 03 section 4: the active version with the highest number, whatever its status (not one that was replaced); for people the newest of each kind. Nothing else of the row changes.
ALTER TABLE supplier_bank_details DISABLE TRIGGER USER;
UPDATE supplier_bank_details SET is_current = true WHERE id IN (SELECT DISTINCT ON (supplier_id, kind) id FROM supplier_bank_details WHERE is_active AND status <> 'SUPERSEDED' ORDER BY supplier_id, kind, version DESC);
ALTER TABLE supplier_bank_details ENABLE TRIGGER USER;
ALTER TABLE person_payment_details DISABLE TRIGGER USER;
UPDATE person_payment_details SET is_current = true WHERE id IN (SELECT DISTINCT ON (person_id, kind) id FROM person_payment_details WHERE status <> 'SUPERSEDED' ORDER BY person_id, kind, version DESC);
ALTER TABLE person_payment_details ENABLE TRIGGER USER;
DROP INDEX supplier_bank_one_verified; DROP INDEX person_detail_one_verified;
CREATE UNIQUE INDEX supplier_detail_one_current ON supplier_bank_details (supplier_id, kind) WHERE is_current;
CREATE UNIQUE INDEX person_detail_one_current ON person_payment_details (person_id, kind) WHERE is_current;
GRANT SELECT (is_current, replaces_id) ON supplier_bank_details TO abig_app;
GRANT SELECT (is_current, replaces_id) ON person_payment_details TO abig_app;

-- Kept like people's details: nothing truncates them (the independent review).
CREATE TRIGGER supplier_bank_details_no_truncate BEFORE TRUNCATE ON supplier_bank_details FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();
-- No one verifies details any more: not the application, by no function and no column right.
DROP POLICY bank_verify ON supplier_bank_details;
-- And nobody enters them but through supplier_destination_add, which makes the same checks and asks for the full number.
DROP POLICY bank_insert ON supplier_bank_details;
REVOKE INSERT ON supplier_bank_details FROM abig_app;
REVOKE INSERT (supplier_id, bank_name, account_last4, created_by) ON supplier_bank_details FROM abig_app;
REVOKE UPDATE (status, verified_by, rejection_reason) ON supplier_bank_details FROM abig_app;
DROP FUNCTION person_detail_decide(uuid, boolean, text);
DROP TRIGGER supplier_bank_details_notify ON supplier_bank_details; DROP FUNCTION notify_supplier_details_pending();
DROP TRIGGER person_payment_details_notify ON person_payment_details; DROP FUNCTION notify_person_details_pending();

CREATE OR REPLACE FUNCTION bank_detail_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE cur supplier_bank_details;
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- One at a time for each supplier; whoever relies on the version before holds it FOR SHARE, so they have finished or they will see it is no longer current.
    PERFORM pg_advisory_xact_lock(hashtextextended('supplier-destination:' || NEW.supplier_id::text, 0));
    NEW.version := COALESCE((SELECT max(version) FROM supplier_bank_details WHERE supplier_id = NEW.supplier_id), 0) + 1;
    NEW.status := NULL; NEW.verified_by := NULL; NEW.verified_at := NULL; NEW.rejection_reason := NULL;
    NEW.is_active := true; NEW.deactivated_at := NULL; NEW.deactivated_by := NULL; NEW.deactivation_reason := NULL;
    SELECT * INTO cur FROM supplier_bank_details WHERE supplier_id = NEW.supplier_id AND kind = NEW.kind AND is_current FOR UPDATE;
    IF FOUND THEN
      IF cur.is_active AND NEW.kind <> 'BANK' AND cur.telebirr_short_code IS NOT DISTINCT FROM NEW.telebirr_short_code AND cur.telebirr_mobile IS NOT DISTINCT FROM NEW.telebirr_mobile THEN
        RAISE EXCEPTION 'these are already the supplier''s current details' USING ERRCODE = '23514';
      END IF;
      PERFORM set_config('app.destination_current', 'on', true);
      UPDATE supplier_bank_details SET is_current = false WHERE id = cur.id;
      PERFORM set_config('app.destination_current', 'off', true);
    END IF;
    NEW.is_current := true; NEW.replaces_id := cur.id;
    RETURN NEW;
  END IF;
  IF current_setting('app.bank_status', true) = 'on' THEN
    IF (to_jsonb(NEW) - 'is_active' - 'deactivated_at' - 'deactivated_by' - 'deactivation_reason' - 'is_current') IS DISTINCT FROM
       (to_jsonb(OLD) - 'is_active' - 'deactivated_at' - 'deactivated_by' - 'deactivation_reason' - 'is_current')
       OR (NEW.is_current AND NOT OLD.is_current AND NOT (NEW.is_active AND NOT OLD.is_active)) OR (OLD.is_current AND NOT NEW.is_current) THEN
      RAISE EXCEPTION 'only the active status of bank details changes here' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF current_setting('app.destination_current', true) = 'on' AND pg_trigger_depth() > 1 AND OLD.is_current AND NOT NEW.is_current AND (to_jsonb(NEW) - 'is_current') = (to_jsonb(OLD) - 'is_current') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'bank details cannot be edited; add a new version' USING ERRCODE = '42501';
END $$;

CREATE OR REPLACE FUNCTION person_detail_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE cur person_payment_details;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('person-destination:' || NEW.person_id::text, 0));
    NEW.version := COALESCE((SELECT max(version) FROM person_payment_details WHERE person_id = NEW.person_id), 0) + 1;
    NEW.status := NULL; NEW.verified_by := NULL; NEW.verified_at := NULL; NEW.rejection_reason := NULL;
    SELECT * INTO cur FROM person_payment_details WHERE person_id = NEW.person_id AND kind = NEW.kind AND is_current FOR UPDATE;
    IF FOUND THEN
      IF NEW.kind <> 'BANK' AND cur.telebirr_short_code IS NOT DISTINCT FROM NEW.telebirr_short_code AND cur.telebirr_phone IS NOT DISTINCT FROM NEW.telebirr_phone THEN
        RAISE EXCEPTION 'these are already this person''s current details' USING ERRCODE = '23514';
      END IF;
      PERFORM set_config('app.destination_current', 'on', true);
      UPDATE person_payment_details SET is_current = false WHERE id = cur.id;
      PERFORM set_config('app.destination_current', 'off', true);
    END IF;
    NEW.is_current := true; NEW.replaces_id := cur.id;
    RETURN NEW;
  END IF;
  IF current_setting('app.destination_current', true) = 'on' AND pg_trigger_depth() > 1 AND OLD.is_current AND NOT NEW.is_current AND (to_jsonb(NEW) - 'is_current') = (to_jsonb(OLD) - 'is_current') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'payment details cannot be edited; add a new version' USING ERRCODE = '42501';
END $$;

-- ---------- 2. Entering details: audit, notice, warning ----------
CREATE FUNCTION detail_label(p_kind text, p_bank text, p_last4 text, p_code text, p_mobile text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$ SELECT CASE p_kind WHEN 'BANK' THEN p_bank || ' ••••' || p_last4 WHEN 'TELEBIRR_SHORT_CODE' THEN 'Telebirr short code ' || p_code ELSE 'Telebirr ' || p_mobile END $$;

-- DM7: whether another payee, or a company's own wallet, has this short code or mobile number. Yes or no, never whose.
CREATE FUNCTION destination_in_use(p_type destination_type, p_value text, p_supplier uuid, p_person uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE p_type
    WHEN 'TELEBIRR_SHORT_CODE' THEN EXISTS (SELECT 1 FROM supplier_bank_details WHERE is_current AND telebirr_short_code = p_value AND supplier_id IS DISTINCT FROM p_supplier)
      OR EXISTS (SELECT 1 FROM person_payment_details WHERE is_current AND telebirr_short_code = p_value AND person_id IS DISTINCT FROM p_person)
      OR EXISTS (SELECT 1 FROM company_bank_accounts WHERE wallet_short_code = p_value)
    WHEN 'TELEBIRR_MOBILE' THEN EXISTS (SELECT 1 FROM supplier_bank_details WHERE is_current AND telebirr_mobile = p_value AND supplier_id IS DISTINCT FROM p_supplier)
      OR EXISTS (SELECT 1 FROM person_payment_details WHERE is_current AND kind = 'TELEBIRR' AND telebirr_phone = p_value AND person_id IS DISTINCT FROM p_person)
      OR EXISTS (SELECT 1 FROM company_bank_accounts WHERE wallet_phone = p_value)
    ELSE false END $$;
-- The same for a version this person may read. NULL when they may not.
CREATE FUNCTION supplier_detail_shared(p_detail uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT destination_in_use(detail_destination_type(d.kind), COALESCE(d.telebirr_short_code, d.telebirr_mobile), d.supplier_id, NULL) FROM supplier_bank_details d WHERE d.id = p_detail AND d.is_current AND app_is_member_anywhere() $$;
CREATE FUNCTION person_detail_shared(p_detail uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT destination_in_use(detail_destination_type(d.kind), COALESCE(d.telebirr_short_code, d.telebirr_phone), NULL, d.person_id) FROM person_payment_details d JOIN person_payees p ON p.id = d.person_id
   WHERE d.id = p_detail AND d.is_current AND p.company_id IN (SELECT app_readable_companies()) $$;

-- DM3: the Finance Managers of every company linked to the supplier, whatever the state of the link or the company. By the clock, each once.
CREATE FUNCTION supplier_change_recipients(p_supplier uuid) RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT COALESCE(jsonb_agg(x ORDER BY x), '[]'::jsonb) FROM (
    SELECT company_role_people(cs.company_id, 'FINANCE_MANAGER') AS x FROM company_suppliers cs WHERE cs.supplier_id = p_supplier
    UNION SELECT company_role_people(cs.company_id, 'OWNER_FM') FROM company_suppliers cs WHERE cs.supplier_id = p_supplier) y $$;

CREATE FUNCTION supplier_destination_entered() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o supplier_bank_details; shared boolean;
BEGIN
  IF app_user_id() IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO o FROM supplier_bank_details WHERE id = NEW.replaces_id;
  shared := destination_in_use(detail_destination_type(NEW.kind), COALESCE(NEW.telebirr_short_code, NEW.telebirr_mobile), NEW.supplier_id, NULL);
  PERFORM treasury_audit(NULL, 'SUPPLIER_DESTINATION_CHANGED', 'SUPPLIER', NEW.supplier_id, jsonb_build_object('kind', NEW.kind, 'detail', NEW.id, 'version', NEW.version, 'previous_detail', o.id, 'previous_version', o.version,
    'bank', jsonb_build_array(o.bank_name, NEW.bank_name), 'last4', jsonb_build_array(o.account_last4, NEW.account_last4), 'full_number', jsonb_build_array(o.account_number_enc IS NOT NULL, NEW.account_number_enc IS NOT NULL),
    'branch_en', jsonb_build_array(o.branch_name_en, NEW.branch_name_en), 'branch_am', jsonb_build_array(o.branch_name_am, NEW.branch_name_am),
    'short_code', jsonb_build_array(o.telebirr_short_code, NEW.telebirr_short_code), 'mobile', jsonb_build_array(o.telebirr_mobile, NEW.telebirr_mobile), 'already_in_use', shared));
  INSERT INTO notification_outbox (event_type, payload)
  SELECT 'SUPPLIER_DESTINATION_CHANGED', jsonb_build_object('supplier_id', s.id, 'supplier_name', s.legal_name, 'detail_id', NEW.id, 'version', NEW.version, 'kind', NEW.kind, 'first', o.id IS NULL, 'path', '/suppliers', 'recipients', supplier_change_recipients(s.id))
    FROM suppliers s WHERE s.id = NEW.supplier_id;
  RETURN NULL;
END $$;
CREATE TRIGGER supplier_bank_details_entered AFTER INSERT ON supplier_bank_details FOR EACH ROW EXECUTE FUNCTION supplier_destination_entered();
CREATE FUNCTION person_destination_entered() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o person_payment_details; shared boolean;
BEGIN
  IF app_user_id() IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO o FROM person_payment_details WHERE id = NEW.replaces_id;
  shared := destination_in_use(detail_destination_type(NEW.kind), COALESCE(NEW.telebirr_short_code, NEW.telebirr_phone), NULL, NEW.person_id);
  PERFORM treasury_audit((SELECT company_id FROM person_payees WHERE id = NEW.person_id), 'PERSON_DESTINATION_CHANGED', 'PERSON_PAYEE', NEW.person_id,
    jsonb_build_object('kind', NEW.kind, 'detail', NEW.id, 'version', NEW.version, 'previous_detail', o.id, 'previous_version', o.version,
    'bank', jsonb_build_array(o.bank_name, NEW.bank_name), 'last4', jsonb_build_array(o.account_last4, NEW.account_last4), 'full_number', jsonb_build_array(o.account_number_enc IS NOT NULL, NEW.account_number_enc IS NOT NULL),
    'branch_en', jsonb_build_array(o.branch_name_en, NEW.branch_name_en), 'branch_am', jsonb_build_array(o.branch_name_am, NEW.branch_name_am),
    'short_code', jsonb_build_array(o.telebirr_short_code, NEW.telebirr_short_code), 'mobile', jsonb_build_array(o.telebirr_phone, NEW.telebirr_phone), 'already_in_use', shared));
  RETURN NULL;
END $$;
CREATE TRIGGER person_payment_details_entered AFTER INSERT ON person_payment_details FOR EACH ROW EXECUTE FUNCTION person_destination_entered();

CREATE FUNCTION supplier_destination_add(p_supplier uuid, p_kind text, p_bank text, p_last4 text, p_enc text, p_branch_en text, p_branch_am text, p_short_code text, p_mobile text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  IF app_user_id() IS NULL OR NOT app_has_role_anywhere('INPUTTER') THEN RAISE EXCEPTION 'you may not enter bank details' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM suppliers WHERE id = p_supplier) THEN RAISE EXCEPTION 'supplier not found' USING ERRCODE = 'P0002'; END IF;
  IF p_kind = 'BANK' THEN
    IF btrim(coalesce(p_bank, '')) = '' OR coalesce(p_last4, '') !~ '^[0-9]{4}$' THEN RAISE EXCEPTION 'enter the bank and the last four digits of the account' USING ERRCODE = '23514'; END IF;
    IF btrim(coalesce(p_enc, '')) = '' THEN RAISE EXCEPTION 'enter the full account number' USING ERRCODE = '23514'; END IF;
    PERFORM assert_branch(p_branch_en, p_branch_am);
    INSERT INTO supplier_bank_details (supplier_id, kind, bank_name, account_last4, account_number_enc, branch_name_en, branch_name_am, created_by)
    VALUES (p_supplier, 'BANK', btrim(p_bank), p_last4, p_enc, clean_label(p_branch_en), clean_label(p_branch_am), app_user_id()) RETURNING id INTO v_id;
  ELSIF p_kind = 'TELEBIRR_SHORT_CODE' THEN
    IF NOT valid_short_code(p_short_code) THEN RAISE EXCEPTION 'enter the short code, without spaces' USING ERRCODE = '23514'; END IF;
    INSERT INTO supplier_bank_details (supplier_id, kind, telebirr_short_code, created_by) VALUES (p_supplier, p_kind, p_short_code, app_user_id()) RETURNING id INTO v_id;
  ELSIF p_kind = 'TELEBIRR_MOBILE' THEN
    INSERT INTO supplier_bank_details (supplier_id, kind, telebirr_mobile, created_by) VALUES (p_supplier, p_kind, normalize_et_phone(p_mobile), app_user_id()) RETURNING id INTO v_id;
  ELSE RAISE EXCEPTION 'choose a bank account, a Telebirr short code or a Telebirr mobile number' USING ERRCODE = '23514'; END IF;
  RETURN v_id;
END $$;
CREATE OR REPLACE FUNCTION supplier_bank_detail_add(p_supplier uuid, p_bank text, p_last4 text, p_enc text) RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT supplier_destination_add(p_supplier, 'BANK', p_bank, p_last4, p_enc, NULL, NULL, NULL, NULL) $$;

CREATE FUNCTION person_destination_add(p_person uuid, p_kind text, p_bank text, p_last4 text, p_enc text, p_branch_en text, p_branch_am text, p_short_code text, p_phone text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c uuid; v_id uuid;
BEGIN
  SELECT company_id INTO c FROM person_payees WHERE id = p_person;
  IF NOT FOUND OR c NOT IN (SELECT app_readable_companies()) THEN RAISE EXCEPTION 'person not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT app_has_permission(c, 'payee:manage') THEN RAISE EXCEPTION 'you may not change people for this company' USING ERRCODE = '42501'; END IF;
  IF p_kind = 'BANK' THEN
    IF btrim(coalesce(p_bank, '')) = '' OR coalesce(p_last4, '') !~ '^[0-9]{4}$' THEN RAISE EXCEPTION 'enter the bank and the last four digits of the account' USING ERRCODE = '23514'; END IF;
    IF btrim(coalesce(p_enc, '')) = '' THEN RAISE EXCEPTION 'enter the full account number' USING ERRCODE = '23514'; END IF;
    PERFORM assert_branch(p_branch_en, p_branch_am);
    INSERT INTO person_payment_details (person_id, version, kind, bank_name, account_last4, account_number_enc, branch_name_en, branch_name_am, created_by)
    VALUES (p_person, 0, 'BANK', btrim(p_bank), p_last4, p_enc, clean_label(p_branch_en), clean_label(p_branch_am), app_user_id()) RETURNING id INTO v_id;
  ELSIF p_kind = 'TELEBIRR' THEN
    INSERT INTO person_payment_details (person_id, version, kind, telebirr_phone, created_by) VALUES (p_person, 0, 'TELEBIRR', normalize_et_phone(p_phone), app_user_id()) RETURNING id INTO v_id;
  ELSIF p_kind = 'TELEBIRR_SHORT_CODE' THEN
    IF NOT valid_short_code(p_short_code) THEN RAISE EXCEPTION 'enter the short code, without spaces' USING ERRCODE = '23514'; END IF;
    INSERT INTO person_payment_details (person_id, version, kind, telebirr_short_code, created_by) VALUES (p_person, 0, p_kind, p_short_code, app_user_id()) RETURNING id INTO v_id;
  ELSE RAISE EXCEPTION 'choose a bank account, a Telebirr mobile number or a Telebirr short code' USING ERRCODE = '23514'; END IF;
  RETURN v_id;
END $$;
CREATE OR REPLACE FUNCTION person_detail_add(p_person uuid, p_kind text, p_bank text, p_last4 text, p_phone text, p_enc text DEFAULT NULL::text) RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT person_destination_add(p_person, p_kind, p_bank, p_last4, p_enc, NULL, NULL, NULL, p_phone) $$;

ALTER TABLE notification_outbox DROP CONSTRAINT notification_outbox_subject_chk;
ALTER TABLE notification_outbox ADD CONSTRAINT notification_outbox_subject_chk CHECK (request_id IS NOT NULL OR event_type IN ('ACCOUNT_SHORTFALL','RECONCILIATION_SUBMITTED','RECONCILIATION_RETURNED','RECONCILIATION_LOCKED',
  'ACCOUNT_OPENING_OVERDUE','SUPPLIER_BANK_DETAILS_PENDING','PERSON_DETAILS_PENDING','ACCOUNT_ACCESS_GRANTED','ACCOUNT_ACCESS_WITHDRAWN','USER_LOCKED','PASSWORD_RESET_COMPLETED','ACCOUNT_DEACTIVATED','ACCOUNT_REACTIVATED',
  'SUPPLIER_BANK_DETAILS_DEACTIVATED','SUPPLIER_BANK_DETAILS_REACTIVATED','COMPANY_DEACTIVATED','SUPPLIER_DESTINATION_CHANGED'));
CREATE OR REPLACE FUNCTION outbox_recipients(p_event uuid)
 RETURNS TABLE(user_id uuid, email text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER ROWS 10
 SET search_path = public, pg_temp
AS $$
DECLARE e notification_outbox; r payment_requests; ids uuid[]; w treasury_weeks; owner_c uuid; acct uuid; sd supplier_bank_details;
BEGIN
  SELECT * INTO e FROM notification_outbox WHERE id = p_event;
  -- Decided when the event was made (a held scheduled request, a company deactivated with a person, a supplier's changed details): whoever was chosen then and is still active.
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
  -- Notices that details wait for a second person: there is no such step since 25 November 2026, so one not yet delivered goes to nobody.
  IF e.event_type IN ('SUPPLIER_BANK_DETAILS_PENDING','PERSON_DETAILS_PENDING') THEN RETURN; END IF;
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
CREATE OR REPLACE FUNCTION supplier_bank_detail_reactivate(p_detail uuid, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE d supplier_bank_details; n text := NULLIF(regexp_replace(btrim(coalesce(p_note, '')), '\s+', ' ', 'g'), ''); me uuid := app_user_id();
BEGIN
  IF me IS NULL OR NOT app_can_on_supplier_detail(p_detail, ARRAY['payment_request:verify']) THEN
    RAISE EXCEPTION 'only a Finance Manager of a company that uses this supplier can reactivate its bank details' USING ERRCODE = '42501';
  END IF;
  IF length(coalesce(n, '')) < 3 THEN RAISE EXCEPTION 'explain why these bank details can be used again' USING ERRCODE = '23514'; END IF;
  IF length(n) > 1000 THEN RAISE EXCEPTION 'the note is too long' USING ERRCODE = '23514'; END IF;
  SELECT * INTO d FROM supplier_bank_details WHERE id = p_detail FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'bank details not found' USING ERRCODE = 'P0002'; END IF;
  IF d.is_active THEN RAISE EXCEPTION 'these bank details are already active' USING ERRCODE = '23514'; END IF;
  IF d.created_by = me THEN RAISE EXCEPTION 'bank details must be reactivated by someone other than the person who entered them' USING ERRCODE = '42501'; END IF;
  -- Not current: deactivated before 25 November 2026, when nothing could be current. It becomes current again only if it was verified and nothing of its kind came after it.
  IF NOT d.is_current AND d.status IN ('PENDING','REJECTED') THEN
    RAISE EXCEPTION 'these details were never verified or were rejected; enter the payee''s details again' USING ERRCODE = '23514';
  END IF;
  IF NOT d.is_current AND (d.status = 'SUPERSEDED' OR EXISTS (SELECT 1 FROM supplier_bank_details x WHERE x.supplier_id = d.supplier_id AND x.kind = d.kind AND (x.is_current OR x.version > d.version))) THEN
    RAISE EXCEPTION 'newer details have been entered for this supplier since; these stay inactive' USING ERRCODE = '23514';
  END IF;
  PERFORM set_config('app.bank_status', 'on', true);
  UPDATE supplier_bank_details SET is_active = true, is_current = true, deactivated_at = NULL, deactivated_by = NULL, deactivation_reason = NULL WHERE id = p_detail;
  PERFORM set_config('app.bank_status', 'off', true);
  INSERT INTO supplier_bank_detail_status_events (detail_id, supplier_id, action, reason, detail_status, open_requests, actor_id)
  VALUES (p_detail, d.supplier_id, 'REACTIVATED', n, d.status, supplier_bank_detail_open_requests(p_detail), me);
  PERFORM treasury_audit(NULL, 'SUPPLIER_BANK_DETAILS_REACTIVATED', 'SUPPLIER', d.supplier_id,
    jsonb_build_object('detail', d.id, 'version', d.version, 'bank', d.bank_name, 'last4', d.account_last4, 'status', d.status, 'note', n,
                       'previous_active', false, 'new_active', true, 'previous_reason', d.deactivation_reason, 'inactive_since', d.deactivated_at));
  INSERT INTO notification_outbox (event_type, payload)
  SELECT 'SUPPLIER_BANK_DETAILS_REACTIVATED', jsonb_build_object('detail_id', d.id, 'supplier_id', d.supplier_id, 'supplier_name', s.legal_name, 'version', d.version,
         'reason', n, 'path', '/suppliers')
    FROM suppliers s WHERE s.id = d.supplier_id;
END $$;

-- ---------- 3. The destination of a request ----------
ALTER TABLE payment_requests ADD COLUMN destination_confirmed_against uuid;   -- the current details at the moment the request's earlier ones were confirmed
GRANT SELECT (destination_confirmed_against) ON payment_requests TO abig_app;
ALTER TABLE payment_requests DROP CONSTRAINT payment_requests_destination_review_chk;
ALTER TABLE payment_requests ADD CONSTRAINT payment_requests_destination_review_chk CHECK (destination_review IS NULL OR workflow_state = 'AUTHENTICATED');

-- DM11 (decision of 25 November 2026): once a payment was recorded or ticked as sent, its destination never changes before Phase 4, even if that record was a mistake and was corrected, removed or
-- undone. So when it was first sent is kept, and nothing takes it away. Existing requests: from what they hold, and from the audit of what they held.
-- Sent: recorded, ticked as processed, found on the bank statement, or paid. Also when that record was removed, the tick undone or the match removed (decision of 26 November 2026).
-- first_sent_stopped: whether it was held, or its details were no longer current or deactivated, at that moment. The audit trail is read once, not for each request.
ALTER TABLE payment_requests ADD COLUMN first_sent_at timestamptz, ADD COLUMN first_sent_stopped text CONSTRAINT payment_requests_first_sent_stopped_chk CHECK (first_sent_stopped IN ('HELD','OUTDATED','DEACTIVATED'));
ALTER TABLE payment_requests DISABLE TRIGGER USER;
UPDATE payment_requests r SET first_sent_at = x.at FROM (
  SELECT q.id, LEAST(CASE WHEN q.cheque_no IS NOT NULL OR q.bank_reference IS NOT NULL THEN COALESCE(e.at, q.authenticated_at, q.updated_at) END, q.bank_processed_at, q.paid_at, e.at, e.undone, l.at, b.at) AS at
    FROM payment_requests q
    LEFT JOIN (SELECT a.entity_id, min(a.occurred_at) FILTER (WHERE a.action = 'PAYMENT_EXECUTION_RECORDED' AND (COALESCE(a.metadata->'cheque_no'->>1, a.metadata->'cheque_no'->>0) IS NOT NULL
                                                                   OR COALESCE(a.metadata->'bank_reference'->>1, a.metadata->'bank_reference'->>0) IS NOT NULL)) AS at,
                      min(a.occurred_at) FILTER (WHERE a.action = 'PROCESSED_TICK_UNDONE') AS undone
                 FROM audit_events a WHERE a.action IN ('PAYMENT_EXECUTION_RECORDED','PROCESSED_TICK_UNDONE') AND a.entity_type = 'PAYMENT_REQUEST' GROUP BY a.entity_id) e ON e.entity_id = q.id
    LEFT JOIN (SELECT request_id, min(created_at) AS at FROM reconciliation_lines WHERE kind = 'PAYMENT' GROUP BY request_id) l ON l.request_id = q.id
    LEFT JOIN (SELECT i.request_id, min(h.updated_at) AS at FROM balance_check_items i JOIN bank_balance_history h ON h.id = i.entry_id WHERE i.processed GROUP BY i.request_id) b ON b.request_id = q.id) x
 WHERE x.id = r.id AND x.at IS NOT NULL;
ALTER TABLE payment_requests ENABLE TRIGGER USER;
GRANT SELECT (first_sent_at, first_sent_stopped) ON payment_requests TO abig_app;
CREATE FUNCTION payment_request_first_sent() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.first_sent_at IS NOT NULL THEN NEW.first_sent_at := OLD.first_sent_at; NEW.first_sent_stopped := OLD.first_sent_stopped; RETURN NEW; END IF;
  -- app.sent: a payment found on the statement (payment_request_matched, below); only from inside another trigger, never from a statement.
  NEW.first_sent_at := CASE WHEN NEW.cheque_no IS NOT NULL OR NEW.bank_reference IS NOT NULL OR NEW.bank_processed_at IS NOT NULL
                              OR (current_setting('app.sent', true) = 'on' AND pg_trigger_depth() > 1) THEN clock_timestamp() END;
  NEW.first_sent_stopped := CASE WHEN NEW.first_sent_at IS NULL THEN NULL WHEN NEW.destination_review IS NOT NULL THEN 'HELD'
                                 WHEN destination_state(NEW) IN ('OUTDATED','DEACTIVATED') THEN destination_state(NEW) END;
  RETURN NEW;
END $$;
-- After payment_requests_cash_processed, which marks cash as processed when it is authorized (triggers run by name).
CREATE TRIGGER payment_requests_first_sent BEFORE INSERT OR UPDATE ON payment_requests FOR EACH ROW EXECUTE FUNCTION payment_request_first_sent();
-- Whatever function or statement it comes from: where a payment that was sent goes, and to whom, never changes.
CREATE FUNCTION payment_request_sent_kept() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF (NEW.supplier_bank_detail_id, NEW.person_payment_detail_id, NEW.one_time_payee_id, NEW.destination_type, NEW.payment_method, NEW.payee_type, NEW.supplier_id, NEW.person_payee_id)
     IS DISTINCT FROM (OLD.supplier_bank_detail_id, OLD.person_payment_detail_id, OLD.one_time_payee_id, OLD.destination_type, OLD.payment_method, OLD.payee_type, OLD.supplier_id, OLD.person_payee_id) THEN
    RAISE EXCEPTION 'this payment was sent: where it goes and to whom cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
-- Named to run before every other trigger of the table (they run by name), so nothing else changes or refuses the row first.
CREATE TRIGGER payment_requests_aa_sent_kept BEFORE UPDATE ON payment_requests FOR EACH ROW
  WHEN (OLD.first_sent_at IS NOT NULL OR OLD.cheque_no IS NOT NULL OR OLD.bank_reference IS NOT NULL OR OLD.bank_processed_at IS NOT NULL) EXECUTE FUNCTION payment_request_sent_kept();
-- A payment found on the bank statement was sent (decision of 26 November 2026), also if that match is removed later.
CREATE FUNCTION payment_request_matched() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM set_config('app.wf', 'on', true); PERFORM set_config('app.sent', 'on', true);
  UPDATE payment_requests SET first_sent_at = clock_timestamp() WHERE id = NEW.request_id AND first_sent_at IS NULL;
  PERFORM set_config('app.sent', 'off', true); PERFORM set_config('app.wf', 'off', true);
  RETURN NULL;
END $$;
CREATE TRIGGER reconciliation_lines_matched AFTER INSERT ON reconciliation_lines FOR EACH ROW WHEN (NEW.kind = 'PAYMENT') EXECUTE FUNCTION payment_request_matched();

CREATE FUNCTION assert_never_sent(r payment_requests) RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $$
BEGIN
  IF r.cheque_no IS NOT NULL OR r.bank_reference IS NOT NULL OR r.bank_processed_at IS NOT NULL THEN
    RAISE EXCEPTION 'this payment was already sent (its execution is recorded or the bank processed it); it went to the details it names and they stay on it' USING ERRCODE = '42501';
  END IF;
  IF r.first_sent_at IS NOT NULL THEN
    RAISE EXCEPTION 'this payment was recorded or ticked as sent before; where it goes cannot be changed, even if that was a mistake: it needs a correction or reversal by Finance' USING ERRCODE = '42501';
  END IF;
END $$;

-- As 20261125000100; a confirmation belongs to the details it was given for, and ends when the request becomes a draft again.
CREATE FUNCTION payment_request_confirmation_ends() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.workflow_state = 'DRAFT' OR NEW.supplier_bank_detail_id IS DISTINCT FROM OLD.supplier_bank_detail_id OR NEW.person_payment_detail_id IS DISTINCT FROM OLD.person_payment_detail_id
     OR NEW.one_time_payee_id IS DISTINCT FROM OLD.one_time_payee_id THEN NEW.destination_confirmed_against := NULL; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_requests_confirmation_ends BEFORE UPDATE ON payment_requests FOR EACH ROW WHEN (OLD.destination_confirmed_against IS NOT NULL) EXECUTE FUNCTION payment_request_confirmation_ends();

-- The payee's current details of the kind this request pays. NULL when there are none.
CREATE FUNCTION destination_current(r payment_requests) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE r.payee_type
    WHEN 'SUPPLIER' THEN (SELECT c.id FROM supplier_bank_details d JOIN supplier_bank_details c ON c.supplier_id = d.supplier_id AND c.kind = d.kind AND c.is_current WHERE d.id = r.supplier_bank_detail_id)
    WHEN 'PERSON' THEN (SELECT c.id FROM person_payment_details d JOIN person_payment_details c ON c.person_id = d.person_id AND c.kind = d.kind AND c.is_current WHERE d.id = r.person_payment_detail_id) END $$;
-- NONE: cash or cheque. MISSING: nothing chosen. DEACTIVATED: refused, always. CURRENT. OUTDATED: no longer current. CONFIRMED: no longer current, confirmed against what is current now.
CREATE FUNCTION destination_state(r payment_requests) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN r.payee_type = 'SUPPLIER' AND EXISTS (SELECT 1 FROM supplier_bank_details d WHERE d.id = r.supplier_bank_detail_id AND NOT d.is_active) THEN 'DEACTIVATED'
    WHEN r.payment_method IN ('CASH','CHEQUE') THEN 'NONE'
    WHEN r.payee_type = 'ONE_TIME' THEN 'CURRENT'
    WHEN COALESCE(r.supplier_bank_detail_id, r.person_payment_detail_id) IS NULL THEN 'MISSING'
    WHEN EXISTS (SELECT 1 FROM supplier_bank_details d WHERE d.id = r.supplier_bank_detail_id AND d.is_current UNION ALL SELECT 1 FROM person_payment_details d WHERE d.id = r.person_payment_detail_id AND d.is_current) THEN 'CURRENT'
    WHEN r.destination_confirmed_against = COALESCE(destination_current(r), r.supplier_bank_detail_id, r.person_payment_detail_id) THEN 'CONFIRMED'
    ELSE 'OUTDATED' END $$;
-- For the screens: only for a request this person may see, and a member's company.
CREATE FUNCTION request_destination_state(p_request uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT destination_state(r) FROM payment_requests r WHERE r.id = p_request AND app_can_see_request(r.id) AND r.debtor_company_id IN (SELECT app_member_companies()) $$;
-- DM3: when the supplier's details changed since this company's last payment to it that went through (its authorization, so that a change made while it was on its way counts): entered, accepted in the
-- application before this one, deactivated or reactivated. Details this request names that were never verified or were rejected are always told, whenever they were entered.
CREATE FUNCTION request_supplier_changed(p_request uuid) RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT max(x.at) FROM payment_requests r
    CROSS JOIN LATERAL (SELECT max(p.authenticated_at) AS at FROM payment_requests p WHERE p.supplier_id = r.supplier_id AND p.debtor_company_id = r.debtor_company_id AND p.workflow_state = 'PAID' AND p.id <> r.id) last
    CROSS JOIN LATERAL (SELECT GREATEST(d.created_at, d.verified_at) AS at FROM supplier_bank_details d WHERE d.supplier_id = r.supplier_id AND d.status IS DISTINCT FROM 'REJECTED' UNION ALL SELECT d.created_at FROM supplier_bank_details d WHERE d.supplier_id = r.supplier_id UNION ALL SELECT e.occurred_at FROM supplier_bank_detail_status_events e WHERE e.supplier_id = r.supplier_id) x
   WHERE r.id = p_request AND r.payee_type = 'SUPPLIER' AND last.at IS NOT NULL AND (x.at > last.at OR EXISTS (SELECT 1 FROM supplier_bank_details n WHERE n.id = r.supplier_bank_detail_id AND n.status IN ('PENDING','REJECTED'))) AND app_can_see_request(r.id) AND r.debtor_company_id IN (SELECT app_member_companies()) $$;

CREATE INDEX payment_requests_supplier_detail_idx ON payment_requests (supplier_bank_detail_id) WHERE supplier_bank_detail_id IS NOT NULL;
CREATE INDEX payment_requests_person_detail_idx ON payment_requests (person_payment_detail_id) WHERE person_payment_detail_id IS NOT NULL;
CREATE INDEX payment_requests_supplier_paid_idx ON payment_requests (supplier_id, debtor_company_id) WHERE workflow_state = 'PAID';
CREATE INDEX supplier_bank_detail_status_events_supplier_idx ON supplier_bank_detail_status_events (supplier_id, occurred_at);

CREATE FUNCTION request_detail_id(r payment_requests) RETURNS uuid LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp
AS $$ SELECT COALESCE(r.supplier_bank_detail_id, r.person_payment_detail_id, r.one_time_payee_id) $$;
CREATE FUNCTION request_detail_label(r payment_requests) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT COALESCE((SELECT detail_label(d.kind, d.bank_name, d.account_last4, d.telebirr_short_code, d.telebirr_mobile) FROM supplier_bank_details d WHERE d.id = r.supplier_bank_detail_id),
                  (SELECT detail_label(d.kind, d.bank_name, d.account_last4, d.telebirr_short_code, d.telebirr_phone) FROM person_payment_details d WHERE d.id = r.person_payment_detail_id)) $$;

-- Locks the details (a new version or a deactivation has committed and is seen, or waits), then refuses what may not be approved or sent.
CREATE FUNCTION assert_request_destination(r payment_requests) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s text; d supplier_bank_details; pd person_payment_details;
BEGIN
  IF r.payee_type = 'SUPPLIER' AND r.supplier_bank_detail_id IS NOT NULL THEN
    SELECT * INTO d FROM supplier_bank_details WHERE id = r.supplier_bank_detail_id FOR SHARE;
    IF NOT FOUND OR d.supplier_id <> r.supplier_id THEN RAISE EXCEPTION 'the payment details on this request are not this supplier''s' USING ERRCODE = '23514'; END IF;
    IF r.payment_method IN ('TRANSFER','TELEBIRR') AND detail_destination_type(d.kind) IS DISTINCT FROM r.destination_type THEN RAISE EXCEPTION 'the kind of destination does not match the payment details chosen' USING ERRCODE = '23514'; END IF;
  ELSIF r.payee_type = 'PERSON' AND r.person_payment_detail_id IS NOT NULL THEN
    SELECT * INTO pd FROM person_payment_details WHERE id = r.person_payment_detail_id FOR SHARE;
    IF NOT FOUND OR pd.person_id <> r.person_payee_id THEN RAISE EXCEPTION 'the payment details on this request are not this person''s' USING ERRCODE = '23514'; END IF;
    IF r.payment_method IN ('TRANSFER','TELEBIRR') AND detail_destination_type(pd.kind) IS DISTINCT FROM r.destination_type THEN RAISE EXCEPTION 'the kind of destination does not match the payment details chosen' USING ERRCODE = '23514'; END IF;
  END IF;
  s := destination_state(r);
  IF s = 'DEACTIVATED' THEN
    RAISE EXCEPTION 'the supplier bank details on this request (%) were deactivated; choose the supplier''s current details', request_detail_label(r) USING ERRCODE = '23514';
  ELSIF s = 'MISSING' THEN
    RAISE EXCEPTION '% payment details are required for a % payment; cash and cheque need none', CASE r.payee_type WHEN 'SUPPLIER' THEN 'supplier' ELSE 'this person''s' END, CASE r.payment_method WHEN 'TRANSFER' THEN 'bank transfer' ELSE 'Telebirr' END USING ERRCODE = '23514';
  ELSIF s = 'OUTDATED' THEN
    RAISE EXCEPTION 'the payment details on this request (%) are no longer the payee''s current ones; choose the current details, or have these confirmed by verification and authorization', request_detail_label(r) USING ERRCODE = '23514';
  END IF;
END $$;
DROP FUNCTION assert_supplier_destination(payment_requests);
CREATE OR REPLACE FUNCTION assert_submittable(p_request uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r payment_requests; n int; s numeric; o one_time_payees;
BEGIN
  SELECT * INTO r FROM payment_requests WHERE id = p_request;
  IF r.amount_is_estimate AND r.amount_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'this amount is an estimate from a recurring payment: confirm it before submitting or scheduling' USING ERRCODE = '23514';
  END IF;
  SELECT count(*), COALESCE(sum(amount), 0) INTO n, s FROM payment_installments WHERE request_id = p_request;
  IF n = 0 THEN RAISE EXCEPTION 'at least one installment is required' USING ERRCODE = '23514'; END IF;
  IF s <> r.total_amount THEN RAISE EXCEPTION 'installments (%) must add up to the request total (%)', s, r.total_amount USING ERRCODE = '23514'; END IF;
  IF r.total_amount <= 0 THEN RAISE EXCEPTION 'the amount must be more than zero' USING ERRCODE = '23514'; END IF;
  IF r.debit_account_id IS NULL THEN RAISE EXCEPTION 'choose the account the payment will be debited from' USING ERRCODE = '23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM company_bank_accounts a WHERE a.id = r.debit_account_id AND a.is_active)
     OR r.debtor_company_id NOT IN (SELECT app_granted_companies(r.debit_account_id, 'USE')) THEN
    RAISE EXCEPTION 'the debit account is not available to this company' USING ERRCODE = '23514';
  END IF;
  PERFORM assert_method_fits_account(r.payment_method, r.debit_account_id);
  IF r.payee_type = 'SUPPLIER' THEN
    IF NOT app_supplier_active_for(r.debtor_company_id, r.supplier_id) THEN RAISE EXCEPTION 'the supplier is not active for this company' USING ERRCODE = '23514'; END IF;
  ELSIF r.payee_type = 'PERSON' THEN
    IF NOT app_person_active_for(r.debtor_company_id, r.person_payee_id) THEN RAISE EXCEPTION 'this person is not active for this company' USING ERRCODE = '23514'; END IF;
  ELSE
    -- A one-time payee's details are entered on the request and checked by its Verifier (never its creator), then its Authorizer.
    SELECT * INTO o FROM one_time_payees WHERE id = r.one_time_payee_id AND company_id = r.debtor_company_id;
    IF NOT FOUND OR btrim(o.full_name) = '' THEN RAISE EXCEPTION 'the payee name is required' USING ERRCODE = '23514'; END IF;
    IF r.payment_method = 'TRANSFER' AND o.account_number_enc IS NULL THEN
      RAISE EXCEPTION 'the payee''s bank and full account number are required for a bank transfer' USING ERRCODE = '23514';
    END IF;
    IF r.payment_method = 'TELEBIRR' AND coalesce(o.phone, '') !~ '^\+251[79][0-9]{8}$' THEN
      RAISE EXCEPTION 'the payee''s Ethiopian mobile number is required for a Telebirr payment' USING ERRCODE = '23514';
    END IF;
  END IF;
  PERFORM assert_request_destination(r);   -- the payee's own, current (or confirmed) and active: never an unrelated or deactivated one
  PERFORM assert_destination_route(r.payment_method, r.destination_type);
  IF r.amount_input_mode IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM payment_installments WHERE request_id = p_request AND amount <> round(amount, 2)) THEN
      RAISE EXCEPTION 'installment amounts have at most two decimal places' USING ERRCODE = '23514';
    END IF;
    -- Only while it is still the creator's: a reviewer adjusting other fields of a submitted request is not stopped by a rate deactivated since.
    IF r.workflow_state IN ('DRAFT','SCHEDULED') AND NOT EXISTS (SELECT 1 FROM tax_vat_rates v WHERE v.id = r.vat_rate_id AND v.is_active) THEN
      RAISE EXCEPTION 'the VAT rate on this request (%) is no longer in use: edit the draft and choose an active VAT rate', r.vat_rate_name USING ERRCODE = '23514';
    END IF;
  END IF;
END $$;

-- Drafts of recurring payments take the payee's current details of the template's kind.
CREATE OR REPLACE FUNCTION generate_recurring_requests() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET "TimeZone" = 'Africa/Addis_Ababa' AS $$
DECLARE t recurring_payment_templates; today date := addis_day(treasury_now()); n int := 0; k int; rid uuid; det uuid; why text;
BEGIN
  FOR t IN SELECT * FROM recurring_payment_templates WHERE is_active AND next_date <= today AND (end_date IS NULL OR next_date <= end_date)
            ORDER BY next_date, id FOR UPDATE SKIP LOCKED LOOP
    k := 0;
    WHILE t.next_date <= today AND (t.end_date IS NULL OR t.next_date <= t.end_date) AND k < 24 LOOP
      BEGIN
        PERFORM recurring_assert_usable(t);
        PERFORM assert_destination_route(t.payment_method, t.destination_type);
        det := CASE WHEN t.payee_type = 'SUPPLIER'
                    THEN (SELECT id FROM supplier_bank_details WHERE supplier_id = t.supplier_id AND is_current AND is_active AND detail_destination_type(kind) = t.destination_type)
                    ELSE (SELECT d.id FROM person_payment_details d WHERE d.person_id = t.person_payee_id AND d.is_current AND detail_destination_type(d.kind) = t.destination_type) END;
        INSERT INTO payment_requests (debtor_company_id, payee_type, supplier_id, person_payee_id, supplier_bank_detail_id, person_payment_detail_id, debit_account_id,
                                      created_by, description, priority, total_amount, payment_method, destination_type, recurring_template_id, recurring_occurrence, amount_is_estimate, destination_set_by)
        VALUES (t.company_id, t.payee_type, t.supplier_id, t.person_payee_id, CASE WHEN t.payee_type = 'SUPPLIER' THEN det END, CASE WHEN t.payee_type = 'PERSON' THEN det END,
                t.debit_account_id, t.created_by, concat_ws(' · ', t.name, 'occurrence ' || t.next_date, t.description), t.priority, t.amount, t.payment_method, t.destination_type,
                t.id, t.next_date, t.amount_is_estimate, recurring_destination_setters(t))
        ON CONFLICT (recurring_template_id, recurring_occurrence) DO NOTHING
        RETURNING id INTO rid;
        IF rid IS NOT NULL THEN
          INSERT INTO payment_installments (request_id, seq, due_date, amount) VALUES (rid, 1, t.next_date + t.due_days, t.amount);
          INSERT INTO audit_events (actor_id, company_id, action, entity_type, entity_id, metadata)
          VALUES (app_system_user(), t.company_id, 'RECURRING_DRAFT_CREATED', 'PAYMENT_REQUEST', rid,
                  jsonb_build_object('template', t.id, 'name', t.name, 'occurrence', t.next_date, 'amount', t.amount, 'estimate', t.amount_is_estimate, 'creator', t.created_by));
          n := n + 1;
        END IF;
        UPDATE recurring_payment_templates SET last_generated_on = t.next_date, next_date = recurring_next(t.next_date, t.frequency, t.anchor_day),
               last_error = NULL, last_error_at = NULL WHERE id = t.id RETURNING * INTO t;
      EXCEPTION
        WHEN serialization_failure OR deadlock_detected OR lock_not_available THEN EXIT;   -- tried again next run
        WHEN OTHERS THEN
          why := SQLERRM;
          UPDATE recurring_payment_templates SET last_error = why, last_error_at = clock_timestamp() WHERE id = t.id AND last_error IS DISTINCT FROM why;
          EXIT;   -- the next date stays, so the occurrence is created once the problem is fixed
      END;
      k := k + 1;
    END LOOP;
  END LOOP;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION record_execution(p_request uuid, p_cheque_no text, p_bank_reference text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $$
DECLARE r payment_requests; a company_bank_accounts; d supplier_bank_details; v int; c text := NULLIF(btrim(p_cheque_no), ''); b text := NULLIF(btrim(p_bank_reference), '');
BEGIN
  IF app_user_id() IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT app_can_see_request(p_request) THEN RAISE EXCEPTION 'request not found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO r FROM payment_requests WHERE id = p_request FOR UPDATE;
  IF NOT app_has_permission(r.debtor_company_id, 'payment_request:create') THEN RAISE EXCEPTION 'only an Accountant of this company can record how a payment was sent' USING ERRCODE = '42501'; END IF;
  IF r.workflow_state <> 'AUTHENTICATED' THEN RAISE EXCEPTION 'this can only be recorded on an authenticated payment' USING ERRCODE = '42501'; END IF;
  IF c IS NOT NULL AND r.payment_method <> 'CHEQUE' THEN RAISE EXCEPTION 'a cheque number only applies to a cheque payment' USING ERRCODE = '23514'; END IF;
  SELECT * INTO a FROM company_bank_accounts WHERE id = r.debit_account_id FOR SHARE;
  IF NOT a.is_active THEN
    RAISE EXCEPTION 'the account % is inactive, so no payment can be sent from it; the payment stays authenticated until the account is reactivated or a Finance Manager decides', a.account_label USING ERRCODE = '23514';
  END IF;
  IF r.destination_review IS NOT NULL THEN
    RAISE EXCEPTION 'the payment details on this payment are waiting to be %; it cannot be sent until then', CASE r.destination_review WHEN 'REVERIFY' THEN 'verified' ELSE 'authorized' END USING ERRCODE = '23514';
  END IF;
  IF r.payee_type = 'SUPPLIER' AND r.supplier_bank_detail_id IS NOT NULL THEN
    -- Under the lock a deactivation takes: it has committed and is seen, or it waits for this record.
    SELECT * INTO d FROM supplier_bank_details WHERE id = r.supplier_bank_detail_id FOR SHARE;
    -- A payment already sent (recorded before, or processed by the bank) may have its record corrected; a new record against inactive details may not.
    IF NOT d.is_active AND r.cheque_no IS NULL AND r.bank_reference IS NULL AND r.bank_processed_at IS NULL THEN
      RAISE EXCEPTION 'the supplier bank details on this payment were deactivated; an Accountant must choose the current details, then they are verified and authorized again' USING ERRCODE = '23514';
    END IF;
    IF NOT d.is_active AND c IS NULL AND b IS NULL THEN
      RAISE EXCEPTION 'the record of how this payment was sent can be corrected, not removed, while its bank details are deactivated' USING ERRCODE = '23514';
    END IF;
  END IF;
  -- DM2: details that are no longer current stop a payment that was not sent, until the current ones are chosen or these are confirmed.
  IF r.cheque_no IS NULL AND r.bank_reference IS NULL AND r.bank_processed_at IS NULL THEN PERFORM assert_request_destination(r); END IF;
  PERFORM set_config('app.wf', 'on', true);
  UPDATE payment_requests SET cheque_no = c, bank_reference = b WHERE id = p_request RETURNING version INTO v;
  PERFORM set_config('app.wf', 'off', true);
  PERFORM treasury_audit(r.debtor_company_id, 'PAYMENT_EXECUTION_RECORDED', 'PAYMENT_REQUEST', p_request,
                         jsonb_build_object('cheque_no', jsonb_build_array(r.cheque_no, c), 'bank_reference', jsonb_build_array(r.bank_reference, b)));
  RETURN v;
END $$;

-- ---------- 4. Changing, confirming, and reviewing again ----------
-- DM12: whoever entered the details a request pays to, or chose them for it by any path (an Accountant's change, a reviewer's adjustment), neither verifies nor authorizes it.
-- It takes the place of the second person who used to verify details. Nobody is exempt.
DROP FUNCTION destination_changer(uuid);
-- Who chose: the last to change it, everybody who ever chose the details it names now, and whoever set the destination of the recurring payment it comes from (cash and cheque go to no details).
CREATE FUNCTION destination_choosers(r payment_requests) RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  (SELECT actor_id FROM adjustment_history WHERE request_id = r.id AND field IN ('supplier_bank_detail_id','person_payment_detail_id','one_time_payee_id') ORDER BY occurred_at DESC, request_version DESC, id DESC LIMIT 1)
  UNION SELECT actor_id FROM adjustment_history WHERE request_id = r.id AND field IN ('supplier_bank_detail_id','person_payment_detail_id') AND new_value = COALESCE(r.supplier_bank_detail_id, r.person_payment_detail_id)::text
  UNION SELECT unnest(r.destination_set_by) WHERE r.payment_method IN ('TRANSFER','TELEBIRR') $$;
CREATE FUNCTION destination_enterers(r payment_requests) RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT created_by FROM supplier_bank_details WHERE id = r.supplier_bank_detail_id AND r.payment_method IN ('TRANSFER','TELEBIRR')
  UNION SELECT created_by FROM person_payment_details WHERE id = r.person_payment_detail_id AND r.payment_method IN ('TRANSFER','TELEBIRR') $$;
-- NULL: may. CHOSE or ENTERED: may not.
CREATE FUNCTION destination_bars(r payment_requests, p_user uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN p_user IN (SELECT destination_choosers(r)) THEN 'CHOSE' WHEN p_user IN (SELECT destination_enterers(r)) THEN 'ENTERED' END $$;
CREATE FUNCTION assert_destination_independent(r payment_requests, p_step text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE why text := destination_bars(r, app_user_id());
BEGIN
  IF why = 'CHOSE' THEN RAISE EXCEPTION 'you chose where this payment goes; someone else must % it', p_step USING ERRCODE = '42501'; END IF;
  IF why = 'ENTERED' THEN RAISE EXCEPTION 'you entered the payment details this payment goes to; someone else must % it', p_step USING ERRCODE = '42501'; END IF;
END $$;
-- As before, and what a person may not verify or authorize does not wait for them.
CREATE OR REPLACE FUNCTION app_actionable_requests() RETURNS TABLE(request_id uuid, request_no text, stage text, debtor_company_id uuid, supplier_id uuid, total_amount numeric, request_version integer, waiting_since timestamp with time zone)
LANGUAGE sql STABLE SECURITY DEFINER ROWS 10 SET search_path = public, pg_temp AS $$
  SELECT r.id, r.request_no, CASE r.workflow_state WHEN 'RESERVED' THEN 'VERIFICATION' ELSE 'AUTHORIZATION' END,
         r.debtor_company_id, r.supplier_id, r.total_amount, r.version, r.updated_at
  FROM payment_requests r
  WHERE r.created_by <> app_user_id() AND (
    (r.workflow_state = 'RESERVED' AND r.debtor_company_id IN (SELECT app_permitted_companies('payment_request:verify'))
       AND NOT app_user_id() IN (SELECT wf_stage_actors(r.id, 'AUTHORIZATION')))
    OR (r.workflow_state = 'VERIFIED' AND r.debtor_company_id IN (SELECT app_permitted_companies('payment_request:authenticate'))
       AND NOT app_user_id() IN (SELECT wf_stage_actors(r.id, 'VERIFICATION'))))
    AND destination_bars(r, app_user_id()) IS NULL
  ORDER BY r.updated_at $$;

DROP FUNCTION wf_replace_destination(uuid, integer, uuid, text);
CREATE FUNCTION wf_change_destination(p_request uuid, p_expected_version integer, p_detail uuid, p_reason text) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r payment_requests; why text := btrim(coalesce(p_reason, '')); st text; old_id uuid; old_label text; s text; v int; corr uuid := gen_random_uuid(); role_name text; k text; mine boolean; fld text;
BEGIN
  IF app_user_id() IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501'; END IF;
  IF length(why) < 3 THEN RAISE EXCEPTION 'a reason is required' USING ERRCODE = '23514'; END IF;
  IF NOT app_can_see_request(p_request) THEN RAISE EXCEPTION 'request not found' USING ERRCODE = 'P0002'; END IF;
  r := wf_lock(p_request, p_expected_version); st := r.workflow_state;
  IF r.debtor_company_id NOT IN (SELECT app_permitted_companies('payment_request:update')) THEN RAISE EXCEPTION 'only an Accountant of this company can change where a payment goes' USING ERRCODE = '42501'; END IF;
  role_name := CASE WHEN r.debtor_company_id IN (SELECT app_member_permitted_companies('payment_request:update')) THEN 'ACCOUNTANT' ELSE 'ADMIN' END;
  IF st NOT IN ('SCHEDULED','RESERVED','VERIFIED','AUTHENTICATED') THEN
    RAISE EXCEPTION '%', CASE st WHEN 'DRAFT' THEN 'a draft is edited by its creator' ELSE 'this request is closed; where it was paid stays as it is' END USING ERRCODE = '42501';
  END IF;
  IF r.payee_type = 'ONE_TIME' THEN RAISE EXCEPTION 'this request does not pay a registered supplier or person' USING ERRCODE = '23514'; END IF;
  PERFORM assert_never_sent(r);
  old_id := COALESCE(r.supplier_bank_detail_id, r.person_payment_detail_id); old_label := request_detail_label(r);
  IF r.payment_method IN ('CASH','CHEQUE') AND old_id IS NULL THEN RAISE EXCEPTION 'cash and cheque payments have no destination' USING ERRCODE = '23514'; END IF;
  -- The details now on it, and the ones chosen, held as they are until this commits.
  IF r.payee_type = 'SUPPLIER' THEN
    fld := 'supplier_bank_detail_id';
    PERFORM 1 FROM supplier_bank_details WHERE id IN (old_id, p_detail) ORDER BY id FOR SHARE;
    SELECT kind, supplier_id = r.supplier_id AND is_current AND is_active INTO k, mine FROM supplier_bank_details WHERE id = p_detail;
  ELSE
    fld := 'person_payment_detail_id';
    PERFORM 1 FROM person_payment_details WHERE id IN (old_id, p_detail) ORDER BY id FOR SHARE;
    SELECT kind, person_id = r.person_payee_id AND is_current INTO k, mine FROM person_payment_details WHERE id = p_detail;
  END IF;
  IF NOT coalesce(mine, false) THEN RAISE EXCEPTION 'choose the current details of this payee' USING ERRCODE = '23514'; END IF;
  IF p_detail = old_id THEN RAISE EXCEPTION 'the request already pays to these details' USING ERRCODE = '23514'; END IF;
  IF r.payment_method IN ('TRANSFER','TELEBIRR') THEN PERFORM assert_destination_route(r.payment_method, detail_destination_type(k)); END IF;
  s := destination_state(r);
  -- DM11: an authorized payment is debited. Its destination changes only if the one it has cannot be used.
  IF st = 'AUTHENTICATED' AND s NOT IN ('DEACTIVATED','OUTDATED','CONFIRMED') THEN
    RAISE EXCEPTION 'the payment details on this payment are still in use; to correct them, enter the right ones on the payee first' USING ERRCODE = '23514';
  END IF;
  v := r.version + 1;
  INSERT INTO adjustment_history (request_id, entity_type, entity_id, field, old_value, new_value, reason, actor_id, actor_role, workflow_stage, request_version, correlation_id)
  VALUES (r.id, 'REQUEST', r.id, fld, old_id::text, p_detail::text, why, app_user_id(), role_name, 'SUBMISSION', v, corr);
  PERFORM set_config('app.wf', 'on', true);
  UPDATE payment_requests SET supplier_bank_detail_id = CASE WHEN payee_type = 'SUPPLIER' THEN p_detail END, person_payment_detail_id = CASE WHEN payee_type = 'PERSON' THEN p_detail END,
         workflow_state = CASE WHEN st IN ('RESERVED','VERIFIED') THEN 'RESERVED'::payment_request_status ELSE workflow_state END,
         verified_by = CASE WHEN st IN ('RESERVED','VERIFIED') THEN NULL ELSE verified_by END, verified_at = CASE WHEN st IN ('RESERVED','VERIFIED') THEN NULL ELSE verified_at END,
         destination_review = CASE WHEN st = 'AUTHENTICATED' THEN 'REVERIFY' ELSE destination_review END,
         schedule_error = CASE WHEN st = 'SCHEDULED' THEN NULL ELSE schedule_error END, schedule_error_at = CASE WHEN st = 'SCHEDULED' THEN NULL ELSE schedule_error_at END
   WHERE id = p_request RETURNING version INTO v;
  PERFORM set_config('app.wf', 'off', true);
  PERFORM wf_log(p_request, v, 'SUBMISSION', 'ADJUST', role_name, 'payment destination changed: ' || why, corr);
  IF st = 'VERIFIED' THEN PERFORM wf_log(p_request, v, 'SUBMISSION', 'INVALIDATE', role_name, 'payment destination changed: restart at verification', corr); END IF;
  SELECT * INTO r FROM payment_requests WHERE id = p_request;
  PERFORM treasury_audit(r.debtor_company_id, CASE st WHEN 'AUTHENTICATED' THEN 'PAYMENT_DESTINATION_REPLACED' WHEN 'SCHEDULED' THEN 'SCHEDULED_DESTINATION_CHANGED' ELSE 'REQUEST_RETURNED_FOR_DESTINATION_REVIEW' END, 'PAYMENT_REQUEST', p_request,
    jsonb_build_object('previous_detail', old_id, 'new_detail', p_detail, 'destination', jsonb_build_array(old_label, request_detail_label(r)), 'destination_type', r.destination_type, 'state', st, 'previous_was', s, 'reason', why));
  PERFORM wf_notify(p_request, CASE st WHEN 'SCHEDULED' THEN 'REQUEST_ADJUSTED' ELSE 'REQUEST_RESTARTED' END, jsonb_build_object('reason', 'Payment destination changed: ' || why));
  RETURN v;
END $$;

-- DM2: the details on it are no longer current, and a Finance Manager confirms them. It is this request's verification; the authorization follows. Never deactivated ones.
CREATE FUNCTION wf_confirm_destination(p_request uuid, p_expected_version integer) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r payment_requests; st text; s text; role_name text; v int; corr uuid := gen_random_uuid(); cur uuid;
BEGIN
  role_name := wf_assert_actor(p_request, 'VERIFICATION');
  r := wf_lock(p_request, p_expected_version); st := r.workflow_state;
  IF st NOT IN ('RESERVED','VERIFIED','AUTHENTICATED') THEN RAISE EXCEPTION 'only a reserved, verified or authorized request has details to confirm' USING ERRCODE = '42501'; END IF;
  IF st = 'AUTHENTICATED' AND (r.cheque_no IS NOT NULL OR r.bank_reference IS NOT NULL OR r.bank_processed_at IS NOT NULL) THEN RAISE EXCEPTION 'this payment was already sent' USING ERRCODE = '42501'; END IF;
  PERFORM assert_destination_independent(r, 'verify');
  PERFORM 1 FROM supplier_bank_details WHERE id = r.supplier_bank_detail_id FOR SHARE;
  PERFORM 1 FROM person_payment_details WHERE id = r.person_payment_detail_id FOR SHARE;
  s := destination_state(r);
  IF s = 'DEACTIVATED' THEN RAISE EXCEPTION 'deactivated details cannot be confirmed; the current details must be chosen' USING ERRCODE = '23514'; END IF;
  IF s <> 'OUTDATED' THEN RAISE EXCEPTION 'there is nothing to confirm: the payment details on this request are current, or were confirmed' USING ERRCODE = '23514'; END IF;
  cur := COALESCE(destination_current(r), request_detail_id(r));
  PERFORM set_config('app.wf', 'on', true);
  UPDATE payment_requests SET destination_confirmed_against = cur, destination_review = CASE WHEN st = 'AUTHENTICATED' THEN 'REAUTHORIZE' ELSE destination_review END,
         verified_by = CASE WHEN st = 'VERIFIED' THEN app_user_id() ELSE verified_by END, verified_at = CASE WHEN st = 'VERIFIED' THEN clock_timestamp() ELSE verified_at END
   WHERE id = p_request RETURNING version INTO v;
  PERFORM set_config('app.wf', 'off', true);
  IF st = 'RESERVED' THEN
    PERFORM assert_submittable(p_request);
    v := wf_move(p_request, 'VERIFIED', app_user_id(), NULL);
  END IF;
  PERFORM wf_log(p_request, v, 'VERIFICATION', 'VERIFY', role_name, 'payment details that are no longer current confirmed', corr);
  PERFORM treasury_audit(r.debtor_company_id, 'PAYMENT_DESTINATION_CONFIRMED', 'PAYMENT_REQUEST', p_request, jsonb_build_object('detail', request_detail_id(r), 'destination', request_detail_label(r), 'current_detail', cur, 'state', st));
  PERFORM wf_notify(p_request, 'REQUEST_VERIFIED');
  RETURN v;
END $$;

-- As before, with DM12.
CREATE OR REPLACE FUNCTION wf_verify(p_request uuid, p_expected_version integer) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r payment_requests; v int; role_name text; corr uuid := gen_random_uuid();
BEGIN
  role_name := wf_assert_actor(p_request, 'VERIFICATION');
  r := wf_lock(p_request, p_expected_version);
  IF r.workflow_state <> 'RESERVED' THEN RAISE EXCEPTION 'the request is not waiting for verification' USING ERRCODE = '42501'; END IF;
  PERFORM assert_destination_independent(r, 'verify');
  PERFORM assert_submittable(p_request);
  v := wf_move(p_request, 'VERIFIED', app_user_id(), NULL);
  PERFORM wf_log(p_request, v, 'VERIFICATION', 'VERIFY', role_name, NULL, corr);
  PERFORM wf_notify(p_request, 'REQUEST_VERIFIED');
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION wf_authorize(p_request uuid, p_expected_version integer) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r payment_requests; v int; role_name text; corr uuid := gen_random_uuid();
BEGIN
  role_name := wf_assert_actor(p_request, 'AUTHORIZATION');
  r := wf_lock(p_request, p_expected_version);
  IF r.workflow_state <> 'VERIFIED' THEN RAISE EXCEPTION 'the request is not waiting for authentication' USING ERRCODE = '42501'; END IF;
  PERFORM assert_destination_independent(r, 'authorize');
  PERFORM assert_submittable(p_request);
  v := wf_move(p_request, 'AUTHENTICATED', NULL, app_user_id());
  PERFORM wf_log(p_request, v, 'AUTHORIZATION', 'AUTHORIZE', role_name, NULL, corr);
  PERFORM treasury_audit(r.debtor_company_id, 'PAYMENT_AUTHENTICATED', 'PAYMENT_REQUEST', p_request,
                         jsonb_build_object('method', r.payment_method, 'amount', r.total_amount, 'account', r.debit_account_id));
  PERFORM wf_notify(p_request, 'REQUEST_AUTHORIZED');
  RETURN v;
END $$;

-- The hold of an authorized payment, for every payee. The debit, the reservation and the balance log are not touched by any of these.
CREATE OR REPLACE FUNCTION wf_reverify_destination(p_request uuid, p_expected_version integer) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r payment_requests; role_name text; v int; corr uuid := gen_random_uuid();
BEGIN
  role_name := wf_assert_actor(p_request, 'VERIFICATION');
  r := wf_lock(p_request, p_expected_version);
  IF r.workflow_state <> 'AUTHENTICATED' OR r.destination_review IS DISTINCT FROM 'REVERIFY' THEN
    RAISE EXCEPTION 'no new payment details are waiting for verification on this payment' USING ERRCODE = '42501';
  END IF;
  PERFORM assert_destination_independent(r, 'verify');
  PERFORM assert_request_destination(r);
  PERFORM set_config('app.wf', 'on', true);
  UPDATE payment_requests SET destination_review = 'REAUTHORIZE' WHERE id = p_request RETURNING version INTO v;
  PERFORM set_config('app.wf', 'off', true);
  PERFORM wf_log(p_request, v, 'VERIFICATION', 'VERIFY', role_name, 'new payment details verified', corr);
  PERFORM treasury_audit(r.debtor_company_id, 'PAYMENT_DESTINATION_REVERIFIED', 'PAYMENT_REQUEST', p_request, jsonb_build_object('detail', request_detail_id(r), 'destination', request_detail_label(r)));
  PERFORM wf_notify(p_request, 'REQUEST_VERIFIED');
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION wf_reauthorize_destination(p_request uuid, p_expected_version integer) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r payment_requests; role_name text; v int; corr uuid := gen_random_uuid();
BEGIN
  role_name := wf_assert_actor(p_request, 'AUTHORIZATION');   -- an Owner who took no part in its verification
  r := wf_lock(p_request, p_expected_version);
  IF r.workflow_state <> 'AUTHENTICATED' OR r.destination_review IS DISTINCT FROM 'REAUTHORIZE' THEN
    RAISE EXCEPTION 'no verified payment details are waiting for authorization on this payment' USING ERRCODE = '42501';
  END IF;
  PERFORM assert_destination_independent(r, 'authorize');
  PERFORM assert_request_destination(r);
  PERFORM set_config('app.wf', 'on', true);
  UPDATE payment_requests SET destination_review = NULL WHERE id = p_request RETURNING version INTO v;
  PERFORM set_config('app.wf', 'off', true);
  PERFORM wf_log(p_request, v, 'AUTHORIZATION', 'AUTHORIZE', role_name, 'payment details authorized again', corr);
  PERFORM treasury_audit(r.debtor_company_id, 'PAYMENT_DESTINATION_REAUTHORIZED', 'PAYMENT_REQUEST', p_request, jsonb_build_object('detail', request_detail_id(r), 'destination', request_detail_label(r)));
  -- The same people as a normal authorization (Treasury and the creator), with wording that says the debit was already made.
  PERFORM wf_notify(p_request, 'REQUEST_AUTHORIZED', jsonb_build_object('destination_changed', true, 'reason', 'The payment details were verified and authorized again; the payment can be sent to them'));
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION payment_request_paid_ends_review() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM treasury_audit(NEW.debtor_company_id, 'PAYMENT_DESTINATION_REVIEW_ENDED', 'PAYMENT_REQUEST', NEW.id,
    jsonb_build_object('review', OLD.destination_review, 'detail', request_detail_id(NEW), 'reason', 'marked paid by reconciliation'));
  NEW.destination_review := NULL;
  RETURN NEW;
END $$;

REVOKE EXECUTE ON FUNCTION detail_label(text, text, text, text, text), destination_in_use(destination_type, text, uuid, uuid), supplier_detail_shared(uuid), person_detail_shared(uuid), supplier_change_recipients(uuid),
  supplier_destination_entered(), person_destination_entered(), supplier_destination_add(uuid, text, text, text, text, text, text, text, text), person_destination_add(uuid, text, text, text, text, text, text, text, text),
  payment_request_first_sent(), payment_request_sent_kept(), payment_request_matched(), assert_never_sent(payment_requests), payment_request_confirmation_ends(), destination_current(payment_requests), destination_state(payment_requests), request_destination_state(uuid), request_supplier_changed(uuid), request_detail_id(payment_requests), request_detail_label(payment_requests),
  assert_request_destination(payment_requests), destination_choosers(payment_requests), destination_enterers(payment_requests), destination_bars(payment_requests, uuid), assert_destination_independent(payment_requests, text), wf_change_destination(uuid, integer, uuid, text), wf_confirm_destination(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION supplier_detail_shared(uuid), person_detail_shared(uuid), supplier_destination_add(uuid, text, text, text, text, text, text, text, text), person_destination_add(uuid, text, text, text, text, text, text, text, text),
  request_destination_state(uuid), request_supplier_changed(uuid), wf_change_destination(uuid, integer, uuid, text), wf_confirm_destination(uuid, integer) TO abig_app;
