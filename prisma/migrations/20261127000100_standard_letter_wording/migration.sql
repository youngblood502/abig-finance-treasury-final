-- Standard letter wording (ABIG-PMS updated requirements, Phase 1 simplification, 27 November 2026).
--
--   * The common wording's propose/approve workflow (two people, letter_wording:propose and :approve) is removed. Whoever may manage letter templates (a System
--     Administrator, or letter_template:edit or :approve in a company) edits and saves the standard wording directly, without approval.
--   * Each save is a new, immutable version with status CURRENT; the previous CURRENT version becomes RETIRED. New letters use the CURRENT version.
--     proposed_by / proposed_at hold who saved a version and when. Every save is audited with the user, the time and the previous and new wording.
--   * Letters already issued point at the version they were made with (transfer_letters.wording_version_id) and keep their snapshot and PDF: nothing about
--     them changes. A wording version, once saved, never changes and is never deleted.
--   * Generation is still refused while no standard wording is set (no CURRENT version), as it was while none was approved.
--
-- Existing data: the approved version becomes the CURRENT standard wording, unchanged (its approval record is kept as history). Retired versions stay
-- retired. Drafts that were proposed and never approved stay DRAFT: they were never used and never become the standard wording by this change. On a database
-- with no approved version (a new installation), no standard wording is set until someone saves one.

