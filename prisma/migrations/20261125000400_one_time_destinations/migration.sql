-- ABIG-PMS Phase 2, one-time payees (docs/PHASE2-ONE-TIME-PAYEE-DESIGN.md, design A, approved by the project user on 25 November 2026). DM1, DM2, DM5, DM8, DM10, DM11.
-- one_time_payees stays append-only: no row is changed here or later, and no trigger is switched off. The new columns are empty on the rows that exist.
--   A correction after submission is a NEW row that names the row it replaces. The request keeps pointing to the old one, which is then no longer current; it is shown and
--   blocked until an Accountant chooses the new row (the request is reviewed again) or the old one is confirmed by verification and authorization.
--   Every new row says whether the payee is a business or an individual. Rows from before are never guessed: they stay empty and are listed (ops/destination-review.sql).
DO $$
BEGIN
  IF to_regprocedure('public.app_can_reveal_one_time(uuid)') IS NULL THEN RAISE EXCEPTION '20261125000300_identifier_visibility has not been applied; stopping before anything is changed'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'one_time_payees' AND column_name IN ('payee_class','replaces_id')) THEN
    RAISE EXCEPTION 'part of this migration is already there; stopping before anything is changed';
  END IF;
END $$;

-- ---------- 1. Columns ----------
ALTER TABLE one_time_payees
  ADD COLUMN payee_class text CONSTRAINT one_time_payees_class_check CHECK (payee_class IN ('BUSINESS','INDIVIDUAL')),
  ADD COLUMN telebirr_mobile text CONSTRAINT one_time_payees_mobile_chk CHECK (telebirr_mobile ~ '^\+251[79][0-9]{8}$'),
  ADD COLUMN telebirr_short_code text CONSTRAINT one_time_payees_short_code_chk CHECK (telebirr_short_code IS NULL OR valid_short_code(telebirr_short_code)),
  ADD COLUMN branch_name_en text, ADD COLUMN branch_name_am text, ADD COLUMN replaces_id uuid, ADD COLUMN replaced_reason text,
  ADD COLUMN derived_from uuid;   -- a draft's own edit: the entry it was made from (DM12, the independent review, finding D). Unlike replaces_id it is not a correction
-- For every row from now on. Deliberately not validated: the rows from before are honestly unclassified, and stay so.
ALTER TABLE one_time_payees ADD CONSTRAINT one_time_payees_classified_chk CHECK (payee_class IS NOT NULL) NOT VALID;
ALTER TABLE one_time_payees
  ADD CONSTRAINT one_time_payees_branch_chk CHECK ((branch_name_en IS NULL AND branch_name_am IS NULL) OR (bank_name IS NOT NULL AND btrim(coalesce(branch_name_en, 'x')) <> '' AND btrim(coalesce(branch_name_am, 'x')) <> '')),
  ADD CONSTRAINT one_time_payees_replaces_chk CHECK ((replaces_id IS NULL AND replaced_reason IS NULL) OR (replaces_id IS NOT NULL AND replaces_id <> id AND length(btrim(coalesce(replaced_reason, ''))) >= 3)),
  ADD CONSTRAINT one_time_payees_replaces_fkey FOREIGN KEY (company_id, replaces_id) REFERENCES one_time_payees(company_id, id),
  ADD CONSTRAINT one_time_payees_derived_fkey FOREIGN KEY (company_id, derived_from) REFERENCES one_time_payees(company_id, id),
  ADD CONSTRAINT one_time_payees_derived_chk CHECK (derived_from IS NULL OR (derived_from <> id AND replaces_id IS NULL));
CREATE UNIQUE INDEX one_time_payees_replaced_once ON one_time_payees (replaces_id) WHERE replaces_id IS NOT NULL;   -- a row is corrected once: the chain has one end
GRANT SELECT (payee_class, telebirr_mobile, telebirr_short_code, branch_name_en, branch_name_am, replaces_id, replaced_reason, derived_from) ON one_time_payees TO abig_app;

