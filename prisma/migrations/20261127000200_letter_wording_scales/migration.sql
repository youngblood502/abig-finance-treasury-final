-- Configurable scale words for large amounts (ABIG-PMS updated requirements, Phase 1 addition, 27 November 2026).
--
--   * The standard wording holds its scale words as a list, entries->'scales' = [{"power": 3, "word": "<thousand>"}, {"power": 6, "word": "<million>"}, ...]:
--     one word for each power of ten that is a multiple of three, from 10^3 upwards without a gap, in order, each word different. There is no fixed highest
--     scale (a sanity bound of 10^99 only); billion, trillion, quadrillion and higher are added under Letter templates, Standard wording, like any change to
--     the wording: a new immutable version, audited, saved by a System Administrator or a Finance Manager, shared by all companies.
--   * Versions saved before this change keep their shape (thousand, million, billion keys); they are read as the scales 10^3 and 10^6 (and 10^9 when a billion
--     word was given), so the wording in use writes exactly what it wrote before. Nothing stored is changed: the first save through the screen writes the list.
--   * An amount above what the scales can write (10^(highest power + 3) - 1 birr, plus santim) is refused when a letter is generated, with an explanation.
--     Letters already issued keep their wording version, snapshot and PDF.
--   * Supported range: payment amounts are numeric(19,4) (below 10^15 birr) and letter amounts numeric(19,2); scales beyond those can be configured but no
--     stored amount reaches them.

