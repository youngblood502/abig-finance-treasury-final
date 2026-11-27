-- Bank transfer letters (01 §8–§11, 02 Phase 6): versioned templates and common wording, company abbreviations, a numbering register per issuing
-- company and Ethiopian year, and the letters themselves with their snapshot, PDF hash and supersession. Nothing here is Finance-approved: the
-- wording version created below is a DRAFT (04 §8, amount wording marked †), no template exists until someone makes one, and no role may approve
-- the common wording (P15 not clarified; 02 Phase 6 "interim"). Official letters therefore cannot be generated until Finance's approvals are recorded.
--
-- Not covered here, by decision: installment-level execution (Phase 4). In today's model a request is debited as a whole when it is authorized, and
-- an installment has no execution record of its own. A letter is generated per persisted installment of an authorized bank transfer, as a document;
-- it records no execution and changes no balance. Internal transfers (Phase 7) and emergency letters (Phase 6a) are not implemented.

-- ---------- 1. Company abbreviation (O8, U4) ----------
ALTER TABLE companies ADD COLUMN letter_abbrev text, ADD COLUMN letter_abbrev_set_by uuid REFERENCES users(id), ADD COLUMN letter_abbrev_set_at timestamptz,
  ADD COLUMN letter_abbrev_locked_at timestamptz,
  ADD CONSTRAINT companies_letter_abbrev_chk CHECK (letter_abbrev IS NULL OR letter_abbrev ~ '^[A-Z0-9]{2,12}$'),
  ADD CONSTRAINT companies_letter_abbrev_key UNIQUE (letter_abbrev);
GRANT SELECT (letter_abbrev, letter_abbrev_locked_at) ON companies TO abig_app;

-- ---------- 2. Common wording (R1, P12) ----------
CREATE TABLE letter_wording_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version int NOT NULL UNIQUE CHECK (version > 0),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','APPROVED','RETIRED')),
  entries jsonb NOT NULL,
  note text,
  proposed_by uuid REFERENCES users(id), proposed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  approved_by uuid REFERENCES users(id), approved_at timestamptz, approval_record text,
  retired_at timestamptz,
  CONSTRAINT letter_wording_approved_chk CHECK ((status = 'DRAFT') = (approved_by IS NULL) AND (approved_by IS NULL) = (approved_at IS NULL) AND (approved_by IS NULL OR length(btrim(coalesce(approval_record, ''))) >= 3)),
  CONSTRAINT letter_wording_two_people_chk CHECK (approved_by IS NULL OR proposed_by IS NULL OR approved_by <> proposed_by)
);
CREATE UNIQUE INDEX letter_wording_one_approved ON letter_wording_versions ((true)) WHERE status = 'APPROVED';
ALTER TABLE letter_wording_versions ENABLE ROW LEVEL SECURITY;

-- ---------- 3. Templates (Q9, R3) ----------
CREATE TABLE letter_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id),
  version int NOT NULL CHECK (version > 0),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','APPROVED','RETIRED')),
  layout jsonb NOT NULL CHECK (jsonb_typeof(layout) = 'object'),
  wording_version_id uuid NOT NULL REFERENCES letter_wording_versions(id),
  paper text NOT NULL DEFAULT 'A4' CHECK (paper = 'A4'),
  created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  approved_by uuid REFERENCES users(id), approved_at timestamptz, approval_note text,
  retired_by uuid REFERENCES users(id), retired_at timestamptz, retired_reason text,
  UNIQUE (company_id, version),
  CONSTRAINT letter_templates_approval_chk CHECK ((approved_by IS NULL) = (approved_at IS NULL) AND (status = 'DRAFT' OR status = 'RETIRED' OR approved_by IS NOT NULL)),
  CONSTRAINT letter_templates_two_people_chk CHECK (approved_by IS NULL OR approved_by <> created_by),
  CONSTRAINT letter_templates_retired_chk CHECK ((status = 'RETIRED') = (retired_at IS NOT NULL))
);
CREATE UNIQUE INDEX letter_templates_one_approved ON letter_templates (company_id) WHERE status = 'APPROVED';
ALTER TABLE letter_templates ENABLE ROW LEVEL SECURITY;

-- Letterhead images (header and footer), in private storage; a template names them by id, so an approved template keeps exactly the images it was approved with.
CREATE TABLE letter_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id),
  object_key text NOT NULL UNIQUE CHECK (object_key ~ '^[0-9a-f]{64}$'),
  mime_type text NOT NULL CHECK (mime_type IN ('image/png','image/jpeg')),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes int NOT NULL CHECK (size_bytes > 0),
  width int NOT NULL CHECK (width > 0), height int NOT NULL CHECK (height > 0),
  uploaded_by uuid NOT NULL REFERENCES users(id), uploaded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE letter_assets ENABLE ROW LEVEL SECURITY;

