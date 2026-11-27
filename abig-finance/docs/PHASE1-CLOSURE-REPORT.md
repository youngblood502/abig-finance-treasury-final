# ABIG-PMS Phase 1: closure report

24 November 2026. Branch `treasury-phase1`, on top of `45348ef`. Everything below was done on the disposable test server (`127.0.0.1:55432`, databases `abig_test_*`).
The real `abig_treasury` database was not read, migrated, changed or tested against. Nothing was deployed, pushed, merged or tagged.

**Phase 1 is not production-ready.** The mandatory production checks (section 8) are outstanding, and sample-letter acceptance is still pending.

## 1. Result

| # | Issue | Class |
|---|---|---|
| 1 | P21 with several people in one statement and concurrent changes | **Fixed and verified** |
| 2 | Exact P21 recipients | **Fixed and verified** |
| 3 | P21 reason visible to system administrators only | **Fixed and verified** |
| 4 | Payments under way while a company is inactive | **Verified; no correction was needed** |
| 5 | P22 hold and retry | **Fixed and verified** |
| 6 | Backup and restore integrity | **Fixed and verified** on the test server. **Requires production operational verification**: volumes, another server, encrypted backups, object storage, duration |
| 7 | Migration and application compatibility | **Verified and documented**. **Requires production operational verification**: the downtime and the order of the release |

Not fixed: none of the seven. Requires a Finance decision: none of the seven. Observations that were not changed, some of which the owner may want to decide: section 7.

## 2. The issues

"M4" is the new migration `20261124000200_person_deactivation_hardening`. The three migrations before it were not edited.

### Issue 1. Several people, and changes at the same moment
**Root cause.** (a) The trigger worked row by row, and a later check ran at commit: when two people were deactivated in one statement and neither alone made the difference, the
statement was refused instead of the company being deactivated. (b) The deactivation locked the companies that existed when it began: a company created, staffed and activated
while it was open stayed active without its Verifier. (c) Found during the last review: whether the caller is an administrator was checked before the wait for the lock and not after,
so two administrators who deactivated each other at the same moment both succeeded and none was left. All three were reproduced first.
**Correction.** M4: one statement-level trigger `users_companies_deactivated` (`people_status_changed`) judges all people of a statement together and replaces the row trigger,
`users_setup` and `users_setup_kept`. `company_setup_lock` takes one advisory lock before the company rows (exclusive for a person, a role or its permissions; shared for a company).
`company_setup_people`, `company_setup_failures` take several people. All or nothing; order of locks fixed, so no deadlock.
`admin_deactivate_user` and `admin_reactivate_user` ask again, once they hold the lock, whether the caller is an administrator; the rule itself is the same.
**Tests.** In `tests/phase1-closure.test.ts`: every form of bulk statement, mixed deactivate/reactivate, refusal as a whole, each kind of race, two administrators against each other, forty mixed changes at once.

