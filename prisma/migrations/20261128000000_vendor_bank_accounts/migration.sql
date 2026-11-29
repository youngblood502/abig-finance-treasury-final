-- ABIG-PMS Phase 3: vendor bank accounts (decisions of 28 November 2026, inspection report items 1 to 11).
--
--   1. A supplier or a person may have several bank accounts. Each account has a stable identity (supplier_bank_accounts / person_payment_accounts) shared by
--      every version of it; one version of each account is current. Telebirr details keep one current version for each payee and kind, as before.
--   2. A bank is chosen from the registry (banks); its English and Amharic names are kept on each version, so history does not change if the registry does.
--   3. A new account needs its account holder. Versions recorded before this change keep no holder ("not recorded"); letters do not print it.
--   4. A correction is a new version of the same account. Deactivation and reactivation apply to the whole account (every version of it).
--   5. The maintenance permissions are those of today; people's accounts get the deactivation and reactivation suppliers' have.
--   6. Any signed-in user of the application may see full bank account numbers of suppliers and people. Nothing without signing in.
--   7. The same number twice among a vendor's active accounts is refused by the application (the numbers are encrypted, so only it can compare them),
--      under the payee's lock, which bank_account_lock takes. Warnings across payees stay as they are.
--   8. Whether a request's details are current is decided for the request's own ACCOUNT: a second account does not make a request on the first outdated;
--      a correction or a deactivation of that account does, with the request-level hold and review of today.
--   9. Supplier account additions, corrections, deactivations and reactivations notify the linked companies' Finance Managers, as today's notices do.
--  10. Bank accounts only: Telebirr details and one-time payees are unchanged.  11. Supplier accounts stay ETB.
--
-- Existing data: until now a payee had one bank account (and one of each Telebirr kind), versioned. So every existing version of a payee's kind belongs to one
-- account. No version, status, link or request changes; nothing is deleted.

DO $$
BEGIN
  IF to_regprocedure('public.letter_wording_scale_limit(jsonb)') IS NULL THEN RAISE EXCEPTION '20261127000200_letter_wording_scales has not been applied; stopping before anything is changed'; END IF;
  IF to_regclass('public.supplier_bank_accounts') IS NOT NULL THEN RAISE EXCEPTION 'part of this migration is already there; stopping before anything is changed'; END IF;
END $$;

-- Nothing is written to these tables while this runs.
LOCK TABLE supplier_bank_details, person_payment_details, payment_requests IN SHARE ROW EXCLUSIVE MODE;

-- Preflight: the grouping below relies on one current version for each payee and kind (Phase 2's rule) and on every request pointing at its own payee's
-- details. If the data says otherwise, nothing is changed and the rows are named.
DO $$
DECLARE bad text;
BEGIN
  SELECT string_agg(x, '; ') INTO bad FROM (
    SELECT 'supplier ' || supplier_id || ' has ' || count(*) || ' current ' || kind || ' details' AS x FROM supplier_bank_details WHERE is_current GROUP BY supplier_id, kind HAVING count(*) > 1
    UNION ALL SELECT 'person ' || person_id || ' has ' || count(*) || ' current ' || kind || ' details' FROM person_payment_details WHERE is_current GROUP BY person_id, kind HAVING count(*) > 1
    UNION ALL SELECT 'request ' || r.id || ' pays to another supplier''s details' FROM payment_requests r JOIN supplier_bank_details d ON d.id = r.supplier_bank_detail_id WHERE d.supplier_id IS DISTINCT FROM r.supplier_id
    UNION ALL SELECT 'request ' || r.id || ' pays to another person''s details' FROM payment_requests r JOIN person_payment_details d ON d.id = r.person_payment_detail_id WHERE d.person_id IS DISTINCT FROM r.person_payee_id) y;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'STOP, nothing was changed: %', bad; END IF;
END $$;

-- ---------- 1. Accounts ----------
CREATE TABLE supplier_bank_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES suppliers(id),
  kind text NOT NULL CHECK (kind IN ('BANK','TELEBIRR_SHORT_CODE','TELEBIRR_MOBILE')),
  created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (id, supplier_id, kind)
);
CREATE TABLE person_payment_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id uuid NOT NULL REFERENCES person_payees(id),
  kind text NOT NULL CHECK (kind IN ('BANK','TELEBIRR','TELEBIRR_SHORT_CODE')),
  created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (id, person_id, kind)
);
CREATE INDEX supplier_bank_accounts_supplier_idx ON supplier_bank_accounts (supplier_id);
CREATE INDEX person_payment_accounts_person_idx ON person_payment_accounts (person_id);
ALTER TABLE supplier_bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE person_payment_accounts ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER supplier_bank_accounts_no_delete BEFORE UPDATE OR DELETE ON supplier_bank_accounts FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER person_payment_accounts_no_delete BEFORE UPDATE OR DELETE ON person_payment_accounts FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER supplier_bank_accounts_no_truncate BEFORE TRUNCATE ON supplier_bank_accounts EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER person_payment_accounts_no_truncate BEFORE TRUNCATE ON person_payment_accounts EXECUTE FUNCTION forbid_mutation();

-- The new columns of a version.
ALTER TABLE supplier_bank_details ADD COLUMN account_id uuid, ADD COLUMN account_holder text, ADD COLUMN bank_id uuid REFERENCES banks(id), ADD COLUMN bank_name_am text;
ALTER TABLE person_payment_details ADD COLUMN account_id uuid, ADD COLUMN account_holder text, ADD COLUMN bank_id uuid REFERENCES banks(id), ADD COLUMN bank_name_am text,
  ADD COLUMN is_active boolean NOT NULL DEFAULT true, ADD COLUMN deactivated_at timestamptz, ADD COLUMN deactivated_by uuid REFERENCES users(id), ADD COLUMN deactivation_reason text;

-- One account for each payee and kind that has versions (the one bank account a payee could have until now), created by whoever entered its first version.
INSERT INTO supplier_bank_accounts (supplier_id, kind, created_by, created_at)
  SELECT DISTINCT ON (supplier_id, kind) supplier_id, kind, created_by, created_at FROM supplier_bank_details ORDER BY supplier_id, kind, version;
INSERT INTO person_payment_accounts (person_id, kind, created_by, created_at)
  SELECT DISTINCT ON (person_id, kind) person_id, kind, created_by, created_at FROM person_payment_details ORDER BY person_id, kind, version;
-- The backfill writes only account_id; the guards refuse any other change.
ALTER TABLE supplier_bank_details DISABLE TRIGGER supplier_bank_details_guard;
ALTER TABLE person_payment_details DISABLE TRIGGER person_payment_details_guard;
UPDATE supplier_bank_details d SET account_id = a.id FROM supplier_bank_accounts a WHERE a.supplier_id = d.supplier_id AND a.kind = d.kind;
UPDATE person_payment_details d SET account_id = a.id FROM person_payment_accounts a WHERE a.person_id = d.person_id AND a.kind = d.kind;
ALTER TABLE supplier_bank_details ENABLE TRIGGER supplier_bank_details_guard;
ALTER TABLE person_payment_details ENABLE TRIGGER person_payment_details_guard;

ALTER TABLE supplier_bank_details ALTER COLUMN account_id SET NOT NULL,
  -- A version belongs to an account of the same supplier and kind.
  ADD CONSTRAINT supplier_bank_details_account_fk FOREIGN KEY (account_id, supplier_id, kind) REFERENCES supplier_bank_accounts (id, supplier_id, kind),
  ADD CONSTRAINT supplier_bank_details_holder_chk CHECK (account_holder IS NULL OR (kind = 'BANK' AND account_holder = btrim(account_holder) AND length(account_holder) BETWEEN 2 AND 200)),
  ADD CONSTRAINT supplier_bank_details_bank_am_chk CHECK (bank_name_am IS NULL OR (kind = 'BANK' AND bank_name_am = btrim(bank_name_am) AND bank_name_am <> '')),
  ADD CONSTRAINT supplier_bank_details_bank_id_chk CHECK (bank_id IS NULL OR kind = 'BANK');