-- ---------- 4. Numbering (O8, C2, A3) ----------
CREATE TABLE letter_number_registers (
  company_id uuid NOT NULL REFERENCES companies(id),
  ethiopian_year int NOT NULL CHECK (ethiopian_year BETWEEN 2019 AND 2200),
  series text NOT NULL DEFAULT 'PMS' CHECK (series = 'PMS'),
  last_sequence int NOT NULL CHECK (last_sequence > 0),
  PRIMARY KEY (company_id, ethiopian_year, series)
);
CREATE TABLE letter_numbers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id),
  ethiopian_year int NOT NULL, series text NOT NULL DEFAULT 'PMS' CHECK (series = 'PMS'),
  company_abbrev text NOT NULL, sequence int NOT NULL CHECK (sequence > 0),
  number_text text NOT NULL UNIQUE,
  issued_on date NOT NULL,
  recorded_by uuid NOT NULL REFERENCES users(id), recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  cancelled_at timestamptz, cancelled_by uuid REFERENCES users(id), cancelled_reason text,
  UNIQUE (company_id, ethiopian_year, series, sequence),
  FOREIGN KEY (company_id, ethiopian_year, series) REFERENCES letter_number_registers(company_id, ethiopian_year, series),
  CONSTRAINT letter_numbers_text_chk CHECK (number_text = company_abbrev || '-PMS-' || lpad(sequence::text, GREATEST(3, length(sequence::text)), '0') || '/' || ethiopian_year),
  CONSTRAINT letter_numbers_cancel_chk CHECK ((cancelled_at IS NULL) = (cancelled_by IS NULL) AND (cancelled_at IS NULL) = (cancelled_reason IS NULL))
);
ALTER TABLE letter_number_registers ENABLE ROW LEVEL SECURITY;
ALTER TABLE letter_numbers ENABLE ROW LEVEL SECURITY;

-- ---------- 5. Letters ----------
CREATE TABLE transfer_letters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES payment_requests(id),
  installment_id uuid NOT NULL REFERENCES payment_installments(id),
  issuer_company_id uuid NOT NULL REFERENCES companies(id),
  debtor_company_id uuid NOT NULL REFERENCES companies(id),
  template_id uuid NOT NULL REFERENCES letter_templates(id),
  wording_version_id uuid NOT NULL REFERENCES letter_wording_versions(id),
  number_id uuid NOT NULL UNIQUE REFERENCES letter_numbers(id),
  letter_date date NOT NULL, ethiopian_date text NOT NULL,
  amount numeric(19,2) NOT NULL CHECK (amount > 0),
  destination_type destination_type NOT NULL CHECK (destination_type IN ('BANK_ACCOUNT','TELEBIRR_SHORT_CODE')),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  object_key text UNIQUE CHECK (object_key ~ '^[0-9a-f]{64}$'),
  sha256 text CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes int CHECK (size_bytes > 0),
  generated_by uuid NOT NULL REFERENCES users(id), generated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  superseded_at timestamptz, superseded_by uuid REFERENCES users(id), superseded_reason text, replaced_by_letter uuid REFERENCES transfer_letters(id) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT transfer_letters_file_chk CHECK ((object_key IS NULL) = (sha256 IS NULL) AND (object_key IS NULL) = (size_bytes IS NULL)),
  CONSTRAINT transfer_letters_superseded_chk CHECK ((superseded_at IS NULL) = (superseded_by IS NULL) AND (superseded_at IS NULL) = (superseded_reason IS NULL))
);
-- One letter in force per installment (01 §6: one per installment; a regeneration supersedes the earlier one).
CREATE UNIQUE INDEX transfer_letters_one_current ON transfer_letters (installment_id) WHERE superseded_at IS NULL;
CREATE INDEX transfer_letters_request_idx ON transfer_letters (request_id);
ALTER TABLE transfer_letters ENABLE ROW LEVEL SECURITY;

