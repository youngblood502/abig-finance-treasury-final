-- ABIG-PMS Phase 2a: destination types, short codes, branches and Amharic bank names. Additive: nothing that is paid today is paid differently.
-- Register section 12b (DM1-DM11); 01 sections 2-5; 03 sections 1-5.
--   1. Three identifiers kept apart: bank account, Telebirr short code, Telebirr mobile. Short code: not empty, no whitespace, nothing more (R4).
--   2. payment_requests and recurring_payment_templates name the kind of destination. Existing rows get it from what they already point to; a row whose
--      kind cannot be read from it is never guessed: a draft stays empty and is listed, anything further stops the migration.
--   3. Suppliers' and people's details get a kind (existing supplier details are bank details), codes and branches; a company's wallet may have a short code.
--   4. banks.name_am, entered by Accountants and administrators, audited (DM9).
-- One-time payees are not touched here.
DO $$
DECLARE n int; m int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'payment_requests' AND column_name = 'schedule_held_version') THEN
    RAISE EXCEPTION '20261124000200_person_deactivation_hardening has not been applied; stopping before anything is changed';
  END IF;
  IF to_regtype('public.destination_type') IS NOT NULL OR EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND column_name IN ('destination_type','telebirr_short_code','wallet_short_code','name_am')) THEN
    RAISE EXCEPTION 'part of this migration is already there; stopping before anything is changed';
  END IF;
  -- What the approved backfill cannot read (03 section 1). None can exist: submitting has always required these.
  SELECT count(*) INTO n FROM payment_requests r LEFT JOIN person_payment_details d ON d.id = r.person_payment_detail_id LEFT JOIN one_time_payees o ON o.id = r.one_time_payee_id
   WHERE r.workflow_state NOT IN ('DRAFT','CANCELLED') AND (
         (r.payment_method = 'TRANSFER' AND r.payee_type = 'PERSON' AND d.kind IS DISTINCT FROM 'BANK')
      OR (r.payment_method = 'TELEBIRR' AND r.payee_type = 'PERSON' AND d.kind IS DISTINCT FROM 'TELEBIRR')
      OR (r.payment_method = 'TELEBIRR' AND r.payee_type = 'ONE_TIME' AND coalesce(o.phone, '') !~ '^\+251[79][0-9]{8}$'));
  IF n > 0 THEN RAISE EXCEPTION '% submitted request(s) have a destination that cannot be read from what they point to; resolve them first (03 section 12); stopping before anything is changed', n; END IF;
  SELECT count(*) INTO m FROM payment_requests r JOIN person_payment_details d ON d.id = r.person_payment_detail_id WHERE r.payment_method = 'TRANSFER' AND d.kind = 'TELEBIRR';
  IF m > 0 THEN RAISE EXCEPTION '% bank transfer(s) point to a Telebirr mobile; stopping before anything is changed', m; END IF;
END $$;

-- Nothing is written to these tables while this runs: what the gate counts is what the backfill sees (the independent review, finding A).
LOCK TABLE payment_requests, supplier_bank_details, person_payment_details IN SHARE ROW EXCLUSIVE MODE;
-- The release gate (decision of 25 November 2026, register section 12b, DM13): details that were never verified or were rejected do not become current by this release. They are verified, or
-- replaced by verified ones, in the application before it; nothing is activated or changed here. The list: ops/destination-preflight.sql.
DO $$
DECLARE n int;
BEGIN
  SELECT (SELECT count(*) FROM (SELECT DISTINCT ON (supplier_id) status FROM supplier_bank_details WHERE is_active AND status <> 'SUPERSEDED' ORDER BY supplier_id, version DESC) s WHERE s.status IN ('PENDING','REJECTED'))
       + (SELECT count(*) FROM (SELECT DISTINCT ON (person_id, kind) status FROM person_payment_details WHERE status <> 'SUPERSEDED' ORDER BY person_id, kind, version DESC) p WHERE p.status IN ('PENDING','REJECTED')) INTO n;
  IF n > 0 THEN RAISE EXCEPTION '% version(s) of payment details that were never verified or were rejected would become current; verify them, or enter and verify others, in the application before this release (ops/destination-preflight.sql lists them); stopping before anything is changed', n; END IF;