ALTER TABLE person_payment_details ALTER COLUMN account_id SET NOT NULL,
  ADD CONSTRAINT person_payment_details_account_fk FOREIGN KEY (account_id, person_id, kind) REFERENCES person_payment_accounts (id, person_id, kind),
  ADD CONSTRAINT person_payment_details_holder_chk CHECK (account_holder IS NULL OR (kind = 'BANK' AND account_holder = btrim(account_holder) AND length(account_holder) BETWEEN 2 AND 200)),
  ADD CONSTRAINT person_payment_details_bank_am_chk CHECK (bank_name_am IS NULL OR (kind = 'BANK' AND bank_name_am = btrim(bank_name_am) AND bank_name_am <> '')),
  ADD CONSTRAINT person_payment_details_bank_id_chk CHECK (bank_id IS NULL OR kind = 'BANK'),
  ADD CONSTRAINT person_payment_details_active_chk CHECK ((is_active AND deactivated_at IS NULL AND deactivated_by IS NULL AND deactivation_reason IS NULL)
                                                       OR (NOT is_active AND deactivated_at IS NOT NULL AND deactivated_by IS NOT NULL AND length(btrim(coalesce(deactivation_reason, ''))) >= 3));
CREATE INDEX supplier_bank_details_account_idx ON supplier_bank_details (account_id);
CREATE INDEX person_payment_details_account_idx ON person_payment_details (account_id);

-- One current version for each account; Telebirr: one current for each payee and kind, as before.
DROP INDEX supplier_detail_one_current;
DROP INDEX person_detail_one_current;
CREATE UNIQUE INDEX supplier_detail_one_current_per_account ON supplier_bank_details (account_id) WHERE is_current;
CREATE UNIQUE INDEX person_detail_one_current_per_account ON person_payment_details (account_id) WHERE is_current;
CREATE UNIQUE INDEX supplier_detail_one_current_telebirr ON supplier_bank_details (supplier_id, kind) WHERE is_current AND kind <> 'BANK';
CREATE UNIQUE INDEX person_detail_one_current_telebirr ON person_payment_details (person_id, kind) WHERE is_current AND kind <> 'BANK';

GRANT SELECT (account_id, account_holder, bank_id, bank_name_am) ON supplier_bank_details TO abig_app;
GRANT SELECT (account_id, account_holder, bank_id, bank_name_am, is_active, deactivated_at, deactivated_by, deactivation_reason) ON person_payment_details TO abig_app;

-- People's account status history, as suppliers' (supplier_bank_detail_status_events).
CREATE TABLE person_payment_detail_status_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  detail_id uuid NOT NULL REFERENCES person_payment_details(id),
  person_id uuid NOT NULL REFERENCES person_payees(id),
  account_id uuid NOT NULL REFERENCES person_payment_accounts(id),
  action text NOT NULL CHECK (action IN ('DEACTIVATED','REACTIVATED')),
  reason text NOT NULL CHECK (length(btrim(reason)) >= 3),
  open_requests jsonb NOT NULL DEFAULT '{}',
  actor_id uuid NOT NULL REFERENCES users(id),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX person_payment_detail_status_events_person_idx ON person_payment_detail_status_events (person_id, occurred_at);
ALTER TABLE person_payment_detail_status_events ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER person_payment_detail_status_events_no_change BEFORE UPDATE OR DELETE ON person_payment_detail_status_events FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER person_payment_detail_status_events_no_truncate BEFORE TRUNCATE ON person_payment_detail_status_events EXECUTE FUNCTION forbid_mutation();
ALTER TABLE supplier_bank_detail_status_events ADD COLUMN account_id uuid REFERENCES supplier_bank_accounts(id);

-- ---------- 2. The guards: a new version belongs to an account ----------
-- An insert names its account (a correction) or not. Without one: a Telebirr kind takes the payee's account of that kind (created the first time); a bank
-- version replaces the payee's only active bank account, or starts one when there is none (what entering bank details did until now); with several, the
-- account must be named. A version of an inactive account is refused: reactivate it first.
CREATE OR REPLACE FUNCTION bank_detail_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE cur supplier_bank_details; n int; acc uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- One at a time for each supplier; whoever relies on the version before holds it FOR SHARE, so they have finished or they will see it is no longer current.
    PERFORM pg_advisory_xact_lock(hashtextextended('supplier-destination:' || NEW.supplier_id::text, 0));
    NEW.version := COALESCE((SELECT max(version) FROM supplier_bank_details WHERE supplier_id = NEW.supplier_id), 0) + 1;
    NEW.status := NULL; NEW.verified_by := NULL; NEW.verified_at := NULL; NEW.rejection_reason := NULL;
    NEW.is_active := true; NEW.deactivated_at := NULL; NEW.deactivated_by := NULL; NEW.deactivation_reason := NULL;
    IF NEW.account_id IS NULL THEN
      IF NEW.kind = 'BANK' THEN
        SELECT count(*), min(account_id::text)::uuid INTO n, acc FROM supplier_bank_details WHERE supplier_id = NEW.supplier_id AND kind = 'BANK' AND is_current AND is_active;
        IF n > 1 THEN RAISE EXCEPTION 'this supplier has several bank accounts: choose the one these details correct' USING ERRCODE = '23514'; END IF;
      ELSE
        SELECT account_id INTO acc FROM supplier_bank_details WHERE supplier_id = NEW.supplier_id AND kind = NEW.kind ORDER BY is_current DESC, version DESC LIMIT 1;
      END IF;
      IF acc IS NULL THEN INSERT INTO supplier_bank_accounts (supplier_id, kind, created_by) VALUES (NEW.supplier_id, NEW.kind, NEW.created_by) RETURNING id INTO acc; END IF;
      NEW.account_id := acc;
    END IF;
    SELECT * INTO cur FROM supplier_bank_details WHERE account_id = NEW.account_id AND is_current FOR UPDATE;
    IF FOUND THEN
      IF NEW.kind = 'BANK' AND NOT cur.is_active THEN RAISE EXCEPTION 'this bank account is inactive: reactivate it before correcting it' USING ERRCODE = '23514'; END IF;
      IF cur.is_active AND NEW.kind <> 'BANK' AND cur.telebirr_short_code IS NOT DISTINCT FROM NEW.telebirr_short_code AND cur.telebirr_mobile IS NOT DISTINCT FROM NEW.telebirr_mobile THEN
        RAISE EXCEPTION 'these are already the supplier''s current details' USING ERRCODE = '23514';
      END IF;
      PERFORM set_config('app.destination_current', 'on', true);
      UPDATE supplier_bank_details SET is_current = false WHERE id = cur.id;
      PERFORM set_config('app.destination_current', 'off', true);
    ELSIF NEW.kind = 'BANK' AND EXISTS (SELECT 1 FROM supplier_bank_details WHERE account_id = NEW.account_id AND NOT is_active) THEN
      RAISE EXCEPTION 'this bank account is inactive: reactivate it before correcting it' USING ERRCODE = '23514';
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
DECLARE cur person_payment_details; n int; acc uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('person-destination:' || NEW.person_id::text, 0));
    NEW.version := COALESCE((SELECT max(version) FROM person_payment_details WHERE person_id = NEW.person_id), 0) + 1;
    NEW.status := NULL; NEW.verified_by := NULL; NEW.verified_at := NULL; NEW.rejection_reason := NULL;
    NEW.is_active := true; NEW.deactivated_at := NULL; NEW.deactivated_by := NULL; NEW.deactivation_reason := NULL;
    IF NEW.account_id IS NULL THEN
      IF NEW.kind = 'BANK' THEN
        SELECT count(*), min(account_id::text)::uuid INTO n, acc FROM person_payment_details WHERE person_id = NEW.person_id AND kind = 'BANK' AND is_current AND is_active;
        IF n > 1 THEN RAISE EXCEPTION 'this person has several bank accounts: choose the one these details correct' USING ERRCODE = '23514'; END IF;
      ELSE
        SELECT account_id INTO acc FROM person_payment_details WHERE person_id = NEW.person_id AND kind = NEW.kind ORDER BY is_current DESC, version DESC LIMIT 1;
      END IF;
      IF acc IS NULL THEN INSERT INTO person_payment_accounts (person_id, kind, created_by) VALUES (NEW.person_id, NEW.kind, NEW.created_by) RETURNING id INTO acc; END IF;
      NEW.account_id := acc;
    END IF;
    SELECT * INTO cur FROM person_payment_details WHERE account_id = NEW.account_id AND is_current FOR UPDATE;
    IF FOUND THEN
      IF NEW.kind = 'BANK' AND NOT cur.is_active THEN RAISE EXCEPTION 'this bank account is inactive: reactivate it before correcting it' USING ERRCODE = '23514'; END IF;
      IF NEW.kind <> 'BANK' AND cur.telebirr_short_code IS NOT DISTINCT FROM NEW.telebirr_short_code AND cur.telebirr_phone IS NOT DISTINCT FROM NEW.telebirr_phone THEN
        RAISE EXCEPTION 'these are already this person''s current details' USING ERRCODE = '23514';
      END IF;
      PERFORM set_config('app.destination_current', 'on', true);
      UPDATE person_payment_details SET is_current = false WHERE id = cur.id;
      PERFORM set_config('app.destination_current', 'off', true);
    ELSIF NEW.kind = 'BANK' AND EXISTS (SELECT 1 FROM person_payment_details WHERE account_id = NEW.account_id AND NOT is_active) THEN
      RAISE EXCEPTION 'this bank account is inactive: reactivate it before correcting it' USING ERRCODE = '23514';
    END IF;
    NEW.is_current := true; NEW.replaces_id := cur.id;
    RETURN NEW;
  END IF;
  IF current_setting('app.bank_status', true) = 'on' THEN
    IF (to_jsonb(NEW) - 'is_active' - 'deactivated_at' - 'deactivated_by' - 'deactivation_reason' - 'is_current') IS DISTINCT FROM
       (to_jsonb(OLD) - 'is_active' - 'deactivated_at' - 'deactivated_by' - 'deactivation_reason' - 'is_current')
       OR (NEW.is_current AND NOT OLD.is_current AND NOT (NEW.is_active AND NOT OLD.is_active)) OR (OLD.is_current AND NOT NEW.is_current) THEN
      RAISE EXCEPTION 'only the active status of payment details changes here' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF current_setting('app.destination_current', true) = 'on' AND pg_trigger_depth() > 1 AND OLD.is_current AND NOT NEW.is_current AND (to_jsonb(NEW) - 'is_current') = (to_jsonb(OLD) - 'is_current') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'payment details cannot be edited; add a new version' USING ERRCODE = '42501';
