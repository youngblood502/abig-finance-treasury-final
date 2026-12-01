-- What a person has to look at after the destination migrations (03 section 12). Read-only; run as the owner role. Lists ids and masked labels, never a full number.
--   psql "$MIGRATION_DATABASE_URL" -qAt -F'|' -f ops/destination-review.sql
-- Columns: list, company, record id, what.
\set ON_ERROR_STOP on
SELECT * FROM (
  -- 1. A draft that does not say where it pays, because its details do not. Nothing is guessed: its creator chooses.
  SELECT 'request without a destination' AS list, c.code AS company, r.id::text AS record, r.request_no || ' ' || r.workflow_state || ' ' || r.payment_method || ' to a ' || lower(r.payee_type::text) AS what
    FROM payment_requests r JOIN companies c ON c.id = r.debtor_company_id WHERE r.payment_method IN ('TRANSFER','TELEBIRR') AND r.destination_type IS NULL AND r.workflow_state <> 'CANCELLED'
  -- 2. A recurring payment whose payee has no usable current details of the template's kind.
  UNION ALL SELECT 'recurring payment without usable details', c.code, t.id::text, t.name || ' ' || t.payment_method || ' to ' || t.destination_type
    FROM recurring_payment_templates t JOIN companies c ON c.id = t.company_id WHERE t.payment_method IN ('TRANSFER','TELEBIRR')
     AND NOT EXISTS (SELECT 1 FROM supplier_bank_details d WHERE d.supplier_id = t.supplier_id AND d.is_current AND d.is_active AND detail_destination_type(d.kind) = t.destination_type)
     AND NOT EXISTS (SELECT 1 FROM person_payment_details d WHERE d.person_id = t.person_payee_id AND d.is_current AND COALESCE((to_jsonb(d)->>'is_active')::boolean, true) AND detail_destination_type(d.kind) = t.destination_type)   -- is_active: from 20261128000000 on
  -- 3. Details that are current although they were never verified, or were rejected, when that was asked. They may be used; an Accountant should confirm them with the payee.
  UNION ALL SELECT 'current details that were ' || lower(d.status), '', d.id::text, s.legal_name || ' ' || detail_label(d.kind, d.bank_name, d.account_last4, d.telebirr_short_code, d.telebirr_mobile)
    FROM supplier_bank_details d JOIN suppliers s ON s.id = d.supplier_id WHERE d.is_current AND d.status IN ('PENDING','REJECTED')
  UNION ALL SELECT 'current details that were ' || lower(d.status), c.code, d.id::text, p.full_name || ' ' || detail_label(d.kind, d.bank_name, d.account_last4, d.telebirr_short_code, d.telebirr_phone)
    FROM person_payment_details d JOIN person_payees p ON p.id = d.person_id JOIN companies c ON c.id = p.company_id WHERE d.is_current AND d.status IN ('PENDING','REJECTED')
  -- 4. A payee with details, none of them current (all replaced or deactivated).
  UNION ALL SELECT 'payee without current details', '', s.id::text, s.legal_name FROM suppliers s
     WHERE EXISTS (SELECT 1 FROM supplier_bank_details d WHERE d.supplier_id = s.id) AND NOT EXISTS (SELECT 1 FROM supplier_bank_details d WHERE d.supplier_id = s.id AND d.is_current AND d.is_active)
  UNION ALL SELECT 'payee without current details', c.code, p.id::text, p.full_name FROM person_payees p JOIN companies c ON c.id = p.company_id
     WHERE EXISTS (SELECT 1 FROM person_payment_details d WHERE d.person_id = p.id) AND NOT EXISTS (SELECT 1 FROM person_payment_details d WHERE d.person_id = p.id AND d.is_current)
  -- 5. An open request whose details are no longer current, or were deactivated: it waits (DM2).
  UNION ALL SELECT 'open request with ' || CASE destination_state(r) WHEN 'OUTDATED' THEN 'details no longer current' ELSE 'deactivated details' END, c.code, r.id::text, r.request_no || ' ' || r.workflow_state
    FROM payment_requests r JOIN companies c ON c.id = r.debtor_company_id WHERE r.workflow_state IN ('SCHEDULED','RESERVED','VERIFIED','AUTHENTICATED') AND destination_state(r) IN ('OUTDATED','DEACTIVATED')
  -- One-time payees from before the class was asked, on a request that is still open. Never classified automatically; the class is asked when one is edited or corrected.
  UNION ALL SELECT 'one-time payee without a class (open request)', c.code, o.id::text, o.full_name || ' on ' || r.request_no FROM one_time_payees o JOIN payment_requests r ON r.one_time_payee_id = o.id JOIN companies c ON c.id = r.debtor_company_id
     WHERE o.payee_class IS NULL AND r.workflow_state IN ('DRAFT','SCHEDULED','RESERVED','VERIFIED','AUTHENTICATED')
  -- 6. Short codes and mobile numbers of several payees (allowed, DM7; worth a look). 7. Banks without an Amharic name; own accounts without a branch (informational).
  UNION ALL SELECT 'number used by several payees', '', '', x.v || ' (' || count(*) || ' payees)' FROM (
      SELECT COALESCE(telebirr_short_code, telebirr_mobile) v FROM supplier_bank_details WHERE is_current AND kind <> 'BANK' UNION ALL SELECT COALESCE(telebirr_short_code, telebirr_phone) FROM person_payment_details WHERE is_current AND kind <> 'BANK') x GROUP BY x.v HAVING count(*) > 1
  UNION ALL SELECT 'bank without an Amharic name', '', b.id::text, b.name FROM banks b WHERE b.is_active AND b.name_am IS NULL
  UNION ALL SELECT 'own bank account without a branch (prints Head Office)', '', a.id::text, a.account_label FROM company_bank_accounts a WHERE a.account_kind = 'BANK' AND a.branch_name_en IS NULL AND a.branch_name_am IS NULL
) x ORDER BY 1, 2, 4, 3;