-- The scales of a wording version: its list, or (versions saved before this change) the thousand, million and billion words.
CREATE FUNCTION letter_wording_scales(e jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN jsonb_typeof(e->'scales') = 'array' THEN e->'scales' ELSE
    (SELECT COALESCE(jsonb_agg(jsonb_build_object('power', p, 'word', w) ORDER BY p), '[]') FROM (VALUES (3, e->>'thousand'), (6, e->>'million'), (9, e->>'billion')) v(p, w)
      WHERE w IS NOT NULL AND length(btrim(w)) > 0) END $$;

-- The largest whole birr amount a wording version can write: 10^(highest power + 3) - 1. A list with a gap writes only up to the gap.
CREATE FUNCTION letter_wording_scale_limit(e jsonb) RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $$
DECLARE s jsonb := letter_wording_scales(e); top int := 0; x jsonb;
BEGIN
  FOR x IN SELECT v FROM jsonb_array_elements(s) WITH ORDINALITY o(v, n) ORDER BY n LOOP
    EXIT WHEN (x->>'power')::int IS DISTINCT FROM top + 3;
    top := top + 3;
  END LOOP;
  RETURN repeat('9', top + 3)::numeric;   -- 10^(top + 3) - 1, exactly, without a fractional part
END $$;

-- The wording's shape, as the letters read it (src/lib/ethiopian.ts). As before for the months, the words for 1 to 9 and 10 to 90 and the other texts; the
-- scale words now as a list, checked for order, gaps, range, required and duplicate words. Thousand, million and billion are no longer separate texts.
CREATE OR REPLACE FUNCTION letter_wording_check(e jsonb) RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $$
DECLARE k text; x jsonb; i int := 0; words text[] := '{}'; w text;
BEGIN
  IF jsonb_typeof(e) IS DISTINCT FROM 'object' OR jsonb_typeof(e->'months') IS DISTINCT FROM 'array' OR jsonb_typeof(e->'ones') IS DISTINCT FROM 'array' OR jsonb_typeof(e->'tens') IS DISTINCT FROM 'array'
     OR jsonb_array_length(e->'months') <> 13 OR jsonb_array_length(e->'ones') <> 10 OR jsonb_array_length(e->'tens') <> 10 THEN
    RAISE EXCEPTION 'the wording needs 13 months, and the words for 1 to 9 and 10 to 90' USING ERRCODE = '23514'; END IF;
  FOR x IN SELECT v FROM jsonb_array_elements(e->'months') v
           UNION ALL SELECT v FROM jsonb_array_elements(e->'ones') WITH ORDINALITY o(v, n) WHERE n > 1
           UNION ALL SELECT v FROM jsonb_array_elements(e->'tens') WITH ORDINALITY o(v, n) WHERE n > 1 LOOP
    IF jsonb_typeof(x) IS DISTINCT FROM 'string' OR length(btrim(x #>> '{}')) = 0 THEN RAISE EXCEPTION 'every month and number word is needed' USING ERRCODE = '23514'; END IF;
  END LOOP;
  FOREACH k IN ARRAY ARRAY['date','teen','hundred','birr','santimPrefix','santim','closing','branchSuffix','headOffice'] LOOP
    IF jsonb_typeof(e->k) IS DISTINCT FROM 'string' OR length(btrim(e->>k)) = 0 THEN RAISE EXCEPTION 'the wording needs the text "%"', k USING ERRCODE = '23514'; END IF;
  END LOOP;
  IF position('{month}' IN e->>'date') = 0 OR position('{day}' IN e->>'date') = 0 OR position('{year}' IN e->>'date') = 0 THEN
    RAISE EXCEPTION 'the date line must contain {month}, {day} and {year}' USING ERRCODE = '23514'; END IF;
  IF e ?| ARRAY['thousand','million','billion'] THEN RAISE EXCEPTION 'thousand, million and higher are scale words: give them in the list of scales only' USING ERRCODE = '23514'; END IF;
  IF jsonb_typeof(e->'scales') IS DISTINCT FROM 'array' OR jsonb_array_length(e->'scales') = 0 THEN RAISE EXCEPTION 'the wording needs its scale words, starting with the word for a thousand (10^3)' USING ERRCODE = '23514'; END IF;
  IF jsonb_array_length(e->'scales') > 33 THEN RAISE EXCEPTION 'at most 33 scales (up to 10^99) are supported' USING ERRCODE = '23514'; END IF;
  FOR x IN SELECT v FROM jsonb_array_elements(e->'scales') WITH ORDINALITY o(v, n) ORDER BY n LOOP
    i := i + 1;
    IF jsonb_typeof(x) IS DISTINCT FROM 'object' OR jsonb_typeof(x->'power') IS DISTINCT FROM 'number' OR (x->>'power') !~ '^[0-9]+$' THEN
      RAISE EXCEPTION 'scale %: give its power of ten as a whole number', i USING ERRCODE = '23514'; END IF;
    IF (x->>'power')::int <> 3 * i THEN
      RAISE EXCEPTION 'scale %: the scales go up in powers of 10^3 from 10^3, in order and without a gap; 10^% was expected, 10^% was given', i, 3 * i, x->>'power' USING ERRCODE = '23514'; END IF;
    w := btrim(coalesce(x->>'word', ''));
    IF jsonb_typeof(x->'word') IS DISTINCT FROM 'string' OR length(w) = 0 THEN RAISE EXCEPTION 'the scale 10^% needs its word', x->>'power' USING ERRCODE = '23514'; END IF;
    IF w <> x->>'word' OR length(w) > 60 THEN RAISE EXCEPTION 'the word of the scale 10^% has spaces around it or is longer than 60 characters', x->>'power' USING ERRCODE = '23514'; END IF;
    IF lower(w) = ANY (words) THEN RAISE EXCEPTION 'the word "%" is given for two scales', w USING ERRCODE = '23514'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(x) AS key_name WHERE key_name NOT IN ('power','word')) THEN RAISE EXCEPTION 'scale %: only its power and its word are kept', i USING ERRCODE = '23514'; END IF;
    words := words || lower(w);
  END LOOP;
END $$;

-- Letters: as before, and refused when the amount is above what the wording's scales can write.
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
  -- The amount must be writable in words with the wording's configured scales (never incomplete or misleading wording).
  IF NOT p_draft AND trunc(i.amount) > letter_wording_scale_limit(w.entries) THEN
    RAISE EXCEPTION 'the amount % cannot be written in words: the standard wording''s scales reach % birr; add the next scale under Letter templates, Standard wording',
      regexp_replace(round(i.amount, 2)::text, '(\d)(?=(\d{3})+\.)', '\1,', 'g'), regexp_replace(letter_wording_scale_limit(w.entries)::text, '(\d)(?=(\d{3})+$)', '\1,', 'g') USING ERRCODE = '23514'; END IF;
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

REVOKE EXECUTE ON FUNCTION letter_wording_scales(jsonb), letter_wording_scale_limit(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION letter_wording_scales(jsonb), letter_wording_scale_limit(jsonb) TO abig_app;
