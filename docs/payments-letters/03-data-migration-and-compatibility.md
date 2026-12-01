# Deliverable 3: Data migration and compatibility plan

Status: **specification, not executed.** No migration has been written or run. Every step below is additive, never deletes or rewrites a
financial record, never invents a value, and starts with a pre-check that stops the migration when the data is not what the step expects.
Each migration is tested on fixtures and rehearsed on a fresh production-like database built from empty on the isolated test server, with
all integrity checks, before it is applied (M3, §0); no live or development database is restored as the migration target.

Records that need a person's decision go to a **review list** (a read-only report produced by the rehearsal) instead of being guessed.

**Clean-start baseline (T5).** The development database `abig_treasury` was reset on the user's authorization on 2026-11-22 and verified
as a clean testing baseline (§7a). These migrations are written only once ABIG-PMS implementation is separately authorized (`02` §0a;
given for Phase 1 (2026-11-23) and Phase 2 (2026-11-25) only); they run on that baseline, and in production on a fresh, dedicated database (M3, §0); neither carries an unresolved legacy
obligation.

**Status of Finance decisions** ([07, the register](07-finance-decision-register.md), source of truth). **Finance-approved:** X5 Option A for shared and unshared accounts
(P1), X6 Option B with P3, P10, P11 and P14, recovery and hold rules, Recovery module, emergency replacement, rejected requests, R1, R2, R3 (templates), R4,
F1, F2, wording changes (P12), phased release (P13). **Deferred feature:** F1's automated journal. **Only remaining Finance approval blocker:**
sample-letter acceptance. The migration, rehearsal, provisioning and reconciliation steps here are **mandatory production-release conditions**, not
Finance approval blockers; none is complete. **Open points:** `01` §15 E. Development permission is **not** production approval and authorizes no
migration run.

---

## 0. Migration targets (M3)

- **Production:** go-live starts with a fresh, dedicated ABIG-PMS production database, built by running every migration from an empty
  database. It is never a restore or a clone of the development database.
- **Master data:** the approved master data (companies, users, roles, bank accounts, suppliers and access grants) is provisioned or
  migrated into it through a controlled, verified process. That procedure (the source of each item, whether it runs before or after the
  migrations, who provisions and who verifies) is not yet defined and must be approved before go-live; nothing here assumes it.
- **Not imported:** historical payment requests, installments, executions and legacy obligations are not imported into the clean-start
  baseline.
- **Backfill rules (§1–§11):** they apply to every database the migrations run on. On the development database and on test fixtures they
  transform existing rows; on a fresh production database the transactional backfills find nothing to transform. Whether backfills of
  master data (for example §3 and §8) touch provisioned rows depends on the provisioning procedure above.
- **Rehearsal:** on a production-like fresh database built the same way (`02` Phase 8).
- **Go-live check:** before go-live the §7a pre-check verifies that production holds no unresolved legacy obligation; if one is found,
  go-live stops and the legacy safeguards (§7, T1, T1a, C5a, T3c) apply before proceeding.
- None of this has happened: no production database exists yet, and the development reset (§7a) is not a production reconciliation.
- **Reconciliation evidence (P16, open):** the release conditions name a legacy cleanup/reconciliation prerequisite with documented Finance-approved
  reconciliation evidence. T5 (revised 2026-11-22) replaced the reconciliation report by the reset, and nothing historical is imported; how the
  condition applies is to be clarified. It is not marked complete.

## 1. `destination_type` on payment requests