END $$;

-- ---------- 1. Identifiers and routes ----------
CREATE TYPE destination_type AS ENUM ('BANK_ACCOUNT', 'TELEBIRR_SHORT_CODE', 'TELEBIRR_MOBILE');
-- R4: required, no whitespace of any kind (Unicode spaces and zero-width ones included). No length, prefix or number rule.
CREATE FUNCTION valid_short_code(p text) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$ SELECT coalesce(p, '') <> '' AND p !~ '[\s\u0085  ᠎ -‍    ⁠　﻿]' $$;
-- The kinds used on details. A person's TELEBIRR has always meant a mobile number.
CREATE FUNCTION detail_destination_type(p_kind text) RETURNS destination_type LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp
AS $$ SELECT CASE p_kind WHEN 'BANK' THEN 'BANK_ACCOUNT'::destination_type WHEN 'TELEBIRR_SHORT_CODE' THEN 'TELEBIRR_SHORT_CODE'::destination_type
                         WHEN 'TELEBIRR' THEN 'TELEBIRR_MOBILE'::destination_type WHEN 'TELEBIRR_MOBILE' THEN 'TELEBIRR_MOBILE'::destination_type END $$;
-- The approved routes. Cash and cheque have no destination type.
CREATE FUNCTION destination_route_ok(p_method payment_method, p_type destination_type) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp
AS $$ SELECT CASE p_method WHEN 'TRANSFER' THEN p_type IN ('BANK_ACCOUNT','TELEBIRR_SHORT_CODE') WHEN 'TELEBIRR' THEN p_type IS NOT NULL ELSE p_type IS NULL END $$;

-- ---------- 2. Details ----------
ALTER TABLE supplier_bank_details
  ADD COLUMN kind text NOT NULL DEFAULT 'BANK' CONSTRAINT supplier_bank_details_kind_check CHECK (kind IN ('BANK','TELEBIRR_SHORT_CODE','TELEBIRR_MOBILE')),
  ADD COLUMN telebirr_short_code text, ADD COLUMN telebirr_mobile text, ADD COLUMN branch_name_en text, ADD COLUMN branch_name_am text,
  ALTER COLUMN bank_name DROP NOT NULL, ALTER COLUMN account_last4 DROP NOT NULL;
ALTER TABLE supplier_bank_details ADD CONSTRAINT supplier_bank_details_kind_chk CHECK (
     (kind = 'BANK' AND btrim(coalesce(bank_name, '')) <> '' AND account_last4 IS NOT NULL AND telebirr_short_code IS NULL AND telebirr_mobile IS NULL)
  OR (kind = 'TELEBIRR_SHORT_CODE' AND valid_short_code(telebirr_short_code) AND telebirr_mobile IS NULL AND bank_name IS NULL AND account_last4 IS NULL AND account_number_enc IS NULL)
  OR (kind = 'TELEBIRR_MOBILE' AND coalesce(telebirr_mobile, '') ~ '^\+251[79][0-9]{8}$' AND telebirr_short_code IS NULL AND bank_name IS NULL AND account_last4 IS NULL AND account_number_enc IS NULL)),
  ADD CONSTRAINT supplier_bank_details_branch_chk CHECK ((branch_name_en IS NULL AND branch_name_am IS NULL) OR (kind = 'BANK' AND btrim(coalesce(branch_name_en, 'x')) <> '' AND btrim(coalesce(branch_name_am, 'x')) <> ''));

ALTER TABLE person_payment_details ADD COLUMN telebirr_short_code text, ADD COLUMN branch_name_en text, ADD COLUMN branch_name_am text,
  DROP CONSTRAINT person_payment_details_kind_check, DROP CONSTRAINT person_payment_details_kind_chk;
