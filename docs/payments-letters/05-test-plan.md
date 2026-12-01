# Deliverable 5: Test plan

Status: **specification, not implemented.** All database tests run only on the isolated test server (`127.0.0.1:55432`, `abig_test_*`
databases) through `tests/helpers.ts` `setupDb`, as today. No test touches `abig_treasury` or `abig_finance`. Each phase ships its tests;
the full existing suite (currently 63 files, 981 tests) must stay green, with the destination-verification tests rewritten to the new rule.
Tests are written only for phases the user has authorized (`02` §0a: Phase 1 since 2026-11-23). The 2026-11-22 reset of
the development database and its verification are recorded in `03` §7a; the tests here verify the migration's refusal to carry a legacy
obligation (§13a).

**Status of Finance decisions** ([07, the register](07-finance-decision-register.md), source of truth). Tests of **Finance-approved** rules assert them as decided,
P1 (unshared accounts), P3 and P10 (`NOT_RECOVERABLE` exceptions), P11 (cumulative cap), P12 (wording changes) and P14 (recovery, lock, remaining obligation) included. The amount wording (†, `04` §8)
and the emergency wording are **project recommendations** put to Finance in the **sample-letter acceptance**, the only remaining Finance approval
blocker. **Deferred feature:** the F1 journal (no test of it in the initial release). **Open points** are tested as their interim behaviour (§6e).
Passing tests in an isolated development/demo environment is **not** production approval.

Golden values for wording (§14) use the one common table (R1) and the standardized beneficiary sentences (R2, short code only for Telebirr
B2B, T4), both Finance-approved without corrections on 2026-11-23, except the amount wording marked † in `04` §8 (sample-letter acceptance, SL5);
golden values are taken from the approved texts once they are on file (`01` §15 C), and no billion value is asserted until its wording is supplied. Short-code tests use the approved,
active rule (R4: required, no whitespace, no numeric-only, prefix or length restriction; variable length).
Accounting tests check F2's separate correction records and that no journal entry, account code or mapping exists; tests of the F1 journal belong to
the next update.

## 1. Payment routes (every layer)

- Each allowed route end to end: create → submit → verify → authorize → execute → document.
- `TRANSFER + TELEBIRR_MOBILE` refused by: the form (option absent), the server action, the table check, `assert_submittable` at submit,
  verify and authorize, `execute_installment`, and recurring generation.
- `TELEBIRR` from a bank account and `TRANSFER` from a wallet refused (existing `assert_method_fits_account`).
- `CASH` and `CHEQUE` keep their routes and need no destination type; their execution follows §6 (D8).

## 2. Roles and permissions

- Accountant: creates requests, maintains destinations and branches, prepares draft installments before authorization (U7), plans, edits
  and deletes installments (O1–O3), executes approved installments, generates letters; cannot verify, authorize, approve installments,
  reverse executions, confirm or reopen recoveries (it may record recovery information and documents, §6d), set company abbreviations, declare an outage, register emergency letters or act under
  the emergency authority. There is no action for recording a hand-issued normal letter number (C2).
- Finance Manager (`FINANCE_MANAGER`, the Verifier function, H1): verifies requests and approves installment amounts (I2), only after the
  request is authorized (O4); never approves an installment it planned; holds the emergency authority (O9). No grant goes to the
  historical `VERIFIER` name, and no test assumes such a role exists.
- Finance Manager: additionally approves templates, reverses executions (C3), confirms and reopens recovery outcomes (C6, O6, U8), declares
  an outage and registers emergency letters, outages, issued and voided register entries and emergency executions (U5, IC5), investigates,
  resolves and escalates emergency discrepancies (IC6); holding `FINANCE_MANAGER` alone, cannot authorize; cannot set or correct company
  abbreviations (E1).
- **Combined `OWNER_FM` (H1):** a holder authorizes requests and succeeds at every Finance Manager action of this feature (verification,
  emergency authority, reversal, recovery outcomes and reopening, template approval, outage declaration, emergency registration,
  controlled offline copies, investigations); **installment approval is refused** (I2: it holds the Authorizer function), also for an
  installment it did not plan; separation of duties still holds on each request (it cannot verify and authorize the same request).
- **I2 against any Authorizer (H1):** a user holding both `OWNER` and `FINANCE_MANAGER` in a company (for example the seed user holding
  all three roles) is refused installment approval in that company; a user holding only `FINANCE_MANAGER` there succeeds; the integrity
  check "installment approved by a user holding the Authorizer function" reports zero and detects a seeded violation.
- Owner (Authorizer, `OWNER` alone): authorizes; cannot verify, approve installment amounts, reverse, confirm recoveries or act under the
  emergency authority.
- **System Admin (SA):** succeeds at **every** application action in every company without any role grant, for each new function in this
  plan: plan, edit, delete, approve and execute installments; reverse; record, close and reopen recovery outcomes; approve templates; set
  create, maintain and correct company abbreviations, approving its own corrections (U4, E1); generate letters; declare outages, register emergency payments and record their
  execution (U5); create and activate companies. Each such action writes the same audit event as for a business user, with the System Admin as actor.
  Removing the System Admin flag removes every one of these abilities that came only from it.
- Activation, abbreviation creation, maintenance and correction, and other administration actions refused for any non-admin user (U4).
- Group reporter: reads, never acts.
- Separation of duties on every request (existing constraints) for business users, including after a destination-change return.
- **System Admin and separation of duties (U3):** the same System Admin creates, verifies and authorizes one request; plans and approves the
  same installment; each step succeeds with no override approval, no `SOD_OVERRIDE` flag and no warning, and each audit entry records the
  System Admin's identity and timestamp. The same sequences by a business user holding all the roles are still refused (existing checks
  unchanged for business users). For the checks that exist today this is tested with the separate change of DM6, not with Phase 2; until then they still refuse an administrator.

## 3. Shared accounts

- Issuer = `account_owner_company(source)`: letterhead, wording and numbering register are the owner's.
- The letter text never contains the debtor company's name or an on-behalf-of phrase.
- Paying company without USE access refused; USE-only access does not make an account an internal-transfer destination.
- Owner without an approved template or register: bank-originated requests from that account refused at submission and generation, for
  owner and sharing companies alike.
- Cash totals count a shared account once (owner); the payment appears under the debtor in payment reports.
- X5 (§6d): a reservation shortfall on a shared account blocks new submissions by the
  owner and by every `USE`-access company alike; ownership, access and issuer results are unchanged.
- Full identifiers visible to anyone who can read the record; no reveal audit written; others still cannot read the record.
- **Shared company account (DM4):** the full number is returned with full access (`app_account_access` = `FULL`) and refused otherwise, `USE` by another company included; an account that is not shared follows Q1; on every screen, report, export, voucher and function.

## 4. Templates

- Draft templates cannot generate; approval by a Finance Manager of the company (or a System Admin, SA) records approver, time, version,
  status; approval by an `OWNER_FM` holder of the company succeeds (H1); approval by an Accountant, Owner or a Finance Manager of another
  company refused.
- **Invalidation after material change:** editing an approved template's wording, letterhead, layout or paper creates a new draft version;
  the approved version cannot be modified in place (trigger refuses); generation keeps using the last approved version until the new one is
  approved; once the new one is approved, letters use it and record its version; retiring a version stops it.
- Renderer uses only template data: a test company with a brand-new template renders without code changes.
- **Customization without rebuilding (R1):** on the same build, a new template version with changed layout or wording renders the change once
  approved; an approved version cannot be edited or deleted; every version, approver and time stays readable; issued PDFs are byte-for-byte
  unchanged. Common wording table: a changed draft version renders in preview only, and a template keeps the wording version it was approved with; the first version equals the Finance-approved text exactly (once on file), and the † amount wording
  (`04` §8) is not in an approved version before Finance accepts it.
- **Controlled wording changes (P12, Finance-approved):** a later wording version is proposed by authorized Finance personnel and cannot be used before the
  designated Finance approver approves it and its effective date is reached; version, proposer, approver, approval record and effective date are
  stored and cannot be changed; letters already issued, their stored PDFs and historical records are byte-for-byte unchanged; anyone else is
  refused. Interim (P15): proposer and approver must differ, and while the function is off every attempt is refused.
- The four masters (D3): each contains the beneficiary bank and branch placeholders and the approved short-code paragraph; company name and
  letterhead differ per company; Daily renders `ቅርንጫፍ` and never `ብራንች`.
- **Telebirr B2B content (T4):** for a bank → `TELEBIRR_SHORT_CODE` letter on each of the ASKU, Berbero, Daily and BEES templates, text
  extraction finds the beneficiary's short code and does **not** find the payee's registered name (a test payee with a distinctive name);
  no template has a registered-name placeholder; generation succeeds for a destination with no registered name stored; generation is
  refused (nothing posted) when the short code is empty or contains whitespace; a short code with letters, a leading zero or any length is
  accepted (no numeric-only, prefix or length rule, R4); codes of 6, 8 and 10 digits are all accepted, and so is any other length.
- No DOCX route or output exists (D1); the Word files in `letter template/` are never read by the application.

## 5. Letter numbering