-- ---------- 1. Statuses: CURRENT replaces APPROVED ----------
ALTER TABLE letter_wording_versions DROP CONSTRAINT letter_wording_versions_status_check, DROP CONSTRAINT letter_wording_approved_chk;
DROP INDEX letter_wording_one_approved;
CREATE OR REPLACE FUNCTION letter_rows_kept() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION '% rows are never deleted', TG_TABLE_NAME USING ERRCODE = '42501'; END IF;
  IF TG_TABLE_NAME = 'letter_templates' THEN
    IF (NEW.company_id, NEW.version, NEW.status, NEW.created_by, NEW.created_at, NEW.approved_by, NEW.approved_at, NEW.approval_note, NEW.retired_by, NEW.retired_at, NEW.retired_reason, NEW.wording_version_id)
       IS DISTINCT FROM (OLD.company_id, OLD.version, OLD.status, OLD.created_by, OLD.created_at, OLD.approved_by, OLD.approved_at, OLD.approval_note, OLD.retired_by, OLD.retired_at, OLD.retired_reason, OLD.wording_version_id) THEN
      RAISE EXCEPTION 'a letter template keeps its company, number, creator and history' USING ERRCODE = '42501'; END IF;
    IF OLD.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'a deleted letter template never changes' USING ERRCODE = '42501'; END IF;
    IF NEW.revision < OLD.revision OR ((NEW.name, NEW.description, NEW.layout) IS DISTINCT FROM (OLD.name, OLD.description, OLD.layout) AND NEW.revision <> OLD.revision + 1) THEN
      RAISE EXCEPTION 'a letter template''s revision goes up by one with each change' USING ERRCODE = '42501'; END IF;
  ELSIF TG_TABLE_NAME = 'letter_wording_versions' THEN
    -- A saved version never changes (letters point at it); only the version in use becomes RETIRED when a newer one is saved. The approval record of the
    -- versions approved before 27 November 2026 is history and never changes; a legacy DRAFT stays as it was.
    IF (NEW.entries, NEW.version, NEW.note, NEW.proposed_by, NEW.proposed_at, NEW.approved_by, NEW.approved_at, NEW.approval_record)
       IS DISTINCT FROM (OLD.entries, OLD.version, OLD.note, OLD.proposed_by, OLD.proposed_at, OLD.approved_by, OLD.approved_at, OLD.approval_record) THEN
      RAISE EXCEPTION 'a saved wording version never changes; save a new one' USING ERRCODE = '42501'; END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT ((OLD.status IN ('APPROVED','CURRENT') AND NEW.status = 'RETIRED') OR (OLD.status = 'APPROVED' AND NEW.status = 'CURRENT')) THEN
      RAISE EXCEPTION 'a wording version only goes from in use to retired' USING ERRCODE = '42501'; END IF;
  ELSIF TG_TABLE_NAME IN ('letter_assets','letter_number_registers') THEN
    IF TG_TABLE_NAME = 'letter_assets' OR NEW.last_sequence < OLD.last_sequence OR (NEW.company_id, NEW.ethiopian_year, NEW.series) IS DISTINCT FROM (OLD.company_id, OLD.ethiopian_year, OLD.series) THEN
      RAISE EXCEPTION '% never change backwards', TG_TABLE_NAME USING ERRCODE = '42501'; END IF;
  ELSIF TG_TABLE_NAME = 'letter_numbers' THEN
    IF (NEW.company_id, NEW.ethiopian_year, NEW.series, NEW.company_abbrev, NEW.sequence, NEW.number_text, NEW.issued_on, NEW.recorded_by, NEW.recorded_at)
       IS DISTINCT FROM (OLD.company_id, OLD.ethiopian_year, OLD.series, OLD.company_abbrev, OLD.sequence, OLD.number_text, OLD.issued_on, OLD.recorded_by, OLD.recorded_at)
       OR (OLD.cancelled_at IS NOT NULL AND (NEW.cancelled_at, NEW.cancelled_by, NEW.cancelled_reason) IS DISTINCT FROM (OLD.cancelled_at, OLD.cancelled_by, OLD.cancelled_reason)) THEN
      RAISE EXCEPTION 'an issued letter number never changes' USING ERRCODE = '42501'; END IF;
  ELSIF TG_TABLE_NAME = 'transfer_letters' THEN
    IF (NEW.request_id, NEW.installment_id, NEW.issuer_company_id, NEW.debtor_company_id, NEW.template_id, NEW.wording_version_id, NEW.number_id, NEW.letter_date, NEW.ethiopian_date, NEW.amount, NEW.destination_type, NEW.snapshot, NEW.generated_by, NEW.generated_at)
       IS DISTINCT FROM (OLD.request_id, OLD.installment_id, OLD.issuer_company_id, OLD.debtor_company_id, OLD.template_id, OLD.wording_version_id, OLD.number_id, OLD.letter_date, OLD.ethiopian_date, OLD.amount, OLD.destination_type, OLD.snapshot, OLD.generated_by, OLD.generated_at)
       OR (OLD.object_key IS NOT NULL AND (NEW.object_key, NEW.sha256, NEW.size_bytes) IS DISTINCT FROM (OLD.object_key, OLD.sha256, OLD.size_bytes))
       OR (OLD.superseded_at IS NOT NULL AND (NEW.superseded_at, NEW.superseded_by, NEW.superseded_reason, NEW.replaced_by_letter) IS DISTINCT FROM (OLD.superseded_at, OLD.superseded_by, OLD.superseded_reason, OLD.replaced_by_letter)) THEN
      RAISE EXCEPTION 'a generated letter never changes; regenerate it, which supersedes it' USING ERRCODE = '42501'; END IF;
  END IF;
  RETURN NEW;
END $$;

UPDATE letter_wording_versions SET status = 'CURRENT' WHERE status = 'APPROVED';
ALTER TABLE letter_wording_versions
  ADD CONSTRAINT letter_wording_versions_status_check CHECK (status IN ('CURRENT','RETIRED','DRAFT')),
  -- An approval record exists only on versions approved before this change, and is whole; a legacy DRAFT was never approved.
  ADD CONSTRAINT letter_wording_approved_chk CHECK ((approved_by IS NULL) = (approved_at IS NULL) AND (approved_by IS NULL OR length(btrim(coalesce(approval_record, ''))) >= 3) AND (status <> 'DRAFT' OR approved_by IS NULL)),
  ADD CONSTRAINT letter_wording_retired_chk CHECK (status <> 'CURRENT' OR retired_at IS NULL);
