-- ABIG-PMS Phase 2b: the approved routes, at the database. Bank to a bank account or a Telebirr short code, never to a Telebirr mobile. Wallet to any of the three.
-- Cash and cheque have no destination type. Nothing about who verifies payment details changes here (20261125000200).
--   1. A check on requests and on recurring templates, validated against every row.
--   2. A request cannot leave its draft without a destination, and a recurring payment names its own.
DO $$
DECLARE n int;
BEGIN
  IF to_regprocedure('public.destination_route_ok(payment_method, destination_type)') IS NULL THEN
    RAISE EXCEPTION '20261125000000_destination_structure has not been applied; stopping before anything is changed';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_requests_route_chk') THEN RAISE EXCEPTION 'the route checks are already there; stopping before anything is changed'; END IF;
  SELECT count(*) INTO n FROM payment_requests WHERE (destination_type IS NOT NULL AND NOT destination_route_ok(payment_method, destination_type))
     OR (payment_method IN ('TRANSFER','TELEBIRR') AND destination_type IS NULL AND workflow_state NOT IN ('DRAFT','CANCELLED'));
  IF n > 0 THEN RAISE EXCEPTION '% request(s) have a route that is not allowed or no destination (03 section 12); stopping before anything is changed', n; END IF;
  SELECT count(*) INTO n FROM recurring_payment_templates WHERE NOT destination_route_ok(payment_method, destination_type);
  IF n > 0 THEN RAISE EXCEPTION '% recurring payment(s) have a route that is not allowed; stopping before anything is changed', n; END IF;
END $$;

ALTER TABLE payment_requests ADD CONSTRAINT payment_requests_route_chk CHECK (destination_type IS NULL OR destination_route_ok(payment_method, destination_type)) NOT VALID;
ALTER TABLE payment_requests VALIDATE CONSTRAINT payment_requests_route_chk;
-- A draft may be saved before its destination is chosen (nothing is preselected that is not there, DM8). Nothing further is without one.
ALTER TABLE payment_requests ADD CONSTRAINT payment_requests_destination_chk CHECK (destination_type IS NOT NULL OR payment_method IN ('CASH','CHEQUE') OR workflow_state IN ('DRAFT','CANCELLED')) NOT VALID;
ALTER TABLE payment_requests VALIDATE CONSTRAINT payment_requests_destination_chk;
ALTER TABLE recurring_payment_templates ADD CONSTRAINT recurring_payment_templates_route_chk CHECK (coalesce(destination_route_ok(payment_method, destination_type), false)) NOT VALID;
ALTER TABLE recurring_payment_templates VALIDATE CONSTRAINT recurring_payment_templates_route_chk;

-- DM12, by the path of a recurring payment: who last set the payee, the method or the kind of destination of a template, carried to every request it makes.
-- Templates from before: whoever last changed one, by its own audit entries; otherwise whoever set it up.
ALTER TABLE recurring_payment_templates ADD COLUMN destination_set_by uuid REFERENCES users(id);
UPDATE recurring_payment_templates t SET destination_set_by = COALESCE((SELECT e.actor_id FROM audit_events e WHERE e.entity_id = t.id AND e.action = 'RECURRING_TEMPLATE_UPDATED' ORDER BY e.occurred_at DESC, e.id DESC LIMIT 1), t.created_by);
ALTER TABLE recurring_payment_templates ALTER COLUMN destination_set_by SET NOT NULL;
-- Who set which destination, for good (the independent review, finding E): DM12 bars everybody who ever set the one a request was made with.
CREATE TABLE recurring_destination_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), template_id uuid NOT NULL REFERENCES recurring_payment_templates(id), payee_type payee_type NOT NULL, supplier_id uuid, person_payee_id uuid,
  payment_method payment_method NOT NULL, destination_type destination_type, set_by uuid NOT NULL REFERENCES users(id), set_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX recurring_destination_history_template_idx ON recurring_destination_history (template_id);
