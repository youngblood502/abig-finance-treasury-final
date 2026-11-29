-- Simplified letter templates (ABIG-PMS updated requirements, Phase 1, 27 November 2026).
--
--   * Templates: anyone with access to the Letter templates module (a System Administrator, or letter_template:edit or :approve in the company) creates, edits,
--     previews and deletes a company's templates. No approval, no publishing: a saved template is usable at once. A template has a name and a description;
--     an edit changes it in place and raises its revision; every change is audited with the previous and the new content. A deletion only hides it
--     (deleted_at): letters generated with it keep pointing at it, and nothing is ever removed.
--   * Company letter configuration (Administration -> Companies, System Administrator): the letter abbreviation (unchanged: set once, locked by the first letter
--     number), the letterhead image and an optional footer image, kept on the company and used by every letter it issues.
--   * Generation: the issuing company (owner of the source account), its abbreviation, letterhead and footer; one of its templates (the only one, or the one the
--     Accountant chooses when it has several); the approved common wording version. Numbering, immutability, audit, access and the PDF are unchanged.
--   * Common wording: its propose/approve workflow (two different people) is unchanged. A letter still needs an approved wording version.
--
-- Existing data: each company's approved and draft template versions become templates named after their version; retired versions are kept and marked deleted.
-- Letterhead images named by a company's template move to the company. Generated letters, numbers and registers are not touched.

-- ---------- 1. Company letterhead and footer ----------
ALTER TABLE letter_assets ADD CONSTRAINT letter_assets_id_company_key UNIQUE (id, company_id);
ALTER TABLE companies ADD COLUMN letterhead_asset_id uuid, ADD COLUMN letter_footer_asset_id uuid,
  -- An image is always one of the company's own uploaded images.
  ADD CONSTRAINT companies_letterhead_fk FOREIGN KEY (letterhead_asset_id, id) REFERENCES letter_assets (id, company_id),
  ADD CONSTRAINT companies_letter_footer_fk FOREIGN KEY (letter_footer_asset_id, id) REFERENCES letter_assets (id, company_id);
GRANT SELECT (letterhead_asset_id, letter_footer_asset_id) ON companies TO abig_app;

