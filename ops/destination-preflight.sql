-- Before the release of the destination model (Phase 2), on the database as it is, with the application still running. Read-only; run as the owner role.
--   psql "$MIGRATION_DATABASE_URL" -qAt -F'|' -f ops/destination-preflight.sql
-- Columns: list, company, record id, what. Lists ids and masked labels, never a full number.
-- "STOP: ..." rows keep the release from starting (ops/migrate.mjs, and the first and third destination migrations): payment details that were never verified or were rejected and would become
-- current; and requests that the first migration cannot move. Correct those in the application too. Verify them, or enter others and have those verified, in the application before the release. Nothing is activated automatically. "will wait" rows do not stop it.
\set ON_ERROR_STOP on
WITH s AS (SELECT DISTINCT ON (supplier_id) id, supplier_id, version, bank_name, account_last4, status FROM supplier_bank_details WHERE is_active AND status <> 'SUPERSEDED' ORDER BY supplier_id, version DESC),
     p AS (SELECT DISTINCT ON (person_id, kind) id, person_id, kind, version, bank_name, account_last4, telebirr_phone, status FROM person_payment_details WHERE status <> 'SUPERSEDED' ORDER BY person_id, kind, version DESC)
SELECT * FROM (
  SELECT 'STOP: supplier details that are ' || lower(s.status) AS list, '' AS company, s.id::text AS record, u.legal_name || ' version ' || s.version || ', ' || s.bank_name || ' ••••' || s.account_last4 AS what FROM s JOIN suppliers u ON u.id = s.supplier_id WHERE s.status IN ('PENDING','REJECTED')
  UNION ALL SELECT 'STOP: a person''s details that are ' || lower(p.status), c.code, p.id::text, x.full_name || ' version ' || p.version || ', ' || CASE p.kind WHEN 'BANK' THEN p.bank_name || ' ••••' || p.account_last4 ELSE 'Telebirr ' || p.telebirr_phone END
    FROM p JOIN person_payees x ON x.id = p.person_id JOIN companies c ON c.id = x.company_id WHERE p.status IN ('PENDING','REJECTED')
  -- What else the first destination migration stops over: a submitted request whose kind of destination cannot be read from what it points to, and a bank transfer to a Telebirr mobile.
  UNION ALL SELECT 'STOP: a submitted request whose destination cannot be read', c.code, r.id::text, r.request_no || ' ' || r.workflow_state || ' ' || r.payment_method || ' to a ' || lower(r.payee_type::text)
    FROM payment_requests r JOIN companies c ON c.id = r.debtor_company_id LEFT JOIN person_payment_details d ON d.id = r.person_payment_detail_id LEFT JOIN one_time_payees o ON o.id = r.one_time_payee_id
   WHERE r.workflow_state NOT IN ('DRAFT','CANCELLED') AND ((r.payment_method = 'TRANSFER' AND r.payee_type = 'PERSON' AND d.kind IS DISTINCT FROM 'BANK')
      OR (r.payment_method = 'TELEBIRR' AND r.payee_type = 'PERSON' AND d.kind IS DISTINCT FROM 'TELEBIRR') OR (r.payment_method = 'TELEBIRR' AND r.payee_type = 'ONE_TIME' AND coalesce(o.phone, '') !~ '^\+251[79][0-9]{8}$'))
  UNION ALL SELECT 'STOP: a bank transfer to a Telebirr mobile number', c.code, r.id::text, r.request_no || ' ' || r.workflow_state FROM payment_requests r JOIN companies c ON c.id = r.debtor_company_id
    JOIN person_payment_details d ON d.id = r.person_payment_detail_id WHERE r.payment_method = 'TRANSFER' AND d.kind = 'TELEBIRR'
  UNION ALL SELECT 'open request that will wait: its details are not the newest verified ones, or were deactivated', c.code, r.id::text, r.request_no || ' ' || r.workflow_state
    FROM payment_requests r JOIN companies c ON c.id = r.debtor_company_id
   WHERE r.workflow_state IN ('SCHEDULED','RESERVED','VERIFIED','AUTHENTICATED') AND r.payment_method IN ('TRANSFER','TELEBIRR')
     AND ((r.supplier_bank_detail_id IS NOT NULL AND r.supplier_bank_detail_id NOT IN (SELECT id FROM s)) OR (r.person_payment_detail_id IS NOT NULL AND r.person_payment_detail_id NOT IN (SELECT id FROM p)))
  UNION ALL SELECT 'recurring payment that will find no usable details', c.code, t.id::text, t.name FROM recurring_payment_templates t JOIN companies c ON c.id = t.company_id
   WHERE t.is_active AND ((t.payee_type = 'SUPPLIER' AND t.payment_method IN ('TRANSFER','TELEBIRR') AND NOT EXISTS (SELECT 1 FROM s WHERE s.supplier_id = t.supplier_id))
      OR (t.payee_type = 'PERSON' AND t.payment_method IN ('TRANSFER','TELEBIRR') AND NOT EXISTS (SELECT 1 FROM p WHERE p.person_id = t.person_payee_id AND p.kind = CASE t.payment_method WHEN 'TRANSFER' THEN 'BANK' ELSE 'TELEBIRR' END)))
) x ORDER BY 1, 2, 4, 3;