CREATE FUNCTION recurring_destination_history_kept() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'who set a recurring payment''s destination is kept as it was' USING ERRCODE = '42501'; END $$;
CREATE TRIGGER recurring_destination_history_kept BEFORE UPDATE OR DELETE ON recurring_destination_history FOR EACH ROW EXECUTE FUNCTION recurring_destination_history_kept();
CREATE TRIGGER recurring_destination_history_no_truncate BEFORE TRUNCATE ON recurring_destination_history FOR EACH STATEMENT EXECUTE FUNCTION recurring_destination_history_kept();
ALTER TABLE recurring_destination_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON recurring_destination_history FROM PUBLIC, abig_app;
-- Templates from before: everybody whose entry in the audit trail set the payee and method they have now; and whoever set them up.
INSERT INTO recurring_destination_history (template_id, payee_type, supplier_id, person_payee_id, payment_method, destination_type, set_by, set_at)
SELECT t.id, t.payee_type, t.supplier_id, t.person_payee_id, t.payment_method, t.destination_type, x.actor, x.at FROM recurring_payment_templates t
  CROSS JOIN LATERAL (SELECT t.created_by AS actor, t.created_at AS at
                      UNION SELECT e.actor_id, e.occurred_at FROM audit_events e WHERE e.entity_id = t.id AND e.action IN ('RECURRING_TEMPLATE_CREATED','RECURRING_TEMPLATE_UPDATED')
                         AND e.metadata->>'payee' = COALESCE(t.supplier_id, t.person_payee_id)::text AND e.metadata->>'method' = t.payment_method::text) x;
CREATE FUNCTION recurring_destination_setters(t recurring_payment_templates) RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT COALESCE(array_agg(DISTINCT h.set_by), ARRAY[t.destination_set_by]) FROM recurring_destination_history h
   WHERE h.template_id = t.id AND (h.payee_type, h.supplier_id, h.person_payee_id, h.payment_method, h.destination_type) IS NOT DISTINCT FROM (t.payee_type, t.supplier_id, t.person_payee_id, t.payment_method, t.destination_type) $$;
REVOKE EXECUTE ON FUNCTION recurring_destination_setters(recurring_payment_templates), recurring_destination_history_kept() FROM PUBLIC;
ALTER TABLE payment_requests ADD COLUMN destination_set_by uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE payment_requests DISABLE TRIGGER USER;
UPDATE payment_requests r SET destination_set_by = recurring_destination_setters(t) FROM recurring_payment_templates t WHERE t.id = r.recurring_template_id;
ALTER TABLE payment_requests ENABLE TRIGGER USER;

-- The same rule with a message, for whoever asks before the check does.
CREATE FUNCTION assert_destination_route(p_method payment_method, p_type destination_type) RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $$
BEGIN
  IF p_method IN ('CASH','CHEQUE') THEN
    IF p_type IS NOT NULL THEN RAISE EXCEPTION 'cash and cheque payments have no destination' USING ERRCODE = '23514'; END IF;
  ELSIF p_type IS NULL THEN RAISE EXCEPTION 'choose where the payment goes: a bank account, a Telebirr short code or a Telebirr mobile number' USING ERRCODE = '23514';
  ELSIF NOT destination_route_ok(p_method, p_type) THEN RAISE EXCEPTION 'a bank transfer cannot go to a Telebirr mobile number; pay it from a Telebirr wallet' USING ERRCODE = '23514';
  END IF;
END $$;
REVOKE EXECUTE ON FUNCTION assert_destination_route(payment_method, destination_type) FROM PUBLIC;

-- As 20261125000000, and the route is refused with its reason before the check refuses it.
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
  ELSIF NEW.destination_type IS NULL OR (TG_OP = 'UPDATE' AND NEW.payment_method IS DISTINCT FROM OLD.payment_method AND NEW.destination_type IS NOT DISTINCT FROM OLD.destination_type) THEN
    NEW.destination_type := CASE NEW.payment_method WHEN 'TRANSFER' THEN 'BANK_ACCOUNT'::destination_type ELSE 'TELEBIRR_MOBILE'::destination_type END;   -- the one destination a one-time payee has for each method
  END IF;
  IF k IS NOT NULL THEN
    t := detail_destination_type(k);
    IF NEW.destination_type IS NULL OR (TG_OP = 'UPDATE' AND NEW.destination_type IS NOT DISTINCT FROM OLD.destination_type) THEN NEW.destination_type := t;
    ELSIF NEW.destination_type <> t THEN RAISE EXCEPTION 'the kind of destination does not match the payment details chosen' USING ERRCODE = '23514'; END IF;
  END IF;
  IF NEW.destination_type IS NOT NULL THEN PERFORM assert_destination_route(NEW.payment_method, NEW.destination_type); END IF;
  RETURN NEW;
