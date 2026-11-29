-- ABIG-PMS Phase 4: payment destination integration (decisions of 29 November 2026, inspection report items 1 to 10).
--
--   1. A request to a supplier's or a person's bank account keeps the account's stable identity next to the version chosen (supplier_bank_account_id,
--      person_payment_account_id). The database derives it from the version, on every write; it is never taken from a form. Existing requests are filled in.
--   2. A bank account is chosen explicitly and never preselected. A bank transfer cannot be submitted without one; the refusal says whether the payee has no active
--      bank account (add one) or none was chosen. Ownership, active status, current version and the method are checked on every path, as before.
--   3. Recurring payments to a bank account name the bank account, chosen explicitly. Each Draft uses that account's current version if it is active; otherwise the
--      Draft is created without a destination, the reason is kept on the template and in the audit, and it must be chosen before submitting. Never another account.
--      (This also ends the failure of the earlier generation with several active bank accounts, and checks people's details are active.)
--   4. A deactivation is told to whoever created an open request on any version of the account (suppliers and people).
--   5. Telebirr details, one-time payees, authorization, installments, scheduling and recovery rules, letters' output and Phase 3 storage are unchanged.
--
-- Existing data: requests keep the version they chose; only the account columns are filled in from it. No state, audit row, letter or template changes.

DO $$
BEGIN
  IF to_regprocedure('public.supplier_bank_account_add(uuid, uuid, text, text, text, text, text)') IS NULL THEN RAISE EXCEPTION '20261128000000_vendor_bank_accounts has not been applied; stopping before anything is changed'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'payment_requests' AND column_name = 'supplier_bank_account_id') THEN
    RAISE EXCEPTION 'part of this migration is already there; stopping before anything is changed'; END IF;
END $$;

LOCK TABLE payment_requests, recurring_payment_templates, supplier_bank_details, person_payment_details IN SHARE ROW EXCLUSIVE MODE;

-- ---------- 1. A request's bank account ----------
ALTER TABLE supplier_bank_details ADD CONSTRAINT supplier_bank_details_id_account_key UNIQUE (id, account_id);
ALTER TABLE person_payment_details ADD CONSTRAINT person_payment_details_id_account_key UNIQUE (id, account_id);
ALTER TABLE supplier_bank_accounts ADD CONSTRAINT supplier_bank_accounts_id_supplier_key UNIQUE (id, supplier_id);
ALTER TABLE person_payment_accounts ADD CONSTRAINT person_payment_accounts_id_person_key UNIQUE (id, person_id);

ALTER TABLE payment_requests ADD COLUMN supplier_bank_account_id uuid, ADD COLUMN person_payment_account_id uuid;
-- The backfill writes only these two columns (no state, version or audit): the request's own triggers are paused for it.
ALTER TABLE payment_requests DISABLE TRIGGER USER;
UPDATE payment_requests r SET supplier_bank_account_id = d.account_id FROM supplier_bank_details d WHERE d.id = r.supplier_bank_detail_id;
UPDATE payment_requests r SET person_payment_account_id = d.account_id FROM person_payment_details d WHERE d.id = r.person_payment_detail_id;
ALTER TABLE payment_requests ENABLE TRIGGER USER;
ALTER TABLE payment_requests
  -- The account is always the version's account: one key with the version, and present exactly when the version is.
  ADD CONSTRAINT payment_requests_supplier_account_fk FOREIGN KEY (supplier_bank_detail_id, supplier_bank_account_id) REFERENCES supplier_bank_details (id, account_id),
  ADD CONSTRAINT payment_requests_person_account_fk FOREIGN KEY (person_payment_detail_id, person_payment_account_id) REFERENCES person_payment_details (id, account_id),
  ADD CONSTRAINT payment_requests_supplier_account_chk CHECK ((supplier_bank_detail_id IS NULL) = (supplier_bank_account_id IS NULL)),
  ADD CONSTRAINT payment_requests_person_account_chk CHECK ((person_payment_detail_id IS NULL) = (person_payment_account_id IS NULL));
