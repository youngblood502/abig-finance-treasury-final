# Deliverable 4: Accounting and concurrency analysis

Status: **specification, not implemented.** Figures are illustrative. Today's formulas (confirmed in the code):

- `available_balance = current_balance − reserved_balance − min_buffer` (generated column).
- Balance check (`record_figure`): `system balance = bank figure − outstanding`, `implied deposit = new system balance − previous`.
- Reconciliation (`recon_figures`): `balance difference = statement closing − unmatched − system balance − adjustments` (must be 0);
  `deposit difference = statement deposits − implied deposits + known items` (0 or explained).

Proposed changes: outstanding is counted per **execution**; a destination's system balance adds **incoming in transit**; the deposit
comparison subtracts matched incoming internal credits.

**Status of Finance decisions** ([07, the register](07-finance-decision-register.md), source of truth). **Finance-approved:** X5 Option A for shared and unshared accounts
(P1), X6 Option B with P3, P10, P11 and P14, the recovery and hold rules, the F1 principle (Dr Unrecoverable payment loss / Cr Recovery receivable) and the
F2 principle, R1 and R2 wording. **Deferred feature:** F1's automated journal; no chart-of-accounts mapping or extra entry is invented or
hardcoded. **Only remaining Finance approval blocker:** sample-letter acceptance (amount wording † included). **Open points:** P4–P9, P18, P19 (`01` §15 E).
Release conditions are technical and operational and stay mandatory. Development permission is **not** production approval.

---

## 1. Debit timing (installment level, every payment method)

This applies to transfer, Telebirr, **cash and cheque** requests (D8). Each installment needs a Verifier's approval, given only after the
request is verified and authorized (I2, O4), before execution, and has at most one execution, for exactly its approved amount (D7, N3,
O3); the execution function takes no amount, so partial, split or over-execution cannot be requested, and an execution above the remaining
amount (§6) is refused.

| Event | `current_balance` | `reserved_balance` | Ledger row |
|---|---|---|---|
| Submit (→ `RESERVED`) | — | + total (Net Payment) | — |
| Verify, authorize | — | — | — (authorization moves no money) |
| Prepare draft installments before authorization (Accountant, U7); plan, edit or delete installment (Accountant, O1–O3); approve installment (Verifier, I2, O4) | — | — | — (no money moves; remaining payment amount unchanged; planning capacity changes with planning, editing and deleting only) |
| Execute installment *n* | − approved amount *n* | − approved amount *n* | `PAYMENT` row, `execution_id` = execution *n*; for bank transfers this is the instruction issued and the letter is generated in the same transaction (A1); VAT and withholding allocation recorded for execution *n* (T3a) |
| Execute an installment of a `LEGACY_ALREADY_DEBITED` obligation (T1) | — | — | no `PAYMENT` row (`legacy_prepaid`); no T3a allocation (T3c) |
| Execute an installment of a `LEGACY_NOT_DEBITED` obligation after re-authorization (T1) | − amount | − amount | one `PAYMENT` row; no T3a allocation (T3c) |
| Cancel an authorized request with a remainder | — | − remainder | `CANCEL_RELEASE` (existing kind) |
| Bank shows the payment (balance check tick) | per check | — | execution `bank_processed_at` |
| Week locked with the execution matched | — | — | execution `paid_at`; request Paid when all are |

### Example A — external bank transfer, three installments

Company account: current 1,000,000.00, reserved 0, buffer 50,000.00 → available 950,000.00.
Request 300,000.00 in three installments of 100,000.00.

1. Submit: reserved 300,000.00 → available 650,000.00.
2. Authorize: no change. Remaining amount 300,000.00 (= Net Payment).
2a. The Accountant plans installment 1 at 100,000.00 (screen shows remaining 300,000.00 and available for planning 300,000.00, which
   then drops to 200,000.00); a Verifier approves it: no balance change, remaining still 300,000.00 (I1, I2, O1).
3. The Accountant records installment 1's execution (A1): the instruction is issued, the account is debited and the letter is generated
   in the same step (number allocated from the issuing company's register, e.g. `ASKU-PMS-007/2019`): current 900,000.00, reserved
   200,000.00, available 650,000.00, remaining 200,000.00, available for planning still 200,000.00 (the amount moved from planned to
   executed).
   Outstanding 100,000.00. Status "Instruction issued", not "Processed": the Accountant then takes the letter to the bank.
4. Balance check while the bank has not processed it, bank figure 1,000,000.00: system = 1,000,000.00 − 100,000.00 = 900,000.00 = current;
   implied deposit 0.
5. Next check, bank figure 900,000.00, execution 1 ticked: outstanding 0, system 900,000.00, implied deposit 0.
6. Week locked with execution 1 matched: execution 1 paid. Request: authorized 300,000.00, executed 100,000.00, paid 100,000.00, remaining
   200,000.00 (still reserved).

Available never jumps: the money moves from "reserved" to "spent" only when executed.

### Example B — cancelling after partial execution

After step 6 the request is cancelled: reserved − 200,000.00 (`CANCEL_RELEASE`), available 850,000.00. Execution 1 and its letter stay.

### Example B2 — what is refused (D7)

Same request (installments 100,000.00 each, installment 1 executed):

- Executing installment 1 again → refused ("already executed"); nothing posted.
- Executing installment 2 for 60,000.00 → cannot be expressed (no amount parameter); the execution is always 100,000.00.
- Recording two executions of 50,000.00 for installment 2 → refused by the one-execution-per-installment index.
- Executing installment 2 before a Verifier has approved it → refused (I2); approval by the Accountant who planned it, or by an
  Authorizer → refused; approval of any installment before the request is authorized → refused (O4); approving or executing a draft
  prepared before authorization → refused until the request is authorized (U7).
- Planning an installment above the available-for-planning amount (O1) or executing one above the remaining amount (I1) → refused; once
  the remaining amount is 0 no execution is possible.
- Editing the amount of executed installment 1 → refused (O3). Editing approved installment 2's amount → accepted only within the planning
  capacity, and installment 2 returns to awaiting approval (O3).

### Example B3 — cheque and cash (D8)

Cheque request 90,000.00 in three installments of 30,000.00 from a bank account; cash request 6,000.00 in two installments of 3,000.00 from a
cash account.

- Cheque installment 1 executed with its cheque number and actual date, no confirmation step (A2): bank account current − 30,000.00,
  reserved − 30,000.00; outstanding until the bank clears it (balance-check tick), then matched in reconciliation like a transfer.
- Cash installment 1 (R5): the Accountant enters the actual payment date and the recipient's full name (optionally a receipt number and an
  evidence file) and confirms that the cash was handed over. Only on that confirmation: cash account current − 3,000.00, reserved −
  3,000.00, confirmer and time recorded, processed at execution (the cash leaves when paid out). Without the confirmation nothing is stored
  or posted. The 3,000.00 comes from the installment; it is not an input.
- Remaining installments stay reserved until executed or released by cancellation.

### Example B4 — legacy request (D6, T1)

A cheque request of 50,000.00 (two installments of 25,000.00) was authorized before go-live: its account was debited 50,000.00 at
authorization (one legacy `PAYMENT` row with `request_id`). The bank evidence confirms that debit, so its obligation is classified
`LEGACY_ALREADY_DEBITED`.

- After go-live it is flagged `legacy_debited` and its two installments are **legacy documentary installments** (U6): no Verifier approval
  is needed, they are shown apart from executable installments, and they are outside the remaining-amount and planning-capacity
  calculations. Documentary execution records for them may be created (cheque numbers, dates, original letter references); they post
  **nothing**, create no money-moving execution and generate no letter (U6, IC1).
- An attempt to execute a legacy documentary installment through `execute_installment` → refused; the account stays at the single legacy
  debit of 50,000.00.