END $$;

-- As 20261118000000, with the route: the details must be of the kind the request says, and the kind must be one its method can reach.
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
    -- Bank details on a request are always the supplier's own verified and active ones: never an unrelated, unverified or deactivated account.
    PERFORM assert_supplier_destination(r);
    IF NOT app_supplier_active_for(r.debtor_company_id, r.supplier_id) THEN RAISE EXCEPTION 'the supplier is not active for this company' USING ERRCODE = '23514'; END IF;
  ELSIF r.payee_type = 'PERSON' THEN
    IF NOT app_person_active_for(r.debtor_company_id, r.person_payee_id) THEN RAISE EXCEPTION 'this person is not active for this company' USING ERRCODE = '23514'; END IF;
    -- A transfer or Telebirr payment goes somewhere that must be verified. Cash is handed over and a cheque carries the name.
    IF r.payment_method IN ('TRANSFER','TELEBIRR') AND NOT EXISTS (SELECT 1 FROM person_payment_details d WHERE d.id = r.person_payment_detail_id AND d.person_id = r.person_payee_id AND d.status = 'VERIFIED'
                                                                     AND detail_destination_type(d.kind) = r.destination_type) THEN
      RAISE EXCEPTION 'verified % details are required for this person', CASE r.payment_method WHEN 'TRANSFER' THEN 'bank' ELSE 'Telebirr' END USING ERRCODE = '23514';
    END IF;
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

-- ---------- Recurring payments ----------
DROP FUNCTION recurring_template_save(uuid, uuid, text, text, uuid, uuid, text, numeric, boolean, text, date, date, integer, text, text);
CREATE FUNCTION recurring_template_save(p_id uuid, p_company uuid, p_name text, p_payee_type text, p_payee uuid, p_account uuid, p_method text, p_amount numeric, p_estimate boolean, p_frequency text,
  p_next date, p_end date, p_due_days integer, p_priority text, p_description text, p_destination destination_type) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t recurring_payment_templates; old recurring_payment_templates; today date := addis_day(treasury_now());