| Existing request | Backfill | Review list |
|---|---|---|
| `payment_method = 'TRANSFER'` | `BANK_ACCOUNT` | — |
| `TELEBIRR`, `payee_type = 'SUPPLIER'` | `BANK_ACCOUNT` (approved meaning: wallet → bank) | — |
| `TELEBIRR`, `payee_type = 'PERSON'` | `TELEBIRR_MOBILE` (the person's `TELEBIRR` detail is a mobile today) | requests whose `person_payment_detail_id` is not a `TELEBIRR` detail |
| `TELEBIRR`, `payee_type = 'ONE_TIME'` | `TELEBIRR_MOBILE` | payees whose `phone` does not match `^\+251[79][0-9]{8}$` |
| `CASH`, `CHEQUE` | NULL | — |
| `TRANSFER` with any mobile destination | none can exist today (`TRANSFER` requires a bank destination) | pre-check must find **zero**, otherwise stop |

The route check is added `NOT VALID`, the backfill runs, the review list must be empty or resolved, then the check is validated.
Drafts are backfilled too; cancelled, rejected and paid requests are backfilled for reporting but never re-validated against current rules.

## 2. Recurring payment templates

`recurring_payment_templates` stores `payee_type` (supplier or person only, by its check), `payment_method` and the payee; the destination is
resolved by method at generation (`generate_recurring_requests`, `20261116000400` line 247). Backfill `destination_type` with the same rules as
§1; inactive templates included. Templates whose person has no detail of the needed kind go to the review list and are not generated until
fixed (generation already refuses missing details today).

## 3. Destination rows

| Table | Change | Existing rows |
|---|---|---|
| `company_bank_accounts` | `wallet_short_code` added; wallet needs phone **or** short code | all wallets keep `wallet_phone`; no short code invented |
| `supplier_bank_details` | `kind` added, default `BANK`; Telebirr columns added | every row becomes `kind = 'BANK'`, unchanged otherwise |
| `person_payment_details` | short-code kind added | `BANK` and `TELEBIRR` (mobile) unchanged |
| `one_time_payees` | `telebirr_mobile`, `telebirr_short_code`, `payee_class` added | `telebirr_mobile` ← `phone` **only** for payees of `TELEBIRR` requests whose phone matches the mobile rule; `phone` kept as the contact number |
| `banks` | `name_am` | NULL until an Accountant or administrator fills it (DM9); letters for a bank without it are refused with a clear message (no bank `letter_abbrev`: the number has no bank abbreviation, O8) |
| `companies` | `letter_abbrev` with its set and lock columns (O8, U4) | NULL and unlocked for every company; nothing is guessed. The System Administrator creates each issuing company's abbreviation centrally (O8 gives `ASKU`, `BERB`, `DAILY`, `BEES`); letters are refused for a company without one; locked at its first letter |
| branch columns | `branch_name_en`, `branch_name_am` | NULL = Head Office default at render time; no branch invented |

## 4. Destination verification status (maker-checker removal)

Business rule: verification status no longer controls use; history is kept.

- `status`, `verified_by`, `verified_at`, `rejection_reason` are **kept** as historical columns; nothing is overwritten.
- A new notion of **current** row per destination kind replaces "the VERIFIED row". Backfill of "current":
  - supplier: the active row with the highest `version`, whatever its status;
  - person: the newest row per kind, whatever its status.
- **Release gate (DM13, 25 November 2026; it takes the place of the next point for this release):** no `PENDING` or `REJECTED` row becomes current by the migration. `ops/destination-preflight.sql` lists them on the schema
  before; `ops/migrate.mjs` applies nothing while there are any; M5 and M7 check again. They are verified, or replaced by verified ones, in the application before the release.
  **26 November 2026, after the second independent review:** M5 and M7 lock `payment_requests`, `supplier_bank_details` and `person_payment_details` before they check, so nothing written meanwhile escapes the check; the five
  destination migrations are applied in one transaction (all or none); and constraints (`*_current_verified_chk`) refuse current details that are `PENDING` or `REJECTED` from then on, whoever writes them.
  The preflight also stops on a submitted request whose destination cannot be read and on a bank transfer to a Telebirr mobile number.
- `PENDING` and `REJECTED` rows that become current are **listed for Accountant review** (they were never confirmed, or were rejected), with
  their historical status shown on screen. They are not blocked (approved rule) and not silently treated as verified.
- `SUPERSEDED` rows stay history.
- `payment_requests.first_sent_at` (DM11): when a payment was first recorded or ticked as sent, from what it holds and from the audit of records that were removed and ticks that were undone; kept for good by a trigger.
  `destination_set_by` on recurring payments and their requests (DM12): the last person whose change of the template is in the audit trail, otherwise its creator.
- Open requests keep the row they point to. One that is not current after the backfill is listed and cannot be executed until it is changed or confirmed (DM2). The backfill changes no request.
- `one_time_payees` is append-only: existing rows are not changed. Their class stays empty and is listed (`ops/destination-review.sql`); a Telebirr payment to one uses its phone, if that is a mobile number, as before
  (design A, approved 25 November 2026; it replaces the copy of `phone` into `telebirr_mobile` in §3).
- The migrations stop, changing nothing, when a submitted request's kind cannot be read from what it points to. A draft whose kind cannot be read stays without one and is listed.

## 5. One-time payee classification

`payee_class` (`BUSINESS`, `INDIVIDUAL`) is required for new payees. Existing payees are **not** classified automatically: they stay NULL and
appear on the review list; the form requires a choice the next time the payee is edited or a new request uses it. Existing requests are not
affected (classification only drives defaults).

## 6. Telebirr references

- `telebirr_reference` ← `bank_reference` for every `payment_method = 'TELEBIRR'` request; `bank_reference` kept unchanged.
- For requests executed through the new model, the reference lives on `installment_executions`; for legacy requests it stays on the request.
- Before the uniqueness index is created, duplicates within one wallet are listed for review; the index is created only once the list is
  resolved.

## 7. Historical execution compatibility (request-level → installment-level)

Today's code debits a request in full at authorization (one `bank_balance_history` row with `request_id`, at most one per request under
the existing unique index). Decision D6 keeps AUTHENTICATED and PAID requests on the request-level model; D7 and D8 apply to everything
new. Whether each legacy obligation was actually debited is **not** assumed: it is established by its T1 classification below.