-- What may never change. Approved templates and wording keep their content; only retirement is recorded. Numbers are never edited or removed; a letter's
-- snapshot, number, file and hash are written once; supersession is recorded once. Rows are never deleted.
CREATE FUNCTION letter_rows_kept() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION '% rows are never deleted', TG_TABLE_NAME USING ERRCODE = '42501'; END IF;
  IF TG_TABLE_NAME = 'letter_templates' THEN
    IF OLD.status <> 'DRAFT' AND (NEW.layout, NEW.wording_version_id, NEW.company_id, NEW.version, NEW.created_by, NEW.approved_by, NEW.approved_at, NEW.approval_note)
       IS DISTINCT FROM (OLD.layout, OLD.wording_version_id, OLD.company_id, OLD.version, OLD.created_by, OLD.approved_by, OLD.approved_at, OLD.approval_note) THEN
      RAISE EXCEPTION 'an approved or retired letter template never changes; make a new version' USING ERRCODE = '42501'; END IF;
    IF OLD.status = 'RETIRED' AND NEW.status <> 'RETIRED' THEN RAISE EXCEPTION 'a retired letter template stays retired' USING ERRCODE = '42501'; END IF;
    IF OLD.status = 'APPROVED' AND NEW.status = 'DRAFT' THEN RAISE EXCEPTION 'an approved letter template cannot become a draft again' USING ERRCODE = '42501'; END IF;
    IF OLD.status = 'DRAFT' AND (NEW.layout, NEW.wording_version_id) IS DISTINCT FROM (OLD.layout, OLD.wording_version_id) THEN
      RAISE EXCEPTION 'a saved template version keeps its content; make a new version' USING ERRCODE = '42501'; END IF;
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
CREATE TRIGGER letter_templates_kept BEFORE UPDATE OR DELETE ON letter_templates FOR EACH ROW EXECUTE FUNCTION letter_rows_kept();
CREATE TRIGGER letter_wording_kept BEFORE UPDATE OR DELETE ON letter_wording_versions FOR EACH ROW EXECUTE FUNCTION letter_rows_kept();
CREATE TRIGGER letter_assets_kept BEFORE UPDATE OR DELETE ON letter_assets FOR EACH ROW EXECUTE FUNCTION letter_rows_kept();
CREATE TRIGGER letter_registers_kept BEFORE UPDATE OR DELETE ON letter_number_registers FOR EACH ROW EXECUTE FUNCTION letter_rows_kept();
CREATE TRIGGER letter_numbers_kept BEFORE UPDATE OR DELETE ON letter_numbers FOR EACH ROW EXECUTE FUNCTION letter_rows_kept();
CREATE TRIGGER transfer_letters_kept BEFORE UPDATE OR DELETE ON transfer_letters FOR EACH ROW EXECUTE FUNCTION letter_rows_kept();
CREATE FUNCTION letter_no_truncate() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '% is never truncated', TG_TABLE_NAME USING ERRCODE = '42501'; END $$;
CREATE TRIGGER letter_numbers_no_truncate BEFORE TRUNCATE ON letter_numbers EXECUTE FUNCTION letter_no_truncate();
CREATE TRIGGER transfer_letters_no_truncate BEFORE TRUNCATE ON transfer_letters EXECUTE FUNCTION letter_no_truncate();
CREATE TRIGGER letter_templates_no_truncate BEFORE TRUNCATE ON letter_templates EXECUTE FUNCTION letter_no_truncate();
CREATE TRIGGER letter_registers_no_truncate BEFORE TRUNCATE ON letter_number_registers EXECUTE FUNCTION letter_no_truncate();
-- A letter is committed only with its PDF: the number, the row and the stored file go together or not at all.
CREATE FUNCTION transfer_letter_has_file() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM transfer_letters WHERE id = NEW.id AND object_key IS NULL) THEN RAISE EXCEPTION 'a letter cannot be kept without its PDF' USING ERRCODE = '23514'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER transfer_letters_file_at_commit AFTER INSERT ON transfer_letters DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION transfer_letter_has_file();

-- ---------- 6. Permissions ----------
-- letter_template:edit and :approve for Finance Managers (02 Phase 6; an OWNER_FM holder has the Finance Manager role). Template approval asks for the permission
-- through a membership (app_member_permitted_companies), so the System Administrator does not approve a company's template.
-- The common wording (decision 8 of 26 November 2026, settling P15): proposed and approved by Finance Managers or a System Administrator, never by the same person.
INSERT INTO permissions (code, resource, action, description) VALUES
  ('letter_template:edit',    'letter_template', 'edit',    'Prepare a new version of the company''s bank transfer letter template'),
  ('letter_template:approve', 'letter_template', 'approve', 'Approve or retire a version of the company''s bank transfer letter template (Finance approval, R3)'),
  ('letter_wording:propose',  'letter_wording',  'propose', 'Propose a version of the common letter wording (P12)'),
  ('letter_wording:approve',  'letter_wording',  'approve', 'Approve a version of the common letter wording (P12); never the person who proposed it');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON r.code = 'FINANCE_MANAGER' AND p.code IN ('letter_template:edit','letter_template:approve','letter_wording:propose','letter_wording:approve');

-- ---------- 7. The first wording version: a DRAFT (04 §8; † values not Finance-approved; no billion word) ----------
INSERT INTO letter_wording_versions (version, status, entries, note) VALUES (1, 'DRAFT', jsonb_build_object(
  'months', jsonb_build_array('መስከረም','ጥቅምት','ህዳር','ታህሳስ','ጥር','የካቲት','መጋቢት','ሚያዚያ','ግንቦት','ሰኔ','ሀምሌ','ነሀሴ','ጳጉሜ'),
  'date', 'ቀን፡ {month} {day} ቀን {year} ዓ.ም',
  'ones', jsonb_build_array('', 'አንድ','ሁለት','ሶስት','አራት','አምስት','ስድስት','ሰባት','ስምንት','ዘጠኝ'),
  'tens', jsonb_build_array('', 'አስር','ሃያ','ሰላሳ','አርባ','ሀምሳ','ስልሳ','ሰባ','ሰማንያ','ዘጠና'),
  'teen', 'አስራ', 'hundred', 'መቶ', 'thousand', 'ሺህ', 'million', 'ሚሊዮን', 'billion', NULL,
  'birr', 'ብር', 'santimPrefix', 'ከ', 'santim', 'ሳንቲም', 'closing', 'ብቻ',
  'branchSuffix', 'ቅርንጫፍ', 'headOffice', 'ዋና መስሪያ ቤት'),
  'Draft from 04 §8 (R1 table as recorded; amount wording † changed on the project user''s instruction on 23 November 2026, not Finance-approved). '
  || '4, 7, 8, 9, 40, 70 and 90 are the standard forms; they are not in the recorded table. No billion word: amounts of a billion birr or more are refused.');

