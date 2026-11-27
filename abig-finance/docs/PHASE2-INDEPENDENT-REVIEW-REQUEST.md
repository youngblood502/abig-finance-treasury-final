# ABIG-PMS Phase 2: request for an independent review

25 November 2026. For a reviewer who neither implemented nor corrected Phase 2. The project user accepted the corrections **as ready for this review**; it is not the approval of Phase 2, and nobody may call Phase 2 approved or production-ready because of it.

## What to review
The uncommitted working tree on top of `cdd5147` (branch `treasury-phase1`): the code itself, not the reports. Read the actual code and database objects first and form your own judgement; use `PHASE2-REVIEW-REPORT.md`, `PHASE2-CLOSURE-REPORT.md` and the test totals only as **claims to be checked**.

- All five migrations: `prisma/migrations/20261125000000` to `20261125000400`; database constraints, triggers, functions, grants, policies, indexes.
- Server actions (`src/app/actions.ts`), queries and screens (`src/lib`, `src/app`, `src/components`), vouchers (page, `voucher-pdf.ts`, `voucher-xlsx.ts`).
- The release gate (`ops/migrate.mjs`, `ops/destination-preflight.sql`, M5 and M7), `ops/destination-review.sql`, `ops/verify-integrity.sql`, `docs/OPERATIONS.md`, `docs/RECOVERY.md`.
- The tests: do they test what they say, and would they fail if the rule were gone?
- The rules: `docs/payments-letters/07-finance-decision-register.md` §12b (DM1–DM14), `01` §§2–4, `03` §§1–5 and 12.

## What to verify, each with evidence
1. Findings 1–7, 9–13, 16 and 17 of `PHASE2-REVIEW-REPORT.md` are fully corrected, without regressions.
2. **The release gate cannot be bypassed**, and no migration is applied while pending or rejected details would become current: every way to run the migrations (runner, flags, Docker start, by hand, a partly migrated database, rows that appear between two migrations, inactive suppliers and people, every kind and status).
3. **The destination lock cannot be bypassed** by removing or undoing a sent record, or in any other way (record, cheque number, bank reference, tick, undo, reconciliation, match and unmatch, cash, adjustment, return, confirmation, draft, direct statements of the application's role, old data through the backfill).
4. **DM12 covers every relevant path**: entering, choosing, changing back, adjustment, recurring payments, one-time chains, confirmation, held payments, scheduled payments, returned drafts, reactivation, administrators, several roles, several companies, direct statements.
5. The **27 of 28** browser result is explained, and finding 8 is genuinely separate from Phase 2 (reproduce it, on `cdd5147` too).
6. The reported migration, recovery, backup and restore, and fault-test results are **reproducible** and supported by evidence. Run them; make your own faults, not only the reported ones.

Also: voucher outputs in every state; permissions and company isolation; financial integrity (reservations, debits, balance log); anything else you find. Say plainly what you could not check.

## Rules
- **Change no code, and nothing in the repository.** Report defects with evidence and a proposed correction; the project user decides.
- Never connect to `abig_treasury`, `abig_finance`, `abig` or `supermarket`. Only the disposable test server `127.0.0.1:55432`, databases `abig_test_*` (`npm run testdb:start`, `testdb:status`). Never read `.env`; print no credential.
- No commit, push, merge, tag, deploy, branch change, stash or reset. Do not touch `docs.rar`, `docs.zip`, `phase1-review.patch`.
- Database tests run one at a time (they share server roles).
- Run `npm run build` only with every database variable pinned to an address nothing answers; `build:isolated` otherwise.

## Report
For each of the six points: **verified**, **not verified** or **defect**, with the evidence (file and line, statement and result, command and output). For each defect: severity, where, evidence, whether it is a defect, a missing test, an operational risk or an accepted limitation, and a proposed correction. End with what was not checked and whether blocking defects remain. Do not declare Phase 2 approved or production-ready.