- **No historical row changes.** Legacy debit rows keep `request_id`, keep `execution_id = NULL`, and stay covered by a partial unique index
  that applies only to legacy rows.
- **Flag.** `payment_requests.legacy_debited boolean`, set at go-live for every AUTHENTICATED or PAID request (transfer, Telebirr, cash and
  cheque alike); never changed afterwards.
- **PAID requests:** untouched; reports read their paid amount from the request as today.
- **AUTHENTICATED, not yet paid (legacy):** they stay on the request-level path: outstanding in balance checks by request,
  matched by request in reconciliation, Paid at lock, exactly as today, until a classified obligation's new executions carry part of the
  amount (T1, `02` Phase 4). Their existing `cheque_no` and `bank_reference` stay on the request. The verified clean-start baseline contains none
  (§7a); X4 is not applicable to it.
- **Documentary installment records (D6).** For a legacy request, `record_documentary_execution` may create installment execution records
  only for installments actually executed (actual date and details; R5 confirmation for cash), only to carry references, cheque numbers and
  the references of the original historical letters (never a new letter, U6, T1). They follow D7 (one per installment, exactly its amount) and **never post a
  debit or credit**: they have no ledger entry by constraint, and `execute_installment` refuses every legacy documentary installment.
  Documentary installments create no debit and no letter (T1). A legacy request therefore cannot be debited twice.
- **RESERVED and VERIFIED at go-live (any method):** move to the new model; nothing has been debited, the reservation continues through
  authorization and is consumed installment by installment.
- **Existing installments at go-live (I2, O5, U7):** every installment of a new-model request becomes `installment_class = 'EXECUTABLE'`,
  `state = 'ACTIVE'` and `approval_status = 'DRAFT'`, with `planned_by` = the request's creator and `planned_at` = the request's creation
  time (the existing values, not invented). They are drafts because no new-model request is authorized at go-live (AUTHENTICATED requests
  are legacy, D6), and drafts are exactly what U7 allows before authorization. No installment is approved by migration: the request's
  earlier verification is not an installment approval (I2, O5). Each becomes eligible for a Verifier's approval once its request is
  authorized: the authorization moves them automatically to `AWAITING_APPROVAL` (O4, U7, IC8), and each needs a Verifier's approval before
  execution. Drafts of a request that is later rejected or cancelled are never activated. The request's
  verification, authorization and approval history stays exactly as recorded.