-- ---------- 8. Functions ----------
CREATE FUNCTION ethiopian_year(d date) RETURNS int LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $$
  -- From the Julian Day Number, as src/lib/ethiopian.ts does (era epoch 1723856; a leap year every four years, Pagume 6 when year mod 4 = 3).
  SELECT 4 * div(j - 1723856, 1461)::int + div(mod(j - 1723856, 1461), 365)::int - div(mod(j - 1723856, 1461), 1460)::int FROM (SELECT to_char(d, 'J')::int AS j) x $$;
CREATE FUNCTION letter_today() RETURNS date LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$ SELECT (clock_timestamp() AT TIME ZONE 'Africa/Addis_Ababa')::date $$;
CREATE FUNCTION letter_audit(p_company uuid, p_action text, p_type text, p_id uuid, p_meta jsonb) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO audit_events (actor_id, company_id, action, entity_type, entity_id, metadata) VALUES (app_user_id(), p_company, p_action, p_type, p_id, COALESCE(p_meta, '{}')) $$;

-- Shared accounts, for letters only (decision of 26 November 2026): whoever belongs to a company with an active access grant to the source account (FULL, USE or
-- TICK; not revoked, within its validity) may generate and read the letter, which prints the account's full number. DM4 is unchanged everywhere else:
-- reveal_account_number still shows a shared account's number with full access only. The System Administrator keeps the access app_account_access gives it.
CREATE FUNCTION letter_account_access(p_account uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN app_user_id() IS NULL THEN NULL
    WHEN app_account_access(p_account) IN ('FULL','TICK') THEN app_account_access(p_account)
    WHEN EXISTS (SELECT 1 FROM company_bank_account_access g WHERE g.account_id = p_account AND g.revoked_at IS NULL AND g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now())
                   AND g.company_id IN (SELECT app_member_companies())) THEN 'USE' END $$;