CREATE UNIQUE INDEX letter_wording_one_current ON letter_wording_versions ((true)) WHERE status = 'CURRENT';

-- ---------- 2. The workflow goes: its functions and permissions ----------
DROP FUNCTION letter_wording_propose(jsonb, text), letter_wording_approve(uuid, text);
DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('letter_wording:propose','letter_wording:approve'));
DELETE FROM permissions WHERE code IN ('letter_wording:propose','letter_wording:approve');

-- ---------- 3. Editing the standard wording ----------
-- Who may: the Letter templates module's access, in any company (the wording is shared by every company's letters), or a System Administrator.
CREATE FUNCTION letter_wording_may_edit() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT app_user_id() IS NOT NULL AND (app_is_admin() OR EXISTS (SELECT app_member_permitted_companies('letter_template:edit')) OR EXISTS (SELECT app_member_permitted_companies('letter_template:approve'))) $$;

-- The wording's shape, as the letters read it (src/lib/ethiopian.ts): every text present and not empty; no billion word (amounts of a billion birr or more stay refused).
CREATE FUNCTION letter_wording_check(e jsonb) RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $$
DECLARE k text; x jsonb;
BEGIN
  IF jsonb_typeof(e) IS DISTINCT FROM 'object' OR jsonb_typeof(e->'months') IS DISTINCT FROM 'array' OR jsonb_typeof(e->'ones') IS DISTINCT FROM 'array' OR jsonb_typeof(e->'tens') IS DISTINCT FROM 'array'
     OR jsonb_array_length(e->'months') <> 13 OR jsonb_array_length(e->'ones') <> 10 OR jsonb_array_length(e->'tens') <> 10 THEN
    RAISE EXCEPTION 'the wording needs 13 months, and the words for 1 to 9 and 10 to 90' USING ERRCODE = '23514'; END IF;
  FOR x IN SELECT v FROM jsonb_array_elements(e->'months') v
           UNION ALL SELECT v FROM jsonb_array_elements(e->'ones') WITH ORDINALITY o(v, n) WHERE n > 1
           UNION ALL SELECT v FROM jsonb_array_elements(e->'tens') WITH ORDINALITY o(v, n) WHERE n > 1 LOOP
    IF jsonb_typeof(x) IS DISTINCT FROM 'string' OR length(btrim(x #>> '{}')) = 0 THEN RAISE EXCEPTION 'every month and number word is needed' USING ERRCODE = '23514'; END IF;
  END LOOP;
  FOREACH k IN ARRAY ARRAY['date','teen','hundred','thousand','million','birr','santimPrefix','santim','closing','branchSuffix','headOffice'] LOOP
    IF jsonb_typeof(e->k) IS DISTINCT FROM 'string' OR length(btrim(e->>k)) = 0 THEN RAISE EXCEPTION 'the wording needs the text "%"', k USING ERRCODE = '23514'; END IF;
  END LOOP;
  IF position('{month}' IN e->>'date') = 0 OR position('{day}' IN e->>'date') = 0 OR position('{year}' IN e->>'date') = 0 THEN
    RAISE EXCEPTION 'the date line must contain {month}, {day} and {year}' USING ERRCODE = '23514'; END IF;
  IF e ? 'billion' AND jsonb_typeof(e->'billion') <> 'null' THEN RAISE EXCEPTION 'there is no billion word: amounts of a billion birr or more are refused' USING ERRCODE = '23514'; END IF;
END $$;

-- Saves the standard wording: a new CURRENT version, the previous one RETIRED. p_base is the version the editor opened (NULL when none was set), so two people
-- editing at once do not overwrite each other silently. Saving the same wording again changes nothing.
CREATE FUNCTION letter_wording_save(p_entries jsonb, p_base int, p_note text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE cur letter_wording_versions; i uuid; v int; n text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
  IF NOT letter_wording_may_edit() THEN RAISE EXCEPTION 'you may not change the standard letter wording' USING ERRCODE = '42501'; END IF;
  PERFORM letter_wording_check(p_entries);
  IF length(n) > 500 THEN RAISE EXCEPTION 'the note can be at most 500 characters' USING ERRCODE = '23514'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('letter_wording'));
  SELECT * INTO cur FROM letter_wording_versions WHERE status = 'CURRENT' FOR UPDATE;
  IF cur.version IS DISTINCT FROM p_base THEN RAISE EXCEPTION 'someone else saved the standard wording since you opened it; open it again' USING ERRCODE = '40001'; END IF;
  IF cur.id IS NOT NULL AND cur.entries = p_entries THEN RETURN cur.id; END IF;
  SELECT COALESCE(max(version), 0) + 1 INTO v FROM letter_wording_versions;
  UPDATE letter_wording_versions SET status = 'RETIRED', retired_at = clock_timestamp() WHERE id = cur.id;
  INSERT INTO letter_wording_versions (version, status, entries, note, proposed_by) VALUES (v, 'CURRENT', p_entries, n, app_user_id()) RETURNING id INTO i;
  PERFORM letter_audit(NULL, 'LETTER_WORDING_SAVED', 'LETTER_WORDING', i, jsonb_build_object('version', v, 'previous_version', cur.version, 'previous', cur.entries, 'new', p_entries, 'note', n));
  RETURN i;
END $$;

-- ---------- 4. Letters use the CURRENT version ----------
CREATE OR REPLACE FUNCTION transfer_letter_facts(p_installment uuid, p_draft boolean DEFAULT false, p_template uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE i payment_installments; r payment_requests; a company_bank_accounts; issuer companies; t letter_templates; w letter_wording_versions; b jsonb; srcbank text; d date := letter_today();
        choices jsonb; chosen boolean := true;
BEGIN
  IF app_user_id() IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501'; END IF;
  SELECT * INTO i FROM payment_installments WHERE id = p_installment;
  IF NOT FOUND OR NOT app_can_see_request(i.request_id) THEN RAISE EXCEPTION 'installment not found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO r FROM payment_requests WHERE id = i.request_id;
  IF r.payment_method <> 'TRANSFER' THEN RAISE EXCEPTION 'a bank transfer letter is only for a bank transfer; % payments use their voucher', lower(r.payment_method::text) USING ERRCODE = '23514'; END IF;
  IF r.destination_type IS NULL OR r.destination_type NOT IN ('BANK_ACCOUNT','TELEBIRR_SHORT_CODE') THEN RAISE EXCEPTION 'a bank transfer letter is for a bank account or a Telebirr short code' USING ERRCODE = '23514'; END IF;
  IF NOT p_draft AND r.workflow_state NOT IN ('AUTHENTICATED','PAID') THEN RAISE EXCEPTION 'a letter is generated only for an authorized payment' USING ERRCODE = '23514'; END IF;
  IF NOT p_draft AND r.destination_review IS NOT NULL THEN RAISE EXCEPTION 'the payment is held: its destination must be verified and authorized again before a letter is generated' USING ERRCODE = '23514'; END IF;
  IF NOT p_draft AND destination_state(r) NOT IN ('CURRENT','CONFIRMED') THEN RAISE EXCEPTION 'the payment details are no longer current or were deactivated; no letter can be generated' USING ERRCODE = '23514'; END IF;
  SELECT * INTO a FROM company_bank_accounts WHERE id = r.debit_account_id;
  IF a.account_kind <> 'BANK' THEN RAISE EXCEPTION 'a payment from a wallet uses the Telebirr voucher, never a bank letter' USING ERRCODE = '23514'; END IF;
  IF NOT p_draft AND NOT a.is_active THEN RAISE EXCEPTION 'the account % is inactive; no letter can be generated from it', a.account_label USING ERRCODE = '23514'; END IF;
  SELECT * INTO issuer FROM companies WHERE id = account_owner_company(a.id);
  IF issuer.id IS NULL THEN RAISE EXCEPTION 'the account has no owner company' USING ERRCODE = '23514'; END IF;
  IF issuer.letter_abbrev IS NULL THEN RAISE EXCEPTION '% has no letter abbreviation; a system administrator sets it under Administration, Companies', issuer.legal_name USING ERRCODE = '23514'; END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'description', x.description) ORDER BY lower(x.name)), '[]') INTO choices
    FROM letter_templates x WHERE x.company_id = issuer.id AND x.deleted_at IS NULL;
  IF p_template IS NOT NULL THEN
    SELECT * INTO t FROM letter_templates WHERE id = p_template AND company_id = issuer.id AND deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'choose one of the letter templates of %', issuer.legal_name USING ERRCODE = '23514'; END IF;
  ELSIF jsonb_array_length(choices) = 0 THEN
    RAISE EXCEPTION '% has no letter template yet; create one under Letter templates', issuer.legal_name USING ERRCODE = '23514';
  ELSIF jsonb_array_length(choices) = 1 THEN
    SELECT * INTO t FROM letter_templates WHERE company_id = issuer.id AND deleted_at IS NULL;
  ELSIF p_draft THEN
    chosen := false;
    SELECT * INTO t FROM letter_templates WHERE company_id = issuer.id AND deleted_at IS NULL ORDER BY COALESCE(updated_at, created_at) DESC LIMIT 1;
  ELSE
    RAISE EXCEPTION '% has several letter templates; choose the one to use', issuer.legal_name USING ERRCODE = '23514';
  END IF;
  SELECT * INTO w FROM letter_wording_versions WHERE status = 'CURRENT';
  IF NOT FOUND THEN
    IF NOT p_draft THEN RAISE EXCEPTION 'no standard letter wording is set yet; it is set under Letter templates, Standard wording' USING ERRCODE = '23514'; END IF;
    SELECT * INTO w FROM letter_wording_versions WHERE status <> 'RETIRED' ORDER BY version DESC LIMIT 1;
  END IF;
  IF i.amount <> round(i.amount, 2) THEN RAISE EXCEPTION 'the installment amount has more than two decimals' USING ERRCODE = '23514'; END IF;
  SELECT name_am INTO srcbank FROM banks WHERE id = a.bank_id;
  IF r.payee_type = 'SUPPLIER' THEN
    SELECT jsonb_build_object('kind', 'supplier', 'detail', d2.id, 'name', s.legal_name, 'bank', d2.bank_name, 'bankAm', (SELECT name_am FROM banks WHERE lower(name) = lower(d2.bank_name)),
        'branchAm', d2.branch_name_am, 'shortCode', d2.telebirr_short_code) INTO b
      FROM supplier_bank_details d2 JOIN suppliers s ON s.id = d2.supplier_id WHERE d2.id = r.supplier_bank_detail_id;
  ELSIF r.payee_type = 'PERSON' THEN
    SELECT jsonb_build_object('kind', 'person', 'detail', d2.id, 'name', x.full_name, 'bank', d2.bank_name, 'bankAm', (SELECT name_am FROM banks WHERE lower(name) = lower(d2.bank_name)),
        'branchAm', d2.branch_name_am, 'shortCode', d2.telebirr_short_code) INTO b
      FROM person_payment_details d2 JOIN person_payees x ON x.id = d2.person_id WHERE d2.id = r.person_payment_detail_id;
  ELSE
    SELECT jsonb_build_object('kind', 'one_time', 'detail', o.id, 'name', o.full_name, 'bank', o.bank_name, 'bankAm', (SELECT name_am FROM banks WHERE lower(name) = lower(o.bank_name)),
        'branchAm', o.branch_name_am, 'shortCode', o.telebirr_short_code) INTO b
      FROM one_time_payees o WHERE o.id = r.one_time_payee_id;
  END IF;
  IF b IS NULL THEN RAISE EXCEPTION 'the payment has no destination' USING ERRCODE = '23514'; END IF;
  IF r.destination_type = 'TELEBIRR_SHORT_CODE' AND NOT coalesce(valid_short_code(b->>'shortCode'), false) THEN RAISE EXCEPTION 'the beneficiary''s short code is missing or not valid' USING ERRCODE = '23514'; END IF;
  RETURN jsonb_build_object(
    'installment', i.id, 'seq', i.seq, 'amount', round(i.amount, 2)::text, 'request', r.id, 'requestNo', r.request_no, 'state', r.workflow_state,
    'debtor', r.debtor_company_id, 'issuer', issuer.id, 'issuerName', issuer.legal_name, 'abbrev', issuer.letter_abbrev,
    'letterhead', issuer.letterhead_asset_id, 'footer', issuer.letter_footer_asset_id,
    'template', t.id, 'templateVersion', t.version, 'templateRevision', t.revision, 'templateName', t.name, 'templateChosen', chosen, 'templates', choices, 'layout', t.layout,
    'wording', w.id, 'wordingVersion', w.version, 'wordingStatus', w.status, 'entries', w.entries,
    'account', a.id, 'sourceBank', srcbank, 'sourceBranchAm', a.branch_name_am, 'destinationType', r.destination_type, 'beneficiary', b,
    'date', d, 'ethiopianYear', ethiopian_year(d),
    'current', (SELECT jsonb_build_object('id', l.id, 'number', n.number_text) FROM transfer_letters l JOIN letter_numbers n ON n.id = l.number_id WHERE l.installment_id = i.id AND l.superseded_at IS NULL));
