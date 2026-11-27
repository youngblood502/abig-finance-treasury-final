-- A bank transfer to a bank account or a Telebirr short code is refused at submission when the legal owner of the source bank account cannot issue its bank
-- transfer letter (01 §8, §9; 02 Phase 6 "Issuer", business rule H; decided for this release 26 November 2026). The owner needs a letter abbreviation, an
-- approved letter template, and a wording version that was approved. It applies to every company that pays from the account, owner or not, and to every
-- path that submits: wf_submit, a scheduled release, a request made already submitted. A draft can still be saved; nothing already submitted changes.

-- Why the owner of this account cannot issue letters now, or NULL when it can (or when the account is not a bank account).
CREATE FUNCTION letter_issuer_problem(p_account uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN a.account_kind <> 'BANK' THEN NULL
    WHEN c.id IS NULL THEN 'the source account has no owner company'
    WHEN c.letter_abbrev IS NULL THEN c.legal_name || ' (the owner of the source account) has no letter abbreviation yet: a system administrator sets it under Letter templates'
    WHEN NOT EXISTS (SELECT 1 FROM letter_templates t JOIN letter_wording_versions w ON w.id = t.wording_version_id WHERE t.company_id = c.id AND t.status = 'APPROVED' AND w.approved_by IS NOT NULL)
      THEN c.legal_name || ' (the owner of the source account) has no approved bank transfer letter template: a Finance Manager of ' || c.legal_name || ' approves one under Letter templates'
    END
  FROM company_bank_accounts a LEFT JOIN companies c ON c.id = account_owner_company(a.id) WHERE a.id = p_account $$;
CREATE FUNCTION payment_request_letter_issuer() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE why text;
BEGIN
  IF NEW.payment_method = 'TRANSFER' AND NEW.destination_type IN ('BANK_ACCOUNT','TELEBIRR_SHORT_CODE') AND NEW.workflow_state NOT IN ('DRAFT','CANCELLED')
     AND (TG_OP = 'INSERT' OR OLD.workflow_state = 'DRAFT') THEN
    why := letter_issuer_problem(NEW.debit_account_id);
    IF why IS NOT NULL THEN
      RAISE EXCEPTION 'this bank transfer cannot be submitted: %. Until then, save it as a draft or choose another account or method', why USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_requests_letter_issuer BEFORE INSERT OR UPDATE OF workflow_state ON payment_requests FOR EACH ROW EXECUTE FUNCTION payment_request_letter_issuer();
REVOKE EXECUTE ON FUNCTION payment_request_letter_issuer(), letter_issuer_problem(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION letter_issuer_problem(uuid) TO abig_app;
