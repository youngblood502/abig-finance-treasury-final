-- Clean-start check (M3, 03 §7a, 05 §15 items 4 and 6) on a NEW production database, after the migrations and before anyone uses it. Read-only.
--   psql "$MIGRATION_DATABASE_URL" -qAt -F'|' -f ops/clean-start-check.sql
-- Every row must show 0 in the second column, except "migrations applied" (the number of migration folders) and "approved master data" rows, which are
-- recorded as they are. Under the release scope of 26 November 2026 (Option A, no payment execution, no Phase 4) the legacy pre-check of 03 §7a reduces to:
-- no payment request, installment, balance entry, reconciliation or letter exists, and therefore no AUTHENTICATED or PAID request (no legacy obligation).
\set ON_ERROR_STOP on
SELECT 'payment requests', count(*) FROM payment_requests
UNION ALL SELECT 'payment requests authenticated or paid (would be legacy obligations)', count(*) FROM payment_requests WHERE workflow_state IN ('AUTHENTICATED','PAID')
UNION ALL SELECT 'installments', count(*) FROM payment_installments
UNION ALL SELECT 'balance log entries', count(*) FROM bank_balance_history
UNION ALL SELECT 'treasury weeks', count(*) FROM treasury_weeks
UNION ALL SELECT 'reconciliation lines', count(*) FROM reconciliation_lines
UNION ALL SELECT 'bank transfer letters', count(*) FROM transfer_letters
UNION ALL SELECT 'letter numbers', count(*) FROM letter_numbers
UNION ALL SELECT 'recurring payments', count(*) FROM recurring_payment_templates
UNION ALL SELECT 'notifications waiting', count(*) FROM notification_outbox
UNION ALL SELECT 'accounts with a balance or a reservation', count(*) FROM company_bank_accounts WHERE current_balance <> 0 OR reserved_balance <> 0
UNION ALL SELECT 'demo users (@abig.test)', count(*) FROM users WHERE email LIKE '%@abig.test'
UNION ALL SELECT 'seed companies (fixed test ids c0000000-…)', count(*) FROM companies WHERE id::text LIKE 'c0000000-0000-4000-8000-%'
UNION ALL SELECT 'role holding a permission it may never hold, or the wording permissions outside the Finance Manager role', count(*) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
   WHERE p.code IN ('user:manage','company:manage') OR (p.code LIKE 'letter_wording:%' AND r.code <> 'FINANCE_MANAGER')
UNION ALL SELECT 'active system administrators (must be at least 1; recorded)', count(*) FROM users WHERE is_system_admin AND is_active
UNION ALL SELECT 'migrations applied (recorded)', count(*) FROM schema_migrations
UNION ALL SELECT 'approved master data: companies (recorded)', count(*) FROM companies
UNION ALL SELECT 'approved master data: bank accounts (recorded)', count(*) FROM company_bank_accounts
UNION ALL SELECT 'approved master data: suppliers (recorded)', count(*) FROM suppliers;