- **Remaining amount and planning capacity (I1, O1):** both computed, never stored. At go-live the remaining payment amount equals the Net
  Payment (`total_amount`) for every new-model request, since none has an execution yet; the planning capacity equals the Net Payment minus
  its existing (draft) installments, which count as active planned installments but not against the remaining amount (IC8). No value is
  backfilled.
- **Partial plans (O2):** today every submitted request's installments add up to its total (`assert_submittable`), so no existing request
  exceeds the new ceiling; the pre-check confirms "active planned + executed ≤ Net Payment" for every new-model request and stops otherwise.
  Existing installments are kept as they are; none is split, merged or re-dated.
- **Reservation integrity:** after the switch, reserved balance = reserved + verified requests + authenticated remainders (new model only).
  The migration recomputes and compares; any difference stops it. Under X6 (`01` §6c) the formula
  also counts outstanding reservation holds; none exists at go-live, because no reversal exists.
- **Installments of legacy requests (D6, U6)** become `installment_class = 'LEGACY_DOCUMENTARY'` with `approval_status` NULL (approval
  does not apply, U6; they are not approved either, O5). They are not re-validated against D7, I1 or O1 and keep their planned amounts and
  dates. They are historical records, shown separately from executable installments, never executed under the new workflow, never debited
  again and never given a new payment letter (U6, IC1). Documentary records for them need no Verifier approval (U6) and may keep the
  references of the original historical letters.