-- Images a company's template named: the approved version's, else the latest draft's.
UPDATE companies c SET letterhead_asset_id = x.header, letter_footer_asset_id = x.footer
  FROM (SELECT DISTINCT ON (t.company_id) t.company_id,
               (SELECT a.id FROM letter_assets a WHERE a.company_id = t.company_id AND a.id::text = t.layout#>>'{header,asset}') AS header,
               (SELECT a.id FROM letter_assets a WHERE a.company_id = t.company_id AND a.id::text = t.layout#>>'{footer,asset}') AS footer
          FROM letter_templates t WHERE t.status IN ('APPROVED','DRAFT')
         ORDER BY t.company_id, t.status = 'APPROVED' DESC, t.version DESC) x
 WHERE c.id = x.company_id AND (x.header IS NOT NULL OR x.footer IS NOT NULL);

-- ---------- 2. Templates: name, description, revision, deletion ----------
ALTER TABLE letter_templates
  ADD COLUMN name text, ADD COLUMN description text,
  ADD COLUMN revision int NOT NULL DEFAULT 1 CONSTRAINT letter_templates_revision_chk CHECK (revision > 0),
  ADD COLUMN updated_by uuid REFERENCES users(id), ADD COLUMN updated_at timestamptz,
  ADD COLUMN deleted_by uuid REFERENCES users(id), ADD COLUMN deleted_at timestamptz,
  ALTER COLUMN wording_version_id DROP NOT NULL,
  DROP CONSTRAINT letter_templates_status_check,
  DROP CONSTRAINT letter_templates_approval_chk;
-- ACTIVE: a template made after this change (no approval). APPROVED, DRAFT and RETIRED stay on the rows made before it, with their approval record.
ALTER TABLE letter_templates
  ADD CONSTRAINT letter_templates_status_check CHECK (status IN ('ACTIVE','DRAFT','APPROVED','RETIRED')),
  ADD CONSTRAINT letter_templates_approval_chk CHECK ((approved_by IS NULL) = (approved_at IS NULL) AND (status <> 'APPROVED' OR approved_by IS NOT NULL));

UPDATE letter_templates SET
  name = CASE WHEN status = 'APPROVED' THEN 'Bank transfer letter' ELSE 'Bank transfer letter (version ' || version || ')' END,
  description = 'Version ' || version || ' of the template before templates were simplified (' || lower(status) || ' at that time).',
  deleted_at = CASE WHEN status = 'RETIRED' THEN retired_at END, deleted_by = CASE WHEN status = 'RETIRED' THEN retired_by END;

ALTER TABLE letter_templates ALTER COLUMN name SET NOT NULL,
  ADD CONSTRAINT letter_templates_name_chk CHECK (length(btrim(name)) BETWEEN 1 AND 120 AND name = btrim(name)),
  ADD CONSTRAINT letter_templates_description_chk CHECK (description IS NULL OR length(description) <= 500),
  ADD CONSTRAINT letter_templates_updated_chk CHECK ((updated_by IS NULL) = (updated_at IS NULL)),
  ADD CONSTRAINT letter_templates_deleted_chk CHECK (deleted_at IS NOT NULL OR deleted_by IS NULL),
  ADD CONSTRAINT letter_templates_retired_deleted_chk CHECK (status <> 'RETIRED' OR deleted_at IS NOT NULL);
CREATE UNIQUE INDEX letter_templates_name_key ON letter_templates (company_id, lower(name)) WHERE deleted_at IS NULL;

-- What may change on a template: its name, description and layout (raising its revision), and its deletion, once. Rows are never removed; letter rows as before.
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
    IF OLD.entries IS DISTINCT FROM NEW.entries OR OLD.version <> NEW.version OR OLD.proposed_by IS DISTINCT FROM NEW.proposed_by THEN RAISE EXCEPTION 'a wording version never changes; propose a new one' USING ERRCODE = '42501'; END IF;
    IF OLD.status <> 'DRAFT' AND (NEW.approved_by, NEW.approved_at, NEW.approval_record) IS DISTINCT FROM (OLD.approved_by, OLD.approved_at, OLD.approval_record) THEN RAISE EXCEPTION 'an approval is recorded once' USING ERRCODE = '42501'; END IF;
    IF OLD.status = 'RETIRED' AND NEW.status <> 'RETIRED' THEN RAISE EXCEPTION 'a retired wording version stays retired' USING ERRCODE = '42501'; END IF;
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

-- ---------- 3. Permissions: both template permissions now give the same access (the module's) ----------
UPDATE permissions SET description = 'Create, edit, preview and delete the company''s bank transfer letter templates' WHERE code = 'letter_template:edit';
UPDATE permissions SET description = 'Create, edit, preview and delete the company''s bank transfer letter templates (formerly: approve them; templates are no longer approved)' WHERE code = 'letter_template:approve';

-- ---------- 4. Functions ----------
-- The approval workflow and the Finance Managers' image upload go: templates are not approved any more, and images belong to the company's configuration.
DROP FUNCTION letter_template_approve(uuid, text), letter_template_retire(uuid, text), letter_template_save(uuid, jsonb, uuid), letter_asset_add(uuid, text, text, text, int, int, int),
  letter_templates_of(uuid), transfer_letter_facts(uuid, boolean);

-- Who may manage a company's templates: the module's access (01 Letter templates, updated requirements).
CREATE FUNCTION letter_template_may_manage(p_company uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT app_user_id() IS NOT NULL AND p_company IS NOT NULL AND (app_has_permission(p_company, 'letter_template:edit') OR app_has_permission(p_company, 'letter_template:approve')) $$;

-- A layout from the form: the texts, checked as before; letterhead images are the company's, so a new layout names none.
CREATE FUNCTION letter_template_clean_layout(l jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN jsonb_typeof(l) <> 'object' THEN l ELSE
    l #- '{header,asset}' #- '{footer,asset}' END $$;

CREATE FUNCTION letter_template_create(p_company uuid, p_name text, p_description text, p_layout jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE i uuid; v int; l jsonb := letter_template_clean_layout(p_layout); n text := btrim(coalesce(p_name, '')); d text := nullif(btrim(coalesce(p_description, '')), '');
BEGIN
  IF NOT letter_template_may_manage(p_company) THEN RAISE EXCEPTION 'you may not manage this company''s letter templates' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM companies WHERE id = p_company) THEN RAISE EXCEPTION 'company not found' USING ERRCODE = 'P0002'; END IF;
  IF length(n) = 0 OR length(n) > 120 THEN RAISE EXCEPTION 'give the template a name of up to 120 characters' USING ERRCODE = '23514'; END IF;
  IF length(d) > 500 THEN RAISE EXCEPTION 'the description can be at most 500 characters' USING ERRCODE = '23514'; END IF;
  PERFORM letter_template_check_layout(p_company, l);
  PERFORM pg_advisory_xact_lock(hashtext('letter_template'), hashtext(p_company::text));
  IF EXISTS (SELECT 1 FROM letter_templates WHERE company_id = p_company AND deleted_at IS NULL AND lower(name) = lower(n)) THEN
    RAISE EXCEPTION 'this company already has a letter template named "%"', n USING ERRCODE = '23505'; END IF;
  SELECT COALESCE(max(version), 0) + 1 INTO v FROM letter_templates WHERE company_id = p_company;
  INSERT INTO letter_templates (company_id, version, status, name, description, layout, created_by) VALUES (p_company, v, 'ACTIVE', n, d, l, app_user_id()) RETURNING id INTO i;
  PERFORM letter_audit(p_company, 'LETTER_TEMPLATE_CREATED', 'LETTER_TEMPLATE', i, jsonb_build_object('name', n, 'description', d, 'layout', l));
  RETURN i;
END $$;

-- An edit, in place: the revision the editor opened must still be the current one (two people editing at once do not overwrite each other silently).
CREATE FUNCTION letter_template_update(p_template uuid, p_revision int, p_name text, p_description text, p_layout jsonb) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t letter_templates; l jsonb := letter_template_clean_layout(p_layout); n text := btrim(coalesce(p_name, '')); d text := nullif(btrim(coalesce(p_description, '')), '');
BEGIN
  SELECT * INTO t FROM letter_templates WHERE id = p_template FOR UPDATE;
  IF NOT FOUND OR t.deleted_at IS NOT NULL OR NOT letter_template_may_manage(t.company_id) THEN RAISE EXCEPTION 'template not found' USING ERRCODE = 'P0002'; END IF;
  IF t.revision <> p_revision THEN RAISE EXCEPTION 'someone else changed this template since you opened it; open it again' USING ERRCODE = '40001'; END IF;
  IF length(n) = 0 OR length(n) > 120 THEN RAISE EXCEPTION 'give the template a name of up to 120 characters' USING ERRCODE = '23514'; END IF;
  IF length(d) > 500 THEN RAISE EXCEPTION 'the description can be at most 500 characters' USING ERRCODE = '23514'; END IF;
  PERFORM letter_template_check_layout(t.company_id, l);
  IF EXISTS (SELECT 1 FROM letter_templates WHERE company_id = t.company_id AND deleted_at IS NULL AND lower(name) = lower(n) AND id <> t.id) THEN
    RAISE EXCEPTION 'this company already has a letter template named "%"', n USING ERRCODE = '23505'; END IF;
  IF (n, d, l) IS NOT DISTINCT FROM (t.name, t.description, t.layout) THEN RETURN t.revision; END IF;
  UPDATE letter_templates SET name = n, description = d, layout = l, revision = t.revision + 1, updated_by = app_user_id(), updated_at = clock_timestamp() WHERE id = t.id;
  PERFORM letter_audit(t.company_id, 'LETTER_TEMPLATE_UPDATED', 'LETTER_TEMPLATE', t.id, jsonb_build_object('revision', t.revision + 1,
    'old', jsonb_build_object('name', t.name, 'description', t.description, 'layout', t.layout), 'new', jsonb_build_object('name', n, 'description', d, 'layout', l)));
  RETURN t.revision + 1;
END $$;

-- A deletion hides the template; letters generated with it keep it.
CREATE FUNCTION letter_template_delete(p_template uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t letter_templates;
BEGIN
  SELECT * INTO t FROM letter_templates WHERE id = p_template FOR UPDATE;
  IF NOT FOUND OR t.deleted_at IS NOT NULL OR NOT letter_template_may_manage(t.company_id) THEN RAISE EXCEPTION 'template not found' USING ERRCODE = 'P0002'; END IF;
  UPDATE letter_templates SET deleted_by = app_user_id(), deleted_at = clock_timestamp() WHERE id = t.id;
  PERFORM letter_audit(t.company_id, 'LETTER_TEMPLATE_DELETED', 'LETTER_TEMPLATE', t.id, jsonb_build_object('name', t.name, 'revision', t.revision,
    'letters', (SELECT count(*) FROM transfer_letters WHERE template_id = t.id)));
END $$;

-- The templates of the companies the person may manage (all, for a System Administrator), not deleted.
CREATE FUNCTION letter_templates_list() RETURNS TABLE (id uuid, company_id uuid, company text, version int, revision int, name text, description text, layout jsonb,
    created_by text, created_at timestamptz, updated_by text, updated_at timestamptz, letters bigint)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT t.id, t.company_id, c.legal_name, t.version, t.revision, t.name, t.description, t.layout, cu.full_name, t.created_at, uu.full_name, t.updated_at,
         (SELECT count(*) FROM transfer_letters l WHERE l.template_id = t.id)
    FROM letter_templates t JOIN companies c ON c.id = t.company_id JOIN users cu ON cu.id = t.created_by LEFT JOIN users uu ON uu.id = t.updated_by
   WHERE t.deleted_at IS NULL AND letter_template_may_manage(t.company_id)
   ORDER BY c.legal_name, lower(t.name) $$;

-- A company's letter configuration (Administration -> Companies), for a System Administrator or whoever manages its templates.
CREATE FUNCTION company_letter_config(p_company uuid) RETURNS TABLE (company_id uuid, company text, letter_abbrev text, letter_abbrev_locked_at timestamptz,
    letterhead_id uuid, letterhead_width int, letterhead_height int, letterhead_size int, letterhead_uploaded_at timestamptz,
    footer_id uuid, footer_width int, footer_height int, footer_size int, footer_uploaded_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT c.id, c.legal_name, c.letter_abbrev, c.letter_abbrev_locked_at, h.id, h.width, h.height, h.size_bytes, h.uploaded_at, f.id, f.width, f.height, f.size_bytes, f.uploaded_at
    FROM companies c LEFT JOIN letter_assets h ON h.id = c.letterhead_asset_id LEFT JOIN letter_assets f ON f.id = c.letter_footer_asset_id
   WHERE (p_company IS NULL OR c.id = p_company) AND app_user_id() IS NOT NULL AND (app_is_admin() OR letter_template_may_manage(c.id))
   ORDER BY c.legal_name $$;

-- The letterhead (LETTERHEAD) or footer (FOOTER) image of a company: a System Administrator, after the server validated and stored the file. The earlier image is kept.
CREATE FUNCTION admin_company_letter_image_set(p_company uuid, p_kind text, p_key text, p_mime text, p_sha text, p_size int, p_w int, p_h int) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c companies; i uuid; old uuid;
BEGIN
  IF app_user_id() IS NULL OR NOT app_is_admin() THEN RAISE EXCEPTION 'only a system administrator sets a company''s letterhead and footer' USING ERRCODE = '42501'; END IF;
  IF p_kind NOT IN ('LETTERHEAD','FOOTER') THEN RAISE EXCEPTION 'the image is a letterhead or a footer' USING ERRCODE = '22023'; END IF;
  SELECT * INTO c FROM companies WHERE id = p_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'company not found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO letter_assets (company_id, object_key, mime_type, sha256, size_bytes, width, height, uploaded_by) VALUES (p_company, p_key, p_mime, lower(p_sha), p_size, p_w, p_h, app_user_id()) RETURNING id INTO i;
  IF p_kind = 'LETTERHEAD' THEN old := c.letterhead_asset_id; UPDATE companies SET letterhead_asset_id = i WHERE id = p_company;
  ELSE old := c.letter_footer_asset_id; UPDATE companies SET letter_footer_asset_id = i WHERE id = p_company; END IF;
  PERFORM letter_audit(p_company, CASE p_kind WHEN 'LETTERHEAD' THEN 'COMPANY_LETTERHEAD_SET' ELSE 'COMPANY_LETTER_FOOTER_SET' END, 'COMPANY', p_company,
    jsonb_build_object('asset', i, 'previous', old, 'sha256', lower(p_sha), 'size', p_size, 'width', p_w, 'height', p_h));
  RETURN i;
END $$;
CREATE FUNCTION admin_company_letter_image_remove(p_company uuid, p_kind text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c companies; old uuid;
BEGIN
  IF app_user_id() IS NULL OR NOT app_is_admin() THEN RAISE EXCEPTION 'only a system administrator sets a company''s letterhead and footer' USING ERRCODE = '42501'; END IF;
  IF p_kind NOT IN ('LETTERHEAD','FOOTER') THEN RAISE EXCEPTION 'the image is a letterhead or a footer' USING ERRCODE = '22023'; END IF;
  SELECT * INTO c FROM companies WHERE id = p_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'company not found' USING ERRCODE = 'P0002'; END IF;
  old := CASE p_kind WHEN 'LETTERHEAD' THEN c.letterhead_asset_id ELSE c.letter_footer_asset_id END;
  IF old IS NULL THEN RETURN; END IF;
  IF p_kind = 'LETTERHEAD' THEN UPDATE companies SET letterhead_asset_id = NULL WHERE id = p_company; ELSE UPDATE companies SET letter_footer_asset_id = NULL WHERE id = p_company; END IF;
  PERFORM letter_audit(p_company, CASE p_kind WHEN 'LETTERHEAD' THEN 'COMPANY_LETTERHEAD_REMOVED' ELSE 'COMPANY_LETTER_FOOTER_REMOVED' END, 'COMPANY', p_company, jsonb_build_object('previous', old));
END $$;

-- The stored file of an image, for rendering: whoever manages the company's templates, a System Administrator, or someone with letter access to an account the
-- company owns (its letters). Unchanged rule, with the module's access in place of the two template permissions.
CREATE OR REPLACE FUNCTION letter_asset_object(p_asset uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT object_key FROM letter_assets WHERE id = p_asset AND app_user_id() IS NOT NULL
    AND (letter_template_may_manage(company_id) OR app_is_admin()
         OR EXISTS (SELECT 1 FROM company_bank_account_access g WHERE g.company_id = letter_assets.company_id AND g.is_owner AND g.revoked_at IS NULL AND letter_account_access(g.account_id) IS NOT NULL)) $$;

-- What a letter for this installment would say, or why there can be none (01 §8, §9). As before, except: the template is one of the issuer's templates (the one
-- given, or its only one; with several, the Accountant chooses), the wording is the approved common wording version, and the letterhead and footer are the
-- issuer's. A draft preview, as before, accepts what is not ready yet: an unauthorized payment, the latest unapproved wording, the most recent template.
CREATE FUNCTION transfer_letter_facts(p_installment uuid, p_draft boolean DEFAULT false, p_template uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
  SELECT * INTO w FROM letter_wording_versions WHERE status = 'APPROVED';
  IF NOT FOUND THEN
    IF NOT p_draft THEN RAISE EXCEPTION 'the common letter wording has no approved version yet; it is proposed and approved under Letter templates' USING ERRCODE = '23514'; END IF;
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

-- Generation: as before, with the chosen template locked while the letter is made, and the values the server rendered (template revision, wording version,
-- letterhead and footer) checked against the database's under that lock, so the stored PDF is exactly what the snapshot says it was made from.
CREATE OR REPLACE FUNCTION transfer_letter_issue(p_installment uuid, p_template uuid, p_snapshot jsonb, p_ethiopian_date text, p_reason text DEFAULT NULL)
  RETURNS TABLE (letter_id uuid, number_text text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE f jsonb; r payment_requests; cur transfer_letters; issuer uuid; yr int; seq int; ab text; num uuid; l uuid; nt text; why text := btrim(coalesce(p_reason, '')); co companies;
BEGIN
  IF app_user_id() IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM payment_requests WHERE id = (SELECT request_id FROM payment_installments WHERE id = p_installment) FOR UPDATE;
  IF NOT FOUND OR NOT app_can_see_request(r.id) THEN RAISE EXCEPTION 'installment not found' USING ERRCODE = 'P0002'; END IF;
  -- Who records how a payment was sent (record_execution): an Accountant of the paying company.
  IF NOT app_has_permission(r.debtor_company_id, 'payment_request:create') THEN RAISE EXCEPTION 'only an Accountant of the paying company generates its bank transfer letter' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM letter_templates WHERE id = p_template FOR SHARE;
  f := transfer_letter_facts(p_installment, false, p_template);
  issuer := (f->>'issuer')::uuid; yr := (f->>'ethiopianYear')::int;
  -- Letter access to the source account (any active grant of the person's company: FULL, USE or TICK).
  IF letter_account_access(r.debit_account_id) IS NULL THEN RAISE EXCEPTION 'your company has no active access to the source account, so you cannot generate its letter' USING ERRCODE = '42501'; END IF;
  IF p_snapshot->>'amount' IS DISTINCT FROM f->>'amount' OR p_snapshot->>'number' IS NOT NULL OR (p_snapshot->>'issuer')::uuid IS DISTINCT FROM issuer THEN
    RAISE EXCEPTION 'the letter''s values do not match the payment' USING ERRCODE = '22023'; END IF;
  IF p_ethiopian_date !~ (' ' || yr || ' ዓ\.ም$') THEN RAISE EXCEPTION 'the letter date is not in the Ethiopian year of today' USING ERRCODE = '22023'; END IF;
  SELECT * INTO cur FROM transfer_letters WHERE installment_id = p_installment AND superseded_at IS NULL FOR UPDATE;
  IF FOUND AND length(why) < 3 THEN RAISE EXCEPTION 'this installment already has letter %; say why a new one replaces it', (SELECT n.number_text FROM letter_numbers n WHERE n.id = cur.number_id) USING ERRCODE = '23514'; END IF;
  IF NOT FOUND AND why <> '' THEN RAISE EXCEPTION 'there is no letter to replace' USING ERRCODE = '23514'; END IF;
  -- The register row for the company and year, locked by the update: concurrent generations wait here and take the next number. A rollback returns nothing.
  INSERT INTO letter_number_registers (company_id, ethiopian_year, series, last_sequence) VALUES (issuer, yr, 'PMS', 1)
    ON CONFLICT (company_id, ethiopian_year, series) DO UPDATE SET last_sequence = letter_number_registers.last_sequence + 1 RETURNING last_sequence INTO seq;
  SELECT * INTO co FROM companies WHERE id = issuer FOR UPDATE;
  IF (p_snapshot->>'templateRevision')::int IS DISTINCT FROM (f->>'templateRevision')::int OR (p_snapshot->>'wording')::uuid IS DISTINCT FROM (f->>'wording')::uuid
     OR (p_snapshot->>'letterhead')::uuid IS DISTINCT FROM co.letterhead_asset_id OR (p_snapshot->>'footer')::uuid IS DISTINCT FROM co.letter_footer_asset_id THEN
    RAISE EXCEPTION 'the template, the wording or the company''s letterhead changed while the letter was being prepared; open the page again' USING ERRCODE = '40001'; END IF;
  ab := co.letter_abbrev;
  nt := ab || '-PMS-' || lpad(seq::text, GREATEST(3, length(seq::text)), '0') || '/' || yr;
  INSERT INTO letter_numbers (company_id, ethiopian_year, company_abbrev, sequence, number_text, issued_on, recorded_by) VALUES (issuer, yr, ab, seq, nt, (f->>'date')::date, app_user_id()) RETURNING id INTO num;
  UPDATE companies SET letter_abbrev_locked_at = clock_timestamp() WHERE id = issuer AND letter_abbrev_locked_at IS NULL;
  IF FOUND THEN PERFORM letter_audit(issuer, 'COMPANY_LETTER_ABBREV_LOCKED', 'COMPANY', issuer, jsonb_build_object('abbrev', ab)); END IF;
  l := gen_random_uuid();
  -- The letter in force is superseded first (one in force per installment), pointing to the new one, which follows in this transaction.
  IF cur.id IS NOT NULL THEN
    UPDATE transfer_letters SET superseded_at = clock_timestamp(), superseded_by = app_user_id(), superseded_reason = why, replaced_by_letter = l WHERE id = cur.id;
    UPDATE letter_numbers SET cancelled_at = clock_timestamp(), cancelled_by = app_user_id(), cancelled_reason = 'superseded: ' || why WHERE id = cur.number_id;
    PERFORM letter_audit(r.debtor_company_id, 'TRANSFER_LETTER_SUPERSEDED', 'TRANSFER_LETTER', cur.id, jsonb_build_object('by', l, 'reason', why, 'request', r.id));
  END IF;
  INSERT INTO transfer_letters (id, request_id, installment_id, issuer_company_id, debtor_company_id, template_id, wording_version_id, number_id, letter_date, ethiopian_date, amount, destination_type, snapshot, generated_by)
    VALUES (l, r.id, p_installment, issuer, r.debtor_company_id, p_template, (f->>'wording')::uuid, num, (f->>'date')::date, p_ethiopian_date, (f->>'amount')::numeric, r.destination_type,
            p_snapshot || jsonb_build_object('number', nt), app_user_id());
  PERFORM letter_audit(issuer, 'LETTER_NUMBER_ALLOCATED', 'LETTER_NUMBER', num, jsonb_build_object('number', nt, 'letter', l));
  PERFORM letter_audit(r.debtor_company_id, 'TRANSFER_LETTER_GENERATED', 'TRANSFER_LETTER', l, jsonb_build_object('number', nt, 'request', r.id, 'installment', p_installment, 'issuer', issuer,
    'template', p_template, 'templateRevision', (f->>'templateRevision')::int, 'wordingVersion', (f->>'wordingVersion')::int));
  RETURN QUERY SELECT l, nt;
END $$;

-- Submission (20261126000200): the owner of the source account needs an abbreviation and a letter template, and the common wording an approved version.
CREATE OR REPLACE FUNCTION letter_issuer_problem(p_account uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN a.account_kind <> 'BANK' THEN NULL
    WHEN c.id IS NULL THEN 'the source account has no owner company'
    WHEN c.letter_abbrev IS NULL THEN c.legal_name || ' (the owner of the source account) has no letter abbreviation yet: a system administrator sets it under Administration, Companies'
    WHEN NOT EXISTS (SELECT 1 FROM letter_templates t WHERE t.company_id = c.id AND t.deleted_at IS NULL)
      THEN c.legal_name || ' (the owner of the source account) has no bank transfer letter template: create one for ' || c.legal_name || ' under Letter templates'
    WHEN NOT EXISTS (SELECT 1 FROM letter_wording_versions WHERE status = 'APPROVED')
      THEN 'the common letter wording has no approved version yet: it is proposed and approved under Letter templates'
    END
  FROM company_bank_accounts a LEFT JOIN companies c ON c.id = account_owner_company(a.id) WHERE a.id = p_account $$;

REVOKE EXECUTE ON FUNCTION letter_template_may_manage(uuid), letter_template_clean_layout(jsonb), letter_template_create(uuid, text, text, jsonb), letter_template_update(uuid, int, text, text, jsonb),
  letter_template_delete(uuid), letter_templates_list(), company_letter_config(uuid), admin_company_letter_image_set(uuid, text, text, text, text, int, int, int),
  admin_company_letter_image_remove(uuid, text), transfer_letter_facts(uuid, boolean, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION letter_template_may_manage(uuid), letter_template_create(uuid, text, text, jsonb), letter_template_update(uuid, int, text, text, jsonb),
  letter_template_delete(uuid), letter_templates_list(), company_letter_config(uuid), admin_company_letter_image_set(uuid, text, text, text, text, int, int, int),
  admin_company_letter_image_remove(uuid, text), transfer_letter_facts(uuid, boolean, uuid) TO abig_app;