ALTER TABLE person_payment_details
  ADD CONSTRAINT person_payment_details_kind_check CHECK (kind IN ('BANK','TELEBIRR','TELEBIRR_SHORT_CODE')),
  ADD CONSTRAINT person_payment_details_kind_chk CHECK (
     (kind = 'BANK' AND btrim(coalesce(bank_name, '')) <> '' AND coalesce(account_last4, '') ~ '^[0-9]{4}$' AND telebirr_phone IS NULL AND telebirr_short_code IS NULL)
  OR (kind = 'TELEBIRR' AND coalesce(telebirr_phone, '') ~ '^\+251[79][0-9]{8}$' AND bank_name IS NULL AND account_last4 IS NULL AND telebirr_short_code IS NULL)
  OR (kind = 'TELEBIRR_SHORT_CODE' AND valid_short_code(telebirr_short_code) AND telebirr_phone IS NULL AND bank_name IS NULL AND account_last4 IS NULL)),
  ADD CONSTRAINT person_payment_details_branch_chk CHECK ((branch_name_en IS NULL AND branch_name_am IS NULL) OR (kind = 'BANK' AND btrim(coalesce(branch_name_en, 'x')) <> '' AND btrim(coalesce(branch_name_am, 'x')) <> ''));

-- A company's own wallet: a mobile number, a short code, or both. Each is unique among own wallets.
ALTER TABLE company_bank_accounts ADD COLUMN wallet_short_code text, ADD COLUMN branch_name_en text, ADD COLUMN branch_name_am text, DROP CONSTRAINT company_bank_accounts_kind_chk;
ALTER TABLE company_bank_accounts
  ADD CONSTRAINT company_bank_accounts_kind_chk CHECK (
     (account_kind = 'BANK' AND bank_id IS NOT NULL AND account_last4 IS NOT NULL AND wallet_phone IS NULL AND wallet_short_code IS NULL)
  OR (account_kind = 'WALLET' AND (wallet_phone IS NOT NULL OR wallet_short_code IS NOT NULL) AND bank_id IS NULL AND account_last4 IS NULL)
  OR (account_kind = 'CASH' AND bank_id IS NULL AND account_last4 IS NULL AND wallet_phone IS NULL AND wallet_short_code IS NULL)),
  ADD CONSTRAINT company_bank_accounts_short_code_chk CHECK (wallet_short_code IS NULL OR valid_short_code(wallet_short_code)),
  ADD CONSTRAINT company_bank_accounts_branch_chk CHECK ((branch_name_en IS NULL AND branch_name_am IS NULL) OR (account_kind = 'BANK' AND btrim(coalesce(branch_name_en, 'x')) <> '' AND btrim(coalesce(branch_name_am, 'x')) <> ''));
CREATE UNIQUE INDEX company_bank_accounts_wallet_short_code ON company_bank_accounts (wallet_short_code) WHERE wallet_short_code IS NOT NULL;

ALTER TABLE banks ADD COLUMN name_am text CONSTRAINT banks_name_am_chk CHECK (btrim(name_am) <> '' AND length(name_am) <= 120);

-- ---------- 3. Requests and templates ----------
ALTER TABLE payment_requests ADD COLUMN destination_type destination_type;
ALTER TABLE recurring_payment_templates ADD COLUMN destination_type destination_type;
-- The approved meaning of existing rows (03 sections 1 and 2). Only this column changes: no version, no date, no event, no figure.
ALTER TABLE payment_requests DISABLE TRIGGER USER;
UPDATE payment_requests r SET destination_type = CASE
    WHEN r.payment_method NOT IN ('TRANSFER','TELEBIRR') THEN NULL
    WHEN r.payee_type = 'SUPPLIER' THEN 'BANK_ACCOUNT'::destination_type          -- transfer, and wallet to bank account, the meaning Telebirr to a supplier has had
    WHEN r.payee_type = 'PERSON' THEN (SELECT detail_destination_type(d.kind) FROM person_payment_details d WHERE d.id = r.person_payment_detail_id)
    WHEN r.payment_method = 'TRANSFER' THEN 'BANK_ACCOUNT'::destination_type
    ELSE (SELECT 'TELEBIRR_MOBILE'::destination_type FROM one_time_payees o WHERE o.id = r.one_time_payee_id AND o.phone ~ '^\+251[79][0-9]{8}$') END
 WHERE r.payment_method IN ('TRANSFER','TELEBIRR');
