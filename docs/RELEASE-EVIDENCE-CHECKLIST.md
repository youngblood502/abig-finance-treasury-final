# Release evidence checklist: `07` §9 B and `05` §15 (26 November 2026)

Scope: Option A (workflow, scheduling, bank transfer letters; **no payment execution**). Status words: **evidence held** (in the repository or a test run of
26 November 2026), **partial**, **missing** (needs work, a server or a person). Nothing below is complete for production until its evidence is filed.

| # (`05` §15) | Condition (`07` §9 B) | Status | Evidence held | Missing / required |
|---|---|---|---|---|
| 1 | Finance approval: sample-letter acceptance (R3) | **partial** | Finance approved the sample content and appearance (reported by the project user, 26 November 2026); recorded in `07` §9 A | Signed evidence (item 13). In the application: one wording version approved by two Finance Managers, and each issuing company's template approved by a Finance Manager other than its preparer |
| 2 | Technical testing and test evidence | **partial** | One clean consolidated run on the final files, 26 November 2026: `npm test` 1,442 of 1,442 (81 files); type-check; `build:isolated`; production build; `npm run test:e2e` 28 of 28 | Manual check records of `05` §1–§14 |
| 3 | Short-code rule tests (R4) | **evidence held** | `tests/destinations.test.ts`, `tests/destination-defects.test.ts` | — |
| 4 | Fresh, dedicated production database | **missing** | Procedure: `docs/DEPLOYMENT-RUNBOOK.md` §3 | The server; build record |
| 5 | Controlled provisioning and verification of approved master data | **missing** | — | An approved provisioning procedure (companies, people and roles, accounts and access, suppliers, letter abbreviations); its verification record. `ops/clean-start-check.sql` records the counts |
| 6 | Migration and deployment checks; clean-start check | **partial** | `ops/migrate.mjs` (gate, single transaction for Phase 2, lock timeout); `ops/verify-integrity.sql`; **`ops/clean-start-check.sql` (new)**: under Option A the `03` §7a pre-check reduces to "no request, installment, balance entry, reconciliation or letter", so no legacy obligation | Running both on the production database; migration log |
| 7 | Production-like rehearsal (`02` Phase 8) with a Finance acceptance pass | **missing** | Recovery rehearsal on the test server (`tests/recovery-rehearsal.test.ts`) | A rehearsal on a fresh production-like database with the approved provisioning, and Finance users' acceptance pass |
| 8 | Legacy prerequisite (P16): the authorized reset | **partial** | The development reset record (`03` §7a). P16 decided: no historical reconciliation report | The production database's clean-start record (item 6) |
| 9 | Backup and restore readiness | **partial** | `ops/backup.sh`, `ops/restore-drill.sh`, `ops/verify-files.mjs`; drill passes on the test server (`tests/backup-restore.test.ts`) | Cron on the server, GPG key, manifest key, **off-server copy**, a real restore drill record |
| 10 | Security, access and operational checks; independent security review; pilot; named system owner; **policy-defaults sign-off (P17, mandatory)** | **missing** | Integrity checks; R5 protection; access tests | Independent security review; pilot; named owner; written Treasury and Finance sign-off; worker monitoring |
| 11 | Offline emergency procedure (**mandatory**, decided 26 November 2026) | **partial** | `docs/EMERGENCY-PAPER-PROCEDURE.md` | Paper registers issued per company and year; clean controlled copies of the approved blank forms (EF1–EF4 without review markings); custody list; readiness record signed by each company's Finance Manager |
| 12 | Functions not in the release, listed and verified off | **partial** | Payment execution: not implemented (letter generation changes no payment, `tests/transfer-letters.test.ts`); F1 journal, P14 routes (P18), `NOT_RECOVERABLE` (P4), emergency letters, internal transfers, batch letters: not implemented | A release configuration record signed by the system owner |
| 13 | Signed evidence of Finance's decisions | **missing** | — | Filed signed evidence |
| — | Owner approval of the release | **missing** | — | After 1–13 |

**Finding 8** (occasional blank page after a save): corrected on 26 November 2026 by ending same-page saves without a redirect (`src/lib/flash.ts`; `tests/flash.test.ts`; browser assertions in both browser test files). The redirect navigation in which the blank page occurred no longer happens on those saves. Because the defect was intermittent (about 0–3% of saves), its absence is not proven by test runs alone: watch for it in the pilot.
