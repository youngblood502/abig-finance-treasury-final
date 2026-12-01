# ABIG-PMS Phase 2: closure report (destinations)

25 November 2026. Branch `treasury-phase1`, working tree on top of `cdd5147`; **nothing of Phase 2 is committed, pushed, merged, tagged or deployed.**
Everything was done on the disposable test server (`127.0.0.1:55432`, databases `abig_test_*`). `abig_treasury` was not read, migrated, changed or tested against.

**Read with `PHASE2-REVIEW-REPORT.md`.** This report is the state before the independent review; the review found defects in it (vouchers, DM11, DM12, the release gate) that are corrected since. Where the two differ, the review report holds, its results included.

**Neither Phase 1 nor Phase 2 is production-ready.** The production prerequisites (`PHASE1-CLOSURE-REPORT.md` section 8, register `07` §9), the last-administrator risk (R5) and sample-letter acceptance (R3) stay open.

## 1. What was built

| Part | Built | Where |
|---|---|---|
| **2a Structure** | Five kinds of identifier kept apart: bank account, Telebirr short code, Telebirr mobile, branches (English and Amharic), a bank's Amharic name. Short code: required, no whitespace, no other rule. Existing requests and recurring payments got their kind from what they point to, never by a guess | M5; supplier, person, account and bank-name screens |
| **2b Routes** | Bank → bank account or short code, **never a mobile**. Wallet → bank account, short code or mobile. Cash and cheque → no destination. Enforced by checks on the tables, in the functions, in the server actions and in the forms; also for recurring payments | M6; request, edit and recurring forms |
| **2c Current destinations** | One current version of each payee and kind; entering details makes them current at once. Verification of details is gone: no policy, function, column right or screen is left for it. Old statuses stay readable as history. Audit with old and new values; notices to Finance Managers; warning for a number already in use | M7 |
| **2d Request review** | Only the edited request moves. Reserved and verified requests return to reserved with their reservation; authorized ones are held until two others verify and authorize; scheduled ones keep state and date. Other requests on earlier details are shown, and neither approved nor sent until changed or confirmed. Deactivated details are never confirmed | M7 (same transaction as 2c), M9 |
| **2e Visibility** | Full identifiers for whoever may see the record; shared company accounts need full access. Encryption at rest stays; seeing a number is not audited | M8 |
| **One-time payees** | Design A (section 4) | M9 |

Not built: anything of Phases 3, 4, 4a and later.

## 2. Migrations

Forward-only, new, after `20261124000200`. M1–M4 are unchanged.

| # | Migration | Purpose |
|---|---|---|
| M5 | `20261125000000_destination_structure` | Kinds, short codes, branches, bank names, `destination_type` with its backfill |
| M6 | `20261125000100_destination_routes` | The routes as table checks and functions; recurring payments |
| M7 | `20261125000200_current_destinations` | Current versions, end of detail verification, request review, hold, confirmation, DM12. **One transaction: no moment has neither the old control nor the new one** |
| M8 | `20261125000300_identifier_visibility` | Who sees full identifiers |
| M9 | `20261125000400_one_time_destinations` | One-time payees, design A |

Each stops before changing anything if run twice, out of order, or over data it cannot read.

## 3. Application areas changed

- Screens: suppliers, people, accounts, approvals, request list, request page, new and edit request, recurring payments, vouchers and reports.
- `src/app/actions.ts`: destination choice, change, confirmation, one-time correction, bank names, branches. Removed: verify, reject and "use active details".
- `src/lib/destinations.ts` and `src/components/requests/destination-field.tsx` are new. Nothing is preselected that is not there.
- Notices (`SUPPLIER_DESTINATION_CHANGED`), error texts, dashboard (no "details waiting for verification" any more).
- `prisma/schema.prisma` regenerated; `prisma/seed.sql`; `ops/verify-integrity.sql` (new checks); `ops/destination-review.sql` (new: what a person must look at).