-- The source account's full number (encrypted) for the letter of an installment the person may see, with letter access to its account. Used only to print the letter.
-- The abbreviation: the System Administrator only (U4); locked by the company's first letter number. Correction (IC7) is not implemented.
CREATE FUNCTION set_company_letter_abbrev(p_company uuid, p_abbrev text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c companies; a text := upper(btrim(coalesce(p_abbrev, '')));
BEGIN
  IF app_user_id() IS NULL OR NOT app_is_admin() THEN RAISE EXCEPTION 'only a system administrator sets a company''s letter abbreviation' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM companies WHERE id = p_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'company not found' USING ERRCODE = 'P0002'; END IF;
  IF c.letter_abbrev_locked_at IS NOT NULL THEN RAISE EXCEPTION 'the abbreviation % is locked: the company has issued letters with it', c.letter_abbrev USING ERRCODE = '42501'; END IF;
  IF a !~ '^[A-Z0-9]{2,12}$' THEN RAISE EXCEPTION 'an abbreviation is 2 to 12 capital letters or digits, without spaces or hyphens' USING ERRCODE = '23514'; END IF;
  IF EXISTS (SELECT 1 FROM companies WHERE letter_abbrev = a AND id <> p_company) THEN RAISE EXCEPTION 'another company already has the abbreviation %', a USING ERRCODE = '23505'; END IF;
  UPDATE companies SET letter_abbrev = a, letter_abbrev_set_by = app_user_id(), letter_abbrev_set_at = clock_timestamp() WHERE id = p_company;
  PERFORM letter_audit(p_company, 'COMPANY_LETTER_ABBREV_SET', 'COMPANY', p_company, jsonb_build_object('old', c.letter_abbrev, 'new', a));
END $$;

-- Wording versions (P12, decision 8): proposer and approver are two different people, each a Finance Manager (letter_wording:*) or a System Administrator.
CREATE FUNCTION letter_wording_propose(p_entries jsonb, p_note text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE i uuid;
BEGIN
  IF app_user_id() IS NULL OR NOT (app_is_admin() OR EXISTS (SELECT app_member_permitted_companies('letter_wording:propose'))) THEN RAISE EXCEPTION 'you may not propose letter wording' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(p_entries) <> 'object' OR jsonb_array_length(p_entries->'months') <> 13 OR jsonb_array_length(p_entries->'ones') <> 10 OR jsonb_array_length(p_entries->'tens') <> 10 THEN
    RAISE EXCEPTION 'the wording needs 13 months, and the words for 1 to 9 and 10 to 90' USING ERRCODE = '23514'; END IF;
  INSERT INTO letter_wording_versions (version, entries, note, proposed_by) VALUES ((SELECT COALESCE(max(version), 0) + 1 FROM letter_wording_versions), p_entries, p_note, app_user_id()) RETURNING id INTO i;
  PERFORM letter_audit(NULL, 'LETTER_WORDING_VERSION_PROPOSED', 'LETTER_WORDING', i, '{}');
  RETURN i;
END $$;
CREATE FUNCTION letter_wording_approve(p_version uuid, p_record text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE w letter_wording_versions;
BEGIN
  IF app_user_id() IS NULL OR NOT (app_is_admin() OR EXISTS (SELECT app_member_permitted_companies('letter_wording:approve'))) THEN RAISE EXCEPTION 'you may not approve letter wording' USING ERRCODE = '42501'; END IF;
  SELECT * INTO w FROM letter_wording_versions WHERE id = p_version FOR UPDATE;
  IF NOT FOUND OR w.status <> 'DRAFT' THEN RAISE EXCEPTION 'only a draft wording version can be approved' USING ERRCODE = '42501'; END IF;
  IF w.proposed_by IS NULL OR w.proposed_by = app_user_id() THEN RAISE EXCEPTION 'the wording is approved by someone other than the person who proposed it, and the first draft needs a proposer' USING ERRCODE = '42501'; END IF;
  IF length(btrim(coalesce(p_record, ''))) < 3 THEN RAISE EXCEPTION 'record where the approval is documented' USING ERRCODE = '23514'; END IF;
  UPDATE letter_wording_versions SET status = 'RETIRED', retired_at = clock_timestamp() WHERE status = 'APPROVED';
  UPDATE letter_wording_versions SET status = 'APPROVED', approved_by = app_user_id(), approved_at = clock_timestamp(), approval_record = btrim(p_record) WHERE id = p_version;
  PERFORM letter_audit(NULL, 'LETTER_WORDING_VERSION_APPROVED', 'LETTER_WORDING', p_version, jsonb_build_object('record', btrim(p_record), 'version', w.version, 'proposed_by', w.proposed_by));
END $$;

-- Letterhead images: who may edit the company's template, after the server validated and stored the file.
CREATE FUNCTION letter_asset_add(p_company uuid, p_key text, p_mime text, p_sha text, p_size int, p_w int, p_h int) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE i uuid;
BEGIN
  IF app_user_id() IS NULL OR NOT app_has_permission(p_company, 'letter_template:edit') THEN RAISE EXCEPTION 'only a Finance Manager of this company prepares its letter template' USING ERRCODE = '42501'; END IF;
  INSERT INTO letter_assets (company_id, object_key, mime_type, sha256, size_bytes, width, height, uploaded_by) VALUES (p_company, p_key, p_mime, p_sha, p_size, p_w, p_h, app_user_id()) RETURNING id INTO i;
  PERFORM letter_audit(p_company, 'LETTER_ASSET_UPLOADED', 'LETTER_ASSET', i, jsonb_build_object('sha256', p_sha, 'size', p_size));
  RETURN i;
END $$;
-- The stored file of an image, for rendering: whoever may prepare or approve the company's template, or has letter access to an account the company owns (its letters).
CREATE FUNCTION letter_asset_object(p_asset uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT object_key FROM letter_assets WHERE id = p_asset AND app_user_id() IS NOT NULL
    AND (app_has_permission(company_id, 'letter_template:edit') OR app_has_permission(company_id, 'letter_template:approve') OR app_is_admin()
         OR EXISTS (SELECT 1 FROM company_bank_account_access g WHERE g.company_id = letter_assets.company_id AND g.is_owner AND g.revoked_at IS NULL AND letter_account_access(g.account_id) IS NOT NULL)) $$;

-- Templates: a new version is always a DRAFT; a version is approved by a Finance Manager who did not make it, with an approved wording version.
CREATE FUNCTION letter_template_check_layout(p_company uuid, l jsonb) RETURNS void LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $$
DECLARE k text; a text;
BEGIN
  FOREACH k IN ARRAY ARRAY['numberLabel','to','city','opening','beneficiary','shortCode','ending','regards'] LOOP
    IF jsonb_typeof(l->k) IS DISTINCT FROM 'string' OR length(btrim(l->>k)) = 0 THEN RAISE EXCEPTION 'the template needs the text "%"', k USING ERRCODE = '23514'; END IF;
  END LOOP;
  IF position('{amount}' IN l->>'opening') = 0 OR position('{words}' IN l->>'opening') = 0 OR position('{sourceAccount}' IN l->>'opening') = 0 THEN RAISE EXCEPTION 'the opening must name {sourceAccount}, {amount} and {words}' USING ERRCODE = '23514'; END IF;
  IF position('{beneficiary}' IN l->>'beneficiary') = 0 OR position('{account}' IN l->>'beneficiary') = 0 OR position('{bank}' IN l->>'beneficiary') = 0 OR position('{branch}' IN l->>'beneficiary') = 0 THEN
    RAISE EXCEPTION 'the beneficiary sentence must name {beneficiary}, {bank}, {branch} and {account}' USING ERRCODE = '23514'; END IF;
  IF position('{code}' IN l->>'shortCode') = 0 THEN RAISE EXCEPTION 'the short-code sentence must name {code}' USING ERRCODE = '23514'; END IF;
  -- T4: never a registered name for a short code.
  IF position('{beneficiary}' IN l->>'shortCode') > 0 THEN RAISE EXCEPTION 'the short-code sentence prints the short code only, never a name (T4)' USING ERRCODE = '23514'; END IF;
  IF l ? 'copyTo' AND jsonb_typeof(l->'copyTo') <> 'array' THEN RAISE EXCEPTION 'the copy list is a list of lines' USING ERRCODE = '23514'; END IF;
  FOR a IN SELECT x FROM (VALUES (l#>>'{header,asset}'), (l#>>'{footer,asset}')) v(x) WHERE x IS NOT NULL LOOP
    IF a !~ '^[0-9a-f-]{36}$' OR NOT EXISTS (SELECT 1 FROM letter_assets WHERE id = a::uuid AND company_id = p_company) THEN RAISE EXCEPTION 'a letterhead image must be one of this company''s uploaded images' USING ERRCODE = '23514'; END IF;
  END LOOP;
END $$;
CREATE FUNCTION letter_template_save(p_company uuid, p_layout jsonb, p_wording uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE i uuid; v int;
BEGIN
  IF app_user_id() IS NULL OR NOT app_has_permission(p_company, 'letter_template:edit') THEN RAISE EXCEPTION 'only a Finance Manager of this company prepares its letter template' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM letter_wording_versions WHERE id = p_wording AND status <> 'RETIRED') THEN RAISE EXCEPTION 'choose a wording version that is not retired' USING ERRCODE = '23514'; END IF;
  PERFORM letter_template_check_layout(p_company, p_layout);
  PERFORM pg_advisory_xact_lock(hashtext('letter_template'), hashtext(p_company::text));
  SELECT COALESCE(max(version), 0) + 1 INTO v FROM letter_templates WHERE company_id = p_company;
  INSERT INTO letter_templates (company_id, version, layout, wording_version_id, created_by) VALUES (p_company, v, p_layout, p_wording, app_user_id()) RETURNING id INTO i;
  PERFORM letter_audit(p_company, 'LETTER_TEMPLATE_DRAFTED', 'LETTER_TEMPLATE', i, jsonb_build_object('version', v));
  RETURN i;
END $$;
CREATE FUNCTION letter_template_approve(p_template uuid, p_note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t letter_templates; old uuid;
BEGIN
  SELECT * INTO t FROM letter_templates WHERE id = p_template FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'template not found' USING ERRCODE = 'P0002'; END IF;
  -- R3, Q9: a Finance Manager of the issuing company. The System Administrator is not exempt: approval represents Finance's acceptance.
  IF app_user_id() IS NULL OR t.company_id NOT IN (SELECT app_member_permitted_companies('letter_template:approve')) THEN RAISE EXCEPTION 'only a Finance Manager of this company approves its letter template' USING ERRCODE = '42501'; END IF;
  IF t.status <> 'DRAFT' THEN RAISE EXCEPTION 'only a draft template can be approved' USING ERRCODE = '42501'; END IF;
  IF t.created_by = app_user_id() THEN RAISE EXCEPTION 'the template is approved by someone other than the person who prepared it' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM letter_wording_versions WHERE id = t.wording_version_id AND status = 'APPROVED') THEN
    RAISE EXCEPTION 'the template uses wording version that is not approved; the common wording is approved first (R1, P12)' USING ERRCODE = '42501'; END IF;
  IF length(btrim(coalesce(p_note, ''))) < 3 THEN RAISE EXCEPTION 'record what was reviewed: the rendered sample and where the approval is documented' USING ERRCODE = '23514'; END IF;
  PERFORM letter_template_check_layout(t.company_id, t.layout);
  UPDATE letter_templates SET status = 'RETIRED', retired_by = app_user_id(), retired_at = clock_timestamp(), retired_reason = 'replaced by version ' || t.version
   WHERE company_id = t.company_id AND status = 'APPROVED' RETURNING id INTO old;
  UPDATE letter_templates SET status = 'APPROVED', approved_by = app_user_id(), approved_at = clock_timestamp(), approval_note = btrim(p_note) WHERE id = p_template;
  PERFORM letter_audit(t.company_id, 'LETTER_TEMPLATE_APPROVED', 'LETTER_TEMPLATE', p_template, jsonb_build_object('version', t.version, 'note', btrim(p_note), 'retired', old));
END $$;
CREATE FUNCTION letter_template_retire(p_template uuid, p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t letter_templates;
BEGIN
  SELECT * INTO t FROM letter_templates WHERE id = p_template FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'template not found' USING ERRCODE = 'P0002'; END IF;
  IF app_user_id() IS NULL OR t.company_id NOT IN (SELECT app_member_permitted_companies('letter_template:approve')) THEN RAISE EXCEPTION 'only a Finance Manager of this company retires its letter template' USING ERRCODE = '42501'; END IF;
  IF t.status = 'RETIRED' THEN RAISE EXCEPTION 'the template is already retired' USING ERRCODE = '42501'; END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'a reason is required' USING ERRCODE = '23514'; END IF;
  UPDATE letter_templates SET status = 'RETIRED', retired_by = app_user_id(), retired_at = clock_timestamp(), retired_reason = btrim(p_reason) WHERE id = p_template;
  PERFORM letter_audit(t.company_id, 'LETTER_TEMPLATE_RETIRED', 'LETTER_TEMPLATE', p_template, jsonb_build_object('version', t.version, 'reason', btrim(p_reason)));
END $$;
-- Templates of a company, for those who prepare or approve them.
CREATE FUNCTION letter_templates_of(p_company uuid) RETURNS TABLE (id uuid, version int, status text, layout jsonb, wording_version_id uuid, wording_version int, wording_status text,
    created_by text, created_at timestamptz, approved_by text, approved_at timestamptz, approval_note text, retired_at timestamptz, retired_reason text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT t.id, t.version, t.status, t.layout, t.wording_version_id, w.version, w.status, cu.full_name, t.created_at, au.full_name, t.approved_at, t.approval_note, t.retired_at, t.retired_reason
    FROM letter_templates t JOIN letter_wording_versions w ON w.id = t.wording_version_id JOIN users cu ON cu.id = t.created_by LEFT JOIN users au ON au.id = t.approved_by
   WHERE t.company_id = p_company AND app_user_id() IS NOT NULL AND (app_has_permission(p_company, 'letter_template:edit') OR app_has_permission(p_company, 'letter_template:approve') OR app_is_admin())
   ORDER BY t.version DESC $$;
CREATE FUNCTION letter_wording_list() RETURNS TABLE (id uuid, version int, status text, entries jsonb, note text, approved_at timestamptz, approval_record text, proposed_by uuid, approved_by uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT id, version, status, entries, note, approved_at, approval_record, proposed_by, approved_by FROM letter_wording_versions WHERE app_user_id() IS NOT NULL ORDER BY version DESC $$;

CREATE FUNCTION letter_source_account(p_installment uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT a.account_number_enc FROM payment_installments i JOIN payment_requests r ON r.id = i.request_id JOIN company_bank_accounts a ON a.id = r.debit_account_id
   WHERE i.id = p_installment AND app_can_see_request(r.id) AND letter_account_access(a.id) IS NOT NULL $$;

-- What a letter for this installment would say, or why there can be none (01 §8, §9). Reads only. The full account numbers are revealed by the server
-- through the existing reveal functions, which check the person's access; the snapshot stores what was printed.
CREATE FUNCTION transfer_letter_facts(p_installment uuid, p_draft boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE i payment_installments; r payment_requests; a company_bank_accounts; issuer companies; t letter_templates; w letter_wording_versions; b jsonb; srcbank text; d date := letter_today();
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
  IF issuer.letter_abbrev IS NULL THEN RAISE EXCEPTION '% has no letter abbreviation; a system administrator sets it first', issuer.legal_name USING ERRCODE = '23514'; END IF;
  SELECT * INTO t FROM letter_templates WHERE company_id = issuer.id AND status = 'APPROVED';
  IF NOT FOUND THEN
    IF NOT p_draft THEN RAISE EXCEPTION '% has no approved letter template; a Finance Manager of % approves one first', issuer.legal_name, issuer.legal_name USING ERRCODE = '23514'; END IF;
    SELECT * INTO t FROM letter_templates WHERE company_id = issuer.id AND status = 'DRAFT' ORDER BY version DESC LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION '% has no letter template yet', issuer.legal_name USING ERRCODE = '23514'; END IF;
  END IF;
  SELECT * INTO w FROM letter_wording_versions WHERE id = t.wording_version_id;
  -- A template keeps the wording version it was approved with until it is approved again (02 Phase 6), even after a later version is approved.
  IF NOT p_draft AND w.approved_by IS NULL THEN RAISE EXCEPTION 'the template''s wording version was never approved' USING ERRCODE = '23514'; END IF;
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
    'template', t.id, 'templateVersion', t.version, 'templateStatus', t.status, 'layout', t.layout, 'wording', w.id, 'wordingVersion', w.version, 'wordingStatus', w.status, 'entries', w.entries,
    'account', a.id, 'sourceBank', srcbank, 'sourceBranchAm', a.branch_name_am, 'destinationType', r.destination_type, 'beneficiary', b,
    'date', d, 'ethiopianYear', ethiopian_year(d),
    'current', (SELECT jsonb_build_object('id', l.id, 'number', n.number_text) FROM transfer_letters l JOIN letter_numbers n ON n.id = l.number_id WHERE l.installment_id = i.id AND l.superseded_at IS NULL));
END $$;

-- Generates the letter: the same checks again, under lock; the next number of the issuer's register for the Ethiopian year of today's date; the row with its
-- snapshot. The server then renders the PDF with this number, stores it and calls transfer_letter_store in the same transaction. A regeneration needs a
-- reason and supersedes the letter in force; its number stays used.
CREATE FUNCTION transfer_letter_issue(p_installment uuid, p_template uuid, p_snapshot jsonb, p_ethiopian_date text, p_reason text DEFAULT NULL)
  RETURNS TABLE (letter_id uuid, number_text text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE f jsonb; r payment_requests; cur transfer_letters; issuer uuid; yr int; seq int; ab text; num uuid; l uuid; nt text; why text := btrim(coalesce(p_reason, ''));
BEGIN
  IF app_user_id() IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM payment_requests WHERE id = (SELECT request_id FROM payment_installments WHERE id = p_installment) FOR UPDATE;
  IF NOT FOUND OR NOT app_can_see_request(r.id) THEN RAISE EXCEPTION 'installment not found' USING ERRCODE = 'P0002'; END IF;
  -- Who records how a payment was sent (record_execution): an Accountant of the paying company.
  IF NOT app_has_permission(r.debtor_company_id, 'payment_request:create') THEN RAISE EXCEPTION 'only an Accountant of the paying company generates its bank transfer letter' USING ERRCODE = '42501'; END IF;
  f := transfer_letter_facts(p_installment);
  issuer := (f->>'issuer')::uuid; yr := (f->>'ethiopianYear')::int;
  IF (f->>'template')::uuid <> p_template THEN RAISE EXCEPTION 'the issuer''s approved template changed since the page was opened; open it again' USING ERRCODE = '40001'; END IF;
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
  SELECT letter_abbrev INTO ab FROM companies WHERE id = issuer FOR UPDATE;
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
  PERFORM letter_audit(r.debtor_company_id, 'TRANSFER_LETTER_GENERATED', 'TRANSFER_LETTER', l, jsonb_build_object('number', nt, 'request', r.id, 'installment', p_installment, 'issuer', issuer, 'template', p_template));
  RETURN QUERY SELECT l, nt;
END $$;
CREATE FUNCTION transfer_letter_store(p_letter uuid, p_key text, p_sha text, p_size int) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  -- A committed letter always has its file (transfer_letters_file_at_commit), so a letter without one is the one this transaction is generating.
  UPDATE transfer_letters SET object_key = p_key, sha256 = p_sha, size_bytes = p_size WHERE id = p_letter AND object_key IS NULL AND generated_by = app_user_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'the PDF is stored by the generation that made the letter' USING ERRCODE = '42501'; END IF;
END $$;
-- Who may read a letter: letter access to its source account, and either the request is visible to the person (the paying company) or the person belongs to the
-- issuing company (the account's owner). Another company that merely shares the account does not read it.
CREATE FUNCTION transfer_letter_readable(l transfer_letters) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT app_user_id() IS NOT NULL AND letter_account_access((SELECT debit_account_id FROM payment_requests WHERE id = l.request_id)) IS NOT NULL
     AND (app_can_see_request(l.request_id) OR l.issuer_company_id IN (SELECT app_member_companies())) $$;
CREATE FUNCTION transfer_letters_of(p_request uuid) RETURNS TABLE (id uuid, installment_id uuid, seq int, number_text text, ethiopian_date text, amount numeric, issuer text, generated_by text, generated_at timestamptz,
    superseded_at timestamptz, superseded_reason text, sha256 text, template_version int)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT l.id, l.installment_id, i.seq, n.number_text, l.ethiopian_date, l.amount, c.legal_name, u.full_name, l.generated_at, l.superseded_at, l.superseded_reason, l.sha256, t.version
    FROM transfer_letters l JOIN letter_numbers n ON n.id = l.number_id JOIN payment_installments i ON i.id = l.installment_id JOIN companies c ON c.id = l.issuer_company_id
    JOIN users u ON u.id = l.generated_by JOIN letter_templates t ON t.id = l.template_id
   WHERE l.request_id = p_request AND transfer_letter_readable(l) ORDER BY i.seq, l.generated_at DESC $$;
-- After an error, whether this person's generation committed after all (its file must then stay).
CREATE FUNCTION transfer_letters_of_key(p_key text) RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT id FROM transfer_letters WHERE object_key = p_key AND generated_by = app_user_id() $$;
CREATE FUNCTION transfer_letter_download(p_letter uuid) RETURNS TABLE (object_key text, sha256 text, number_text text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE l transfer_letters;
BEGIN
  SELECT * INTO l FROM transfer_letters WHERE id = p_letter;
  IF NOT FOUND OR NOT transfer_letter_readable(l) OR l.object_key IS NULL THEN RAISE EXCEPTION 'letter not found' USING ERRCODE = 'P0002'; END IF;
  PERFORM letter_audit(l.debtor_company_id, 'TRANSFER_LETTER_DOWNLOADED', 'TRANSFER_LETTER', l.id, jsonb_build_object('superseded', l.superseded_at IS NOT NULL));
  RETURN QUERY SELECT l.object_key, l.sha256, (SELECT n.number_text FROM letter_numbers n WHERE n.id = l.number_id);
END $$;

REVOKE EXECUTE ON FUNCTION letter_account_access(uuid), letter_source_account(uuid), letter_rows_kept(), letter_no_truncate(), transfer_letter_has_file(), letter_audit(uuid, text, text, uuid, jsonb), letter_template_check_layout(uuid, jsonb),
  transfer_letter_readable(transfer_letters), set_company_letter_abbrev(uuid, text), letter_wording_propose(jsonb, text), letter_wording_approve(uuid, text),
  letter_asset_add(uuid, text, text, text, int, int, int), letter_asset_object(uuid), letter_template_save(uuid, jsonb, uuid), letter_template_approve(uuid, text), letter_template_retire(uuid, text),
  letter_templates_of(uuid), letter_wording_list(), transfer_letter_facts(uuid, boolean), transfer_letter_issue(uuid, uuid, jsonb, text, text), transfer_letter_store(uuid, text, text, int),
  transfer_letters_of(uuid), transfer_letters_of_key(text), transfer_letter_download(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION letter_account_access(uuid), letter_source_account(uuid), ethiopian_year(date), letter_today(), set_company_letter_abbrev(uuid, text), letter_wording_propose(jsonb, text), letter_wording_approve(uuid, text),
  letter_asset_add(uuid, text, text, text, int, int, int), letter_asset_object(uuid), letter_template_save(uuid, jsonb, uuid), letter_template_approve(uuid, text), letter_template_retire(uuid, text),
  letter_templates_of(uuid), letter_wording_list(), transfer_letter_facts(uuid, boolean), transfer_letter_issue(uuid, uuid, jsonb, text, text), transfer_letter_store(uuid, text, text, int),
  transfer_letters_of(uuid), transfer_letters_of_key(text), transfer_letter_download(uuid) TO abig_app;