END $$;

-- The audit of an entry: as before, with the account, the holder and the Amharic bank name. Suppliers' Finance Managers are told, as before.
CREATE OR REPLACE FUNCTION supplier_destination_entered() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o supplier_bank_details; shared boolean;
BEGIN
  IF app_user_id() IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO o FROM supplier_bank_details WHERE id = NEW.replaces_id;
  shared := destination_in_use(detail_destination_type(NEW.kind), COALESCE(NEW.telebirr_short_code, NEW.telebirr_mobile), NEW.supplier_id, NULL);
  PERFORM treasury_audit(NULL, 'SUPPLIER_DESTINATION_CHANGED', 'SUPPLIER', NEW.supplier_id, jsonb_build_object('kind', NEW.kind, 'account', NEW.account_id, 'new_account', o.id IS NULL,
    'detail', NEW.id, 'version', NEW.version, 'previous_detail', o.id, 'previous_version', o.version,
    'bank', jsonb_build_array(o.bank_name, NEW.bank_name), 'bank_am', jsonb_build_array(o.bank_name_am, NEW.bank_name_am), 'holder', jsonb_build_array(o.account_holder, NEW.account_holder),
    'last4', jsonb_build_array(o.account_last4, NEW.account_last4), 'full_number', jsonb_build_array(o.account_number_enc IS NOT NULL, NEW.account_number_enc IS NOT NULL),
    'branch_en', jsonb_build_array(o.branch_name_en, NEW.branch_name_en), 'branch_am', jsonb_build_array(o.branch_name_am, NEW.branch_name_am),
    'short_code', jsonb_build_array(o.telebirr_short_code, NEW.telebirr_short_code), 'mobile', jsonb_build_array(o.telebirr_mobile, NEW.telebirr_mobile), 'already_in_use', shared));
  INSERT INTO notification_outbox (event_type, payload)
  SELECT 'SUPPLIER_DESTINATION_CHANGED', jsonb_build_object('supplier_id', s.id, 'supplier_name', s.legal_name, 'detail_id', NEW.id, 'account_id', NEW.account_id, 'version', NEW.version, 'kind', NEW.kind,
         'first', o.id IS NULL, 'path', '/suppliers', 'recipients', supplier_change_recipients(s.id))
    FROM suppliers s WHERE s.id = NEW.supplier_id;
  RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION person_destination_entered() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o person_payment_details; shared boolean;
BEGIN
  IF app_user_id() IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO o FROM person_payment_details WHERE id = NEW.replaces_id;
  shared := destination_in_use(detail_destination_type(NEW.kind), COALESCE(NEW.telebirr_short_code, NEW.telebirr_phone), NULL, NEW.person_id);
  PERFORM treasury_audit((SELECT company_id FROM person_payees WHERE id = NEW.person_id), 'PERSON_DESTINATION_CHANGED', 'PERSON_PAYEE', NEW.person_id,
    jsonb_build_object('kind', NEW.kind, 'account', NEW.account_id, 'new_account', o.id IS NULL, 'detail', NEW.id, 'version', NEW.version, 'previous_detail', o.id, 'previous_version', o.version,
    'bank', jsonb_build_array(o.bank_name, NEW.bank_name), 'bank_am', jsonb_build_array(o.bank_name_am, NEW.bank_name_am), 'holder', jsonb_build_array(o.account_holder, NEW.account_holder),
    'last4', jsonb_build_array(o.account_last4, NEW.account_last4), 'full_number', jsonb_build_array(o.account_number_enc IS NOT NULL, NEW.account_number_enc IS NOT NULL),
    'branch_en', jsonb_build_array(o.branch_name_en, NEW.branch_name_en), 'branch_am', jsonb_build_array(o.branch_name_am, NEW.branch_name_am),
    'short_code', jsonb_build_array(o.telebirr_short_code, NEW.telebirr_short_code), 'mobile', jsonb_build_array(o.telebirr_phone, NEW.telebirr_phone), 'already_in_use', shared));
  RETURN NULL;
END $$;

-- ---------- 3. Bank accounts: add, correct, deactivate, reactivate ----------
-- The bank, from the registry: its English and Amharic names, both required.
CREATE FUNCTION bank_account_bank(p_bank uuid) RETURNS banks LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE b banks;
BEGIN
  SELECT * INTO b FROM banks WHERE id = p_bank;
  IF NOT FOUND OR NOT b.is_active THEN RAISE EXCEPTION 'choose the bank from the list' USING ERRCODE = '23514'; END IF;
  IF btrim(coalesce(b.name_am, '')) = '' THEN RAISE EXCEPTION 'the bank % has no Amharic name; an administrator records it first', b.name USING ERRCODE = '23514'; END IF;
  RETURN b;
