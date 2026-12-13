-- ABIG Finance - Who may reverse a payment or record returned funds, and what each leaves behind.
--
--   * Two new permissions, both held by Finance Managers and Owners: payment_request:reverse (reverse the debit of an authenticated payment that
--     was never sent) and payment_request:record_return (record money returned on a paid payment). Accountants can never hold either
--     (role_permission_guard). They count only through the person's own roles in the paying company: a system administrator acts only when a
--     role of theirs in that company grants the permission, unlike most permissions, which administrators hold everywhere.
--   * The original authenticator may reverse their own payment, or record a return on it, when they hold the permission. It is allowed and
--     recorded as a self-reversal.
--   * A reversal confirms the amount: the full debit must be entered, and a reason is still required. A return needs the amount, the date it
--     was received, the bank reference, a reason, and whether the recorded balance already includes it.
--   * One transaction writes the balance entry, the state change, the timeline entry (approval_events), the audit record (audit_events) and the
--     notification (notification_outbox). All of these are append-only. An error in any of them leaves nothing behind.
--   * A refused attempt is written to the security log (auth_events, the administrators' sign-in and security activity) by
--     log_payment_reversal_denied, which the application calls after the refusal. It writes only when the person really lacks the permission.
--   * Balance restoration, the one-reversal and one-reference indexes, the version lock and the reconciliation rules of 20261211000100 are unchanged.

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. The permission
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION role_permission_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rc text; pc text;
BEGIN
  SELECT code INTO rc FROM roles WHERE id = NEW.role_id; SELECT code INTO pc FROM permissions WHERE id = NEW.permission_id;
  IF pc IN ('user:manage', 'company:manage') THEN
    RAISE EXCEPTION '% belongs to system administrators and cannot be given to a role', pc USING ERRCODE = '23514';
  END IF;
  IF rc = 'ACCOUNTANT' AND pc IN ('payment_request:verify', 'payment_request:authenticate', 'payment_request:reject', 'approval:view') THEN
    RAISE EXCEPTION 'Accountants cannot verify, authenticate or reject payments' USING ERRCODE = '23514';
  END IF;
  IF rc = 'ACCOUNTANT' AND pc = 'payment_request:reverse' THEN
    RAISE EXCEPTION 'Accountants cannot reverse payments' USING ERRCODE = '23514';
  END IF;
  IF rc = 'ACCOUNTANT' AND pc = 'payment_request:record_return' THEN
    RAISE EXCEPTION 'Accountants cannot record returned funds' USING ERRCODE = '23514';
  END IF;
  IF rc = 'FINANCE_MANAGER' AND pc = 'payment_request:authenticate' THEN
    RAISE EXCEPTION 'Finance Managers cannot authenticate payments' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

INSERT INTO permissions (code, resource, action, description) VALUES
  ('payment_request:reverse', 'payment_request', 'reverse', 'Reverse the debit of an authenticated payment that was never sent'),
  ('payment_request:record_return', 'payment_request', 'record_return', 'Record funds returned on a paid payment');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('payment_request:reverse', 'payment_request:record_return') WHERE r.code IN ('FINANCE_MANAGER', 'OWNER');

-- The permission each kind of credit needs.
CREATE FUNCTION credit_permission(p_kind text) RETURNS text LANGUAGE sql IMMUTABLE
AS $$ SELECT CASE p_kind WHEN 'DEBIT_REVERSAL' THEN 'payment_request:reverse' WHEN 'FUNDS_RETURNED' THEN 'payment_request:record_return' END $$;

-- Whether the signed-in person may make this kind of credit on this request: a role of their own in the paying company grants the permission.
-- No administrator bypass.
CREATE FUNCTION app_can_credit(p_request uuid, p_kind text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT credit_permission(p_kind) IS NOT NULL AND EXISTS (SELECT 1 FROM payment_requests r WHERE r.id = p_request
                       AND r.debtor_company_id IN (SELECT app_member_permitted_companies(credit_permission(p_kind)))) $$;
CREATE FUNCTION app_can_reverse(p_request uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT app_can_credit(p_request, 'DEBIT_REVERSAL') $$;
CREATE FUNCTION app_can_record_return(p_request uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT app_can_credit(p_request, 'FUNDS_RETURNED') $$;
REVOKE ALL ON FUNCTION app_can_credit(uuid, text), app_can_reverse(uuid), app_can_record_return(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_can_credit(uuid, text), app_can_reverse(uuid), app_can_record_return(uuid) TO abig_app;

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. The timeline and the security log accept the new entries
-- ---------------------------------------------------------------------------------------------------------------------
ALTER TABLE approval_events DROP CONSTRAINT approval_events_action_check;
ALTER TABLE approval_events ADD CONSTRAINT approval_events_action_check
  CHECK (action IN ('SUBMIT','VERIFY','AUTHORIZE','RETURN','REJECT','CANCEL','ADJUST','INVALIDATE','SCHEDULE','UNSCHEDULE','REVERSE_DEBIT','RECORD_RETURN'));

ALTER TABLE auth_events DROP CONSTRAINT auth_events_event_check;
ALTER TABLE auth_events ADD CONSTRAINT auth_events_event_check
  CHECK (event IN ('LOGIN_OK','LOGIN_FAILED','LOGIN_LOCKED','MFA_FAILED','LOGOUT','PASSWORD_CHANGED','PASSWORD_RESET','MFA_ENABLED','MFA_DISABLED','SESSIONS_REVOKED','EMAIL_CHANGED',
                   'PAYMENT_REVERSAL_DENIED','PAYMENT_RETURN_DENIED'));

-- A refused reversal or return, for the security log. A refusal rolls back its own transaction, so the application calls this in a new one.
-- It writes only for a real refusal (the person is signed in and lacks the permission), so nobody can log one for someone else or for an allowed action.
CREATE FUNCTION log_payment_reversal_denied(p_request uuid, p_kind text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE me uuid := app_user_id(); em text; no text;
BEGIN
  IF me IS NULL OR credit_permission(p_kind) IS NULL OR app_can_credit(p_request, p_kind) THEN RETURN false; END IF;
  SELECT email INTO em FROM users WHERE id = me;
  SELECT request_no INTO no FROM payment_requests WHERE id = p_request;
  INSERT INTO auth_events (user_id, email, event, detail)
  VALUES (me, em, CASE p_kind WHEN 'FUNDS_RETURNED' THEN 'PAYMENT_RETURN_DENIED' ELSE 'PAYMENT_REVERSAL_DENIED' END,
          format('%s refused on %s: no %s permission in the paying company',
                 CASE p_kind WHEN 'FUNDS_RETURNED' THEN 'Recording returned funds' ELSE 'Debit reversal' END, COALESCE(no, 'request ' || p_request::text), credit_permission(p_kind)));
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION log_payment_reversal_denied(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION log_payment_reversal_denied(uuid, text) TO abig_app;

-- ---------------------------------------------------------------------------------------------------------------------
-- 3. The reversal itself: the same checks and money movement as before, the new permission, the amount confirmation, and the full record
-- ---------------------------------------------------------------------------------------------------------------------
DROP FUNCTION wf_credit_payment(uuid,integer,text,numeric,date,text,text,boolean);
CREATE FUNCTION wf_credit_payment(p_request uuid, p_version integer, p_kind text, p_amount numeric,
  p_date date, p_reference text, p_reason text, p_in_balance boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r payment_requests; a company_bank_accounts; debit numeric; credited numeric; delta numeric; today date := addis_day(treasury_now());
        me uuid := app_user_id(); entry uuid; was text; now_state text; now_version int; acting text; at timestamptz; returned numeric;
BEGIN
  SELECT * INTO r FROM payment_requests WHERE id = p_request;
  IF me IS NULL OR r.id IS NULL OR NOT app_can_credit(r.id, p_kind) THEN
    RAISE EXCEPTION '%', CASE WHEN p_kind = 'FUNDS_RETURNED' THEN 'Recording returned funds needs the record returned funds permission in the paying company.'
                              ELSE 'Reversing a payment needs the payment reversal permission in the paying company.' END USING ERRCODE = '42501';
  END IF;
  -- Match the account-then-request lock order of weekly reconciliation. A second session waits here, then finds the version changed.
  SELECT * INTO STRICT a FROM company_bank_accounts WHERE id = r.debit_account_id FOR UPDATE;
  r := wf_lock(p_request, p_version);
  IF p_version IS NULL OR a.id IS DISTINCT FROM r.debit_account_id OR p_kind IS NULL OR p_kind NOT IN ('DEBIT_REVERSAL','FUNDS_RETURNED')
    OR length(trim(COALESCE(p_reason,''))) NOT BETWEEN 3 AND 1000 THEN
    RAISE EXCEPTION 'Check the payment and enter a reason (3 to 1000 characters).' USING ERRCODE = '23514';
  END IF;
  SELECT previous_balance - new_balance INTO debit FROM bank_balance_history WHERE request_id = r.id AND account_id = a.id;
  IF debit IS NULL OR debit <= 0 OR debit <> r.total_amount THEN
    RAISE EXCEPTION 'The original debit could not be verified.' USING ERRCODE = '23514';
  END IF;
  IF p_kind = 'DEBIT_REVERSAL' THEN
    IF r.workflow_state <> 'AUTHENTICATED' OR r.bank_processed_at IS NOT NULL OR EXISTS
      (SELECT 1 FROM reconciliation_lines WHERE request_id = r.id AND kind = 'PAYMENT' AND voided_at IS NULL) THEN
      RAISE EXCEPTION 'Only an authenticated, unmatched payment with no current processed tick can be reversed.' USING ERRCODE = '23514';
    END IF;
    IF p_amount IS NULL OR p_amount <> debit THEN
      RAISE EXCEPTION 'Confirm the amount: enter the full debit of % to reverse it.', to_char(debit, 'FM999,999,999,990.00') USING ERRCODE = '23514';
    END IF;
    delta := debit; p_date := today; p_reference := NULL; credited := 0;
  ELSE
    SELECT COALESCE(sum(credit_amount),0) INTO credited FROM bank_balance_history WHERE credit_request_id = r.id;
    p_reference := trim(p_reference);
    IF r.workflow_state <> 'PAID' OR p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount,2)
      OR p_amount > debit - credited OR p_date IS NULL OR p_date NOT BETWEEN addis_day(r.authenticated_at) AND today
      OR length(COALESCE(p_reference,'')) NOT BETWEEN 1 AND 128 OR p_in_balance IS NULL THEN
      RAISE EXCEPTION 'Check the return date, reference and amount remaining on the paid payment.' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM bank_balance_history WHERE credit_request_id = r.id AND lower(credit_reference) = lower(p_reference)) THEN
      RAISE EXCEPTION 'This return reference has already been recorded.' USING ERRCODE = '23514';
    END IF;
    delta := CASE WHEN p_in_balance THEN 0 ELSE p_amount END;
  END IF;

  was := r.workflow_state;
  UPDATE company_bank_accounts SET current_balance = current_balance + delta, balance_updated_at = clock_timestamp() WHERE id = a.id;
  INSERT INTO bank_balance_history(account_id,previous_balance,new_balance,updated_by,entry_kind,credit_request_id,credit_amount,credit_date,credit_reason,credit_reference)
  VALUES (a.id,a.current_balance,a.current_balance+delta,me,p_kind::balance_entry_kind,r.id,p_amount,p_date,trim(p_reason),p_reference)
  RETURNING id INTO entry;
  IF p_kind = 'DEBIT_REVERSAL' THEN PERFORM wf_move(r.id,'REVERSED'); END IF;
  SELECT workflow_state::text, version INTO now_state, now_version FROM payment_requests WHERE id = r.id;
  at := clock_timestamp();

  -- The role the person acted in: their role in the paying company that grants the permission (the lowest code when several do).
  SELECT min(ro.code) INTO acting FROM company_memberships m
    JOIN membership_roles mr ON mr.membership_id = m.id JOIN roles ro ON ro.id = mr.role_id AND ro.is_active
    JOIN role_permissions rp ON rp.role_id = ro.id JOIN permissions pe ON pe.id = rp.permission_id AND pe.code = credit_permission(p_kind)
   WHERE m.user_id = me AND m.company_id = r.debtor_company_id AND m.revoked_at IS NULL AND m.valid_from <= now() AND (m.valid_to IS NULL OR m.valid_to > now());
  returned := credited + p_amount;   -- everything credited back on this payment, this one included

  -- The payment's timeline. The correlation id is the balance entry, so the two can be joined.
  INSERT INTO approval_events (request_id, request_version, stage, action, actor_id, actor_role, reason, correlation_id, occurred_at)
  VALUES (r.id, now_version, 'AUTHORIZATION', CASE p_kind WHEN 'DEBIT_REVERSAL' THEN 'REVERSE_DEBIT' ELSE 'RECORD_RETURN' END, me, acting, trim(p_reason), entry, at);

  -- The audit record: everything a reviewer needs without opening anything else. Read through the audit report and its export.
  PERFORM treasury_audit(r.debtor_company_id, p_kind, 'PAYMENT_REQUEST', r.id, jsonb_build_object(
    'request_no', r.request_no, 'bank_reference', r.bank_reference, 'cheque_no', r.cheque_no,
    'company_id', r.debtor_company_id, 'company', (SELECT legal_name FROM companies WHERE id = r.debtor_company_id),
    'account', a.id, 'account_label', a.account_label,
    'authenticated_by', r.authenticated_by, 'authenticated_by_name', (SELECT full_name FROM users WHERE id = r.authenticated_by),
    'authenticated_at', r.authenticated_at,
    'reversed_by', me, 'reversed_by_name', (SELECT full_name FROM users WHERE id = me), 'reversed_by_role', acting, 'reversed_at', at,
    'self_reversal', r.authenticated_by IS NOT DISTINCT FROM me,
    'reason', trim(p_reason), 'amount', p_amount, 'posted', delta, 'date', p_date, 'reference', p_reference,
    'already_in_balance', p_kind = 'FUNDS_RETURNED' AND delta = 0,
    'original_amount', debit, 'credited_total', returned, 'net_paid', debit - returned,
    'previous_status', was, 'new_status', now_state,
    'balance_before', a.current_balance, 'balance_after', a.current_balance + delta,
    'balance_entry_id', entry));

  -- Who is told is decided when it is sent (outbox_recipients), so access withdrawn in between is respected. No amount in the payload.
  PERFORM wf_notify(r.id, CASE p_kind WHEN 'DEBIT_REVERSAL' THEN 'PAYMENT_REVERSED' ELSE 'PAYMENT_FUNDS_RETURNED' END,
    jsonb_build_object('actor_id', me, 'actor_name', (SELECT full_name FROM users WHERE id = me), 'reason', trim(p_reason)));
  RETURN entry;
END $$;
REVOKE ALL ON FUNCTION wf_credit_payment(uuid,integer,text,numeric,date,text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_credit_payment(uuid,integer,text,numeric,date,text,text,boolean) TO abig_app;

-- ---------------------------------------------------------------------------------------------------------------------
-- 4. Notifications: the request's creator, verifier and authenticator (and earlier reversers), while they can still see payment requests in
--    the paying company; never the person who acted. Shown in the bell as well as by email.
-- ---------------------------------------------------------------------------------------------------------------------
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
  IF e.event_type IN ('PAYMENT_REVERSED','PAYMENT_FUNDS_RETURNED') THEN
    ids := ARRAY(SELECT x FROM company_permission_users(r.debtor_company_id, 'payment_request:view') x
                  WHERE (x = r.created_by OR x IN (SELECT wf_stage_actors(r.id, 'VERIFICATION')) OR x IN (SELECT wf_stage_actors(r.id, 'AUTHORIZATION')))
                    AND x IS DISTINCT FROM (e.payload->>'actor_id')::uuid);
    RETURN QUERY SELECT u.id, u.email FROM users u WHERE u.is_active AND u.id = ANY (ids) ORDER BY u.email;
    RETURN;
  END IF;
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


CREATE OR REPLACE FUNCTION in_app_event(p_type text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $$
  SELECT p_type IN ('REQUEST_SUBMITTED','REQUEST_RESTARTED','REQUEST_VERIFIED','REQUEST_RETURNED','REQUEST_REJECTED','REQUEST_OVERDUE','REQUEST_PAID',
                    'REQUEST_SCHEDULE_BLOCKED','ACCOUNT_SHORTFALL','ACCOUNT_OPENING_OVERDUE','RECONCILIATION_SUBMITTED','RECONCILIATION_RETURNED',
                    'SUPPLIER_BANK_DETAILS_PENDING','PERSON_DETAILS_PENDING','ACCOUNT_DEACTIVATED','ACCOUNT_REACTIVATED',
                    'SUPPLIER_BANK_DETAILS_DEACTIVATED','SUPPLIER_BANK_DETAILS_REACTIVATED','COMPANY_DEACTIVATED','PERSON_BANK_DETAILS_DEACTIVATED',
                    'PAYMENT_REVERSED','PAYMENT_FUNDS_RETURNED') $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 5. A payment's credits name their balance entry, so the timeline can show each one's amount
-- ---------------------------------------------------------------------------------------------------------------------
DROP FUNCTION payment_credits(uuid);
CREATE FUNCTION payment_credits(p_request uuid)
RETURNS TABLE(entry_id uuid, kind text, amount numeric, posted numeric, received date, reason text, reference text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT h.id, h.entry_kind::text, h.credit_amount, h.new_balance - h.previous_balance, h.credit_date, h.credit_reason, h.credit_reference
  FROM bank_balance_history h JOIN payment_requests r ON r.id = h.credit_request_id
  WHERE r.id = p_request AND r.debtor_company_id IN (SELECT app_member_companies())
  ORDER BY h.updated_at, h.id
$$;
REVOKE ALL ON FUNCTION payment_credits(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION payment_credits(uuid) TO abig_app;

-- The audit trail: a company's Owners also read its debit reversals and recorded returns in full (Finance decision, 2026-12-11). Everything else reads
-- as before. The audit report hides the account's balances on such an entry from anyone without full access to that account (a shared account's).
DROP POLICY audit_read ON audit_events;
CREATE POLICY audit_read ON audit_events FOR SELECT TO abig_app
  USING (app_is_admin() OR (NOT audit_restricted(action) AND (actor_id = app_user_id() OR company_id IN (SELECT app_member_companies('FINANCE_MANAGER')) OR company_id IN (SELECT app_group_companies())
         OR (action IN ('DEBIT_REVERSAL', 'FUNDS_RETURNED') AND company_id IN (SELECT app_member_companies('OWNER'))))));
