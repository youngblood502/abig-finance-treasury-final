-- The active companies that do not meet a part of the activation setup, by company: gap|code|company id. Reads only, and from the tables, not from the functions the
-- safeguards use. To approve the gaps that are known (Finance decision CA7), the system owner reviews this list and keeps it: see docs/RECOVERY.md.
--   psql "$MIGRATION_DATABASE_URL" -qAt -F'|' -f ops/setup-gaps.sql
WITH people AS (
  SELECT DISTINCT m.company_id, m.user_id, p.code FROM company_memberships m JOIN users u ON u.id = m.user_id AND u.is_active
    JOIN membership_roles mr ON mr.membership_id = m.id JOIN roles r ON r.id = mr.role_id AND r.is_active
    JOIN role_permissions rp ON rp.role_id = r.id JOIN permissions p ON p.id = rp.permission_id AND p.code IN ('payment_request:create','payment_request:verify','payment_request:authenticate')
   WHERE m.revoked_at IS NULL AND m.valid_from <= now() AND (m.valid_to IS NULL OR m.valid_to > now())
)
SELECT 'gap', g.code, c.id FROM companies c CROSS JOIN LATERAL (
    SELECT 'ACCOUNT' AS code WHERE NOT EXISTS (SELECT 1 FROM company_bank_accounts a JOIN company_bank_account_access x ON x.account_id = a.id AND x.is_owner AND x.revoked_at IS NULL
                                                WHERE x.company_id = c.id AND a.is_active AND a.account_kind IN ('BANK','WALLET'))
    UNION ALL SELECT 'INPUTTER' WHERE NOT EXISTS (SELECT 1 FROM people p WHERE p.company_id = c.id AND p.code = 'payment_request:create')
    UNION ALL SELECT 'VERIFIER' WHERE NOT EXISTS (SELECT 1 FROM people p WHERE p.company_id = c.id AND p.code = 'payment_request:verify')
    UNION ALL SELECT 'AUTHORIZER' WHERE NOT EXISTS (SELECT 1 FROM people p WHERE p.company_id = c.id AND p.code = 'payment_request:authenticate')
    UNION ALL SELECT 'THREE_PEOPLE' WHERE NOT EXISTS (SELECT 1 FROM people i JOIN people v ON v.company_id = i.company_id AND v.code = 'payment_request:verify' AND v.user_id <> i.user_id
        JOIN people a ON a.company_id = i.company_id AND a.code = 'payment_request:authenticate' AND a.user_id NOT IN (i.user_id, v.user_id) WHERE i.company_id = c.id AND i.code = 'payment_request:create')) g
 WHERE c.is_active ORDER BY c.id, g.code;