END $$;
CREATE FUNCTION bank_account_holder(p_holder text) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $$
DECLARE h text := regexp_replace(btrim(coalesce(p_holder, '')), '\s+', ' ', 'g');
BEGIN
  IF length(h) < 2 OR length(h) > 200 THEN RAISE EXCEPTION 'enter the account holder''s name, as the bank has it' USING ERRCODE = '23514'; END IF;
  RETURN h;
END $$;
-- The account a request or a screen names, if it is this payee's bank account.
CREATE FUNCTION supplier_bank_account_of(p_account uuid) RETURNS supplier_bank_accounts LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a supplier_bank_accounts;
BEGIN
  SELECT * INTO a FROM supplier_bank_accounts WHERE id = p_account AND kind = 'BANK';
  IF NOT FOUND THEN RAISE EXCEPTION 'bank account not found' USING ERRCODE = 'P0002'; END IF;
  RETURN a;
END $$;
CREATE FUNCTION person_bank_account_of(p_account uuid) RETURNS person_payment_accounts LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a person_payment_accounts;
BEGIN
  SELECT * INTO a FROM person_payment_accounts WHERE id = p_account AND kind = 'BANK' AND person_id IN (SELECT id FROM person_payees WHERE company_id IN (SELECT app_readable_companies()));
  IF NOT FOUND THEN RAISE EXCEPTION 'bank account not found' USING ERRCODE = 'P0002'; END IF;
  RETURN a;
END $$;

-- The payee's lock, taken before the application compares a new number with the payee's other active accounts (decision 7), so that two entries at once
-- are compared one after the other. The same lock as the guards'.
CREATE FUNCTION bank_account_lock(p_payee_type text, p_payee uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF app_user_id() IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501'; END IF;
  IF p_payee_type = 'SUPPLIER' THEN PERFORM pg_advisory_xact_lock(hashtextextended('supplier-destination:' || p_payee::text, 0));
  ELSIF p_payee_type = 'PERSON' THEN PERFORM pg_advisory_xact_lock(hashtextextended('person-destination:' || p_payee::text, 0));
  ELSE RAISE EXCEPTION 'a supplier or a person' USING ERRCODE = '22023'; END IF;
END $$;

-- Suppliers: entered by whoever may enter supplier bank details today (an Inputter anywhere: supplier_destination_add).
CREATE FUNCTION supplier_bank_account_add(p_supplier uuid, p_bank uuid, p_branch_en text, p_branch_am text, p_holder text, p_last4 text, p_enc text) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE b banks; h text; acc uuid; v_id uuid;
BEGIN
  IF app_user_id() IS NULL OR NOT app_has_role_anywhere('INPUTTER') THEN RAISE EXCEPTION 'you may not enter bank details' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM suppliers WHERE id = p_supplier) THEN RAISE EXCEPTION 'supplier not found' USING ERRCODE = 'P0002'; END IF;
  b := bank_account_bank(p_bank); h := bank_account_holder(p_holder);
  IF coalesce(p_last4, '') !~ '^[0-9]{4}$' OR btrim(coalesce(p_enc, '')) = '' THEN RAISE EXCEPTION 'enter the full account number' USING ERRCODE = '23514'; END IF;
  PERFORM assert_branch(p_branch_en, p_branch_am);
  PERFORM pg_advisory_xact_lock(hashtextextended('supplier-destination:' || p_supplier::text, 0));
  INSERT INTO supplier_bank_accounts (supplier_id, kind, created_by) VALUES (p_supplier, 'BANK', app_user_id()) RETURNING id INTO acc;
  INSERT INTO supplier_bank_details (supplier_id, kind, account_id, bank_id, bank_name, bank_name_am, account_holder, account_last4, account_number_enc, branch_name_en, branch_name_am, created_by)
  VALUES (p_supplier, 'BANK', acc, b.id, b.name, btrim(b.name_am), h, p_last4, p_enc, clean_label(p_branch_en), clean_label(p_branch_am), app_user_id()) RETURNING id INTO v_id;
  RETURN v_id;
END $$;
-- A correction: a new version of the account. A number left out keeps the one of the current version.
CREATE FUNCTION supplier_bank_account_correct(p_account uuid, p_bank uuid, p_branch_en text, p_branch_am text, p_holder text, p_last4 text, p_enc text) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a supplier_bank_accounts; b banks; h text; cur supplier_bank_details; v_id uuid;
BEGIN
  IF app_user_id() IS NULL OR NOT app_has_role_anywhere('INPUTTER') THEN RAISE EXCEPTION 'you may not enter bank details' USING ERRCODE = '42501'; END IF;
  a := supplier_bank_account_of(p_account);
  b := bank_account_bank(p_bank); h := bank_account_holder(p_holder);
  PERFORM assert_branch(p_branch_en, p_branch_am);
  PERFORM pg_advisory_xact_lock(hashtextextended('supplier-destination:' || a.supplier_id::text, 0));
  SELECT * INTO cur FROM supplier_bank_details WHERE account_id = a.id AND is_current;
  IF NOT FOUND OR NOT cur.is_active THEN RAISE EXCEPTION 'this bank account is inactive: reactivate it before correcting it' USING ERRCODE = '23514'; END IF;
  IF btrim(coalesce(p_enc, '')) = '' THEN p_enc := cur.account_number_enc; p_last4 := cur.account_last4;
  ELSIF coalesce(p_last4, '') !~ '^[0-9]{4}$' THEN RAISE EXCEPTION 'enter the full account number' USING ERRCODE = '23514'; END IF;
  IF p_enc IS NULL THEN RAISE EXCEPTION 'this account''s full number was never recorded: enter it' USING ERRCODE = '23514'; END IF;
  IF (b.id, h, clean_label(p_branch_en), clean_label(p_branch_am), p_enc) IS NOT DISTINCT FROM (cur.bank_id, cur.account_holder, cur.branch_name_en, cur.branch_name_am, cur.account_number_enc) THEN
    RAISE EXCEPTION 'nothing was changed' USING ERRCODE = '23514'; END IF;
  INSERT INTO supplier_bank_details (supplier_id, kind, account_id, bank_id, bank_name, bank_name_am, account_holder, account_last4, account_number_enc, branch_name_en, branch_name_am, created_by)
  VALUES (a.supplier_id, 'BANK', a.id, b.id, b.name, btrim(b.name_am), h, p_last4, p_enc, clean_label(p_branch_en), clean_label(p_branch_am), app_user_id()) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Open requests on any version of an account, by state.