- 200 concurrent allocations for one company and year: 200 distinct consecutive sequences, no gaps created by contention.
- Yearly restart: last letter of Ethiopian year 2019 then first of 2020 gets sequence 001.
- Cancelled numbers never reused; superseded letters keep their number; numbers padded to three digits and never truncated
  (`ASKU-PMS-1000/2019` stays 1000).
- **Company-specific format (O8):** with abbreviations `ASKU`, `BERB`, `DAILY`, `BEES` configured, each company's first letter of
  Ethiopian year 2019 is exactly `ASKU-PMS-001/2019`, `BERB-PMS-001/2019`, `DAILY-PMS-001/2019`, `BEES-PMS-001/2019`
  (`{abbreviation}-PMS-` + sequence padded to at least three digits + `/` + Ethiopian year); every generated PDF prints the complete number
  (text extraction); no number contains `ABIG-PMS` or a bank abbreviation; `number_text` cannot be supplied by a caller.
- **Separate sequences, no group-wide sequence (O8):** letters generated alternately for ASKU and BERB give ASKU 001, 002, … and BERB 001,
  002, … independently; a duplicate `(company, Ethiopian year, sequence)` or a duplicate full number is refused by the database (direct
  insert); two companies never share a number.
- **Abbreviations (O8, U4):** a company without a configured abbreviation cannot issue a letter (execution of a bank-originated
  installment refused up front, nothing posted); only a System Admin can create or change an abbreviation (Accountant, Finance Manager,
  `OWNER_FM` holder and Owner refused); a duplicate abbreviation across companies is refused; the abbreviation can be changed freely before the
  first letter and is locked in the transaction that allocates the company's first normal number or registers its first emergency letter;
  after that `set_company_letter_abbrev` is refused, also for a System Admin; a change is possible only through the IC7 correction
  workflow below.
- **Abbreviation correction (IC7, E1):** a System Admin corrects a locked abbreviation alone in one action, with no Finance Manager
  involvement; without a reason or without evidence it is refused; a Finance Manager, `OWNER_FM` holder, Accountant or Owner is refused; the
  correction row records old and new abbreviation, reason, evidence, the System Admin's identity, date and time, and `COMPANY_LETTER_ABBREV_CORRECTED`
  is audited; letters generated afterwards use the new abbreviation; every earlier normal and emergency letter number and every stored PDF
  is byte-for-byte unchanged (snapshot and checksum).
- **Start of the sequence (A3, C2):** on an empty register each company's first generated letter in Ethiopian year 2019 is
  `{abbreviation}-PMS-001/2019`, the next `-002/2019`, independently per company; the first letter dated on or after መስከረም 1 ቀን 2020 ዓ.ም
  (12 September 2027; ጳጉሜ 6 ቀን 2019 ዓ.ም is 11 September 2027) is `{abbreviation}-PMS-001/2020`; a letter generated just before and one just after the year boundary get 2019 and
  2020 numbers respectively; a number issued by the system is never reused (including after supersession or cancellation).
- **No historical import or consumption (C2):** with historical letters of Ethiopian year 2019 numbered 001 to 309 on paper (including
  letters handwritten after 21 November 2026), the first generated letter is still `{abbreviation}-PMS-001/2019`; the register contains no
  historical row.
- **No manual path for normal numbers (C2):** no server action, route, screen or database function accepts a hand-issued normal number; a
  direct insert into `letter_numbers` that bypasses `allocate_letter_number` is refused; no backlog closure exists and generation is never
  blocked waiting for one. Registering an emergency number (§6c) never writes `letter_numbers` and never changes the next normal number.
- **Legacy letters (R6 narrowed by U6, IC1):** generating a letter for a documentary execution or a legacy documentary installment is
  refused and consumes no number; creating a documentary execution record allocates no number; generating a letter for an installment
  without an execution record is refused and consumes no number. A new authorized execution of an outstanding legacy obligation by bank
  transfer gets a **new** number from the same company/year register; mixed concurrent generation of such letters and ordinary letters
  yields distinct consecutive numbers; no historical number is reused and no letter is generated for a historical gap.

## 6. Installment execution and partial payments (D7, D8)

- Authorization moves no money; execution debits current and reserved by exactly the installment's approved amount.
- **One execution per installment (D7, N3, O3):** a second execution of the same installment refused, before and after a reversal (unique
  index and function check); one ledger row. After a reversal the installment is `REVERSED` and cannot be executed; the replacement is a new
  installment.
- **Exact amount:** the execution amount always equals the installment's approved amount; a direct insert with a different amount is refused by the trigger;
  the server action exposes no amount field.
- **No partial, split or over-execution:** an attempt to record part of an installment, two executions for one installment, or an amount above
  the installment is refused; the request total can never be exceeded.
- Executing an installment of an unauthorized (DRAFT, RESERVED, VERIFIED, REJECTED, CANCELLED) request refused.
- Partial payment = some installments executed: totals Net Payment / active planned / effectively executed / paid / remaining /
  available for planning correct after each step (Example A of Deliverable 4).
- **Two calculations (I1, O1):**
  - Remaining = `total_amount` − Σ non-reversed executions, and available for planning = remaining − Σ active installments, each from its
    single function, for: nothing planned; drafts before authorization; installments awaiting approval; approved; one, several and all executed (remaining 0); after a
    reversal (both restored by exactly the reversed amount); after a reversal and its replacement installment; after two reversals of
    different installments; after an edit and a delete. The worked sequence in Deliverable 4 §6 is reproduced exactly, column by column.
  - Drafts, installments awaiting approval and approved installments all reduce the planning capacity; none reduces the remaining amount
    (IC8). Legacy documentary installments are in neither figure.
  - Executing an installment leaves the planning capacity unchanged (moved from planned to executed, not deducted twice) and reduces the
    remaining amount by its amount.
  - A reversed installment stops counting as active planned; a deleted installment never counts.
  - The planning and editing screens and actions return both figures; no action accepts either figure as input.
  - Planning above the available-for-planning amount refused; equal to it accepted. Executing an approved installment above the remaining
    amount refused, nothing posted (defensive check).
  - No double counting: a reversed execution never counts in "effectively executed"; documentary executions never count; `active planned
    + effectively executed ≤ Net Payment` after every scenario (integrity check).
- **Partial plans (O2):** a request can be authorized and executed with a plan totalling less than the Net Payment; installments added
  later are accepted while within the capacity; `assert_submittable` no longer requires the installments to total the request; a plan that
  would exceed the Net Payment is refused at every entry point (plan, edit, direct insert caught by the integrity check).
- **Draft installments (U7):**
  - While the request is DRAFT, RESERVED or VERIFIED, `plan_installment` and the request form store installments as `DRAFT`; the
    Accountant may edit or delete them within the capacity.
  - Approving a draft is refused (any role, any time before authorization); executing a draft is refused; nothing is posted.
  - **Automatic activation (IC8):** in the authorization transaction every active draft of the request becomes `AWAITING_APPROVAL`
    (audit `INSTALLMENT_ACTIVATED`), with no Accountant action; deleted drafts stay deleted; execution is still refused until a Verifier
    approves; a forced failure of the authorization leaves the drafts as drafts.
  - Drafts of a REJECTED or CANCELLED request are never activated, can never be approved or executed and stay as history;
    `plan_installment` on such a request is refused.
  - Preparing a draft changes no balance, reservation or remaining amount (snapshot); only planning capacity.
  - **Destination change (IC9):** on an authorized request with installments in each state (draft, awaiting approval, approved,
    executed), a destination change returns the request to `RESERVED`; the approved installment goes back to `AWAITING_APPROVAL` with its
    approval cleared and `INSTALLMENT_APPROVAL_INVALIDATED` audited; the awaiting-approval installment stays so; the draft stays a draft;
    the executed installment, its letter, execution record and audit entries are byte-for-byte unchanged; approval is refused until
    re-verification and re-authorization; after re-authorization the draft activates automatically and each installment needs a fresh
    Verifier approval.
- **Editing (O3):**
  - Draft or awaiting approval: the Accountant edits the amount (within capacity + old amount) and date, or deletes it; the row is kept as
    `DELETED`; audit holds old and new values.
  - Approved, not executed: an amount change returns it to `AWAITING_APPROVAL`, clears approver and time, and execution is refused until a
    Verifier approves again; the withdrawn approval is in the audit entry.
  - Executed or reversed: edit and delete refused (function and trigger); the amount an execution matched can never move.
  - Replacement after reversal: the new installment starts `AWAITING_APPROVAL`, records `replaces_installment_id`, cannot be executed until
    freshly approved, and inherits no approval from the reversed installment.
- **Installment approval (I2, O4):**
  - Executing an installment that is `AWAITING_APPROVAL` refused, nothing posted; after a Verifier's approval it succeeds.
  - Approval while the request is DRAFT, RESERVED (submitted, not verified) or VERIFIED (not authorized) refused; after authorization it
    succeeds (O4).
  - Approval by a Finance Manager (`FINANCE_MANAGER`) succeeds and records approver, time and the approver's roles; by an Owner
    (Authorizer), an `OWNER_FM` holder or any user holding the Authorizer function in the company (I2, H1), an Accountant, a Group reporter,
    or a user of another company refused; by the user who planned the installment refused even if that user also holds `FINANCE_MANAGER`
    (function and trigger); a System Admin succeeds in every case (SA, U3).
  - Approval moves no money: balances, reservations, ledger rows, letters and both calculations are unchanged (snapshot comparison).
  - Approving an installment neither verifies nor authorizes the request, and request verification/authorization approves no installment.
  - A second approval of an already approved installment refused.