CREATE INDEX payment_requests_supplier_account_idx ON payment_requests (supplier_bank_account_id) WHERE supplier_bank_account_id IS NOT NULL;
CREATE INDEX payment_requests_person_account_idx ON payment_requests (person_payment_account_id) WHERE person_payment_account_id IS NOT NULL;
GRANT SELECT (supplier_bank_account_id, person_payment_account_id) ON payment_requests TO abig_app;

-- Derived on every write from the version chosen, whatever the writer sends.
CREATE FUNCTION payment_request_destination_account() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  NEW.supplier_bank_account_id := (SELECT account_id FROM supplier_bank_details WHERE id = NEW.supplier_bank_detail_id);
  NEW.person_payment_account_id := (SELECT account_id FROM person_payment_details WHERE id = NEW.person_payment_detail_id);
  RETURN NEW;
END $$;
CREATE TRIGGER payment_requests_destination_account BEFORE INSERT OR UPDATE ON payment_requests FOR EACH ROW EXECUTE FUNCTION payment_request_destination_account();
REVOKE EXECUTE ON FUNCTION payment_request_destination_account() FROM PUBLIC;

-- ---------- 2. Recurring payments: the bank account chosen ----------
ALTER TABLE recurring_payment_templates ADD COLUMN supplier_bank_account_id uuid, ADD COLUMN person_payment_account_id uuid, ADD COLUMN last_notice text, ADD COLUMN last_notice_at timestamptz,
  ADD CONSTRAINT recurring_templates_supplier_account_fk FOREIGN KEY (supplier_bank_account_id, supplier_id) REFERENCES supplier_bank_accounts (id, supplier_id),
  ADD CONSTRAINT recurring_templates_person_account_fk FOREIGN KEY (person_payment_account_id, person_payee_id) REFERENCES person_payment_accounts (id, person_id),
  ADD CONSTRAINT recurring_templates_bank_account_chk CHECK ((supplier_bank_account_id IS NULL OR (payee_type = 'SUPPLIER' AND destination_type = 'BANK_ACCOUNT'))
                                                         AND (person_payment_account_id IS NULL OR (payee_type = 'PERSON' AND destination_type = 'BANK_ACCOUNT'))),
  ADD CONSTRAINT recurring_templates_notice_chk CHECK ((last_notice IS NULL) = (last_notice_at IS NULL));
ALTER TABLE recurring_destination_history ADD COLUMN bank_account_id uuid;

