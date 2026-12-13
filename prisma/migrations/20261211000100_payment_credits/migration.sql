-- The original debit keeps its one-per-request index. Each credit is a new immutable log entry.
ALTER TABLE bank_balance_history
  ADD COLUMN credit_request_id uuid REFERENCES payment_requests(id),
  ADD COLUMN credit_amount numeric(19,4),
  ADD COLUMN credit_date date,
  ADD COLUMN credit_reason text,
  ADD COLUMN credit_reference text,
  ADD CONSTRAINT bank_balance_history_credit_chk CHECK (
    CASE WHEN entry_kind IN ('DEBIT_REVERSAL','FUNDS_RETURNED') THEN
      request_id IS NULL AND credit_request_id IS NOT NULL AND credit_date IS NOT NULL
      AND credit_reason IS NOT NULL AND credit_amount IS NOT NULL AND credit_amount > 0
      AND CASE WHEN entry_kind = 'DEBIT_REVERSAL' THEN credit_reference IS NULL AND new_balance - previous_balance = credit_amount
               ELSE credit_reference IS NOT NULL AND new_balance - previous_balance IN (0,credit_amount) END
    ELSE num_nonnulls(credit_request_id, credit_date, credit_reason, credit_amount, credit_reference) = 0 END);
CREATE UNIQUE INDEX one_debit_reversal ON bank_balance_history(credit_request_id) WHERE entry_kind = 'DEBIT_REVERSAL';
CREATE UNIQUE INDEX one_return_reference ON bank_balance_history(credit_request_id, lower(credit_reference)) WHERE entry_kind = 'FUNDS_RETURNED';
DROP INDEX payment_requests_invoice_once;
CREATE UNIQUE INDEX payment_requests_invoice_once ON payment_requests (supplier_id, lower(invoice_ref))
  WHERE invoice_ref IS NOT NULL AND workflow_state NOT IN ('DRAFT','REJECTED','CANCELLED','REVERSED');

DROP INDEX payment_requests_person_invoice_once;
CREATE UNIQUE INDEX payment_requests_person_invoice_once ON payment_requests (person_payee_id, lower(invoice_ref))
  WHERE person_payee_id IS NOT NULL AND invoice_ref IS NOT NULL AND workflow_state NOT IN ('DRAFT','REJECTED','CANCELLED','REVERSED');
CREATE INDEX bank_balance_history_credits ON bank_balance_history(credit_request_id) WHERE credit_request_id IS NOT NULL;