- **Existing installments (O5, U6, U7):** after migration no installment is `APPROVED`; an existing installment of a new-model request is a
  `DRAFT` and cannot be executed until its request is authorized and a Verifier approves it; legacy installments are `LEGACY_DOCUMENTARY`
  with no approval status; the request's verification, authorization and history rows are unchanged (snapshot).
- **VAT and withholding allocation (T3a):**
  - **Single execution:** a request settled by one execution gets the full original VAT and withholding (final execution).
  - **Partial execution:** after one of two executions only that execution is allocated, by its share; drafts, awaiting-approval, approved
    and unexecuted installments have no allocation row; planning and approval write none.
  - **Mixed emergency and normal:** the Deliverable 1 example (300,000 / 45,000 / 6,000; emergency 100,000, normal 200,000) gives exactly
    15,000/2,000 and 30,000/4,000; the emergency allocation is computed from the normal request's original values, and no function
    recalculates VAT or withholding from a rate for either execution.
  - **Rounding and residual:** the three-execution example in Deliverable 4 §7 gives non-final allocations rounded to the santim and a final
    execution carrying the residual; cumulative allocations equal the originals exactly; with a tiny VAT amount and amounts chosen so that
    rounding would overshoot, the non-final allocation is limited, the execution still succeeds, the cumulative allocation never exceeds
    the original and the final residual is not negative (ceiling).
  - **Original values unchanged:** request-level Net Payment, VAT and withholding are byte-for-byte unchanged after every execution, reversal
    and replacement (snapshot).
  - **Reversal and replacement:** reversing an execution writes one `ALLOCATION_REVERSAL` with the negated amounts in the current open period
    and leaves the original `ALLOCATION` unchanged; reversing the residual-bearing final execution and executing a replacement makes the
    replacement the new final execution with the correct residual; effective totals never count the reversed and the replacement execution
    together; a second `ALLOCATION` for the same execution is refused (unique).
  - **Concurrency:** two executions racing to be the final one: they serialize on the request row; exactly one carries the residual; totals
    reconcile exactly; repeating the race with the commit order reversed gives the same non-final values and the same totals.
  - **ROUND_HALF_UP (T3b):** the exact-midpoint example in Deliverable 4 §7 (VAT 150.13, withholding 20.01, two executions of 500.00 on a
    1,000.00 request) gives 75.07/10.01 for the first execution, not 75.06/10.00 (half-even would fail this test), and 75.06/10.00 for the
    final one; a value just below a midpoint (…xx4999) rounds down and just above (…xx5001) rounds up; the three-execution example gives
    5,000.00, 5,000.00, 5,000.00.
  - **Two-decimal precision (T3b):** every stored `vat_allocated` and `withholding_allocated` has exactly two decimal places; the column type
    is `NUMERIC` with scale 2; no allocation function, view or TypeScript path uses floating-point types (schema and code review check plus a
    large-amount test, e.g. Net Payment 999,999,999,999.99, where floating point would lose santim).
  - **Final residual and exact reconciliation (T3b):** for randomized sets of 2–20 executions with amounts summing to the Net Payment, the
    final execution's allocation equals the original minus the sum of the others, and the cumulative allocations equal the original VAT and
    withholding exactly, for emergency and normal executions alike.
  - **Legacy (T3c):** for a `LEGACY_ALREADY_DEBITED` and a `LEGACY_NOT_DEBITED` obligation, each with a new execution (the latter after
    re-authorization): no `execution_tax_allocations` row exists (a direct insert is refused); the VAT and withholding report still shows
    exactly one per-request row per legacy request, with its original values and original authorization date, labelled as per-request; no
    execution-level row appears for them; the integrity checks "allocation row for a legacy request" and "legacy request with more than one
    per-request VAT row" report zero and each detects a seeded violation; an emergency payment linked to a legacy request likewise creates
    no allocation and no additional VAT or withholding row (§6c).
  - **Original reporting date (T3c):** a `LEGACY_NOT_DEBITED` obligation authorized in one reporting period and re-authorized in a later one
    keeps its single per-request VAT and withholding row in the original period; the later period's VAT and withholding report has no row
    for it; the original authorization timestamp used by the row is byte-for-byte unchanged and the re-authorization appears in the
    approval history.
  - **Integrity checks:** the four T3a checks (`02` Phase 7) report zero after every scenario and each detects a seeded violation.
- Cancelling with a remainder releases only the remainder.
- **Cash (D8, R5):**
  - Execution refused without the actual payment date, without the recipient's full name (blank or whitespace only), or without the explicit
    hand-over confirmation; in each case nothing is stored and nothing is debited.
  - With all required fields and the confirmation: one execution, `confirmed_by` = the signed-in Accountant and `confirmed_at` = server time
    (supplied values ignored), cash account debited by the installment amount and marked processed, audit `CASH_HANDOVER_CONFIRMED`.
  - The amount cannot be supplied or edited: the action has no amount field and the function takes none; a direct insert with another amount
    is refused.
  - Receipt number optional: execution succeeds without it and stores it when given.
  - Evidence attachment optional: PDF/PNG/JPEG up to 10 MB accepted and linked to the execution; other types, oversized or mismatched files
    refused (existing attachment validation); visible to whoever can read the request, not to other companies.
  - Only an Accountant of the debtor company can execute among business roles; Finance Manager and Owner refused; System Admin succeeds
    (SA).
  - The cash voucher shows recipient, receipt number (when present), confirmer and time per installment.
- **Cheque (D8, A2):** each cheque installment executed once with its own cheque number and actual date; refused without either; succeeds
  with **no** confirmation flag (a supplied confirmation is ignored, not required); outstanding until the balance-check tick; reconciled per
  execution; the voucher shows each cheque number.
- **Bank transfer (A1):** recording the execution debits the source and generates the letter in one transaction: afterwards the execution,
  the `PAYMENT` row, the letter record, its number and the stored PDF all exist; a forced failure at any of these steps leaves none of them
  (and no consumed number); the execution is refused up front when the issuer has no approved template or register, with nothing posted.
  Status after execution is "Instruction issued": no letter, voucher, report or screen says "processed" or "paid" until the balance-check tick
  and the locked week. The same holds for bank-originated internal transfers (plus the destination credit in transit).
- **Telebirr and transfer:** same one-execution and exact-amount rules.

## 6a. Legacy requests (D6)

