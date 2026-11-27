# ABIG-PMS Phase 2: independent review and corrections

25 November 2026. Branch `treasury-phase1`, working tree on top of `cdd5147`; **nothing of Phase 2 is committed, pushed, merged, tagged or deployed.** Only the disposable test server was used; `abig_treasury` was not accessed.

**Phase 2 is neither approved nor production-ready.** The review was made by the implementer, with fresh probes against the running database; **a review by somebody else is still needed.** The production prerequisites (register `07` §9, `PHASE1-CLOSURE-REPORT.md` section 8), R1, R5, U3's timing, Finance P4–P9 and P15–P19 and sample letters stay open.

M5–M9 are the five migrations `20261125000000` to `20261125000400`. They are not committed, so the corrections were made in them; there is no sixth.

## 1. Findings and corrections

Each test below was written first and failed on the code as it was (section 2). Tests are numbered by finding in `tests/destination-corrections.test.ts`.

| # | Severity | Finding | Correction |
|---|---|---|---|
| 1 | High | A held payment's voucher printed the **new** destination above the names of those who approved the **old** one, with no mark; after a second review it still named the first verifier | `src/lib/voucher.ts`: only the people who reviewed the destination shown are named, from the approval log. A notice "NOT PAYABLE" on the page, the PDF and the workbook for held, outdated and deactivated ones; another when it was paid before the review ended |
| 2 | High | DM11 could be avoided: record as sent, new details, remove the record or undo the tick, change | `payment_requests.first_sent_at`, set by a trigger and never removed; existing payments from what they hold and from the audit of what was removed. `assert_never_sent` in `wf_change_destination` and `one_time_payee_correct`. Correcting the record and **confirming the same destination** stay possible |
| 3 | High | DM12: a number that a later one-time correction carried over did not bar the one who entered it | `destination_enterers`: everybody who entered a row of the chain the request pays |
| 4 | Medium–High | DM12: whoever set a recurring payment's destination could verify what it made | `destination_set_by` on templates and their requests, barred by `destination_choosers`. Only a change of payee, method or kind sets it |
| 5 | High | Pending or rejected details became current and payable at the release; nothing enforced the list | **Release gate (DM13):** `ops/migrate.mjs` applies nothing, Phase 1's migrations included, while there are any; M5 and M7 ask again. `ops/destination-preflight.sql` lists them on the old schema. An integrity check |
| 6 | Medium | Their status showed only on the request page; DM3's warning missed details entered before the last payment and accepted after it | Badge in the approvals queue and its panel, text in the request form; the warning counts acceptance, and always tells of details that nobody accepted |
| 7 | Medium | A current rejected version could not be deactivated on screen | Offered for every current version |
| 9 | Medium | DM12 looked at the last choice only | Everybody who ever chose the details the request names now (for a one-time payee, any row of its chain) |
| 10 | Medium | The application's database role could insert supplier details directly, without a number, current at once | Right and policy removed; the functions ask for the full number for suppliers **and people** |
| 11 | Low | A one-time correction could be put on another request, blocking the one it corrects | Refused |
| 12 | Low–Medium | Held payments were not marked; DM14 | "Held" in the request list; held, outdated and deactivated ones marked and **not ticked** where a balance check is recorded |
| 13 | Low–Medium | Who entered a version, and when, was not shown | Shown. A person of another company is "someone at another company" to those who may not see them |
| 16 | Low | Two queries of an approvals row had no index | Two indexes |
| 17 | Low | The release steps gave two different numbers of migrations | Nine, and the order with the gate (`OPERATIONS.md`) |

**Not changed, as agreed:** 8 (blank page after saving), 14 (audit rows for group reporters), 15 (nobody is told that an open request became outdated; "to verify" notices also reach people DM12 bars).

### Decisions of the project user
DM11: once recorded or ticked as sent, never changed before Phase 4, even after a mistake. DM13: the release gate. DM14, asked during the corrections: a balance check started with every transfer and Telebirr payment ticked, so one routine check would have locked held and outdated payments for good.

### What existing users will notice
- A payment recorded as sent by mistake keeps its destination until Phase 4. Its record can still be corrected or removed, and the same destination confirmed; the form says so.
- More people are barred by DM12: earlier correctors of a one-time payee, everybody who ever chose the present destination, and whoever set a recurring payment's destination (this bar stays for the request's life, also if its creator chose another destination in the draft). With few people, more requests may wait for somebody else.
- Bank details of a person need the full account number, as the form already asked. Details without one stay usable.
- Held and outdated payments start unticked in a balance check and count as not yet processed unless ticked.
- Names of those who entered details, and when, are shown to those who may already see those people.
- No permission was widened. One right was taken from the application's database role.

### Known effect of decision DM11
A payment that was once recorded as sent by mistake, whose record was removed, and whose details were then **deactivated**, can be neither changed, confirmed nor recorded again before Phase 4. Reconciliation can still find it on a statement.

