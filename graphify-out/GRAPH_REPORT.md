# Graph Report - abig-finance-treasury  (2026-11-29)

## Corpus Check
- 370 files · ~555,741 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 16 file(s) not represented in the graph (top: (none) 6, .example 3, .css 3)

## Summary
- 3768 nodes · 12084 edges · 142 communities (116 shown, 26 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 251 edges (avg confidence: 0.86)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `7ac3b18d`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- generate.mjs
- users
- payees/page.tsx
- Corporate treasury refactor
- withUser
- company-logos.test.ts
- 20261126000000_transfer_letters/migration.sql
- payment_requests
- 20261125000200_current_destinations/migration.sql
- devDependencies
- app/page.tsx
- payment_installments
- notification_outbox
- TypeScript Compiler Config
- phase1-closure.test.ts
- NPM Scripts
- actAs
- Compose Database Service
- payees.test.ts
- Compose Migrate Service
- loading-states.test.ts
- weekly-treasury.test.ts
- payee-screens.ts
- Compose Service Topology
- balance-check-form.tsx
- components.json
- Deliverable 1: Final business requirements
- test-db.mjs
- dependencies
- phase1.test.ts
- Compose Proxy Service
- App Environment Variables
- Compose Volumes
- Compose Build Targets
- admin-actions.ts
- db.ts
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
- destination-defects.test.ts
- 20261124000000_company_activation_corrections/migration.sql
- recurring/page.tsx
- etb
- Consolidated Finance Decision Register
- postcss.config.mjs
- transfer-letters.test.ts
- ABIG-PMS Phase 1: closure report
- requests/[id]/page.tsx
- 9. Reversal, replacement and external recovery (N3, C3–C6)
- currentUserId
- one_time_payees
- integritySql
- signed-in-frame.tsx
- email-settings.test.ts
- roles
- reports/page.tsx
- admin_update_user_identity
- tax.ts
- Removing the old treasury engine
- letter-actions.ts
- Page
- overview/page.tsx
- rows
- company-logo.ts
- company-logos.test.ts
- admin/page.tsx
- scripts
- saveNewRequest
- company_memberships
- Button
- 20261027000000_treasury_refactor/migration.sql
- Manual paper emergency procedure (release of 26 November 2026)
- supplier_bank_details
- destinations.ts
- voucher.ts
- next.config.ts
- auth.ts
- mobile-nav.tsx
- 07-finance-decision-register.md
- prisma-schema.test.ts
- app-shell.tsx
- access-withdrawal-race.test.ts
- recurring_payment_templates
- Migration and recovery procedure
- 20261118000000_payment_request_tax/migration.sql
- fails
- notification-bell.tsx
- page-loading.tsx
- requests.ts
- ABIG-PMS Phase 2: request for an independent review
- transfer-letters.test.ts
- ABIG-PMS Phase 2: independent review and corrections
- Deliverable 3: Data migration and compatibility plan
- Bank transfer letters (01 §8–§11, 02 Phase 6)
- Operations guide
- Deliverable 2: Technical implementation plan
- 2. Questions raised, and the owner's answers
- company-setup-integrity.test.ts
- ABIG-PMS Phase 2: closure report (destinations)
- destination-search.test.ts
- One-time payees in Phase 2: proposed design
- RELEASE-EVIDENCE-CHECKLIST.md
- Payment destination integration (ABIG-PMS Phase 4)
- Deployment runbook: ABIG-PMS (Phase 1, Phase 2, bank transfer letters)
- bootstrap-admin.mjs
- page-loading.test.ts
- theme.test.ts
- Docker Compose deployment
- Money rules live in the database
- seed.sql
- Testing guide
- outbox.ts
- 20261027000000_treasury_refactor
- transfer-letter.ts
- typescript@^5.6.0
- company_bank_accounts
- treasury.ts
- bank-accounts.ts
- @tailwindcss/postcss@4.2.4

## God Nodes (most connected - your core abstractions)
1. `rows()` - 237 edges
2. `payment_requests` - 187 edges
3. `actAs()` - 154 edges
4. `withUser()` - 127 edges
5. `users` - 114 edges
6. `fn()` - 113 edges
7. `company_bank_accounts` - 113 edges
8. `Button()` - 107 edges
9. `supplier_bank_details` - 94 edges
10. `pg` - 93 edges

## Surprising Connections (you probably didn't know these)
- `Phase 2 — Destination model, visibility and destination maker-checker removal` --references--> `personDetail()`  [INFERRED]
  abig-finance/docs/payments-letters/02-implementation-plan.md → abig-finance/src/lib/admin.ts
- `What a request records` --references--> `bankAccount()`  [INFERRED]
  abig-finance/docs/REQUEST-BANK-ACCOUNTS.md → abig-finance/tests/company-activation.test.ts
- `7. Shared accounts and reports` --references--> `cashByCompany()`  [INFERRED]
  abig-finance/docs/payments-letters/04-accounting-and-concurrency.md → abig-finance/src/lib/dashboard.ts
- `Receiving-account ownership, shared access and entitlement (O7, U9)` --references--> `cashByCompany()`  [INFERRED]
  abig-finance/docs/payments-letters/04-accounting-and-concurrency.md → abig-finance/src/lib/dashboard.ts
- `6. Tests` --references--> `mk()`  [INFERRED]
  abig-finance/docs/PHASE2-CLOSURE-REPORT.md → abig-finance/tests/helpers.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Three-step approval flow** — abig_finance_readme_role_accountant, abig_finance_readme_role_finance_manager, abig_finance_readme_role_owner, abig_finance_readme_funds_reservation, abig_finance_readme_authenticate_debit [EXTRACTED 1.00]
- **Treasury refactor migrations applied together** — abig_finance_docs_treasury_refactor_migration_treasury_refactor, abig_finance_docs_treasury_refactor_migration_bank_balance_updates, abig_finance_docs_treasury_refactor_migration_request_reservation, abig_finance_docs_treasury_refactor_migration_approvals, abig_finance_docs_treasury_refactor_migration_rbac_admin [EXTRACTED 1.00]
- **Database-level safeguards** — abig_finance_readme_database_enforced_rules, abig_finance_docs_operations_row_level_security, abig_finance_docs_operations_credentials_database_role, abig_finance_docs_operations_immutable_history_tables [INFERRED 0.85]

## Communities (142 total, 26 thin omitted)

### Community 0 - "generate.mjs"
Cohesion: 0.15
Nodes (19): app, draw(), ETH, ETH_BOLD, fontOf(), here, isEth(), letter() (+11 more)

### Community 1 - "users"
Cohesion: 0.03
Nodes (90): account_access_account_idx, account_access_guard(), account_access_guard_trg, account_access_no_delete, account_access_no_truncate, account_access_one_active, app_can_manage_access(), app_can_see_account() (+82 more)

### Community 2 - "payees/page.tsx"
Cohesion: 0.14
Nodes (35): COLUMNS, Line(), Payees(), PersonPanel(), COLUMNS, Company, NameField(), PhoneField() (+27 more)

### Community 3 - "Corporate treasury refactor"
Cohesion: 0.15
Nodes (14): Corporate treasury refactor, 20261030000000_approvals, 20261031000000_rbac_admin, 20261029000000_request_reservation, Previous treasury engine (replaced), ABIG Corporate Treasury Requirement, Authenticate debits the account, Payment request workflow (+6 more)

### Community 4 - "withUser"
Cohesion: 0.12
Nodes (66): accountFields(), accountFn(), accountPayee(), act(), addBankAccount(), addBankDetail(), addPerson(), addPersonDetail() (+58 more)

### Community 5 - "company-logos.test.ts"
Cohesion: 0.08
Nodes (36): backup(), backupWith(), cover(), drill(), file(), GAPS, key(), list() (+28 more)

### Community 6 - "20261126000000_transfer_letters/migration.sql"
Cohesion: 0.05
Nodes (55): set_large_deposit_threshold(), bank_detail_guard(), person_detail_guard(), letter_assets_kept, letter_number_registers, letter_numbers, letter_numbers_kept, letter_numbers_no_truncate (+47 more)

### Community 7 - "payment_requests"
Cohesion: 0.03
Nodes (63): app_can_edit_draft(), app_can_see_request(), app_supplier_active_for(), attachment_guard(), attachments, attachments_append_only, attachments_guard, attachments_no_truncate (+55 more)

### Community 8 - "20261125000200_current_destinations/migration.sql"
Cohesion: 0.06
Nodes (23): app_actionable_requests(), assert_request_destination(), payment_request_first_sent(), payment_request_matched(), payment_request_sent_kept(), payment_requests_aa_sent_kept, payment_requests_confirmation_ends, payment_requests_first_sent (+15 more)

### Community 9 - "devDependencies"
Cohesion: 0.08
Nodes (36): clsx@^2.1.1, devDependencies, esbuild@^0.24.0, @fontsource-variable/figtree@^5.3.0, prisma@^6.0.0, smtp-server@^3.19.22, tailwindcss@4.2.4, tsx@^4.19.0 (+28 more)

### Community 10 - "app/page.tsx"
Cohesion: 0.16
Nodes (29): Dashboard(), Panel(), QUEUE_COLUMNS, queueTable(), Section(), accountInCompany(), AccountRow, accountRows() (+21 more)

### Community 11 - "payment_installments"
Cohesion: 0.05
Nodes (69): payment_installments, access_revoked_release(), account_access_release, account_use_approvals, account_use_one_active, app_can_see_funding(), approvals_no_delete, assert_account_use() (+61 more)

### Community 12 - "notification_outbox"
Cohesion: 0.04
Nodes (50): adjustment_history, adjustment_history_append_only, adjustment_history_no_truncate, adjustment_history_request_idx, app_actionable_requests(), app_can_edit_draft(), approval_events, approval_events_append_only (+42 more)

### Community 13 - "TypeScript Compiler Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 14 - "phase1-closure.test.ts"
Cohesion: 0.11
Nodes (21): PHASE_2, active(), auditOf(), commit(), companyWith(), env, failed(), isOn() (+13 more)

### Community 15 - "NPM Scripts"
Cohesion: 0.09
Nodes (23): scripts, bootstrap:admin, build, build:isolated, build:worker, check:integrity, db:demo, db:seed (+15 more)

### Community 16 - "actAs"
Cohesion: 0.04
Nodes (92): normalizeAccountNumber(), protectAccountNumber(), REVEAL, startsTicked(), bankAccount(), env, missing(), newCompany() (+84 more)

### Community 17 - "Compose Database Service"
Cohesion: 0.17
Nodes (12): environment, healthcheck, image, restart, volumes, POSTGRES_DB, POSTGRES_PASSWORD, interval (+4 more)

### Community 18 - "payees.test.ts"
Cohesion: 0.08
Nodes (24): blindIndex(), encryptSecret(), normalizeIdNumber(), protectIdNumber(), bankDetail(), at(), day(), events() (+16 more)

### Community 19 - "Compose Migrate Service"
Cohesion: 0.18
Nodes (11): condition, db, APP_DB_PASSWORD, AUTH_DB_PASSWORD, MIGRATION_DATABASE_URL, WORKER_DB_PASSWORD, command, depends_on (+3 more)

### Community 20 - "loading-states.test.ts"
Cohesion: 0.14
Nodes (14): ExportButton(), useSubmitGuard(), DownloadResult, fetchCsv(), MESSAGES, browserTimers, claimSubmission(), createSubmitLock() (+6 more)

### Community 21 - "weekly-treasury.test.ts"
Cohesion: 0.16
Nodes (16): at(), balance(), check(), clockSql(), day(), integrity(), lock(), lockedWeek() (+8 more)

### Community 22 - "payee-screens.ts"
Cohesion: 0.15
Nodes (21): chosenDestination(), oneTimeFields(), NumberState, BankAccountRow, destinationOfKind(), needsDestination(), routeAllowed(), accountsOf() (+13 more)

### Community 23 - "Compose Service Topology"
Cohesion: 0.22
Nodes (10): depends_on, restart, volumes, migrate, condition, services, app, worker (+2 more)

### Community 24 - "balance-check-form.tsx"
Cohesion: 0.13
Nodes (20): DemoControls(), OPTIONS, RegisterAccountForm(), BalanceCheckForm(), BalanceCheckFormProps, CheckPayment, Line(), STOPPED (+12 more)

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
Nodes (26): dependencies, class-variance-authority@^0.7.1, exceljs@^4.4.0, @fontsource/noto-serif-ethiopic@5.3.0, lucide-react@^1.69.0, next@^15.2.0, nodemailer@^10.1.1, pdfkit@^0.15.2 (+18 more)

### Community 29 - "phase1.test.ts"
Cohesion: 0.05
Nodes (31): compose(), NOTES, notificationTitle(), OutboxEvent, SUBJECTS, deliver(), tick(), account() (+23 more)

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
Cohesion: 0.13
Nodes (51): Phase 1 — Company onboarding and activation, activateCompany(), addGroupGrant(), addVatRate(), admin(), audit(), clearEmailSettings(), createCompany() (+43 more)

### Community 35 - "db.ts"
Cohesion: 0.06
Nodes (48): dynamic, AccountPanel(), canDo(), Line(), Section(), AccountStatus(), CommitmentList(), commitmentSummary() (+40 more)

### Community 36 - "restore-drill.sh"
Cohesion: 0.47
Nodes (3): only(), restore-drill.sh script, stop()

### Community 40 - "backup.sh"
Cohesion: 0.70
Nodes (3): fail(), say(), backup.sh script

### Community 42 - "Deliverable 4: Accounting and concurrency analysis"
Cohesion: 0.11
Nodes (17): 10. Emergency payments (O9, U1, U5, IC2–IC6, IC11), 11. Company activation and setup (CA4, CA1; built in Phase 1), 1. Debit timing (installment level, every payment method), 2. Internal transfer: atomic debit and credit, 3. Incoming in transit (destination side), 4. Idempotency and duplicates, 5. Concurrent executions, 6. Partial execution and remaining balances (+9 more)

### Community 43 - "helpers.ts"
Cohesion: 0.05
Nodes (84): MY_COMPANIES_SQL, Tx, supplierList(), likePattern(), listRequests(), loadRequest(), maskRequest(), parseRequestFilters() (+76 more)

### Community 48 - "Deliverable 5: Test plan"
Cohesion: 0.09
Nodes (23): 10. Telebirr execution and voucher, 11. Company activation, 11a. Project decisions on the destination model (DM1–DM14), 12. Destination changes during in-progress requests, 13. Migration and backfill safety, 13a. Clean-start baseline (T5), 14. Documents and layout (D1, D2, D4, D5), 15. Release acceptance checklist (+15 more)

### Community 49 - "20261107000000_phase3_weekly_treasury/migration.sql"
Cohesion: 0.04
Nodes (58): account_balance_history(), bank_balance_history, bank_balance_history_account_id_updated_at_idx, bank_balance_history_no_change, bank_balance_history_no_truncate, update_bank_balance(), account_balance_history(), account_week_status() (+50 more)

### Community 50 - "Deliverable 6: Finance decision note — X5 and X6"
Cohesion: 0.12
Nodes (15): 1. Document purpose and status, 2. Background and relevant approved rules, 3. X5 — decision question, 4. X5 — alternatives and consequences, 5. X6 — decision question, 6. X6 — alternatives and consequences, 7. Controls that remain mandatory, 8. Finance decision record (+7 more)

### Community 51 - "destination-defects.test.ts"
Cohesion: 0.10
Nodes (27): addP(), addS(), ALL, args(), back(), balance(), change(), correct() (+19 more)

### Community 52 - "20261124000000_company_activation_corrections/migration.sql"
Cohesion: 0.09
Nodes (27): account_access_owner_setup, account_access_owner_setup_kept, account_owner_setup_guard(), admin_activate_company(), assert_company_takes_people(), company_bank_accounts_setup, company_bank_accounts_setup_guard(), company_bank_accounts_setup_kept (+19 more)

### Community 53 - "recurring/page.tsx"
Cohesion: 0.23
Nodes (14): Amount(), COLUMNS, Line(), Recurring(), STATUS_VARIANT, Template, TemplateForm(), TemplatePanel() (+6 more)

### Community 54 - "etb"
Cohesion: 0.09
Nodes (55): Accounts(), COLUMNS, FILTERS, COLUMNS, Gallery(), PAYMENTS, ROWS, Section() (+47 more)

### Community 55 - "Consolidated Finance Decision Register"
Cohesion: 0.12
Nodes (17): 10. Implementation priorities, 11. Approval-status rules, 12. Decision status and open points, 12a. Company activation (ABIG-PMS Phase 1), 12b. Destination model (ABIG-PMS Phase 2), 13. Record history, 1. Payment-letter decisions, 2. Accounting decisions (+9 more)

### Community 58 - "transfer-letters.test.ts"
Cohesion: 0.06
Nodes (40): buildIsolated(), isolatedNextEnv(), root, standaloneEnvFiles(), c, hashPassword(), bad, c (+32 more)

### Community 59 - "ABIG-PMS Phase 1: closure report"
Cohesion: 0.11
Nodes (17): 1. Result, 2. The issues, 3. Files and database objects of this task, 4. Commands and results, 5. Security and authorization, 6. Database integrity, 7. Remaining risks and observations (not changed), 8. Prerequisites for production (+9 more)

### Community 61 - "requests/[id]/page.tsx"
Cohesion: 0.11
Nodes (34): Approvals(), COLUMNS, Fact(), ReviewPanel(), Card(), DETAILS_NOTE, Fact(), INSTALLMENTS (+26 more)

### Community 62 - "9. Reversal, replacement and external recovery (N3, C3–C6)"
Cohesion: 0.15
Nodes (13): 9. Reversal, replacement and external recovery (N3, C3–C6), Balance checks and reconciliation, Example D2 — not recoverable, then reopened (O6), Example D3 — fully recovered outcome reopened (U8), Example D4 — recovery from a shared-account payment (U9), Example D — bank transfer processed, reversed, partly recovered, replaced, Example E — cheque cancelled before it was cashed, Example F — reversal leaves a shortfall (X5) (+5 more)

### Community 63 - "currentUserId"
Cohesion: 0.13
Nodes (31): GET(), GET(), notFound(), GET(), GET(), notFound(), GET(), GET() (+23 more)

### Community 64 - "one_time_payees"
Cohesion: 0.05
Nodes (39): app_one_time_reveal_company(), assert_submittable(), one_time_account_state(), one_time_payee_revise(), one_time_payees, one_time_payees_company_idx, one_time_payees_no_delete, one_time_payees_no_truncate (+31 more)

### Community 65 - "integritySql"
Cohesion: 0.06
Nodes (29): integrity(), integrity(), integritySql(), key(), integrity(), integrity(), event(), exists() (+21 more)

### Community 66 - "signed-in-frame.tsx"
Cohesion: 0.13
Nodes (17): AppShell(), accessLines(), SignedInFrame(), notificationLink(), BELL_LIMIT, BellItem, loadBell(), navFor() (+9 more)

### Community 68 - "email-settings.test.ts"
Cohesion: 0.07
Nodes (31): Phase 4 — Installment-level execution (ledger), encryptMailSecret(), encryptWith(), mailKeyProblem(), EMAIL_SECURITY, EmailSecurity, EmailSettingsInput, emailSettingsProblem() (+23 more)

### Community 69 - "roles"
Cohesion: 0.22
Nodes (17): app_permitted_companies(), permissions, role_permissions, roles, app_member_companies(), app_member_permitted_companies(), app_permitted_companies(), company_directory() (+9 more)

### Community 70 - "reports/page.tsx"
Cohesion: 0.13
Nodes (39): Phase 7 — Internal transfers and reporting separation, setCompany(), exact(), GET(), money(), shown(), Reports(), resolveCompany() (+31 more)

### Community 71 - "admin_update_user_identity"
Cohesion: 0.29
Nodes (5): admin_clear_email_settings(), admin_email_transport(), admin_record_email_test(), email_settings, worker_email_settings()

### Community 72 - "tax.ts"
Cohesion: 0.18
Nodes (28): amountFields(), AdjustForm(), AdjustFormProps, AdjustTax, AmountEntry(), AmountEntryInitial, InstallmentInitial, row() (+20 more)

### Community 73 - "Removing the old treasury engine"
Cohesion: 0.33
Nodes (5): Deployment approach: a fresh installation, Installing on the new server, Removing the old treasury engine, Safety checks in the migration, What the migration removes

### Community 74 - "letter-actions.ts"
Cohesion: 0.10
Nodes (24): act(), createLetterTemplate(), deleteLetterTemplate(), generateTransferLetter(), q(), updateLetterTemplate(), message(), translate() (+16 more)

### Community 75 - "Page"
Cohesion: 0.10
Nodes (29): signIn(), Browser, Page, pause(), firstSignIn(), shot(), signIn(), amount() (+21 more)

### Community 76 - "overview/page.tsx"
Cohesion: 0.12
Nodes (43): cells(), COLUMNS, Partial(), WeekOverview(), LIMITED, Reconciliation(), CorrectStatement(), ReviewDecision() (+35 more)

### Community 77 - "rows"
Cohesion: 0.03
Nodes (86): audits(), reveal(), account(), activated(), active(), auditOf(), blocked(), commit() (+78 more)

### Community 78 - "company-logo.ts"
Cohesion: 0.14
Nodes (21): CompanyLetterSettings(), ADAM7, assertPdfkitCanDraw(), bad(), crc32(), CRC_TABLE, inspectImage(), isJpeg() (+13 more)

### Community 79 - "company-logos.test.ts"
Cohesion: 0.14
Nodes (14): ABIG, call(), current(), env, LOGO, Redirected, upload(), chunk() (+6 more)

### Community 80 - "admin/page.tsx"
Cohesion: 0.07
Nodes (63): Activity(), AddAction(), Admin(), Companies(), Email(), Field(), Panel(), People() (+55 more)

### Community 81 - "scripts"
Cohesion: 0.15
Nodes (12): description, name, private, scripts, build, dev, install:app, migrate (+4 more)

### Community 82 - "saveNewRequest"
Cohesion: 0.18
Nodes (15): afterSave(), applyDraftEdits(), createAndScheduleRequest(), createAndSubmitRequest(), createRequest(), notSubmittedMsg(), saveAndScheduleDraft(), saveAndSubmitDraft() (+7 more)

### Community 83 - "company_memberships"
Cohesion: 0.23
Nodes (14): company_memberships, app_member_companies(), assert_role_company_limit(), company_role_users(), membership_roles, memberships_reactivate, memberships_reactivate_guard(), roles_limit_change_guard() (+6 more)

### Community 84 - "Button"
Cohesion: 0.13
Nodes (36): Password(), DemoConfirm(), EditTemplate(), NewTemplate(), LetterTemplates(), TemplateForm(), Login(), EditRequest() (+28 more)

### Community 85 - "20261027000000_treasury_refactor/migration.sql"
Cohesion: 0.13
Nodes (9): account_owner_company(), app_can_snapshot(), app_related_companies(), membership_roles_limit, membership_roles_limit_guard(), payment_request_account_guard(), payment_requests_debit_account_guard, roles_limit_change (+1 more)

### Community 86 - "Manual paper emergency procedure (release of 26 November 2026)"
Cohesion: 0.20
Nodes (9): 1. When it may be used (IC2), 2. Who, 3. What must exist before go-live (readiness, `05` §15 item 11), 4. Steps for one emergency payment, 5. The emergency record (minimum, `01` §6e), 6. After the emergency, 7. Preventing a double payment (no application support in this release), 8. Not covered by this release (+1 more)

### Community 87 - "supplier_bank_details"
Cohesion: 0.03
Nodes (134): supplier_bank_details, suppliers, banks, app_person_active_for(), assert_method_fits_account(), assert_submittable(), company_bank_accounts_wallet_phone, payment_request_cash_processed() (+126 more)

### Community 88 - "destinations.ts"
Cohesion: 0.17
Nodes (20): DestinationSelect(), EditDestination(), KINDS, OneTimeFields(), OneTimeInitial, bankOptionSql(), defaultDestination(), defaultOneTime() (+12 more)

### Community 89 - "voucher.ts"
Cohesion: 0.11
Nodes (28): Phase 3 — Telebirr reference and voucher, GET(), TYPES, logoBytes(), oneTimeLabel(), cellAmount(), cents(), destination() (+20 more)

### Community 92 - "auth.ts"
Cohesion: 0.09
Nodes (53): Phase 6 — Templates, numbering and bank transfer letters, Security(), back(), changePasswordAction(), disableMfaAction(), enableMfaAction(), loginAction(), logoutAction() (+45 more)

### Community 93 - "mobile-nav.tsx"
Cohesion: 0.24
Nodes (13): Brand(), MobileNav(), ICONS, SidebarNav(), Sidebar(), Sheet(), SheetContent(), SheetDescription() (+5 more)

### Community 94 - "07-finance-decision-register.md"
Cohesion: 0.15
Nodes (9): ABIG FMS — Bank Transfer Letters, Telebirr Vouchers and Internal Transfers, ABIG Payments & Letters System, Amount in words: changed on instruction, to be confirmed against R1, Assumptions, Changing the samples, Company-specific points to confirm, Files, Review items: Finance decides or supplies in the sample-letter acceptance (+1 more)

### Community 95 - "prisma-schema.test.ts"
Cohesion: 0.19
Nodes (7): block(), col(), colOf(), Field, Model, SCHEMA, unsupported()

### Community 96 - "app-shell.tsx"
Cohesion: 0.24
Nodes (11): switchUser(), ShellProps, CompanySwitcher(), SwitcherSelect(), DevBanner(), Header(), label(), TableLabels() (+3 more)

### Community 97 - "access-withdrawal-race.test.ts"
Cohesion: 0.25
Nodes (12): attempt(), connect(), draft(), granted(), held(), must(), noStranded(), raced() (+4 more)

### Community 98 - "recurring_payment_templates"
Cohesion: 0.15
Nodes (18): confirm_request_amount(), generate_recurring_requests(), recurring_assert_usable(), recurring_payment_templates, recurring_template_save(), recurring_template_set_active(), recurring_templates_company_idx, recurring_templates_due_idx (+10 more)

### Community 99 - "Migration and recovery procedure"
Cohesion: 0.18
Nodes (9): 1. Before: the backup, 2. Migrate and verify, 3. If a migration fails, 4. Decision points, 5. Restore, 6. After a restore, 7. The approved list of known gaps, Migration and recovery procedure (+1 more)

### Community 100 - "20261118000000_payment_request_tax/migration.sql"
Cohesion: 0.08
Nodes (21): admin_update_company(), assert_submittable(), admin_vat_rate_add(), admin_vat_rate_set_active(), admin_vat_rate_set_default(), admin_vat_rate_update(), admin_withholding_update(), assert_submittable() (+13 more)

### Community 101 - "fails"
Cohesion: 0.14
Nodes (20): oneTimeMobileSql(), reviewQueue(), state(), fails(), args(), change(), correct(), enter() (+12 more)

### Community 102 - "notification-bell.tsx"
Cohesion: 0.36
Nodes (13): NotificationBell(), OpenButton, THEME_KEY, ThemeMenuItem(), initials(), UserMenu(), DropdownMenu(), DropdownMenuContent() (+5 more)

### Community 103 - "page-loading.tsx"
Cohesion: 0.28
Nodes (9): Loading(), Loading(), Loading(), Loading(), Loading(), Bone(), HeaderBones(), PageSkeleton() (+1 more)

### Community 104 - "requests.ts"
Cohesion: 0.09
Nodes (26): NewRequestForm(), Step(), EditPayee, ScheduleField(), DestinationOption, METHODS_FOR_KIND, ACTION_LABEL, AdjustmentRow (+18 more)

### Community 105 - "ABIG-PMS Phase 2: request for an independent review"
Cohesion: 0.33
Nodes (5): ABIG-PMS Phase 2: request for an independent review, Report, Rules, What to review, What to verify, each with evidence

### Community 106 - "transfer-letters.test.ts"
Cohesion: 0.14
Nodes (32): saveLetterWording(), HistoryRow, StandardWording(), STATUS, amountFigure(), amountInWords(), below1000(), div() (+24 more)

### Community 107 - "ABIG-PMS Phase 2: independent review and corrections"
Cohesion: 0.15
Nodes (12): 1. Findings and corrections, 2. Tests first, 3. Results on the final files, 4. What remains, 5. Git, ABIG-PMS Phase 2: independent review and corrections, Decisions of the project user, Fault check (+4 more)

### Community 108 - "Deliverable 3: Data migration and compatibility plan"
Cohesion: 0.12
Nodes (18): 0. Migration targets (M3), 10. Template approval state, 11. Internal transfers, ledger and reconciliation, 12. Review list produced by the rehearsal, 1. `destination_type` on payment requests, 2. Recurring payment templates, 3. Destination rows, 4. Destination verification status (maker-checker removal) (+10 more)

### Community 109 - "Bank transfer letters (01 §8–§11, 02 Phase 6)"
Cohesion: 0.33
Nodes (5): Bank transfer letters (01 §8–§11, 02 Phase 6), Blocked until recorded (Finance or project decisions), Installments: what a letter is today, Not implemented (separate phases), What exists

### Community 110 - "Operations guide"
Cohesion: 0.27
Nodes (10): ops/backup.sh, Go-live checklist, /api/health, Money integrity check (ops/verify-integrity.sql), Known limits, Operations guide, Restore drill (ops/restore-drill.sh), ABIG Finance (+2 more)

### Community 111 - "Deliverable 2: Technical implementation plan"
Cohesion: 0.15
Nodes (13): 0. Decisions and remaining dependencies, 0a. Implementation gate: GO/NO-GO (T5), 10. Implementation readiness assessment, 1. Phase order, 1a. System Administrator authority (SA), applies to every phase, 1b. Delivery priority and first usable release, 9. Risks and open design questions, Deliverable 2: Technical implementation plan (+5 more)

### Community 112 - "2. Questions raised, and the owner's answers"
Cohesion: 0.13
Nodes (14): 1. Approved and available, 2. Questions raised, and the owner's answers, 3. Open Finance decisions and their effect, 4. Technical prerequisites and dependencies, 5. Recommended order (each step its own review; nothing starts without authorization), 6. Deferred, and risks, ABIG-PMS Phase 2: readiness handover, Question 1 — A changed destination on an AUTHORIZED request before Phase 4 (+6 more)

### Community 113 - "company-setup-integrity.test.ts"
Cohesion: 0.15
Nodes (20): account(), activated(), active(), added(), commit(), deactivated(), env, failed() (+12 more)

### Community 116 - "ABIG-PMS Phase 2: closure report (destinations)"
Cohesion: 0.12
Nodes (16): 10. Security and financial integrity, 11. Remaining risks, limits and open decisions, 12. Documents, 13. Git, 1. What was built, 2. Migrations, 3. Application areas changed, 4. One-time payees (design A, approved by the project user on 25 November 2026) (+8 more)

### Community 117 - "destination-search.test.ts"
Cohesion: 0.09
Nodes (22): ACCOUNTANTS, as(), AUTHORIZERS, barred(), Book, current(), lineage(), n() (+14 more)

### Community 119 - "One-time payees in Phase 2: proposed design"
Cohesion: 0.20
Nodes (9): Audit, Compatibility, Data model (A), Decision, One-time payees in Phase 2: proposed design, Safeguards, Two designs, What exists today (+1 more)

### Community 122 - "Payment destination integration (ABIG-PMS Phase 4)"
Cohesion: 0.22
Nodes (8): Choosing a bank account, Notices, Payment destination integration (ABIG-PMS Phase 4), Recurring payments, Tests, The migration, Through the workflow, What a request records

### Community 123 - "Deployment runbook: ABIG-PMS (Phase 1, Phase 2, bank transfer letters)"
Cohesion: 0.20
Nodes (9): 0. Prerequisites, 1. Build and test the release candidate (isolated), 2. Configuration, 3. First deployment (empty database), 4. Upgrade of an existing database (this release), 5. Failure, rollback and forward fix, 6. Operation, 7. Production configuration checklist (sign-off) (+1 more)

### Community 124 - "bootstrap-admin.mjs"
Cohesion: 0.33
Nodes (5): b, c, [email, ...nameParts], name, temp

### Community 126 - "page-loading.test.ts"
Cohesion: 0.10
Nodes (21): dynamic, metadata, RootLayout(), NavigationProgress(), Progress(), ProgressBar(), BrandSplash(), AnchorLike (+13 more)

### Community 128 - "theme.test.ts"
Cohesion: 0.28
Nodes (7): channel(), contrast(), css, luminance(), SHAPES, TEXT, themes

### Community 129 - "Docker Compose deployment"
Cohesion: 0.40
Nodes (5): Encryption key (APP_ENCRYPTION_KEY), Docker Compose deployment, Migration runner (ops/migrate.mjs), Sign-in security policy, Built-in sign-in

### Community 132 - "Testing guide"
Cohesion: 0.40
Nodes (6): Demo people, Local test copy setup, Testing guide, Things to try to break, UI and UX checklist, Workflow scenarios

### Community 133 - "outbox.ts"
Cohesion: 0.50
Nodes (4): every(), log(), pool, send

### Community 134 - "20261027000000_treasury_refactor"
Cohesion: 0.33
Nodes (6): company_bank_account_access, Legacy status and role mapping, 20261027000000_treasury_refactor, update_bank_balance(), availableBalance (currentBalance - reservedBalance), Shared bank accounts

### Community 135 - "transfer-letter.ts"
Cohesion: 0.12
Nodes (30): Wording, common, LETTER_STARTERS, letterConfig(), TemplateRow, WordingRow, generateLetter(), images() (+22 more)

### Community 142 - "company_bank_accounts"
Cohesion: 0.07
Nodes (33): company_bank_accounts, wf_set_state(), mark_authenticated_paid_at_go_live(), outbox_recipients(), payment_request_funds_guard(), payment_requests_invoice_once, record_execution(), register_bank_account() (+25 more)

### Community 153 - "treasury.ts"
Cohesion: 0.32
Nodes (11): addReconciliationLine(), lockWeek(), matchPayment(), recordExecution(), recordFigure(), removeReconciliationLine(), returnReconciliation(), run() (+3 more)

### Community 163 - "bank-accounts.ts"
Cohesion: 0.13
Nodes (16): Checks, For Phase 4, Model, Not changed, Rules, Screens, Vendor bank accounts (ABIG-PMS Phase 3), revealAccountNumber() (+8 more)

## Knowledge Gaps
- **19 isolated node(s):** `RFC-6238`, `/api/health`, `Money integrity check (ops/verify-integrity.sql)`, `Migration runner (ops/migrate.mjs)`, `Local test copy setup` (+14 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1053 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **26 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `setupDb()` connect `helpers.ts` to `company-logos.test.ts`, `app/page.tsx`, `phase1-closure.test.ts`, `actAs`, `payees.test.ts`, `weekly-treasury.test.ts`, `test-db.mjs`, `phase1.test.ts`, `Deliverable 5: Test plan`, `destination-defects.test.ts`, `transfer-letters.test.ts`, `integritySql`, `email-settings.test.ts`, `tax.ts`, `overview/page.tsx`, `rows`, `company-logos.test.ts`, `prisma-schema.test.ts`, `access-withdrawal-race.test.ts`, `fails`, `company-setup-integrity.test.ts`, `destination-search.test.ts`?**
  _High betweenness centrality (0.051) - this node is a cross-community bridge._
- **What connects `RFC-6238`, `/api/health`, `Money integrity check (ops/verify-integrity.sql)` to the rest of the system?**
  _19 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `users` be split into smaller, more focused modules?**
  _Cohesion score 0.03016528925619835 - nodes in this community are weakly interconnected._
- **Why does `Deliverable 5: Test plan` connect `Deliverable 5: Test plan` to `helpers.ts`, `07-finance-decision-register.md`?**
  _High betweenness centrality (0.047) - this node is a cross-community bridge._
- **Should `payees/page.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.13902439024390245 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `helpers.ts` to `theme.test.ts`, `company-logos.test.ts`, `devDependencies`, `app/page.tsx`, `phase1-closure.test.ts`, `actAs`, `payees.test.ts`, `loading-states.test.ts`, `weekly-treasury.test.ts`, `test-db.mjs`, `phase1.test.ts`, `db.ts`, `destination-defects.test.ts`, `transfer-letters.test.ts`, `integritySql`, `signed-in-frame.tsx`, `email-settings.test.ts`, `tax.ts`, `letter-actions.ts`, `overview/page.tsx`, `rows`, `company-logos.test.ts`, `voucher.ts`, `auth.ts`, `prisma-schema.test.ts`, `access-withdrawal-race.test.ts`, `fails`, `company-setup-integrity.test.ts`, `destination-search.test.ts`, `page-loading.test.ts`?**
  _High betweenness centrality (0.043) - this node is a cross-community bridge._
- **Should `withUser` be split into smaller, more focused modules?**
  _Cohesion score 0.12446717817561807 - nodes in this community are weakly interconnected._