BEGIN
  IF app_user_id() IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501'; END IF;
  IF p_id IS NOT NULL THEN
    SELECT * INTO old FROM recurring_payment_templates WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'recurring payment not found' USING ERRCODE = 'P0002'; END IF;
    IF p_company IS DISTINCT FROM old.company_id THEN RAISE EXCEPTION 'a recurring payment cannot move to another company' USING ERRCODE = '23514'; END IF;
  END IF;
  IF NOT app_has_permission(p_company, 'recurring_payment:manage') THEN RAISE EXCEPTION 'you may not manage recurring payments for this company' USING ERRCODE = '42501'; END IF;
  IF p_id IS NULL AND NOT app_has_permission(p_company, 'payment_request:create') THEN
    RAISE EXCEPTION 'you may not create payment requests for this company, so a recurring payment cannot create them in your name' USING ERRCODE = '42501';
  END IF;
  IF p_next IS NULL OR (p_next < today AND (old.id IS NULL OR p_next IS DISTINCT FROM old.next_date)) THEN
    RAISE EXCEPTION 'the next date must be today or later' USING ERRCODE = '23514';
  END IF;
  IF p_end IS NOT NULL AND p_end < p_next THEN RAISE EXCEPTION 'the end date cannot be before the next date' USING ERRCODE = '23514'; END IF;
  t.id := COALESCE(p_id, gen_random_uuid()); t.company_id := p_company; t.created_by := COALESCE(old.created_by, app_user_id()); t.name := btrim(coalesce(p_name, ''));
  t.payee_type := p_payee_type::payee_type; t.supplier_id := CASE WHEN p_payee_type = 'SUPPLIER' THEN p_payee END; t.person_payee_id := CASE WHEN p_payee_type = 'PERSON' THEN p_payee END;
  t.debit_account_id := p_account; t.payment_method := p_method::payment_method; t.amount := p_amount; t.amount_is_estimate := coalesce(p_estimate, false); t.frequency := p_frequency;
  t.anchor_day := extract(day FROM p_next)::int; t.next_date := p_next; t.end_date := p_end; t.due_days := coalesce(p_due_days, 0); t.priority := coalesce(p_priority, 'NORMAL');
  t.description := NULLIF(btrim(coalesce(p_description, '')), ''); t.is_active := COALESCE(old.is_active, true); t.last_generated_on := old.last_generated_on;
  t.created_at := COALESCE(old.created_at, now()); t.updated_at := now(); t.destination_type := p_destination;
  t.destination_set_by := CASE WHEN old.id IS NOT NULL AND (t.payee_type, t.supplier_id, t.person_payee_id, t.payment_method, t.destination_type) IS NOT DISTINCT FROM (old.payee_type, old.supplier_id, old.person_payee_id, old.payment_method, old.destination_type)
                               THEN old.destination_set_by ELSE app_user_id() END;
  PERFORM recurring_assert_usable(t);
  PERFORM assert_destination_route(t.payment_method, t.destination_type);
  IF p_id IS NULL THEN
    INSERT INTO recurring_payment_templates SELECT t.*;
  ELSE
    UPDATE recurring_payment_templates SET name = t.name, payee_type = t.payee_type, supplier_id = t.supplier_id, person_payee_id = t.person_payee_id,
           debit_account_id = t.debit_account_id, payment_method = t.payment_method, destination_type = t.destination_type, destination_set_by = t.destination_set_by, amount = t.amount, amount_is_estimate = t.amount_is_estimate,
           frequency = t.frequency, anchor_day = CASE WHEN t.next_date = old.next_date THEN old.anchor_day ELSE t.anchor_day END, next_date = t.next_date,
           end_date = t.end_date, due_days = t.due_days, priority = t.priority, description = t.description, last_error = NULL, last_error_at = NULL, updated_at = now()
     WHERE id = p_id;
  END IF;
  IF old.id IS NULL OR t.destination_set_by IS DISTINCT FROM old.destination_set_by OR (t.payee_type, t.supplier_id, t.person_payee_id, t.payment_method, t.destination_type) IS DISTINCT FROM (old.payee_type, old.supplier_id, old.person_payee_id, old.payment_method, old.destination_type) THEN
    INSERT INTO recurring_destination_history (template_id, payee_type, supplier_id, person_payee_id, payment_method, destination_type, set_by) VALUES (t.id, t.payee_type, t.supplier_id, t.person_payee_id, t.payment_method, t.destination_type, app_user_id());
  END IF;
  PERFORM treasury_audit(p_company, CASE WHEN p_id IS NULL THEN 'RECURRING_TEMPLATE_CREATED' ELSE 'RECURRING_TEMPLATE_UPDATED' END, 'RECURRING_TEMPLATE', t.id,
    jsonb_build_object('name', t.name, 'payee_type', t.payee_type, 'payee', COALESCE(t.supplier_id, t.person_payee_id), 'account', t.debit_account_id, 'method', t.payment_method, 'destination', t.destination_type,
                       'amount', t.amount, 'estimate', t.amount_is_estimate, 'frequency', t.frequency, 'next_date', t.next_date, 'end_date', t.end_date, 'due_days', t.due_days,
                       'before', CASE WHEN old.id IS NULL THEN NULL ELSE jsonb_build_object('amount', old.amount, 'estimate', old.amount_is_estimate, 'frequency', old.frequency,
                         'next_date', old.next_date, 'end_date', old.end_date, 'account', old.debit_account_id, 'payee', COALESCE(old.supplier_id, old.person_payee_id), 'destination', old.destination_type) END));
  RETURN t.id;
END $$;
REVOKE EXECUTE ON FUNCTION recurring_template_save(uuid, uuid, text, text, uuid, uuid, text, numeric, boolean, text, date, date, integer, text, text, destination_type) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION recurring_template_save(uuid, uuid, text, text, uuid, uuid, text, numeric, boolean, text, date, date, integer, text, text, destination_type) TO abig_app;

-- The drafts it makes have the template's kind of destination and the payee's verified details of that kind.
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
                    THEN (SELECT id FROM supplier_bank_details WHERE supplier_id = t.supplier_id AND status = 'VERIFIED' AND is_active AND detail_destination_type(kind) = t.destination_type)
                    ELSE (SELECT d.id FROM person_payment_details d WHERE d.person_id = t.person_payee_id AND d.status = 'VERIFIED' AND detail_destination_type(d.kind) = t.destination_type) END;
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
