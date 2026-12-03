# Graph Report - abig-finance-treasury  (2026-12-03)

## Corpus Check
- 389 files · ~584,708 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 18 file(s) not represented in the graph (top: (none) 7, .example 3, .css 3)

## Summary
- 4052 nodes · 12872 edges · 148 communities (121 shown, 27 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 269 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `bc59b91d`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- generate.mjs
- users
- setup-dev.mjs
- suppliers/page.tsx
- actions.ts
- recovery-rehearsal.test.ts
- 20261126000000_transfer_letters/migration.sql
- payment_requests
- accounts/page.tsx
- devDependencies
- app/page.tsx
- payment_installments
- notification_outbox
- TypeScript Compiler Config
- S_HAWASSA
- NPM Scripts
- actAs
- Compose Database Service
- company-logos.test.ts
- Compose Migrate Service
- loading-states.test.ts
- cn
- supplier_bank_details
- Compose Service Topology
- destination-defects.test.ts
- components.json
- Deliverable 1: Final business requirements
- test-db.mjs
- dependencies
- destinations.test.ts
- Compose Proxy Service
- App Environment Variables
- Compose Volumes
- Compose Build Targets
- admin-actions.ts
- treasury-screens.ts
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
- ABIG-PMS (Payment Management System) System Administrator Manual
- branding
- PUBLIC
- format.ts
- Consolidated Finance Decision Register
- postcss.config.mjs
- requests/[id]/page.tsx
- Development Setup Guide
- currentUserId
- 9. Reversal, replacement and external recovery (N3, C3–C6)
- charts.tsx
- admin.ts
- integritySql
- access-withdrawal-race.test.ts
- email-settings.test.ts
- options
- Developer Guide
- admin_update_user_identity
- voucher.ts
- environment
- ethiopian.ts
- Page
- overview/page.tsx
- rows
- company-logo.ts
- transfer-letters.test.ts
- Button
- scripts
- company-setup-integrity.test.ts
- mobile-nav.tsx
- Production Guide: Installing, Running and Updating
- install-server.sh
- Manual paper emergency procedure (release of 26 November 2026)
- nav.test.ts
- treasury.ts
- 10. Creating payment requests
- Sample payment letters for Finance review
- backup
- recurring/page.tsx
- 07-finance-decision-register.md
- prisma-schema.test.ts
- notification-text.ts
- account-activation.test.ts
- recurring_payment_templates
- Migration and recovery procedure
- 13. Database management
- one_time_payees
- weekly-treasury.test.ts
- 11. Reviewing: verifying and authenticating
- 7. Backups and restore
- healthcheck
- WorkflowError
- 9. Company bank accounts and shared access
- Deliverable 3: Data migration and compatibility plan
- backup-run.sh
- Testing guide
- 8. Vendors: suppliers, individuals and one-time payees
- outbox.ts
- company-setup-integrity.test.ts
- 15. Weekly treasury: balances and reconciliation
- destination-search.test.ts
- 8. Updating to a new version
- 14. Bank transfer letters
- flash.test.ts
- 3. First installation
- 12. After authentication: paying and recording
- page-loading.test.ts
- 13. Installments, scheduled requests and recurring payments
- notification-bell.tsx
- esbuild@^0.24.0
- tailwindcss@4.2.4
- @tailwindcss/postcss@4.2.4
- Payment Management System (PMS) User Manual
- transfer-letter.ts
- companies
- page-loading.tsx
- auth.ts
- abig-finance/package.json
- 4. Finding your way around
- 3. Signing in and out
- 1. About this manual
- 6. Roles: who can do what
- 7. The complete payment workflow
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
- `7. Data access and row-level security` --references--> `withUser()`  [INFERRED]
  abig-finance/docs/DEVELOPER-GUIDE.md → abig-finance/src/lib/db.ts
- `Phase 6 — Templates, numbering and bank transfer letters` --references--> `sha256()`  [INFERRED]
  abig-finance/docs/payments-letters/02-implementation-plan.md → abig-finance/src/lib/crypto.ts
- `Phase 5 — Amharic toolkit` --references--> `parseCents()`  [INFERRED]
  abig-finance/docs/payments-letters/02-implementation-plan.md → abig-finance/src/lib/tax.ts
- `graphify skill (root .claude)` --semantically_similar_to--> `graphify skill (abig-finance .claude)`  [INFERRED] [semantically similar]
  .claude/CLAUDE.md → abig-finance/.claude/CLAUDE.md
- `graphify knowledge graph rules (root)` --semantically_similar_to--> `graphify knowledge graph rules (abig-finance)`  [INFERRED] [semantically similar]
  CLAUDE.md → abig-finance/CLAUDE.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Three-step approval flow** — abig_finance_readme_role_accountant, abig_finance_readme_role_finance_manager, abig_finance_readme_role_owner, abig_finance_readme_funds_reservation, abig_finance_readme_authenticate_debit [EXTRACTED 1.00]

## Communities (148 total, 27 thin omitted)

### Community 0 - "generate.mjs"
Cohesion: 0.15
Nodes (19): app, draw(), ETH, ETH_BOLD, fontOf(), here, isEth(), letter() (+11 more)

### Community 1 - "users"
Cohesion: 0.04
Nodes (91): app_member_companies(), company_memberships, users, company_role_users(), account_owner_company(), app_can_snapshot(), app_member_companies(), app_permitted_companies() (+83 more)

### Community 2 - "setup-dev.mjs"
Cohesion: 0.10
Nodes (14): admin, args, ask(), askHidden(), c, d, dbName, ENV (+6 more)

### Community 3 - "suppliers/page.tsx"
Cohesion: 0.09
Nodes (55): COLUMNS, Line(), Payees(), PersonPanel(), COLUMNS, Company, NameField(), PhoneField() (+47 more)

### Community 4 - "actions.ts"
Cohesion: 0.09
Nodes (84): accountFields(), accountFn(), accountPayee(), act(), addBankAccount(), addBankDetail(), addPerson(), addPersonDetail() (+76 more)

### Community 5 - "recovery-rehearsal.test.ts"
Cohesion: 0.08
Nodes (36): backup(), backupWith(), cover(), drill(), file(), GAPS, key(), list() (+28 more)

### Community 6 - "20261126000000_transfer_letters/migration.sql"
Cohesion: 0.05
Nodes (51): set_large_deposit_threshold(), letter_number_registers, letter_numbers, letter_numbers_kept, letter_numbers_no_truncate, letter_registers_kept, letter_registers_no_truncate, letter_source_account() (+43 more)

### Community 7 - "payment_requests"
Cohesion: 0.03
Nodes (81): app_can_edit_draft(), app_can_see_request(), app_supplier_active_for(), attachment_guard(), attachments, attachments_append_only, attachments_guard, attachments_no_truncate (+73 more)

### Community 8 - "accounts/page.tsx"
Cohesion: 0.12
Nodes (25): COLUMNS, FILTERS, DemoControls(), OPTIONS, AccountPanel(), canDo(), Line(), Section() (+17 more)

### Community 9 - "devDependencies"
Cohesion: 0.09
Nodes (22): devDependencies, @fontsource-variable/figtree@^5.3.0, prisma@^6.0.0, tsx@^4.19.0, @types/node@^22.0.0, @types/nodemailer@^8.0.2, @types/pdfkit@^0.13.9, @types/pg@^8.11.0 (+14 more)

### Community 10 - "app/page.tsx"
Cohesion: 0.13
Nodes (36): Dashboard(), ListCard(), Panel(), QUEUE_COLUMNS, queueTable(), Section(), accountRows(), ACTIVITY_MONTHS (+28 more)

### Community 11 - "payment_installments"
Cohesion: 0.05
Nodes (62): payment_installments, access_revoked_release(), account_access_release, account_use_approvals, account_use_one_active, app_can_see_funding(), approvals_no_delete, assert_account_use() (+54 more)

### Community 12 - "notification_outbox"
Cohesion: 0.04
Nodes (47): adjustment_history, adjustment_history_append_only, adjustment_history_no_truncate, adjustment_history_request_idx, app_actionable_requests(), app_can_edit_draft(), approval_events, approval_events_append_only (+39 more)

### Community 13 - "TypeScript Compiler Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 14 - "S_HAWASSA"
Cohesion: 0.08
Nodes (13): compose(), OutboxEvent, deliver(), tick(), pools, bell(), forRequest(), mine() (+5 more)

### Community 15 - "NPM Scripts"
Cohesion: 0.09
Nodes (23): scripts, bootstrap:admin, build, build:isolated, build:worker, check:integrity, db:demo, db:seed (+15 more)

### Community 16 - "actAs"
Cohesion: 0.05
Nodes (78): normalizeAccountNumber(), protectAccountNumber(), REVEAL, validShortCode(), release(), addP(), addS(), args() (+70 more)

### Community 17 - "Compose Database Service"
Cohesion: 0.25
Nodes (8): environment, image, logging, restart, volumes, POSTGRES_DB, POSTGRES_PASSWORD, db

### Community 18 - "company-logos.test.ts"
Cohesion: 0.15
Nodes (13): ABIG, call(), current(), env, LOGO, Redirected, upload(), chunk() (+5 more)

### Community 19 - "Compose Migrate Service"
Cohesion: 0.25
Nodes (8): depends_on, condition, db, command, depends_on, logging, restart, migrate

### Community 20 - "loading-states.test.ts"
Cohesion: 0.12
Nodes (17): react-dom@^19.0.0, ExportButton(), useSubmitGuard(), DownloadResult, fetchCsv(), MESSAGES, browserTimers, claimSubmission() (+9 more)

### Community 21 - "cn"
Cohesion: 0.06
Nodes (65): COLUMNS, Gallery(), PAYMENTS, ROWS, Section(), SWATCHES, COLUMNS, Requests() (+57 more)

### Community 22 - "supplier_bank_details"
Cohesion: 0.02
Nodes (139): supplier_bank_details, suppliers, banks, register_bank_account(), app_person_active_for(), assert_method_fits_account(), assert_submittable(), company_bank_accounts_wallet_phone (+131 more)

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

### Community 27 - "test-db.mjs"
Cohesion: 0.07
Nodes (64): apply(), c, dir, files, preflight(), refuse(), RELEASE, root (+56 more)

### Community 28 - "dependencies"
Cohesion: 0.08
Nodes (24): dependencies, class-variance-authority@^0.7.1, clsx@^2.1.1, @fontsource/noto-serif-ethiopic@5.3.0, lucide-react@^1.69.0, next@^16.4.6, nodemailer@^10.6.3, pdfkit@^0.15.2 (+16 more)

### Community 29 - "destinations.test.ts"
Cohesion: 0.08
Nodes (26): blindIndex(), encryptSecret(), key(), normalizeIdNumber(), protectIdNumber(), count(), env, Fields (+18 more)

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
Cohesion: 0.13
Nodes (51): Phase 1 — Company onboarding and activation, activateCompany(), addGroupGrant(), addVatRate(), admin(), audit(), clearEmailSettings(), createCompany() (+43 more)

### Community 35 - "treasury-screens.ts"
Cohesion: 0.09
Nodes (34): setCompany(), ACCOUNTS, SCHEDULE, Treasury(), AppShell(), accessLines(), SignedInFrame(), accountInCompany() (+26 more)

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
Cohesion: 0.04
Nodes (91): Tx, likePattern(), listRequests(), loadRequest(), maskRequest(), parseRequestFilters(), accountDetail(), accountList() (+83 more)

### Community 48 - "Deliverable 5: Test plan"
Cohesion: 0.09
Nodes (23): 10. Telebirr execution and voucher, 11. Company activation, 11a. Project decisions on the destination model (DM1–DM14), 12. Destination changes during in-progress requests, 13. Migration and backfill safety, 13a. Clean-start baseline (T5), 14. Documents and layout (D1, D2, D4, D5), 15. Release acceptance checklist (+15 more)

### Community 49 - "20261107000000_phase3_weekly_treasury/migration.sql"
Cohesion: 0.03
Nodes (84): company_bank_accounts, company_suppliers, set_account_policy(), account_balance_history(), bank_balance_history, bank_balance_history_account_id_updated_at_idx, bank_balance_history_no_change, bank_balance_history_no_truncate (+76 more)

### Community 50 - "Deliverable 6: Finance decision note — X5 and X6"
Cohesion: 0.13
Nodes (15): 1. Document purpose and status, 2. Background and relevant approved rules, 3. X5 — decision question, 4. X5 — alternatives and consequences, 5. X6 — decision question, 6. X6 — alternatives and consequences, 7. Controls that remain mandatory, 8. Finance decision record (+7 more)

### Community 51 - "ABIG-PMS (Payment Management System) System Administrator Manual"
Cohesion: 0.04
Nodes (44): 1. About this manual, 2.1 Where you work, 2.2 What you can do, 2.3 What you cannot do, 2.4 Good practice, 2. Your role as System Administrator, 3. Setting up a new system, 4.1 Adding a company (+36 more)

### Community 52 - "branding"
Cohesion: 0.16
Nodes (16): PageError(), GlobalError(), dynamic, generateMetadata(), RootLayout(), Login(), NotFound(), NavigationProgress() (+8 more)

### Community 53 - "PUBLIC"
Cohesion: 0.08
Nodes (21): auth_events, auth_events_append_only, auth_events_no_truncate, auth_events_time_idx, company_directory(), sessions, sessions_user_idx, set_treasury_settings() (+13 more)

### Community 54 - "format.ts"
Cohesion: 0.07
Nodes (73): Phase 7 — Internal transfers and reporting separation, Accounts(), dynamic, GET(), money(), shown(), Audit(), Cash() (+65 more)

### Community 55 - "Consolidated Finance Decision Register"
Cohesion: 0.12
Nodes (17): 10. Implementation priorities, 11. Approval-status rules, 12. Decision status and open points, 12a. Company activation (ABIG-PMS Phase 1), 12b. Destination model (ABIG-PMS Phase 2), 13. Record history, 1. Payment-letter decisions, 2. Accounting decisions (+9 more)

### Community 58 - "requests/[id]/page.tsx"
Cohesion: 0.05
Nodes (71): COLUMNS, Fact(), ReviewPanel(), Card(), DETAILS_NOTE, Fact(), INSTALLMENTS, RequestDetail() (+63 more)

### Community 59 - "Development Setup Guide"
Cohesion: 0.09
Nodes (22): 10.1 Connecting, 10.2 Seeing the data as a particular person (row-level security), 10.3 Resetting and reloading, 10.4 Developing a migration, 10.5 The test server's databases, 10.6 Data rules for developers, 10. Working with the development database, 11. Troubleshooting (+14 more)

### Community 61 - "currentUserId"
Cohesion: 0.08
Nodes (69): 5. Repository layout, Built-in sign-in, Password(), Security(), GET(), Approvals(), GET(), notFound() (+61 more)

### Community 62 - "9. Reversal, replacement and external recovery (N3, C3–C6)"
Cohesion: 0.13
Nodes (15): 7. Shared accounts and reports, 9. Reversal, replacement and external recovery (N3, C3–C6), Balance checks and reconciliation, Example D2 — not recoverable, then reopened (O6), Example D3 — fully recovered outcome reopened (U8), Example D4 — recovery from a shared-account payment (U9), Example D — bank transfer processed, reversed, partly recovered, replaced, Example E — cheque cancelled before it was cashed (+7 more)

### Community 63 - "charts.tsx"
Cohesion: 0.16
Nodes (25): ACTIVITY_LEGEND, BarRow(), CASH_LEGEND, CashPositionChart(), ChartCard(), COMPANY_LEGEND, CompanyCashChart(), FigureTable() (+17 more)

### Community 64 - "admin.ts"
Cohesion: 0.09
Nodes (23): AdminChange, AdminEmailSettings, AdminGrant, AdminMembership, AdminPermission, AdminRole, AdminTaxRow, AdminUser (+15 more)

### Community 65 - "integritySql"
Cohesion: 0.07
Nodes (26): integrity(), integrity(), integritySql(), key(), integrity(), event(), exists(), integrity() (+18 more)

### Community 66 - "access-withdrawal-race.test.ts"
Cohesion: 0.25
Nodes (12): attempt(), connect(), draft(), granted(), held(), must(), noStranded(), raced() (+4 more)

### Community 68 - "email-settings.test.ts"
Cohesion: 0.07
Nodes (30): systemSettings(), decryptMailSecret(), encryptMailSecret(), encryptWith(), keyFrom(), mailKey(), EMAIL_SECURITY, EmailSecurity (+22 more)

### Community 69 - "options"
Cohesion: 0.21
Nodes (12): logging, restart, volumes, logging, driver, options, max-file, max-size (+4 more)

### Community 70 - "Developer Guide"
Cohesion: 0.11
Nodes (18): 10. Notifications and the worker, 11. Files, PDFs and exports, 12. Database migrations, 13. Testing, 14. Conventions, 15. Security notes, 16. Common tasks, step by step, 17. Releasing a change (+10 more)

### Community 71 - "admin_update_user_identity"
Cohesion: 0.29
Nodes (5): admin_clear_email_settings(), admin_email_transport(), admin_record_email_test(), email_settings, worker_email_settings()

### Community 72 - "voucher.ts"
Cohesion: 0.07
Nodes (57): Phase 3 — Telebirr reference and voucher, exceljs@^4.4.0, amountFields(), exact(), GET(), TYPES, AdjustForm(), AdjustFormProps (+49 more)

### Community 73 - "environment"
Cohesion: 0.20
Nodes (10): environment, ADMIN_DATABASE_URL, APP_DB_PASSWORD, AUTH_DB_PASSWORD, BACKUP_DIR, BACKUP_KEEP_DAYS, MIGRATION_DATABASE_URL, STORAGE_DIR (+2 more)

### Community 74 - "ethiopian.ts"
Cohesion: 0.14
Nodes (30): HistoryRow, StandardWording(), STATUS, amountInWords(), below1000(), div(), EthiopianDate, gregorianToJdn() (+22 more)

### Community 75 - "Page"
Cohesion: 0.06
Nodes (45): 0. Decisions and remaining dependencies, 0a. Implementation gate: GO/NO-GO (T5), 10. Implementation readiness assessment, 1. Phase order, 1a. System Administrator authority (SA), applies to every phase, 1b. Delivery priority and first usable release, 9. Risks and open design questions, Deliverable 2: Technical implementation plan (+37 more)

### Community 76 - "overview/page.tsx"
Cohesion: 0.12
Nodes (34): cells(), COLUMNS, Partial(), WeekOverview(), Column(), count(), DifferenceCard(), Line() (+26 more)

### Community 77 - "rows"
Cohesion: 0.03
Nodes (83): account(), activated(), active(), auditOf(), blocked(), commit(), day(), deactivated() (+75 more)

### Community 78 - "company-logo.ts"
Cohesion: 0.18
Nodes (18): ADAM7, assertPdfkitCanDraw(), bad(), crc32(), CRC_TABLE, CurrentLogo, inspectImage(), isJpeg() (+10 more)

### Community 79 - "transfer-letters.test.ts"
Cohesion: 0.05
Nodes (49): b, c, [email, ...nameParts], name, temp, buildIsolated(), isolatedNextEnv(), root (+41 more)

### Community 80 - "Button"
Cohesion: 0.07
Nodes (76): Activity(), AddAction(), Admin(), Companies(), Email(), Field(), Panel(), People() (+68 more)

### Community 81 - "scripts"
Cohesion: 0.15
Nodes (12): description, name, private, scripts, build, dev, install:app, migrate (+4 more)

### Community 82 - "company-setup-integrity.test.ts"
Cohesion: 0.15
Nodes (20): account(), activated(), active(), added(), commit(), deactivated(), env, failed() (+12 more)

### Community 83 - "mobile-nav.tsx"
Cohesion: 0.10
Nodes (30): Brand(), MobileNav(), RailTooltips(), Nav(), NAV_ICONS, SidebarNav(), WithSearch(), Sidebar() (+22 more)

### Community 84 - "Production Guide: Installing, Running and Updating"
Cohesion: 0.16
Nodes (13): 10. Troubleshooting, 11. Security checklist, 12. Reference: settings in `.env.production`, 13.6 Migrations (database changes), 1. What gets installed, 2. Server requirements, 4. Running without a domain (internal address), 5. After installation: checks and first sign-in (+5 more)

### Community 85 - "install-server.sh"
Cohesion: 0.33
Nodes (12): ask(), asroot(), dc(), die(), envval(), health(), ok(), say() (+4 more)

### Community 86 - "Manual paper emergency procedure (release of 26 November 2026)"
Cohesion: 0.20
Nodes (9): 1. When it may be used (IC2), 2. Who, 3. What must exist before go-live (readiness, `05` §15 item 11), 4. Steps for one emergency payment, 5. The emergency record (minimum, `01` §6e), 6. After the emergency, 7. Preventing a double payment (no application support in this release), 8. Not covered by this release (+1 more)

### Community 87 - "nav.test.ts"
Cohesion: 0.27
Nodes (10): flatLinks(), groupNav(), NavLink, ACCOUNTANT, allOpen(), FINANCE_MANAGER, groupsFor(), keys() (+2 more)

### Community 88 - "treasury.ts"
Cohesion: 0.32
Nodes (11): addReconciliationLine(), lockWeek(), matchPayment(), recordExecution(), recordFigure(), removeReconciliationLine(), returnReconciliation(), run() (+3 more)

### Community 89 - "10. Creating payment requests"
Cohesion: 0.18
Nodes (11): 10.10 Payment vouchers, 10.1 What you need before you start, 10.2 Step 1: Who is paid, 10.3 Step 2: How it is paid, 10.4 Step 3: Amount and tax, 10.5 Step 4: Save, submit or schedule, 10.6 One-time payees, 10.7 Finding and reading requests (+3 more)

### Community 91 - "Sample payment letters for Finance review"
Cohesion: 0.29
Nodes (7): Amount in words: changed on instruction, to be confirmed against R1, Assumptions, Changing the samples, Company-specific points to confirm, Files, Review items: Finance decides or supplies in the sample-letter acceptance, Sample payment letters for Finance review

### Community 92 - "backup"
Cohesion: 0.29
Nodes (7): build, profiles, restart, user, volumes, dockerfile, backup

### Community 93 - "recurring/page.tsx"
Cohesion: 0.24
Nodes (15): Amount(), COLUMNS, Line(), Recurring(), STATUS_VARIANT, Template, TemplateForm(), TemplatePanel() (+7 more)

### Community 95 - "prisma-schema.test.ts"
Cohesion: 0.19
Nodes (7): block(), col(), colOf(), Field, Model, SCHEMA, unsupported()

### Community 96 - "notification-text.ts"
Cohesion: 0.16
Nodes (17): ShellProps, CompanySwitcher(), SwitcherSelect(), Header(), ScopeIndicator(), ALL_COMPANIES, CompanyOption, NavItem (+9 more)

### Community 97 - "account-activation.test.ts"
Cohesion: 0.16
Nodes (15): account(), clock(), commitments(), connect(), day(), deactivate(), draftOn(), freshAccount() (+7 more)

### Community 98 - "recurring_payment_templates"
Cohesion: 0.15
Nodes (18): confirm_request_amount(), generate_recurring_requests(), public.assert_submittable(), recurring_assert_usable(), recurring_payment_templates, recurring_template_save(), recurring_template_set_active(), recurring_templates_company_idx (+10 more)

### Community 99 - "Migration and recovery procedure"
Cohesion: 0.18
Nodes (9): 1. Before: the backup, 2. Migrate and verify, 3. If a migration fails, 4. Decision points, 5. Restore, 6. After a restore, 7. The approved list of known gaps, Migration and recovery procedure (+1 more)

### Community 100 - "13. Database management"
Cohesion: 0.20
Nodes (10): 13.10 Using a graphical tool (pgAdmin, DBeaver), 13.2 Rules before touching the database, 13.3 Opening a SQL console, 13.4 Useful read-only queries, 13.5 Health and integrity checks, 13.7 User accounts, 13.8 Changing the database passwords, 13.9 Maintenance (+2 more)

### Community 101 - "one_time_payees"
Cohesion: 0.03
Nodes (60): one_time_account_state(), one_time_payees, one_time_payees_company_idx, one_time_payees_no_delete, one_time_payees_no_truncate, one_time_payees_no_update, admin_vat_rate_add(), admin_vat_rate_set_default() (+52 more)

### Community 102 - "weekly-treasury.test.ts"
Cohesion: 0.16
Nodes (16): at(), balance(), check(), clockSql(), day(), integrity(), lock(), lockedWeek() (+8 more)

### Community 103 - "11. Reviewing: verifying and authenticating"
Cohesion: 0.22
Nodes (9): 11.1 Your queue, 11.2 Reviewing a request, 11.3 Verifying (Finance Manager), 11.4 Authenticating (Owner), 11.5 Return for correction, 11.6 Reject (Owner only), 11.7 Adjusting during review, 11.8 Common mistakes (+1 more)

### Community 104 - "7. Backups and restore"
Cohesion: 0.29
Nodes (8): 7.1 How it works, 7.2 One-time setup, 7.3 Checking the backups, 7.4 Copy the backups off the server, 7.5 Backup before an update, 7.6 Real restore, 7. Backups and restore, ok()

### Community 105 - "healthcheck"
Cohesion: 0.43
Nodes (7): healthcheck, interval, retries, start_period, test, timeout, healthcheck

### Community 106 - "WorkflowError"
Cohesion: 0.14
Nodes (24): 6. How a request flows through the code, act(), createLetterTemplate(), deleteLetterTemplate(), generateTransferLetter(), q(), saveLetterWording(), updateLetterTemplate() (+16 more)

### Community 107 - "9. Company bank accounts and shared access"
Cohesion: 0.25
Nodes (8): 9.1 Reading the Accounts page, 9.2 Registering an account, 9.3 The account panel, 9.4 Sharing an account with another company, 9.5 Account settings, 9.6 Deactivating and reactivating an account, 9.7 Shortfall, 9. Company bank accounts and shared access

### Community 108 - "Deliverable 3: Data migration and compatibility plan"
Cohesion: 0.11
Nodes (19): 0. Migration targets (M3), 10. Template approval state, 11. Internal transfers, ledger and reconciliation, 12. Review list produced by the rehearsal, 1. `destination_type` on payment requests, 2. Recurring payment templates, 3. Destination rows, 4. Destination verification status (maker-checker removal) (+11 more)

### Community 109 - "backup-run.sh"
Cohesion: 0.67
Nodes (3): BACKUP_MANIFEST_KEY_FILE, failed(), backup-run.sh script

### Community 110 - "Testing guide"
Cohesion: 0.10
Nodes (19): Demo people, Local test copy setup, Testing guide, Things to try to break, UI and UX checklist, Workflow scenarios, ABIG Finance, Authenticate debits the account (+11 more)

### Community 111 - "8. Vendors: suppliers, individuals and one-time payees"
Cohesion: 0.29
Nodes (7): 8.1 Suppliers, 8.2 Supplier bank accounts, 8.3 Telebirr details, 8.4 Individuals, 8.5 Bank names in Amharic, 8.6 How changes affect requests, 8. Vendors: suppliers, individuals and one-time payees

### Community 112 - "outbox.ts"
Cohesion: 0.38
Nodes (5): every(), log(), pool, send, shutdown()

### Community 113 - "company-setup-integrity.test.ts"
Cohesion: 0.07
Nodes (30): bankAccount(), env, missing(), newCompany(), newPerson(), ready(), Redirected, state() (+22 more)

### Community 116 - "15. Weekly treasury: balances and reconciliation"
Cohesion: 0.33
Nodes (6): 15.1 The Weekly treasury page, 15.2 Recording the opening balance (every Monday), 15.3 Balance checks (during the week), 15.4 Preparing the reconciliation (end of the week), 15.5 Reviewing and locking (Finance Manager), 15. Weekly treasury: balances and reconciliation

### Community 117 - "destination-search.test.ts"
Cohesion: 0.09
Nodes (23): activity(), ACCOUNTANTS, as(), AUTHORIZERS, barred(), Book, current(), lineage() (+15 more)

### Community 119 - "8. Updating to a new version"
Cohesion: 0.40
Nodes (5): 8.1 Before the update window, 8.2 The update, 8.3 If something goes wrong, 8.4 Keeping the server itself up to date, 8. Updating to a new version

### Community 121 - "14. Bank transfer letters"
Cohesion: 0.40
Nodes (5): 14.1 What must be in place, 14.2 Letter templates, 14.3 Standard wording, 14.4 Previewing and generating a letter, 14. Bank transfer letters

### Community 123 - "3. First installation"
Cohesion: 0.50
Nodes (4): 3.1 Get the code, 3.2 Option A: the guided installer (recommended), 3.3 Option B: step by step, 3. First installation

### Community 124 - "12. After authentication: paying and recording"
Cohesion: 0.50
Nodes (4): 12.1 Making the payment, 12.2 Recording the cheque number or bank reference, 12.3 Becoming Paid, 12. After authentication: paying and recording

### Community 126 - "page-loading.test.ts"
Cohesion: 0.12
Nodes (16): Progress(), ProgressBar(), AnchorLike, ClickLike, createProgress(), FormLike, isNavigatingSubmit(), LocationLike (+8 more)

### Community 128 - "13. Installments, scheduled requests and recurring payments"
Cohesion: 0.50
Nodes (4): 13.1 Installments, 13.2 Scheduled requests, 13.3 Recurring payments, 13. Installments, scheduled requests and recurring payments

### Community 129 - "notification-bell.tsx"
Cohesion: 0.38
Nodes (12): NotificationBell(), OpenButton, THEME_KEY, ThemeMenuItem(), initials(), UserMenu(), DropdownMenu(), DropdownMenuContent() (+4 more)

### Community 133 - "Payment Management System (PMS) User Manual"
Cohesion: 0.12
Nodes (15): 16. Reports, 17. Notifications, 18. Audit history, 19. Troubleshooting, 20. Frequently asked questions, 21. What is not available yet, 22. Glossary, 2. What PMS does (+7 more)

### Community 135 - "transfer-letter.ts"
Cohesion: 0.09
Nodes (41): revealAccountNumber(), RevealResult, isNumberKind(), NumberKind, revealNumber(), MAGIC, saveAttachment(), amountFigure() (+33 more)

### Community 136 - "companies"
Cohesion: 0.04
Nodes (68): account_access_account_idx, account_access_guard(), account_access_guard_trg, account_access_no_delete, account_access_no_truncate, account_access_one_active, app_can_manage_access(), app_can_see_account() (+60 more)

### Community 137 - "page-loading.tsx"
Cohesion: 0.28
Nodes (9): Loading(), Loading(), Loading(), Loading(), Loading(), Bone(), HeaderBones(), PageSkeleton() (+1 more)

### Community 149 - "auth.ts"
Cohesion: 0.12
Nodes (41): back(), changePasswordAction(), disableMfaAction(), enableMfaAction(), loginAction(), logoutAction(), startMfaAction(), adminResetTotp() (+33 more)

### Community 158 - "abig-finance/package.json"
Cohesion: 0.12
Nodes (15): smtp-server@^3.19.22, tw-animate-css@^1.4.0, @types/qrcode@^1.5.6, @types/react-dom@^19.0.0, engines, node, name, overrides (+7 more)

### Community 161 - "4. Finding your way around"
Cohesion: 0.29
Nodes (7): 4.1 The menu, 4.2 Choosing a company, 4.3 Notifications, 4.4 Lists and tables, 4.5 Messages and confirmations, 4.6 Side panels, 4. Finding your way around

### Community 164 - "3. Signing in and out"
Cohesion: 0.33
Nodes (6): 3.1 Signing in, 3.2 Staying signed in and signing out, 3.3 Changing your password, 3.4 Setting up two-step verification, 3.5 Light and dark display, 3. Signing in and out

### Community 166 - "1. About this manual"
Cohesion: 0.40
Nodes (5): 1. About this manual, A note about screen names, How to read it, Who it is for, Writing conventions

### Community 167 - "6. Roles: who can do what"
Cohesion: 0.40
Nodes (5): 6.1 The standard roles, 6.2 Rules that always apply, 6.3 Group reporting (read only), 6.4 System Administrators, 6. Roles: who can do what

### Community 168 - "7. The complete payment workflow"
Cohesion: 0.40
Nodes (5): 7.1 The steps, 7.2 Which steps are approvals and which are real payments, 7.3 What can stop a request, 7.4 A full example, 7. The complete payment workflow

### Community 177 - "one-time-destinations.test.ts"
Cohesion: 0.15
Nodes (19): state(), fails(), args(), change(), correct(), enter(), FULL, integrity() (+11 more)

## Knowledge Gaps
- **20 isolated node(s):** `BACKUP_MANIFEST_KEY_FILE`, `RFC-6238`, `Local test copy setup`, `Previous treasury engine (unused)`, `Accountant role` (+15 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1190 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **27 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `pg` connect `helpers.ts` to `recovery-rehearsal.test.ts`, `app/page.tsx`, `S_HAWASSA`, `actAs`, `company-logos.test.ts`, `auth.ts`, `destination-defects.test.ts`, `test-db.mjs`, `dependencies`, `destinations.test.ts`, `abig-finance/package.json`, `one-time-destinations.test.ts`, `format.ts`, `currentUserId`, `integritySql`, `access-withdrawal-race.test.ts`, `email-settings.test.ts`, `voucher.ts`, `overview/page.tsx`, `rows`, `transfer-letters.test.ts`, `company-setup-integrity.test.ts`, `prisma-schema.test.ts`, `account-activation.test.ts`, `weekly-treasury.test.ts`, `outbox.ts`, `company-setup-integrity.test.ts`, `destination-search.test.ts`?**
  _High betweenness centrality (0.046) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `withUser()` (e.g. with `16. Common tasks, step by step` and `7. Data access and row-level security`) actually correct?**
  _`withUser()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **What connects `BACKUP_MANIFEST_KEY_FILE`, `RFC-6238`, `Local test copy setup` to the rest of the system?**
  _20 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `users` be split into smaller, more focused modules?**
  _Cohesion score 0.03580901856763926 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `helpers.ts` to `recovery-rehearsal.test.ts`, `devDependencies`, `app/page.tsx`, `S_HAWASSA`, `actAs`, `company-logos.test.ts`, `loading-states.test.ts`, `auth.ts`, `destination-defects.test.ts`, `test-db.mjs`, `destinations.test.ts`, `abig-finance/package.json`, `treasury-screens.ts`, `one-time-destinations.test.ts`, `branding`, `format.ts`, `currentUserId`, `integritySql`, `access-withdrawal-race.test.ts`, `email-settings.test.ts`, `voucher.ts`, `overview/page.tsx`, `rows`, `transfer-letters.test.ts`, `company-setup-integrity.test.ts`, `mobile-nav.tsx`, `nav.test.ts`, `prisma-schema.test.ts`, `account-activation.test.ts`, `weekly-treasury.test.ts`, `company-setup-integrity.test.ts`, `destination-search.test.ts`, `flash.test.ts`, `page-loading.test.ts`?**
  _High betweenness centrality (0.042) - this node is a cross-community bridge._
- **Should `setup-dev.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.1038961038961039 - nodes in this community are weakly interconnected._
- **Why does `rows()` connect `rows` to `recovery-rehearsal.test.ts`, `app/page.tsx`, `S_HAWASSA`, `actAs`, `company-logos.test.ts`, `destination-defects.test.ts`, `destinations.test.ts`, `helpers.ts`, `one-time-destinations.test.ts`, `integritySql`, `access-withdrawal-race.test.ts`, `email-settings.test.ts`, `Page`, `overview/page.tsx`, `transfer-letters.test.ts`, `company-setup-integrity.test.ts`, `prisma-schema.test.ts`, `account-activation.test.ts`, `weekly-treasury.test.ts`, `company-setup-integrity.test.ts`, `destination-search.test.ts`?**
  _High betweenness centrality (0.041) - this node is a cross-community bridge._