- **Legacy obligation classification (IC1, T1).** The migration creates one `legacy_obligations` row per `legacy_debited` request, with the
  ledger facts it can read (`historical_debit_count`, `historical_debit_total` from the request's legacy `bank_balance_history` rows) and
  **no classification**. It never sets `LEGACY_ALREADY_DEBITED` or `LEGACY_NOT_DEBITED` itself: each obligation is classified from verified
  historical records and bank evidence, recorded with that evidence (`02` Phase 4). The rehearsal review list (§12 item 6) shows every
  obligation with its ledger facts; obligations with missing, conflicting or ambiguous evidence stay flagged for manual review and
  unclassified. The migration creates no new installment.
  - `LEGACY_ALREADY_DEBITED`: verified original debit; never another debit; historical debit and letter references preserved; an outstanding
    obligation may be executed without a debit (IC1).
  - `LEGACY_NOT_DEBITED`: no original debit; the outstanding obligation may go through new authorization and execution; each new execution
    creates exactly one debit and receives a new company-specific letter number.
  - Documentary installments stay separate: no debit, no new letter, historical records preserved.
  Historical rows stay unchanged in every case.
- **Pre-check (D6, T1).** The migration does **not** require exactly one historical debit per legacy obligation. It records the ledger facts
  for each and stops only on data that breaks its own assumptions (for example a legacy debit row for a request that is not AUTHENTICATED or
  PAID), and on the clean-start check of §7a (T5). Requests with no historical debit row, or whose ledger facts disagree with the request's
  state, are listed for manual review; no missing debit is invented and no classification is guessed.

## 7a. Clean-start baseline (T5)

- **Development database reset (done, 2026-11-22).** On the user's explicit authorization, the development database `abig_treasury`
  (localhost:5433; the application has never been deployed) was reset; the reset committed at 16:00:02 EAT, after a verified backup and
  a passing rehearsal on a disposable copy.
  The backup is a custom-format archive stored outside the repository with its checksum; the restore into a disposable database on the
  isolated test server matched the original table by table. The same script then ran on `abig_treasury` in one transaction, after
  checking the database identity and every starting row count. It removed every payment request (14), installment (17), request and
  approval event (54, 39), adjustment (5), attachment record (8), notification (50), balance log entry (24), treasury week (8),
  balance-check item (7), reconciliation line (8), recurring template (4) and the transaction-related audit events (101 of 138), and reset
  the four accounts' current and reserved balances to 0, the defaults of an account with no history. Only the named delete-blocking guard
  triggers were disabled inside that transaction and re-enabled before it committed; foreign keys stayed enforced. No migration was run
  and no structure was changed.
- **The verified baseline.** Verified after the reset: no payment request, installment, balance log entry, reservation, treasury week,
  reconciliation record or notification remains; no legacy obligation exists, since no request is AUTHENTICATED or PAID; all 46 integrity
  checks report zero; no orphaned row across the 105 foreign keys; schema, migration history (40), functions, triggers (72, all enabled),
  indexes, constraints and grants are identical to before the reset. Retained as test fixtures: the four companies; 16 users (14 demo
  users, the system user and one user added by hand through the application) with their memberships, roles and group grants; 3 banks; the
  4 accounts and their 6 access grants; 4 company logos; 7 suppliers with 5 bank details and 7 company links; 4 authentication events and
  37 configuration audit events. All configuration (permissions, roles, role permissions, tax and treasury settings) is unchanged.
- **Legacy steps kept as safeguards.** §7 is unchanged, for any future explicitly authorized legacy exception. On the verified baseline the
  migration finds no `legacy_debited` request, so it creates no `legacy_obligations` row and no legacy documentary installment; the T1
  and T1a refusals stay in force regardless.
- **Pre-check (verification only).** Before any other step, the migration lists every legacy obligation it would create (§12 item 11) and
  stops if there is any. The verified baseline has none, so one can only come from activity after the reset (a payment request
  authorized or paid under the current request-level model) or from data proposed for migration. The pre-check never resolves,
  classifies or changes anything. In production it runs on the fresh database after master-data provisioning and before go-live (M3,
  §0).
- **If the condition fails.** An unresolved legacy obligation discovered by the pre-check, the rehearsal or any review, or proposed for
  migration, fails the clean-start condition: the migration is not applied and implementation does not proceed until the obligation is
  resolved, or until the user explicitly approves a separate exception-handling decision (none exists; this plan defines no exception
  path). X1–X4 then become applicable again (`01` §15).
- **X1–X4** are not applicable to the verified clean-start baseline (`01` §15).
- **Outside the reset.** The reset covered the database only. Two files in the application's storage directory that only the removed
  attachment records referred to were left in place; the four company logo files are still referenced by their retained rows.

## 8. Companies and onboarding

- `activated_at`/`activated_by` added. The four existing active companies: `activated_at = created_at`, `activated_by = NULL`, audit entry
  `COMPANY_ACTIVATION_BACKFILLED`. Inactive (deactivated) companies: `activated_at = created_at`, still inactive.
- New companies are created inactive from the release onward.
- `20261124000000_company_activation_corrections` (CA1–CA7): adds `companies.activation_version` (0) and the table `company_setup_baseline` (empty between
  transactions). It changes no stored row. It stops before any change if the first migration is missing or if it is already there.
- **Existing active companies without the full setup (CA7)** stay active. `ops/verify-integrity.sql` lists them; they can be repaired and lose nothing they have.
- `20261124000100_company_repair_and_person_deactivation` (P20–P22): functions, triggers and privileges only; no stored row is changed. The application role loses
  `UPDATE (is_active)` on `users`, and on `company_memberships` `UPDATE (valid_to)` and `INSERT` of anything but company and person. The previous application
  therefore cannot deactivate a person on the new schema (it fails, changing nothing).
- `20261124000200_person_deactivation_hardening`: policies, functions, triggers, one check and one empty column (`payment_requests.schedule_held_version`); no stored row is
  changed. It stops if an audit entry of a person's deactivation already names a company.
- **Order of a release:** stop the website and the worker, back up, migrate, start the new version. The previous version must not run on the new schema: it cannot
  edit or activate a company or deactivate a person (it fails and changes nothing). The migrations take short exclusive locks on `companies`, `users`,
  `payment_requests`, `audit_events` and others; with the application stopped they take seconds. Downtime is needed; it is short. Details: [OPERATIONS.md](../OPERATIONS.md).
- **Application and schema go together.** The corrections drop `admin_update_company` with five arguments and `admin_activate_company` with one. The
  previous application on the new schema cannot edit or activate a company (it fails, changing nothing).
- **Forward-only (CA5A).** No down migration. Backup, failure handling, decision points and restore: [RECOVERY.md](../RECOVERY.md), rehearsed on disposable
  databases only.
- **`prisma/schema.prisma` (CA5B)** describes the migrated database again and is compared with it by `tests/prisma-schema.test.ts`. It creates nothing: no
  `prisma db push`, `migrate dev` or `migrate deploy`.

## 9. Letter numbering initialization

- **Fresh start (A3, C2, O8).** Registers start empty at go-live; nothing is imported, registered or backfilled. Each issuing company's
  first generated letter in an Ethiopian year is `{abbreviation}-PMS-001/{year}` (e.g. `ASKU-PMS-001/2019`, `BERB-PMS-001/2019`,
  `DAILY-PMS-001/2019`, `BEES-PMS-001/2019`); every company restarts at 001 on መስከረም 1 of each new Ethiopian year.
  `letter_numbering_start = 2026-11-21` (ህዳር 12 ቀን 2019 ዓ.ም) is configured as the earliest date the series may carry.
- **Company abbreviations (O8, U4).** Not backfilled: `companies.letter_abbrev` starts NULL and unlocked; the System Administrator creates
  each abbreviation centrally before the company's first letter (§3). It locks when the company's first letter is issued (normal or
  registered emergency letter); historical numbers are never touched. The earlier `letter_number_series = 'ABIG-PMS'` configuration is not
  created (superseded by O8); there is no group-wide sequence.
- **Historical and hand-issued letters (C2).** Every letter issued before go-live, including letters handwritten between 21 November 2026
  and go-live, keeps its original number on its document, is not loaded into the register, consumes no sequence number and is never
  renumbered. There is no manual registration step and no backlog closure at go-live. (This supersedes both the earlier pre-go-live
  recording step and the N2 registration workflow.)
- **No manual letters after go-live (C2), except emergencies (O9, U5).** Manual and handwritten bank transfer letters stop at go-live; the
  normal register holds system-generated numbers only. The emergency tables (`emergency_outages`, `emergency_register_entries`,
  `emergency_payments`, `emergency_investigations`) start empty; they receive only emergency letters issued after go-live under the
  emergency procedure (outage or business urgency, IC2), with issued and voided numbers registered by the Finance Manager (IC5) after
  restoration or when normal processing resumes (T2). No historical letter is loaded into them. Each issuing company's Finance Manager
  receives a controlled, **pre-numbered paper register** for the current Ethiopian year starting at 001, with a protected digital backup
  where available (IC5); every emergency letter, during an outage or in the urgency case, takes its number from it (T2). Preparing the
  registers is an operational step before go-live, not a migration.
- Historical archives (BEES, Berbero) contain duplicates and inconsistent abbreviations; they stay as they are and are not imported.
- No bank letter abbreviation is configured for numbering: the number contains only the issuing company's abbreviation (O8).

- **Legacy letters (R6 narrowed by U6, IC1).** No letter is ever generated for a legacy documentary installment, so no number is allocated
  for one. A new authorized execution of an outstanding legacy obligation gets a **new** company-specific number from the same company/year
  register as every other letter. No letter is generated to fill a historical numbering gap. Numbers issued before go-live keep exactly
  their original form on their documents and are neither renumbered nor normalized.
- No historical cash execution data is reconstructed: the R5 fields apply to executions recorded after go-live (and to documentary records
  of legacy cash requests when an Accountant records them).

- **Reversals and recoveries (N3, C3–C6).** No historical correction is converted into a reversal or recovery record. Requests that were
  cancelled, rejected or corrected before go-live keep their existing records; `execution_reversals` and `execution_recoveries` start empty
  and apply only to executions recorded after go-live (and to documentary records, without accounting entries). No historical refund or
  return is reclassified as a recovery. The new permissions are granted to business roles by migration exactly as decided:
  `execution:reverse` and `execution:recovery_confirm` to `FINANCE_MANAGER` and `OWNER_FM` (C3, C6, H1); `installment:approve` to
  `FINANCE_MANAGER` and `OWNER_FM` and never to `OWNER`, with the I2 refusal of any approver holding the Authorizer function enforced by
  the approval function, not by grants (I2, H1); `letter_template:approve`, `emergency_payment:authorize`, `emergency_outage:declare`,
  `emergency_payment:register` and `emergency_investigation:manage` to `FINANCE_MANAGER` and `OWNER_FM` (Q9, O9, U5, IC5, IC6, H1); no
  grant to the historical `VERIFIER` name (H1); the `OWNER_FM` grants apply where that custom role exists (it is not created by a
  migration, and its current assignments have not been verified);
  no abbreviation-correction permission exists, because only the System Administrator corrects abbreviations (IC7, E1). The System
  Administrator needs no grant (SA:
  `app_has_permission` already returns true for an active System Administrator); no `users.is_system_admin` value is changed by migration.
  The separation-of-duties exemption for the System Administrator (U3) is a function change, not a data change; no historical approval
  row is altered.
- **X5, X6 and the Recovery module (Finance-approved 2026-11-23).** No backfill and no change to existing rows: the new
  `execution_reversals` columns, `payment_requests.replaces_reversal_id` (NULL for every existing request), the `HOLD_RELEASE` entry kind,
  `recovery_cases`, `recovery_entries`, `recovery_entry_reviews`, `not_recoverable_clearances`, `recovery_hold_releases` and `underlying_obligations` start empty or unused, and the
  P14 columns (`obligation_id`, `recovery_class` and its references) are NULL for every existing request; no obligation is inferred from history. No historical
  cancelled or rejected request receives a hold, a restored amount or a replacement link. `shortfall_amount`, the submission block and the
  shortfall alerts already exist and are kept; no shortfall is reconstructed for a past period, and an account already in shortfall is
  listed (§12 item 12) and stays blocked as today. No setting is added: the block keeps applying to shared and
  unshared accounts (P1).
  Permission `recovery:record` is granted to `ACCOUNTANT`, `FINANCE_MANAGER` and `OWNER_FM`; no Accountant receives
  `execution:recovery_confirm`. Outstanding reports gain the "open requests only" rule without any data change.
  Compatibility rules:
  - **Legacy:** `LEGACY_NOT_DEBITED` re-authorization is refused while its account is in shortfall (X5). A reversal of an execution that
    consumed no reservation (`legacy_prepaid`, documentary) creates neither a reservation nor a hold (C5a).
  - **Cancelled or rejected before go-live:** nothing is applied retroactively; X6 acts only on the reversal of an execution recorded after go-live.
  - **Cancelling or rejecting a request with executions** (new): releases only its remaining reservation; the executions and the request's
    recorded cancelled or rejected state are never changed by a later reversal or recovery.
  - **History:** no original request, execution, reversal, recovery or bank transaction is updated or deleted by any migration; corrections
    are new records (F2).
  - **Notifications:** `ACCOUNT_SHORTFALL_ALERTED` is written only for alerts sent after the migration; past alerts are not reconstructed.
- **Letter wording (R1).** `letter_wording_versions` starts with one `DRAFT` version. Entering the Finance-approved wording, unchanged, is an
  audited step once the approved texts are on file (sample-letter acceptance); no migration approves a version, grants the P12 permissions (P15) or
  supplies a missing word (billion).
- **Recovery entitlement (U9, IC10).** `execution_recoveries.entitled_company_id` (= the request's `debtor_company_id`) exists from the start;
  with no recovery rows at go-live there is nothing to backfill. No funding contributions are recorded or guessed. `recovery_accounting_events`
  starts empty; in the initial release it holds F2 correction records only (the F1 journal feature is deferred), and no chart-of-accounts mapping is
  created.
- **Emergency payments (O9, U1, U5, IC2–IC6, IC11).** `emergency_outages`, `emergency_register_entries`, `emergency_payments` and
  `emergency_investigations` start empty. `payment_requests.request_kind` is backfilled `NORMAL` for every existing request; no existing
  request becomes `EMERGENCY` and no historical payment is converted into an emergency payment. The `workflow_state` value `EMERGENCY` and
  the `emergency_status` column (M1) are added unused; no existing request takes them. Emergency letter templates
  (`kind = 'EMERGENCY'`) start as `DRAFT` like all templates (§10) and need the same Finance approval (R3).
- **Execution tax allocations (T3a).** `execution_tax_allocations` starts empty: allocation happens only when an execution becomes
  effective after go-live. No historical request, PAID or AUTHENTICATED, is allocated retroactively, and no request-level Net Payment, VAT
  or withholding value is changed.
- **Legacy reporting (T3c).** Every legacy request (both `LEGACY_ALREADY_DEBITED` and `LEGACY_NOT_DEBITED` obligations, and those not yet
  classified) keeps its existing per-request VAT and withholding report row with its original values; the migration records its original
  authorization timestamp for that row and sets its reporting basis to per request. That original date is what the row uses for ever: a
  later re-authorization of a `LEGACY_NOT_DEBITED` obligation neither changes it nor adds a row, so no legacy request moves into another
  reporting period. No `execution_tax_allocations` row is ever created for a legacy request, now or after go-live, including for an
  emergency payment linked to one.
- **Emergency payments on legacy obligations and reversal reservations (T1a, C5a).** No data migration is needed: every legacy obligation
  starts unclassified, so no emergency execution can be recorded or debited against it until it is classified with evidence (T1a), and the verified
  clean-start baseline (T5, §7a) contains no legacy obligation at all; no reversal exists at go-live, so the C5a reservation rule applies only to reversals recorded afterwards.
- **Abbreviation corrections (IC7, E1).** `company_letter_abbrev_corrections` starts empty; no historical letter number or PDF is touched by
  a correction at any time.

## 10. Template approval state

All templates start as `DRAFT`. No template is approved by migration. The four masters (ASKU, BEES, Berbero, Daily) are built from the
reference files as standardized templates (D3), rendered as PDF A4 with Noto Serif Ethiopic (D1, D4), and stay disabled until a Finance
Manager approves each version; no template is activated before Finance approves its rendered sample (R3: templates Finance-approved, sample review **pending**). Emergency templates likewise start as `DRAFT` and need Finance approval (R3 as extended by M2) before a
controlled offline copy can be produced. The Word files in `letter template/` are never imported or modified.

## 11. Internal transfers, ledger and reconciliation

- New kinds only (`INTERNAL` payee type, `TRANSFER_IN` balance entry, `TRANSFER_IN` reconciliation line). No existing row is reclassified.
- Locked weeks are never touched. Incoming-in-transit applies to balance checks recorded after the release.
- Existing transfers between a company's own accounts that were entered as ordinary supplier payments (as seen in the BEES archive) stay as
  recorded; they are **not** reclassified automatically. Finance may list them for information.

## 12. Review list produced by the rehearsal

1. Person or one-time Telebirr requests whose destination cannot be read as a mobile.
2. Recurring templates without a usable destination.
3. Current destination rows whose historical status is `PENDING` or `REJECTED`.
4. One-time payees without classification.
5. Duplicate Telebirr references within one wallet.
6. Every legacy obligation (AUTHENTICATED or PAID at go-live) with its amount, payment method, historical debit count and total, and
   whether it is not yet paid; each must be classified `LEGACY_ALREADY_DEBITED` or `LEGACY_NOT_DEBITED` from verified historical records and
   bank evidence before any new execution, and those with missing, conflicting or ambiguous evidence stay flagged (IC1, T1).
7. New-model requests whose installments add up to **more** than the request total (none should exist: `assert_submittable` enforces equality
   today; listed as a safety net, since O1/O2 forbid exceeding the Net Payment). Plans that add up to less are valid under O2 and are not
   listed.
8. Banks without `name_am`; accounts without branches (informational). Short codes or mobiles used by several payees (informational, DM7). Open requests whose details are not current (DM2).
9. Existing installments by class at go-live (informational): new-model drafts that move automatically to awaiting approval when their
   request is authorized and then need Verifier approval (I2, O4, O5, U7, IC8), and legacy documentary installments that need none (U6).
10. Issuing companies without a configured letter abbreviation (O8; every company that will issue bank letters needs one before its first
    letter).
11. Legacy obligations (requests AUTHENTICATED or PAID at go-live) found despite the verified clean-start baseline (T5, §7a). This list must
    be **empty**; any entry stops the migration and fails the clean-start condition.
12. Accounts in shortfall (reserved above current) at migration (informational: an allowed state today, shown and blocked by the existing
    rule; nothing is adjusted).