CREATE FUNCTION supplier_bank_account_open_requests(p_account uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT COALESCE(jsonb_object_agg(s, n), '{}'::jsonb) FROM (
    SELECT r.workflow_state::text s, count(*) n FROM payment_requests r JOIN supplier_bank_details d ON d.id = r.supplier_bank_detail_id
     WHERE d.account_id = p_account AND r.workflow_state IN ('DRAFT','SCHEDULED','RESERVED','VERIFIED','AUTHENTICATED') GROUP BY 1) x $$;
CREATE FUNCTION person_bank_account_open_requests(p_account uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT COALESCE(jsonb_object_agg(s, n), '{}'::jsonb) FROM (
    SELECT r.workflow_state::text s, count(*) n FROM payment_requests r JOIN person_payment_details d ON d.id = r.person_payment_detail_id
     WHERE d.account_id = p_account AND r.workflow_state IN ('DRAFT','SCHEDULED','RESERVED','VERIFIED','AUTHENTICATED') GROUP BY 1) x $$;

-- Deactivation: every version of the account, at one moment (so that a reactivation brings back exactly these). Same rule and notices as before.
CREATE FUNCTION supplier_bank_account_deactivate(p_account uuid, p_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a supplier_bank_accounts; d supplier_bank_details; why text := NULLIF(regexp_replace(btrim(coalesce(p_reason, '')), '\s+', ' ', 'g'), ''); me uuid := app_user_id(); items jsonb; at timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO a FROM supplier_bank_accounts WHERE id = p_account;
  IF NOT FOUND THEN RAISE EXCEPTION 'bank details not found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO d FROM supplier_bank_details WHERE account_id = a.id ORDER BY is_current DESC, version DESC LIMIT 1;
  IF me IS NULL OR NOT app_can_on_supplier_detail(d.id, ARRAY['supplier:manage', 'payment_request:verify']) THEN
    RAISE EXCEPTION 'only someone who manages this supplier or verifies its payments can deactivate its bank details' USING ERRCODE = '42501';
  END IF;
  IF length(coalesce(why, '')) < 3 THEN RAISE EXCEPTION 'explain why these bank details are being deactivated' USING ERRCODE = '23514'; END IF;
  IF length(why) > 1000 THEN RAISE EXCEPTION 'the reason is too long' USING ERRCODE = '23514'; END IF;
  -- The lock every step that relies on these details takes (FOR SHARE): they have committed, or they wait and then see them inactive.
  PERFORM 1 FROM supplier_bank_details WHERE account_id = a.id ORDER BY id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM supplier_bank_details WHERE account_id = a.id AND is_active) THEN RAISE EXCEPTION 'these bank details are already inactive' USING ERRCODE = '23514'; END IF;
  items := supplier_bank_account_open_requests(a.id);
  PERFORM set_config('app.bank_status', 'on', true);
  UPDATE supplier_bank_details SET is_active = false, deactivated_at = at, deactivated_by = me, deactivation_reason = why WHERE account_id = a.id AND is_active;
  PERFORM set_config('app.bank_status', 'off', true);
  INSERT INTO supplier_bank_detail_status_events (detail_id, supplier_id, account_id, action, reason, detail_status, open_requests, actor_id)
  VALUES (d.id, a.supplier_id, a.id, 'DEACTIVATED', why, d.status, items, me);
  PERFORM treasury_audit(NULL, 'SUPPLIER_BANK_DETAILS_DEACTIVATED', 'SUPPLIER', a.supplier_id,
    jsonb_build_object('account', a.id, 'detail', d.id, 'version', d.version, 'bank', d.bank_name, 'last4', d.account_last4, 'status', d.status, 'reason', why,
                       'previous_active', true, 'new_active', false, 'open_requests', items));
  INSERT INTO notification_outbox (event_type, payload)
  SELECT 'SUPPLIER_BANK_DETAILS_DEACTIVATED', jsonb_build_object('detail_id', d.id, 'account_id', a.id, 'supplier_id', a.supplier_id, 'supplier_name', s.legal_name, 'version', d.version,
         'reason', why, 'path', '/suppliers')
    FROM suppliers s WHERE s.id = a.supplier_id;
  RETURN items;
END $$;
-- Reactivation: the versions the last deactivation made inactive. Same rule as before: a Finance Manager of a company that uses the supplier, who did not enter
-- the current version. An account whose versions were never current again (deactivated before 25 November 2026) takes its newest version as current, unless
-- that one was never verified or was rejected.
CREATE FUNCTION supplier_bank_account_reactivate(p_account uuid, p_note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a supplier_bank_accounts; d supplier_bank_details; n text := NULLIF(regexp_replace(btrim(coalesce(p_note, '')), '\s+', ' ', 'g'), ''); me uuid := app_user_id(); last_at timestamptz;
BEGIN
  SELECT * INTO a FROM supplier_bank_accounts WHERE id = p_account;
  IF NOT FOUND THEN RAISE EXCEPTION 'bank details not found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO d FROM supplier_bank_details WHERE account_id = a.id ORDER BY is_current DESC, version DESC LIMIT 1;
  IF me IS NULL OR NOT app_can_on_supplier_detail(d.id, ARRAY['payment_request:verify']) THEN
    RAISE EXCEPTION 'only a Finance Manager of a company that uses this supplier can reactivate its bank details' USING ERRCODE = '42501';
  END IF;
  IF length(coalesce(n, '')) < 3 THEN RAISE EXCEPTION 'explain why these bank details can be used again' USING ERRCODE = '23514'; END IF;
  IF length(n) > 1000 THEN RAISE EXCEPTION 'the note is too long' USING ERRCODE = '23514'; END IF;
  PERFORM 1 FROM supplier_bank_details WHERE account_id = a.id ORDER BY id FOR UPDATE;
  IF d.is_active THEN RAISE EXCEPTION 'these bank details are already active' USING ERRCODE = '23514'; END IF;
  IF d.created_by = me THEN RAISE EXCEPTION 'bank details must be reactivated by someone other than the person who entered them' USING ERRCODE = '42501'; END IF;
  IF NOT d.is_current AND d.status IN ('PENDING','REJECTED','SUPERSEDED') THEN
    RAISE EXCEPTION 'these details were never verified, were rejected or were replaced; enter the payee''s details again' USING ERRCODE = '23514';
  END IF;
  IF NOT d.is_current AND d.kind <> 'BANK' AND EXISTS (SELECT 1 FROM supplier_bank_details x WHERE x.supplier_id = d.supplier_id AND x.kind = d.kind AND x.is_current) THEN
    RAISE EXCEPTION 'newer details have been entered for this supplier since; these stay inactive' USING ERRCODE = '23514';
  END IF;
  last_at := d.deactivated_at;
  PERFORM set_config('app.bank_status', 'on', true);
  UPDATE supplier_bank_details SET is_active = true, is_current = (id = d.id), deactivated_at = NULL, deactivated_by = NULL, deactivation_reason = NULL
   WHERE account_id = a.id AND NOT is_active AND (deactivated_at = last_at OR id = d.id);
  PERFORM set_config('app.bank_status', 'off', true);
  INSERT INTO supplier_bank_detail_status_events (detail_id, supplier_id, account_id, action, reason, detail_status, open_requests, actor_id)
  VALUES (d.id, a.supplier_id, a.id, 'REACTIVATED', n, d.status, supplier_bank_account_open_requests(a.id), me);
  PERFORM treasury_audit(NULL, 'SUPPLIER_BANK_DETAILS_REACTIVATED', 'SUPPLIER', a.supplier_id,
    jsonb_build_object('account', a.id, 'detail', d.id, 'version', d.version, 'bank', d.bank_name, 'last4', d.account_last4, 'status', d.status, 'note', n,
                       'previous_active', false, 'new_active', true, 'previous_reason', d.deactivation_reason, 'inactive_since', d.deactivated_at));
  INSERT INTO notification_outbox (event_type, payload)
  SELECT 'SUPPLIER_BANK_DETAILS_REACTIVATED', jsonb_build_object('detail_id', d.id, 'account_id', a.id, 'supplier_id', a.supplier_id, 'supplier_name', s.legal_name, 'version', d.version,
         'reason', n, 'path', '/suppliers')
    FROM suppliers s WHERE s.id = a.supplier_id;
END $$;
-- The detail-level functions of today act on the detail's whole account now (decision 4); their callers are unchanged.
CREATE OR REPLACE FUNCTION supplier_bank_detail_deactivate(p_detail uuid, p_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE acc uuid;
BEGIN
  SELECT account_id INTO acc FROM supplier_bank_details WHERE id = p_detail;
  IF NOT FOUND THEN
    IF app_user_id() IS NULL OR NOT app_can_on_supplier_detail(p_detail, ARRAY['supplier:manage', 'payment_request:verify']) THEN
      RAISE EXCEPTION 'only someone who manages this supplier or verifies its payments can deactivate its bank details' USING ERRCODE = '42501'; END IF;
    RAISE EXCEPTION 'bank details not found' USING ERRCODE = 'P0002';
  END IF;
  RETURN supplier_bank_account_deactivate(acc, p_reason);
END $$;
-- Reactivating by a version keeps the rule it had: a version some newer details of the supplier's kind came after stays inactive (until Phase 3 those replaced it).
-- The account screens reactivate an account as a whole (supplier_bank_account_reactivate), with that account's own rule.
CREATE OR REPLACE FUNCTION supplier_bank_detail_reactivate(p_detail uuid, p_note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE d supplier_bank_details;
BEGIN
  SELECT * INTO d FROM supplier_bank_details WHERE id = p_detail;
  IF app_user_id() IS NULL OR NOT app_can_on_supplier_detail(p_detail, ARRAY['payment_request:verify']) THEN
    RAISE EXCEPTION 'only a Finance Manager of a company that uses this supplier can reactivate its bank details' USING ERRCODE = '42501'; END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'bank details not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT d.is_active AND NOT d.is_current AND d.status IN ('PENDING','REJECTED') THEN
    RAISE EXCEPTION 'these details were never verified or were rejected; enter the payee''s details again' USING ERRCODE = '23514'; END IF;
  IF NOT d.is_active AND (d.status = 'SUPERSEDED' OR EXISTS (SELECT 1 FROM supplier_bank_details x WHERE x.supplier_id = d.supplier_id AND x.kind = d.kind AND x.version > d.version)) THEN
    RAISE EXCEPTION 'newer details have been entered for this supplier since; these stay inactive' USING ERRCODE = '23514'; END IF;
  PERFORM supplier_bank_account_reactivate(d.account_id, p_note);
END $$;

-- People: payee:manage in the person's company, as person_destination_add.
CREATE FUNCTION person_bank_account_add(p_person uuid, p_bank uuid, p_branch_en text, p_branch_am text, p_holder text, p_last4 text, p_enc text) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c uuid; b banks; h text; acc uuid; v_id uuid;
BEGIN
  SELECT company_id INTO c FROM person_payees WHERE id = p_person;
  IF NOT FOUND OR c NOT IN (SELECT app_readable_companies()) THEN RAISE EXCEPTION 'person not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT app_has_permission(c, 'payee:manage') THEN RAISE EXCEPTION 'you may not change people for this company' USING ERRCODE = '42501'; END IF;
  b := bank_account_bank(p_bank); h := bank_account_holder(p_holder);
  IF coalesce(p_last4, '') !~ '^[0-9]{4}$' OR btrim(coalesce(p_enc, '')) = '' THEN RAISE EXCEPTION 'enter the full account number' USING ERRCODE = '23514'; END IF;
  PERFORM assert_branch(p_branch_en, p_branch_am);
  PERFORM pg_advisory_xact_lock(hashtextextended('person-destination:' || p_person::text, 0));
  INSERT INTO person_payment_accounts (person_id, kind, created_by) VALUES (p_person, 'BANK', app_user_id()) RETURNING id INTO acc;
  INSERT INTO person_payment_details (person_id, version, kind, account_id, bank_id, bank_name, bank_name_am, account_holder, account_last4, account_number_enc, branch_name_en, branch_name_am, created_by)
  VALUES (p_person, 0, 'BANK', acc, b.id, b.name, btrim(b.name_am), h, p_last4, p_enc, clean_label(p_branch_en), clean_label(p_branch_am), app_user_id()) RETURNING id INTO v_id;
  RETURN v_id;
END $$;
CREATE FUNCTION person_bank_account_correct(p_account uuid, p_bank uuid, p_branch_en text, p_branch_am text, p_holder text, p_last4 text, p_enc text) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a person_payment_accounts; c uuid; b banks; h text; cur person_payment_details; v_id uuid;
BEGIN
  a := person_bank_account_of(p_account);
  SELECT company_id INTO c FROM person_payees WHERE id = a.person_id;
  IF NOT app_has_permission(c, 'payee:manage') THEN RAISE EXCEPTION 'you may not change people for this company' USING ERRCODE = '42501'; END IF;
  b := bank_account_bank(p_bank); h := bank_account_holder(p_holder);
  PERFORM assert_branch(p_branch_en, p_branch_am);
  PERFORM pg_advisory_xact_lock(hashtextextended('person-destination:' || a.person_id::text, 0));
  SELECT * INTO cur FROM person_payment_details WHERE account_id = a.id AND is_current;
  IF NOT FOUND OR NOT cur.is_active THEN RAISE EXCEPTION 'this bank account is inactive: reactivate it before correcting it' USING ERRCODE = '23514'; END IF;
  IF btrim(coalesce(p_enc, '')) = '' THEN p_enc := cur.account_number_enc; p_last4 := cur.account_last4;
  ELSIF coalesce(p_last4, '') !~ '^[0-9]{4}$' THEN RAISE EXCEPTION 'enter the full account number' USING ERRCODE = '23514'; END IF;
  IF p_enc IS NULL THEN RAISE EXCEPTION 'this account''s full number was never recorded: enter it' USING ERRCODE = '23514'; END IF;
  IF (b.id, h, clean_label(p_branch_en), clean_label(p_branch_am), p_enc) IS NOT DISTINCT FROM (cur.bank_id, cur.account_holder, cur.branch_name_en, cur.branch_name_am, cur.account_number_enc) THEN
    RAISE EXCEPTION 'nothing was changed' USING ERRCODE = '23514'; END IF;
  INSERT INTO person_payment_details (person_id, version, kind, account_id, bank_id, bank_name, bank_name_am, account_holder, account_last4, account_number_enc, branch_name_en, branch_name_am, created_by)
  VALUES (a.person_id, 0, 'BANK', a.id, b.id, b.name, btrim(b.name_am), h, p_last4, p_enc, clean_label(p_branch_en), clean_label(p_branch_am), app_user_id()) RETURNING id INTO v_id;
  RETURN v_id;
END $$;
-- Who may deactivate a person's account: payee:manage or payment_request:verify in the person's company (suppliers': supplier:manage or verify). Reactivate:
-- payment_request:verify there, not the person who entered the current version (suppliers' rule).
CREATE FUNCTION person_bank_account_deactivate(p_account uuid, p_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a person_payment_accounts; c uuid; d person_payment_details; why text := NULLIF(regexp_replace(btrim(coalesce(p_reason, '')), '\s+', ' ', 'g'), ''); me uuid := app_user_id(); items jsonb; at timestamptz := clock_timestamp();
BEGIN
  a := person_bank_account_of(p_account);
  SELECT company_id INTO c FROM person_payees WHERE id = a.person_id;
  IF me IS NULL OR NOT (app_has_permission(c, 'payee:manage') OR app_has_permission(c, 'payment_request:verify')) THEN
    RAISE EXCEPTION 'only someone who manages this company''s people or verifies its payments can deactivate their bank details' USING ERRCODE = '42501';
  END IF;
  IF length(coalesce(why, '')) < 3 THEN RAISE EXCEPTION 'explain why these bank details are being deactivated' USING ERRCODE = '23514'; END IF;
  IF length(why) > 1000 THEN RAISE EXCEPTION 'the reason is too long' USING ERRCODE = '23514'; END IF;
  PERFORM 1 FROM person_payment_details WHERE account_id = a.id ORDER BY id FOR UPDATE;
  SELECT * INTO d FROM person_payment_details WHERE account_id = a.id ORDER BY is_current DESC, version DESC LIMIT 1;
  IF NOT EXISTS (SELECT 1 FROM person_payment_details WHERE account_id = a.id AND is_active) THEN RAISE EXCEPTION 'these bank details are already inactive' USING ERRCODE = '23514'; END IF;
  items := person_bank_account_open_requests(a.id);
  PERFORM set_config('app.bank_status', 'on', true);
  UPDATE person_payment_details SET is_active = false, deactivated_at = at, deactivated_by = me, deactivation_reason = why WHERE account_id = a.id AND is_active;
  PERFORM set_config('app.bank_status', 'off', true);
  INSERT INTO person_payment_detail_status_events (detail_id, person_id, account_id, action, reason, open_requests, actor_id) VALUES (d.id, a.person_id, a.id, 'DEACTIVATED', why, items, me);
  PERFORM treasury_audit(c, 'PERSON_BANK_DETAILS_DEACTIVATED', 'PERSON_PAYEE', a.person_id,
    jsonb_build_object('account', a.id, 'detail', d.id, 'version', d.version, 'bank', d.bank_name, 'last4', d.account_last4, 'reason', why, 'previous_active', true, 'new_active', false, 'open_requests', items));
  RETURN items;
END $$;
CREATE FUNCTION person_bank_account_reactivate(p_account uuid, p_note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a person_payment_accounts; c uuid; d person_payment_details; n text := NULLIF(regexp_replace(btrim(coalesce(p_note, '')), '\s+', ' ', 'g'), ''); me uuid := app_user_id(); last_at timestamptz;
BEGIN
  a := person_bank_account_of(p_account);
  SELECT company_id INTO c FROM person_payees WHERE id = a.person_id;
  IF me IS NULL OR NOT app_has_permission(c, 'payment_request:verify') THEN
    RAISE EXCEPTION 'only a Finance Manager of this company can reactivate a person''s bank details' USING ERRCODE = '42501';
  END IF;
  IF length(coalesce(n, '')) < 3 THEN RAISE EXCEPTION 'explain why these bank details can be used again' USING ERRCODE = '23514'; END IF;
  IF length(n) > 1000 THEN RAISE EXCEPTION 'the note is too long' USING ERRCODE = '23514'; END IF;
  PERFORM 1 FROM person_payment_details WHERE account_id = a.id ORDER BY id FOR UPDATE;
  SELECT * INTO d FROM person_payment_details WHERE account_id = a.id ORDER BY is_current DESC, version DESC LIMIT 1;
  IF d.is_active THEN RAISE EXCEPTION 'these bank details are already active' USING ERRCODE = '23514'; END IF;
  IF d.created_by = me THEN RAISE EXCEPTION 'bank details must be reactivated by someone other than the person who entered them' USING ERRCODE = '42501'; END IF;
  last_at := d.deactivated_at;
  PERFORM set_config('app.bank_status', 'on', true);
  UPDATE person_payment_details SET is_active = true, deactivated_at = NULL, deactivated_by = NULL, deactivation_reason = NULL WHERE account_id = a.id AND NOT is_active AND deactivated_at = last_at;
  PERFORM set_config('app.bank_status', 'off', true);
  INSERT INTO person_payment_detail_status_events (detail_id, person_id, account_id, action, reason, open_requests, actor_id)
  VALUES (d.id, a.person_id, a.id, 'REACTIVATED', n, person_bank_account_open_requests(a.id), me);
  PERFORM treasury_audit(c, 'PERSON_BANK_DETAILS_REACTIVATED', 'PERSON_PAYEE', a.person_id,
    jsonb_build_object('account', a.id, 'detail', d.id, 'version', d.version, 'bank', d.bank_name, 'last4', d.account_last4, 'note', n, 'previous_active', false, 'new_active', true,
                       'previous_reason', d.deactivation_reason, 'inactive_since', d.deactivated_at));
END $$;

-- ---------- 4. Reading: a payee's bank accounts (Phase 4 selects the active ones from here) ----------
-- Every bank account of the payee, its current version's details and its status. The full number is not here: it comes from the reveal functions.
CREATE FUNCTION supplier_bank_accounts_of(p_supplier uuid) RETURNS TABLE (account_id uuid, detail_id uuid, version int, bank_id uuid, bank_name text, bank_name_am text,
    branch_name_en text, branch_name_am text, account_holder text, account_last4 text, number_state text, is_active boolean, status text, created_by uuid, created_at timestamptz,
    deactivated_at timestamptz, deactivation_reason text, versions bigint)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT a.id, d.id, d.version, d.bank_id, d.bank_name, d.bank_name_am, d.branch_name_en, d.branch_name_am, d.account_holder, d.account_last4::text, supplier_account_state(d.id), d.is_active, d.status,
         d.created_by, d.created_at, d.deactivated_at, d.deactivation_reason, (SELECT count(*) FROM supplier_bank_details x WHERE x.account_id = a.id)
    FROM supplier_bank_accounts a
    CROSS JOIN LATERAL (SELECT * FROM supplier_bank_details x WHERE x.account_id = a.id ORDER BY x.is_current DESC, x.version DESC LIMIT 1) d
   WHERE a.supplier_id = p_supplier AND a.kind = 'BANK' AND app_user_id() IS NOT NULL AND (app_is_member_anywhere() OR app_is_admin())
   ORDER BY d.is_active DESC, a.created_at $$;
CREATE FUNCTION person_bank_accounts_of(p_person uuid) RETURNS TABLE (account_id uuid, detail_id uuid, version int, bank_id uuid, bank_name text, bank_name_am text,
    branch_name_en text, branch_name_am text, account_holder text, account_last4 text, number_state text, is_active boolean, status text, created_by uuid, created_at timestamptz,
    deactivated_at timestamptz, deactivation_reason text, versions bigint)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT a.id, d.id, d.version, d.bank_id, d.bank_name, d.bank_name_am, d.branch_name_en, d.branch_name_am, d.account_holder, d.account_last4::text, person_account_state(d.id), d.is_active, d.status,
         d.created_by, d.created_at, d.deactivated_at, d.deactivation_reason, (SELECT count(*) FROM person_payment_details x WHERE x.account_id = a.id)
    FROM person_payment_accounts a JOIN person_payees p ON p.id = a.person_id
    CROSS JOIN LATERAL (SELECT * FROM person_payment_details x WHERE x.account_id = a.id ORDER BY x.is_current DESC, x.version DESC LIMIT 1) d
   WHERE a.person_id = p_person AND a.kind = 'BANK' AND app_user_id() IS NOT NULL AND p.company_id IN (SELECT app_readable_companies())
   ORDER BY d.is_active DESC, a.created_at $$;
-- A person's account status history (suppliers': supplier_bank_detail_history).
CREATE FUNCTION person_bank_account_history(p_person uuid) RETURNS TABLE (account_id uuid, detail_id uuid, version int, action text, reason text, actor_name text, occurred_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT e.account_id, e.detail_id, d.version, e.action, e.reason, u.full_name, e.occurred_at
    FROM person_payment_detail_status_events e JOIN person_payment_details d ON d.id = e.detail_id JOIN users u ON u.id = e.actor_id JOIN person_payees p ON p.id = e.person_id
   WHERE e.person_id = p_person AND app_user_id() IS NOT NULL AND p.company_id IN (SELECT app_readable_companies())
   ORDER BY e.occurred_at DESC, e.id $$;

-- ---------- 5. Full numbers: any signed-in user (decision 6) ----------
CREATE OR REPLACE FUNCTION app_can_reveal_supplier(p_detail uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT app_user_id() IS NOT NULL AND EXISTS (SELECT 1 FROM supplier_bank_details WHERE id = p_detail) $$;
CREATE OR REPLACE FUNCTION app_can_reveal_person(p_detail uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT app_user_id() IS NOT NULL AND EXISTS (SELECT 1 FROM person_payment_details WHERE id = p_detail) $$;

-- ---------- 6. A request's details: current for its own account (decision 8) ----------
CREATE OR REPLACE FUNCTION destination_current(r payment_requests) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE r.payee_type
    WHEN 'SUPPLIER' THEN (SELECT c.id FROM supplier_bank_details d JOIN supplier_bank_details c ON c.account_id = d.account_id AND c.is_current WHERE d.id = r.supplier_bank_detail_id)
    WHEN 'PERSON' THEN (SELECT c.id FROM person_payment_details d JOIN person_payment_details c ON c.account_id = d.account_id AND c.is_current WHERE d.id = r.person_payment_detail_id)
    ELSE one_time_current(r.one_time_payee_id) END $$;
-- As before; a person's deactivated account is DEACTIVATED, as a supplier's.
CREATE OR REPLACE FUNCTION destination_state(r payment_requests) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN r.payee_type = 'SUPPLIER' AND EXISTS (SELECT 1 FROM supplier_bank_details d WHERE d.id = r.supplier_bank_detail_id AND NOT d.is_active) THEN 'DEACTIVATED'
    WHEN r.payee_type = 'PERSON' AND EXISTS (SELECT 1 FROM person_payment_details d WHERE d.id = r.person_payment_detail_id AND NOT d.is_active) THEN 'DEACTIVATED'
    WHEN r.payment_method IN ('CASH','CHEQUE') THEN 'NONE'
    WHEN r.payee_type = 'ONE_TIME' THEN CASE WHEN r.destination_type IS NULL OR NOT EXISTS (SELECT 1 FROM one_time_payees o WHERE o.id = r.one_time_payee_id AND one_time_has(o, r.destination_type)) THEN 'MISSING'
      WHEN one_time_current(r.one_time_payee_id) = r.one_time_payee_id THEN 'CURRENT' WHEN r.destination_confirmed_against = one_time_current(r.one_time_payee_id) THEN 'CONFIRMED' ELSE 'OUTDATED' END
    WHEN COALESCE(r.supplier_bank_detail_id, r.person_payment_detail_id) IS NULL THEN 'MISSING'
    WHEN EXISTS (SELECT 1 FROM supplier_bank_details d WHERE d.id = r.supplier_bank_detail_id AND d.is_current UNION ALL SELECT 1 FROM person_payment_details d WHERE d.id = r.person_payment_detail_id AND d.is_current) THEN 'CURRENT'
    WHEN r.destination_confirmed_against = COALESCE(destination_current(r), r.supplier_bank_detail_id, r.person_payment_detail_id) THEN 'CONFIRMED'
    ELSE 'OUTDATED' END $$;

-- Changing a request's destination: as before; a person's details must be active too, as a supplier's.
CREATE OR REPLACE FUNCTION wf_change_destination(p_request uuid, p_expected_version integer, p_detail uuid, p_reason text, p_type destination_type DEFAULT NULL::destination_type)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE r payment_requests; why text := btrim(coalesce(p_reason, '')); st text; old_id uuid; old_label text; s text; v int; corr uuid := gen_random_uuid(); role_name text; k text; mine boolean; fld text; ot one_time_payees; dt destination_type;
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
  PERFORM assert_never_sent(r);
  old_id := request_detail_id(r); old_label := request_detail_label(r);
  IF r.payment_method IN ('CASH','CHEQUE') AND (old_id IS NULL OR r.payee_type = 'ONE_TIME') THEN RAISE EXCEPTION 'cash and cheque payments have no destination' USING ERRCODE = '23514'; END IF;
  -- The details now on it, and the ones chosen, held as they are until this commits.
  IF r.payee_type = 'SUPPLIER' THEN
    fld := 'supplier_bank_detail_id';
    PERFORM 1 FROM supplier_bank_details WHERE id IN (old_id, p_detail) ORDER BY id FOR SHARE;
    SELECT kind, supplier_id = r.supplier_id AND is_current AND is_active INTO k, mine FROM supplier_bank_details WHERE id = p_detail;
  ELSIF r.payee_type = 'ONE_TIME' THEN
    -- The end of this request's own chain of corrections, which the request's lock keeps as it is. The kind is chosen with it.
    fld := 'one_time_payee_id';
    SELECT * INTO ot FROM one_time_payees WHERE id = p_detail AND company_id = r.debtor_company_id;
    dt := CASE WHEN r.payment_method IN ('TRANSFER','TELEBIRR') THEN COALESCE(p_type, r.destination_type) END;
    mine := ot.id = one_time_current(r.one_time_payee_id);
    IF mine AND dt IS NOT NULL AND NOT one_time_has(ot, dt) THEN RAISE EXCEPTION 'the payee has no details of the kind chosen' USING ERRCODE = '23514'; END IF;
  ELSE
    fld := 'person_payment_detail_id';
    PERFORM 1 FROM person_payment_details WHERE id IN (old_id, p_detail) ORDER BY id FOR SHARE;
    SELECT kind, person_id = r.person_payee_id AND is_current AND is_active INTO k, mine FROM person_payment_details WHERE id = p_detail;
  END IF;
  IF NOT coalesce(mine, false) THEN RAISE EXCEPTION 'choose the current details of this payee' USING ERRCODE = '23514'; END IF;
  IF p_detail = old_id AND (r.payee_type <> 'ONE_TIME' OR dt IS NOT DISTINCT FROM r.destination_type) THEN RAISE EXCEPTION 'the request already pays to these details' USING ERRCODE = '23514'; END IF;
  IF r.payee_type <> 'ONE_TIME' AND r.payment_method IN ('TRANSFER','TELEBIRR') THEN dt := detail_destination_type(k); END IF;
  IF p_type IS NOT NULL AND p_type IS DISTINCT FROM dt THEN RAISE EXCEPTION 'the kind of destination does not match the payment details chosen' USING ERRCODE = '23514'; END IF;
  IF r.payment_method IN ('TRANSFER','TELEBIRR') THEN PERFORM assert_destination_route(r.payment_method, dt); END IF;
  s := destination_state(r);
  -- DM11: an authorized payment is debited. Its destination changes only if the one it has cannot be used.
  IF st = 'AUTHENTICATED' AND s NOT IN ('DEACTIVATED','OUTDATED','CONFIRMED') THEN
    RAISE EXCEPTION 'the payment details on this payment are still in use; to correct them, enter the right ones on the payee first' USING ERRCODE = '23514';
  END IF;
  v := r.version + 1;
  INSERT INTO adjustment_history (request_id, entity_type, entity_id, field, old_value, new_value, reason, actor_id, actor_role, workflow_stage, request_version, correlation_id)
  VALUES (r.id, 'REQUEST', r.id, fld, old_id::text, p_detail::text, why, app_user_id(), role_name, 'SUBMISSION', v, corr);
  PERFORM set_config('app.wf', 'on', true);
  UPDATE payment_requests SET supplier_bank_detail_id = CASE WHEN payee_type = 'SUPPLIER' THEN p_detail END, person_payment_detail_id = CASE WHEN payee_type = 'PERSON' THEN p_detail END, one_time_payee_id = CASE WHEN payee_type = 'ONE_TIME' THEN p_detail END, destination_type = dt,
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

REVOKE EXECUTE ON FUNCTION bank_account_bank(uuid), bank_account_holder(text), supplier_bank_account_of(uuid), person_bank_account_of(uuid),
  supplier_bank_account_open_requests(uuid), person_bank_account_open_requests(uuid), bank_account_lock(text, uuid),
  supplier_bank_account_add(uuid, uuid, text, text, text, text, text), supplier_bank_account_correct(uuid, uuid, text, text, text, text, text),
  supplier_bank_account_deactivate(uuid, text), supplier_bank_account_reactivate(uuid, text),
  person_bank_account_add(uuid, uuid, text, text, text, text, text), person_bank_account_correct(uuid, uuid, text, text, text, text, text),
  person_bank_account_deactivate(uuid, text), person_bank_account_reactivate(uuid, text),
  supplier_bank_accounts_of(uuid), person_bank_accounts_of(uuid), person_bank_account_history(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bank_account_lock(text, uuid),
  supplier_bank_account_add(uuid, uuid, text, text, text, text, text), supplier_bank_account_correct(uuid, uuid, text, text, text, text, text),
  supplier_bank_account_deactivate(uuid, text), supplier_bank_account_reactivate(uuid, text),
  person_bank_account_add(uuid, uuid, text, text, text, text, text), person_bank_account_correct(uuid, uuid, text, text, text, text, text),
  person_bank_account_deactivate(uuid, text), person_bank_account_reactivate(uuid, text),
  supplier_bank_accounts_of(uuid), person_bank_accounts_of(uuid), person_bank_account_history(uuid) TO abig_app;