-- A row from before is paid by Telebirr on its phone, if that is a mobile number, as it always was. A later row has its own column.
CREATE FUNCTION one_time_mobile(o one_time_payees) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp
AS $$ SELECT CASE WHEN o.payee_class IS NOT NULL THEN o.telebirr_mobile WHEN o.phone ~ '^\+251[79][0-9]{8}$' THEN o.phone END $$;
CREATE FUNCTION one_time_has(o one_time_payees, t destination_type) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp
AS $$ SELECT COALESCE(CASE t WHEN 'BANK_ACCOUNT' THEN o.account_number_enc IS NOT NULL WHEN 'TELEBIRR_SHORT_CODE' THEN o.telebirr_short_code IS NOT NULL WHEN 'TELEBIRR_MOBILE' THEN one_time_mobile(o) IS NOT NULL END, false) $$;
CREATE FUNCTION one_time_label(o one_time_payees, t destination_type) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp
AS $$ SELECT CASE t WHEN 'BANK_ACCOUNT' THEN o.bank_name || ' ••••' || o.account_last4 WHEN 'TELEBIRR_SHORT_CODE' THEN 'Telebirr short code ' || o.telebirr_short_code WHEN 'TELEBIRR_MOBILE' THEN 'Telebirr ' || one_time_mobile(o) END $$;
-- The end of the chain of corrections that starts at a row; the row itself when nobody corrected it.
CREATE FUNCTION one_time_current(p_payee uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH RECURSIVE c(id, n) AS (SELECT p_payee, 0 UNION ALL SELECT o.id, c.n + 1 FROM c JOIN one_time_payees o ON o.replaces_id = c.id) SELECT id FROM c ORDER BY n DESC LIMIT 1 $$;
-- Whether this person may see a request that uses this row, a row it corrected, or a row that corrected it: all of them belong to that one request.
CREATE FUNCTION app_can_see_one_time(p_payee uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH RECURSIVE up(id) AS (SELECT p_payee UNION SELECT o.replaces_id FROM up JOIN one_time_payees o ON o.id = up.id WHERE o.replaces_id IS NOT NULL),
                 down(id) AS (SELECT p_payee UNION SELECT o.id FROM down JOIN one_time_payees o ON o.replaces_id = down.id)
  SELECT EXISTS (SELECT 1 FROM payment_requests r WHERE r.one_time_payee_id IN (SELECT id FROM up UNION SELECT id FROM down) AND r.debtor_company_id IN (SELECT app_member_companies()) AND app_can_see_request(r.id)) $$;
DROP POLICY one_time_payees_read ON one_time_payees;
CREATE POLICY one_time_payees_read ON one_time_payees FOR SELECT TO abig_app USING (company_id IN (SELECT app_member_companies()) AND (created_by = app_user_id() OR app_can_see_one_time(id)));
CREATE OR REPLACE FUNCTION app_can_reveal_one_time(p_payee uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT app_user_id() IS NOT NULL AND EXISTS (SELECT 1 FROM one_time_payees o WHERE o.id = p_payee AND o.company_id IN (SELECT app_member_companies()) AND (o.created_by = app_user_id() OR app_can_see_one_time(o.id))) $$;
-- DM7, for an entry this person may see: whether a registered payee or an own wallet has its short code or mobile number. Other one-time entries are not compared: paying one payee twice is two entries.
CREATE FUNCTION one_time_shared(p_payee uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT destination_in_use('TELEBIRR_SHORT_CODE', o.telebirr_short_code, NULL, NULL) OR destination_in_use('TELEBIRR_MOBILE', one_time_mobile(o), NULL, NULL) FROM one_time_payees o WHERE o.id = p_payee AND app_can_reveal_one_time(o.id) $$;

-- ---------- 2. Entering ----------
-- The one way a row is written. Not for the application: the functions below decide who may.
CREATE FUNCTION one_time_payee_insert(p_company uuid, p_name text, p_phone text, p_bank text, p_last4 text, p_enc text, p_class text, p_branch_en text, p_branch_am text, p_mobile text, p_short_code text, p_replaces uuid, p_reason text, p_derived uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; v_name text := btrim(coalesce(p_name, '')); v_bank text := NULLIF(btrim(coalesce(p_bank, '')), ''); v_phone text := normalize_contact_phone(p_phone);
        v_mobile text := CASE WHEN btrim(coalesce(p_mobile, '')) = '' THEN NULL ELSE normalize_et_phone(p_mobile) END; v_code text := NULLIF(p_short_code, '');
BEGIN
  IF v_name = '' THEN RAISE EXCEPTION 'the payee name is required' USING ERRCODE = '23514'; END IF;
  IF length(v_name) > 200 THEN RAISE EXCEPTION 'the payee name is too long' USING ERRCODE = '23514'; END IF;
  IF coalesce(p_class, '') NOT IN ('BUSINESS','INDIVIDUAL') THEN RAISE EXCEPTION 'choose whether the payee is a business or an individual' USING ERRCODE = '23514'; END IF;
  IF (v_bank IS NULL) <> (p_enc IS NULL) OR (p_enc IS NOT NULL AND coalesce(p_last4, '') !~ '^[0-9]{4}$') OR (p_enc IS NULL AND p_last4 IS NOT NULL) THEN
    RAISE EXCEPTION 'enter both the bank and the full account number, or leave both empty' USING ERRCODE = '23514';
  END IF;
  IF v_code IS NOT NULL AND NOT valid_short_code(v_code) THEN RAISE EXCEPTION 'enter the short code, without spaces' USING ERRCODE = '23514'; END IF;
  PERFORM assert_branch(p_branch_en, p_branch_am);
  IF v_bank IS NULL AND (clean_label(p_branch_en) IS NOT NULL OR clean_label(p_branch_am) IS NOT NULL) THEN RAISE EXCEPTION 'a branch goes with bank details' USING ERRCODE = '23514'; END IF;
  INSERT INTO one_time_payees (company_id, full_name, phone, bank_name, account_last4, account_number_enc, created_by, payee_class, branch_name_en, branch_name_am, telebirr_mobile, telebirr_short_code, replaces_id, replaced_reason, derived_from)
  VALUES (p_company, v_name, v_phone, v_bank, p_last4, p_enc, app_user_id(), p_class, clean_label(p_branch_en), clean_label(p_branch_am), v_mobile, v_code, p_replaces, p_reason, p_derived) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

DROP FUNCTION one_time_payee_create(uuid, text, text, text, text, text);
CREATE FUNCTION one_time_payee_create(p_company uuid, p_name text, p_phone text, p_bank text, p_last4 text, p_enc text, p_class text, p_branch_en text DEFAULT NULL, p_branch_am text DEFAULT NULL, p_mobile text DEFAULT NULL, p_short_code text DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; o one_time_payees;
BEGIN
  IF app_user_id() IS NULL OR NOT app_has_permission(p_company, 'payment_request:create') THEN RAISE EXCEPTION 'you may not create payment requests for this company' USING ERRCODE = '42501'; END IF;
  v_id := one_time_payee_insert(p_company, p_name, p_phone, p_bank, p_last4, p_enc, p_class, p_branch_en, p_branch_am, p_mobile, p_short_code, NULL, NULL);
  SELECT * INTO o FROM one_time_payees WHERE id = v_id;
  PERFORM treasury_audit(p_company, 'ONE_TIME_PAYEE_ENTERED', 'ONE_TIME_PAYEE', v_id, jsonb_build_object('name', o.full_name, 'phone', o.phone, 'class', o.payee_class, 'bank', o.bank_name, 'account_last4', o.account_last4,
    'account_number_recorded', o.account_number_enc IS NOT NULL, 'branch_en', o.branch_name_en, 'branch_am', o.branch_name_am, 'mobile', o.telebirr_mobile, 'short_code', o.telebirr_short_code, 'already_in_use', one_time_shared(v_id)));
  RETURN v_id;
END $$;

-- What the bank part becomes when the form leaves the number empty: the one that is there, if the bank is the same.
CREATE FUNCTION one_time_keep_number(o one_time_payees, INOUT p_bank text, INOUT p_last4 text, INOUT p_enc text) LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $$
BEGIN
  p_bank := NULLIF(btrim(coalesce(p_bank, '')), '');
  IF p_enc IS NULL AND p_last4 IS NULL AND p_bank IS NOT NULL THEN
    IF p_bank IS DISTINCT FROM o.bank_name OR o.account_number_enc IS NULL THEN RAISE EXCEPTION 'enter the full account number for the new bank details' USING ERRCODE = '23514'; END IF;
    p_last4 := o.account_last4; p_enc := o.account_number_enc;
  END IF;
END $$;
CREATE FUNCTION one_time_same(o one_time_payees, p_name text, p_phone text, p_bank text, p_last4 text, p_enc text, p_class text, p_branch_en text, p_branch_am text, p_mobile text, p_short_code text) RETURNS boolean LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT btrim(coalesce(p_name, '')) = o.full_name AND normalize_contact_phone(p_phone) IS NOT DISTINCT FROM o.phone AND p_bank IS NOT DISTINCT FROM o.bank_name AND p_last4 IS NOT DISTINCT FROM o.account_last4::text
     AND p_enc IS NOT DISTINCT FROM o.account_number_enc AND p_class IS NOT DISTINCT FROM o.payee_class AND clean_label(p_branch_en) IS NOT DISTINCT FROM o.branch_name_en AND clean_label(p_branch_am) IS NOT DISTINCT FROM o.branch_name_am
     AND (CASE WHEN btrim(coalesce(p_mobile, '')) <> '' THEN normalize_et_phone(p_mobile) END) IS NOT DISTINCT FROM o.telebirr_mobile AND NULLIF(p_short_code, '') IS NOT DISTINCT FROM o.telebirr_short_code $$;

DROP FUNCTION one_time_payee_revise(uuid, text, text, text, text, text);
CREATE FUNCTION one_time_payee_revise(p_request uuid, p_name text, p_phone text, p_bank text, p_last4 text, p_enc text, p_class text, p_branch_en text DEFAULT NULL, p_branch_am text DEFAULT NULL, p_mobile text DEFAULT NULL, p_short_code text DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r payment_requests; o one_time_payees; k record; v_id uuid;
BEGIN
  SELECT * INTO r FROM payment_requests WHERE id = p_request FOR UPDATE;
  IF NOT FOUND OR NOT app_can_see_request(p_request) THEN RAISE EXCEPTION 'request not found' USING ERRCODE = 'P0002'; END IF;
  IF r.created_by <> app_user_id() OR r.workflow_state <> 'DRAFT' OR NOT app_has_permission(r.debtor_company_id, 'payment_request:update') THEN
    RAISE EXCEPTION 'this request can no longer be edited by you' USING ERRCODE = '42501';
  END IF;
  IF r.payee_type <> 'ONE_TIME' THEN RAISE EXCEPTION 'this request does not pay a one-time payee' USING ERRCODE = '23514'; END IF;
  SELECT * INTO o FROM one_time_payees WHERE id = r.one_time_payee_id;
  k := one_time_keep_number(o, p_bank, p_last4, p_enc);
  IF one_time_current(o.id) = o.id AND one_time_same(o, p_name, p_phone, k.p_bank, k.p_last4, k.p_enc, p_class, p_branch_en, p_branch_am, p_mobile, p_short_code) THEN RETURN o.id; END IF;
  IF NOT app_has_permission(r.debtor_company_id, 'payment_request:create') THEN RAISE EXCEPTION 'you may not create payment requests for this company' USING ERRCODE = '42501'; END IF;
  -- Linked to the entry it was made from, so whoever entered or chose what it carries over stays known (DM12).
  v_id := one_time_payee_insert(r.debtor_company_id, p_name, p_phone, k.p_bank, k.p_last4, k.p_enc, p_class, p_branch_en, p_branch_am, p_mobile, p_short_code, NULL, NULL, o.id);
  SELECT * INTO o FROM one_time_payees WHERE id = v_id;
  PERFORM treasury_audit(r.debtor_company_id, 'ONE_TIME_PAYEE_ENTERED', 'ONE_TIME_PAYEE', v_id, jsonb_build_object('name', o.full_name, 'phone', o.phone, 'class', o.payee_class, 'bank', o.bank_name, 'account_last4', o.account_last4,
    'account_number_recorded', o.account_number_enc IS NOT NULL, 'branch_en', o.branch_name_en, 'branch_am', o.branch_name_am, 'mobile', o.telebirr_mobile, 'short_code', o.telebirr_short_code, 'derived_from', o.derived_from, 'already_in_use', one_time_shared(v_id)));
  UPDATE payment_requests SET one_time_payee_id = v_id WHERE id = p_request;
  RETURN v_id;
END $$;

-- A correction after submission, by an Accountant of the company. The request is locked and not changed: it goes on pointing to the row that is no longer current until
-- wf_change_destination moves it. Returns the row that is current afterwards; nothing is written when nothing differs.
CREATE FUNCTION one_time_payee_correct(p_request uuid, p_expected_version integer, p_name text, p_phone text, p_bank text, p_last4 text, p_enc text, p_class text, p_branch_en text, p_branch_am text, p_mobile text, p_short_code text, p_reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r payment_requests; o one_time_payees; n one_time_payees; k record; v_id uuid; why text := btrim(coalesce(p_reason, ''));
BEGIN
  IF app_user_id() IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501'; END IF;
  IF length(why) < 3 THEN RAISE EXCEPTION 'a reason is required' USING ERRCODE = '23514'; END IF;
  IF NOT app_can_see_request(p_request) THEN RAISE EXCEPTION 'request not found' USING ERRCODE = 'P0002'; END IF;
  r := wf_lock(p_request, p_expected_version);
  IF r.debtor_company_id NOT IN (SELECT app_permitted_companies('payment_request:update')) THEN RAISE EXCEPTION 'only an Accountant of this company can correct where a payment goes' USING ERRCODE = '42501'; END IF;
  IF r.payee_type <> 'ONE_TIME' THEN RAISE EXCEPTION 'this request does not pay a one-time payee' USING ERRCODE = '23514'; END IF;
  IF r.workflow_state NOT IN ('SCHEDULED','RESERVED','VERIFIED','AUTHENTICATED') THEN
    RAISE EXCEPTION '%', CASE r.workflow_state WHEN 'DRAFT' THEN 'a draft is edited by its creator' ELSE 'this request is closed; where it was paid stays as it is' END USING ERRCODE = '42501';
  END IF;
  PERFORM assert_never_sent(r);
  IF r.payment_method IN ('CASH','CHEQUE') THEN RAISE EXCEPTION 'cash and cheque payments have no destination' USING ERRCODE = '23514'; END IF;
  SELECT * INTO o FROM one_time_payees WHERE id = one_time_current(r.one_time_payee_id);
  k := one_time_keep_number(o, p_bank, p_last4, p_enc);
  IF one_time_same(o, p_name, p_phone, k.p_bank, k.p_last4, k.p_enc, p_class, p_branch_en, p_branch_am, p_mobile, p_short_code) THEN RETURN o.id; END IF;
  v_id := one_time_payee_insert(r.debtor_company_id, p_name, p_phone, k.p_bank, k.p_last4, k.p_enc, p_class, p_branch_en, p_branch_am, p_mobile, p_short_code, o.id, why);
  SELECT * INTO n FROM one_time_payees WHERE id = v_id;
  PERFORM treasury_audit(r.debtor_company_id, 'ONE_TIME_DESTINATION_CHANGED', 'ONE_TIME_PAYEE', v_id, jsonb_build_object('request', r.id, 'state', r.workflow_state, 'previous', o.id, 'reason', why,
    'name', jsonb_build_array(o.full_name, n.full_name), 'phone', jsonb_build_array(o.phone, n.phone), 'class', jsonb_build_array(o.payee_class, n.payee_class), 'bank', jsonb_build_array(o.bank_name, n.bank_name),
    'last4', jsonb_build_array(o.account_last4, n.account_last4), 'full_number_changed', o.account_number_enc IS DISTINCT FROM n.account_number_enc, 'branch_en', jsonb_build_array(o.branch_name_en, n.branch_name_en), 'branch_am', jsonb_build_array(o.branch_name_am, n.branch_name_am),
    'mobile', jsonb_build_array(one_time_mobile(o), n.telebirr_mobile), 'short_code', jsonb_build_array(o.telebirr_short_code, n.telebirr_short_code), 'already_in_use', one_time_shared(v_id)));
  RETURN v_id;
END $$;

-- ---------- 3. The request ----------
-- A row belongs to whoever creates the request, or it corrects the request's own row (the chain), which only the workflow may put on it.
CREATE OR REPLACE FUNCTION payment_request_one_time_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o one_time_payees; corrected boolean := false;
BEGIN
  IF NEW.one_time_payee_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.one_time_payee_id IS DISTINCT FROM OLD.one_time_payee_id) THEN
    SELECT * INTO o FROM one_time_payees WHERE id = NEW.one_time_payee_id;
    corrected := TG_OP = 'UPDATE' AND OLD.workflow_state <> 'DRAFT';   -- after submission, only the end of the request's own chain, whoever entered it
    IF corrected AND NEW.one_time_payee_id IS DISTINCT FROM one_time_current(OLD.one_time_payee_id) THEN RAISE EXCEPTION 'a submitted request pays its own one-time payee, corrected or not' USING ERRCODE = '42501'; END IF;
    IF NOT corrected AND o.replaces_id IS NOT NULL THEN RAISE EXCEPTION 'a correction of a one-time payee belongs to the request it corrects' USING ERRCODE = '42501'; END IF;
    IF o.id IS NULL OR (o.created_by <> NEW.created_by AND NOT corrected) THEN
      RAISE EXCEPTION 'one-time payee details must be entered by the person who creates the request' USING ERRCODE = '42501';
    END IF;
    PERFORM treasury_audit(NEW.debtor_company_id, 'REQUEST_ONE_TIME_PAYEE_SET', 'PAYMENT_REQUEST', NEW.id,
      jsonb_build_object('one_time_payee_id', o.id, 'previous', CASE WHEN TG_OP = 'UPDATE' THEN OLD.one_time_payee_id END,
                         'name', o.full_name, 'phone', o.phone, 'class', o.payee_class, 'bank', o.bank_name, 'account_last4', o.account_last4, 'mobile', o.telebirr_mobile, 'short_code', o.telebirr_short_code));
  END IF;
  RETURN NEW;
END $$;
-- As 20261125000100; a one-time payee's kind of destination is chosen and never assumed.
CREATE OR REPLACE FUNCTION payment_request_destination_type() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE k text; t destination_type; moved boolean := TG_OP = 'INSERT';
BEGIN
  IF TG_OP = 'UPDATE' THEN
    moved := NEW.supplier_bank_detail_id IS DISTINCT FROM OLD.supplier_bank_detail_id OR NEW.person_payment_detail_id IS DISTINCT FROM OLD.person_payment_detail_id
          OR NEW.payment_method IS DISTINCT FROM OLD.payment_method OR NEW.one_time_payee_id IS DISTINCT FROM OLD.one_time_payee_id OR NEW.destination_type IS DISTINCT FROM OLD.destination_type;
  END IF;
  IF NOT moved THEN RETURN NEW; END IF;
  IF NEW.payment_method IN ('CASH','CHEQUE') THEN
    IF TG_OP = 'UPDATE' AND NEW.payment_method IS DISTINCT FROM OLD.payment_method THEN NEW.destination_type := NULL; END IF;   -- it was for the method before
    PERFORM assert_destination_route(NEW.payment_method, NEW.destination_type);
    RETURN NEW;
  END IF;
  IF NEW.payee_type = 'SUPPLIER' THEN SELECT kind INTO k FROM supplier_bank_details WHERE id = NEW.supplier_bank_detail_id;
  ELSIF NEW.payee_type = 'PERSON' THEN SELECT kind INTO k FROM person_payment_details WHERE id = NEW.person_payment_detail_id;
  ELSIF TG_OP = 'UPDATE' AND NEW.payment_method IS DISTINCT FROM OLD.payment_method AND NEW.destination_type IS NOT DISTINCT FROM OLD.destination_type AND NOT destination_route_ok(NEW.payment_method, NEW.destination_type) THEN
    NEW.destination_type := NULL;   -- a one-time payee's kind is chosen, never assumed: the old choice does not fit the new method
  END IF;
  IF k IS NOT NULL THEN
    t := detail_destination_type(k);
    IF NEW.destination_type IS NULL OR (TG_OP = 'UPDATE' AND NEW.destination_type IS NOT DISTINCT FROM OLD.destination_type) THEN NEW.destination_type := t;
    ELSIF NEW.destination_type <> t THEN RAISE EXCEPTION 'the kind of destination does not match the payment details chosen' USING ERRCODE = '23514'; END IF;
  END IF;
  IF NEW.destination_type IS NOT NULL THEN PERFORM assert_destination_route(NEW.payment_method, NEW.destination_type); END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION destination_current(r payment_requests) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE r.payee_type
    WHEN 'SUPPLIER' THEN (SELECT c.id FROM supplier_bank_details d JOIN supplier_bank_details c ON c.supplier_id = d.supplier_id AND c.kind = d.kind AND c.is_current WHERE d.id = r.supplier_bank_detail_id)
    WHEN 'PERSON' THEN (SELECT c.id FROM person_payment_details d JOIN person_payment_details c ON c.person_id = d.person_id AND c.kind = d.kind AND c.is_current WHERE d.id = r.person_payment_detail_id)
    ELSE one_time_current(r.one_time_payee_id) END $$;
CREATE OR REPLACE FUNCTION destination_state(r payment_requests) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN r.payee_type = 'SUPPLIER' AND EXISTS (SELECT 1 FROM supplier_bank_details d WHERE d.id = r.supplier_bank_detail_id AND NOT d.is_active) THEN 'DEACTIVATED'
    WHEN r.payment_method IN ('CASH','CHEQUE') THEN 'NONE'
    WHEN r.payee_type = 'ONE_TIME' THEN CASE WHEN r.destination_type IS NULL OR NOT EXISTS (SELECT 1 FROM one_time_payees o WHERE o.id = r.one_time_payee_id AND one_time_has(o, r.destination_type)) THEN 'MISSING'
      WHEN one_time_current(r.one_time_payee_id) = r.one_time_payee_id THEN 'CURRENT' WHEN r.destination_confirmed_against = one_time_current(r.one_time_payee_id) THEN 'CONFIRMED' ELSE 'OUTDATED' END
    WHEN COALESCE(r.supplier_bank_detail_id, r.person_payment_detail_id) IS NULL THEN 'MISSING'
    WHEN EXISTS (SELECT 1 FROM supplier_bank_details d WHERE d.id = r.supplier_bank_detail_id AND d.is_current UNION ALL SELECT 1 FROM person_payment_details d WHERE d.id = r.person_payment_detail_id AND d.is_current) THEN 'CURRENT'
    WHEN r.destination_confirmed_against = COALESCE(destination_current(r), r.supplier_bank_detail_id, r.person_payment_detail_id) THEN 'CONFIRMED'
    ELSE 'OUTDATED' END $$;
-- The entry a one-time payee's request pays and every entry it came from: corrections and a draft's own edits carry over what they do not change (the number above all).
CREATE FUNCTION one_time_lineage(p_payee uuid) RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH RECURSIVE up(id, replaces_id, derived_from) AS (SELECT o.id, o.replaces_id, o.derived_from FROM one_time_payees o WHERE o.id = p_payee
    UNION SELECT o.id, o.replaces_id, o.derived_from FROM up JOIN one_time_payees o ON o.id IN (up.replaces_id, up.derived_from)) SELECT id FROM up $$;
-- DM12, final form. Who chose: the last to change it; everybody who ever chose the details it names now or, for a one-time payee, any entry they came from; whoever moved a cheque or cash to its
-- payee (decision 5 of 26 November 2026); and everybody who ever set the recurring payment's destination it was made with.
CREATE OR REPLACE FUNCTION destination_choosers(r payment_requests) RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  (SELECT actor_id FROM adjustment_history WHERE request_id = r.id AND field IN ('supplier_bank_detail_id','person_payment_detail_id','one_time_payee_id') ORDER BY occurred_at DESC, request_version DESC, id DESC LIMIT 1)
  UNION SELECT actor_id FROM adjustment_history WHERE request_id = r.id AND field IN ('supplier_bank_detail_id','person_payment_detail_id') AND new_value = COALESCE(r.supplier_bank_detail_id, r.person_payment_detail_id)::text
  UNION SELECT h.actor_id FROM adjustment_history h WHERE h.request_id = r.id AND h.field = 'one_time_payee_id' AND h.new_value IN (SELECT x::text FROM one_time_lineage(r.one_time_payee_id) x)
  UNION SELECT actor_id FROM adjustment_history WHERE request_id = r.id AND field = 'supplier_id' AND new_value = r.supplier_id::text
  UNION SELECT unnest(r.destination_set_by) WHERE r.payment_method IN ('TRANSFER','TELEBIRR') $$;
-- Who entered: the version it pays, or every entry of a one-time payee's lineage.
CREATE OR REPLACE FUNCTION destination_enterers(r payment_requests) RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT created_by FROM supplier_bank_details WHERE id = r.supplier_bank_detail_id AND r.payment_method IN ('TRANSFER','TELEBIRR')
  UNION SELECT created_by FROM person_payment_details WHERE id = r.person_payment_detail_id AND r.payment_method IN ('TRANSFER','TELEBIRR')
  UNION SELECT o.created_by FROM one_time_payees o WHERE o.id IN (SELECT one_time_lineage(r.one_time_payee_id)) AND r.payment_method IN ('TRANSFER','TELEBIRR') $$;
-- Who reactivated the details it pays (decision 4 of 26 November 2026).
CREATE FUNCTION destination_reactivators(r payment_requests) RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT actor_id FROM supplier_bank_detail_status_events WHERE detail_id = r.supplier_bank_detail_id AND action = 'REACTIVATED' AND r.payment_method IN ('TRANSFER','TELEBIRR') $$;
CREATE OR REPLACE FUNCTION destination_bars(r payment_requests, p_user uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN p_user IN (SELECT destination_choosers(r)) THEN 'CHOSE' WHEN p_user IN (SELECT destination_enterers(r)) THEN 'ENTERED' WHEN p_user IN (SELECT destination_reactivators(r)) THEN 'REACTIVATED' END $$;
CREATE OR REPLACE FUNCTION assert_destination_independent(r payment_requests, p_step text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE why text := destination_bars(r, app_user_id());
BEGIN
  IF why = 'CHOSE' THEN RAISE EXCEPTION 'you chose where this payment goes; someone else must % it', p_step USING ERRCODE = '42501'; END IF;
  IF why = 'ENTERED' THEN RAISE EXCEPTION 'you entered the payment details this payment goes to; someone else must % it', p_step USING ERRCODE = '42501'; END IF;
  IF why = 'REACTIVATED' THEN RAISE EXCEPTION 'you reactivated the payment details this payment goes to; someone else must % it', p_step USING ERRCODE = '42501'; END IF;
END $$;
CREATE OR REPLACE FUNCTION request_detail_label(r payment_requests) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT COALESCE((SELECT detail_label(d.kind, d.bank_name, d.account_last4, d.telebirr_short_code, d.telebirr_mobile) FROM supplier_bank_details d WHERE d.id = r.supplier_bank_detail_id),
                  (SELECT detail_label(d.kind, d.bank_name, d.account_last4, d.telebirr_short_code, d.telebirr_phone) FROM person_payment_details d WHERE d.id = r.person_payment_detail_id),
                  (SELECT one_time_label(o, r.destination_type) FROM one_time_payees o WHERE o.id = r.one_time_payee_id)) $$;
CREATE OR REPLACE FUNCTION assert_request_destination(r payment_requests) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s text; d supplier_bank_details; pd person_payment_details; o one_time_payees;
BEGIN
  IF r.payee_type = 'SUPPLIER' AND r.supplier_bank_detail_id IS NOT NULL THEN
    SELECT * INTO d FROM supplier_bank_details WHERE id = r.supplier_bank_detail_id FOR SHARE;
    IF NOT FOUND OR d.supplier_id <> r.supplier_id THEN RAISE EXCEPTION 'the payment details on this request are not this supplier''s' USING ERRCODE = '23514'; END IF;
    IF r.payment_method IN ('TRANSFER','TELEBIRR') AND detail_destination_type(d.kind) IS DISTINCT FROM r.destination_type THEN RAISE EXCEPTION 'the kind of destination does not match the payment details chosen' USING ERRCODE = '23514'; END IF;
  ELSIF r.payee_type = 'PERSON' AND r.person_payment_detail_id IS NOT NULL THEN
    SELECT * INTO pd FROM person_payment_details WHERE id = r.person_payment_detail_id FOR SHARE;
    IF NOT FOUND OR pd.person_id <> r.person_payee_id THEN RAISE EXCEPTION 'the payment details on this request are not this person''s' USING ERRCODE = '23514'; END IF;
    IF r.payment_method IN ('TRANSFER','TELEBIRR') AND detail_destination_type(pd.kind) IS DISTINCT FROM r.destination_type THEN RAISE EXCEPTION 'the kind of destination does not match the payment details chosen' USING ERRCODE = '23514'; END IF;
  ELSIF r.payee_type = 'ONE_TIME' THEN
    -- Rows never change; a correction locks the request, which every step that comes here has locked too.
    SELECT * INTO o FROM one_time_payees WHERE id = r.one_time_payee_id AND company_id = r.debtor_company_id;
    IF NOT FOUND OR btrim(o.full_name) = '' THEN RAISE EXCEPTION 'the payee name is required' USING ERRCODE = '23514'; END IF;
    IF r.payment_method IN ('TRANSFER','TELEBIRR') AND r.destination_type IS NOT NULL AND NOT one_time_has(o, r.destination_type) THEN
      RAISE EXCEPTION '%', CASE r.destination_type WHEN 'BANK_ACCOUNT' THEN 'the payee''s bank and full account number are required for a payment to a bank account' WHEN 'TELEBIRR_SHORT_CODE' THEN 'the payee''s Telebirr short code is required'
        ELSE 'the payee''s Ethiopian mobile number is required for a Telebirr payment' END USING ERRCODE = '23514';
    END IF;
  END IF;
  s := destination_state(r);
  IF s = 'DEACTIVATED' THEN
    RAISE EXCEPTION 'the supplier bank details on this request (%) were deactivated; choose the supplier''s current details', request_detail_label(r) USING ERRCODE = '23514';
  ELSIF s = 'MISSING' AND r.payee_type = 'ONE_TIME' THEN PERFORM assert_destination_route(r.payment_method, r.destination_type);
  ELSIF s = 'MISSING' THEN
    RAISE EXCEPTION '% payment details are required for a % payment; cash and cheque need none', CASE r.payee_type WHEN 'SUPPLIER' THEN 'supplier' ELSE 'this person''s' END, CASE r.payment_method WHEN 'TRANSFER' THEN 'bank transfer' ELSE 'Telebirr' END USING ERRCODE = '23514';
  ELSIF s = 'OUTDATED' THEN
    RAISE EXCEPTION 'the payment details on this request (%) are no longer the payee''s current ones; choose the current details, or have these confirmed by verification and authorization', request_detail_label(r) USING ERRCODE = '23514';
  END IF;
END $$;
-- As 20261125000200; what a one-time payee needs is checked with the destination.
CREATE OR REPLACE FUNCTION assert_submittable(p_request uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r payment_requests; n int; s numeric;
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
-- As 20261125000200, for one-time payees too: p_detail is the end of the request's own chain, p_type the kind (also another kind of the same entry while nothing is authorized).
DROP FUNCTION wf_change_destination(uuid, integer, uuid, text);
CREATE FUNCTION wf_change_destination(p_request uuid, p_expected_version integer, p_detail uuid, p_reason text, p_type destination_type DEFAULT NULL) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
    SELECT kind, person_id = r.person_payee_id AND is_current INTO k, mine FROM person_payment_details WHERE id = p_detail;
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

-- What a reviewer's adjustment of the destination did, in words (the independent review): wf_adjust records ids only. A change by wf_change_destination is audited by itself.
CREATE FUNCTION adjustment_destination_audited() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o supplier_bank_details; n supplier_bank_details;
BEGIN
  SELECT * INTO o FROM supplier_bank_details WHERE id::text = NEW.old_value; SELECT * INTO n FROM supplier_bank_details WHERE id::text = NEW.new_value;
  PERFORM treasury_audit((SELECT debtor_company_id FROM payment_requests WHERE id = NEW.request_id), 'REQUEST_DESTINATION_ADJUSTED', 'PAYMENT_REQUEST', NEW.request_id, jsonb_build_object(
    'destination', jsonb_build_array(detail_label(o.kind, o.bank_name, o.account_last4, o.telebirr_short_code, o.telebirr_mobile), detail_label(n.kind, n.bank_name, n.account_last4, n.telebirr_short_code, n.telebirr_mobile)),
    'kind', jsonb_build_array(o.kind, n.kind), 'stage', NEW.workflow_stage, 'reason', NEW.reason));
  RETURN NULL;
END $$;
CREATE TRIGGER adjustment_history_destination_audited AFTER INSERT ON adjustment_history FOR EACH ROW WHEN (NEW.field = 'supplier_bank_detail_id' AND NEW.workflow_stage <> 'SUBMISSION') EXECUTE FUNCTION adjustment_destination_audited();

-- Why an authorized payment must not be sent now: HELD, OUTDATED or DEACTIVATED; NULL when nothing stops it. Internal.
CREATE FUNCTION payment_stop_reason(r payment_requests) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN r.workflow_state <> 'AUTHENTICATED' THEN NULL WHEN r.destination_review IS NOT NULL THEN 'HELD'
    WHEN r.cheque_no IS NULL AND r.bank_reference IS NULL AND r.bank_processed_at IS NULL AND destination_state(r) IN ('OUTDATED','DEACTIVATED') THEN destination_state(r) END $$;
-- The version of an outstanding payment, for whoever records the account's balance checks: a check made from a page opened before a change is refused.
CREATE FUNCTION outstanding_version(p_request uuid) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT r.version FROM payment_requests r WHERE r.id = p_request AND r.workflow_state = 'AUTHENTICATED' AND (app_can_snapshot(r.debit_account_id) OR app_can_see_request(r.id)) $$;
-- A balance check (20261107000000), now with the version of every payment the page showed, and a reason for ticking one that must not be sent now (decisions of 26 November 2026).
DROP FUNCTION record_opening_balance(uuid, numeric, uuid[], uuid[]); DROP FUNCTION record_balance_check(uuid, numeric, uuid[], uuid[]);
CREATE OR REPLACE FUNCTION record_figure_checks(p_account uuid, p_ticked uuid[], p_shown uuid[], p_versions integer[], p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE x record; why text := btrim(coalesce(p_reason, ''));
BEGIN
  -- The payments it changes, held as they are until it commits; then, under that lock, the versions the page had.
  PERFORM 1 FROM payment_requests WHERE id = ANY (COALESCE(p_shown, '{}') || COALESCE(p_ticked, '{}')) ORDER BY id FOR UPDATE;
  IF p_versions IS NOT NULL THEN
    IF p_shown IS NULL OR cardinality(p_versions) <> cardinality(p_shown) THEN RAISE EXCEPTION 'the page did not say which versions it showed' USING ERRCODE = '22023'; END IF;
    IF EXISTS (SELECT 1 FROM unnest(p_shown, p_versions) s(id, v) JOIN payment_requests r ON r.id = s.id WHERE r.version <> s.v) THEN
      RAISE EXCEPTION 'the list of outstanding payments has changed since this page was opened; open it again and review the ticks' USING ERRCODE = '40001';
    END IF;
  END IF;
  FOR x IN SELECT r.id, r.debtor_company_id, payment_stop_reason(r) AS stop FROM payment_requests r WHERE r.id = ANY (COALESCE(p_ticked, '{}')) AND payment_stop_reason(r) IS NOT NULL LOOP
    IF length(why) < 3 THEN RAISE EXCEPTION 'say why a payment that is held, or whose details changed or were deactivated, is ticked as processed' USING ERRCODE = '23514'; END IF;
    PERFORM treasury_audit(x.debtor_company_id, 'STOPPED_PAYMENT_TICKED', 'PAYMENT_REQUEST', x.id, jsonb_build_object('reason', why, 'stopped', x.stop, 'account', p_account));
  END LOOP;
END $$;
CREATE FUNCTION record_opening_balance(p_account uuid, p_figure numeric, p_processed uuid[] DEFAULT '{}', p_shown uuid[] DEFAULT NULL, p_versions integer[] DEFAULT NULL, p_reason text DEFAULT NULL) RETURNS bank_balance_history
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF app_user_id() IS NULL OR NOT app_can_snapshot(p_account) THEN RAISE EXCEPTION 'you may not update the balance of this account' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM company_bank_accounts WHERE id = p_account FOR UPDATE;
  PERFORM record_figure_checks(p_account, p_processed, p_shown, p_versions, p_reason);
  RETURN record_figure('OPENING', p_account, p_figure, p_processed, p_shown);
END $$;
CREATE FUNCTION record_balance_check(p_account uuid, p_figure numeric, p_processed uuid[] DEFAULT '{}', p_shown uuid[] DEFAULT NULL, p_versions integer[] DEFAULT NULL, p_reason text DEFAULT NULL) RETURNS bank_balance_history
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF app_user_id() IS NULL OR NOT app_can_snapshot(p_account) THEN RAISE EXCEPTION 'you may not update the balance of this account' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM company_bank_accounts WHERE id = p_account FOR UPDATE;
  PERFORM record_figure_checks(p_account, p_processed, p_shown, p_versions, p_reason);
  RETURN record_figure('CHECK', p_account, p_figure, p_processed, p_shown);
END $$;
REVOKE EXECUTE ON FUNCTION record_figure_checks(uuid, uuid[], uuid[], integer[], text), record_opening_balance(uuid, numeric, uuid[], uuid[], integer[], text), record_balance_check(uuid, numeric, uuid[], uuid[], integer[], text),
  payment_stop_reason(payment_requests), outstanding_version(uuid), adjustment_destination_audited(), one_time_lineage(uuid), destination_reactivators(payment_requests) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION record_opening_balance(uuid, numeric, uuid[], uuid[], integer[], text), record_balance_check(uuid, numeric, uuid[], uuid[], integer[], text), outstanding_version(uuid) TO abig_app;

-- Decision 7 of 26 November 2026: a shared wallet's mobile number and short code are seen with full access to it, like a shared bank account's number (DM4). Others see their last digits.
-- One that is not shared is seen as before, by whoever may see the account.
REVOKE SELECT (wallet_phone, wallet_short_code) ON company_bank_accounts FROM abig_app;
CREATE FUNCTION app_wallet_phone(p_account uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN NOT app_account_shared(a.id) OR app_account_access(a.id) = 'FULL' THEN a.wallet_phone ELSE '••••' || right(a.wallet_phone, 4) END
    FROM company_bank_accounts a WHERE a.id = p_account AND a.wallet_phone IS NOT NULL AND app_can_see_account(a.id) $$;
CREATE FUNCTION app_wallet_short_code(p_account uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN NOT app_account_shared(a.id) OR app_account_access(a.id) = 'FULL' THEN a.wallet_short_code ELSE '••••' || right(a.wallet_short_code, 2) END
    FROM company_bank_accounts a WHERE a.id = p_account AND a.wallet_short_code IS NOT NULL AND app_can_see_account(a.id) $$;
REVOKE EXECUTE ON FUNCTION app_wallet_phone(uuid), app_wallet_short_code(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_wallet_phone(uuid), app_wallet_short_code(uuid) TO abig_app;

-- An authorized payment that must not be sent now: HELD, OUTDATED or DEACTIVATED. For its company's members, and, only that it is held, for whoever records the account's balance checks.
CREATE FUNCTION payment_stopped(p_request uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN x.why IS NULL THEN NULL WHEN x.company IN (SELECT app_member_companies()) AND app_can_see_request(p_request) THEN x.why WHEN app_can_snapshot(x.account) THEN 'HELD' END
    FROM (SELECT r.debtor_company_id AS company, r.debit_account_id AS account,
                 CASE WHEN r.destination_review IS NOT NULL THEN 'HELD' WHEN r.cheque_no IS NULL AND r.bank_reference IS NULL AND r.bank_processed_at IS NULL AND destination_state(r) IN ('OUTDATED','DEACTIVATED') THEN destination_state(r) END AS why
            FROM payment_requests r WHERE r.id = p_request AND r.workflow_state = 'AUTHENTICATED') x $$;
REVOKE EXECUTE ON FUNCTION payment_stopped(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION payment_stopped(uuid) TO abig_app;

REVOKE EXECUTE ON FUNCTION one_time_mobile(one_time_payees), one_time_has(one_time_payees, destination_type), one_time_label(one_time_payees, destination_type), one_time_current(uuid), app_can_see_one_time(uuid), one_time_shared(uuid),
  one_time_payee_insert(uuid, text, text, text, text, text, text, text, text, text, text, uuid, text, uuid), one_time_payee_create(uuid, text, text, text, text, text, text, text, text, text, text), one_time_keep_number(one_time_payees, text, text, text),
  one_time_same(one_time_payees, text, text, text, text, text, text, text, text, text, text), one_time_payee_revise(uuid, text, text, text, text, text, text, text, text, text, text),
  one_time_payee_correct(uuid, integer, text, text, text, text, text, text, text, text, text, text, text), wf_change_destination(uuid, integer, uuid, text, destination_type) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_can_see_one_time(uuid), one_time_shared(uuid), one_time_payee_create(uuid, text, text, text, text, text, text, text, text, text, text), one_time_payee_revise(uuid, text, text, text, text, text, text, text, text, text, text),
  one_time_payee_correct(uuid, integer, text, text, text, text, text, text, text, text, text, text, text), wf_change_destination(uuid, integer, uuid, text, destination_type) TO abig_app;