- Requests AUTHENTICATED or PAID at go-live are flagged `legacy_debited` for every method.
- `execute_installment` on a legacy documentary installment refused; the account balance and the balance log are unchanged (snapshot).
- **Legacy obligation classification (IC1, T1):**
  - After migration every legacy obligation has a `legacy_obligations` row with its ledger facts and **no** classification; the migration
    never classifies.
  - Classification without bank evidence refused; `LEGACY_ALREADY_DEBITED` for an obligation with no historical debit row, `LEGACY_NOT_DEBITED`
    for one with a historical debit row, and any classification where more than one historical debit row exists are refused and the
    obligation is flagged for review; ledger facts cannot be supplied by a caller.
  - Planning or executing against an unclassified or review-flagged obligation refused; a plan above the verified outstanding amount refused.
  - `LEGACY_ALREADY_DEBITED`: the installment needs a Verifier's approval; its execution records the payment, posts **no** debit
    (`legacy_prepaid`, no `debit_entry_id`; the obligation's debit count unchanged), and for a bank transfer generates a letter with a new
    company-specific number. Any debit for it is refused by check and listed by the integrity check.
  - `LEGACY_NOT_DEBITED` (fixture with no historical debit row): installment approval is refused until the obligation has been verified and
    authorized again (`start_legacy_reauthorization`, then Verifier and Authorizer); each new execution then posts **exactly one** debit and
    gets a new letter number; total debits never exceed the obligation amount.
  - Integrity checks "debit posted for a `LEGACY_ALREADY_DEBITED` obligation", "`LEGACY_NOT_DEBITED` execution without exactly one debit",
    "debits of a legacy obligation above its amount" and "more than one debit for the same legacy obligation" report zero after every
    scenario, and each detects a deliberately seeded violation.
  - Request-level reconciliation (Example B4 of Deliverable 4) shows the historical debit, the documentary record and the new execution as
    separate lines; the request-level outstanding item excludes the amount carried by the new execution; no amount is outstanding or
    reconciled twice.
  - Historical rows (legacy debit, documentary records, original letter references) are unchanged (snapshot).
- `record_documentary_execution` on a legacy request: one per installment, exact amount, no ledger entry (constraint); a second one refused.
- `record_documentary_execution` on a new-model request refused.
- `record_documentary_execution` requires the actual execution date and method details (and, for a legacy cash request, the R5 recipient and
  confirmation); without them it is refused.
- **Legacy documentary installments (U6):** they are `LEGACY_DOCUMENTARY`, need no Verifier approval (`record_documentary_execution`
  succeeds without one), cannot be approved, planned, edited or executed through the new-workflow functions, never post a debit, never
  generate a letter (§5, IC1), are excluded from both calculations, and are labelled "Legacy (documentary)" separately from executable
  installments on the request page, vouchers and reports. New installments still need Verifier approval.
- A legacy request is outstanding, reconciled and marked Paid at request level as before, except for amounts carried by its new executions
  (T1) and except a `LEGACY_NOT_DEBITED` request, which has no request-level outstanding item; its documentary executions do not change
  balances, outstanding totals or reports.
- RESERVED and VERIFIED requests at go-live follow the new model; their reservation is kept and consumed by executions.
- The duplicate-debit integrity checks for legacy obligations (above) report zero after every scenario above.
- No letter is ever generated for a legacy documentary installment (U6, IC1); the register is unchanged by any documentary action.

## 6b. Reversal, replacement and external recovery (N3, C3–C6)

- **Immutability:** an execution cannot be deleted; no field can be updated except the processed and paid markers and a still-empty bank
  reference on a transfer (each audited); its `PAYMENT` row stays (existing `bank_balance_history` immutability); its letter and PDF stay.
  Reversal and recovery rows cannot be updated or deleted either.
- **Who may reverse (C3):** a Finance Manager of the request's company succeeds alone, with no second approval step, and so does an
  `OWNER_FM` holder (H1); a System Admin succeeds (SA, audited as actor); an Accountant, an Owner, a Group reporter and a Finance Manager
  of another company are refused. A reversal without a reason is refused.
- **When (C4):** reversal succeeds for an execution that is (a) not yet processed, (b) ticked as processed by the bank, (c) in a locked
  week. In case (c) the locked week, its reconciliation lines and figures, and the execution's processed and paid markers are byte-for-byte
  unchanged (snapshot), and the `REVERSAL` row falls into the current open week.
- **Reversal effect (C5):** linked to exactly one execution (a second reversal refused); the request's remaining amount rises by exactly the
  execution amount; reserved + amount; **current balance unchanged**; one `REVERSAL` row; the original execution, ledger rows, letter and
  audit entries untouched (snapshot); recovery status Pending with outstanding recovery = the amount. A reversal when funds are short (X5)
  and after the request was cancelled or rejected (X6): §6d. **C5a:** reversing a normal execution restores exactly the reservation it consumed; reversing a
  `legacy_prepaid` execution or an emergency execution with no linked request writes **no** `REVERSAL` reservation row (reserved unchanged,
  snapshot); a `legacy_prepaid` reversal restores the obligation's outstanding amount, an unlinked emergency reversal changes no normal
  request (M1, §6c), and both allow recovery records as usual; in every case the original execution and
  the reversal are separate rows and neither can be updated or deleted.
- **Replacement (O3):** after a reversal the reversed installment is `REVERSED` and refuses any execution; a replacement installment
  planned for it needs a fresh Verifier approval, then its execution gets a **new** letter number (e.g. `ASKU-PMS-009/2019` after
  `ASKU-PMS-008/2019`); the original number is never reused (also under concurrent generation); the original letter shows "superseded by
  reversal"; a replacement linked to an installment that was not reversed is refused.
- **Recovery records (C6):**
  - Recording an outcome without evidence or without the explicit confirmation is refused and stores nothing; by anyone other than a Finance
    Manager, an `OWNER_FM` holder (H1) or a System Admin refused; `confirmed_by` and `confirmed_at` come from the session and server time (supplied values ignored).
  - Partial recoveries: 60,000.00 then 40,000.00 against a 100,000.00 reversal → statuses Partially recovered then Fully recovered,
    outstanding 40,000.00 then 0; each record keeps its own amount, date, reference, evidence, Finance Manager and time; each posts one
    `RECOVERY` credit of its own amount.
  - Cap: a record that would take total confirmed recovery above the reversed amount is refused (including 0.01 over); two concurrent records
    that together exceed it: one succeeds, one is refused.
  - Cancellation: accepted only for an execution never ticked as processed and with no recovery rows; posts `CANCELLATION` for the full
    amount and removes the original from outstanding in the next balance check; refused after a processed tick, after any recovery row and
    for cash executions. Status Cancellation confirmed.
  - Not recoverable (O6, U2): refused without a reason or without evidence; accepted with both; no `bank_balance_history` row and no
    recovery credit (every balance unchanged, snapshot); status Not recoverable; the amount appears as a recorded financial loss /
    write-off in the "Not recoverable (written off)" report and on the request and the reversal; the execution, the reversal, earlier
    recovery rows, evidence and audit entries unchanged (snapshot). The reported amount is the outstanding amount
    only (e.g. 70,000.00 after a 30,000.00 recovery on a 100,000.00 reversal). **Initial release:** no `WRITE_OFF` event, journal entry or account
    code is written (F1 journal deferred).
  - Reopening after Not recoverable (O6): a `REOPENED` row requires a reason, posts nothing, returns the status to Pending or Partially
    recovered, removes the amount from the write-off report and allows further recovery records; the Not recoverable row stays; audit
    `RECOVERY_REOPENED`; by anyone other than a Finance Manager, an `OWNER_FM` holder (H1) or a System Admin refused.
  - Reopening Fully recovered or Cancellation confirmed (U8): refused without a reason or without evidence; accepted with both by a Finance
    Manager, an `OWNER_FM` holder (H1) or a System Admin, others refused; the reopened outcome rows and the status history are unchanged (snapshot); the outstanding
    recovery is recalculated without the reopened rows (Example D3 of Deliverable 4: 40,000.00, Partially recovered); a later recovery
    without its own evidence is refused; audit `RECOVERY_REOPENED`. Reopening changes **no** bank balance and no `bank_balance_history`
    row (snapshot); one `RECOVERY_CORRECTION` record per previously recognized recovery amount is written (F2; no account
    code).
  - Otherwise, after Fully recovered, Cancellation confirmed or Not recoverable, further records are refused.
  - Receiving account (O7): a recovery into the source account credits the source; a recovery into another active account owned by the
    entitled company credits only that account (source unchanged, snapshot) and appears in that account's balance check and
    reconciliation; a receiving account accessible to the entitled company through `company_bank_account_access` is accepted; an account
    of another company without access, or an inactive account, is refused; a recovery without a receiving account refused; every recovery
    row keeps its reversal and execution link.
  - Entitlement (U9): Example D4 of Deliverable 4: ASKU's payment from a BEES-owned shared account, recovered into an ASKU-owned account,
    is accepted; the row's entitled company is ASKU (the request's funding company), only the ASKU account is credited and appears in its
    balance check and reconciliation, the BEES source account is unchanged (snapshot); a receiving account owned by BEES but not accessible
    to ASKU is refused; the record links execution, funding company, source account, reversal and receiving account. The entitled company
    is always the request's `debtor_company_id` (IC10); no input can set another.
- **No reversal-as-recovery:** after a reversal, and until a confirmed record exists, no screen, voucher, PDF or report shows the payment
  as cancelled, refunded, returned, recovered or reversed externally; reports show accounting reversal, recovered amount and outstanding
  recovery as separate figures; request remaining amount and account balances are never combined.
- **Balance checks and reconciliation:** a reversal alone changes no balance-check figure; a confirmed recovery is incoming until ticked
  received and is matched to the statement deposit in reconciliation (deposit difference 0, not counted twice); money returned without a
  recovery record appears as an ordinary implied deposit.
- **Internal transfer:** reversal changes neither account's current balance; a confirmed recovery posts the destination debit and the source
  credit in one transaction (forced failure posts neither); a confirmed cancellation credits the source and clears the destination's
  in-transit credit; group cash unchanged throughout.
- **Legacy documentary records:** reversing one writes no ledger entry and allows no recovery record.
- Deferred to the next update: F1 journal output, chart-of-accounts codes and mapping.

## 6c. Emergency payments (O9, U1, U5, IC2–IC6, IC11)

- **Separation from the normal workflow:** registering or executing an emergency payment never allocates, writes or changes a normal
  `{abbreviation}-PMS-` number, and never verifies or authorizes a normal request (its state and approval rows are unchanged, snapshot).
- **Justification (IC2):** a registration with a registered outage covering its company and `issued_at` is accepted; one with a documented
  business-urgency justification and no outage is accepted; one with neither is refused.
- **Outage declaration (U5, IC11):** declared by a Finance Manager or a System Admin and registered with start time, reason, declaring person,
  affected services and companies, restoration and end time; declared by an `OWNER_FM` holder accepted (H1); declared by an Accountant or Owner refused. A group-wide declaration
  (default) covers every company; a company-specific one covers only the listed companies (a registration for another company relying on
  it is refused unless it has an urgency justification). Each company's emergency numbering stays separate under either scope.
- **Emergency numbering:** an emergency number must be `{abbreviation}-EMG-PMS-{sequence ≥ 3 digits}/{Ethiopian year}` with the issuing
  company's configured abbreviation (e.g. `ASKU-EMG-PMS-001/2019`, `BERB-EMG-PMS-001/2019`); another company's abbreviation, a normal
  `-PMS-` number or a malformed number refused; a duplicate `(company, year, sequence)` or a duplicate full number refused (also two
  concurrent registrations of the same number: one succeeds); sequences are separate per company and Ethiopian year; the registered number
  is stored and shown exactly as issued and is never converted.