DROP FUNCTION recurring_template_save(uuid, uuid, text, text, uuid, uuid, text, numeric, boolean, text, date, date, integer, text, text, destination_type);
CREATE FUNCTION recurring_template_save(p_id uuid, p_company uuid, p_name text, p_payee_type text, p_payee uuid, p_account uuid, p_method text, p_amount numeric, p_estimate boolean, p_frequency text, p_next date, p_end date, p_due_days integer, p_priority text, p_description text, p_destination destination_type, p_bank_account uuid DEFAULT NULL)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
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
  -- Phase 4: a payment to a bank account names the payee's bank account, chosen explicitly and active when saved; nothing else names one, and none is chosen for the user.
  -- The account is kept only when it is this payee's; what is wrong with the choice is said after the checks above and the table's own (so their messages come first).
  t.supplier_bank_account_id := NULL; t.person_payment_account_id := NULL; t.last_notice := NULL; t.last_notice_at := NULL;
  IF p_destination = 'BANK_ACCOUNT' AND p_method IN ('TRANSFER','TELEBIRR') AND p_bank_account IS NOT NULL THEN
    IF p_payee_type = 'SUPPLIER' THEN t.supplier_bank_account_id := (SELECT id FROM supplier_bank_accounts WHERE id = p_bank_account AND supplier_id = p_payee AND kind = 'BANK');
    ELSIF p_payee_type = 'PERSON' THEN t.person_payment_account_id := (SELECT id FROM person_payment_accounts WHERE id = p_bank_account AND person_id = p_payee AND kind = 'BANK');
    END IF;
  END IF;
  t.destination_set_by := CASE WHEN old.id IS NOT NULL AND (t.payee_type, t.supplier_id, t.person_payee_id, t.payment_method, t.destination_type, t.supplier_bank_account_id, t.person_payment_account_id) IS NOT DISTINCT FROM (old.payee_type, old.supplier_id, old.person_payee_id, old.payment_method, old.destination_type, old.supplier_bank_account_id, old.person_payment_account_id)
                               THEN old.destination_set_by ELSE app_user_id() END;
  PERFORM recurring_assert_usable(t);
  PERFORM assert_destination_route(t.payment_method, t.destination_type);
  IF p_id IS NULL THEN
    INSERT INTO recurring_payment_templates SELECT t.*;
  ELSE
    UPDATE recurring_payment_templates SET name = t.name, payee_type = t.payee_type, supplier_id = t.supplier_id, person_payee_id = t.person_payee_id,
           debit_account_id = t.debit_account_id, payment_method = t.payment_method, destination_type = t.destination_type, supplier_bank_account_id = t.supplier_bank_account_id, person_payment_account_id = t.person_payment_account_id, last_notice = NULL, last_notice_at = NULL, destination_set_by = t.destination_set_by, amount = t.amount, amount_is_estimate = t.amount_is_estimate,
           frequency = t.frequency, anchor_day = CASE WHEN t.next_date = old.next_date THEN old.anchor_day ELSE t.anchor_day END, next_date = t.next_date,
           end_date = t.end_date, due_days = t.due_days, priority = t.priority, description = t.description, last_error = NULL, last_error_at = NULL, updated_at = now()
     WHERE id = p_id;
  END IF;
  IF p_destination = 'BANK_ACCOUNT' AND p_method IN ('TRANSFER','TELEBIRR') THEN
    IF p_bank_account IS NULL THEN RAISE EXCEPTION 'choose the bank account this recurring payment goes to; none is chosen automatically' USING ERRCODE = '23514'; END IF;
    IF COALESCE(t.supplier_bank_account_id, t.person_payment_account_id) IS NULL THEN
      RAISE EXCEPTION 'choose one of this %''s bank accounts', CASE p_payee_type WHEN 'SUPPLIER' THEN 'supplier' ELSE 'person' END USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM supplier_bank_details WHERE account_id = t.supplier_bank_account_id AND is_current AND is_active
                   UNION ALL SELECT 1 FROM person_payment_details WHERE account_id = t.person_payment_account_id AND is_current AND is_active) THEN
      RAISE EXCEPTION 'this bank account is inactive; choose an active one' USING ERRCODE = '23514';
    END IF;
  ELSIF p_bank_account IS NOT NULL THEN
    RAISE EXCEPTION 'a bank account is chosen only for a payment to a bank account' USING ERRCODE = '23514';
  END IF;
  IF old.id IS NULL OR t.destination_set_by IS DISTINCT FROM old.destination_set_by OR (t.payee_type, t.supplier_id, t.person_payee_id, t.payment_method, t.destination_type, t.supplier_bank_account_id, t.person_payment_account_id) IS DISTINCT FROM (old.payee_type, old.supplier_id, old.person_payee_id, old.payment_method, old.destination_type, old.supplier_bank_account_id, old.person_payment_account_id) THEN
    INSERT INTO recurring_destination_history (template_id, payee_type, supplier_id, person_payee_id, payment_method, destination_type, bank_account_id, set_by) VALUES (t.id, t.payee_type, t.supplier_id, t.person_payee_id, t.payment_method, t.destination_type, COALESCE(t.supplier_bank_account_id, t.person_payment_account_id), app_user_id());
  END IF;
  PERFORM treasury_audit(p_company, CASE WHEN p_id IS NULL THEN 'RECURRING_TEMPLATE_CREATED' ELSE 'RECURRING_TEMPLATE_UPDATED' END, 'RECURRING_TEMPLATE', t.id,
    jsonb_build_object('name', t.name, 'payee_type', t.payee_type, 'payee', COALESCE(t.supplier_id, t.person_payee_id), 'account', t.debit_account_id, 'method', t.payment_method, 'destination', t.destination_type, 'bank_account', COALESCE(t.supplier_bank_account_id, t.person_payment_account_id),
                       'amount', t.amount, 'estimate', t.amount_is_estimate, 'frequency', t.frequency, 'next_date', t.next_date, 'end_date', t.end_date, 'due_days', t.due_days,
                       'before', CASE WHEN old.id IS NULL THEN NULL ELSE jsonb_build_object('amount', old.amount, 'estimate', old.amount_is_estimate, 'frequency', old.frequency,
                         'next_date', old.next_date, 'end_date', old.end_date, 'account', old.debit_account_id, 'payee', COALESCE(old.supplier_id, old.person_payee_id), 'destination', old.destination_type, 'bank_account', COALESCE(old.supplier_bank_account_id, old.person_payment_account_id)) END));
  RETURN t.id;