ALTER TABLE payment_requests ENABLE TRIGGER USER;
UPDATE recurring_payment_templates SET destination_type = CASE WHEN payment_method = 'TRANSFER' OR payee_type = 'SUPPLIER' THEN 'BANK_ACCOUNT'::destination_type ELSE 'TELEBIRR_MOBILE'::destination_type END
 WHERE payment_method IN ('TRANSFER','TELEBIRR');

-- The kind of destination follows the details a request points to; it can never disagree with them.
CREATE FUNCTION payment_request_destination_type() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE k text; t destination_type; moved boolean := TG_OP = 'INSERT';
BEGIN
  IF TG_OP = 'UPDATE' THEN
    moved := NEW.supplier_bank_detail_id IS DISTINCT FROM OLD.supplier_bank_detail_id OR NEW.person_payment_detail_id IS DISTINCT FROM OLD.person_payment_detail_id
          OR NEW.payment_method IS DISTINCT FROM OLD.payment_method OR NEW.one_time_payee_id IS DISTINCT FROM OLD.one_time_payee_id OR NEW.destination_type IS DISTINCT FROM OLD.destination_type;
  END IF;
  IF NOT moved THEN RETURN NEW; END IF;
  IF NEW.payment_method IN ('CASH','CHEQUE') THEN
    IF TG_OP = 'UPDATE' AND NEW.payment_method IS DISTINCT FROM OLD.payment_method THEN NEW.destination_type := NULL; END IF;   -- it was for the method before
    RETURN NEW;
  END IF;
  IF NEW.payee_type = 'SUPPLIER' THEN SELECT kind INTO k FROM supplier_bank_details WHERE id = NEW.supplier_bank_detail_id;
  ELSIF NEW.payee_type = 'PERSON' THEN SELECT kind INTO k FROM person_payment_details WHERE id = NEW.person_payment_detail_id;
  ELSIF NEW.destination_type IS NULL OR (TG_OP = 'UPDATE' AND NEW.payment_method IS DISTINCT FROM OLD.payment_method AND NEW.destination_type IS NOT DISTINCT FROM OLD.destination_type) THEN
    NEW.destination_type := CASE NEW.payment_method WHEN 'TRANSFER' THEN 'BANK_ACCOUNT'::destination_type ELSE 'TELEBIRR_MOBILE'::destination_type END;   -- the one destination a one-time payee has for each method
  END IF;
  IF k IS NOT NULL THEN
    t := detail_destination_type(k);
    IF NEW.destination_type IS NULL OR (TG_OP = 'UPDATE' AND NEW.destination_type IS NOT DISTINCT FROM OLD.destination_type) THEN NEW.destination_type := t;
    ELSIF NEW.destination_type <> t THEN RAISE EXCEPTION 'the kind of destination does not match the payment details chosen' USING ERRCODE = '23514'; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION payment_request_destination_type() FROM PUBLIC;
CREATE TRIGGER payment_requests_destination_type BEFORE INSERT OR UPDATE ON payment_requests FOR EACH ROW EXECUTE FUNCTION payment_request_destination_type();
GRANT SELECT (destination_type), INSERT (destination_type), UPDATE (destination_type) ON payment_requests TO abig_app;
GRANT SELECT (kind, telebirr_short_code, telebirr_mobile, branch_name_en, branch_name_am) ON supplier_bank_details TO abig_app;
GRANT SELECT (telebirr_short_code, branch_name_en, branch_name_am) ON person_payment_details TO abig_app;
GRANT SELECT (wallet_short_code, branch_name_en, branch_name_am) ON company_bank_accounts TO abig_app;
-- Guards, so that what was added cannot be edited on an existing version (they compare every column, so nothing else is needed for details).