- **Register and `VOID` numbers (IC5):** with ASKU 2019 entries 001–006, where 004 is `VOID` (reason, date and responsible person recorded,
  spoiled-letter scan attached), and letters 001, 002, 005 and 006 registered, the reconciliation lists 003 as missing; 004 needs no
  registration; a `VOID` entry without reason, date, person or supporting evidence is refused (M2); a registration of 007 without an entry is listed; a duplicate
  entry is refused. Each listed item opens an investigation. Registering issued and voided numbers by an Accountant or Owner is
  refused; by an `OWNER_FM` holder accepted (H1).
- **Emergency authority (O9, IC2):** a record whose authorizer is a Finance Manager or an `OWNER_FM` holder of the company (H1), acting alone,
  is accepted with no second approval; a System Admin authorizer accepted; an Accountant, Owner or a user of another company as authorizer
  refused. Every action is audited with its actor and time, including the System Admin's.
- **Registration and `EMERGENCY` request record (U5, IC4):** by a Finance Manager, an `OWNER_FM` holder (H1) or a System Admin succeeds and creates exactly one
  payment request with `request_kind = 'EMERGENCY'` (payee required; VAT and withholding entered for an unlinked payment, filled from the
  T3a allocation and not editable for a linked one) linked to the emergency payment; `wf_*` verification
  and authorization functions refuse an `EMERGENCY` request; by an Accountant or Owner refused; without the signed letter copy
  refused; refused when any minimum field is missing (issuing company and account, beneficiary and destination, amount, purpose,
  justification, authorizer, issue date and time, number, preparer, deliverer).
- **Linked requests (U1, IC3):** a registration linked to an AUTHENTICATED request, to a RESERVED or VERIFIED (not yet authorized) request,
  and with no request are all accepted. For the unauthorized request: its state stays RESERVED or VERIFIED, no verification or
  authorization row is written, and its own workflow continues; after the emergency execution its remaining amount and planning capacity
  are reduced by the emergency amount and its reservation released by the same amount; when it is later authorized it can never be paid
  beyond its Net Payment.
- **Discrepancies (U5, IC6):** a registration whose amount, source account or destination differs from every approved active installment
  of the linked request, or with no matching installment, or above the remaining amount, opens an investigation with the specific kind;
  the registered letter details and number are never altered (snapshot); while it is `OPEN` or `ESCALATED`, `execute_installment` refuses
  every installment of the linked request. Resolving requires an explanation and evidence (refused without either) and then unblocks the
  linked request; escalation records to whom and why and keeps the block; investigation actions by an Accountant or Owner are
  refused; an `OWNER_FM` holder (H1) and a System Admin succeed; every step is audited.
- **Numbering source (T2):** in the urgency case with ABIG-PMS operational, the emergency letter's number still comes from the paper
  register: no function or screen allocates an emergency number; registering a number not present in the transcribed register opens an
  investigation; registration is accepted after restoration (outage case) and when normal processing resumes (urgency case); the original
  number and records are stored unchanged.
- **Reporting (IC4, T3):** with a normal request of Net Payment 300,000.00 (VAT and withholding recorded), a linked emergency payment of
  100,000.00 (VAT and withholding taken from its T3a allocation, not entered) and a later normal execution of 200,000.00 (Example in
  Deliverable 4 §7):
  - the normal request's Net Payment, VAT and withholding are byte-for-byte unchanged after registration and execution (snapshot); no
    report value is derived by subtracting emergency figures;
  - the emergency payment appears as a linked execution under the normal request; the outstanding obligation shows 200,000.00 after the
    emergency payment and 0 after the normal execution;
  - payment and expense totals equal 300,000.00 (each transaction once); the VAT and withholding report shows the emergency execution with
    15,000.00 and 2,000.00 and the normal execution with 30,000.00 and 4,000.00 (T3a), totalling the original 45,000.00 and 6,000.00; with no
    linked request the emergency payment is counted once on its own with its entered values;
  - the report integrity check "same payment transaction counted more than once" reports zero and detects a seeded duplicate.
  - Rounding follows ROUND_HALF_UP (T3b); legacy requests are covered by the T3c tests in §6.
- **Execution and no duplicate execution (O9, U1, U5):** the actual execution is recorded separately on the `EMERGENCY` request and posts one
  `PAYMENT` in the current open period, then follows the balance-check and reconciliation path. For a matching linked installment: the
  installment becomes `EXECUTED`, the remaining payment amount drops, and executing it again through `execute_installment` is refused. With
  no linked request: the source is debited once, no reservation changes, and there is no normal-workflow action that can pay it. The
  emergency authorization, justification and audit history remain readable.
- **Emergency payment linked to a legacy request (T1a, T3c):**
  - recording its execution is refused while the legacy obligation is unclassified (an investigation of kind "legacy obligation
    unclassified" is open), and nothing is debited; after classification `LEGACY_ALREADY_DEBITED` it posts **no** debit (balance log
    unchanged, snapshot) and any debit is refused by check;
  - against a `LEGACY_NOT_DEBITED` obligation, recording is refused and nothing is debited until X1 is confirmed; the tests of its single
    debit are added then;
  - no `execution_tax_allocations` row, and no VAT or withholding row is added (the legacy per-request row is the only one, count = 1);
  - the emergency payment and its expense are visible in the payment and expense reports for its period, marked emergency, with its link to
    the legacy request; the link, the emergency transaction and its audit history remain readable; totals tests are added once X2 is
    confirmed;
  - the integrity check "same payment transaction counted more than once" reports zero;
  - X1 and X2 are not applicable to the verified clean-start baseline (T5): the refusal tests above stay, and the X1 and X2 tests are written
    only if a legacy obligation is ever carried into ABIG-PMS and they are then confirmed.
- **Emergency request state (M1):** an `EMERGENCY` request is created with `workflow_state = 'EMERGENCY'` and `emergency_status =
  REGISTERED`; no `wf_*` function accepts it; it never becomes AUTHENTICATED, never appears in the normal approval queue and holds no
  reservation; the integrity check "`EMERGENCY` request in a normal workflow state" reports zero and detects a seeded violation.
- **Emergency reversal (M1):** reversing a linked emergency execution (by a Finance Manager or `OWNER_FM` holder; Accountant and Owner
  refused) raises the linked normal request's remaining amount and planning capacity by exactly its amount, reverses a matched
  installment, restores only the reservation it released (C5a; snapshot of the linked account), writes the `ALLOCATION_REVERSAL` against
  the linked request and sets `emergency_status = REVERSED`; reversing an unlinked emergency execution changes no normal request
  (snapshot), writes no `REVERSAL` row and sets `REVERSED`; in both cases current balances and the original records are unchanged, and
  recovery records work as in §6b.
- **Emergency replacement (M1):** a replacement registered with a new paper-register number creates a new emergency payment, `EMERGENCY`
  request, execution and audit entry with `replaces_emergency_payment_id`; reusing the reversed payment's number is refused; replacing a
  payment that was not reversed is refused; the replacement's authorizer is checked again (Accountant or Owner refused); the linked
  request is never paid beyond its Net Payment and nothing is debited twice.
- **Controlled offline copies (M2):** an offline copy can be exported only for an approved emergency template version (draft and retired
  refused), by a Finance Manager, an `OWNER_FM` holder or a System Admin (Accountant and Owner refused), and the export is audited; the
  exported PDF shows the company, the template version and an empty number field, and no emergency or normal number is allocated or stored
  by the export (register tables and `letter_numbers` unchanged, snapshot). Manual check before release: the controlled copies are
  available and usable while ABIG-PMS is unreachable, and a letter prepared on one carries the number written from the paper register.
- **Paper numbering (M2):** numbers are allocated in the paper register before the letter (procedure check before release); a number is
  never reused: registering an already registered number is refused, and registering a payment under a number recorded `VOID` opens an
  investigation (IC6) and is never accepted as a valid issued number; a spoiled number is recorded `VOID` only with its evidence.
- **Abbreviation lock:** registering a company's first emergency letter locks its abbreviation (§5).

## 6d. X5, X6 and the Recovery module (Finance-approved 2026-11-23)

Finance permits building and testing these in an isolated development/demo environment (`07` §8); tests are still written only once the
user authorizes the phase they belong to (`02` §0a; Phases 4 and 4a are not authorized). Cases that depend on an open point (`01` §15 E) assert the stricter or current behaviour
named there and are extended when it is clarified.

**X5 (Example F of Deliverable 4):**
- A reversal that leaves available −100,000.00 and reserved above current succeeds; reserved rises by exactly the consumed reservation;
  current unchanged (snapshot); the reversal records `available_after` and `shortfall_after`; `ACCOUNT_SHORTFALL_DETECTED` is audited and one
  `ACCOUNT_SHORTFALL` alert is queued; a reversal that does not enlarge a shortfall queues none.
- **Audit history:** `ACCOUNT_SHORTFALL_ALERTED` names the recipients and time, and is still readable after the outbox purge removes the delivered
  event; detection, alert, resolution and block release are all present, in order, for one shortfall.
- **Existing shortfall tests stay green unchanged** (`tests/phase1.test.ts`, `tests/payees.test.ts`): the block and alerts are not weakened.
- **C5a cap:** nothing is restored for a `legacy_prepaid` or unlinked emergency execution; the integrity check detects a seeded violation.
- **Terms kept apart:** with available −30,000.00 and no shortfall the account shows "Available balance negative" only; with a shortfall it
  also shows the shortfall amount; "below minimum buffer" appears only when current < buffer (available is then negative too and shown so).