END $$;
REVOKE EXECUTE ON FUNCTION recurring_template_save(uuid, uuid, text, text, uuid, uuid, text, numeric, boolean, text, date, date, integer, text, text, destination_type, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION recurring_template_save(uuid, uuid, text, text, uuid, uuid, text, numeric, boolean, text, date, date, integer, text, text, destination_type, uuid) TO abig_app;

CREATE OR REPLACE FUNCTION generate_recurring_requests()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
 SET "TimeZone" TO 'Africa/Addis_Ababa'
AS $$
DECLARE t recurring_payment_templates; today date := addis_day(treasury_now()); n int := 0; k int; rid uuid; det uuid; why text; notice text;
BEGIN
  FOR t IN SELECT * FROM recurring_payment_templates WHERE is_active AND next_date <= today AND (end_date IS NULL OR next_date <= end_date)
            ORDER BY next_date, id FOR UPDATE SKIP LOCKED LOOP
    k := 0;
    WHILE t.next_date <= today AND (t.end_date IS NULL OR t.next_date <= t.end_date) AND k < 24 LOOP
      BEGIN
        PERFORM recurring_assert_usable(t);
        PERFORM assert_destination_route(t.payment_method, t.destination_type);
        det := NULL; notice := NULL;
        IF t.destination_type = 'BANK_ACCOUNT' THEN
          -- Phase 4: the bank account chosen on the template, its current version if it is active. Never another account, and never one chosen for the user.
          IF COALESCE(t.supplier_bank_account_id, t.person_payment_account_id) IS NULL THEN
            notice := 'no bank account is chosen for this recurring payment: the Draft was created without one; choose the bank account on the Draft before submitting it, and on the recurring payment';
          ELSE
            det := CASE WHEN t.payee_type = 'SUPPLIER' THEN (SELECT id FROM supplier_bank_details WHERE account_id = t.supplier_bank_account_id AND is_current AND is_active)
                        ELSE (SELECT id FROM person_payment_details WHERE account_id = t.person_payment_account_id AND is_current AND is_active) END;
            IF det IS NULL THEN notice := 'the bank account chosen for this recurring payment is inactive: the Draft was created without a destination; choose an active bank account on the Draft before submitting it'; END IF;
          END IF;
        ELSIF t.destination_type IS NOT NULL THEN
          -- Telebirr: the payee's current detail of that kind (one at most), active.
          det := CASE WHEN t.payee_type = 'SUPPLIER'
                      THEN (SELECT id FROM supplier_bank_details WHERE supplier_id = t.supplier_id AND kind <> 'BANK' AND is_current AND is_active AND detail_destination_type(kind) = t.destination_type)
                      ELSE (SELECT d.id FROM person_payment_details d WHERE d.person_id = t.person_payee_id AND d.kind <> 'BANK' AND d.is_current AND d.is_active AND detail_destination_type(d.kind) = t.destination_type) END;
        END IF;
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
                  jsonb_build_object('template', t.id, 'name', t.name, 'occurrence', t.next_date, 'amount', t.amount, 'estimate', t.amount_is_estimate, 'creator', t.created_by, 'destination_notice', notice));
          n := n + 1;
        END IF;
        UPDATE recurring_payment_templates SET last_generated_on = t.next_date, next_date = recurring_next(t.next_date, t.frequency, t.anchor_day),
               last_error = NULL, last_error_at = NULL, last_notice = notice, last_notice_at = CASE WHEN notice IS NULL THEN NULL ELSE clock_timestamp() END WHERE id = t.id RETURNING * INTO t;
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