CREATE FUNCTION payment_credits(p_request uuid)
RETURNS TABLE(kind text, amount numeric, posted numeric, received date, reason text, reference text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT h.entry_kind::text, h.credit_amount, h.new_balance - h.previous_balance, h.credit_date, h.credit_reason, h.credit_reference
  FROM bank_balance_history h JOIN payment_requests r ON r.id = h.credit_request_id
  WHERE r.id = p_request AND r.debtor_company_id IN (SELECT app_member_companies())
  ORDER BY h.updated_at, h.id
$$;

CREATE FUNCTION wf_credit_payment(p_request uuid, p_version integer, p_kind text, p_amount numeric,
  p_date date, p_reference text, p_reason text, p_in_balance boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r payment_requests; a company_bank_accounts; debit numeric; credited numeric; delta numeric; today date := addis_day(treasury_now());
BEGIN
  SELECT * INTO r FROM payment_requests WHERE id = p_request;
  IF app_user_id() IS NULL OR r.id IS NULL OR r.debtor_company_id NOT IN (SELECT app_member_companies())
    OR NOT COALESCE(app_has_permission(account_owner_company(r.debit_account_id), 'reconciliation:lock'), false) THEN
    RAISE EXCEPTION 'Account reconciliation review permission and payment company membership are required.' USING ERRCODE = '42501';
  END IF;
  -- Match the account-then-request lock order of weekly reconciliation.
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
    p_amount := debit; delta := debit; p_date := today; p_reference := NULL;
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
  UPDATE company_bank_accounts SET current_balance = current_balance + delta, balance_updated_at = clock_timestamp() WHERE id = a.id;
  INSERT INTO bank_balance_history(account_id,previous_balance,new_balance,updated_by,entry_kind,credit_request_id,credit_amount,credit_date,credit_reason,credit_reference)
  VALUES (a.id,a.current_balance,a.current_balance+delta,app_user_id(),p_kind::balance_entry_kind,r.id,p_amount,p_date,trim(p_reason),p_reference);
  IF p_kind = 'DEBIT_REVERSAL' THEN PERFORM wf_move(r.id,'REVERSED'); END IF;
  PERFORM treasury_audit(r.debtor_company_id,p_kind,'PAYMENT_REQUEST',r.id,
    jsonb_build_object('amount',p_amount,'account',a.id,'posted',delta,'date',p_date,'reason',trim(p_reason),'reference',p_reference));
END $$;
REVOKE ALL ON FUNCTION wf_credit_payment(uuid,integer,text,numeric,date,text,text,boolean), payment_credits(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_credit_payment(uuid,integer,text,numeric,date,text,text,boolean), payment_credits(uuid) TO abig_app;

CREATE OR REPLACE FUNCTION payment_request_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.workflow_state = 'REVERSED' THEN RAISE EXCEPTION 'a reversal requires an original debit'; END IF;
    IF NEW.workflow_state = 'PAID' THEN RAISE EXCEPTION 'a payment only becomes paid through reconciliation' USING ERRCODE = '42501'; END IF;
    NEW.version := 1; NEW.updated_at := now(); RETURN NEW;
  END IF;
  IF NEW.created_by <> OLD.created_by OR NEW.debtor_company_id <> OLD.debtor_company_id
     OR NEW.currency <> OLD.currency OR NEW.request_no <> OLD.request_no THEN
    RAISE EXCEPTION 'creator, debtor company, currency and number cannot change' USING ERRCODE = '42501';
  END IF;
  IF OLD.workflow_state = 'REVERSED' THEN RAISE EXCEPTION 'a reversed payment is final' USING ERRCODE = '42501'; END IF;
  IF OLD.workflow_state = 'PAID' THEN RAISE EXCEPTION 'a paid payment is final' USING ERRCODE = '42501'; END IF;
  IF NEW.workflow_state <> OLD.workflow_state THEN
    IF OLD.workflow_state IN ('REJECTED','CANCELLED') THEN RAISE EXCEPTION 'a rejected or cancelled request is final' USING ERRCODE = '42501'; END IF;
    IF NEW.workflow_state = 'REVERSED' AND (OLD.workflow_state <> 'AUTHENTICATED' OR NOT EXISTS (SELECT 1 FROM bank_balance_history WHERE credit_request_id = OLD.id AND entry_kind = 'DEBIT_REVERSAL')) THEN
      RAISE EXCEPTION 'use the payment reversal workflow' USING ERRCODE = '42501';
    END IF;
    IF OLD.workflow_state = 'AUTHENTICATED' AND NEW.workflow_state NOT IN ('PAID','REVERSED') THEN
      RAISE EXCEPTION 'an authenticated payment has been debited and cannot be cancelled, rejected or returned' USING ERRCODE = '42501';
    END IF;
    IF NEW.workflow_state = 'PAID' AND (OLD.workflow_state <> 'AUTHENTICATED' OR current_setting('app.paid', true) IS DISTINCT FROM 'on') THEN
      RAISE EXCEPTION 'a payment only becomes paid through reconciliation, after authentication' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF current_setting('app.paid', true) IS DISTINCT FROM 'on'
     AND (NEW.paid_at IS DISTINCT FROM OLD.paid_at OR NEW.paid_by IS DISTINCT FROM OLD.paid_by OR NEW.reconciliation_id IS DISTINCT FROM OLD.reconciliation_id) THEN
    RAISE EXCEPTION 'paid details are recorded by reconciliation only' USING ERRCODE = '42501';
  END IF;
  IF current_setting('app.wf', true) IS DISTINCT FROM 'on' THEN
    IF OLD.workflow_state <> 'DRAFT' THEN RAISE EXCEPTION 'the request is locked after submission' USING ERRCODE = '42501'; END IF;
    IF NEW.workflow_state <> OLD.workflow_state THEN RAISE EXCEPTION 'use the workflow functions to change state' USING ERRCODE = '42501'; END IF;
    IF NEW.verified_by IS DISTINCT FROM OLD.verified_by OR NEW.authenticated_by IS DISTINCT FROM OLD.authenticated_by
       OR NEW.verified_at IS DISTINCT FROM OLD.verified_at OR NEW.authenticated_at IS DISTINCT FROM OLD.authenticated_at
       OR NEW.cheque_no IS DISTINCT FROM OLD.cheque_no OR NEW.bank_reference IS DISTINCT FROM OLD.bank_reference
       OR NEW.bank_processed_at IS DISTINCT FROM OLD.bank_processed_at OR NEW.bank_processed_by IS DISTINCT FROM OLD.bank_processed_by
       OR NEW.balance_check_id IS DISTINCT FROM OLD.balance_check_id THEN
      RAISE EXCEPTION 'verification, authentication and execution details are recorded by the workflow only' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.version := OLD.version + 1; NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION account_balance_history(p_account uuid, p_limit int DEFAULT 10)
RETURNS TABLE (id uuid, updated_at timestamptz, previous_balance numeric, new_balance numeric, updated_by uuid, updated_by_name text, request_no text, entry_kind text, bank_figure numeric, outstanding_total numeric, implied_deposit numeric, anomalies text[], week_start date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  WITH viewer AS (SELECT app_account_access(p_account) AS level),
  log AS (
    SELECT h.*, r.request_no AS number, COALESCE(h.request_id,h.credit_request_id) IS NOT NULL AS is_payment,
           COALESCE(r.debtor_company_id IN (SELECT app_readable_companies()), false) AS own_payment
      FROM bank_balance_history h LEFT JOIN payment_requests r ON r.id = COALESCE(h.request_id,h.credit_request_id)
     WHERE h.account_id = p_account AND app_can_see_account(p_account))
  SELECT l.id, l.updated_at,
         CASE WHEN v.level <> 'NONE' OR l.own_payment THEN l.previous_balance END,
         l.new_balance,
         CASE WHEN v.level = 'FULL' OR l.own_payment OR (v.level = 'TICK' AND NOT l.is_payment) THEN l.updated_by END,
         CASE WHEN v.level = 'FULL' OR l.own_payment OR (v.level = 'TICK' AND NOT l.is_payment) THEN u.full_name END,
         l.number, l.entry_kind::text,
         CASE WHEN v.level <> 'NONE' THEN l.bank_figure END,
         CASE WHEN v.level <> 'NONE' THEN l.outstanding_total END,
         CASE WHEN v.level <> 'NONE' THEN l.implied_deposit END,
         CASE WHEN v.level <> 'NONE' THEN l.anomalies ELSE '{}'::text[] END,
         t.week_start
    FROM log l CROSS JOIN viewer v JOIN users u ON u.id = l.updated_by LEFT JOIN treasury_weeks t ON t.id = l.week_id
   WHERE v.level <> 'NONE' OR l.own_payment OR NOT l.is_payment
   ORDER BY l.updated_at DESC, l.id DESC LIMIT LEAST(GREATEST(p_limit, 1), 100) $$;

CREATE OR REPLACE FUNCTION recon_figures(w treasury_weeks, OUT system_balance numeric, OUT unmatched_total numeric, OUT implied_total numeric, OUT adjust_total numeric, OUT known_total numeric,
                              OUT balance_difference numeric, OUT deposit_difference numeric) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  SELECT h.new_balance INTO system_balance FROM bank_balance_history h WHERE h.week_id = w.id AND h.entry_kind <> 'RECONCILIATION_ADJUSTMENT' ORDER BY h.updated_at DESC, h.id DESC LIMIT 1;
  SELECT COALESCE(sum(c.total_amount), 0) INTO unmatched_total FROM recon_candidates(w) c
   WHERE NOT EXISTS (SELECT 1 FROM reconciliation_lines l WHERE l.request_id = c.id AND l.week_id = w.id AND l.kind = 'PAYMENT' AND l.voided_at IS NULL);
  SELECT COALESCE(sum(h.implied_deposit), 0) INTO implied_total FROM bank_balance_history h WHERE h.week_id = w.id AND h.entry_kind = 'CHECK';
  SELECT COALESCE(sum(l.amount) FILTER (WHERE NOT l.already_in_balance), 0), COALESCE(sum(l.amount) FILTER (WHERE l.already_in_balance), 0) INTO adjust_total, known_total
    FROM reconciliation_lines l WHERE l.week_id = w.id AND l.kind IN ('BANK_CHARGE','OTHER') AND l.voided_at IS NULL;
  balance_difference := w.statement_closing_balance - unmatched_total - system_balance - adjust_total;
  deposit_difference := w.statement_deposits_total - implied_total + known_total
    - (SELECT COALESCE(sum(new_balance - previous_balance),0) FROM bank_balance_history WHERE week_id = w.id AND entry_kind = 'FUNDS_RETURNED');
END $$;

-- A later reversal leaves the earlier week with the original outstanding debit.
CREATE OR REPLACE FUNCTION recon_candidates(w treasury_weeks) RETURNS SETOF payment_requests LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT r.* FROM payment_requests r
   WHERE r.debit_account_id = w.account_id AND (r.workflow_state = 'AUTHENTICATED' OR
     (r.workflow_state = 'REVERSED' AND EXISTS (SELECT 1 FROM bank_balance_history h JOIN treasury_weeks t ON t.id = h.week_id
       WHERE h.credit_request_id = r.id AND h.entry_kind = 'DEBIT_REVERSAL' AND t.week_start > w.week_start)))
     AND COALESCE((SELECT t.week_start FROM bank_balance_history h JOIN treasury_weeks t ON t.id = h.week_id WHERE h.request_id = r.id), w.week_start) <= w.week_start $$;

CREATE OR REPLACE FUNCTION reconciliation_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s treasury_week_status;
BEGIN
  IF TG_OP = 'INSERT' AND NEW.kind = 'PAYMENT' AND EXISTS (SELECT 1 FROM payment_requests
      WHERE id = NEW.request_id AND workflow_state = 'REVERSED') THEN
    RAISE EXCEPTION 'The debit was reversed. Carry it in weeks before the reversal.' USING ERRCODE = '23514';
  END IF;
  SELECT status INTO s FROM treasury_weeks WHERE id = NEW.week_id;
  IF s = 'LOCKED' THEN RAISE EXCEPTION 'this week is locked and cannot be changed' USING ERRCODE = '42501'; END IF;
  IF s <> 'RECONCILING' THEN RAISE EXCEPTION 'start the reconciliation first' USING ERRCODE = '42501'; END IF;
  IF TG_OP = 'UPDATE' AND (OLD.voided_at IS NOT NULL OR to_jsonb(NEW) - ARRAY['voided_by','voided_at','void_reason'] <> to_jsonb(OLD) - ARRAY['voided_by','voided_at','void_reason']) THEN
    RAISE EXCEPTION 'a reconciliation line is never edited: remove it and add a new one' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
