-- ABIG-PMS Phase 2e: full identifiers for whoever may see the record (Q1, DM4). No new permission and no audit entry for seeing a number; encryption at rest stays.
-- Who may read a record does not change here, and nobody sees a record they did not see before. A number is read by members and administrators; a group reporter, who is not
-- shown payees, gets none.
--   A company's own bank account that another company may use (shared): its full number stays with full access (app_account_access = 'FULL'). Not shared: whoever may see the account.
--   Suppliers: every member of any company, who can read the supplier. People: members of the person's company. One-time payees: whoever may see the entry.
DO $$
BEGIN
  IF to_regprocedure('public.wf_change_destination(uuid, integer, uuid, text)') IS NULL THEN RAISE EXCEPTION '20261125000200_current_destinations has not been applied; stopping before anything is changed'; END IF;
  IF to_regprocedure('public.app_account_shared(uuid)') IS NOT NULL THEN RAISE EXCEPTION 'part of this migration is already there; stopping before anything is changed'; END IF;
END $$;

CREATE FUNCTION app_account_shared(p_account uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM company_bank_account_access WHERE account_id = p_account AND NOT is_owner AND revoked_at IS NULL AND (valid_to IS NULL OR valid_to > clock_timestamp())) $$;
CREATE OR REPLACE FUNCTION app_can_reveal_account(p_account uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT app_user_id() IS NOT NULL AND CASE WHEN app_account_shared(p_account) THEN COALESCE(app_account_access(p_account) = 'FULL', false)
    ELSE EXISTS (SELECT 1 FROM app_granted_companies(p_account, 'USE') g WHERE g IN (SELECT app_member_companies())) END $$;
DROP FUNCTION supplier_account_state(uuid); DROP FUNCTION person_account_state(uuid); DROP FUNCTION one_time_account_state(uuid);
DROP FUNCTION app_supplier_reveal_company(uuid); DROP FUNCTION app_person_reveal_company(uuid); DROP FUNCTION app_one_time_reveal_company(uuid);
CREATE FUNCTION app_can_reveal_supplier(p_detail uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT app_user_id() IS NOT NULL AND EXISTS (SELECT 1 FROM supplier_bank_details WHERE id = p_detail) AND EXISTS (SELECT 1 FROM app_member_companies()) $$;
CREATE FUNCTION app_can_reveal_person(p_detail uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT app_user_id() IS NOT NULL AND EXISTS (SELECT 1 FROM person_payment_details d JOIN person_payees p ON p.id = d.person_id WHERE d.id = p_detail AND p.company_id IN (SELECT app_member_companies())) $$;
CREATE FUNCTION app_can_reveal_one_time(p_payee uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT app_user_id() IS NOT NULL AND EXISTS (SELECT 1 FROM one_time_payees o WHERE o.id = p_payee AND o.company_id IN (SELECT app_member_companies())
     AND (o.created_by = app_user_id() OR EXISTS (SELECT 1 FROM payment_requests r WHERE r.one_time_payee_id = o.id AND app_can_see_request(r.id)))) $$;

CREATE FUNCTION supplier_account_state(p_detail uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT CASE WHEN d.kind <> 'BANK' OR NOT app_can_reveal_supplier(d.id) THEN 'MASKED' WHEN d.account_number_enc IS NULL THEN 'NOT_RECORDED' ELSE 'RECORDED' END FROM supplier_bank_details d WHERE d.id = p_detail $$;
CREATE FUNCTION person_account_state(p_detail uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT CASE WHEN d.kind <> 'BANK' OR NOT app_can_reveal_person(d.id) THEN 'MASKED' WHEN d.account_number_enc IS NULL THEN 'NOT_RECORDED' ELSE 'RECORDED' END FROM person_payment_details d WHERE d.id = p_detail $$;
CREATE FUNCTION one_time_account_state(p_payee uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT CASE WHEN NOT app_can_reveal_one_time(o.id) THEN 'MASKED' WHEN o.account_number_enc IS NULL THEN 'NOT_RECORDED' ELSE 'RECORDED' END FROM one_time_payees o WHERE o.id = p_payee $$;

CREATE OR REPLACE FUNCTION reveal_account_number(p_account uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT account_number_enc FROM company_bank_accounts WHERE id = p_account AND account_kind = 'BANK' AND app_can_reveal_account(id) $$;
CREATE OR REPLACE FUNCTION reveal_supplier_account(p_detail uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT account_number_enc FROM supplier_bank_details WHERE id = p_detail AND app_can_reveal_supplier(id) $$;
CREATE OR REPLACE FUNCTION reveal_person_account(p_detail uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT account_number_enc FROM person_payment_details WHERE id = p_detail AND kind = 'BANK' AND app_can_reveal_person(id) $$;
CREATE OR REPLACE FUNCTION reveal_one_time_account(p_payee uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT account_number_enc FROM one_time_payees WHERE id = p_payee AND app_can_reveal_one_time(id) $$;

REVOKE EXECUTE ON FUNCTION app_account_shared(uuid), app_can_reveal_supplier(uuid), app_can_reveal_person(uuid), app_can_reveal_one_time(uuid), supplier_account_state(uuid), person_account_state(uuid), one_time_account_state(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION supplier_account_state(uuid), person_account_state(uuid), one_time_account_state(uuid) TO abig_app;