- **Outstanding obligation (IC1, T1):** the historical records and the bank statement show that the first cheque (25,000.00) cleared and
  the second was never issued. The classification records 25,000.00 outstanding with that evidence; an Accountant plans a new executable
  installment of 25,000.00 against it, and a Verifier approves it; its execution records
  the cheque number and date. It posts **no** debit, because the 50,000.00 legacy debit already covers it (D6, T1): the account stays at
  −50,000.00 in total. Had it been a bank transfer, its letter would take a new number such as `ASKU-PMS-012/2019`; historical numbers are
  never reused, and no letter fills a historical gap.
- **Request-level reconciliation (T1):** the request shows three separate lines: historical debit 50,000.00 (legacy row); documentary
  record for cheque 1, 25,000.00 (no money); new execution for cheque 2, 25,000.00 (no debit, outstanding and reconciled per execution).
  The request-level outstanding item is reduced by the 25,000.00 now carried by the new execution, so the amount is never counted twice.
- **`LEGACY_NOT_DEBITED` (T1):** suppose instead a legacy transfer request of 80,000.00 has no historical debit row and the bank evidence
  shows no payment. It is classified `LEGACY_NOT_DEBITED` with 80,000.00 outstanding, verified and authorized again (reserved +80,000.00),
  then an installment of 80,000.00 is planned, approved and executed: exactly one `PAYMENT` −80,000.00 and a new letter such as
  `ASKU-PMS-013/2019`. The request-level view shows no historical debit, no documentary record and one new execution with one debit.
- **Unclear evidence:** an obligation whose records disagree with the ledger (for example a historical debit row but bank evidence of no
  debit and no outstanding payment, or bank evidence of a payment with no debit row) is flagged for manual review and stays unclassified;
  no new execution is possible until it is classified.
- Otherwise it is outstanding, reconciled and marked Paid at request level, exactly as today.
- **Clean start (T5).** The verified clean-start baseline (2026-11-22) contains no legacy obligation (`03` §7a), so
  the outstanding-obligation cases above describe the safeguard path, not an expected state at go-live. Their rules and the duplicate-debit
  integrity checks stay in force; an unresolved obligation found at migration stops it (`02` §0a).

## 2. Internal transfer: atomic debit and credit

Company X owns bank account A (current 1,000,000.00) and bank account B (current 200,000.00). Request: 500,000.00 from A to B, one installment.

At execution, in **one transaction**:

1. Lock the request row, then A and B in id order (existing lock order: request before accounts; accounts in id order).
2. A: current − 500,000.00, reserved − 500,000.00; `PAYMENT` row (execution E).
3. B: current + 500,000.00; `TRANSFER_IN` row (execution E), marked **incoming in transit**.
4. Insert execution E with `debit_entry_id` and `credit_entry_id`.
5. Source is a bank account (A1): allocate the issuer's letter number and write the letter in the same transaction; the Accountant then
   submits it to the bank. Wallet source: no letter; the Telebirr reference and confirmation were required before step 1.

Any error → the whole transaction rolls back: neither row exists, the request stays AUTHENTICATED with its reservation, a failure audit and
notification are written in a separate transaction.

Group cash before 1,200,000.00, after 1,200,000.00 (500,000.00 on A + 700,000.00 on B). Internal transfers never appear in payments, VAT,
outstanding payments or weekly outflow; they appear in the separate internal-transfer report.

## 3. Incoming in transit (destination side)

Without it, the next balance check on B would set B's system balance to the bank figure (still 200,000.00) and erase the posted credit,
flagging a negative deposit, and the later bank credit would look like an ordinary deposit.

Proposed formula for every balance check:

`system balance = bank figure − outstanding outgoing (unprocessed executions) + incoming in transit (unreceived TRANSFER_IN)`

| Step on B | Bank figure | Incoming in transit | System balance | Implied deposit |
|---|---|---|---|---|
| After execution E | — | 500,000.00 | 700,000.00 (current) | — |
| Check, bank has not credited | 200,000.00 | 500,000.00 | 700,000.00 | 0 |
| Check, bank credited; E ticked "received" | 700,000.00 | 0 | 700,000.00 | 0 |