END $$;

CREATE OR REPLACE FUNCTION letter_issuer_problem(p_account uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN a.account_kind <> 'BANK' THEN NULL
    WHEN c.id IS NULL THEN 'the source account has no owner company'
    WHEN c.letter_abbrev IS NULL THEN c.legal_name || ' (the owner of the source account) has no letter abbreviation yet: a system administrator sets it under Administration, Companies'
    WHEN NOT EXISTS (SELECT 1 FROM letter_templates t WHERE t.company_id = c.id AND t.deleted_at IS NULL)
      THEN c.legal_name || ' (the owner of the source account) has no bank transfer letter template: create one for ' || c.legal_name || ' under Letter templates'
    WHEN NOT EXISTS (SELECT 1 FROM letter_wording_versions WHERE status = 'CURRENT')
      THEN 'no standard letter wording is set yet: it is set under Letter templates, Standard wording'
    END
  FROM company_bank_accounts a LEFT JOIN companies c ON c.id = account_owner_company(a.id) WHERE a.id = p_account $$;

-- The wording's history, for the Letter templates screens: every version, who saved it and when, and the approval record of those approved before this change.
CREATE FUNCTION letter_wording_history() RETURNS TABLE (id uuid, version int, status text, note text, saved_by text, saved_at timestamptz, retired_at timestamptz, approved_by text, approved_at timestamptz, approval_record text, letters bigint)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT w.id, w.version, w.status, w.note, pu.full_name, w.proposed_at, w.retired_at, au.full_name, w.approved_at, w.approval_record, (SELECT count(*) FROM transfer_letters l WHERE l.wording_version_id = w.id)
    FROM letter_wording_versions w LEFT JOIN users pu ON pu.id = w.proposed_by LEFT JOIN users au ON au.id = w.approved_by
   WHERE app_user_id() IS NOT NULL ORDER BY w.version DESC $$;

REVOKE EXECUTE ON FUNCTION letter_wording_may_edit(), letter_wording_check(jsonb), letter_wording_save(jsonb, int, text), letter_wording_history() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION letter_wording_may_edit(), letter_wording_save(jsonb, int, text), letter_wording_history() TO abig_app;