-- ---------- 3. Submission: what to do when no bank account is chosen ----------
CREATE OR REPLACE FUNCTION assert_request_destination(r payment_requests)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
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
    -- Phase 4: for a bank transfer, what to do: add a bank account (the payee has none active), or choose one (never chosen automatically).
    RAISE EXCEPTION '% payment details are required for a % payment; cash and cheque need none%', CASE r.payee_type WHEN 'SUPPLIER' THEN 'supplier' ELSE 'this person''s' END, CASE r.payment_method WHEN 'TRANSFER' THEN 'bank transfer' ELSE 'Telebirr' END,
      CASE WHEN r.payment_method <> 'TRANSFER' OR r.destination_type IS DISTINCT FROM 'BANK_ACCOUNT' AND r.destination_type IS NOT NULL THEN ''
           WHEN NOT EXISTS (SELECT 1 FROM supplier_bank_details x WHERE r.payee_type = 'SUPPLIER' AND x.supplier_id = r.supplier_id AND x.kind = 'BANK' AND x.is_current AND x.is_active
                            UNION ALL SELECT 1 FROM person_payment_details x WHERE r.payee_type = 'PERSON' AND x.person_id = r.person_payee_id AND x.kind = 'BANK' AND x.is_current AND x.is_active)
             THEN '. This payee has no active bank account: add one under Suppliers or People, or choose another method or destination'
           ELSE '. Choose the bank account it goes to: none is chosen automatically' END USING ERRCODE = '23514';
  ELSIF s = 'OUTDATED' THEN
    RAISE EXCEPTION 'the payment details on this request (%) are no longer the payee''s current ones; choose the current details, or have these confirmed by verification and authorization', request_detail_label(r) USING ERRCODE = '23514';
  END IF;
END $$;