## 2. Tests first
| Step | Result |
|---|---|
| Findings 1–7 against the code as it was | **23 failed, 4 passed** (the 4 test what must stay as it was) |
| after the corrections | 27 of 27 passed |
| Findings 9–13 and 16 against the code as it was | **8 failed** of 8 |
| after | 35 of 35 passed |
| Two more in `destinations-migration` (gate; what was ever sent) and one in `recovery-rehearsal` (gate) | pass; shown to fail by the fault check |

Assertions changed, with the reason in the test: `destinations-migration` (pending and rejected details are no longer made current: DM13), `phase2`, `phase3`, `payee-screens`, `payees`, `supplier-permissions`, `account-numbers`, `destination-actions` (details are entered through the functions with a number: finding 10), `helpers` (the old schema's pending seed details are verified before the gate). None was deleted or weakened; no timeout was raised.

## 3. Results on the final files

| Command | Result |
|---|---|
| `npm run testdb:status` | all safety checks passed |
| `npm test` | exit 0. **76 files, 1365 tests, all passed**, 0 failed, 0 skipped (before the corrections: 75 files, 1327) |
| `npx tsc --noEmit` | exit 0 |
| `npm run build:isolated` | exit 0; no `.env` file in the output |
| `npm run build`, with every database variable pinned to an address nothing answers | exit 0; the `.env` copies Next.js makes were removed |
| Lint | none is configured |
| `npm run test:e2e` on the final files | **exit 1: 27 of 28 passed.** `destinations.e2e` 13 of 13. `company-onboarding.e2e` 14 of 15: "Roles saved." was waited for on a blank page. That is **finding 8**, which also happens on the committed Phase 1 code and is a separate change. It was not run again to get a pass |

After `npm test` and the builds only one line of `tests/e2e/destinations.e2e.ts` changed (below), which `npm test` and the builds do not run. `src`, `prisma` and `ops` are the same in all of them.

**Earlier runs, reported as they were**
- A complete run was stopped: the computer slept from 17:03 to 19:34 in the middle of a test.
- The browser run before the last: 19 of 28. Onboarding 15 of 15. All nine failures were in `destinations.e2e` and came from one line of its set-up, which entered bank details without a full number (refused since finding 10). Corrected; then 13 of 13 alone.
- Three tests of `treasury` met the 5 s limit in a partial run under load; they passed alone (0.8 s) and in the complete run. No timeout was raised.
- The isolated build failed twice during the review with a Windows process error (`kill EPERM`), on both versions of the code; the next attempt passed.

### Migration and recovery rehearsal (repeated)
- `destinations-migration` 11 of 11: old data of every kind and state; the gate stops over four versions, they are verified or replaced in the earlier application, and the five migrations apply; no existing value changes; what was ever sent is known, also where its record was removed or its tick undone; out of order, twice and failing in the middle leave nothing behind.
- `recovery-rehearsal` 8 of 8 (real runner, real `pg_dump`): new step **1b**, the gate: with pending and then rejected details nothing is applied, all nine stay pending, every row and safeguard is as before; details replaced by others that are not verified do not open it; verified ones do, and the rejected one stays rejected and is not current.
- `backup-restore` 48 of 48, `prisma-schema` 9 of 9.
- Not rehearsed: production volumes, another server, encrypted backups.

### Integrity
`ops/verify-integrity.sql`: **79 checks** (74 before) on 12 databases. Nothing but the four known entries about the seed companies, and one that `destinations-migration` causes on purpose by marking a payment paid directly.

### Fault check
54 faults, one at a time: the 24 of before and 30 in the corrections. **52 were caught.** The other two change nothing: one is in a form of a function that M9 replaces, the other removes a right that the line above it removes already (with both lines out, the test fails). Files restored, checksums compared.

## 4. What remains
- **Finding 8** (separate): about 2 of 100 saves leave a blank page until it is reloaded. 3 of 100 on Phase 2, 2 of 150 on Phase 1, 2 of 200 without the cache refresh. The data is saved. It looks like Next.js 15.5's redirect after a server action (its redirect component draws nothing until the navigation ends); not proven. It will fail about one browser run in several until it is changed.
- Findings 14 and 15 (separate).
- A technical gate asks about payment details only. The bank transfer itself is made by people outside the system: the system blocks recording it and marks the voucher, and cannot prevent it.
- Everything in `PHASE2-CLOSURE-REPORT.md` section 11 that is not corrected here.

## 5. Git
Branch `treasury-phase1`, HEAD `cdd5147`. Nothing staged, nothing committed. M1–M4, `.claude/launch.json`, letter templates and PDFs unchanged. `docs.rar`, `docs.zip` and `phase1-review.patch` untouched (checksums as before). 75 tracked files changed (70 in `abig-finance`: 1251 insertions, 829 deletions; 5 in the rebuilt `graphify-out`), none deleted. 24 untracked: 21 of Phase 2 and those three. `git diff --check` is clean in `abig-finance`; no credential in the changes.