## 4. One-time payees (design A, approved by the project user on 25 November 2026)

`PHASE2-ONE-TIME-PAYEE-DESIGN.md`. `one_time_payees` stays append-only: no row is changed and no trigger switched off. A correction after submission is a new row that names the one it replaces, with a reason;
a row is corrected at most once, so the chain has one end. The request keeps the old row, is shown and blocked, until an Accountant moves it to the end of its own chain (reviewed again as any change) or the old one is confirmed.
Class (business or individual) is required for new rows; old rows stay unclassified and are listed. A Telebirr payment to an old row uses its phone, as before. A correction is refused for cash and cheque, and after sending.

## 5. Decisions and where they are

| Decision | Built in | Tested in |
|---|---|---|
| DM1 hold kept, all payees, no balance entry | `wf_change_destination`, `destination_review`, `record_execution` | `destinations` (AUTHORIZED), `one-time-destinations`, e2e |
| DM2 only the edited request; others blocked until changed or confirmed | `destination_state`, `assert_request_destination`, `wf_confirm_destination` | `destinations`, `one-time-destinations`, e2e |
| DM3 Finance Managers of every linked company; changed since the last payment | `supplier_change_recipients`, `request_supplier_changed` | `destinations`, `notification-events` |
| DM4 shared accounts: full access only | `app_can_reveal_account`, `app_account_shared` | `account-numbers`, e2e |
| DM5 inactive companies; scheduled keeps state and date | `wf_change_destination` | `destinations`, `one-time-destinations` |
| DM6 administrator conflicts of interest (U3): separate | Not built. Existing administrator rules unchanged | existing tests, unchanged |
| DM7 same number: allowed, warned, audited | `destination_in_use`, `*_detail_shared`, `one_time_shared` | `destinations`, `destination-actions`, e2e |
| DM8 nothing preselected that is not there | `src/lib/destinations.ts`, `destination_type` empty on drafts | `destinations`, `destination-actions`, e2e |
| DM9 Accountants and administrators enter bank Amharic names | `bank_set_amharic_name` | `destinations` |
| DM10 an Accountant changes a held request | `wf_change_destination` | `destinations`, `supplier-bank-actions`, e2e |
| DM11 authorized: only if unusable, never once sent | `wf_change_destination`, `one_time_payee_correct` | `destinations`, `one-time-destinations` |
| **DM12** (decided during the build) whoever entered or chose a destination neither verifies nor authorizes that request, administrators included | `assert_destination_independent`, `app_actionable_requests` | `destinations`, `one-time-destinations`, `phase3`, `supplier-bank-deactivation` |

### Assertions that changed
No test was deleted to pass. Assertions of rules a decision replaced were rewritten to the new rule, with the decision named in the test:
- "a second person verifies details", "unverified details are refused", `VERIFIED`/`PENDING`/`SUPERSEDED` as a control → DM2 (`payees`, `payee-screens`, `phase2`, `one-time-payees`, `account-numbers`, `supplier-bank-actions`, `supplier-bank-deactivation`, `supplier-tin`, `recurring-payments`, `weekly-treasury`, `voucher-export`).
- who replaces deactivated details, and when → DM10, DM11 (`supplier-bank-actions`, `supplier-bank-deactivation`).
- who is told of new details → DM3 (`notification-events`).
- who sees full numbers, and the audit of seeing one → Q1 and DM4 (`account-numbers`).
- a reviewer who moved a request to other details may verify it → DM12 (`phase3`, `supplier-bank-deactivation`).
- mechanical only (required new columns, number of migrations, class of a one-time payee): `account-activation`, `company-activation`, `company-repair`, `company-setup-integrity`, `legacy-removal`, `phase1-closure`, `recovery-rehearsal`, `company-onboarding.e2e`, `helpers`.

## 6–9. Results

### 6. Tests
Final run, on the files as they are (checksum of `src`, `tests`, `prisma` and `ops` the same before and after):

