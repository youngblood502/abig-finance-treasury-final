# Graph Report - abig-finance-treasury  (2026-12-02)

## Corpus Check
- 388 files · ~581,967 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 18 file(s) not represented in the graph (top: (none) 7, .example 3, .css 3)

## Summary
- 4027 nodes · 12845 edges · 159 communities (130 shown, 29 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 269 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `ee12d5e1`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- generate.mjs
- 20261124000000_company_activation_corrections/migration.sql
- setup-dev.mjs
- suppliers/page.tsx
- actions.ts
- recovery-rehearsal.test.ts
- 20261126000000_transfer_letters/migration.sql
- payment_requests
- Button
- devDependencies
- app/page.tsx
- payment_installments
- notification_outbox
- TypeScript Compiler Config
- S_HAWASSA
- NPM Scripts
- actAs
- Compose Database Service
- transfer-letters.test.ts
- Compose Migrate Service
- loading-states.test.ts
- gallery/page.tsx
- supplier_bank_details
- Compose Service Topology
- destination-defects.test.ts
- components.json
- Deliverable 1: Final business requirements
- preview-dev.mjs
- dependencies
- destinations.test.ts
- Compose Proxy Service
- App Environment Variables
- Compose Volumes
- Compose Build Targets
- admin-actions.ts
- format.ts
- restore-drill.sh
- Graphify Skill References
- Transactional notifications worker
- backup.sh
- Deliverable 4: Accounting and concurrency analysis
- helpers.ts
- ABIG Brand Logo
- Supplier Bank Versioning
- Deliverable 5: Test plan
- 20261107000000_phase3_weekly_treasury/migration.sql
- Deliverable 6: Finance decision note — X5 and X6
- roles
- branding
- test-db.mjs
- format.ts
- Consolidated Finance Decision Register
- postcss.config.mjs
- requests.ts
- Development Setup Guide
- currentUserId
- 9. Reversal, replacement and external recovery (N3, C3–C6)
- charts.tsx
- backup-restore.test.ts
- integritySql
- access-withdrawal-race.test.ts
- mail-settings.ts
- options
- 20261027000000_treasury_refactor/migration.sql
- admin_update_user_identity
- tax.ts
- environment
- ethiopian.ts
- destinations.e2e.ts
- overview/page.tsx
- rows
- company-logo.ts
- company-onboarding.e2e.ts
- admin/page.tsx
- scripts
- company-setup-integrity.test.ts
- cn
- Production Guide: Installing, Running and Updating
- install-server.sh
- Manual paper emergency procedure (release of 26 November 2026)
- status-tracker.tsx
- requests/[id]/edit/page.tsx
- company_memberships
- Sample payment letters for Finance review
- backup
- recurring/page.tsx
- 07-finance-decision-register.md
- prisma-schema.test.ts
- app-shell.tsx
- account-activation.test.ts
- recurring_payment_templates
- Migration and recovery procedure
- 20261118000000_payment_request_tax/migration.sql
- one_time_payees
- weekly-treasury.test.ts
- Deliverable 2: Technical implementation plan
- destinations.ts
- healthcheck
- WorkflowError
- .screenshot
- Deliverable 3: Data migration and compatibility plan
- backup-run.sh
- Testing guide
- health/route.ts
- prisma@^6.0.0
- company-setup-integrity.test.ts
- tw-animate-css@^1.4.0
- destination-search.test.ts
- @types/smtp-server@^3.5.13
- ref_node_crypto
- page-loading.test.ts
- requests/[id]/page.tsx
- notification-bell.tsx
- migrate.mjs
- Payment Management System (PMS) User Manual
- public.wf_adjust
- transfer-letter.ts
- company_bank_accounts
- page-loading.tsx
- theme.test.ts
- voucher.ts
- 12. Creating payment requests
- 9. People, roles and permissions (System Administrators)
- auth.ts
- 13. Reviewing: verifying and authenticating
- lucide-react
- 11. Company bank accounts and shared access
- seed.sql
- abig-finance/package.json
- 10. Vendors: suppliers, individuals and one-time payees
- 4. Finding your way around
- 8. Companies (System Administrators)
- 17. Weekly treasury: balances and reconciliation
- 3. Signing in and out
- 16. Bank transfer letters
- 1. About this manual
- 6. Roles: who can do what
- 7. The complete payment workflow
- 14. After authentication: paying and recording
- 15. Installments, scheduled requests and recurring payments
- 21. Other administration settings
- SHOTLIST.md
- one-time-destinations.test.ts
- next.config.ts

## God Nodes (most connected - your core abstractions)
1. `rows()` - 241 edges
2. `payment_requests` - 187 edges
3. `actAs()` - 155 edges
4. `withUser()` - 128 edges
5. `fn()` - 114 edges
6. `users` - 114 edges
7. `company_bank_accounts` - 113 edges
8. `Button()` - 110 edges
9. `pg` - 95 edges
10. `vitest` - 95 edges

## Surprising Connections (you probably didn't know these)
- `Phase 6 — Templates, numbering and bank transfer letters` --references--> `sha256()`  [INFERRED]
  abig-finance/docs/payments-letters/02-implementation-plan.md → abig-finance/src/lib/crypto.ts
- `Phase 5 — Amharic toolkit` --references--> `parseCents()`  [INFERRED]
  abig-finance/docs/payments-letters/02-implementation-plan.md → abig-finance/src/lib/tax.ts
- `Phase 6a — Emergency payments (O9, U1, U5, IC2–IC6, IC11)` --references--> `amount()`  [INFERRED]
  abig-finance/docs/payments-letters/02-implementation-plan.md → abig-finance/tests/e2e/destinations.e2e.ts
- `Phase 2 — Destination model, visibility and destination maker-checker removal` --references--> `personDetail()`  [INFERRED]
  abig-finance/docs/payments-letters/02-implementation-plan.md → abig-finance/src/lib/admin.ts
- `graphify skill (root .claude)` --semantically_similar_to--> `graphify skill (abig-finance .claude)`  [INFERRED] [semantically similar]
  .claude/CLAUDE.md → abig-finance/.claude/CLAUDE.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Three-step approval flow** — abig_finance_readme_role_accountant, abig_finance_readme_role_finance_manager, abig_finance_readme_role_owner, abig_finance_readme_funds_reservation, abig_finance_readme_authenticate_debit [EXTRACTED 1.00]

## Communities (159 total, 29 thin omitted)

### Community 0 - "generate.mjs"
Cohesion: 0.15
Nodes (19): app, draw(), ETH, ETH_BOLD, fontOf(), here, isEth(), letter() (+11 more)

### Community 1 - "20261124000000_company_activation_corrections/migration.sql"
Cohesion: 0.09
Nodes (27): account_access_owner_setup, account_access_owner_setup_kept, account_owner_setup_guard(), admin_activate_company(), assert_company_takes_people(), company_bank_accounts_setup, company_bank_accounts_setup_guard(), company_bank_accounts_setup_kept (+19 more)

### Community 2 - "setup-dev.mjs"
Cohesion: 0.10
Nodes (14): admin, args, ask(), askHidden(), c, d, dbName, ENV (+6 more)

### Community 3 - "suppliers/page.tsx"
Cohesion: 0.13
Nodes (41): COLUMNS, Line(), Payees(), PersonPanel(), COLUMNS, Company, NameField(), PhoneField() (+33 more)

### Community 4 - "actions.ts"
Cohesion: 0.05
Nodes (123): 10. Notifications and the worker, 11. Files, PDFs and exports, 12. Database migrations, 13. Testing, 14. Conventions, 15. Security notes, 16. Common tasks, step by step, 17. Releasing a change (+115 more)

### Community 5 - "recovery-rehearsal.test.ts"
Cohesion: 0.13
Nodes (21): open(), urlFor(), authClient(), ACCOUNT_COLUMNS, ACCOUNT_TABLES, backup(), contents(), DESTINATION_COLUMNS (+13 more)

### Community 6 - "20261126000000_transfer_letters/migration.sql"
Cohesion: 0.05
Nodes (63): companies, admin_company_setup(), admin_create_company(), companies_activation, companies_activation_guard(), company_activation_failures(), payment_request_active_company_guard(), payment_requests_active_company (+55 more)

### Community 7 - "payment_requests"
Cohesion: 0.03
Nodes (64): app_can_edit_draft(), app_can_see_request(), attachment_guard(), attachments, attachments_append_only, attachments_guard, attachments_no_truncate, attachments_request_idx (+56 more)

### Community 8 - "Button"
Cohesion: 0.11
Nodes (38): DemoConfirm(), DemoControls(), OPTIONS, Fact(), PrintVoucher(), AccountPanel(), canDo(), Line() (+30 more)

### Community 9 - "devDependencies"
Cohesion: 0.09
Nodes (22): devDependencies, esbuild@^0.24.0, @fontsource-variable/figtree@^5.3.0, smtp-server@^3.19.22, tsx@^4.19.0, @types/nodemailer@^8.0.2, @types/pdfkit@^0.13.9, @types/pg@^8.11.0 (+14 more)

### Community 10 - "app/page.tsx"
Cohesion: 0.10
Nodes (43): Dashboard(), ListCard(), Panel(), QUEUE_COLUMNS, queueTable(), Section(), KpiCard(), accountInCompany() (+35 more)

### Community 11 - "payment_installments"
Cohesion: 0.04
Nodes (75): payment_installments, access_revoked_release(), account_access_release, account_use_approvals, account_use_one_active, app_can_see_funding(), approvals_no_delete, assert_account_use() (+67 more)

### Community 12 - "notification_outbox"
Cohesion: 0.04
Nodes (50): adjustment_history, adjustment_history_append_only, adjustment_history_no_truncate, adjustment_history_request_idx, app_actionable_requests(), app_can_edit_draft(), approval_events, approval_events_append_only (+42 more)

### Community 13 - "TypeScript Compiler Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 14 - "S_HAWASSA"
Cohesion: 0.05
Nodes (31): EmailSettingsRow, compose(), NOTES, notificationLink(), notificationTitle(), OutboxEvent, SUBJECTS, BELL_LIMIT (+23 more)

### Community 15 - "NPM Scripts"
Cohesion: 0.09
Nodes (23): scripts, bootstrap:admin, build, build:isolated, build:worker, check:integrity, db:demo, db:seed (+15 more)

### Community 16 - "actAs"
Cohesion: 0.05
Nodes (78): protectAccountNumber(), REVEAL, release(), addP(), addS(), args(), change(), correct() (+70 more)

### Community 17 - "Compose Database Service"
Cohesion: 0.25
Nodes (8): environment, image, logging, restart, volumes, POSTGRES_DB, POSTGRES_PASSWORD, db

### Community 18 - "transfer-letters.test.ts"
Cohesion: 0.09
Nodes (15): voucherXlsx(), XlsxOptions, ABIG, call(), current(), env, LOGO, Redirected (+7 more)

### Community 19 - "Compose Migrate Service"
Cohesion: 0.25
Nodes (8): depends_on, condition, db, command, depends_on, logging, restart, migrate

### Community 20 - "loading-states.test.ts"
Cohesion: 0.13
Nodes (15): ExportButton(), useSubmitGuard(), DownloadResult, fetchCsv(), MESSAGES, browserTimers, claimSubmission(), createSubmitLock() (+7 more)

### Community 21 - "gallery/page.tsx"
Cohesion: 0.11
Nodes (29): COLUMNS, Gallery(), PAYMENTS, ROWS, Section(), SWATCHES, TabLinks(), TreasuryTabs() (+21 more)

### Community 22 - "supplier_bank_details"
Cohesion: 0.02
Nodes (149): supplier_bank_details, suppliers, banks, register_bank_account(), app_person_active_for(), assert_method_fits_account(), assert_submittable(), company_bank_accounts_wallet_phone (+141 more)

### Community 23 - "Compose Service Topology"
Cohesion: 0.29
Nodes (7): depends_on, migrate, condition, worker, depends_on, logging, restart

### Community 24 - "destination-defects.test.ts"
Cohesion: 0.10
Nodes (27): addP(), addS(), ALL, args(), back(), balance(), change(), correct() (+19 more)

### Community 25 - "components.json"
Cohesion: 0.11
Nodes (17): aliases, components, hooks, lib, ui, utils, iconLibrary, rsc (+9 more)

### Community 26 - "Deliverable 1: Final business requirements"
Cohesion: 0.09
Nodes (23): 10. Letter wording and templates (Approved), 11. Letter date and numbering (Approved), 12. Company onboarding and activation (Approved), 12a. System Administrator authority (SA, Approved), 12b. Current roles (H1, approved 2026-11-22), 13. Existing Telebirr references (Approved), 14. Decision register, 15. Implementation gate and remaining items before production (+15 more)

### Community 27 - "preview-dev.mjs"
Cohesion: 0.13
Nodes (30): fail(), onDb(), PREVIEW_DB, PREVIEW_FILE, provenAdminUrl(), readEnvFile(), ROLE_LOGINS, root (+22 more)

### Community 28 - "dependencies"
Cohesion: 0.08
Nodes (26): dependencies, class-variance-authority@^0.7.1, clsx@^2.1.1, exceljs@^4.4.0, @fontsource/noto-serif-ethiopic@5.3.0, lucide-react@^1.69.0, next@^15.5.29, nodemailer@^10.6.3 (+18 more)

### Community 29 - "destinations.test.ts"
Cohesion: 0.06
Nodes (30): blindIndex(), normalizeIdNumber(), protectIdNumber(), count(), env, Fields, Redirected, saved() (+22 more)

### Community 30 - "Compose Proxy Service"
Cohesion: 0.18
Nodes (11): condition, app, APP_DOMAIN, TLS_MODE, depends_on, environment, image, ports (+3 more)

### Community 31 - "App Environment Variables"
Cohesion: 0.17
Nodes (16): environment, APP_ENCRYPTION_KEY, APP_URL, AUTH_DATABASE_URL, BRAND_APP_NAME, BRAND_LOGO_FILE, BRAND_ORG_ABBREVIATION, BRAND_ORG_NAME (+8 more)

### Community 32 - "Compose Volumes"
Cohesion: 0.29
Nodes (6): name, services, volumes, caddydata, dbdata, storage

### Community 33 - "Compose Build Targets"
Cohesion: 0.60
Nodes (5): build, context, target, build, build

### Community 34 - "admin-actions.ts"
Cohesion: 0.14
Nodes (51): Phase 1 — Company onboarding and activation, activateCompany(), addGroupGrant(), addVatRate(), admin(), audit(), clearEmailSettings(), createCompany() (+43 more)

### Community 35 - "format.ts"
Cohesion: 0.05
Nodes (62): Card(), PaymentLine(), TreasuryAccount(), ACCOUNTS, SCHEDULE, Treasury(), CommitmentList(), commitmentSummary() (+54 more)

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
Cohesion: 0.06
Nodes (78): MY_COMPANIES_SQL, g, Tx, accountsOf(), history(), PersonAccountEvent, personList(), SupplierDetailEvent (+70 more)

### Community 48 - "Deliverable 5: Test plan"
Cohesion: 0.09
Nodes (23): 10. Telebirr execution and voucher, 11. Company activation, 11a. Project decisions on the destination model (DM1–DM14), 12. Destination changes during in-progress requests, 13. Migration and backfill safety, 13a. Clean-start baseline (T5), 14. Documents and layout (D1, D2, D4, D5), 15. Release acceptance checklist (+15 more)

### Community 49 - "20261107000000_phase3_weekly_treasury/migration.sql"
Cohesion: 0.04
Nodes (60): account_balance_history(), bank_balance_history, bank_balance_history_account_id_updated_at_idx, bank_balance_history_no_change, bank_balance_history_no_truncate, update_bank_balance(), account_balance_history(), account_week_status() (+52 more)

### Community 50 - "Deliverable 6: Finance decision note — X5 and X6"
Cohesion: 0.13
Nodes (15): 1. Document purpose and status, 2. Background and relevant approved rules, 3. X5 — decision question, 4. X5 — alternatives and consequences, 5. X6 — decision question, 6. X6 — alternatives and consequences, 7. Controls that remain mandatory, 8. Finance decision record (+7 more)

### Community 51 - "roles"
Cohesion: 0.22
Nodes (17): app_permitted_companies(), permissions, role_permissions, roles, app_member_companies(), app_member_permitted_companies(), app_permitted_companies(), company_directory() (+9 more)

### Community 52 - "branding"
Cohesion: 0.16
Nodes (18): dynamic, generateMetadata(), RootLayout(), Login(), Brand(), BrandSplash(), RailTooltips(), Sidebar() (+10 more)

### Community 53 - "test-db.mjs"
Cohesion: 0.24
Nodes (24): APP_DIR, checkBinaries(), checkDataDir(), commands, DATA_DIR, dataDirEmpty(), ENV_FILE, exe() (+16 more)

### Community 54 - "format.ts"
Cohesion: 0.12
Nodes (53): Phase 7 — Internal transfers and reporting separation, GET(), money(), shown(), Audit(), Cash(), Download(), FilterBar() (+45 more)

### Community 55 - "Consolidated Finance Decision Register"
Cohesion: 0.12
Nodes (17): 10. Implementation priorities, 11. Approval-status rules, 12. Decision status and open points, 12a. Company activation (ABIG-PMS Phase 1), 12b. Destination model (ABIG-PMS Phase 2), 13. Record history, 1. Payment-letter decisions, 2. Accounting decisions (+9 more)

### Community 58 - "requests.ts"
Cohesion: 0.07
Nodes (31): EditPayee, NumberState, BankAccountRow, DestinationOption, labelSql(), oneTimeMobileSql(), PersonRow, PersonVersion (+23 more)

### Community 59 - "Development Setup Guide"
Cohesion: 0.09
Nodes (22): 10.1 Connecting, 10.2 Seeing the data as a particular person (row-level security), 10.3 Resetting and reloading, 10.4 Developing a migration, 10.5 The test server's databases, 10.6 Data rules for developers, 10. Working with the development database, 11. Troubleshooting (+14 more)

### Community 61 - "currentUserId"
Cohesion: 0.07
Nodes (74): 5. Repository layout, Built-in sign-in, Password(), Security(), Accounts(), COLUMNS, FILTERS, setCompany() (+66 more)

### Community 62 - "9. Reversal, replacement and external recovery (N3, C3–C6)"
Cohesion: 0.13
Nodes (15): 7. Shared accounts and reports, 9. Reversal, replacement and external recovery (N3, C3–C6), Balance checks and reconciliation, Example D2 — not recoverable, then reopened (O6), Example D3 — fully recovered outcome reopened (U8), Example D4 — recovery from a shared-account payment (U9), Example D — bank transfer processed, reversed, partly recovered, replaced, Example E — cheque cancelled before it was cashed (+7 more)

### Community 63 - "charts.tsx"
Cohesion: 0.23
Nodes (20): ACTIVITY_LEGEND, BarRow(), CASH_LEGEND, CashPositionChart(), ChartCard(), COMPANY_LEGEND, CompanyCashChart(), FigureTable() (+12 more)

### Community 64 - "backup-restore.test.ts"
Cohesion: 0.23
Nodes (13): backup(), backupWith(), cover(), drill(), file(), GAPS, key(), list() (+5 more)

### Community 65 - "integritySql"
Cohesion: 0.06
Nodes (28): integrity(), integrity(), integritySql(), key(), integrity(), integrity(), event(), exists() (+20 more)

### Community 66 - "access-withdrawal-race.test.ts"
Cohesion: 0.25
Nodes (12): attempt(), connect(), draft(), granted(), held(), must(), noStranded(), raced() (+4 more)

### Community 68 - "mail-settings.ts"
Cohesion: 0.11
Nodes (20): EMAIL_SECURITY, EmailSecurity, EmailSettingsInput, Mail, mailError(), MailSource, Options, ResolvedMail (+12 more)

### Community 69 - "options"
Cohesion: 0.21
Nodes (12): logging, restart, volumes, logging, driver, options, max-file, max-size (+4 more)

### Community 70 - "20261027000000_treasury_refactor/migration.sql"
Cohesion: 0.13
Nodes (9): account_owner_company(), app_can_snapshot(), app_related_companies(), membership_roles_limit, membership_roles_limit_guard(), payment_request_account_guard(), payment_requests_debit_account_guard, roles_limit_change (+1 more)

### Community 71 - "admin_update_user_identity"
Cohesion: 0.29
Nodes (5): admin_clear_email_settings(), admin_email_transport(), admin_record_email_test(), email_settings, worker_email_settings()

### Community 72 - "tax.ts"
Cohesion: 0.16
Nodes (30): amountFields(), exact(), AdjustForm(), AdjustFormProps, AdjustTax, AmountEntry(), AmountEntryInitial, InstallmentInitial (+22 more)

### Community 73 - "environment"
Cohesion: 0.20
Nodes (10): environment, ADMIN_DATABASE_URL, APP_DB_PASSWORD, AUTH_DB_PASSWORD, BACKUP_DIR, BACKUP_KEEP_DAYS, MIGRATION_DATABASE_URL, STORAGE_DIR (+2 more)

### Community 74 - "ethiopian.ts"
Cohesion: 0.10
Nodes (36): saveLetterWording(), HistoryRow, StandardWording(), STATUS, below1000(), div(), EthiopianDate, gregorianToJdn() (+28 more)

### Community 75 - "destinations.e2e.ts"
Cohesion: 0.16
Nodes (18): signIn(), Page, pause(), firstSignIn(), signIn(), amount(), current(), enterCode() (+10 more)

### Community 76 - "overview/page.tsx"
Cohesion: 0.10
Nodes (45): cells(), COLUMNS, Partial(), WeekOverview(), LIMITED, Reconciliation(), SendForReview(), Column() (+37 more)

### Community 77 - "rows"
Cohesion: 0.03
Nodes (85): audits(), reveal(), account(), activated(), active(), auditOf(), blocked(), commit() (+77 more)

### Community 78 - "company-logo.ts"
Cohesion: 0.12
Nodes (23): ADAM7, assertPdfkitCanDraw(), bad(), crc32(), CRC_TABLE, CurrentLogo, inspectImage(), isJpeg() (+15 more)

### Community 79 - "company-onboarding.e2e.ts"
Cohesion: 0.08
Nodes (28): buildIsolated(), isolatedNextEnv(), root, standaloneEnvFiles(), dynamic, TYPES, admin(), App (+20 more)

### Community 80 - "admin/page.tsx"
Cohesion: 0.07
Nodes (62): Activity(), AddAction(), Admin(), Companies(), Email(), Field(), Panel(), People() (+54 more)

### Community 81 - "scripts"
Cohesion: 0.15
Nodes (12): description, name, private, scripts, build, dev, install:app, migrate (+4 more)

### Community 82 - "company-setup-integrity.test.ts"
Cohesion: 0.15
Nodes (20): account(), activated(), active(), added(), commit(), deactivated(), env, failed() (+12 more)

### Community 83 - "cn"
Cohesion: 0.17
Nodes (21): MobileNav(), Nav(), NAV_ICONS, SidebarNav(), WithSearch(), Crumb, COLUMNS, DescriptionItem() (+13 more)

### Community 84 - "Production Guide: Installing, Running and Updating"
Cohesion: 0.05
Nodes (41): 10. Troubleshooting, 11. Security checklist, 12. Reference: settings in `.env.production`, 13.10 Using a graphical tool (pgAdmin, DBeaver), 13.2 Rules before touching the database, 13.3 Opening a SQL console, 13.4 Useful read-only queries, 13.5 Health and integrity checks (+33 more)

### Community 85 - "install-server.sh"
Cohesion: 0.33
Nodes (12): ask(), asroot(), dc(), die(), envval(), health(), ok(), say() (+4 more)

### Community 86 - "Manual paper emergency procedure (release of 26 November 2026)"
Cohesion: 0.20
Nodes (9): 1. When it may be used (IC2), 2. Who, 3. What must exist before go-live (readiness, `05` §15 item 11), 4. Steps for one emergency payment, 5. The emergency record (minimum, `01` §6e), 6. After the emergency, 7. Preventing a double payment (no application support in this release), 8. Not covered by this release (+1 more)

### Community 87 - "status-tracker.tsx"
Cohesion: 0.36
Nodes (7): StatusTracker(), ENDED_STATES, STEPS, StepStatus, TrackerStep, trackerSteps(), trackerSummary()

### Community 88 - "requests/[id]/edit/page.tsx"
Cohesion: 0.24
Nodes (12): EditRequest(), NewRequestForm(), Step(), EditDestination(), ScheduleField(), SearchableSelect(), accountPlace(), METHODS_FOR_KIND (+4 more)

### Community 89 - "company_memberships"
Cohesion: 0.23
Nodes (14): company_memberships, app_member_companies(), assert_role_company_limit(), company_role_users(), membership_roles, memberships_reactivate, memberships_reactivate_guard(), roles_limit_change_guard() (+6 more)

### Community 91 - "Sample payment letters for Finance review"
Cohesion: 0.29
Nodes (7): Amount in words: changed on instruction, to be confirmed against R1, Assumptions, Changing the samples, Company-specific points to confirm, Files, Review items: Finance decides or supplies in the sample-letter acceptance, Sample payment letters for Finance review

### Community 92 - "backup"
Cohesion: 0.29
Nodes (7): build, profiles, restart, user, volumes, dockerfile, backup

### Community 93 - "recurring/page.tsx"
Cohesion: 0.25
Nodes (14): Amount(), COLUMNS, Line(), Recurring(), STATUS_VARIANT, Template, TemplateForm(), TemplatePanel() (+6 more)

### Community 95 - "prisma-schema.test.ts"
Cohesion: 0.19
Nodes (7): block(), col(), colOf(), Field, Model, SCHEMA, unsupported()

### Community 96 - "app-shell.tsx"
Cohesion: 0.11
Nodes (27): AppShell(), ShellProps, CompanySwitcher(), SwitcherSelect(), DevBanner(), Header(), ScopeIndicator(), ALL_COMPANIES (+19 more)

### Community 97 - "account-activation.test.ts"
Cohesion: 0.11
Nodes (22): account(), clock(), commitments(), connect(), day(), deactivate(), draftOn(), freshAccount() (+14 more)

### Community 98 - "recurring_payment_templates"
Cohesion: 0.13
Nodes (20): confirm_request_amount(), generate_recurring_requests(), public.assert_submittable(), recurring_assert_usable(), recurring_payment_templates, recurring_template_save(), recurring_template_set_active(), recurring_templates_company_idx (+12 more)

### Community 99 - "Migration and recovery procedure"
Cohesion: 0.18
Nodes (9): 1. Before: the backup, 2. Migrate and verify, 3. If a migration fails, 4. Decision points, 5. Restore, 6. After a restore, 7. The approved list of known gaps, Migration and recovery procedure (+1 more)

### Community 100 - "20261118000000_payment_request_tax/migration.sql"
Cohesion: 0.09
Nodes (27): admin_update_company(), assert_submittable(), admin_vat_rate_add(), admin_vat_rate_set_active(), admin_vat_rate_set_default(), admin_vat_rate_update(), admin_withholding_update(), assert_submittable() (+19 more)

### Community 101 - "one_time_payees"
Cohesion: 0.05
Nodes (44): app_one_time_reveal_company(), assert_submittable(), one_time_account_state(), one_time_payee_revise(), one_time_payees, one_time_payees_company_idx, one_time_payees_no_delete, one_time_payees_no_truncate (+36 more)

### Community 102 - "weekly-treasury.test.ts"
Cohesion: 0.16
Nodes (16): at(), balance(), check(), clockSql(), day(), integrity(), lock(), lockedWeek() (+8 more)

### Community 103 - "Deliverable 2: Technical implementation plan"
Cohesion: 0.12
Nodes (16): 0. Decisions and remaining dependencies, 0a. Implementation gate: GO/NO-GO (T5), 10. Implementation readiness assessment, 1. Phase order, 1a. System Administrator authority (SA), applies to every phase, 1b. Delivery priority and first usable release, 9. Risks and open design questions, Deliverable 2: Technical implementation plan (+8 more)

### Community 104 - "destinations.ts"
Cohesion: 0.15
Nodes (25): chosenDestination(), DestinationSelect(), KINDS, OneTimeFields(), OneTimeInitial, bankOptionSql(), defaultDestination(), defaultOneTime() (+17 more)

### Community 105 - "healthcheck"
Cohesion: 0.43
Nodes (7): healthcheck, interval, retries, start_period, test, timeout, healthcheck

### Community 106 - "WorkflowError"
Cohesion: 0.16
Nodes (14): act(), createLetterTemplate(), deleteLetterTemplate(), generateTransferLetter(), q(), updateLetterTemplate(), finish(), Flash (+6 more)

### Community 107 - ".screenshot"
Cohesion: 0.33
Nodes (5): shot(), shot(), shot(), shot(), shot()

### Community 108 - "Deliverable 3: Data migration and compatibility plan"
Cohesion: 0.11
Nodes (19): 0. Migration targets (M3), 10. Template approval state, 11. Internal transfers, ledger and reconciliation, 12. Review list produced by the rehearsal, 1. `destination_type` on payment requests, 2. Recurring payment templates, 3. Destination rows, 4. Destination verification status (maker-checker removal) (+11 more)

### Community 109 - "backup-run.sh"
Cohesion: 0.67
Nodes (3): BACKUP_MANIFEST_KEY_FILE, failed(), backup-run.sh script

### Community 110 - "Testing guide"
Cohesion: 0.10
Nodes (19): Demo people, Local test copy setup, Testing guide, Things to try to break, UI and UX checklist, Workflow scenarios, ABIG Finance, Authenticate debits the account (+11 more)

### Community 113 - "company-setup-integrity.test.ts"
Cohesion: 0.07
Nodes (31): requestFormOptions(), bankAccount(), env, missing(), newCompany(), newPerson(), ready(), Redirected (+23 more)

### Community 117 - "destination-search.test.ts"
Cohesion: 0.09
Nodes (22): ACCOUNTANTS, as(), AUTHORIZERS, barred(), Book, current(), lineage(), n() (+14 more)

### Community 124 - "ref_node_crypto"
Cohesion: 0.10
Nodes (21): b, c, [email, ...nameParts], name, temp, c, hashPassword(), bad (+13 more)

### Community 126 - "page-loading.test.ts"
Cohesion: 0.12
Nodes (17): NavigationProgress(), Progress(), ProgressBar(), AnchorLike, ClickLike, createProgress(), FormLike, isNavigatingSubmit() (+9 more)

### Community 128 - "requests/[id]/page.tsx"
Cohesion: 0.14
Nodes (22): COLUMNS, Fact(), ReviewPanel(), Card(), DETAILS_NOTE, Fact(), INSTALLMENTS, RequestDetail() (+14 more)

### Community 129 - "notification-bell.tsx"
Cohesion: 0.38
Nodes (12): NotificationBell(), OpenButton, THEME_KEY, ThemeMenuItem(), initials(), UserMenu(), DropdownMenu(), DropdownMenuContent() (+4 more)

### Community 132 - "migrate.mjs"
Cohesion: 0.19
Nodes (10): apply(), c, dir, files, preflight(), refuse(), RELEASE, root (+2 more)

### Community 133 - "Payment Management System (PMS) User Manual"
Cohesion: 0.12
Nodes (15): 18. Reports, 19. Notifications, 20. Audit history, 22. Troubleshooting, 23. Frequently asked questions, 24. What is not available yet, 25. Glossary, 2. What PMS does (+7 more)

### Community 135 - "transfer-letter.ts"
Cohesion: 0.09
Nodes (41): revealAccountNumber(), RevealResult, isNumberKind(), NumberKind, revealNumber(), MAGIC, saveAttachment(), amountFigure() (+33 more)

### Community 136 - "company_bank_accounts"
Cohesion: 0.03
Nodes (100): account_access_account_idx, account_access_guard(), account_access_guard_trg, account_access_no_delete, account_access_no_truncate, account_access_one_active, app_can_manage_access(), app_can_see_account() (+92 more)

### Community 137 - "page-loading.tsx"
Cohesion: 0.28
Nodes (9): Loading(), Loading(), Loading(), Loading(), Loading(), Bone(), HeaderBones(), PageSkeleton() (+1 more)

### Community 138 - "theme.test.ts"
Cohesion: 0.24
Nodes (8): isCurrentPath(), channel(), contrast(), css, luminance(), SHAPES, TEXT, themes

### Community 146 - "voucher.ts"
Cohesion: 0.12
Nodes (23): Phase 3 — Telebirr reference and voucher, GET(), TYPES, logoBytes(), cellAmount(), cents(), destination(), loadVoucher() (+15 more)

### Community 147 - "12. Creating payment requests"
Cohesion: 0.18
Nodes (11): 12.10 Payment vouchers, 12.1 What you need before you start, 12.2 Step 1: Who is paid, 12.3 Step 2: How it is paid, 12.4 Step 3: Amount and tax, 12.5 Step 4: Save, submit or schedule, 12.6 One-time payees, 12.7 Finding and reading requests (+3 more)

### Community 148 - "9. People, roles and permissions (System Administrators)"
Cohesion: 0.20
Nodes (10): 9.1 Adding a person, 9.2 Giving access to a company, 9.3 Removing access to a company, 9.4 Group reporting, 9.5 Changing name or email, 9.6 Sign-in help, 9.7 Deactivating and reactivating a person, 9.8 Administrator rights (+2 more)

### Community 149 - "auth.ts"
Cohesion: 0.10
Nodes (51): back(), changePasswordAction(), disableMfaAction(), enableMfaAction(), loginAction(), logoutAction(), adminResetTotp(), adminSetPassword() (+43 more)

### Community 150 - "13. Reviewing: verifying and authenticating"
Cohesion: 0.22
Nodes (9): 13.1 Your queue, 13.2 Reviewing a request, 13.3 Verifying (Finance Manager), 13.4 Authenticating (Owner), 13.5 Return for correction, 13.6 Reject (Owner only), 13.7 Adjusting during review, 13.8 Common mistakes (+1 more)

### Community 152 - "lucide-react"
Cohesion: 0.39
Nodes (4): PageError(), GlobalError(), NotFound(), StatusPage()

### Community 154 - "11. Company bank accounts and shared access"
Cohesion: 0.25
Nodes (8): 11.1 Reading the Accounts page, 11.2 Registering an account, 11.3 The account panel, 11.4 Sharing an account with another company, 11.5 Account settings, 11.6 Deactivating and reactivating an account, 11.7 Shortfall, 11. Company bank accounts and shared access

### Community 158 - "abig-finance/package.json"
Cohesion: 0.12
Nodes (15): tailwindcss@4.2.4, @tailwindcss/postcss@4.2.4, @types/node@^22.0.0, @types/qrcode@^1.5.6, engines, node, name, overrides (+7 more)

### Community 160 - "10. Vendors: suppliers, individuals and one-time payees"
Cohesion: 0.29
Nodes (7): 10.1 Suppliers, 10.2 Supplier bank accounts, 10.3 Telebirr details, 10.4 Individuals, 10.5 Bank names in Amharic, 10.6 How changes affect requests, 10. Vendors: suppliers, individuals and one-time payees

### Community 161 - "4. Finding your way around"
Cohesion: 0.29
Nodes (7): 4.1 The menu, 4.2 Choosing a company, 4.3 Notifications, 4.4 Lists and tables, 4.5 Messages and confirmations, 4.6 Side panels, 4. Finding your way around

### Community 162 - "8. Companies (System Administrators)"
Cohesion: 0.29
Nodes (7): 8.1 Adding a company, 8.2 Setting up and activating a company, 8.3 Editing company details, 8.4 Logo, 8.5 Letter settings, 8.6 Deactivating and reactivating a company, 8. Companies (System Administrators)

### Community 163 - "17. Weekly treasury: balances and reconciliation"
Cohesion: 0.33
Nodes (6): 17.1 The Weekly treasury page, 17.2 Recording the opening balance (every Monday), 17.3 Balance checks (during the week), 17.4 Preparing the reconciliation (end of the week), 17.5 Reviewing and locking (Finance Manager), 17. Weekly treasury: balances and reconciliation

### Community 164 - "3. Signing in and out"
Cohesion: 0.33
Nodes (6): 3.1 Signing in, 3.2 Staying signed in and signing out, 3.3 Changing your password, 3.4 Setting up two-step verification, 3.5 Light and dark display, 3. Signing in and out

### Community 165 - "16. Bank transfer letters"
Cohesion: 0.40
Nodes (5): 16.1 What must be in place, 16.2 Letter templates, 16.3 Standard wording, 16.4 Previewing and generating a letter, 16. Bank transfer letters

### Community 166 - "1. About this manual"
Cohesion: 0.40
Nodes (5): 1. About this manual, A note about screen names, How to read it, Who it is for, Writing conventions

### Community 167 - "6. Roles: who can do what"
Cohesion: 0.40
Nodes (5): 6.1 The standard roles, 6.2 Rules that always apply, 6.3 Group reporting (read only), 6.4 System Administrators, 6. Roles: who can do what

### Community 168 - "7. The complete payment workflow"
Cohesion: 0.40
Nodes (5): 7.1 The steps, 7.2 Which steps are approvals and which are real payments, 7.3 What can stop a request, 7.4 A full example, 7. The complete payment workflow

### Community 171 - "14. After authentication: paying and recording"
Cohesion: 0.50
Nodes (4): 14.1 Making the payment, 14.2 Recording the cheque number or bank reference, 14.3 Becoming Paid, 14. After authentication: paying and recording

### Community 172 - "15. Installments, scheduled requests and recurring payments"
Cohesion: 0.50
Nodes (4): 15.1 Installments, 15.2 Scheduled requests, 15.3 Recurring payments, 15. Installments, scheduled requests and recurring payments

### Community 173 - "21. Other administration settings"
Cohesion: 0.50
Nodes (4): 21.1 Tax, 21.2 Email, 21.3 System, 21. Other administration settings

### Community 177 - "one-time-destinations.test.ts"
Cohesion: 0.16
Nodes (18): state(), fails(), args(), change(), correct(), enter(), FULL, money() (+10 more)

## Knowledge Gaps
- **20 isolated node(s):** `BACKUP_MANIFEST_KEY_FILE`, `RFC-6238`, `Local test copy setup`, `Built-in sign-in`, `Previous treasury engine (unused)` (+15 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1170 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **29 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `pg` connect `helpers.ts` to `migrate.mjs`, `recovery-rehearsal.test.ts`, `app/page.tsx`, `S_HAWASSA`, `actAs`, `transfer-letters.test.ts`, `auth.ts`, `destination-defects.test.ts`, `preview-dev.mjs`, `dependencies`, `destinations.test.ts`, `abig-finance/package.json`, `format.ts`, `one-time-destinations.test.ts`, `test-db.mjs`, `currentUserId`, `backup-restore.test.ts`, `integritySql`, `access-withdrawal-race.test.ts`, `mail-settings.ts`, `tax.ts`, `ethiopian.ts`, `destinations.e2e.ts`, `overview/page.tsx`, `rows`, `company-onboarding.e2e.ts`, `company-setup-integrity.test.ts`, `prisma-schema.test.ts`, `account-activation.test.ts`, `weekly-treasury.test.ts`, `company-setup-integrity.test.ts`, `destination-search.test.ts`, `ref_node_crypto`?**
  _High betweenness centrality (0.054) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `withUser()` (e.g. with `16. Common tasks, step by step` and `7. Data access and row-level security`) actually correct?**
  _`withUser()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **What connects `BACKUP_MANIFEST_KEY_FILE`, `RFC-6238`, `Local test copy setup` to the rest of the system?**
  _20 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `20261124000000_company_activation_corrections/migration.sql` be split into smaller, more focused modules?**
  _Cohesion score 0.09090909090909091 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `helpers.ts` to `migrate.mjs`, `recovery-rehearsal.test.ts`, `devDependencies`, `app/page.tsx`, `theme.test.ts`, `S_HAWASSA`, `actAs`, `transfer-letters.test.ts`, `voucher.ts`, `loading-states.test.ts`, `auth.ts`, `destination-defects.test.ts`, `preview-dev.mjs`, `destinations.test.ts`, `abig-finance/package.json`, `format.ts`, `one-time-destinations.test.ts`, `branding`, `currentUserId`, `backup-restore.test.ts`, `integritySql`, `access-withdrawal-race.test.ts`, `tax.ts`, `ethiopian.ts`, `destinations.e2e.ts`, `overview/page.tsx`, `rows`, `company-onboarding.e2e.ts`, `company-setup-integrity.test.ts`, `prisma-schema.test.ts`, `app-shell.tsx`, `account-activation.test.ts`, `weekly-treasury.test.ts`, `WorkflowError`, `company-setup-integrity.test.ts`, `destination-search.test.ts`, `ref_node_crypto`, `page-loading.test.ts`?**
  _High betweenness centrality (0.044) - this node is a cross-community bridge._
- **Should `setup-dev.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.1038961038961039 - nodes in this community are weakly interconnected._
- **Why does `rows()` connect `rows` to `recovery-rehearsal.test.ts`, `app/page.tsx`, `S_HAWASSA`, `actAs`, `transfer-letters.test.ts`, `destination-defects.test.ts`, `destinations.test.ts`, `helpers.ts`, `one-time-destinations.test.ts`, `backup-restore.test.ts`, `integritySql`, `access-withdrawal-race.test.ts`, `ethiopian.ts`, `destinations.e2e.ts`, `overview/page.tsx`, `company-onboarding.e2e.ts`, `company-setup-integrity.test.ts`, `prisma-schema.test.ts`, `account-activation.test.ts`, `weekly-treasury.test.ts`, `Deliverable 2: Technical implementation plan`, `company-setup-integrity.test.ts`, `destination-search.test.ts`, `ref_node_crypto`?**
  _High betweenness centrality (0.038) - this node is a cross-community bridge._