- **Block across companies:** a submission by the owner and by a `USE`-access company that did not initiate the reversal are both refused,
  nothing reserved; another account of theirs accepts; `start_legacy_reauthorization` refused; verification, an IC9 return and an execution
  the current balance covers are not blocked; an execution above the current balance is refused.
- **Unshared accounts (P1, Finance-approved):** an unshared account (bank, wallet and cash) in shortfall refuses every new or larger reservation, as today; no
  setting or role lifts the block; an unshared account with a negative available balance and no shortfall is refused only by the existing
  available-balance rule, never with the shortfall reason.
- **Alerts:** Finance Managers of every company with live access are alerted, `OWNER_FM` holders included; Accountants and Owners are not.
- **Resolution:** the transaction that clears the shortfall writes one `ACCOUNT_SHORTFALL_RESOLVED` and the next submission within the
  available balance succeeds; amounts with santim (0.01) are exact.

**X6 (Example G of Deliverable 4):**
- **Closed requests:** for a request cancelled after an execution and for one rejected after an execution (IC3 and IC9 paths): state,
  approvals and execution unchanged after the reversal (snapshot); rejection and cancellation release only the remaining reservation;
  `remaining()` rises; outstanding totals exclude it; planning refused.
- **Hold:** one `REVERSAL` row for exactly the consumed reservation; no installment can consume it; available falls accordingly.
- **Separate records:** each confirmed recovery has its own `RECOVERY` row and its own linked `HOLD_RELEASE` row; a forced failure of either
  leaves neither.
- **Proportional reduction:** recoveries of 60,000.00 and 40,000.00 on a 100,000.00 hold release those amounts; a 60,000.00 hold on a
  100,000.00 reversal is reduced by 30,000.00 for a 50,000.00 recovery; the completing recovery releases the rest exactly; a recovery into
  another account (O7) reduces the hold on the original account; a confirmed cancellation releases all of it; never below zero.
- **Not recoverable and reopening:** `NOT_RECOVERABLE` writes no `bank_balance_history` row and by itself keeps the hold; `REOPENED` re-creates no hold (P5)
  and leaves original records unchanged; reopening supersedes a clearance, which then permits nothing further.
- **Hold release under the three conditions (P10):** refused while any of formal `NOT_RECOVERABLE` classification, required Finance approval or completed
  accounting treatment is missing (each missing in turn, and for each pair); accepted with all three, releasing exactly the outstanding hold once,
  audited; the same after a replacement request was cancelled; cancelling a replacement alone never releases the hold; confirmed recovery and a
  confirmed cancellation release it as before. While P4 is open the function is off in the release configuration and every clearance step is refused, for a
  System Admin too.
- **Replacement requests and cumulative cap (P11):** refused for a reversal of an open request; partial replacements accepted; several for one reversal
  accepted up to the cap and refused 0.01 above it; the cap is the lower of the two amounts (a case where each is the lower); it is cumulative: after a
  first replacement only the rest remains, and a new request never resets it; executed amounts of cancelled or rejected replacements still count; a
  cancelled replacement frees only its unexecuted part and **does not release the hold**; two submissions racing for the last part of the cap: one
  succeeds; each needs its own verification, authorization and fresh installment approval.
- **Cap terms (P14.1):** on a 100,000.00 reversal, a 60,000.00 recovery lowers (a) to 40,000.00 (40,000.00 accepted, 40,000.01 refused); no recovery ever raises it;
  a bank-confirmed non-occurrence of the debit leaves it at 100,000.00 and permits execution; a case where (b) is the lower; a recovery is accepted although
  a linked request is left above the cap, and that request cannot be executed until reduced or cancelled; a recovery racing a submission or an
  execution is consistent with one serial order.
- **Full recovery (P14.2):** linked eligibility is 0; a new linked request is refused; an open linked request is cancelled in the transaction that completes the
  recovery, releasing exactly its own reservation and leaving the original request and its reservation records untouched; an ordinary request referencing
  the original request, reversal and recovery case passes normal submission, verification, authorization, installment approval and execution; without any
  one of the three references it is refused; it never reuses the original request or reservation.
- **Partial recovery (P14.3):** an ordinary request for the confirmed portion is accepted up to it and refused 0.01 above, cumulatively over several; refused when the
  portion is confirmed only after submission, or without its references; executing it does not execute or unlock the linked replacement, which stays
  refused; the unrecovered portion keeps its hold and cap.
- **Recovery-case lock (P14.4):** while the case is pending or partial an unclassified ordinary request for the same obligation is refused by the server action and by a
  direct database insert or update; the same attempt under a **different request ID**, from a different user, by editing a draft's amount or payee, or by
  a recurring or imported request is refused; a request of a different obligation is accepted; audit references cannot be removed. Recognition of an
  undeclared same obligation is tested once P18 is settled.
- **Concurrent submissions (P14.4):** two ordinary requests for one obligation, a linked and an ordinary one, and a submission racing the confirmation that
  completes the recovery: in each commit order at most one passes where both together would exceed the allowance, no deadlock, and the lock is never passed.
- **Remaining obligation (P14.5):** computed over original valid payments, linked replacements, recovered-portion requests and requests after full recovery; unchanged by a
  reversal or a recovery alone; an execution later reversed stops counting; payments to a wrong beneficiary never count; never negative; outstanding
  totals count the obligation once.
- **`NOT_RECOVERABLE` dependency (P14.6):** with P4 open, classification and reporting work, and execution of a replacement and hold release under the exception are refused
  for every role, the System Admin included.
- **Execution gate (P3):** refused (normal and linked emergency) while Pending, Partially recovered (P14.3) or Not recoverable without a complete clearance;
  refused with any one of the three conditions missing; accepted after Cancellation confirmed, or Not recoverable with the
  complete clearance (once P4 is resolved), always through a new, verified and authorized request and within the cap; after Fully recovered the linked route is closed; a clearance of another reversal does not count; reopening the case before the
  execution makes it refused again.
- **Counted once:** outstanding totals show open replacements only; the report integrity checks report zero and detect seeded violations.
- **Immutability:** execution, reversal, recovery, hold rows and replacement links cannot be updated or deleted.

**Recovery module (RM):**
- A case opens with every reversal and links request, execution, reversal, debtor company and account; the links cannot change.
- Full and partial recovery, `NOT_RECOVERABLE` and the reopening of a completed recovery each run end to end through the module; originals unchanged.
- **Reporting:** case figures (reversed, recovered, cancelled, outstanding, written off, hold and its adjustments, replacements) equal the ledger and the
  Phase 4 views in every state; a user without access to the request does not see its case.
- An Accountant records information and documents: balances, hold, status and reports are unchanged (snapshot); an Accountant, an Owner, a
  Group reporter and a user of another company are refused confirming, returning, reopening and hold release (function level, not only UI).
- A Finance Manager or `OWNER_FM` holder confirms an entry: exactly one `execution_recoveries` row, with every §6b check; a returned entry
  posts nothing and needs a reason; an entry is confirmed at most once (two concurrent confirmations: one succeeds).
- No function, screen or job of the module creates, submits or executes a replacement payment.

**Emergency replacement (EM):** as §6c "Emergency replacement", plus: the replacement's audit entry names the original emergency payment and its
reversal, also when the linked normal request is closed; an earlier number is refused; the original payment, reversal and replacement can be
followed in both directions.

**Rejected after an execution (register §7):** every X6 test above runs on a rejected request as well as a cancelled one; the rejected status,
its actor, time and reason are unchanged after reversal, recovery and reopening.

## 6e. Pending conditions (asserted as open, never as complete)

| Pending condition | What the tests assert until it is settled |
|---|---|
| R3 sample letters | No template version without a recorded Finance approval generates a letter; a template approved in a test fixture is test data, never recorded as Finance's sample acceptance; manual check open in §15 |
| Amount wording (†, `04` §8) and emergency wording | Golden values provisional; no wording version containing them is approved for production until Finance accepts the samples (SL2, SL5) |
| F1 journal (deferred feature) | No journal entry, export, account code or mapping exists; the F2 correction record does |
| `NOT_RECOVERABLE` clearance while P4 is open | The function is off in the release configuration, so the P3 and P10 exceptions stay unused there |
| Recognition of an undeclared same obligation (P18); reopening after an ordinary request (P19) | The routes of P14 are not enabled without the lock; interim behaviour of `01` §15 E |
| Other open points | The interim behaviour of `01` §15 E |
| Mandatory production-release conditions | Development tests change no production item; §15 stays open until its evidence exists |

## 7. Duplicate and concurrent execution

- Two simultaneous executions of one installment: one succeeds, one refused, one debit row.
- Simultaneous executions of different installments of one request: both succeed, remainder exact.
- Two simultaneous executions that together exceed the remaining amount: one succeeds, one refused.
- An execution racing a reversal of the same request: both serialize on the request row; the remaining amount afterwards is exact.
- Two Accountants planning installments at once that together exceed the planning capacity: one succeeds, one refused; `active planned +
  effectively executed ≤ Net Payment` afterwards (O1).
- An edit raising an installment's amount racing a new plan for the same request: at most one passes when both together would exceed the
  ceiling (O1, O3).