-- ---------- 4. The audit snapshot of a request: the account too ----------
CREATE OR REPLACE FUNCTION request_snapshot(p_request uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT jsonb_build_object('scheduled_for', r.scheduled_for, 'total_amount', r.total_amount, 'debit_account_id', r.debit_account_id, 'payment_method', r.payment_method, 'destination_type', r.destination_type,
           'supplier_id', r.supplier_id, 'supplier_bank_detail_id', r.supplier_bank_detail_id, 'person_payee_id', r.person_payee_id, 'person_payment_detail_id', r.person_payment_detail_id, 'supplier_bank_account_id', r.supplier_bank_account_id, 'person_payment_account_id', r.person_payment_account_id,
           'one_time_payee_id', r.one_time_payee_id,
           'invoice_ref', r.invoice_ref, 'invoice_date', r.invoice_date, 'priority', r.priority, 'description', r.description,
           'installments', COALESCE((SELECT jsonb_agg(jsonb_build_object('seq', i.seq, 'due_date', i.due_date, 'amount', i.amount) ORDER BY i.seq) FROM payment_installments i WHERE i.request_id = r.id), '[]'::jsonb))
    FROM payment_requests r WHERE r.id = p_request $$;

-- ---------- 5. Deactivation notices ----------
ALTER TABLE notification_outbox DROP CONSTRAINT notification_outbox_subject_chk;
ALTER TABLE notification_outbox ADD CONSTRAINT notification_outbox_subject_chk CHECK (request_id IS NOT NULL OR event_type IN ('ACCOUNT_SHORTFALL','RECONCILIATION_SUBMITTED','RECONCILIATION_RETURNED','RECONCILIATION_LOCKED',
  'ACCOUNT_OPENING_OVERDUE','SUPPLIER_BANK_DETAILS_PENDING','PERSON_DETAILS_PENDING','ACCOUNT_ACCESS_GRANTED','ACCOUNT_ACCESS_WITHDRAWN','USER_LOCKED','PASSWORD_RESET_COMPLETED','ACCOUNT_DEACTIVATED','ACCOUNT_REACTIVATED',
  'SUPPLIER_BANK_DETAILS_DEACTIVATED','SUPPLIER_BANK_DETAILS_REACTIVATED','COMPANY_DEACTIVATED','SUPPLIER_DESTINATION_CHANGED','PERSON_BANK_DETAILS_DEACTIVATED'));
CREATE OR REPLACE FUNCTION in_app_event(p_type text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $$
  SELECT p_type IN ('REQUEST_SUBMITTED','REQUEST_RESTARTED','REQUEST_VERIFIED','REQUEST_RETURNED','REQUEST_REJECTED','REQUEST_OVERDUE','REQUEST_PAID',
                    'REQUEST_SCHEDULE_BLOCKED','ACCOUNT_SHORTFALL','ACCOUNT_OPENING_OVERDUE','RECONCILIATION_SUBMITTED','RECONCILIATION_RETURNED',
                    'SUPPLIER_BANK_DETAILS_PENDING','PERSON_DETAILS_PENDING','ACCOUNT_DEACTIVATED','ACCOUNT_REACTIVATED',
                    'SUPPLIER_BANK_DETAILS_DEACTIVATED','SUPPLIER_BANK_DETAILS_REACTIVATED','COMPANY_DEACTIVATED','PERSON_BANK_DETAILS_DEACTIVATED') $$;
CREATE OR REPLACE FUNCTION supplier_bank_account_deactivate(p_account uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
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
         'reason', why, 'path', '/suppliers',
         -- Phase 4: the Finance Managers of the companies that use the supplier (as before), and whoever created an open request on any version of this account.
         'recipients', (SELECT COALESCE(jsonb_agg(DISTINCT x), '[]'::jsonb) FROM (
            SELECT company_permission_users(cs.company_id, 'payment_request:verify') AS x FROM company_suppliers cs WHERE cs.supplier_id = a.supplier_id AND cs.status = 'ACTIVE'
            UNION SELECT q.created_by FROM payment_requests q WHERE q.supplier_bank_account_id = a.id AND q.workflow_state IN ('DRAFT','SCHEDULED','RESERVED','VERIFIED','AUTHENTICATED')) y))
    FROM suppliers s WHERE s.id = a.supplier_id;
  RETURN items;
END $$;
CREATE OR REPLACE FUNCTION person_bank_account_deactivate(p_account uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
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
  -- Phase 4: told to whoever created an open request on any version of this account, and to the company's Finance Managers.
  INSERT INTO notification_outbox (event_type, payload)
  SELECT 'PERSON_BANK_DETAILS_DEACTIVATED', jsonb_build_object('detail_id', d.id, 'account_id', a.id, 'person_id', a.person_id, 'person_name', p.full_name, 'company_id', c, 'version', d.version,
         'reason', why, 'path', '/payees',
         'recipients', (SELECT COALESCE(jsonb_agg(DISTINCT x), '[]'::jsonb) FROM (
            SELECT company_permission_users(c, 'payment_request:verify') AS x
            UNION SELECT q.created_by FROM payment_requests q WHERE q.person_payment_account_id = a.id AND q.workflow_state IN ('DRAFT','SCHEDULED','RESERVED','VERIFIED','AUTHENTICATED')) y))
    FROM person_payees p WHERE p.id = a.person_id;
  RETURN items;
END $$;
