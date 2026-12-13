-- ABIG Finance - The notification centre, rejection at verification, and reversal / returned-funds requests that an Accountant raises and a
-- Finance Manager or Owner decides.
--
--   1. Rejection at verification. wf_reject now rejects a request waiting for verification (a Finance Manager, payment_request:verify) as well as
--      one waiting for authentication (an Owner, as before). The same separation of duties (wf_assert_actor), a reason, the timeline and audit
--      record (wf_log), and the reservation is released by the state change, exactly as a rejection at authentication releases it.
--   2. Reversal and returned-funds requests (payment_credit_requests). An Accountant with payment_credit:request in the paying company asks for a
--      debit reversal or for returned funds to be recorded; it waits as PENDING. A Finance Manager or Owner with payment_credit:approve decides:
--      approving runs the existing wf_credit_payment (its permission, state, amount, reconciliation and version checks, balance entry, timeline,
--      audit and notification, all unchanged) as the approver, at that moment; rejecting needs a reason. Nobody decides their own request, whatever
--      roles they hold. One pending request per payment (a unique index), decided once (the row is locked, then must still be PENDING), and the
--      balance moves only on approval. The direct reversal and return of 20261211000200, self-reversal included, are unchanged.
--   3. Notifications. The bell and the new notification centre (my_notifications) show more of a payment's life to the people who took part in it:
--      authenticated, cancelled, adjusted, reconciled (week locked) and the new request events, and the creator learns their request was verified.
--      Extra in-app recipients come from in_app_recipients, which adds participants to the email recipients (outbox_recipients) and never takes the
--      person who acted; email recipients for every existing event are unchanged. Each in-app row records its company, for the company filter.
--      Rows about a payment the person can no longer see are hidden from the bell and the centre (app_can_see_request).
--   4. Reports. payment_credit_summary gives a payment's original amount, reversed and returned totals and net amount, and a flag, to anyone who
--      can see the payment.

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. Rejection at verification
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION wf_reject(p_request uuid, p_expected_version integer, p_reason text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r payment_requests; v int; role_name text; stage text; st text; corr uuid := gen_random_uuid();
BEGIN
  IF length(btrim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'a reason is required' USING ERRCODE = '23514'; END IF;
  SELECT workflow_state INTO st FROM payment_requests WHERE id = p_request;
  stage := CASE st WHEN 'RESERVED' THEN 'VERIFICATION' WHEN 'VERIFIED' THEN 'AUTHORIZATION' END;
  IF stage IS NULL THEN
    RAISE EXCEPTION 'only a request waiting for verification (by a Finance Manager) or authentication (by an Owner) can be rejected' USING ERRCODE = '42501';
  END IF;
  role_name := wf_assert_actor(p_request, stage);
  r := wf_lock(p_request, p_expected_version);
  IF r.workflow_state::text <> st THEN RAISE EXCEPTION 'the request changed; reload it before acting' USING ERRCODE = '40001'; END IF;
  v := wf_move(p_request, 'REJECTED');
  PERFORM wf_log(p_request, v, stage, 'REJECT', role_name, p_reason, corr);
  PERFORM wf_notify(p_request, 'REQUEST_REJECTED', jsonb_build_object('reason', p_reason, 'stage', stage));
  RETURN v;
END $$;

-- Every workflow notification records who acted, so the in-app notification is never sent to that person. The payload given wins.
CREATE OR REPLACE FUNCTION wf_notify(p_request uuid, p_event text, p_payload jsonb DEFAULT '{}'::jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO notification_outbox (event_type, request_id, payload)
  SELECT p_event, r.id, jsonb_strip_nulls(jsonb_build_object('actor_id', app_user_id())) || p_payload
                        || jsonb_build_object('request_no', r.request_no, 'state', r.workflow_state, 'version', r.version)
    FROM payment_requests r WHERE r.id = p_request $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. Reversal and returned-funds requests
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
  IF rc = 'ACCOUNTANT' AND pc = 'payment_credit:approve' THEN
    RAISE EXCEPTION 'Accountants cannot approve reversal or returned-funds requests' USING ERRCODE = '23514';
  END IF;
  IF rc = 'FINANCE_MANAGER' AND pc = 'payment_request:authenticate' THEN
    RAISE EXCEPTION 'Finance Managers cannot authenticate payments' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

INSERT INTO permissions (code, resource, action, description) VALUES
  ('payment_credit:request', 'payment_credit', 'request', 'Ask for a debit reversal or for returned funds to be recorded on a payment'),
  ('payment_credit:approve', 'payment_credit', 'approve', 'Approve or reject a debit reversal or returned-funds request');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'payment_credit:request' WHERE r.code = 'ACCOUNTANT';
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'payment_credit:approve' WHERE r.code IN ('FINANCE_MANAGER', 'OWNER');

CREATE TABLE payment_credit_requests (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id       uuid NOT NULL REFERENCES payment_requests(id),
  company_id       uuid NOT NULL REFERENCES companies(id),
  account_id       uuid NOT NULL REFERENCES company_bank_accounts(id),
  kind             text NOT NULL CHECK (kind IN ('DEBIT_REVERSAL', 'FUNDS_RETURNED')),
  amount           numeric(19,4) NOT NULL CHECK (amount > 0),
  credit_date      date,
  reference        text,
  in_balance       boolean,
  reason           text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 1000),
  payment_version  integer NOT NULL,
  status           text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  requested_by     uuid NOT NULL REFERENCES users(id),
  requested_role   text NOT NULL,
  requested_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  decided_by       uuid REFERENCES users(id),
  decided_role     text,
  decided_at       timestamptz,
  decision_reason  text,
  balance_entry_id uuid UNIQUE REFERENCES bank_balance_history(id),
  CONSTRAINT payment_credit_requests_kind_fields_chk CHECK (CASE kind
    WHEN 'DEBIT_REVERSAL' THEN credit_date IS NULL AND reference IS NULL AND in_balance IS NULL
    ELSE credit_date IS NOT NULL AND length(COALESCE(reference, '')) BETWEEN 1 AND 128 AND in_balance IS NOT NULL END),
  CONSTRAINT payment_credit_requests_decision_chk CHECK (CASE status
    WHEN 'PENDING' THEN num_nonnulls(decided_by, decided_role, decided_at, decision_reason, balance_entry_id) = 0
    WHEN 'APPROVED' THEN decided_by IS NOT NULL AND decided_role IS NOT NULL AND decided_at IS NOT NULL AND balance_entry_id IS NOT NULL
    ELSE decided_by IS NOT NULL AND decided_role IS NOT NULL AND decided_at IS NOT NULL AND balance_entry_id IS NULL
         AND length(btrim(COALESCE(decision_reason, ''))) BETWEEN 3 AND 1000 END),
  CONSTRAINT payment_credit_requests_not_own_chk CHECK (decided_by IS NULL OR decided_by <> requested_by)
);
-- One request waiting per payment: a second one, or two at the same moment, is refused.
CREATE UNIQUE INDEX payment_credit_requests_one_pending ON payment_credit_requests (request_id) WHERE status = 'PENDING';
CREATE INDEX payment_credit_requests_request_idx ON payment_credit_requests (request_id, requested_at);
CREATE INDEX payment_credit_requests_pending_idx ON payment_credit_requests (company_id, requested_at) WHERE status = 'PENDING';

-- A request is decided once and never edited or removed afterwards.
CREATE FUNCTION payment_credit_requests_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN RAISE EXCEPTION 'reversal and returned-funds requests are never removed' USING ERRCODE = '42501'; END IF;
  IF OLD.status <> 'PENDING' OR NEW.status = 'PENDING'
     OR to_jsonb(NEW) - ARRAY['status','decided_by','decided_role','decided_at','decision_reason','balance_entry_id']
        <> to_jsonb(OLD) - ARRAY['status','decided_by','decided_role','decided_at','decision_reason','balance_entry_id'] THEN
    RAISE EXCEPTION 'a reversal or returned-funds request is decided once, and its request is never changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_credit_requests_guard BEFORE UPDATE OR DELETE ON payment_credit_requests FOR EACH ROW EXECUTE FUNCTION payment_credit_requests_guard();
CREATE TRIGGER payment_credit_requests_no_truncate BEFORE TRUNCATE ON payment_credit_requests FOR EACH STATEMENT EXECUTE FUNCTION payment_credit_requests_guard();

ALTER TABLE payment_credit_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY payment_credit_requests_read ON payment_credit_requests FOR SELECT TO abig_app USING (company_id IN (SELECT app_member_companies()));
GRANT SELECT ON payment_credit_requests TO abig_app;

ALTER TABLE approval_events DROP CONSTRAINT approval_events_action_check;
ALTER TABLE approval_events ADD CONSTRAINT approval_events_action_check
  CHECK (action IN ('SUBMIT','VERIFY','AUTHORIZE','RETURN','REJECT','CANCEL','ADJUST','INVALIDATE','SCHEDULE','UNSCHEDULE','REVERSE_DEBIT','RECORD_RETURN',
                    'CREDIT_REQUESTED','CREDIT_REJECTED'));

-- The role the signed-in person holds in a company that grants a permission (the lowest code when several do), or null.
CREATE FUNCTION app_member_role_for(p_company uuid, p_perm text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT min(ro.code) FROM company_memberships m JOIN users u ON u.id = m.user_id AND u.is_active
    JOIN membership_roles mr ON mr.membership_id = m.id JOIN roles ro ON ro.id = mr.role_id AND ro.is_active
    JOIN role_permissions rp ON rp.role_id = ro.id JOIN permissions pe ON pe.id = rp.permission_id AND pe.code = p_perm
   WHERE m.user_id = app_user_id() AND m.company_id = p_company AND m.revoked_at IS NULL AND m.valid_from <= now() AND (m.valid_to IS NULL OR m.valid_to > now()) $$;

-- Whether the signed-in person may ask for a credit on this payment: payment_credit:request through a role of their own in the paying company.
-- Like the direct reversal, no administrator bypass.
CREATE FUNCTION app_can_request_credit(p_request uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM payment_requests r WHERE r.id = p_request AND r.debtor_company_id IN (SELECT app_member_permitted_companies('payment_credit:request'))) $$;
-- Whether the signed-in person may decide this request now: it is pending, they did not ask for it, and a role of theirs in the paying company
-- grants payment_credit:approve and the permission the credit itself needs (payment_request:reverse or payment_request:record_return).
CREATE FUNCTION app_can_decide_credit(p_credit uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM payment_credit_requests q WHERE q.id = p_credit AND q.status = 'PENDING' AND q.requested_by <> app_user_id()
                   AND q.company_id IN (SELECT app_member_permitted_companies('payment_credit:approve'))
                   AND app_can_credit(q.request_id, q.kind)) $$;

/** The checks a credit must pass, shared by the request (here) and, through wf_credit_payment, by the approval. Raises; returns the original debit. */
CREATE FUNCTION credit_request_checks(r payment_requests, a company_bank_accounts, p_kind text, p_amount numeric, p_date date, p_reference text, p_reason text, p_in_balance boolean)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE debit numeric; credited numeric; today date := addis_day(treasury_now());
BEGIN
  IF a.id IS DISTINCT FROM r.debit_account_id OR p_kind IS NULL OR p_kind NOT IN ('DEBIT_REVERSAL','FUNDS_RETURNED')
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
  ELSE
    SELECT COALESCE(sum(credit_amount),0) INTO credited FROM bank_balance_history WHERE credit_request_id = r.id;
    IF r.workflow_state <> 'PAID' OR p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount,2)
      OR p_amount > debit - credited OR p_date IS NULL OR p_date NOT BETWEEN addis_day(r.authenticated_at) AND today
      OR length(COALESCE(trim(p_reference),'')) NOT BETWEEN 1 AND 128 OR p_in_balance IS NULL THEN
      RAISE EXCEPTION 'Check the return date, reference and amount remaining on the paid payment.' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM bank_balance_history WHERE credit_request_id = r.id AND lower(credit_reference) = lower(trim(p_reference))) THEN
      RAISE EXCEPTION 'This return reference has already been recorded.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN debit;
END $$;
REVOKE ALL ON FUNCTION credit_request_checks(payment_requests, company_bank_accounts, text, numeric, date, text, text, boolean) FROM PUBLIC;

-- An Accountant asks. Nothing moves: the request waits for a Finance Manager or Owner.
CREATE FUNCTION request_payment_credit(p_request uuid, p_version integer, p_kind text, p_amount numeric, p_date date, p_reference text, p_reason text, p_in_balance boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r payment_requests; a company_bank_accounts; me uuid := app_user_id(); debit numeric; credited numeric; acting text; q uuid; at timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO r FROM payment_requests WHERE id = p_request;
  IF me IS NULL OR r.id IS NULL OR NOT app_can_request_credit(r.id) THEN
    RAISE EXCEPTION 'Asking for a reversal or returned funds needs the request permission (payment_credit:request) in the paying company.' USING ERRCODE = '42501';
  END IF;
  -- The same lock order as wf_credit_payment and weekly reconciliation: the account, then the payment.
  SELECT * INTO STRICT a FROM company_bank_accounts WHERE id = r.debit_account_id FOR UPDATE;
  IF p_version IS NULL THEN RAISE EXCEPTION 'Check the payment and enter a reason (3 to 1000 characters).' USING ERRCODE = '23514'; END IF;
  r := wf_lock(p_request, p_version);
  IF EXISTS (SELECT 1 FROM payment_credit_requests WHERE request_id = r.id AND status = 'PENDING') THEN
    RAISE EXCEPTION 'A reversal or returned-funds request for this payment is already waiting for approval.' USING ERRCODE = '23514';
  END IF;
  debit := credit_request_checks(r, a, p_kind, p_amount, p_date, p_reference, p_reason, p_in_balance);
  acting := app_member_role_for(r.debtor_company_id, 'payment_credit:request');
  INSERT INTO payment_credit_requests (request_id, company_id, account_id, kind, amount, credit_date, reference, in_balance, reason, payment_version, requested_by, requested_role, requested_at)
  VALUES (r.id, r.debtor_company_id, a.id, p_kind, p_amount,
          CASE WHEN p_kind = 'FUNDS_RETURNED' THEN p_date END, CASE WHEN p_kind = 'FUNDS_RETURNED' THEN trim(p_reference) END,
          CASE WHEN p_kind = 'FUNDS_RETURNED' THEN p_in_balance END, trim(p_reason), r.version, me, acting, at)
  RETURNING id INTO q;
  SELECT COALESCE(sum(credit_amount),0) INTO credited FROM bank_balance_history WHERE credit_request_id = r.id;

  INSERT INTO approval_events (request_id, request_version, stage, action, actor_id, actor_role, reason, correlation_id, occurred_at)
  VALUES (r.id, r.version, 'AUTHORIZATION', 'CREDIT_REQUESTED', me, acting, trim(p_reason), q, at);
  PERFORM treasury_audit(r.debtor_company_id, 'CREDIT_REQUESTED', 'PAYMENT_REQUEST', r.id, jsonb_build_object(
    'credit_request_id', q, 'kind', p_kind, 'request_no', r.request_no, 'company_id', r.debtor_company_id,
    'account', a.id, 'account_label', a.account_label, 'amount', p_amount,
    'date', CASE WHEN p_kind = 'FUNDS_RETURNED' THEN p_date END, 'reference', CASE WHEN p_kind = 'FUNDS_RETURNED' THEN trim(p_reference) END,
    'already_in_balance', CASE WHEN p_kind = 'FUNDS_RETURNED' THEN p_in_balance END, 'reason', trim(p_reason),
    'requested_by', me, 'requested_by_name', (SELECT full_name FROM users WHERE id = me), 'requested_by_role', acting, 'requested_at', at,
    'original_amount', debit, 'credited_before', credited, 'status', 'PENDING'));
  PERFORM wf_notify(r.id, 'CREDIT_REQUEST_SUBMITTED', jsonb_build_object('credit_request_id', q, 'credit_kind', p_kind, 'actor_id', me,
    'actor_name', (SELECT full_name FROM users WHERE id = me), 'reason', trim(p_reason)));
  RETURN q;
END $$;

-- A Finance Manager or Owner decides. Approving runs wf_credit_payment as them, now: every check is made again on the payment as it is now.
CREATE FUNCTION decide_payment_credit(p_credit uuid, p_approve boolean, p_reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE q payment_credit_requests; r payment_requests; me uuid := app_user_id(); acting text; entry uuid; at timestamptz; note text := NULLIF(trim(COALESCE(p_reason, '')), '');
        debit numeric; credited numeric; ver int;
BEGIN
  SELECT * INTO q FROM payment_credit_requests WHERE id = p_credit;
  IF me IS NULL OR q.id IS NULL OR q.company_id NOT IN (SELECT app_member_companies()) THEN
    RAISE EXCEPTION 'Reversal or returned-funds request not found.' USING ERRCODE = 'P0002';
  END IF;
  IF q.company_id NOT IN (SELECT app_member_permitted_companies('payment_credit:approve')) THEN
    RAISE EXCEPTION 'Deciding a reversal or returned-funds request needs the approve permission (payment_credit:approve) in the paying company.' USING ERRCODE = '42501';
  END IF;
  IF q.requested_by = me THEN
    RAISE EXCEPTION 'You asked for this. Someone else must approve or reject it.' USING ERRCODE = '42501';
  END IF;
  IF p_approve IS NULL THEN RAISE EXCEPTION 'Choose whether to approve or reject the request.' USING ERRCODE = '23514'; END IF;
  -- The account first, as everywhere else, then the request row: a second decision waits here and then finds it decided.
  PERFORM 1 FROM company_bank_accounts WHERE id = q.account_id FOR UPDATE;
  SELECT * INTO q FROM payment_credit_requests WHERE id = p_credit FOR UPDATE;
  IF q.status <> 'PENDING' THEN
    RAISE EXCEPTION 'This request was already %.', lower(q.status) USING ERRCODE = '40001';
  END IF;
  acting := app_member_role_for(q.company_id, 'payment_credit:approve');
  SELECT * INTO r FROM payment_requests WHERE id = q.request_id;

  IF p_approve THEN
    IF note IS NOT NULL AND length(note) > 1000 THEN RAISE EXCEPTION 'Keep the note under 1000 characters.' USING ERRCODE = '23514'; END IF;
    entry := wf_credit_payment(q.request_id, r.version, q.kind, q.amount, CASE WHEN q.kind = 'FUNDS_RETURNED' THEN q.credit_date END,
                               q.reference, q.reason, q.in_balance);
    at := clock_timestamp();
    UPDATE payment_credit_requests SET status = 'APPROVED', decided_by = me, decided_role = acting, decided_at = at, decision_reason = note, balance_entry_id = entry WHERE id = q.id;
    -- The notification wf_credit_payment just queued names the request and its requester, so they are told too.
    UPDATE notification_outbox SET payload = payload || jsonb_build_object('credit_request_id', q.id, 'requested_by', q.requested_by,
                                                                          'requested_by_name', (SELECT full_name FROM users WHERE id = q.requested_by))
     WHERE request_id = q.request_id AND event_type IN ('PAYMENT_REVERSED','PAYMENT_FUNDS_RETURNED') AND created_at = now() AND delivered_at IS NULL;
    SELECT previous_balance - new_balance INTO debit FROM bank_balance_history WHERE request_id = q.request_id AND account_id = q.account_id;
    SELECT COALESCE(sum(credit_amount),0) INTO credited FROM bank_balance_history WHERE credit_request_id = q.request_id;
    PERFORM treasury_audit(q.company_id, 'CREDIT_REQUEST_APPROVED', 'PAYMENT_REQUEST', q.request_id, jsonb_build_object(
      'credit_request_id', q.id, 'kind', q.kind, 'request_no', r.request_no, 'company_id', q.company_id, 'account', q.account_id,
      'amount', q.amount, 'date', q.credit_date, 'reference', q.reference, 'already_in_balance', q.in_balance, 'reason', q.reason,
      'requested_by', q.requested_by, 'requested_by_name', (SELECT full_name FROM users WHERE id = q.requested_by), 'requested_by_role', q.requested_role, 'requested_at', q.requested_at,
      'decided_by', me, 'decided_by_name', (SELECT full_name FROM users WHERE id = me), 'decided_by_role', acting, 'decided_at', at,
      'decision', 'APPROVED', 'note', note, 'balance_entry_id', entry,
      'posted', (SELECT new_balance - previous_balance FROM bank_balance_history WHERE id = entry),
      'original_amount', debit, 'credited_total', credited, 'net_paid', debit - credited,
      'previous_status', r.workflow_state, 'new_status', (SELECT workflow_state FROM payment_requests WHERE id = q.request_id)));
    RETURN entry;
  END IF;

  IF note IS NULL OR length(note) NOT BETWEEN 3 AND 1000 THEN
    RAISE EXCEPTION 'Enter why the request is rejected (3 to 1000 characters).' USING ERRCODE = '23514';
  END IF;
  at := clock_timestamp();
  UPDATE payment_credit_requests SET status = 'REJECTED', decided_by = me, decided_role = acting, decided_at = at, decision_reason = note WHERE id = q.id;
  SELECT version INTO ver FROM payment_requests WHERE id = q.request_id;
  INSERT INTO approval_events (request_id, request_version, stage, action, actor_id, actor_role, reason, correlation_id, occurred_at)
  VALUES (q.request_id, ver, 'AUTHORIZATION', 'CREDIT_REJECTED', me, acting, note, q.id, at);
  PERFORM treasury_audit(q.company_id, 'CREDIT_REQUEST_REJECTED', 'PAYMENT_REQUEST', q.request_id, jsonb_build_object(
    'credit_request_id', q.id, 'kind', q.kind, 'request_no', r.request_no, 'company_id', q.company_id, 'account', q.account_id,
    'amount', q.amount, 'date', q.credit_date, 'reference', q.reference, 'reason', q.reason,
    'requested_by', q.requested_by, 'requested_by_name', (SELECT full_name FROM users WHERE id = q.requested_by), 'requested_by_role', q.requested_role, 'requested_at', q.requested_at,
    'decided_by', me, 'decided_by_name', (SELECT full_name FROM users WHERE id = me), 'decided_by_role', acting, 'decided_at', at,
    'decision', 'REJECTED', 'rejection_reason', note));
  PERFORM wf_notify(q.request_id, 'CREDIT_REQUEST_REJECTED', jsonb_build_object('credit_request_id', q.id, 'credit_kind', q.kind, 'actor_id', me,
    'actor_name', (SELECT full_name FROM users WHERE id = me), 'reason', note, 'requested_by', q.requested_by));
  RETURN NULL;
END $$;

-- A payment's requests, for its page: its own company's members only, with the names of who asked and who decided.
CREATE FUNCTION payment_credit_requests_of(p_request uuid)
RETURNS TABLE (id uuid, kind text, amount numeric, credit_date date, reference text, in_balance boolean, reason text, status text,
               requested_by uuid, requested_by_name text, requested_role text, requested_at timestamptz,
               decided_by_name text, decided_role text, decided_at timestamptz, decision_reason text, balance_entry_id uuid, can_decide boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT q.id, q.kind, q.amount, q.credit_date, q.reference, q.in_balance, q.reason, q.status, q.requested_by, ru.full_name, q.requested_role, q.requested_at,
         du.full_name, q.decided_role, q.decided_at, q.decision_reason, q.balance_entry_id, app_can_decide_credit(q.id)
    FROM payment_credit_requests q JOIN users ru ON ru.id = q.requested_by LEFT JOIN users du ON du.id = q.decided_by
   WHERE q.request_id = p_request AND q.company_id IN (SELECT app_member_companies())
   ORDER BY q.requested_at DESC $$;

-- The requests waiting for the signed-in person's decision, for the Approvals page.
CREATE FUNCTION app_pending_credit_requests()
RETURNS TABLE (id uuid, request_id uuid, request_no text, company_id uuid, company_name text, kind text, amount numeric, credit_date date, reference text,
               reason text, requested_by_name text, requested_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT q.id, q.request_id, r.request_no, q.company_id, c.legal_name, q.kind, q.amount, q.credit_date, q.reference, q.reason, u.full_name, q.requested_at
    FROM payment_credit_requests q JOIN payment_requests r ON r.id = q.request_id JOIN companies c ON c.id = q.company_id JOIN users u ON u.id = q.requested_by
   WHERE q.status = 'PENDING' AND app_can_decide_credit(q.id)
   ORDER BY q.requested_at $$;

REVOKE ALL ON FUNCTION app_member_role_for(uuid, text), app_can_request_credit(uuid), app_can_decide_credit(uuid),
  request_payment_credit(uuid, integer, text, numeric, date, text, text, boolean), decide_payment_credit(uuid, boolean, text),
  payment_credit_requests_of(uuid), app_pending_credit_requests() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_can_request_credit(uuid), app_can_decide_credit(uuid),
  request_payment_credit(uuid, integer, text, numeric, date, text, text, boolean), decide_payment_credit(uuid, boolean, text),
  payment_credit_requests_of(uuid), app_pending_credit_requests() TO abig_app;

-- The audit trail: a company's Owners read its credit requests in full too, as they read its reversals and returns.
DROP POLICY audit_read ON audit_events;
CREATE POLICY audit_read ON audit_events FOR SELECT TO abig_app
  USING (app_is_admin() OR (NOT audit_restricted(action) AND (actor_id = app_user_id() OR company_id IN (SELECT app_member_companies('FINANCE_MANAGER')) OR company_id IN (SELECT app_group_companies())
         OR (action IN ('DEBIT_REVERSAL', 'FUNDS_RETURNED', 'CREDIT_REQUESTED', 'CREDIT_REQUEST_APPROVED', 'CREDIT_REQUEST_REJECTED')
             AND company_id IN (SELECT app_member_companies('OWNER'))))));

-- ---------------------------------------------------------------------------------------------------------------------
-- 3. Notifications
-- ---------------------------------------------------------------------------------------------------------------------
-- Email recipients: unchanged for every existing event, apart from the requester of an approved credit request, who is now told of the reversal
-- or return they asked for. The new request events go to the people who can decide (while it waits) and to the requester (when rejected).
CREATE OR REPLACE FUNCTION outbox_recipients(p_event uuid)
 RETURNS TABLE(user_id uuid, email text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER ROWS 10
 SET search_path = public, pg_temp
AS $$
DECLARE e notification_outbox; r payment_requests; ids uuid[]; w treasury_weeks; owner_c uuid; acct uuid; sd supplier_bank_details; q payment_credit_requests;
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
        || ARRAY(SELECT DISTINCT q2.created_by FROM payment_requests q2
                  WHERE q2.supplier_bank_detail_id = sd.id AND q2.workflow_state IN ('DRAFT','SCHEDULED','RESERVED','VERIFIED','AUTHENTICATED'));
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
                  WHERE (x = r.created_by OR x IN (SELECT wf_stage_actors(r.id, 'VERIFICATION')) OR x IN (SELECT wf_stage_actors(r.id, 'AUTHORIZATION'))
                         OR x = (e.payload->>'requested_by')::uuid)
                    AND x IS DISTINCT FROM (e.payload->>'actor_id')::uuid);
    RETURN QUERY SELECT u.id, u.email FROM users u WHERE u.is_active AND u.id = ANY (ids) ORDER BY u.email;
    RETURN;
  END IF;
  IF e.event_type = 'CREDIT_REQUEST_SUBMITTED' THEN
    -- While it waits: whoever may decide it (never the requester). Once decided, nobody.
    SELECT * INTO q FROM payment_credit_requests WHERE id = (e.payload->>'credit_request_id')::uuid;
    ids := CASE WHEN q.status = 'PENDING' THEN
             ARRAY(SELECT x FROM company_permission_users(q.company_id, 'payment_credit:approve') x
                    WHERE x <> q.requested_by AND x IN (SELECT company_permission_users(q.company_id, credit_permission(q.kind))))
           ELSE '{}'::uuid[] END;
    RETURN QUERY SELECT u.id, u.email FROM users u WHERE u.is_active AND u.id = ANY (ids) ORDER BY u.email;
    RETURN;
  END IF;
  IF e.event_type = 'CREDIT_REQUEST_REJECTED' THEN
    ids := ARRAY(SELECT x FROM company_permission_users(r.debtor_company_id, 'payment_request:view') x WHERE x = (e.payload->>'requested_by')::uuid);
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

-- In-app recipients: the email recipients, plus the payment's participants for the events of its life that concern them, minus whoever acted.
-- Participants are its creator and everyone who acted at verification or authentication, and only while they can still see payment requests in
-- the paying company.
CREATE FUNCTION in_app_recipients(p_event uuid) RETURNS SETOF uuid LANGUAGE plpgsql STABLE SECURITY DEFINER ROWS 10 SET search_path = public, pg_temp AS $$
DECLARE e notification_outbox; r payment_requests; extra uuid[] := '{}'; actor uuid;
BEGIN
  SELECT * INTO e FROM notification_outbox WHERE id = p_event;
  IF e.id IS NULL THEN RETURN; END IF;
  actor := CASE WHEN e.payload->>'actor_id' ~* '^[0-9a-f-]{36}$' THEN (e.payload->>'actor_id')::uuid END;
  IF e.request_id IS NOT NULL THEN
    SELECT * INTO r FROM payment_requests WHERE id = e.request_id;
    IF e.event_type = 'REQUEST_VERIFIED' THEN
      extra := ARRAY[r.created_by];
    -- (A returned request is a draft again, which only its creator can see: the email's recipient, the creator, is enough.)
    ELSIF e.event_type IN ('REQUEST_REJECTED','REQUEST_CANCELLED','REQUEST_ADJUSTED','REQUEST_AUTHORIZED','REQUEST_PAID') THEN
      extra := ARRAY[r.created_by] || ARRAY(SELECT wf_stage_actors(r.id, 'VERIFICATION')) || ARRAY(SELECT wf_stage_actors(r.id, 'AUTHORIZATION'));
    END IF;
    extra := ARRAY(SELECT x FROM unnest(extra) x WHERE x IN (SELECT company_permission_users(r.debtor_company_id, 'payment_request:view')));
  END IF;
  RETURN QUERY SELECT DISTINCT u.id FROM users u
    WHERE u.is_active AND u.id IS DISTINCT FROM actor AND (u.id IN (SELECT o.user_id FROM outbox_recipients(e.id) o) OR u.id = ANY (extra));
END $$;
REVOKE ALL ON FUNCTION in_app_recipients(uuid) FROM PUBLIC;

-- The event types that reach the bell and the notification centre.
CREATE OR REPLACE FUNCTION in_app_event(p_type text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT p_type IN ('REQUEST_SUBMITTED','REQUEST_RESTARTED','REQUEST_VERIFIED','REQUEST_RETURNED','REQUEST_REJECTED','REQUEST_OVERDUE','REQUEST_PAID',
                    'REQUEST_SCHEDULE_BLOCKED','ACCOUNT_SHORTFALL','ACCOUNT_OPENING_OVERDUE','RECONCILIATION_SUBMITTED','RECONCILIATION_RETURNED',
                    'SUPPLIER_BANK_DETAILS_PENDING','PERSON_DETAILS_PENDING','ACCOUNT_DEACTIVATED','ACCOUNT_REACTIVATED',
                    'SUPPLIER_BANK_DETAILS_DEACTIVATED','SUPPLIER_BANK_DETAILS_REACTIVATED','COMPANY_DEACTIVATED','PERSON_BANK_DETAILS_DEACTIVATED',
                    'PAYMENT_REVERSED','PAYMENT_FUNDS_RETURNED',
                    'REQUEST_AUTHORIZED','REQUEST_CANCELLED','REQUEST_ADJUSTED','RECONCILIATION_LOCKED',
                    'CREDIT_REQUEST_SUBMITTED','CREDIT_REQUEST_REJECTED') $$;

-- Each notification's company, for the centre's company filter: the payment's company, or the one the event names.
ALTER TABLE user_notifications ADD COLUMN company_id uuid REFERENCES companies(id);
UPDATE user_notifications n SET company_id = r.debtor_company_id FROM payment_requests r WHERE r.id = n.request_id;
UPDATE user_notifications n SET company_id = (o.payload->>'company_id')::uuid FROM notification_outbox o
 WHERE n.company_id IS NULL AND o.id = n.event_id AND o.payload->>'company_id' ~* '^[0-9a-f-]{36}$' AND EXISTS (SELECT 1 FROM companies c WHERE c.id = (o.payload->>'company_id')::uuid);
CREATE INDEX user_notifications_company_idx ON user_notifications (user_id, company_id, created_at DESC);

CREATE OR REPLACE FUNCTION fan_out_notifications(p_limit integer DEFAULT 200) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE e notification_outbox; n int := 0; k int; co uuid;
BEGIN
  FOR e IN SELECT * FROM notification_outbox WHERE in_app_at IS NULL ORDER BY created_at, id LIMIT least(greatest(coalesce(p_limit, 200), 1), 1000) FOR UPDATE SKIP LOCKED LOOP
    IF in_app_event(e.event_type) THEN
      co := COALESCE((SELECT debtor_company_id FROM payment_requests WHERE id = e.request_id),
                     CASE WHEN e.payload->>'company_id' ~* '^[0-9a-f-]{36}$' THEN (SELECT c.id FROM companies c WHERE c.id = (e.payload->>'company_id')::uuid) END);
      INSERT INTO user_notifications (user_id, event_id, event_type, request_id, payload, created_at, company_id)
      SELECT x, e.id, e.event_type, e.request_id,
             COALESCE((SELECT jsonb_object_agg(kv.key, kv.value) FROM jsonb_each(e.payload) kv
                        WHERE kv.key IN ('request_no','reason','account_label','week_start','supplier_name','person_name','company_name','path','scheduled_for',
                                         'overdue_amount','balance','reserved','shortfall_amount',
                                         'actor_name','stage','credit_kind','credit_request_id','requested_by_name')), '{}'::jsonb)
             -- Who acted, by name, for the in-app title; the email payload (and so its subject) is left as it was.
             || CASE WHEN e.payload ? 'actor_name' OR coalesce(e.payload->>'actor_id', '') !~* '^[0-9a-f-]{36}$' THEN '{}'::jsonb
                     ELSE COALESCE((SELECT jsonb_build_object('actor_name', u.full_name) FROM users u WHERE u.id = (e.payload->>'actor_id')::uuid), '{}'::jsonb) END,
             e.created_at, co
        FROM in_app_recipients(e.id) x
      ON CONFLICT (event_id, user_id) DO NOTHING;
      GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
    END IF;
    UPDATE notification_outbox SET in_app_at = now() WHERE id = e.id;
  END LOOP;
  RETURN n;
END $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 4. A payment's credits in figures, for reports and flags
-- ---------------------------------------------------------------------------------------------------------------------
-- original: the amount debited; reversed and returned: what came back; net: what the payment cost in the end. The flag: REJECTED, REVERSED,
-- FULLY_RETURNED, PARTIALLY_RETURNED or null. Nothing for a payment the person cannot see. A Paid payment stays Paid whatever comes back.
CREATE FUNCTION payment_credit_summary(p_request uuid)
RETURNS TABLE (original numeric, reversed numeric, returned numeric, net numeric, flag text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH c AS (SELECT COALESCE(sum(h.credit_amount) FILTER (WHERE h.entry_kind = 'DEBIT_REVERSAL'), 0) AS rev,
                    COALESCE(sum(h.credit_amount) FILTER (WHERE h.entry_kind = 'FUNDS_RETURNED'), 0) AS ret
               FROM bank_balance_history h WHERE h.credit_request_id = p_request)
  SELECT r.total_amount, c.rev, c.ret, r.total_amount - c.rev - c.ret,
         CASE WHEN r.workflow_state = 'REJECTED' THEN 'REJECTED' WHEN r.workflow_state = 'REVERSED' THEN 'REVERSED'
              WHEN c.ret > 0 AND c.ret >= r.total_amount THEN 'FULLY_RETURNED' WHEN c.ret > 0 THEN 'PARTIALLY_RETURNED' END
    FROM payment_requests r CROSS JOIN c WHERE r.id = p_request AND app_can_see_request(p_request) $$;
REVOKE ALL ON FUNCTION payment_credit_summary(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION payment_credit_summary(uuid) TO abig_app;

-- Whether a notification still asks something of the signed-in person.
CREATE FUNCTION notification_needs_action(p_type text, p_request uuid, p_payload jsonb, p_read boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN p_type IN ('REQUEST_SUBMITTED','REQUEST_RESTARTED','REQUEST_VERIFIED') THEN EXISTS (SELECT 1 FROM app_actionable_requests() a WHERE a.request_id = p_request)
    WHEN p_type = 'REQUEST_RETURNED' THEN EXISTS (SELECT 1 FROM payment_requests r WHERE r.id = p_request AND r.workflow_state = 'DRAFT' AND r.created_by = app_user_id())
    WHEN p_type = 'CREDIT_REQUEST_SUBMITTED' THEN p_payload->>'credit_request_id' ~* '^[0-9a-f-]{36}$' AND app_can_decide_credit((p_payload->>'credit_request_id')::uuid)
    WHEN p_type IN ('RECONCILIATION_SUBMITTED','RECONCILIATION_RETURNED','ACCOUNT_OPENING_OVERDUE','ACCOUNT_SHORTFALL','REQUEST_OVERDUE','REQUEST_SCHEDULE_BLOCKED') THEN NOT p_read
    ELSE false END $$;

-- The signed-in person's notifications that they may still see: not those about a payment they can no longer see.
CREATE FUNCTION app_visible_notification(p_request uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT p_request IS NULL OR app_can_see_request(p_request) $$;

-- The notification centre: the signed-in person's own notifications only, filtered, newest first, with the total for paging.
CREATE FUNCTION my_notifications(p_from date, p_to date, p_company uuid, p_types text[], p_status text, p_limit integer, p_offset integer)
RETURNS TABLE (id uuid, event_type text, request_id uuid, company_id uuid, company_name text, payload jsonb, created_at timestamptz, read_at timestamptz,
               actionable boolean, flag text, total bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH mine AS (
    SELECT n.* FROM user_notifications n
     WHERE n.user_id = app_user_id() AND app_visible_notification(n.request_id)
       AND (p_from IS NULL OR addis_day(n.created_at) >= p_from) AND (p_to IS NULL OR addis_day(n.created_at) <= p_to)
       AND (p_company IS NULL OR n.company_id = p_company)
       AND (p_types IS NULL OR cardinality(p_types) = 0 OR n.event_type = ANY (p_types))
       AND (p_status IS NULL OR (p_status = 'unread' AND n.read_at IS NULL) OR (p_status = 'read' AND n.read_at IS NOT NULL)))
  SELECT m.id, m.event_type, m.request_id, m.company_id, CASE WHEN m.company_id IN (SELECT app_readable_companies()) THEN c.legal_name END,
         m.payload, m.created_at, m.read_at, notification_needs_action(m.event_type, m.request_id, m.payload, m.read_at IS NOT NULL),
         (SELECT s.flag FROM payment_credit_summary(m.request_id) s), count(*) OVER ()
    FROM mine m LEFT JOIN companies c ON c.id = m.company_id
   ORDER BY m.created_at DESC, m.id
   LIMIT least(greatest(coalesce(p_limit, 50), 1), 200) OFFSET greatest(coalesce(p_offset, 0), 0) $$;

-- Unread, among those the person may still see: the bell's and the sidebar's count.
CREATE FUNCTION my_unread_notifications() RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*)::int FROM user_notifications n WHERE n.user_id = app_user_id() AND n.read_at IS NULL AND app_visible_notification(n.request_id) $$;

REVOKE ALL ON FUNCTION notification_needs_action(text, uuid, jsonb, boolean), app_visible_notification(uuid),
  my_notifications(date, date, uuid, text[], text, integer, integer), my_unread_notifications() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_visible_notification(uuid), my_notifications(date, date, uuid, text[], text, integer, integer), my_unread_notifications() TO abig_app;