- A plan racing a reversal: the result is consistent with one serial order; capacity afterwards exact (O1).
- An approval racing an amount edit of the same installment: either the edit happens first (approval then applies to the new amount
  through a fresh approval cycle) or the approval happens first and the edit withdraws it; never an approved installment with an
  unapproved amount (O3).
- Two Finance Managers approving the same installment at once: one approval recorded, the other refused.
- Retried call after a simulated lost reply: no second posting.
- X5 and X6 (§6d): a reversal racing a submission by another company on the same
  shared account: they serialize on the account row; a submission committed after the reversal is refused when it leaves a shortfall,
  one committed before is included in the reversal's recorded figures; repeated with the commit order reversed. Two concurrent recoveries
  of one reversal never release more than the hold. An execution of a replacement request racing the recovery outcome that completes its
  reversal: consistent with one serial order (refused before, accepted after).
- Lock-order test across request, accounts and weeks: no deadlock (existing concurrency test style).

## 8. Internal transfers

- Destination must differ from the source, be active, and be legally owned by the debtor company; shared or another company's account refused.
- Bank → own bank (same bank and different banks), bank → own wallet by short code, wallet → own bank, wallet → own wallet: each posts exactly
  one PAYMENT and one TRANSFER_IN for the same execution.
- Forced failure after the debit: nothing posted, request unchanged, failure audited and notified.
- Excluded from payments, VAT, outstanding and weekly outflow; present in the internal-transfer report; group cash unchanged.
- Letter wording identical to ordinary transfers.

## 9. Incoming in transit and reconciliation

- Destination check before the bank credits: system balance keeps the credit, implied deposit 0, no `NEGATIVE_DEPOSIT` flag.
- Check after the bank credits with the "received" tick: in-transit 0, implied deposit 0.
- Reconciliation: `TRANSFER_IN` line matches the statement deposit; deposit difference 0; the credit is not counted twice.
- Source side reconciles like an external payment; the execution becomes paid when its week locks.
- Existing reconciliation and balance-check tests keep passing (with outstanding counted per execution).

## 10. Telebirr execution and voucher

- Execution without a reference, or with a reference but without the explicit success confirmation: refused, nothing debited.
- Confirmer and time recorded; duplicate reference within one wallet refused.
- Voucher states: Authorized, Partly executed, Executed, Paid; never "Executed" before confirmation; never titled as a bank letter.
- Voucher content: paying company, source wallet, destination type and details, payee, purpose, amount, reference, preparer, verifier,
  authorizer, dates, execution status and date.

## 11. Company activation

- New company with no account, wallet, template or users: created inactive; check lists each missing item; request creation refused.
- Bank-only company activates (owned active bank account + three distinct users with create/verify/authenticate); wallet-only activates;
  USE-only shared account does not satisfy the check.
- Wallet-only company never asked for a template; a bank-originated letter refused until its template and register exist.
- Only a System Admin activates. Other companies unaffected by any step.
- **CA1:** an active company's due request is submitted; an inactive company's stays Scheduled with its date, nothing reserved, reason recorded, audited and told
  once (creator and verifiers) however often the worker runs; reactivation alone submits nothing, the next run submits it once by the normal rules; one that
  cannot be reserved is still blocked; SCHEDULED → RESERVED refused in the database; worker and deactivation, and two workers, at once.
- **CA2:** an old setup form and an old active form change no status; saving details in each state changes only details; the old functions are gone; only
  explicit administrator actions change the status; a stale status button is refused even when the status came back to the same.
- **P20 (with CA3):** people added and assignments replaced in setup and while deactivated, by the screen's action and in the database; untouched ones unchanged;
  administrators only; no repair reactivates; reactivation refused for each missing condition in turn and accepted when none is missing; nothing submitted or
  released meanwhile; every change audited, a refused one not; at the moment of deactivation and reactivation.
- **P21:** an ordinary person and an unneeded member deactivate no company; the only Inputter, Verifier, Authorizer, and one of three whose loss leaves two; one
  person and several companies; atomic with a failure half-way; every kind of request, balance, approval and history unchanged; nothing submitted or released
  afterwards; replacement and explicit reactivation; the person's reactivation activates nothing; no other way (column right, owner role, several people in one
  statement, constraint timing); other changes in the same transaction still refused; roles and accounts as before; a company already short of something;
  replacement, removal, two people, activation, reactivation, deactivation, role, submission and many changes at once.
- **Closing fixes** (`tests/phase1-closure.test.ts`): several people in one statement in every form; a company created, staffed, activated or reactivated while a
  deactivation is open; forty mixed changes at once; the exact set of people told, with inactive, duplicate, ended and not yet begun ones; the reason looked for in
  every column of every table as every kind of reader, and in reports, downloads, notices and refusals; every state and transition of a request while its company is
  inactive; hold and retry with one notice for each inactive period; the previous application's own statements.
- **Backup and restore** (`tests/backup-restore.test.ts`): the manifest, its snapshot and signature; each way a backup cannot be verified; each way a restored copy
  can differ, with equal counts too; gaps accepted only when exactly those approved.
- **P22:** creator, Verifiers by any role, Finance Managers also when the role does not verify; nobody else; the paying company and not the account's owner;
  request, company, date, reason; nothing said to be executed, reserved or debited; once for any number of runs and workers; people who joined later, left, or
  are all gone; other notices unchanged.
- **CA4:** last account; one of two accounts; each required assignment, membership, expiry and person; replacement in either order; a role or its permission, for
  one and for several companies; three steps held by two people; activation against each of these in both orders, a rolled-back change, two removals at once, a
  replacement switched off meanwhile, two activations, many changes at once without deadlock; not avoidable by changing when constraints are checked.
- **CA6, CA7:** reactivation refused without the setup; a company active without it stays active, can be repaired, loses nothing.
- **Integrity checks:** each new check finds a controlled violation.
- **Browser:** the whole onboarding through the real screens by four signed-in people (`npm run test:e2e`).
- **CA5A, CA5B:** `tests/recovery-rehearsal.test.ts`, `tests/prisma-schema.test.ts`.
- Each protection was also removed in turn, to confirm that a test fails without it.

## 11a. Project decisions on the destination model (DM1–DM14)

Built in `tests/destinations.test.ts`, `destinations-migration.test.ts`, `destination-actions.test.ts`, `one-time-destinations.test.ts` and, in a real browser, `tests/e2e/destinations.e2e.ts`.

- **After the independent review** (`tests/destination-corrections.test.ts`, numbered by finding): vouchers, DM11 once sent, DM12 by each path, the release gate (also `destinations-migration`, `recovery-rehearsal` 1b), what reviewers see, default ticks.
- **DM12:** whoever entered or chose the destination, by each path, is refused at each step and is not offered the request; an administrator too; somebody else does it.

- **DM1:** supplier, person and one-time payee alike: the authorized request stays authorized, is refused execution until verified and authorized again; account balance,
  reserved balance and `bank_balance_history` byte-for-byte unchanged; refused when already sent.
- **DM10:** an Accountant changes the details of an authorized request, a Finance Manager or Owner who is not an Accountant there is refused; the one who changed them can neither verify nor
  authorize; verifier and authorizer are two people; for business users holding several roles too.
- **DM11:** refused while the details are active and current, whatever their historical status; accepted when deactivated or no longer current; refused once sent, in the database too.
- **DM2:** only the edited request changes; others of the payee keep state, version and details; with details not current they are shown and refused at execution, in the database too,
  until changed or confirmed; confirming needs the verification and the authorization.
- **DM3:** exactly the Finance Managers of the linked companies, each once, for each change; nobody of an unlinked company; the mark on the request.
- **DM5:** allowed while the company is inactive, for every kind of open request, and nothing executed meanwhile; a scheduled request keeps state, date and reservation (none).
- **DM7:** a shared number is accepted, warned of and audited; the warning names nothing the person may not see; a second own wallet with the number is refused.
- **DM8:** nothing preselected for each combination of payee, source and recorded details; what exists and the route allows can be chosen.
- **DM9:** an Accountant and an administrator succeed, others are refused in the database; old and new values audited.

## 12. Destination changes during in-progress requests

- Phase 2 (DM1): changing the destination of a RESERVED or VERIFIED request returns it to RESERVED, reservation kept, with an approval event and audit; of an AUTHENTICATED request,
  holds it (see §11a).
- From Phase 4: changing the destination of a RESERVED, VERIFIED or AUTHENTICATED request returns it to RESERVED, clears pending approvals for the
  remainder, keeps executed installments and the remainder's reservation, and records an approval event and audit.
- Changing destinations on drafts does not trigger a return.
- Historical destination statuses remain readable.

## 13. Migration and backfill safety

- Each migration on fixture databases covering the backfill rules, and on a fresh production-like database built from empty with
  provisioned master data (M3): pre-check stops on unexpected data (for example a `TRANSFER` request with a
  mobile destination); backfill results match §1–§11 of Deliverable 3; review-list queries return the expected rows; no financial row
  changed (snapshot comparison of requests, installments, balance history, weeks, lines, audits).