### Issue 2. Who is told (P21)
**Root cause.** One list served P21 and P22, left out Inputters, and read memberships with the transaction's start time, so a person added while the transaction waited was not told.
**Correction.** M4: `company_deactivation_recipients` (active system administrators; the company's active Inputters, Verifiers, Authorizers and Finance Managers; each once; by the clock)
and, apart from it, `schedule_hold_recipients` for P22. Someone who is inactive when the notice is delivered is left out.
**Tests.** 7: the exact set, duplicates, ended and not yet begun memberships, empty groups, several companies, the moment it is decided, and that P22's list differs.

### Issue 3. The reason
**Root cause.** The audit entry could be read by the person who acted even after they stopped being an administrator, and nothing stopped the application's role from writing such an entry or giving it a company.
**Correction.** M4: `audit_restricted`, new read and insert policies on `audit_events` (administrators only; only the database writes it), constraint `audit_events_restricted_chk` (no company).
The reason is in one place only: that entry. It is mandatory and cannot be changed or removed. Two new integrity checks find a missing rule or an entry that names a company.
**Tests.** 8 for every reader, every column of every table a non-administrator may select, reports, download, notices, mails, refusals, other database logins; 1 for the integrity checks.

### Issue 4. Payments under way
**Finding.** RESERVED, VERIFIED and AUTHORIZED requests go on to execution, reconciliation and PAID under the usual people and checks; nothing new can be created, submitted, scheduled or released;
nothing is cancelled. The behaviour agrees with the approval. No code was changed.
**Tests.** 6, through every state and the ways a request may end, shared accounts in both directions, and the workers.

### Issue 5. Hold and retry (P22)
**Root cause.** The notice was tied to the text of the reason: a second inactive period without a worker run between gave no notice, and an overwritten reason gave a second one.
**Correction.** M4: `payment_requests.schedule_held_version` records the inactive period already told; `release_scheduled_requests` writes one notice for each.
**Tests.** 6, with the worker's own login, three workers at once, and every ordinary check on retry.

### Issue 6. Backup and restore
**Root cause.** The manifest held counts. Equal counts with other content passed; the manifest was not taken in the snapshot of the dump; the known setup gaps were approved by the backup itself.
**Correction.** `ops/backup.sh` and `ops/restore-drill.sh` rewritten; new `ops/backup-manifest.sql`, `ops/setup-gaps.sql`. One snapshot for dump and manifest; content hash of every table; sequences, safeguards,
integrity checks, gaps, migrations and every file compared; optional signature with a key kept elsewhere; gaps accepted only if exactly those of a list whose SHA-256 is supplied
separately; anything missing, malformed, changed or unsigned fails with its own exit code. Nothing is left behind after a failure.
**Tests.** 48 in `tests/backup-restore.test.ts` with the real scripts; 6 in `tests/recovery-rehearsal.test.ts`.

### Issue 7. Compatibility
**Finding.** The previous application on the new schema fails safely (it cannot edit or activate a company or deactivate a person, changes nothing, bypasses nothing) but is not usable; the new application needs the new schema.
A release needs a short downtime, a proved backup and the order in `OPERATIONS.md`. M4 changes no stored row, adds one empty column, and stops if run again, too early, or over a `USER_DEACTIVATED` entry that names a company.
**Tests.** 3, and the rehearsal.

## 3. Files and database objects of this task

| Kind | What |
|---|---|
| Migration | `prisma/migrations/20261124000200_person_deactivation_hardening/`; `prisma/schema.prisma` regenerated from the database |
| Operations | `ops/backup.sh`, `ops/restore-drill.sh`, `ops/verify-integrity.sql` (safeguard list; two new checks), new `ops/backup-manifest.sql`, `ops/setup-gaps.sql` |
| Tests | new `tests/phase1-closure.test.ts`, `tests/backup-restore.test.ts`; changed `tests/company-repair.test.ts` (a renamed function), `tests/company-setup-integrity.test.ts` (one test more), `tests/recovery-rehearsal.test.ts` (fourth migration; its drill step moved to `backup-restore` and extended) |
| Documents | `01`–`05` and `07` of `docs/payments-letters`, `OPERATIONS.md`, `RECOVERY.md`, this report |

No test was removed without a replacement, weakened or skipped, and no time limit was raised. No application source file (`src/`) needed a change in this task.

## 4. Commands and results

Final run, after the last change of code, on 24 November 2026 from 20:15 to 20:55, one after another, on the isolated server:

| Command | Result |
|---|---|
| `npm run testdb:status` | all safety checks passed |
| `npm test` | exit 0. **71 files, 1207 tests, all passed**, 0 failed, 0 skipped; 1660 s |
| `npm run test:e2e` (real browser, real application) | exit 0. **15 of 15 passed** |
| `npx tsc --noEmit` | exit 0 |
| `npm run build:isolated` | exit 0; no `.env` file in the output |
| `npm run build`, with every database variable pinned to an address nothing answers | exit 0; the `.env` copies Next.js makes were removed |
| `ops/verify-integrity.sql` on three databases of that run | exit 0, 61 checks; section 6 |

`npm test` includes: the migration tests; payment, approval, reservation, execution and reconciliation tests; permissions and row-level security; notices; scheduled release; concurrency;
backup and restore (48) and the recovery rehearsal (6), with the real scripts and a real `pg_dump`; and the agreement of `prisma/schema.prisma` with the database.

Earlier runs, for completeness. `backup-restore` failed 1 of 42 in its first complete run (a known gap was classified by a name that was not in the list); corrected, and passed above.
A full run begun at 20:07 was stopped by hand, with no failure shown until then, because the defect 1(c) was found by reading. Its test failed before the correction and passes after it.
While the tests were written some failed for faults of the tests themselves; none was made to pass by weakening it.

## 5. Security and authorization

- Checked in the database and not only on screen: who reads the reason (issue 3), who may deactivate, who writes the audit entry, what the application's, sign-in's and worker's logins can reach.
- The audit trail and approvals stay append-only. No grant, policy, check or trigger was loosened; `users_setup` and `users_setup_kept` were replaced by the statement trigger, which covers more.
- **Independent check of the tests.** 19 faults were put into M4 one at a time. 17 were caught by the tests. The other 2 remove second lines of defence (the advisory lock in `companies_activation_guard`, and the last
  check of `people_status_changed`) that cannot be reached while the first line stands. Two tests were added because of this exercise. This was done before the correction 1(c), which was instead shown by its test failing before it and passing after. The migration was restored and its checksum compared.
- No secret is in the changed files; no credential was printed.

## 6. Database integrity

61 checks on a freshly migrated database and on two databases after the concurrency tests: 57 report 0. The other four report the same in all three: companies of the **seed data** that were active before the
activation rule without the full setup (an account: 2, three people: 2, an Authorizer: 1, a Verifier: 1). By CA7 they stay active and are reported. No other violation: balances, reservations, approvals,
orphans, safeguards, the rules of issue 3. M4 alters no stored row; the four migrations are forward-only and M1–M3 are byte for byte what was reviewed.

## 7. Remaining risks and observations (not changed)

| # | Observation | Severity | Recommendation |
|---|---|---|---|
| R1 | A system administrator cannot verify or authorize requests of an **inactive** company, because the set of permitted companies holds active ones only. Members of that company can. Existed before | Low; it can slow payments if the remaining Verifier or Authorizer is absent | Leave. If wanted otherwise, the owner decides; it widens permissions. **Accepted by the owner, 26 November 2026** |
| R2 | After a person is deactivated, a company may have nobody left who can verify or authorize its open payments. They wait, reserved, until someone is added (P20) | Medium, operational | Repair the company promptly; the notice tells who to act |
| R3 | A returned request becomes a draft and cannot be submitted again while its company is inactive; an open request can still be adjusted under the existing control | Low | Consistent with the decisions; note it in training |
| R4 | There is no payment reversal yet | Known | Phase 4 |
| R5 | The last other administrator can be deactivated; only the one acting is protected. Removing administrator rights (`is_system_admin`, existing code) does not take the lock of a deactivation, so one administrator removing the other's rights while being deactivated by them could still leave none | Medium | Keep more than two administrators; a rule on the last one needs the owner's decision. **Decided and implemented 26 November 2026:** migration `20261126000100_last_system_admin` refuses any change that would leave no active system administrator (transaction lock; `tests/last-admin.test.ts`) |
| R6 | The application's database role can add ordinary audit entries under the acting person's own name | Low; existing | Independent security review |
| R7 | Entries about a membership or role are visible to that company's audit readers (not the reason of a deactivation) | Low; existing | Leave |
| R8 | Person and role changes wait for each other briefly (one setup lock) | Low | Measure on production volumes |
| R9 | `npm run build` on a developer's machine copies `.env` into `.next/standalone` (Next.js) | Medium if copied | `npm run build:isolated`; releases by the Dockerfile |
| R10 | Without `BACKUP_MANIFEST_KEY_FILE` the checksums find accidents, not a person who can write the backup folder | Medium | Set the key, kept elsewhere |
| R11 | Encrypted backups (`BACKUP_GPG_RECIPIENT`) were not rehearsed | Medium | Rehearse on the production server |

## 8. Prerequisites for production

None has been done, and none is claimed: the checks of the live database before the release (read-only), a proved backup on the production server and a second place, the approved list of known gaps with Finance,
the release order and announced downtime (`OPERATIONS.md`), a rehearsal on production-like volumes, an independent security review, the pilot, the policy-defaults sign-off, a named system owner,
the fresh production database and master data (M3), sample-letter acceptance (R3), and the owner's approval of the release. Full list: register `07` §9.

**Production-readiness concern: the last system administrator (R5). Closed 26 November 2026 (see the table above).** Original note: Removing administrator rights (`is_system_admin`) takes no lock shared with a removal or a deactivation the other way: two
administrators acting against each other at the same moment could leave none, and then nobody could manage people, roles or companies in the application. The correction 1(c) covers two
deactivations only. No policy on removing administrators was changed: whether and how the last one is protected is the owner's decision. To be decided before production; until then keep more than two administrators.

## 9. P20, P21 and P22

- **P20.** A deactivated company takes people and role corrections, existing assignments stay, everything is audited, it stays inactive, and reactivation is explicit and checks the full setup with three different people.
- **P21.** A required person can be deactivated at once; every active company that becomes short goes with them in the same transaction, all or nothing, unaffected ones do not; memberships, roles, requests and records are kept; nothing is cancelled; open payments continue; the reason is mandatory, permanent and read by system administrators only; the approved recipients are told, each once.
- **P22.** A scheduled payment of an inactive company stays Scheduled; creator, Verifiers and Finance Managers of the paying company are told once for each inactive period, with the request, company, date and reason; after reactivation it goes through every ordinary check.

Each is implemented in the database, used by the application, and tested. They were treated as approved and not reopened.