The "received" tick is part of the normal balance check (like today's "processed" tick), not a separate receipt confirmation.

Reconciliation on B: the bank statement shows a 500,000.00 deposit. A `TRANSFER_IN` reconciliation line matches it to execution E.

`deposit difference = statement deposits − implied deposits − matched incoming internal credits + known items`
= 500,000.00 − 0 − 500,000.00 + 0 = 0.

Once matched (and ticked), E no longer counts as in transit, so it is never counted twice. On A the outgoing side reconciles exactly like
an external payment (Example A). Source debit, destination credit, execution, installment and both reconciliation lines all reference E.

### Wallet routes

Wallet-originated internal transfers (wallet → own bank, wallet → own wallet) post the same pair; the Telebirr reference and confirmation
are required before posting. The destination side uses incoming in transit in the same way.

## 4. Idempotency and duplicates

- At most one execution per installment (D7, refined by N3 and O3): unique index on `installment_executions(installment_id)`, plus a
  request-version check like the `wf_*` functions. Documentary executions of legacy requests (D6) and registered emergency executions (O9)
  use the same index, so an installment never has two records of any kind. After a reversal the installment is closed (`REVERSED`); the
  replacement is a new installment with its own approval and its own execution.
- One debit and one credit per execution: unique `(execution_id)` per entry kind on `bank_balance_history`.
- Legacy debit rows keep a partial unique index on `request_id` restricted to rows without `execution_id`, so legacy rows stay one per
  request while new rows can be many per request.
- A retried call after a lost reply finds the execution already recorded and returns it without posting again.
- One active letter per execution (unique where not superseded); superseding allocates a new number, the old number stays used.
- Letter numbers (every new letter, including one for a new execution of an outstanding legacy obligation, IC1; never for a legacy
  documentary installment, U6) come from one company/year register: `allocate_letter_number` locks the register row,
  takes the highest recorded sequence + 1 and inserts it under the unique `(company_id, ethiopian_year, series, sequence)`; two simultaneous
  generations queue on the row lock. Every number is system-generated (C2), so no manual entry can collide with a generated one. Allocation
  happens only inside letter generation, so an execution record without a letter consumes no number. For a new bank-originated execution the
  letter is generated inside the execution transaction (A1), so the debit, the execution and the number commit or roll back together.
- **Start (A3, C2) and format (N1, C1, O8):** registers start empty at go-live, keyed by company, Ethiopian year and series (`PMS`); the
  first allocation per company and year returns 1, printed `{abbreviation}-PMS-001/{year}` (e.g. `BERB-PMS-001/2019`); the year key is the
  Ethiopian year of the generation date, so the first letter on or after መስከረም 1 starts the new year at 001 with no batch job. Uniqueness
  is enforced per company and Ethiopian year (unique `(company_id, ethiopian_year, series, sequence)`) and on the full `number_text`; two
  companies never share a number because their abbreviations differ (unique abbreviation). Historical numbers (including letters
  handwritten before go-live) are never in the register and consume no number.
- **Emergency numbers (O9):** a separate register per company and Ethiopian year with series `EMG-PMS`; registered numbers are unique per
  `(company_id, ethiopian_year, emergency_sequence)` and on the full `{abbreviation}-EMG-PMS-…` text, so a duplicate emergency number is
  refused. The normal and emergency series never read or write each other, so an emergency number can neither collide with nor be turned
  into a normal number.
- **Installment approval (I2):** one approval per approval cycle (`approved_by` set under the request row lock and version check); a second
  approval of an already approved installment is refused. An amount change on an approved installment clears the approval (O3), so the
  next approval is a new, separately audited one.
- **Emergency registration (O9):** registering the same emergency payment twice is refused by the unique emergency number; its execution
  uses the one-execution-per-installment index, so a registered emergency payment can never be executed again through the normal workflow.
- **Reversal and recovery (N3, C3–C6):** one reversal per execution (unique `execution_id`); one balance entry per reversal and per
  recovery row and account; see §9.

## 5. Concurrent executions

Two Accountants execute installment 2 of the same request at the same moment: both call `execute_installment`; the request row lock
serializes them; the second sees installment 2 executed and is refused ("already executed"). Two different installments of one request also
serialize on the request row, so the remainder check is exact. Executions on different requests that share an account serialize on the
account row (existing rule), so reserved and current stay consistent. Planning, editing, deleting, approval, execution, emergency
execution and reversal of one request all take the request row lock first, so both calculations are read and changed under the lock:

- two Accountants planning installments at once for the last 100,000.00 of planning capacity: the second sees the first's active
  installment and is refused (O1);
- an edit that raises an amount racing a new plan: whichever comes second sees the other and is refused if the ceiling would be passed;
- an execution racing a reversal, or two executions racing for the last remaining amount, cannot both pass the remaining check;
- a planning call racing a reversal sees either the capacity before the reversal (and may be refused) or after it; never a mix.

So `active planned + effective executed ≤ Net Payment` holds under any interleaving. The T3a allocation is written inside the same
transaction under the same request row lock (for a linked emergency execution, the normal request's row), so two executions can never both
believe they are the final one, the residual is assigned exactly once, and cumulative allocations can never pass the original VAT or
withholding. Each non-final allocation is computed from its own execution amount alone (ROUND_HALF_UP, T3b), so its value does not depend on
the order in which concurrent executions commit; only the final execution's residual depends on the others, and it is computed under the
lock after them. Recovery records of one reversal serialize on the
reversal row, so two Finance Managers recording partial recoveries at once cannot together exceed the reversed amount. No deadlock: every
path takes request → reversal (recovery only) → accounts (id order; for a recovery, the receiving account and, for internal transfers, the
destination) → week. An emergency execution or its reversal (M1) takes the linked normal request's row first (if any), then the
`EMERGENCY` request's, then accounts and week in the same order.

**X5 and X6 (Finance-approved 2026-11-23; shared and unshared accounts, P1).**
- A reversal and a submission on the same account (by any company using it) serialize on the account row. The reversal restores the
  reservation and records `available_after` and `shortfall_after` under that lock; the submission checks the shortfall and the available
  balance under the same lock. So a submission committed first is part of the balance the reversal sees, and a submission committed
  after the reversal sees the restored reservation and is refused if a shortfall now exists (or if its amount exceeds the available
  balance); the shortfall block can never be passed by interleaving.
- Two reversals on one account serialize the same way; each records the figures after its own restoration and, when its
  shortfall appeared or grew, its own shortfall event (`note_shortfall`).
- A confirmed recovery that reduces a reservation hold takes request → reversal → accounts (hold account and receiving account, id
  order), so the `HOLD_RELEASE` and the recovery credit commit together and the outstanding hold can never go below zero.
- Submitting a replacement request, or raising its amount, locks the reversal row after the request row, so two replacements of one reversal
  submitted at once can never together exceed the cumulative cap (P11; confirmed recoveries reduce it). The cap is read over all linked requests
  under that lock, at submission, increase and execution, so it never resets per request; a recovery confirmed first is seen by the execution.
- **Recovery-case lock (P14.4).** Every submission or increase of a request of an obligation locks the **obligation** row first, then the reversal row, then
  accounts. Two requests for one obligation submitted at once, under whatever request IDs, serialize there: the second sees the first and is refused when it is
  unclassified while a case is pending or partial, or above the amount its class allows. Completing a recovery takes the same locks, so an open linked
  request is cancelled in the transaction that makes the case fully recovered.
- `LEGACY_NOT_DEBITED` re-authorization passes through the same account lock and shortfall check as a submission, so it is refused the same way.
- Executing a replacement request takes the replacement request's row, then the linked reversal's row (to read its recovery status),
  then accounts. A recovery outcome racing that execution serializes on the reversal row: the execution sees the status either before
  (and is refused unless fully recovered, cancellation confirmed or cleared under P3) or after the outcome, never a mix.
- All amounts are `NUMERIC`; no shortfall, hold or available figure is computed in floating point.

## 6. Partial execution and remaining balances

Per request (new model, I1, O1):

- `Net Payment = total_amount` (the request's net payment after VAT and withholding; also the authorized total);
- `effectively executed = Σ amount of executions that have no reversal` (including registered emergency executions linked to the request,
  O9);
- `active planned = Σ amount of executable installments that are ACTIVE` (draft, awaiting approval or approved, not executed; executed,
  reversed and deleted installments excluded; drafts included, IC8; legacy documentary installments never included, U6);
  drafts move automatically to awaiting approval at authorization (IC8), and an IC9 destination-change return sends approved unexecuted
  installments back to awaiting approval; neither change alters either figure. (Before Phase 4 there is no such return: an authorized request is held, DM1, and
  its debit, reservation and balance log are not touched);
- **`Remaining payment amount = Net Payment − effectively executed`** (I1);
- **`Available for new installment planning = Net Payment − effectively executed − active planned`** (O1);
- `paid = Σ effective executions with paid_at`.

Both are calculated by one function each, displayed when planning or editing, never entered. Approval enters neither formula. Planning,
editing and deleting change only the planning capacity. Execution moves an installment from `active planned` to `effectively executed`, so
the planning capacity is unchanged by it and nothing is deducted twice. A reversal removes its execution from "effectively executed" and
closes its installment (`REVERSED`, not active), so **both** figures rise by exactly that execution's amount (C5, O1). Each execution counts
once while effective and not at all once reversed; a replacement is a new installment and a new execution and counts on its own. A plan
does not have to add up to the Net Payment (O2); whatever is not planned or executed is simply available for planning.

Worked sequence (Net Payment 300,000.00):

| Step | Active planned | Effectively executed | Remaining payment amount | Available for planning |
|---|---|---|---|---|
| Request submitted; inst. 1 and 2 prepared as drafts before authorization (U7), 100,000.00 each | 200,000.00 | 0 | 300,000.00 | 100,000.00 |
| Request verified and authorized; drafts become eligible for approval (awaiting approval) | 200,000.00 | 0 | 300,000.00 | 100,000.00 |
| Inst. 1 and 2 approved | 200,000.00 | 0 | 300,000.00 | 100,000.00 |
| Inst. 3 planned at 150,000.00 | — | — | — | refused: above 100,000.00 |
| E1 (inst. 1) executed | 100,000.00 | 100,000.00 | 200,000.00 | 100,000.00 |
| E2 (inst. 2) executed | 0 | 200,000.00 | 100,000.00 | 100,000.00 |
| E2 reversed by a Finance Manager; inst. 2 closed `REVERSED` | 0 | 100,000.00 | 200,000.00 | 200,000.00 |
| Inst. 2′ (replacement) planned at 100,000.00, awaiting fresh approval | 100,000.00 | 100,000.00 | 200,000.00 | 100,000.00 |
| Inst. 2′ approved and executed (E2′) | 0 | 200,000.00 | 100,000.00 | 100,000.00 |
| Inst. 3 planned at 60,000.00 (partial plan, O2), then edited to 100,000.00 while awaiting approval | 100,000.00 | 200,000.00 | 100,000.00 | 0 |
| Inst. 3 approved and executed (E3) | 0 | 300,000.00 | 0 | 0 |

Invariants (database and integrity checks): at most one execution per installment; each execution equals its installment's approved
amount (D7); no execution without an approved installment (I2); no approval before the request is authorized (O4); **active planned +
effectively executed ≤ Net Payment always** (O1, O2); a reversed, executed or deleted installment is never active; documentary executions
have no ledger entry; no debit is posted after go-live for a `LEGACY_ALREADY_DEBITED` obligation, each `LEGACY_NOT_DEBITED` execution
posts exactly one, and the debits of a legacy obligation never exceed its amount (D6, T1); the account's reserved balance equals the
reservations of reserved and verified requests plus the remaining payment amounts of authorized new-model requests and the outstanding
amounts reserved by re-authorized `LEGACY_NOT_DEBITED` obligations (and, under X6, the outstanding
reservation holds of reversals made after their request was closed); an `EMERGENCY` request never holds a reservation of its own (M1): a
linked emergency execution releases, and its reversal restores, reservation only on the linked normal request.

**Request balances and account balances are different things (C5).** The remaining amount says how much of the request may still be paid;
it never says how much money is in an account. A reversal raises the remaining amount (and the reservation that covers it) without raising
the account's current balance; only a confirmed recovery or cancellation does that (§9).

Legacy requests (D6) report authorized and paid at request level; their documentary executions count for documents only, never for
`executed` balances.

## 7. Shared accounts and reports

- **Ownership.** The letter issuer is `account_owner_company(source)`. The debit happens on that one account row; the request, voucher and
  reports keep `debtor_company_id`.
- **No double counting.** Group and per-company cash use `cashByCompany`, which groups by the account's owner, so a shared account counts
  once (confirmed in `src/lib/dashboard.ts`). The paying company's reports show the payment as its own (debtor) payment; the owner's cash
  shows the balance.

Example C: BEES owns a CBE account shared with ASKU. ASKU's request for 200,000.00 from it: letter on BEES letterhead with BEES numbering,
no mention of ASKU; CBE balance −200,000.00 under BEES in cash reports; the payment listed under ASKU in payment reports and vouchers.

- **VAT and withholding** report: for new-model and `EMERGENCY` requests, one row per execution allocation (T3a, T3b); for legacy requests,
  today's single per-request row with its original values and original authorization date (T3c); the two bases are shown separately;
  internal transfers excluded.
- **Emergency payments (IC4, T3, T3a):** each actual payment transaction is counted exactly once, with the VAT and withholding allocated
  to it. The normal request's original values are never changed and nothing is subtracted from them. Example: normal request, Net Payment
  300,000.00, VAT 45,000.00, withholding 6,000.00; a linked emergency payment of 100,000.00; later a normal execution of 200,000.00.
  - The normal request still shows Net Payment 300,000.00 and its original VAT and withholding, unchanged.
  - Under it: linked emergency execution 100,000.00, normal execution 200,000.00; outstanding obligation 300,000.00 − 100,000.00 − 200,000.00
    = 0 (calculated separately).
  - Payment and expense totals: 100,000.00 (emergency transaction) + 200,000.00 (normal execution) = 300,000.00, each transaction once, not
    400,000.00 or 600,000.00.
  - Allocation (T3a): emergency execution VAT 45,000.00 × 100,000 ÷ 300,000 = 15,000.00, withholding 6,000.00 × 1/3 = 2,000.00; normal
    execution (final, brings the executions to 300,000.00) VAT 45,000.00 − 15,000.00 = 30,000.00, withholding 6,000.00 − 2,000.00 =
    4,000.00. Totals 45,000.00 and 6,000.00 equal the original values, which stay unchanged on the request.
  - **Rounding example (T3b):** Net Payment 100,000.00, VAT 15,000.00, three executions of 33,333.33, 33,333.33 and 33,333.34. The first
    two each get exactly 4,999.9995, rounded ROUND_HALF_UP to 5,000.00; the final execution gets 15,000.00 − 10,000.00 = 5,000.00. Total
    exactly 15,000.00.
  - **Exact midpoint (T3b):** Net Payment 1,000.00, VAT 150.13, withholding 20.01; two executions of 500.00. First (non-final): VAT 75.065 →
    **75.07**, withholding 10.005 → **10.01** (ROUND_HALF_UP; half-even would have given 75.06 and 10.00). Final: VAT 150.13 − 75.07 = 75.06,
    withholding 20.01 − 10.01 = 10.00. Totals 150.13 and 20.01, exactly the originals. Computed in santim: (2·15,013·50,000 + 100,000) div
    200,000 = 7,507 santim = 75.07. All in `NUMERIC`/integer santim, never floating point.
  - **Legacy (T3c):** a new execution against a legacy obligation (either classification) creates no allocation; the legacy request's VAT
    and withholding stay on its single per-request report row with its original values and original authorization date.
  - **Emergency payment linked to a legacy request (T3c, T1a):** a legacy request authorized in ህዳር 2019 with VAT 12,000.00 has its
    per-request VAT row in that period. An emergency payment of 40,000.00 linked to it in a later period is visible in that later period's
    payment and expense reports (marked emergency, linked to the legacy request), but the VAT and withholding report gains no row: the ህዳር
    2019 row already covers it. Totals: VAT 12,000.00 once. How the 40,000.00 counts in payment and expense totals is X2 (not applicable to the verified clean-start baseline, T5).
  - **Re-authorization date (T3c):** a `LEGACY_NOT_DEBITED` obligation re-authorized in a later period keeps its per-request VAT row in the
    original authorization period; the re-authorization appears in the approval history only and adds no VAT or withholding row.
  - **Partial execution:** after only the emergency execution, the allocations are 15,000.00 and 2,000.00; the unexecuted 200,000.00 carries
    no allocation until it is executed.
  - **Reversal and replacement:** if the normal execution is reversed, an allocation reversal of −30,000.00 VAT and −4,000.00 withholding
    is recorded in the current open period; the original 30,000.00/4,000.00 row stays. A replacement execution of 200,000.00 is then the
    final execution and is allocated 30,000.00 and 4,000.00 afresh. Effective totals: 45,000.00 and 6,000.00; nothing counted twice.
- **Outstanding payments** report and the dashboard **weekly outflow**: count executions (not authorizations), exclude internal transfers.

## 8. Standard Amharic wording table (D2, R1: Finance-approved without corrections 2026-11-23, except the amount wording marked † below; billion wording still to be supplied)

One table applies to all four templates. Decided: `ሚያዚያ` and `ሚሊዮን` (D2), Head Office without suffix (D5). The other entries take the most
frequent form in about 650 archived letters (ASKU, Daily, BEES, Berbero, Kechen Amba, Yehule). Finance approved the wording without corrections
(R1, 2026-11-23); the approved table is to be put on file, and the word never seen (billion) is still to be supplied. The table is held as a versioned,
approved configuration (`02` Phase 6), so a later change needs no rebuild; later changes follow the controlled process of P12 (Finance-approved), and existing
letters and historical records remain unchanged. Company names and letterheads stay company-specific (D3).

**† Amount wording changed on the project user's instruction (23 November 2026); not Finance-approved, decided in the sample-letter acceptance (SL5).** The rows marked † hold the new
form. It is **not** labelled Finance-approved: R1 was approved without corrections before this change, and the approved table is not on file.
Until Finance accepts it there, no wording version with the † values is approved for production (R1, R3). Previous values: `ሀያ`, `ሺ`, `… ብር ከ32/100`
with nothing when there are no santim, and no closing word.

| Item | Table value | Seen (count) |
|---|---|---|
| Months | መስከረም, ጥቅምት, ህዳር, ታህሳስ, ጥር, የካቲት, መጋቢት, **ሚያዚያ** (decided), ግንቦት, ሰኔ, ሀምሌ, ነሀሴ, ጳጉሜ | ህዳር 71 / ኅዳር 4; ሚያዝያ 22 / ሚያዚያ 20; ሀምሌ 21 / ሐምሌ 2; ጳጉሜ 1 |
| Day | no leading zero | plain 349 / padded 131 |
| Year | `{year} ዓ.ም` (with a space) | space 387 / none 295 |
| 3, 10, 11–19 | ሶስት, አስር, አስራ … | ሶስት 194, ሦስት 0 |
| 20 †, 50 | ሃያ † (was ሀያ), ሀምሳ (unchanged) | ሀያ 44 / ሃያ 36; ሀምሳ 42 / ሃምሳ 23 |
| 30, 60, 80 | ሰላሳ, ስልሳ, ሰማንያ | ሰማንያ 23 / ሰማኒያ 5 |
| 100, 1,000 † | መቶ, ሺህ † (was ሺ) | ሺ 555 / ሺህ 0 |
| Million | **ሚሊዮን** (decided) | ሚሊየን 101 / ሚሊዮን 96 |
| Billion | not seen; Finance to supply | — |
| Leading one | always written: አንድ መቶ, አንድ ሺህ †, አንድ ሚሊዮን | consistent |
| Santim † | in words: `… ብር ከሰላሳ ሁለት ሳንቲም ብቻ` (was `… ብር ከ32/100`) | `ከ32/100` form: no space 67 / space 37; word form: not counted |
| Closing word † | `ብቻ` after every amount; without santim `… ብር ብቻ` (the case without santim is inferred from the instruction) | not counted |
| Branch | `[branch name] ቅርንጫፍ`; default `ዋና መስሪያ ቤት` without `ቅርንጫፍ` (D5) | Daily's `ብራንች` replaced (D3) |

Examples (to be re-checked against the approved table once it is on file): 13,000.00 → አስራ ሶስት ሺህ ብር ብቻ; 1,500,000.00 → አንድ ሚሊዮን አምስት መቶ ሺህ
ብር ብቻ; 222,222.22 → ሁለት መቶ ሃያ ሁለት ሺህ ሁለት መቶ ሃያ ሁለት ብር ከሃያ ሁለት ሳንቲም ብቻ (the instructed example); 2,586,753.32 → ሁለት ሚሊዮን አምስት
መቶ ሰማንያ ስድስት ሺህ ሰባት መቶ ሀምሳ ሶስት ብር ከሰላሳ ሁለት ሳንቲም ብቻ.
Branch examples: `ቦሌ ቅርንጫፍ`; no branch recorded → `ዋና መስሪያ ቤት`.
Date example: 21 November 2026 → `ቀን፡ ህዳር 12 ቀን 2019 ዓ.ም` (consistent with the Daily and Yehule letters dated ህዳር 11 on 20 November 2026).

The table is rendered with Noto Serif Ethiopic embedded in the PDF (D4); the letters are PDF, A4 only (D1).

## 9. Reversal, replacement and external recovery (N3, C3–C6)

The original execution, its ledger rows, its letter, its processed and paid markers and its audit history never change. A reversal and a
recovery add rows; they never remove or edit them. Among the business roles only a Finance Manager (or an `OWNER_FM` holder, H1) reverses (C3)
or confirms a recovery outcome (C6, O6) or reopens one (O6, U8); the System Administrator can do all of these, with no separation-of-duties limit (SA, U3); no
second approval is needed for a reversal.

**What each step changes**

| Step | Request remaining amount / planning capacity | `reserved_balance` (source) | `current_balance` (actual balance) | Ledger row | Outstanding recovery |
|---|---|---|---|---|---|
| Reversal (C5, C5a) | + amount / + amount (installment closed `REVERSED`, O1); for a linked emergency execution, on the linked normal request; none for an unlinked emergency execution (M1) | + the reservation the execution consumed (the remaining amount stays reserved); none for a `legacy_prepaid` or unlinked emergency execution, which consumed none; when funds are short (X5): restored in full anyway, shortfall recorded | **unchanged** | `REVERSAL` (reservation only), dated in the current open period; `ALLOCATION_REVERSAL` cancelling the execution's VAT and withholding allocation (T3a), original allocation kept | = amount |
| Reversal after the request was cancelled or rejected (X6) | + amount on the closed request's **historical** remaining amount, excluded from outstanding-payable totals; request stays closed; no planning possible | + the consumed reservation as a **reservation hold** (C5a; in full, X5) | **unchanged** | `REVERSAL` (the hold), `ALLOCATION_REVERSAL` as above | = amount |
| Hold reduced by a confirmed recovery of *x* (proportionally) or released by a confirmed cancellation (X6) | — | − hold × *x* ÷ reversed amount, or the whole hold for a cancellation, on the hold's account | as the recovery or cancellation row (next rows) | a separate `HOLD_RELEASE` row, in the same transaction as the `RECOVERY` or `CANCELLATION` row | as the next rows |
| Confirmed recovery of *x* (C6, O7) | — | — | + *x* on the **receiving** account (the source only if it is the receiving account) | `RECOVERY` credit on the receiving account | − *x* |
| Confirmed cancellation (instruction stopped before the money left) | — | — | + amount on the source | `CANCELLATION` credit; the original execution stops counting as outstanding | 0 |
| Confirmed "not recoverable" (O6, U2, F1) | — | — | **unchanged** | none in `bank_balance_history`; no recovery credit; no journal in the initial release (the F1 event `WRITE_OFF`, Dr Unrecoverable payment loss / Cr Recovery receivable, outstanding amount only, is deferred) | unchanged amount, status closed, reported as a **recorded financial loss / write-off** |
| Remaining hold released after "not recoverable" (P10; separate step, only after the required Finance approval and accounting treatment are completed; also after a cancelled replacement; not enabled in production until P4) | — | − outstanding hold | unchanged | `HOLD_RELEASE` (not part of the `NOT_RECOVERABLE` record, which posts nothing) | unchanged |
| Reopened after "not recoverable" (O6) | — | — | unchanged | none | unchanged amount, no longer reported as written off; status Pending or Partially recovered again |
| Reopened after "fully recovered" or "cancellation confirmed" (U8, F2) | — | — | **unchanged** (reopening alone never changes a bank balance; the earlier credit and bank transactions stay as posted) | none in `bank_balance_history`; separate accounting correction event `RECOVERY_CORRECTION` for each previously recognized amount | restored without the reopened outcome(s); status Pending or Partially recovered |

**Accounting (F1, F2; principles Finance-approved 2026-11-23).** F1: only the outstanding unrecovered amount is written off, Dr Unrecoverable payment loss / Cr
Recovery receivable. Example: reversed ETB 100,000, recovered ETB 30,000, written off ETB 70,000 (Dr 70,000 / Cr 70,000). **The automated journal feature is
deferred to the next update:** the initial release records the classification, its evidence and its report figure, and posts no journal. F2: on
reopening a completed outcome, the original recovery entries stay and a separate, auditable correction record is made for each previously
recognized recovery amount, where applicable. Neither is ever a bank balance entry. No ledger code, mapping or extra entry is invented or
hardcoded. **Dependency:** the P3 and P10 exceptions require completed accounting treatment, which the deferred feature will not provide (`02` §1b, P4).

**Funds short (X5, Finance-approved Option A).** The reservation comes back while the money does not, so available balance drops by the
restored reservation until a recovery is confirmed. The reversal is never refused for insufficient available balance and restores the full
consumed reservation (never more, C5a); the current balance is unchanged. Three conditions are kept apart (`01` §6c): available balance
negative, reservation shortfall (reserved > current) and current balance below the minimum buffer, which a reversal never causes. The
existing shortfall rule then applies (`02` Phase 4): every new or larger reservation on the account is refused for every company using
it, and the Finance Managers are alerted. The shortfall, the notifications, its
resolution and the release of the block are audited. The block covers **shared and unshared accounts** (P1,
Finance-approved), as the application does today; a negative available balance without a shortfall does not trigger it.

**Closed requests (X6, Finance-approved Option B).** A reversal of an execution whose request (or linked normal request) has since been
cancelled or rejected leaves it closed, restores its historical remaining amount (excluded from outstanding totals) and keeps the restored
reservation as a reservation hold on the original account. Partial and several replacement requests are allowed within one cumulative
cap (`02` Phase 4): the lower of (a) the reversed execution amount still eligible after confirmed recoveries and previous allocations and (b) the
remaining outstanding underlying obligation (P11, P14.1). Confirmed recoveries reduce the cap and never increase it: (a) = reversed amount − confirmed
recoveries − previous replacement allocations; a confirmed cancellation is not a recovery. (b) = original underlying obligation − amounts successfully
paid to the correct beneficiary (P14.5); a reversal or recovery alone does not fulfil it. Execution waits for Cancellation confirmed, **or** the three
`NOT_RECOVERABLE` conditions (P3: formal classification, required Finance approval, completed
accounting treatment; off until P4 is resolved). It never executes while recovery is pending or partial, and after full recovery the linked route is closed
(P14.2, P14.3): the recovered money is paid to the correct beneficiary through ordinary new requests, each with its own reservation, referencing the
original request, reversal and recovery case. While a case is pending or partial, no other request of the same underlying obligation is accepted (lock,
P14.4). Cancelling a replacement keeps the hold; it may be released only on confirmed
recovery, the bank's confirmation that the debit did not occur, or the same three conditions (P10). No journal mapping is defined for the hold or its
release.

**Hold rules.** Finance-approved: a partial recovery reduces the hold proportionally and the unrecovered portion stays protected; each recovery and
its hold adjustment are separate records; cancelling a replacement does not release the hold; reopening a completed recovery changes no original
record. Technical consequences: outstanding hold = restored reservation − Σ adjustments, never negative; an Accountant's recovery entry never
changes it. Whether a reopening re-creates a hold is open (P5).

**Proportional reduction.** After each confirmed recovery the hold already released equals `hold × total confirmed recovery ÷ reversed amount`,
in `NUMERIC`; the recovery that completes the reversed amount releases the remainder, so nothing is left or over-released. For a normal
execution the hold equals the reversed amount, so each recovery of *x* releases exactly *x*. Only where an execution consumed less
reservation than its amount (a linked emergency execution) can a quotient need rounding; ROUND_HALF_UP to two decimals for non-final
releases is **proposed**, not confirmed (P9). Example: reversed 100,000.00, hold 60,000.00, recovery 50,000.00 → hold reduced by 30,000.00,
30,000.00 still protected.

### Example F — reversal leaves a shortfall (X5)

Shared account owned by BEES, used by ASKU: current 150,000.00, reserved 100,000.00 (other approved requests), buffer 50,000.00 →
available 0.00. A 100,000.00 execution from it that consumed a reservation is reversed:

| | Current | Reserved | Available | Reservation shortfall | Current below buffer? |
|---|---:|---:|---:|---:|---|
| Before the reversal | 150,000.00 | 100,000.00 | 0.00 | 0.00 | no |
| After the reversal (+100,000.00 reserved, C5a) | 150,000.00 | 200,000.00 | **−100,000.00** | **50,000.00** | no |
| After a confirmed recovery of 100,000.00 into this account | 250,000.00 | 200,000.00 | 0.00 | 0.00 | no |

- After the reversal the account shows "Available balance negative: −100,000.00" and "Reservation shortfall: 50,000.00" (recorded with
  the reversal); it does not show "below minimum buffer", because the current balance (150,000.00) is above the buffer.
- While the shortfall lasts, a new submission on the account is refused with the shortfall reason for BEES and ASKU alike, whatever its
  amount. Executions of requests already reserved on it continue while the current balance covers them (the existing rule; each lowers
  current and reserved by the same amount, so the shortfall is unchanged). The Finance Managers of BEES and ASKU are alerted.
- After the recovery the shortfall is resolved (`ACCOUNT_SHORTFALL_RESOLVED`) and the block ends; a new submission is then
  still refused if its amount exceeds the available balance (here 0.00), under the existing rule.
- A smaller reversal of 30,000.00 from the starting position would give reserved 130,000.00, available −30,000.00 and no shortfall
  (reserved ≤ current): negative available is displayed, the shortfall block does not apply, and the existing available-balance rule
  still refuses any submission.

### Example G — reversal after cancellation, replacement request (X6)

Request P, Net Payment 300,000.00, from an account with current 1,000,000.00, reserved 300,000.00 for P, buffer 50,000.00. Installment 1
(100,000.00) is executed (E1): current 900,000.00, reserved 200,000.00. P is cancelled (`CANCEL_RELEASE` −200,000.00): reserved 0,
available 850,000.00. E1 is then found to name the wrong beneficiary, before the bank has processed it, and is reversed (R1):

1. **Reversal R1.** P stays `CANCELLED`. Its historical remaining amount rises from 200,000.00 to 300,000.00, shown as "100,000.00
   restored after closure (historical, not payable)" and excluded from outstanding-payable totals. `REVERSAL` +100,000.00 reserved is
   R1's reservation hold: reserved 100,000.00, available 750,000.00, current unchanged. Outstanding recovery 100,000.00, status Pending.
2. **Replacement request P′** (100,000.00; cap: 100,000.00 − 0 recovered − 0 allocated), linked to P and R1, created by the Accountant, submitted
   (reserved 200,000.00, available 650,000.00), verified, authorized, planned and its installment approved under the normal rules. Its execution is
   refused while R1's status is Pending or Partially recovered. Outstanding-obligation reporting now shows 100,000.00 once, on P′; P's restored amount
   is not added.
3. **Cancellation confirmed:** the bank confirms that E1's instruction was stopped and the debit did not occur: `CANCELLATION` +100,000.00 current and, in
   the same transaction, `HOLD_RELEASE` −100,000.00 reserved: current 1,000,000.00, reserved 100,000.00 (P′ only). The cap is unchanged (a
   cancellation is not a recovery).
4. **P′ executed:** current 900,000.00, reserved 0.

Net effect: one payment of 100,000.00 to the right beneficiary; E1, R1, the cancellation record, P (still cancelled) and P′ all preserved and
linked.

**Variants.**
- **Cumulative cap (P11).** Had P′ been for 60,000.00, a second replacement of up to 40,000.00 could have referred to R1, and a third of any amount would
  have been refused. Cancelling P′ before step 3 would have released P′'s own 100,000.00 and left R1's hold in place.
- **Partial recovery (P14.1, P14.3).** Suppose E1 had been processed and 60,000.00 is recovered: the hold falls to 40,000.00 and the cap to 100,000.00 − 60,000.00 =
  40,000.00. P′ (100,000.00) is now above the cap, and no replacement executes while the recovery is partial. The recovered 60,000.00 may be paid to
  the correct beneficiary through a separate ordinary request of at most 60,000.00, referencing P and the recovery case; after it is executed the
  remaining obligation of this payment is 40,000.00 (P14.5). An unclassified request for the same obligation is refused (P14.4).
- **Not recoverable.** If the remaining 40,000.00 is then formally marked not recoverable, with the required Finance approval and the accounting treatment
  completed, a replacement of at most 40,000.00 may be executed (P3) and the 40,000.00 hold released by the separate step, also if P′ had been cancelled
  (P10). With any of the three conditions missing, both are refused. (Not enabled in production until P4 is clarified.)
- **Full recovery.** If all 100,000.00 is recovered, the hold is released and the cap is 0: the linked route closes and P′ is
  cancelled, which releases its own reservation only (P14.2). The payment is made again through an ordinary new request of 100,000.00 that references
  P, R1 and the recovery case, reserved, verified, authorized and executed under the normal rules; P's restored amount stays historical and excluded, so the obligation is counted once.

### Example D — bank transfer processed, reversed, partly recovered, replaced

Installment 2 (100,000.00) of Example A was executed with the wrong destination: execution E2, `PAYMENT` −100,000.00, letter
`ASKU-PMS-008/2019`. The bank processed it (ticked), and its week was later locked.

1. **Reversal R2** by a Finance Manager, with its reason (allowed after processing and after lock, C4). Installment 2 is closed
   `REVERSED`; remaining amount 100,000.00 → 200,000.00 and planning capacity +100,000.00; reserved +100,000.00; **current unchanged**;
   `REVERSAL` row dated in the current open week. E2, its `PAYMENT` row, its processed and paid markers, the locked week and letter 008
   stay exactly as recorded; letter 008 is marked "superseded by reversal". Recovery status **Pending**, outstanding recovery 100,000.00.
2. **Replacement installment 2′** (O3): the Accountant plans 100,000.00 with the correct destination; a Verifier gives a **fresh**
   approval; execution E2′: `PAYMENT` −100,000.00, new letter `ASKU-PMS-009/2019`; remaining amount back to 100,000.00. Number 008 is
   never reused.
3. **Partial recovery** of 60,000.00: the wrong beneficiary's bank returns it to the source account. A Finance Manager records it with
   receiving account (the source), date, bank reference, evidence (bank advice) and confirmation: `RECOVERY` +60,000.00 on the source;
   status **Partially recovered**, outstanding 40,000.00.
4. **Second recovery** of 40,000.00, returned to **another** account B owned by the same company (O7): recorded with receiving account B;
   `RECOVERY` +40,000.00 on B, matched against B's bank statement; the source account is not credited for it. Status **Fully
   recovered**, outstanding 0. A third record of any amount is refused (total confirmed recovery may never exceed 100,000.00).

Net effect: source −100,000.00 (E2) −100,000.00 (E2′) +60,000.00 = −140,000.00; account B +40,000.00; together −100,000.00, the one
payment that was actually due. Both recovery records keep their link to R2 and through it to E2.

### Example D2 — not recoverable, then reopened (O6)

Suppose instead that after the 60,000.00 recovery the remaining 40,000.00 cannot be traced. A Finance Manager records `NOT_RECOVERABLE`
with a reason and evidence: no balance row, no balance change, no recovery credit; status **Not recoverable**, and 40,000.00 is reported as
a recorded financial loss / write-off in ABIG FMS reports (U2) and on the request and the reversal. E2, R2, the 60,000.00 record, the
evidence and the audit trail are untouched. F1's principle for it is Dr Unrecoverable payment loss 40,000.00 / Cr Recovery receivable
40,000.00 (the outstanding amount only); its automated journal is deferred, so the initial release posts none. If the money later
reappears, a Finance Manager records a `REOPENED` row with a reason (status back to **Partially recovered**, outstanding 40,000.00; the
amount leaves the write-off report) and then a normal recovery record with its own evidence; the `NOT_RECOVERABLE` row stays in the
history.

### Example D3 — fully recovered outcome reopened (U8)

In Example D the 40,000.00 recovery into account B (step 4) later turns out to have been credited in error by B's bank and is taken back.
A Finance Manager reopens the **Fully recovered** outcome, naming the 40,000.00 record, with a reason and evidence (the bank's advice). The
reopening is a new audited row; the 40,000.00 record and the status history stay exactly as they were. The outstanding recovery is
recalculated without the reopened record: 100,000.00 − 60,000.00 = 40,000.00, status **Partially recovered**. A later recovery needs its
own record, evidence and confirmation. Reopening changes no bank balance (F2): the `RECOVERY` +40,000.00 on B and the bank's own
transactions stay as recorded, and B's next balance check shows the bank's taking-back as a negative implied deposit. A separate accounting
correction record of 40,000.00 records the correction of the previously recognized recovery (F2; no account mapping invented).

### Example D4 — recovery from a shared-account payment (U9)

ASKU's request (funding company ASKU, `debtor_company_id`) was paid through a BEES-owned CBE account shared with ASKU (letter on BEES
letterhead, Example C). After reversal, 50,000.00 is recovered into an ASKU-owned account. The recovery record belongs to **ASKU's original
payment record**: entitled company ASKU, receiving account the ASKU account (owned by the entitled company, O7). `RECOVERY` +50,000.00 is
posted on, ticked in and reconciled against the ASKU account only; the BEES source account is not credited. The record keeps the links to
the original execution, the funding company, the BEES source account, the reversal and the ASKU receiving account. BEES, as legal owner of
the source account, is not automatically entitled. Entitlement follows the single `debtor_company_id` (IC10); no multi-company funding
allocation exists in this feature, and historical funding contributions are never guessed.

### Example E — cheque cancelled before it was cashed

A cheque execution of 30,000.00 is reversed before the bank has cleared it (not ticked as processed). The remaining amount and reservation
go up by 30,000.00, current is unchanged, status Pending. The Finance Manager then confirms with evidence (for example the cancelled cheque)
that the cheque was cancelled: `CANCELLATION` +30,000.00 on the source, and the original execution stops counting as outstanding in balance
checks. Status **Cancellation confirmed**, outstanding 0. A cancellation is refused for an execution already ticked as processed (the money
left, so only a recovery is possible) and for cash executions (processed at execution).

### Balance checks and reconciliation

- A reversal alone changes no balance-check figure: if the original execution was outstanding, it stays outstanding until the bank shows it
  (then it is ticked and reconciled as a real outflow) or a cancellation is confirmed.
- A confirmed `RECOVERY` credit is posted on, checked on and reconciled on its **receiving** account (O7), which may differ from the
  source; the source's checks never see it unless the source is the receiving account.
- A confirmed `RECOVERY` credit counts as incoming until a balance check ticks it received (same mechanism as incoming in transit, §3):
  `system balance = bank figure − outstanding outgoing + incoming in transit (unreceived TRANSFER_IN and RECOVERY)`. In reconciliation the
  statement deposit is matched to the recovery: `deposit difference = statement deposits − implied deposits − matched incoming internal
  credits − matched recoveries + known items`.
- Money that comes back **without** a recovery record shows as an ordinary implied deposit in the next balance check; it is not attached to
  a reversal until a Finance Manager confirms a recovery record for it.
- Locked weeks are never reopened. Reversal and recovery rows are dated when they are recorded, so they fall into the current open week
  (C4).

### What the reversal does not mean

| Method | The accounting reversal does **not** prove | Proven only by a confirmed record with evidence (C6) |
|---|---|---|
| Bank transfer | that the bank returned the funds or did not process the instruction | recovery (funds returned) or cancellation (instruction stopped before processing) |
| Cheque | that the cheque was cancelled or not cashed | cancellation (before clearing) or recovery (after clearing) |
| Cash | that the cash was recovered | recovery |
| Telebirr | that the Telebirr transfer was reversed | recovery (a Telebirr execution is recorded only after confirmed success, so the money has left) |

Until a confirmed record exists, the status is **Pending** on screens, vouchers and reports, and nothing is shown as cancelled, refunded,
returned, recovered or reversed externally.

### Internal transfers

The reversal restores the request's remaining amount and the source reservation; neither account's current balance changes (C5) and the
destination's credit stays as posted. A confirmed recovery (money moved back from the destination to the recorded receiving account, O7)
posts both sides in one transaction: `RECOVERY` debit on the destination and `RECOVERY` credit on the receiving account. A confirmed cancellation (instruction stopped before
processing) credits the source and takes back the destination's in-transit credit in one transaction. Group cash stays unchanged
throughout.

### Legacy documentary records

A documentary execution (D6) has no ledger rows, so its reversal records only the withdrawal of the record; it never posts an entry and has
no recovery.

### Receiving-account ownership, shared access and entitlement (O7, U9)

The entitled company is the one with legal funding responsibility for the original payment (U9): the request's funding company
(`debtor_company_id`), whether or not the source account was shared, never the source account's owner by default and never the receiving
account's owner by default. The receiving account must be active and either legally owned by the entitled company
(`account_owner_company()`) or accessible to it under the existing shared-account access rules (`company_bank_account_access`). Only the
actual receiving account is credited and reconciled. There is no multi-company funding allocation (IC10). Cash
totals stay correct because each `RECOVERY` row sits on exactly one account and `cashByCompany` counts every account once under its owner.

## 10. Emergency payments (O9, U1, U5, IC2–IC6, IC11)

Emergency letters are issued under the emergency procedure, either during a system outage (declared group-wide or for selected companies,
IC11) or for exceptional business urgency (IC2). Each emergency payment has its own `EMERGENCY` payment request record (IC4). Its
authorization, letter issue, request record, execution, bank processing, registration and any investigation are separate records.

- **Numbering control (IC5).** Numbers come from the issuing company's controlled, pre-numbered paper register for the Ethiopian year, in
  the Finance Manager's custody, each recorded before its letter is issued; spoiled numbers are `VOID` with reason, date, responsible
  person and supporting evidence (M2); letters are prepared on controlled offline copies of approved emergency templates, which never
  allocate a number (M2). The Finance Manager registers issued and voided numbers; ABIG-PMS checks for missing numbers and duplicates and opens an
  investigation for each. Uniqueness is enforced on registration (§4). This applies to **every** emergency letter, in the outage and the
  urgency case alike: ABIG-PMS never allocates an emergency number, and registration happens after restoration or when normal processing
  resumes (T2).
- **Registration** stores the emergency record, its number, the signed letter copy and the evidence, and creates the `EMERGENCY` request
  record. It posts nothing and never verifies or authorizes a normal request. Mismatches with the letter or the linked request's approved
  installments open an investigation, never a correction; the original letter and number never change.
- **Actual execution** is recorded separately on the `EMERGENCY` request. Its `PAYMENT` debit is dated when recorded and so falls in the
  current open period, with the actual execution date kept on the record.
  - **Linked normal request, authorized or not (IC3):** the executed amount counts against the linked request's remaining payment amount and
    planning capacity and releases the same amount of its reservation, so the source account is not held twice. A matching approved
    installment becomes `EXECUTED`. The normal request is not authorized by this and continues its own workflow; the emergency payment is
    reconciled against it. While any investigation of the emergency payment is open or escalated, the linked request's normal executions
    are blocked (IC6), so nothing is paid twice.
  - **No linked request:** current − amount on the source; there is no reservation to release and no normal-workflow path that could pay it
    again.
  - **Linked legacy request (T1a, T3c):** none for `LEGACY_ALREADY_DEBITED` (the historical debit already covers it); for
    `LEGACY_NOT_DEBITED` exactly one, only through the approved authorization and execution workflow (which authorization: X1, so not
    recorded until confirmed); nothing while the obligation is unclassified. No allocation and no VAT or withholding row; the payment stays
    visible in payment and expense reports, and how it counts in their totals without duplication is X2 (`01` §15). Both X1 and X2 are not applicable to the verified clean-start baseline (T5);
    the refusals stay in force.
  - **Reporting (IC4, T3, T3a):** the `EMERGENCY` transaction is counted once with the VAT and withholding allocated to it from the linked
    normal request's original values (or, with no linked request, its own entered values) and is shown as a linked
    execution against the normal request; the normal request's original values stay unchanged and its outstanding obligation is calculated
    separately (§7).
- **Bank processing and reconciliation** follow the normal path: outstanding until the balance-check tick, matched in the weekly
  reconciliation, Paid at lock.
- If the bank processes the emergency payment before its execution is recorded, the money has left the account while ABIG-PMS still
  shows it. A balance check taken in that gap shows the difference as a negative implied deposit (today's formula) until the execution is
  recorded; the emergency registration explains the difference.
- **State (M1).** An `EMERGENCY` request is never AUTHENTICATED and holds no reservation of its own; its status is registered, executed or
  reversed (`02` Phase 6a).
- **Reversal (M1).** Reversing a **linked** emergency execution restores its amount to the linked normal request's remaining payment
  amount and planning capacity and restores only the reservation it released there (C5a); its allocation reversal is taken against the
  linked request's allocation (T3a). Reversing an **unlinked** emergency execution changes no normal request's remaining amount and creates
  no reservation (C5a). Current balance is unchanged in both cases; recovery follows §9 (an accounting reversal is never proof of
  recovery). X5 and X6 (§9) apply to the reservation a linked reversal restores on
  the linked request's account, including when that request is closed.
- **Replacement (M1).** A replacement is a new emergency payment: a new paper-register number, its own `EMERGENCY` request, execution and
  audit records, and the emergency authorization applied again, the relationship between the original emergency payment, its reversal and the replacement being kept (EM). The reversed execution never counts as effective, so the replacement is
  counted and debited once.
- The emergency number (`{abbreviation}-EMG-PMS-…`) stays on the record and the letter; it never consumes or becomes a normal
  `{abbreviation}-PMS-` number.

## 11. Company activation and setup (CA4, CA1; built in Phase 1)

**Lock order.** The setup lock (an advisory lock held to the end of the transaction: shared for a change of one company, exclusive for a change of a person, a role or a
role's permissions), then company rows in order of id, then the row being changed (account, membership, assignment, user, role). Submissions and the release of
scheduled requests take company rows only. The setup lock is what makes a company that does not exist yet, or is only being activated, wait as well. A request row is locked before
its company, and its account after it, as a submission always did.

| Lock on the company | Taken by |
|---|---|
| `FOR SHARE` | creating, submitting or scheduling a request; the automatic release of scheduled requests (all companies with a due request, in order, before any account) |
| `FOR NO KEY UPDATE` | activation, deactivation, reactivation, editing details; every change the setup depends on |

- A change of a membership, an assignment or an account locks its own company. A change of a person's status, a role's status or a role's permissions locks
  **every** company, before its own first row: a company that is about to depend on that person or role cannot be known beforehand.
- `deactivate_account` locks the owner company before the account, so a submission (company, then account) cannot deadlock with it. Screens that change a
  membership take the company lock first (`admin_lock_company_setup`).
- A direct statement on one membership or assignment locks that row, then its company. Two such statements meet on the company and go one after the other.
  One transaction that changes several in a different order than another may be chosen as a deadlock victim; it then changes nothing and can be repeated.

**Check.** Before the first such change in a transaction, under the lock, what the company lacks is remembered. When the transaction commits, an active company
may lack nothing more than that. So a replacement in the same transaction is allowed in either order, deactivating the company and the change in one
transaction is allowed, and a company that was active without its full setup (CA7) can be repaired but loses nothing. Asking for constraints to be checked
sooner only refuses sooner.

**Deactivating a person (P21).** Every company is locked, then the person. After the person's row is changed, each active company is compared with what it would
have *if this person were active*: it is deactivated only for what it loses with them, so nothing else in the transaction is excused and no company short of
something before is blamed on them. The companies, the audit entries and the notices are part of the same transaction. The check at commit still runs: an
active company that lacks more than before, for any other reason, refuses the whole transaction. Reading memberships with the clock, not with the start of the
transaction, counts a replacement that was committed while it waited, so no company is deactivated needlessly. All people of one statement are measured
together, and at the end of the statement no active company may be short because of them.

| At the same moment as | Result |
|---|---|
| a replacement being added | whichever commits first is seen by the other; with the replacement in place the company stays active |
| the last other assignment being ended, or its role switched off | the second is refused, or takes the company with it when it is the person |
| activation, reactivation | the person first: refused. The company first: deactivated with the person |
| an ordinary deactivation | one of them; one audit entry |
| a submission | it commits and the request stays Reserved, or it waits and is refused |

**Repair (P20)** changes memberships and roles of a company that is not active under the same company lock. Nothing in it changes a company's status.

**Activation and reactivation** check the setup under the same lock, in the statement that makes the company active, whoever runs it.

**Membership dates.** A membership with an end date (`valid_to`) would end by the passing of time, which no lock sees. The application can no longer write the
dates, and ending the setup by writing a past date is refused for everyone. A future end date written by the owner role is found by the integrity checks before
it comes.

**Held scheduled requests (CA1).** The release locks the company, so a deactivation commits first and is seen, or waits and then finds a request waiting for
approval. Nothing is reserved for an inactive company. The account rule is unchanged: a request whose account was deactivated after it was scheduled is not
submitted automatically, whatever its company's status.
