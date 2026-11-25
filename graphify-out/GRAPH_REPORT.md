# Graph Report - abig-finance-treasury  (2026-11-24)

## Corpus Check
- 302 files · ~403,858 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 16 file(s) not represented in the graph (top: (none) 6, .example 3, .css 3)

## Summary
- 2925 nodes · 9303 edges · 116 communities (93 shown, 23 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 168 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `45348ef7`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- company-logo.ts
- 20261012000000_foundation/migration.sql
- payees/page.tsx
- Corporate treasury refactor
- Payment Workflow Actions
- 20261124000000_company_activation_corrections/migration.sql
- actAs
- payment_requests
- 20261014000000_workflow/migration.sql
- devDependencies
- etb
- 20261015000000_treasury/migration.sql
- 20261106000000_phase2_payees_accounts/migration.sql
- TypeScript Compiler Config
- payees.test.ts
- NPM Scripts
- Button
- Compose Database Service
- access-withdrawal-race.test.ts
- Compose Migrate Service
- supplier_bank_details
- integritySql
- company_bank_accounts
- Compose Service Topology
- DataTable
- components.json
- Deliverable 1: Final business requirements
- test-db.mjs
- dependencies
- email-settings.test.ts
- Compose Proxy Service
- App Environment Variables
- Compose Volumes
- Compose Build Targets
- admin-actions.ts
- format.ts
- restore-drill.sh
- Graphify Skill References
- Notifications Worker Doc
- backup.sh
- Deliverable 4: Accounting and concurrency analysis
- helpers.ts
- ABIG Brand Logo
- Supplier Bank Versioning
- Deliverable 5: Test plan
- 20261107000000_phase3_weekly_treasury/migration.sql
- Deliverable 6: Finance decision note — X5 and X6
- suppliers
- company-repair.test.ts
- auth.ts
- setupDb
- Consolidated Finance Decision Register
- postcss.config.mjs
- phase1-closure.test.ts
- ABIG-PMS Phase 1: closure report
- reports/page.tsx
- 9. Reversal, replacement and external recovery (N3, C3–C6)
- [format]/route.ts
- mobile-nav.tsx
- treasury.ts
- page-loading.test.ts
- mail-settings.ts
- requests.ts
- company-setup-integrity.test.ts
- admin_update_user_identity
- requests/[id]/page.tsx
- Removing the old treasury engine
- tax.ts
- company-onboarding.e2e.ts
- overview/page.tsx
- rows
- admin.ts
- request-tax.test.ts
- Button
- scripts
- 20261118000000_payment_request_tax/migration.sql
- Redirected
- requests/[id]/page.tsx
- company-logos.test.ts
- Deliverable 2: Technical implementation plan
- form.tsx
- loading-states.test.ts
- app-shell.tsx
- next.config.ts
- recurring/page.tsx
- signed-in-frame.tsx
- 07-finance-decision-register.md
- prisma-schema.test.ts
- nav-progress.ts
- page-loading.tsx
- notification-text.ts
- Migration and recovery procedure
- users
- account-numbers.ts
- theme.test.ts
- Sample payment letters for Finance review
- crypto.ts
- csv.ts
- notification-bell.tsx
- outbox.ts
- 20261109000800_more_notifications/migration.sql
- SubmitLock
- health/route.ts
- tailwindcss@4.2.4
- @tailwindcss/postcss@4.2.4
- Redirected

## God Nodes (most connected - your core abstractions)
1. `rows()` - 178 edges
2. `payment_requests` - 140 edges
3. `withUser()` - 101 edges
4. `users` - 96 edges
5. `Button()` - 93 edges
6. `actAs()` - 93 edges
7. `company_bank_accounts` - 91 edges
8. `fn()` - 77 edges
9. `pg` - 77 edges
10. `vitest` - 75 edges

## Surprising Connections (you probably didn't know these)
- `Phase 5 — Amharic toolkit` --references--> `parseCents()`  [INFERRED]
  abig-finance/docs/payments-letters/02-implementation-plan.md → abig-finance/src/lib/tax.ts
- `Phase 6 — Templates, numbering and bank transfer letters` --references--> `sha256()`  [INFERRED]
  abig-finance/docs/payments-letters/02-implementation-plan.md → abig-finance/src/lib/crypto.ts
- `graphify skill (root .claude)` --semantically_similar_to--> `graphify skill (abig-finance .claude)`  [INFERRED] [semantically similar]
  .claude/CLAUDE.md → abig-finance/.claude/CLAUDE.md
- `graphify knowledge graph rules (root)` --semantically_similar_to--> `graphify knowledge graph rules (abig-finance)`  [INFERRED] [semantically similar]
  CLAUDE.md → abig-finance/CLAUDE.md
- `Phase 2 — Destination model, visibility and destination maker-checker removal` --references--> `supplierDetail()`  [INFERRED]
  abig-finance/docs/payments-letters/02-implementation-plan.md → abig-finance/src/app/actions.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Three-step approval flow** — abig_finance_readme_role_accountant, abig_finance_readme_role_finance_manager, abig_finance_readme_role_owner, abig_finance_readme_funds_reservation, abig_finance_readme_authenticate_debit [EXTRACTED 1.00]
- **Treasury refactor migrations applied together** — abig_finance_docs_treasury_refactor_migration_treasury_refactor, abig_finance_docs_treasury_refactor_migration_bank_balance_updates, abig_finance_docs_treasury_refactor_migration_request_reservation, abig_finance_docs_treasury_refactor_migration_approvals, abig_finance_docs_treasury_refactor_migration_rbac_admin [EXTRACTED 1.00]
- **Database-level safeguards** — abig_finance_readme_database_enforced_rules, abig_finance_docs_operations_row_level_security, abig_finance_docs_operations_credentials_database_role, abig_finance_docs_operations_immutable_history_tables [INFERRED 0.85]

## Communities (116 total, 23 thin omitted)

### Community 0 - "company-logo.ts"
Cohesion: 0.07
Nodes (43): app, draw(), ETH, ETH_BOLD, fontOf(), here, isEth(), letter() (+35 more)

### Community 1 - "20261012000000_foundation/migration.sql"
Cohesion: 0.09
Nodes (29): account_access_account_idx, account_access_guard(), account_access_guard_trg, account_access_no_delete, account_access_no_truncate, account_access_one_active, app_can_manage_access(), app_can_see_account() (+21 more)

### Community 2 - "payees/page.tsx"
Cohesion: 0.10
Nodes (42): COLUMNS, Line(), Payees(), PersonPanel(), versionLabel(), COLUMNS, Company, NameField() (+34 more)

### Community 3 - "Corporate treasury refactor"
Cohesion: 0.05
Nodes (43): Encryption key (APP_ENCRYPTION_KEY), ops/backup.sh, Docker Compose deployment, Go-live checklist, /api/health, Money integrity check (ops/verify-integrity.sql), Known limits, Migration runner (ops/migrate.mjs) (+35 more)

### Community 4 - "Payment Workflow Actions"
Cohesion: 0.09
Nodes (83): act(), addBankDetail(), addPerson(), addPersonDetail(), addReconciliationLine(), addSupplier(), adjustRequest(), afterSave() (+75 more)

### Community 5 - "20261124000000_company_activation_corrections/migration.sql"
Cohesion: 0.05
Nodes (47): companies, register_bank_account(), admin_company_logo_remove(), admin_company_logo_set(), company_logos, company_logos_company_idx, company_logos_guard, company_logos_one_current (+39 more)

### Community 6 - "actAs"
Cohesion: 0.06
Nodes (59): account(), clock(), commitments(), connect(), day(), deactivate(), draftOn(), freshAccount() (+51 more)

### Community 7 - "payment_requests"
Cohesion: 0.06
Nodes (47): app_can_edit_draft(), app_can_see_request(), attachment_guard(), attachments, attachments_append_only, attachments_guard, attachments_no_truncate, attachments_request_idx (+39 more)

### Community 8 - "20261014000000_workflow/migration.sql"
Cohesion: 0.05
Nodes (38): adjustment_history, adjustment_history_append_only, adjustment_history_no_truncate, adjustment_history_request_idx, app_actionable_requests(), app_can_edit_draft(), approval_events, approval_events_append_only (+30 more)

### Community 9 - "devDependencies"
Cohesion: 0.08
Nodes (34): devDependencies, esbuild@^0.24.0, @fontsource-variable/figtree@^5.3.0, prisma@^6.0.0, smtp-server@^3.19.22, tsx@^4.19.0, tw-animate-css@^1.4.0, @types/node@^22.0.0 (+26 more)

### Community 10 - "etb"
Cohesion: 0.09
Nodes (43): setCompany(), Dashboard(), Panel(), QUEUE_COLUMNS, queueTable(), Section(), cells(), COLUMNS (+35 more)

### Community 11 - "20261015000000_treasury/migration.sql"
Cohesion: 0.04
Nodes (73): installments_guard, payment_installments, access_revoked_release(), account_access_release, account_use_approvals, account_use_one_active, app_can_see_funding(), approvals_no_delete (+65 more)

### Community 12 - "20261106000000_phase2_payees_accounts/migration.sql"
Cohesion: 0.07
Nodes (33): banks, register_bank_account(), app_person_active_for(), assert_method_fits_account(), assert_submittable(), company_bank_accounts_wallet_phone, payment_request_cash_processed(), payment_requests_cash_processed (+25 more)

### Community 13 - "TypeScript Compiler Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 14 - "payees.test.ts"
Cohesion: 0.14
Nodes (19): clock(), day(), events(), release(), req(), reserved(), to(), authenticated() (+11 more)

### Community 15 - "NPM Scripts"
Cohesion: 0.09
Nodes (23): scripts, bootstrap:admin, build, build:isolated, build:worker, check:integrity, db:demo, db:seed (+15 more)

### Community 16 - "Button"
Cohesion: 0.16
Nodes (22): Accounts(), COLUMNS, FILTERS, OPTIONS, AccountPanel(), canDo(), Line(), Section() (+14 more)

### Community 17 - "Compose Database Service"
Cohesion: 0.17
Nodes (12): environment, healthcheck, image, restart, volumes, POSTGRES_DB, POSTGRES_PASSWORD, interval (+4 more)

### Community 18 - "access-withdrawal-race.test.ts"
Cohesion: 0.25
Nodes (12): attempt(), connect(), draft(), granted(), held(), must(), noStranded(), raced() (+4 more)

### Community 19 - "Compose Migrate Service"
Cohesion: 0.18
Nodes (11): condition, db, APP_DB_PASSWORD, AUTH_DB_PASSWORD, MIGRATION_DATABASE_URL, WORKER_DB_PASSWORD, command, depends_on (+3 more)

### Community 20 - "supplier_bank_details"
Cohesion: 0.07
Nodes (43): app_supplier_active_for(), bank_detail_guard(), company_suppliers, supplier_bank_details, supplier_bank_details_guard, supplier_bank_details_no_delete, supplier_bank_one_verified, suppliers (+35 more)

### Community 21 - "integritySql"
Cohesion: 0.09
Nodes (17): integritySql(), FUNCTIONS, integrity(), LEGACY, tableCount(), event(), exists(), integrity() (+9 more)

### Community 22 - "company_bank_accounts"
Cohesion: 0.07
Nodes (30): company_bank_accounts, wf_set_state(), mark_authenticated_paid_at_go_live(), outbox_recipients(), payment_request_funds_guard(), payment_requests_invoice_once, record_execution(), removed_owner_approval_settings (+22 more)

### Community 23 - "Compose Service Topology"
Cohesion: 0.22
Nodes (10): depends_on, restart, volumes, migrate, condition, services, app, worker (+2 more)

### Community 24 - "DataTable"
Cohesion: 0.16
Nodes (34): Audit(), Cash(), Download(), FilterBar(), Outstanding(), Panel(), Payments(), Pending() (+26 more)

### Community 25 - "components.json"
Cohesion: 0.11
Nodes (17): aliases, components, hooks, lib, ui, utils, iconLibrary, rsc (+9 more)

### Community 26 - "Deliverable 1: Final business requirements"
Cohesion: 0.09
Nodes (23): 10. Letter wording and templates (Approved), 11. Letter date and numbering (Approved), 12. Company onboarding and activation (Approved), 12a. System Administrator authority (SA, Approved), 12b. Current roles (H1, approved 2026-11-22), 13. Existing Telebirr references (Approved), 14. Decision register, 15. Implementation gate and remaining items before production (+15 more)

### Community 27 - "test-db.mjs"
Cohesion: 0.08
Nodes (54): fail(), onDb(), PREVIEW_DB, PREVIEW_FILE, provenAdminUrl(), readEnvFile(), ROLE_LOGINS, root (+46 more)

### Community 28 - "dependencies"
Cohesion: 0.09
Nodes (23): dependencies, class-variance-authority@^0.7.1, clsx@^2.1.1, lucide-react@^1.69.0, next@^15.2.0, pdfkit@^0.15.2, pg@^8.13.0, qrcode@^1.5.4 (+15 more)

### Community 29 - "email-settings.test.ts"
Cohesion: 0.04
Nodes (26): Phase 4 — Installment-level execution (ledger), normalizeAccountNumber(), notificationList(), systemSettings(), compose(), deliver(), tick(), clean() (+18 more)

### Community 30 - "Compose Proxy Service"
Cohesion: 0.25
Nodes (8): APP_DOMAIN, depends_on, environment, image, ports, restart, volumes, proxy

### Community 31 - "App Environment Variables"
Cohesion: 0.20
Nodes (12): environment, APP_ENCRYPTION_KEY, APP_URL, AUTH_DATABASE_URL, DATABASE_URL, MAIL_ENCRYPTION_KEY, MAIL_FROM, REQUIRE_MFA (+4 more)

### Community 32 - "Compose Volumes"
Cohesion: 0.40
Nodes (4): volumes, caddydata, dbdata, storage

### Community 33 - "Compose Build Targets"
Cohesion: 0.60
Nodes (5): build, context, target, build, build

### Community 34 - "admin-actions.ts"
Cohesion: 0.15
Nodes (47): Phase 1 — Company onboarding and activation, activateCompany(), addGroupGrant(), addVatRate(), admin(), audit(), clearEmailSettings(), createCompany() (+39 more)

### Community 35 - "format.ts"
Cohesion: 0.07
Nodes (47): ROWS, PaymentLine(), AccountStatus(), CommitmentList(), commitmentSummary(), dateText(), itemLink(), itemState() (+39 more)

### Community 36 - "restore-drill.sh"
Cohesion: 0.47
Nodes (3): only(), restore-drill.sh script, stop()

### Community 40 - "backup.sh"
Cohesion: 0.70
Nodes (3): fail(), say(), backup.sh script

### Community 42 - "Deliverable 4: Accounting and concurrency analysis"
Cohesion: 0.12
Nodes (16): 10. Emergency payments (O9, U1, U5, IC2–IC6, IC11), 11. Company activation and setup (CA4, CA1; built in Phase 1), 1. Debit timing (installment level, every payment method), 2. Internal transfer: atomic debit and credit, 3. Incoming in transit (destination side), 4. Idempotency and duplicates, 5. Concurrent executions, 6. Partial execution and remaining balances (+8 more)

### Community 43 - "helpers.ts"
Cohesion: 0.09
Nodes (49): g, Tx, stopReason(), accountDetail(), accountList(), treasuryOverview(), NUM, ASKU (+41 more)

### Community 48 - "Deliverable 5: Test plan"
Cohesion: 0.09
Nodes (22): 10. Telebirr execution and voucher, 11. Company activation, 12. Destination changes during in-progress requests, 13. Migration and backfill safety, 13a. Clean-start baseline (T5), 14. Documents and layout (D1, D2, D4, D5), 15. Release acceptance checklist, 1. Payment routes (every layer) (+14 more)

### Community 49 - "20261107000000_phase3_weekly_treasury/migration.sql"
Cohesion: 0.05
Nodes (47): account_balance_history(), bank_balance_history, bank_balance_history_account_id_updated_at_idx, bank_balance_history_no_change, bank_balance_history_no_truncate, update_bank_balance(), account_balance_history(), account_week_status() (+39 more)

### Community 50 - "Deliverable 6: Finance decision note — X5 and X6"
Cohesion: 0.12
Nodes (15): 1. Document purpose and status, 2. Background and relevant approved rules, 3. X5 — decision question, 4. X5 — alternatives and consequences, 5. X6 — decision question, 6. X6 — alternatives and consequences, 7. Controls that remain mandatory, 8. Finance decision record (+7 more)

### Community 51 - "suppliers"
Cohesion: 0.13
Nodes (18): app_one_time_reveal_company(), one_time_account_state(), one_time_payee_revise(), one_time_payees, one_time_payees_company_idx, one_time_payees_no_delete, one_time_payees_no_truncate, one_time_payees_no_update (+10 more)

### Community 52 - "company-repair.test.ts"
Cohesion: 0.09
Nodes (23): activated(), active(), auditOf(), blocked(), commit(), day(), deactivated(), env (+15 more)

### Community 53 - "auth.ts"
Cohesion: 0.16
Nodes (30): Security(), back(), changePasswordAction(), disableMfaAction(), enableMfaAction(), loginAction(), logoutAction(), startMfaAction() (+22 more)

### Community 54 - "setupDb"
Cohesion: 0.10
Nodes (25): bankAccount(), env, newCompany(), newPerson(), ready(), Redirected, state(), ACTIVATE (+17 more)

### Community 55 - "Consolidated Finance Decision Register"
Cohesion: 0.12
Nodes (16): 10. Implementation priorities, 11. Approval-status rules, 12. Decision status and open points, 12a. Company activation (ABIG-PMS Phase 1), 13. Record history, 1. Payment-letter decisions, 2. Accounting decisions, 3. X5 — Reservation restoration after payment reversal (+8 more)

### Community 58 - "phase1-closure.test.ts"
Cohesion: 0.11
Nodes (20): active(), auditOf(), commit(), companyWith(), env, failed(), isOn(), make() (+12 more)

### Community 59 - "ABIG-PMS Phase 1: closure report"
Cohesion: 0.11
Nodes (17): 1. Result, 2. The issues, 3. Files and database objects of this task, 4. Commands and results, 5. Security and authorization, 6. Database integrity, 7. Remaining risks and observations (not changed), 8. Prerequisites for production (+9 more)

### Community 61 - "reports/page.tsx"
Cohesion: 0.10
Nodes (38): Phase 7 — Internal transfers and reporting separation, exact(), GET(), money(), shown(), amount2(), reconciliationWeek(), AGE_BUCKETS (+30 more)

### Community 62 - "9. Reversal, replacement and external recovery (N3, C3–C6)"
Cohesion: 0.13
Nodes (15): 7. Shared accounts and reports, 9. Reversal, replacement and external recovery (N3, C3–C6), Balance checks and reconciliation, Example D2 — not recoverable, then reopened (O6), Example D3 — fully recovered outcome reopened (U8), Example D4 — recovery from a shared-account payment (U9), Example D — bank transfer processed, reversed, partly recovered, replaced, Example E — cheque cancelled before it was cashed (+7 more)

### Community 63 - "[format]/route.ts"
Cohesion: 0.11
Nodes (26): Phase 3 — Telebirr reference and voucher, exceljs@^4.4.0, GET(), TYPES, logoBytes(), cellAmount(), cents(), destination() (+18 more)

### Community 64 - "mobile-nav.tsx"
Cohesion: 0.24
Nodes (13): Brand(), MobileNav(), ICONS, SidebarNav(), Sidebar(), Sheet(), SheetContent(), SheetDescription() (+5 more)

### Community 65 - "treasury.ts"
Cohesion: 0.27
Nodes (12): translate(), addReconciliationLine(), lockWeek(), matchPayment(), recordExecution(), recordFigure(), removeReconciliationLine(), returnReconciliation() (+4 more)

### Community 66 - "page-loading.test.ts"
Cohesion: 0.18
Nodes (6): dynamic, metadata, RootLayout(), BrandSplash(), frame, loc

### Community 68 - "mail-settings.ts"
Cohesion: 0.13
Nodes (18): nodemailer@^10.1.1, EMAIL_SECURITY, EmailSecurity, EmailSettingsInput, EmailSettingsRow, Mail, mailError(), MailSource (+10 more)

### Community 69 - "requests.ts"
Cohesion: 0.09
Nodes (26): GET(), denyApi(), ACTION_LABEL, AdjustmentRow, AGE_OPTIONS, ApprovalRow, FIELD_LABEL, FileRow (+18 more)

### Community 70 - "company-setup-integrity.test.ts"
Cohesion: 0.15
Nodes (18): activated(), active(), added(), commit(), deactivated(), env, failed(), once() (+10 more)

### Community 71 - "admin_update_user_identity"
Cohesion: 0.29
Nodes (5): admin_clear_email_settings(), admin_email_transport(), admin_record_email_test(), email_settings, worker_email_settings()

### Community 72 - "requests/[id]/page.tsx"
Cohesion: 0.12
Nodes (23): DemoConfirm(), DemoControls(), COLUMNS, Gallery(), PAYMENTS, Section(), SWATCHES, badgeVariants (+15 more)

### Community 73 - "Removing the old treasury engine"
Cohesion: 0.33
Nodes (5): Deployment approach: a fresh installation, Installing on the new server, Removing the old treasury engine, Safety checks in the migration, What the migration removes

### Community 74 - "tax.ts"
Cohesion: 0.18
Nodes (28): amountFields(), AdjustForm(), AdjustFormProps, AdjustTax, AmountEntry(), AmountEntryInitial, InstallmentInitial, row() (+20 more)

### Community 75 - "company-onboarding.e2e.ts"
Cohesion: 0.05
Nodes (42): 0. Migration targets (M3), 10. Template approval state, 11. Internal transfers, ledger and reconciliation, 12. Review list produced by the rehearsal, 1. `destination_type` on payment requests, 2. Recurring payment templates, 3. Destination rows, 4. Destination verification status (maker-checker removal) (+34 more)

### Community 76 - "overview/page.tsx"
Cohesion: 0.16
Nodes (30): LIMITED, Reconciliation(), CorrectStatement(), ReviewDecision(), SendForReview(), Column(), count(), DifferenceCard() (+22 more)

### Community 77 - "rows"
Cohesion: 0.05
Nodes (50): activity(), audits(), reveal(), account(), attempt(), history(), outbox(), state() (+42 more)

### Community 78 - "admin.ts"
Cohesion: 0.10
Nodes (31): Card(), Person(), RoleChoices(), AdminChange, AdminEmailSettings, AdminGrant, AdminMembership, AdminPermission (+23 more)

### Community 79 - "request-tax.test.ts"
Cohesion: 0.22
Nodes (9): key(), account(), draft(), integrity(), setThreshold(), STD(), tax(), TaxOpts (+1 more)

### Community 80 - "Button"
Cohesion: 0.11
Nodes (44): Activity(), AddAction(), Admin(), Companies(), Email(), Field(), Panel(), People() (+36 more)

### Community 81 - "scripts"
Cohesion: 0.15
Nodes (12): description, name, private, scripts, build, dev, install:app, migrate (+4 more)

### Community 82 - "20261118000000_payment_request_tax/migration.sql"
Cohesion: 0.08
Nodes (22): admin_update_company(), assert_submittable(), admin_vat_rate_add(), admin_vat_rate_set_active(), admin_vat_rate_set_default(), admin_vat_rate_update(), admin_withholding_update(), assert_submittable() (+14 more)

### Community 84 - "requests/[id]/page.tsx"
Cohesion: 0.09
Nodes (57): Password(), Approvals(), COLUMNS, Fact(), ReviewPanel(), GET(), notFound(), Login() (+49 more)

### Community 85 - "company-logos.test.ts"
Cohesion: 0.05
Nodes (40): c, dir, files, bad, c, keys, MAGIC, env (+32 more)

### Community 86 - "Deliverable 2: Technical implementation plan"
Cohesion: 0.14
Nodes (14): 0. Decisions and remaining dependencies, 0a. Implementation gate: GO/NO-GO (T5), 10. Implementation readiness assessment, 1. Phase order, 1a. System Administrator authority (SA), applies to every phase, 1b. Delivery priority and first usable release, 9. Risks and open design questions, Deliverable 2: Technical implementation plan (+6 more)

### Community 87 - "form.tsx"
Cohesion: 0.18
Nodes (14): NewRequestForm(), Step(), ScheduleField(), SearchableSelect(), SearchableSelectProps, METHODS_FOR_KIND, FormAccount, FormCompany (+6 more)

### Community 88 - "loading-states.test.ts"
Cohesion: 0.18
Nodes (12): useSubmitGuard(), DownloadResult, MESSAGES, browserTimers, claimSubmission(), createSubmitLock(), lockFor(), locks (+4 more)

### Community 89 - "app-shell.tsx"
Cohesion: 0.20
Nodes (13): switchUser(), ShellProps, CompanySwitcher(), SwitcherSelect(), DevBanner(), Header(), label(), TableLabels() (+5 more)

### Community 92 - "recurring/page.tsx"
Cohesion: 0.25
Nodes (13): Amount(), COLUMNS, Line(), Recurring(), STATUS_VARIANT, Template, TemplateForm(), TemplatePanel() (+5 more)

### Community 93 - "signed-in-frame.tsx"
Cohesion: 0.15
Nodes (16): AppShell(), accessLines(), SignedInFrame(), Module, navFor(), ROLE_LABEL(), devUsers(), getMe() (+8 more)

### Community 95 - "prisma-schema.test.ts"
Cohesion: 0.19
Nodes (7): block(), col(), colOf(), Field, Model, SCHEMA, unsupported()

### Community 96 - "nav-progress.ts"
Cohesion: 0.15
Nodes (15): NavigationProgress(), Progress(), ProgressBar(), AnchorLike, ClickLike, createProgress(), FormLike, isNavigatingSubmit() (+7 more)

### Community 97 - "page-loading.tsx"
Cohesion: 0.28
Nodes (9): Loading(), Loading(), Loading(), Loading(), Loading(), Bone(), HeaderBones(), PageSkeleton() (+1 more)

### Community 98 - "notification-text.ts"
Cohesion: 0.31
Nodes (8): NOTES, notificationLink(), notificationTitle(), OutboxEvent, SUBJECTS, BELL_LIMIT, BellItem, loadBell()

### Community 99 - "Migration and recovery procedure"
Cohesion: 0.18
Nodes (9): 1. Before: the backup, 2. Migrate and verify, 3. If a migration fails, 4. Decision points, 5. Restore, 6. After a restore, 7. The approved list of known gaps, Migration and recovery procedure (+1 more)

### Community 100 - "users"
Cohesion: 0.05
Nodes (64): app_member_companies(), company_memberships, users, company_role_users(), account_owner_company(), app_can_snapshot(), app_member_companies(), app_permitted_companies() (+56 more)

### Community 101 - "account-numbers.ts"
Cohesion: 0.43
Nodes (6): revealAccountNumber(), RevealResult, isNumberKind(), NumberKind, REVEAL, revealNumber()

### Community 102 - "theme.test.ts"
Cohesion: 0.28
Nodes (7): channel(), contrast(), css, luminance(), SHAPES, TEXT, themes

### Community 103 - "Sample payment letters for Finance review"
Cohesion: 0.29
Nodes (7): Amount in words: changed on instruction, to be confirmed against R1, Assumptions, Changing the samples, Company-specific points to confirm, Files, Review items: Finance decides or supplies in the sample-letter acceptance, Sample payment letters for Finance review

### Community 104 - "crypto.ts"
Cohesion: 0.14
Nodes (27): startTotp(), base32(), blindIndex(), COMMON, decryptMailSecret(), decryptSecret(), decryptWith(), encryptMailSecret() (+19 more)

### Community 105 - "csv.ts"
Cohesion: 0.70
Nodes (3): cell(), toCsv(), addisIso()

### Community 106 - "notification-bell.tsx"
Cohesion: 0.36
Nodes (13): NotificationBell(), OpenButton, THEME_KEY, ThemeMenuItem(), initials(), UserMenu(), DropdownMenu(), DropdownMenuContent() (+5 more)

### Community 107 - "outbox.ts"
Cohesion: 0.50
Nodes (4): every(), log(), pool, send

### Community 108 - "20261109000800_more_notifications/migration.sql"
Cohesion: 0.19
Nodes (12): account_access_notify, enqueue_missing_openings(), notify_account_access(), notify_person_details_pending(), notify_supplier_details_pending(), notify_user_account(), person_payment_details_notify, public.lock_week() (+4 more)

## Knowledge Gaps
- **19 isolated node(s):** `RFC-6238`, `/api/health`, `Money integrity check (ops/verify-integrity.sql)`, `Migration runner (ops/migrate.mjs)`, `Local test copy setup` (+14 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 806 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **23 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `setupDb()` connect `helpers.ts` to `actAs`, `company-setup-integrity.test.ts`, `tax.ts`, `company-onboarding.e2e.ts`, `rows`, `payees.test.ts`, `request-tax.test.ts`, `Deliverable 5: Test plan`, `access-withdrawal-race.test.ts`, `reports/page.tsx`, `company-repair.test.ts`, `company-logos.test.ts`, `setupDb`, `integritySql`, `phase1-closure.test.ts`, `test-db.mjs`, `email-settings.test.ts`, `prisma-schema.test.ts`?**
  _High betweenness centrality (0.051) - this node is a cross-community bridge._
- **What connects `RFC-6238`, `/api/health`, `Money integrity check (ops/verify-integrity.sql)` to the rest of the system?**
  _19 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `company-logo.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.0653061224489796 - nodes in this community are weakly interconnected._
- **Why does `pg` connect `helpers.ts` to `actAs`, `devDependencies`, `payees.test.ts`, `access-withdrawal-race.test.ts`, `integritySql`, `test-db.mjs`, `dependencies`, `email-settings.test.ts`, `format.ts`, `company-repair.test.ts`, `auth.ts`, `setupDb`, `phase1-closure.test.ts`, `reports/page.tsx`, `company-setup-integrity.test.ts`, `tax.ts`, `company-onboarding.e2e.ts`, `rows`, `request-tax.test.ts`, `requests/[id]/page.tsx`, `company-logos.test.ts`, `prisma-schema.test.ts`, `outbox.ts`?**
  _High betweenness centrality (0.050) - this node is a cross-community bridge._
- **Should `20261012000000_foundation/migration.sql` be split into smaller, more focused modules?**
  _Cohesion score 0.09090909090909091 - nodes in this community are weakly interconnected._
- **Why does `Deliverable 5: Test plan` connect `Deliverable 5: Test plan` to `helpers.ts`, `07-finance-decision-register.md`?**
  _High betweenness centrality (0.047) - this node is a cross-community bridge._
- **Should `payees/page.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.10241545893719807 - nodes in this community are weakly interconnected._