- Installments of new-model requests start `EXECUTABLE`/`ACTIVE`/`DRAFT` with `planned_by`/`planned_at` from the request (U7); legacy
  installments `LEGACY_DOCUMENTARY` with no approval status (U6); none approved by migration (O5); request history rows unchanged. Pre-check refuses a fixture where a
  request's installments exceed its total (O1/O2). Letter registers (normal and emergency) empty; no historical or hand-issued number loaded
  (C2); `companies.letter_abbrev` NULL for every company (O8, configured afterwards). `execution_reversals`, `execution_recoveries`,
  `emergency_outages`, `emergency_register_entries`, `emergency_payments`, `emergency_investigations`, `recovery_accounting_events`,
  `execution_tax_allocations` and `company_letter_abbrev_corrections` empty (no historical request allocated and no request-level VAT or
  withholding changed, T3a). Every legacy obligation has one unclassified `legacy_obligations` row with its ledger facts and appears on the
  review list; apart from the clean-start check (§13a), the pre-check stops only on data that breaks its assumptions, never for a missing
  historical debit (T1). Every legacy
  request's per-request reporting row records its original authorization timestamp and reporting basis "per request" (T3c). Every existing
  request has `request_kind = 'NORMAL'`; no existing installment of a legacy
  request is executable (IC1: outstanding obligations are planned after go-live). The new permissions are granted to business roles exactly as decided (`FINANCE_MANAGER` and, where it exists, `OWNER_FM`; none to the
  historical `VERIFIER` name) and to no other role; no
  `is_system_admin` value changes; an active System Admin passes every new permission check without a grant (SA).
- Rehearsal on a fresh production-like database built as `02` Phase 8 describes (M3), with all integrity checks (existing plus the new
  ones); no live or development database is restored for it.
- X5, X6 and the Recovery module (`03` §9): the new columns, tables and entry kind start empty or NULL; no historical cancelled or rejected
  request gains a hold, a restored amount or a replacement link; a fixture account in shortfall is listed (`03` §12 item 12), unchanged and
  still blocked.

## 13a. Clean-start baseline (T5)

The development baseline was established by the authorized reset of `abig_treasury` on 2026-11-22 and verified then (`03` §7a); that
is evidence recorded in the specification, not a test. These tests verify that no legacy obligation enters the new system. All run on
fixtures on the isolated test server.

- **Clean fixture:** a fixture shaped like the verified baseline (companies, users, accounts and suppliers, no payment request): the
  pre-check passes, review list item 11 (`03` §12) is empty, no `legacy_obligations` row or legacy documentary installment is created, and
  the migration continues.
- **Request authorized after the reset:** a fixture with one AUTHENTICATED request stops the migration before any other step; nothing is
  written (snapshot of every table); the obligation is listed in item 11.
- **Request paid after the reset:** a fixture with one PAID request stops the migration in the same way.
- **After a passing migration:** no legacy obligation exists; no new execution, re-authorization or emergency execution against a legacy
  obligation exists; the duplicate-debit integrity checks (§6a) report zero.
- **Safeguards kept:** the T1, T1a, T3c and C5a tests (§6, §6a, §6b, §6c) run unchanged on their own fixtures, although the clean-start
  baseline contains no legacy obligation.
- **Rehearsal and go-live (`02` Phase 8, M3):** the pre-check runs on the fresh production-like rehearsal database after master-data
  provisioning, and again on the fresh production database before go-live; a stop is recorded as NO-GO and go-live does not proceed
  (`02` §0a).

## 14. Documents and layout (D1, D2, D4, D5)

- **PDF generation (D1):** each letter is a PDF with A4 media box (595.28 × 841.89 pt); the on-screen preview shows the same values; no DOCX.
- **Embedded font (D4):** the PDF's font dictionary embeds Noto Serif Ethiopic (subset) and no other Ethiopic font; the PDF renders on a
  machine without the font installed (render check in a clean environment).
- **Amharic rendering:** text extraction returns the expected Ethiopic characters, punctuation (`፡`, `፡፡`, `፦`), Arabic numerals and amount in
  words exactly as the approved table; no replacement characters (`?`, tofu).
- **Wording table (D2):** golden values for every month (including `ሚያዚያ`), 0–19, tens (ሃያ †, ሀምሳ …), hundreds, thousands (ሺህ †), millions
  (`ሚሊዮን`), santim in words (`ብር ከሰላሳ ሁለት ሳንቲም ብቻ` †), whole birr without santim (`ብር ብቻ` †), and the largest supported amount. Values marked †
  are provisional, decided in the sample-letter acceptance (`04` §8, SL5).
- **Branches (D5):** a recorded branch prints `[name] ቅርንጫፍ`; no branch prints `ዋና መስሪያ ቤት` with no suffix; English `Head Office` where
  English is used.
- **Telebirr B2B line (T4):** the short-code sentence prints the short code only, identically positioned and worded in all four templates;
  no beneficiary registered name appears anywhere on the letter.
- **Spacing and wrapping:** long beneficiary names, long Amharic bank names and long branch names wrap inside the margins, keep justified
  paragraphs, and never overlap the number, date, signature or stamp area; a two-page overflow test confirms the signature area moves
  with the text instead of being clipped.
- **Print layout:** A4 margins as the approved template; letterhead position; empty signature and stamp area of the configured size;
  `አዲስ አበባ` present; a printed sample at 100% scale checked by Finance (manual, part of R3).
- **Ethiopian calendar:** conversion tests across years, leap years and Pagume; the letter date is the generation date and never changes on
  re-download; a superseding letter gets a new date and number.
- Voucher print layout at A4 and responsive layout at phone width (no overlap, no clipping), as already tested for the payment voucher;
  cash and cheque vouchers show the per-installment executions.

## 15. Release acceptance checklist

Four separate gates, each recorded with its own evidence. None implies another, and none is met unless stated:
1. **Implementation authorization** (T5 gate, `02` §0a): the clean development baseline is verified (2026-11-22); the user's implementation
   authorization is **given for Phase 1 (2026-11-23) and Phase 2 (2026-11-25) only**.
2. **Finance approval:** the sample-letter review and acceptance (item 1). **Finance approved the sample content and appearance on 26 November 2026** (as reported by the project user; signed evidence: item 13).
3. **Mandatory production-release conditions:** items 2–13, technical and operational. They are not Finance approval blockers and are not met by the
   sample-letter acceptance. **None complete.**
4. **Production release:** owner approval after 1–3. Accepting the samples alone does not make the system production-ready or authorize a launch.

Every item is open until its evidence is recorded:

| # | Item | Source | Evidence required |
|---|---|---|---|
| 1 | **Finance approval blocker.** Sample-letter acceptance (R3), covering SL1–SL8: normal and emergency samples of the four companies; proposed emergency wording and number of templates; R2 bank and branch and short-code sentences on file; R1 table on file, billion word and † amount wording; company differences and Latin font; blank forms, offline-copy controls and `VOID` evidence; printed check | `01` §15 C, `07` §9 | Finance's recorded acceptance per template version; golden values re-baselined and passing (§14); template and offline-copy tests passing (§4, §6c) |
| 2 | Every automated test and manual check of this plan, the X5, X6, P3, P10, P11, P12 and Recovery module tests (§4, §6d) included | §1–§14 | Test run report; manual check records |
| 3 | Short-code rule tests (R4): variable length, no length, prefix or numeric restriction | §4 | Passing tests (no external confirmation needed) |
| 4 | Fresh, dedicated production database | M3, `03` §0 | Build record |
| 5 | Controlled master-data provisioning, executed and verified | M3, `03` §0 | Approved procedure; verification record |
| 6 | Migration and deployment checks; clean-start go-live verification: production holds no unresolved legacy obligation, so X1–X4 stay not applicable | `03` §7a, §13a | Migration log; pre-check result (review list item 11 empty) |
| 7 | Production-like rehearsal on a fresh database, with the acceptance pass of the rehearsed system | `02` Phase 8 | Rehearsal record: migrations, provisioning, integrity checks, review queries, pre-check, acceptance pass |
| 8 | Legacy cleanup/reconciliation prerequisite: the authorized reset (T5); no historical reconciliation report (P16, decided 26 November 2026; M3 imports no historical data) | `07` §9, P16, `03` §7a | The record of the authorized reset and of the fresh production database's clean-start check |
| 9 | Backup and restore readiness | `docs/OPERATIONS.md` | Backup off the server; successful restore drill |
| 10 | Security, access-control and operational checks; independent security review; pilot; named system owner; **written Treasury and Finance policy-defaults sign-off (mandatory, P17)** | `docs/OPERATIONS.md`, P17 | Records of each |
| 11 | Offline emergency procedure ready, **mandatory** (decided 26 November 2026): the documented manual paper procedure, outside the application (emergency letters are not in this release); paper registers issued per company and Ethiopian year; controlled paper copies; custody named | `docs/EMERGENCY-PAPER-PROCEDURE.md`, `01` §6e, M2 | Readiness record signed by each company's Finance Manager |
| 12 | Functions not in the release are listed and verified off: payment execution (Option A); F1 journal; the routes of P14 while P18 is open; `NOT_RECOVERABLE` exceptions (P4); emergency letters, internal transfers, batch letters. Common wording: all Finance Managers propose and approve, two different people (P15, decided) | `02` §1b, `07` §12 | Release configuration record |
| 13 | Signed evidence of Finance's decisions retained when available | `07` | Filed evidence |