CREATE OR REPLACE FUNCTION request_snapshot(p_request uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('scheduled_for', r.scheduled_for, 'total_amount', r.total_amount, 'debit_account_id', r.debit_account_id, 'payment_method', r.payment_method, 'destination_type', r.destination_type,
           'supplier_id', r.supplier_id, 'supplier_bank_detail_id', r.supplier_bank_detail_id, 'person_payee_id', r.person_payee_id, 'person_payment_detail_id', r.person_payment_detail_id,
           'one_time_payee_id', r.one_time_payee_id,
           'invoice_ref', r.invoice_ref, 'invoice_date', r.invoice_date, 'priority', r.priority, 'description', r.description,
           'installments', COALESCE((SELECT jsonb_agg(jsonb_build_object('seq', i.seq, 'due_date', i.due_date, 'amount', i.amount) ORDER BY i.seq) FROM payment_installments i WHERE i.request_id = r.id), '[]'::jsonb))
    FROM payment_requests r WHERE r.id = p_request $$;

-- ---------- 4. A company's own accounts, and bank names ----------
CREATE FUNCTION clean_label(p text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT NULLIF(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g'), '') $$;

-- A wallet with a mobile number, a short code, or both. The function for a mobile number alone stays.
CREATE FUNCTION register_wallet_account(p_owner uuid, p_label text, p_phone text, p_short_code text, p_buffer numeric) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; v_phone text := CASE WHEN btrim(coalesce(p_phone, '')) = '' THEN NULL ELSE normalize_et_phone(p_phone) END; v_code text := NULLIF(p_short_code, '');
BEGIN
  IF app_user_id() IS NULL OR NOT app_has_permission(p_owner, 'bank_account:manage') THEN RAISE EXCEPTION 'you may not register accounts for this company' USING ERRCODE = '42501'; END IF;
  IF length(btrim(coalesce(p_label, ''))) = 0 THEN RAISE EXCEPTION 'the account name is required' USING ERRCODE = '23514'; END IF;
  IF COALESCE(p_buffer, 0) < 0 THEN RAISE EXCEPTION 'the minimum buffer cannot be negative' USING ERRCODE = '23514'; END IF;
  IF v_phone IS NULL AND v_code IS NULL THEN RAISE EXCEPTION 'a wallet needs a mobile number or a short code' USING ERRCODE = '23514'; END IF;
  IF v_code IS NOT NULL AND NOT valid_short_code(v_code) THEN RAISE EXCEPTION 'a short code has no spaces' USING ERRCODE = '23514'; END IF;
  INSERT INTO company_bank_accounts (account_kind, account_label, wallet_phone, wallet_short_code, min_buffer)
  VALUES ('WALLET', btrim(p_label), v_phone, v_code, COALESCE(p_buffer, 0)) RETURNING id INTO v_id;
  INSERT INTO company_bank_account_access (account_id, company_id, is_owner, permissions, granted_by) VALUES (v_id, p_owner, true, ARRAY['USE','RECORD_SNAPSHOT'], app_user_id());
  PERFORM treasury_audit(p_owner, 'WALLET_ACCOUNT_REGISTERED', 'BANK_ACCOUNT', v_id, jsonb_build_object('label', p_label, 'phone', v_phone, 'short_code', v_code));
  RETURN v_id;
END $$;

-- A company's own bank account: its branch, in English and Amharic. Empty means Head Office when a letter is printed; Head Office is never stored.
CREATE FUNCTION account_set_branch(p_account uuid, p_en text, p_am text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a company_bank_accounts; o uuid := account_owner_company(p_account);
BEGIN
  IF app_user_id() IS NULL OR o IS NULL OR NOT (app_has_permission(o, 'bank_account:manage') OR app_has_permission(o, 'payment_request:update')) THEN
    RAISE EXCEPTION 'only an Accountant or a manager of the company that owns this account can change its branch' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO a FROM company_bank_accounts WHERE id = p_account FOR UPDATE;
  IF a.account_kind <> 'BANK' THEN RAISE EXCEPTION 'only a bank account has a branch' USING ERRCODE = '23514'; END IF;
  PERFORM assert_branch(p_en, p_am);
  IF clean_label(p_en) IS NOT DISTINCT FROM a.branch_name_en AND clean_label(p_am) IS NOT DISTINCT FROM a.branch_name_am THEN RAISE EXCEPTION 'nothing was changed' USING ERRCODE = '23514'; END IF;
  UPDATE company_bank_accounts SET branch_name_en = clean_label(p_en), branch_name_am = clean_label(p_am) WHERE id = p_account;
  PERFORM treasury_audit(o, 'ACCOUNT_BRANCH_SET', 'BANK_ACCOUNT', p_account,
    jsonb_build_object('branch_en', jsonb_build_array(a.branch_name_en, clean_label(p_en)), 'branch_am', jsonb_build_array(a.branch_name_am, clean_label(p_am))));
END $$;
CREATE FUNCTION assert_branch(p_en text, p_am text) RETURNS void LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF length(coalesce(p_en, '')) > 120 OR length(coalesce(p_am, '')) > 120 THEN RAISE EXCEPTION 'the branch name is too long' USING ERRCODE = '23514'; END IF;
  IF lower(coalesce(clean_label(p_en), '')) IN ('head office', 'headoffice', 'head-office') OR coalesce(clean_label(p_am), '') = 'ዋና መስሪያ ቤት' THEN
    RAISE EXCEPTION 'leave the branch empty for the Head Office: it is printed by itself when no branch is recorded' USING ERRCODE = '23514';
  END IF;
END $$;

-- DM9. A bank used on a destination may have no record yet; naming it creates one. Accountants of any company and administrators, because bank names are shared.
CREATE FUNCTION bank_set_amharic_name(p_name text, p_name_am text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE b banks; am text := clean_label(p_name_am); v_name text := btrim(coalesce(p_name, ''));
BEGIN
  IF app_user_id() IS NULL OR NOT (app_is_admin() OR app_has_role_anywhere('ACCOUNTANT')) THEN RAISE EXCEPTION 'only an Accountant or a system administrator can enter a bank''s Amharic name' USING ERRCODE = '42501'; END IF;
  IF am IS NULL THEN RAISE EXCEPTION 'enter the bank''s name in Amharic' USING ERRCODE = '23514'; END IF;
  IF length(am) > 120 THEN RAISE EXCEPTION 'the bank name is too long' USING ERRCODE = '23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM banks WHERE name = v_name) THEN
    IF NOT EXISTS (SELECT 1 FROM supplier_bank_details WHERE btrim(bank_name) = v_name UNION ALL SELECT 1 FROM person_payment_details WHERE btrim(bank_name) = v_name UNION ALL SELECT 1 FROM one_time_payees WHERE btrim(bank_name) = v_name) THEN
      RAISE EXCEPTION 'bank not found' USING ERRCODE = 'P0002';
    END IF;
    INSERT INTO banks (name) VALUES (v_name) ON CONFLICT (name) DO NOTHING;
  END IF;
  SELECT * INTO b FROM banks WHERE name = v_name FOR UPDATE;
  IF b.name_am IS NOT DISTINCT FROM am THEN RAISE EXCEPTION 'nothing was changed' USING ERRCODE = '23514'; END IF;
  UPDATE banks SET name_am = am WHERE id = b.id;
  PERFORM treasury_audit(NULL, 'BANK_AMHARIC_NAME_SET', 'BANK', b.id, jsonb_build_object('bank', b.name, 'name_am', jsonb_build_array(b.name_am, am)));
END $$;
-- The banks a person can name: those recorded, and those on destinations this person may read. Row-level security applies (not a definer function).
CREATE FUNCTION bank_names() RETURNS TABLE (name text, name_am text) LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT x.n, b.name_am FROM (SELECT banks.name AS n FROM banks WHERE is_active UNION SELECT btrim(bank_name) FROM supplier_bank_details WHERE bank_name IS NOT NULL
                              UNION SELECT btrim(bank_name) FROM person_payment_details WHERE bank_name IS NOT NULL) x LEFT JOIN banks b ON b.name = x.n ORDER BY x.n $$;

REVOKE EXECUTE ON FUNCTION valid_short_code(text), detail_destination_type(text), destination_route_ok(payment_method, destination_type), clean_label(text), assert_branch(text, text),
  register_wallet_account(uuid, text, text, text, numeric), account_set_branch(uuid, text, text), bank_set_amharic_name(text, text), bank_names() FROM PUBLIC;
-- The checks above call the first three as whoever writes the row.
GRANT EXECUTE ON FUNCTION valid_short_code(text), detail_destination_type(text), destination_route_ok(payment_method, destination_type) TO abig_app, abig_worker;
GRANT EXECUTE ON FUNCTION register_wallet_account(uuid, text, text, text, numeric), account_set_branch(uuid, text, text), bank_set_amharic_name(text, text), bank_names() TO abig_app;