| Command | Result |
|---|---|
| `npm run testdb:status` | all safety checks passed |
| `npm test` | exit 0. **75 files, 1327 tests, all passed**, 0 failed, 0 skipped; 1938 s |
| `npm run test:e2e` | exit 0. **26 of 26 passed** (section 8) |

Before Phase 2: 71 files, 1207 tests, all passed. New: `destinations` (70), `one-time-destinations` (28), `destination-actions` (12), `destinations-migration` (9), and `recovery-rehearsal` 6 → 7.

**Earlier complete run, reported as it was:** exit 1; 1316 passed, 1 failed, 8 skipped (two files).
- `phase1-migration` (8 skipped): a fault of the test helper made in this phase (`mk` named a column that a schema from before payment methods does not have). Corrected in `tests/helpers.ts`.
- `supplier-permissions`, one test: 5 s timeout under load (normally 0.3 s). Nothing was changed; no timeout was raised. It passed alone and in the final run. `weekly-concurrency` and `reconciliation-screens` had done the same in an earlier run.

### 7. Build, type-check, lint
| Command | Result |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npm run build:isolated` | exit 0; no `.env` file in the output |
| `npm run build`, with every database variable pinned to an address nothing answers | exit 0; the `.env` copies Next.js makes were removed |
| Lint | **none is configured**, so none was run |

### 8. Browser (real browser, real application, test databases)
- `destinations.e2e` 11 of 11: entering a short code; the warning; the form's offer and default; a short-code payment through all steps; changed details shown and blocked; hold, two reviews and sending; change back to reserved; confirmation; one-time payee entered and corrected; numbers of shared and unshared accounts; phone width; no browser error. Pictures of the form, the held payment, a correction and the phone page were looked at.
- `company-onboarding.e2e` 15 of 15 (Phase 1's, unchanged but for the class of a one-time payee).
- **Earlier run, reported as it was:** 24 of 26. Two onboarding tests waited 60 s for "Roles saved." on a page whose frame had loaded and whose content had not. It did not happen again alone (15 of 15) nor in the final run (26 of 26).
  The review reproduced it, also on Phase 1's code (finding 8): it is not the computer's memory, as first supposed here.

### 9. Migration and recovery
- `destinations-migration` (9): the five migrations over old data of every kind and state. No existing value changes, no trigger stays off; each request has the kind its details have, and none is guessed; out of order, twice, over data that cannot be read, and failing in the middle each leave nothing behind; payments under way go on by the new rules; the previous application fails safely.
- `recovery-rehearsal` (7, real scripts and a real `pg_dump`): nine migrations from the state before Phase 1; a failure in the third Phase 2 migration leaves all of the old control and none of the new one; restore and resume.
- `backup-restore` 48 of 48; `prisma-schema` 9 of 9 (the schema file agrees with the database).
- `ops/verify-integrity.sql`: 74 checks on 11 databases after the final run. 70 report 0. Four report the **seed companies** that were active before the activation rule, as in Phase 1. One database has a fifth (a paid payment without a matched line) that its test makes on purpose by marking a payment paid directly.
- Not rehearsed: production volumes, another server, encrypted backups.

## 10. Security and financial integrity

- Every rule is in the database, behind the application: routes and presence of a destination as table checks; ownership, currency and independence in the functions; the application's role has no UPDATE on any payment detail and no INSERT on people's or one-time rows.
- Detail rows stay immutable. The only change to one is its `is_current`, made by the guard itself inside the insert of its successor; it cannot be set by a statement.
- A new version and an approval or a sending of the version before take the same row: one waits, and nothing goes through to details that are no longer current (tested with concurrent connections).
- No change of destination touches a reservation, a debit or the balance log (compared before and after in every state).
- Approvals stay with three different people; DM12 adds to them and takes nothing away. No administrator rule was changed.
- Full numbers come only from the reveal functions; they are not in audit entries, notices, reports or logs. A group reporter gets none.
- New functions: none is executable by everybody; the internal ones not by the application either (tested for each).

**Review.** The five migrations and the rights of the application's role were read again line by line after the build; no defect was found. This review was made by the implementer. **An independent review by someone else is still needed.**

**Fault check.** 24 faults were put into the migrations one at a time (routes, DM1–DM4, DM7, DM11, DM12 at each step, confirmation, one-time chain, sent payments, backfill). 20 were caught at first. Four were not, though each rule was in place:
the table check on a missing kind, own wallets' short codes in the warning, DM12 for a one-time correction that somebody else chose, and the backfill of a replaced version. A test was added for each, and all 24 are now caught. The migrations were restored and their checksums compared.

## 11. Remaining risks, limits and open decisions

| # | Observation | Severity | Recommendation |
|---|---|---|---|
| P2-1 | **Corrected (DM13, release gate):** pending or rejected details do not become current by the release | — | `OPERATIONS.md` |
| P2-2 | Open requests on an earlier version than that become blocked until changed or confirmed | Medium, operational | Announce; the same list names them |
| P2-3 | The previous application does not work on the new schema (it fails safely and changes nothing) | Medium | Downtime, as in `OPERATIONS.md`; nine migrations are pending for a release (four of Phase 1, five of Phase 2) |
| P2-4 | Suppliers are shared by the group: an Accountant of any company changes their details at once, and every member of any company sees their full numbers | Medium; accepted (Q1, DM3) | Notices, "changed since the last payment" and DM12 are the controls; include in training |
| P2-5 | With few people DM12 may leave nobody who can verify or authorize a request | Medium, operational | Who enters details should not be the only Verifier or Authorizer |
| P2-6 | A held payment can still be recorded as processed or paid by the balance-check tick or reconciliation, because the bank may have sent it (existing rule) | Low; existing | Leave; it is audited |
| P2-7 | A reviewer may still move a supplier request to other details of that supplier by an adjustment (existing); DM12 then bars them from both steps | Low | Leave |
| P2-8 | People's details have no "deactivated" state; enter new ones instead | Low | Owner's decision if wanted |
| P2-9 | One-time entries are compared with registered payees and own wallets only, not with each other | Low | Leave; paying one person twice is two entries |
| P2-10 | Drafts and cancelled requests may have no kind of destination (differs from `02`'s check; needed by DM8) | Low | Recorded in `02`, "As built" |
| P2-11 | Deactivating a supplier's current version leaves no current usable one until another is entered; existing and intended | Low | — |
| P2-12 | Blank page after a save: reproduced in the review, also on Phase 1; finding 8, a separate change | Medium | Investigate separately |
| P2-13 | No lint is configured in this project | Low | Separate change |

Open: R5 (last administrator), R1, the timing of U3, Finance P4–P9 and P15–P19, sample letters, the production prerequisites. None was decided or assumed here.

## 12. Documents

Updated: `payments-letters/01`–`05`, `07` (DM12, design A, authorization of Phase 2, "As built"), `OPERATIONS.md` (release of Phase 2), `RECOVERY.md`, `TEST-GUIDE.md`, `README.md`, `PHASE2-HANDOVER.md`. New: `PHASE2-ONE-TIME-PAYEE-DESIGN.md` and this report.

## 13. Git

Branch `treasury-phase1`, HEAD `cdd5147` (Phase 1). Nothing staged, nothing committed.
- 66 tracked files changed: 62 in `abig-finance` (1019 insertions, 716 deletions) and 4 in `graphify-out` (rebuilt). No file deleted.
- 20 untracked: 17 of Phase 2 (five migrations, `ops/destination-review.sql`, `destination-field.tsx`, `destinations.ts`, six test files, three documents) and three that are not part of it and were not touched: `docs.rar`, `docs.zip`, `phase1-review.patch` (checksums as before).
- M1–M4 byte for byte as committed. `.claude/launch.json`, letter templates and PDFs unchanged. `git diff --check` is clean outside the generated graph report. No credential in the changes.
