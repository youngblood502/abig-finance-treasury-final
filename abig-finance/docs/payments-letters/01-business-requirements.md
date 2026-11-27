# ABIG FMS — Bank Transfer Letters, Telebirr Vouchers and Internal Transfers

## Deliverable 1: Final business requirements

Status: **specification, not implemented.** This document replaces every earlier report on these features. Where an earlier report and this
document disagree, this document wins. Technical detail lives in `02-implementation-plan.md` to `05-test-plan.md`.

Legend: **Approved** = decided by the business owner (Q1–Q15, D1–D8, R1–R6, A1–A3, N1–N3, C1–C6, the installment rules I1–I2, O1–O9,
U1–U9, IC1–IC11, E1, T1–T4, T3a–T3c, T1a, C5a, the clean-start baseline T5 (revised 2026-11-22), the 2026-11-22 audit decisions H1, M1, M2 and M3, the accounting principles F1–F2 and the System Admin rule SA; see the decision register at the end). For R1–R3 the
wording is Finance-approved (R1, R2) and the templates are approved subject to Finance's sample-letter review, which is pending (R3); R4's rule is
approved and active and needs no external confirmation for the first release; for F1–F2 the accounting principles are approved, and F1's automated
journal feature is deferred to the next update. The implementation gate (T5: verified clean development baseline, met on 2026-11-22; separate
implementation authorization, given for Phase 1 (2026-11-23) and Phase 2 (2026-11-25) only) and what remains before production are listed in §15. Two Finance decisions found by the
2026-11-22 audit, X5 and X6, were decided by Finance on 2026-11-23 (Option A and Option B), with R1, R2, R3, F1 and F2, the recovery
rules and the Recovery module: see [07-finance-decision-register.md](07-finance-decision-register.md) (the register).

**Status of Finance decisions (labels of the register, used in all seven documents).**
- **Finance-approved:** R1, R2, R3 (templates), R4, F1, F2, X5 Option A for shared and unshared accounts (P1), X6 Option B with its replacement,
  recovery and hold rules, including P3, P10 and P11, controlled future wording changes (P12), the phased release approach (P13), the separate
  Recovery module and its roles, emergency replacement, rejected requests. Recorded from Finance's feedback; signed evidence is not held yet.
- **Project recommendation (not Finance-approved):** the changed **amount wording** (R1, † in `04` §8) and the **emergency letter wording** (§6e), both put
  to Finance in the sample-letter acceptance; the composition of the first release (`02` §1b).
- **Project decision (project user, 2026-11-25; not Finance-approved):** DM1–DM14 on the destination model (register §12b; §3–§5, §12a).
- **Deferred feature:** F1's automated unrecoverable-payment journal (next update).
- **Outstanding Finance acceptance, the only remaining Finance approval blocker:** the sample letters (§15 C).
- **Mandatory production-release conditions** (not Finance approval blockers, equally mandatory): §15 H. **Open points:** §15 E.
- **Development permission** for X5/X6 and the Recovery module in an isolated development/demo environment; **not** production approval (§15 G).

---

### 1. Principles

1. **Company-independent.** No company is hardcoded. Letter templates, letterheads, numbering registers, bank names and branches are database
   configuration. Adding a company requires no code change.
2. **Source and destination are separate.** `payment_requests.payment_method` says where the money comes from. A new
   `destination_type` says where it goes.
3. **The request approval workflow is unchanged:** Inputter (Accountant) → Verifier (Finance Manager) → Authorizer (Owner), with
   separation of duties on every request (current role codes and the combined `OWNER_FM` role: §12b, H1). **Installment approval** (I2, O4, §6d) is a separate, additional step after authorization: a
   Verifier approves each installment's amount. The System Administrator is outside this business-role workflow and may perform every
   application action (SA, §12a); the **emergency payment procedure** (O9, IC2, §6e: outage or exceptional business urgency) is a separate procedure, not part of
   the normal workflow.
4. **Authorization approves; installment approval releases an amount; execution moves money.** Authorization approves the whole request.
   Approving an installment moves no money and does not reduce the remaining amount. Each installment is debited only when it is recorded as
   executed (§6).
5. **Historical financial records are never rewritten, renumbered or guessed.**

### 2. Payment routes (Approved)

| Source (`payment_method`) | Destination (`destination_type`) | Allowed | Document |
|---|---|---|---|
| Bank account (`TRANSFER`) | `BANK_ACCOUNT` | Yes | Bank transfer letter |
| Bank account (`TRANSFER`) | `TELEBIRR_SHORT_CODE` (B2B) | Yes | Bank transfer letter |
| Bank account (`TRANSFER`) | `TELEBIRR_MOBILE` | **No** | — |
| Telebirr wallet (`TELEBIRR`) | `BANK_ACCOUNT` | Yes | Telebirr transaction voucher |
| Telebirr wallet (`TELEBIRR`) | `TELEBIRR_SHORT_CODE` | Yes | Telebirr transaction voucher |
| Telebirr wallet (`TELEBIRR`) | `TELEBIRR_MOBILE` | Yes | Telebirr transaction voucher |
| `CASH`, `CHEQUE` | existing routes | existing behaviour | existing vouchers |

- Bank → Telebirr mobile is impossible at every layer: the form never offers it; server validation, the database (constraint and
  `assert_submittable`), submission, verification, authorization, execution and recurring generation all refuse it.
- `CASH` and `CHEQUE` keep their routes and vouchers and do not use `destination_type`. They do follow installment-level execution (§6,
  D8).
- The existing source rule stays: `TRANSFER`/`CHEQUE` need a bank account, `TELEBIRR` needs a wallet, `CASH` needs a cash account.

### 3. Destinations and identifiers (Approved)

- Three destination identifiers, always stored separately: bank account number, Telebirr mobile number, Telebirr B2B short code.
- **Mobile:** `^\+251[79][0-9]{8}$` (unchanged).
- **Short code (R4, approved and active):** required (never empty), no spaces or other whitespace. No numeric-only, prefix or length
  restriction. A short code has variable length: depending on Telebirr it may contain 6, 8 or 10 digits, and no length is enforced. No external
  confirmation is needed for the first release; if official requirements are obtained later, the rule is updated through a separately
  reviewed change, without a data change.
- **Not sensitive.** Anyone already allowed to see an account or payment record sees its full identifiers. No extra reveal permission
  and no reveal audit event. Existing record access rules stay. Passwords, credentials and keys remain protected.
  **Exception (DM4, project decision):** the full number of a **shared company account** is seen with full access to that account only. Supplier and person
  numbers follow the rule above; supplier records are readable by every member of any company, so their full numbers become so too.
- **Same number (DM7):** two payees may share a short code or mobile number, with a warning that is recorded in the audit trail and reveals no payee the
  person may not see. A company's own wallets stay unique.
- **Defaults** (the route matrix always overrides them):
  - Registered business payees (suppliers): Telebirr short code.
  - Persons: Telebirr mobile, wallet-originated only.
  - One-time payees get a required classification `BUSINESS` or `INDIVIDUAL`: business → short code; individual → mobile (wallet only).
    Existing one-time payees that cannot be classified are flagged for review, never guessed.
  - If the payee has no usable detail of the default kind, nothing is preselected; the creator chooses among what the payee has and the route allows (DM8).

### 4. Destination detail responsibility (Approved)

- **Accountants** enter, check, correct and maintain bank and Telebirr destination details, including branch names.
- **No second-person verification** of destination details. A details status (`PENDING`, `VERIFIED`, `REJECTED`) is no longer a condition
  for using them. **Release gate (DM13):** the release does not begin while such details would become current. Historical verification records are kept for audit; existing `PENDING` and `REJECTED` details do not block use and keep
  their historical status visible.
- Every change is audited: who, when, old value, new value.
- Accountants gain **no** authorization power.
- **Request-level review:** if an Accountant changes the destination of a request that is already in progress (submitted, verified or
  authorized and not fully executed), the request returns to verification so the Verifier reviews the changed payment details, then the
  Authorizer authorizes again. This is a review of the **payment request**, not a return of destination-detail verification.
  **Installments on such a return (IC9):** every unexecuted installment that was awaiting approval or approved returns to awaiting
  approval and its earlier approval is invalidated (kept in the audit history); after the request is re-verified and re-authorized a
  Verifier must approve each again. Draft installments stay drafts until the request is authorized again. Executed installments, their
  letters, execution records and audit history are unchanged.
  (Implementation note: ABIG has no state called `PENDING_VERIFICATION`; the equivalent is `RESERVED`, "Funds reserved, waiting for
  verification".)
- **Project decisions on this review (DM1, DM2, DM5):**
  - **Authorized requests before Phase 4 (DM1):** authorization debits the account until Phase 4 moves the debit to execution. Until then an authorized request
    whose destination changes stays authorized and is **held** until it is verified and authorized again, for every kind of payee, with no balance entry. An Accountant changes
    the details; the Verifier and the Authorizer are two other people (DM10). They may be changed only if unusable (deactivated or no longer current), and never once the payment was sent (DM11). The
    return to `RESERVED` and IC9 above apply from Phase 4. Requests that are submitted or verified return to `RESERVED` from Phase 2, reservation kept.
  - **Once sent, for good (DM11):** a payment that was ever recorded or ticked as sent keeps its destination until Phase 4, also if that record was a mistake and was removed or undone. A held or outdated payment does not start
    ticked in a balance check (DM14).
  - **Independent people (DM12):** whoever entered the details a request pays to, or chose them for it by any path (an Accountant's change, a reviewer's adjustment), neither verifies
    nor authorizes it. This takes the place of the second person who verified details. Nobody is exempt.
  - **Only the edited request (DM2)** returns. Other open requests that point to details no longer current are shown and cannot be executed until someone
    chooses the current details (which returns that request to review) or the old ones are confirmed by the same verification and authorization.
  - **Inactive company (DM5a):** the change is allowed; the request waits until someone can verify it again. **Scheduled request (DM5b):** it keeps its state
    and date; the change is audited, and it is verified and authorized after it is submitted.
- **Changed supplier details (DM3):** supplier details are shared by all companies. Each change is told to the Finance Managers of every company linked to the
  supplier, and a request shows that the details changed since the last payment. No second person.

### 5. Bank details, branches and banks (Approved)

- Banks carry an English name and an Amharic name. (A bank letter abbreviation is not needed: the letter number contains no bank
  abbreviation; its only abbreviation is the issuing company's, configured on the company, O8, §11.)
- A bank's Amharic name is entered by Accountants and administrators; bank records are shared by all companies; old and new values are audited (DM9).
- Branch names are stored in English and Amharic separately and maintained by Accountants.
- In a letter: the actual branch name when recorded; otherwise the default **Head Office** (English) / **ዋና መስሪያ ቤት** (Amharic).
- Amharic branch wording: `[Branch name] ቅርንጫፍ` (suffix after the name). The Head Office default is written `ዋና መስሪያ ቤት` **without**
  `ቅርንጫፍ` (D5).
- Daily's historical `ብራንች` is replaced by `ቅርንጫፍ` (D3).

### 6. Installment-level execution (Approved)

- Authorization approves the whole request. It does **not** debit the account; the remaining amount (§6d) stays reserved.
- Each installment is executed separately. An execution records: amount, execution date, executor, reference (bank or Telebirr) and its
  document (bank letter or Telebirr voucher).
- The source account is debited only when the installment is recorded as executed.
- No execution for an unauthorized request, for an installment the Verifier has not approved (I2), or beyond the remaining amount (I1).
- ABIG tracks, per request: Net Payment (= the authorized total), total effectively executed, paid (matched in a locked reconciliation),
  the remaining payment amount and the amount available for new installment planning (§6d).
- Telebirr executions: the Accountant records the Telebirr reference and execution date **and explicitly confirms success**. A reference
  alone never marks a payment executed. Who confirmed and when are recorded.
- **Granularity (D7, refined by N3 and O3):** each installment has **at most one** execution, for **exactly** its Verifier-approved
  amount. No partial execution, no splitting an installment into several executions, no execution above the installment amount. Each
  execution has its own record and, for bank-originated transfers, its own letter and letter number. When an execution is reversed (§6c),
  its installment is closed as reversed; if the payment must still be made, a **replacement installment** is planned and needs fresh
  Verifier approval (O3) before its own execution, which gets a new letter number.
- **All methods (D8):** bank transfers, Telebirr, **cash and cheque** all use installment-level execution with the same one-execution rule.
  Each execution records the actual payment details and the execution date. In every case the amount is taken automatically from the
  Verifier-approved installment (I2) and cannot be edited during execution.

| Method | Required at execution | Optional | Executed when |
|---|---|---|---|
| Bank transfer (`TRANSFER`) | execution date | bank reference (may be added later) | the Accountant records the execution = the bank payment instruction is issued (A1); debit and bank letter follow in the same step |
| Telebirr (`TELEBIRR`) | Telebirr reference, execution date, explicit confirmation that the transaction succeeded (Q14) | — | on explicit confirmation |
| Cheque (`CHEQUE`) | cheque number, actual execution date | — | the Accountant records the execution; **no** extra confirmation step (A2) |
| Cash (`CASH`, R5) | actual payment date, recipient's full name, explicit confirmation that the cash was actually handed over | receipt number (if a receipt exists), receipt/evidence attachment | on explicit confirmation |

- For Telebirr and cash, the confirmer and the confirmation time are recorded automatically. Entering the details without the explicit
  confirmation never marks the installment executed (no partial or draft execution is saved). Cheques have no confirmation step (A2).

### 6b. Bank-originated execution workflow (A1, Option A)

1. The payment request is authorized.
2. When an installment is ready, the Accountant records its execution.
3. In that same step the system debits the source account and generates the installment's bank letter.
4. The Accountant submits the letter to the bank.
5. The bank's actual processing is confirmed later: ticked as processed in a balance check and matched in the weekly reconciliation.

Three things are kept distinct and are never shown as one another:

| Stage | Meaning | Shown as |
|---|---|---|
| Instruction issued | execution recorded, letter generated | "Instruction issued" |
| Accounting debit | posted at the same moment (Option A) | in the account balance; the item stays outstanding |
| Bank outcome | the bank processed it (balance-check tick), then reconciled (week locked) | "Processed by the bank", then "Paid" |

No letter, voucher, report or screen states that the bank processed a payment before the balance-check tick. This applies to every
bank-originated transfer, internal transfers included (their destination credit follows §7 and stays incoming in transit until the
destination's bank shows it).

### 6c. Reversal, replacement and external recovery (N3, C3–C6, X5, X6)

**Reversal (N3, C3, C4).**
- An original execution is **never deleted or edited**. Its ledger entries, letter, actor, timestamps and audit history are preserved.
- A mistake is corrected by a separate **reversal record** linked to the original execution, which records the corresponding **accounting
  reversal**.
- **Only a Finance Manager** may reverse an execution (C3), among the business roles (a holder of the combined `OWNER_FM` role has this
  Finance Manager permission, H1, §12b); the System Administrator may also do so (SA). No
  second person's approval is required. The reason is mandatory; the actor and the time are recorded automatically.
- A reversal is allowed **even after the bank has processed the payment** and **even after the accounting week has been locked** (C4).
  Locked-period records (the locked week, its reconciliation lines and the original execution's processed and paid markers) are never
  modified. A reversal of an execution from a locked period is posted as an **adjustment in the current open accounting period**.
- The reversed execution's installment is closed as **reversed**: it receives no further execution and no longer consumes planning
  capacity (O1). If the payment must still be made, the Accountant plans a **replacement installment**, which needs **fresh Verifier
  approval** (O3) and is executed as a new execution with a **new letter number** for bank-originated transfers. The original letter number
  is never reused.

**Effect on balances (C5, O1).**
- The reversed amount is **restored to the payment request's remaining payment amount** and to its **planning capacity** (§6d), so a
  replacement installment can be planned for it.
- The reversal does **not** increase the actual bank (or wallet, or cash) balance. Money that has left the account stays gone in ABIG until a
  recovery is confirmed.
- Until then the reversed amount is an **outstanding recovery**. Payment-request balances (remaining amount) and actual account balances
  are always kept and shown separately.
- **Internal transfers:** the same rule applies to both sides. The reversal changes neither account's actual balance; a confirmed
  recovery (money moved back from the destination to the recorded receiving account, O7) or a confirmed cancellation posts both sides
  together.
- **Legacy documentary records (D6)** carry no ledger entries; their reversal withdraws the record only and has no balance effect.
- **Reservations on reversal (C5a, approved):** a reversal restores **only the reservation consumed by the original execution**. If the
  original execution consumed no reservation, the reversal creates none. This covers no-debit executions of `LEGACY_ALREADY_DEBITED`
  obligations and emergency payments without a linked request. The original execution and the reversal stay separate, immutable records.
- **Balance terms (used for X5 and X6).** Available balance = current balance − reserved balance − minimum buffer (`04` header). Three
  conditions are kept distinct and are never shown as one another:
  - **available balance negative**: current − reserved < minimum buffer (the unreserved money no longer covers the buffer);
  - **reservation shortfall**: reserved > current (equivalently, available < −minimum buffer); shortfall amount = reserved − current;
  - **current balance below the minimum buffer**: current < minimum buffer, whatever the reservations.
  A reversal never changes the current balance (C5), so it can cause the first two but never, by itself, the third. A shortfall always
  implies a negative available balance; a negative available balance does not always mean a shortfall.
- **Reversal when available funds are short (X5): Option A, Finance-approved (register §3).**
  1. The reversal restores the **full** reservation the original execution consumed (never more, C5a), whatever the resulting available
     balance. It is never refused for insufficient available balance.
  2. The current balance is not changed by the reversal (C5).
  3. A resulting **reservation shortfall** is recorded (amount, account, reversal, time) and displayed while it lasts; a negative available
     balance is displayed as its own condition.
  4. While the shortfall is unresolved, **new payment submissions on the account are blocked**, whether the account is shared or unshared
     (P1), and for every company using a shared account, including companies that did not initiate the reversed payment; `LEGACY_NOT_DEBITED` re-authorization on it is blocked too.
  5. **Finance Managers receive shortfall alerts** and coordinate the resolution. The shortfall, the notifications, its resolution and the
     release of the block are recorded in the audit history. (Today the notifications are not audit records: `02` Phase 4.)
  6. **Unshared accounts are included (P1, Finance-approved).** The current application already refuses every new or larger reservation on any account
     in shortfall, of any kind (bank, wallet, cash), shared or not; that control is kept and no setting relaxes it. A negative available balance
     without a shortfall is not a shortfall and does not trigger this block.
  7. Exact `NUMERIC` arithmetic, account-row serialization (`04` §5), audit and the separation of reversal from recovery (C6) are kept.
- **Closed requests with executions (for X6).** An authorized request with executed installments can be cancelled (`02` Phase 4; `04`
  Example B). Finance confirmed (register §7) that the same reversal and recovery rules apply when a request is **rejected** after an
  execution was recorded (the paths that follow from IC3 and IC9): the rejected status and the execution are preserved and the reversal is
  recorded separately.
- **Reversal after the request was cancelled or rejected (X6): Option B, Finance-approved (register §4, §5, §7).** When the execution's
  request (or, for a linked emergency execution, the linked normal request, M1) is CANCELLED or REJECTED at the time of the reversal:
  1. It **remains closed**; request, execution and reversal history are preserved.
  2. The restored amount is **historical** on it and excluded from its outstanding-payable totals.
  3. A replacement payment uses a **new payment request** under normal verification and authorization (and installment approval, O4, I2);
     nothing is inherited. Emergency replacements follow the emergency process instead (§6e).
  4. The underlying obligation is counted **once**.
  5. **Partial replacement requests are allowed and several may refer to the same reversal.** **Cumulative cap (P11):** across all linked replacement
     requests, the cumulative amount may not exceed the **lower** of (a) the reversed execution amount still eligible after confirmed recoveries
     and previous allocations and (b) the remaining outstanding underlying obligation. It is one cap; it does not reset for each
     replacement. **P14.1:** (a) = reversed amount − confirmed recoveries − previous replacement allocations; confirmed recoveries reduce the cap and
     never increase it; a bank-confirmed cancellation (the debit did not occur) is not a recovery. (b): P14.5, below.
  6. The restored reservation (C5a; in full, X5) is kept as a **reservation hold** on the original account: not spendable by any
     installment. A confirmed **partial recovery reduces it proportionally**; the unrecovered portion stays protected. Each recovery and
     its hold adjustment are recorded separately. A confirmed cancellation (the debit did not occur) releases it.
  7. When Finance formally classifies the remaining amount as `NOT_RECOVERABLE`, the remaining hold **may** be released, by a separate audited
     step, once the required Finance approval and accounting treatment are **completed first**; a replacement payment may then proceed
     through a new payment request and the normal verification and authorization workflow (P3).
  8. **No replacement is executed** until recovery is confirmed or the bank confirms that the original debit did not occur, **except (P3,
     Finance-approved)** when all three have happened: formal `NOT_RECOVERABLE` classification of the remaining amount, the required Finance
     approval, and the completed accounting treatment; this exception stays off until P4 is resolved (P14.6). A replacement never executes while recovery
     is pending or only partly recovered (P14.3); after full recovery the linked route is closed (P14.2).
  9. Cancelling a replacement request does **not** release the hold: it remains until recovery is confirmed or the bank confirms that the original
     debit did not occur, **except (P10, Finance-approved)** that it may be released under the same three `NOT_RECOVERABLE` conditions. Any later
     replacement uses a new request and the normal workflow.
  10. Reopening a completed recovery preserves all original recovery and bank records; corrections are recorded separately (U8, F2).
  No journal mapping is defined for the hold or its release.
- **Paying again after recovery, and the recovery-case lock (P14, register §4).**
  - **Full recovery (P14.2):** linked eligibility is zero and the linked route closes; an open linked request is cancelled, releasing only its own
    reservation. The outstanding obligation may be paid through an **ordinary new payment request** under normal verification and
    authorization; it references the original request, reversal and recovery case and never reuses the original request or reservation.
  - **Partial recovery (P14.3):** a recovered portion, confirmed **before** the request is submitted, may be paid to the correct beneficiary through a
    separate ordinary new request that references the original request and recovery case. The unrecovered portion stays under the linked-replacement
    controls, the cap and the hold.
  - **Lock (P14.4):** while recovery is pending or partial, no ordinary request may be used for the **same underlying obligation** outside these rules,
    whatever its request ID. A request relating to an open recovery case references the original request and reversal and is classified as a linked
    replacement, a confirmed recovered portion or a payment after full recovery. Enforced by the server and inside the database transaction,
    concurrent submissions included; the audit references are retained. How the same obligation is recognized when not declared: P18.
  - **Remaining obligation (P14.5):** original underlying obligation − amounts successfully paid to the correct beneficiary (original valid payments where
    applicable, linked replacements, ordinary requests for recovered portions, ordinary requests after full recovery). A reversal or a recovery alone does
    not fulfil it.

**Recovery module (Finance-approved, register §5).**
- Recovery is a **separate module**, explicitly requested by Finance. A recovery case links the original payment request, execution, reversal,
  **debtor company** and relevant bank account.
- It supports full and partial recovery, evidence and confirmation, the `NOT_RECOVERABLE` classification, reservation-hold adjustments and
  releases, and the reopening of a completed recovery; it preserves immutable financial history and audit records.
- **Accountants may record** recovery information and supporting documents. They **cannot approve or confirm** the final recovery status.
- **Finance Managers manage** recovery cases and **approve or confirm** the final status (C6; `OWNER_FM` holders, H1; System Administrator, SA).
- What an Accountant records changes no balance, hold or recovery status until a Finance Manager confirms it.
- **Recovery reporting** is part of the module. Finance did not specify the layout; the proposed content is in `02` Phase 4a.
- The module **never executes** a replacement payment; a replacement uses the approved payment-request workflow.

**External recovery (C6).**
- **An accounting reversal is never proof of external recovery.** Reversing an entry in ABIG does not mean that the bank returned the funds,
  a cheque was cancelled, cash was recovered or a Telebirr transfer was reversed. Nothing is shown as cancelled, refunded, returned,
  recovered or reversed externally without a confirmed record.
- External outcomes are recorded as **recovery records** against the reversal. Each record needs evidence and a Finance Manager's
  confirmation (or the System Administrator's, SA), and stores its own amount, date, reference (where applicable), evidence, confirming
  user and confirmation time.
- **Several partial recovery records** may be recorded against one reversed execution. ABIG calculates the **outstanding recovery amount**
  automatically (reversed amount − total confirmed recoveries) and refuses any record that would make the total confirmed recovery exceed
  the reversed amount.
- **Cancellation is not recovery.** A *cancellation* means the instruction was stopped before the money left the account (for example a
  cheque cancelled before it was cashed, or a bank instruction withdrawn before processing). A *recovery* means money that had already left
  came back. They are recorded and shown as different outcomes.
- Recovery status of a reversed execution:

| Status | Meaning |
|---|---|
| Pending | No confirmed outcome yet; outstanding recovery = the reversed amount (default after every reversal) |
| Partially recovered | One or more confirmed recoveries; outstanding recovery > 0 |
| Fully recovered | Confirmed recoveries equal the reversed amount; outstanding recovery = 0 |
| Cancellation confirmed | Confirmed that the instruction was cancelled before the money left the account |
| Not recoverable | A Finance Manager confirmed, with a reason and evidence, that the outstanding amount will not be recovered (O6) |

- A confirmed recovery or confirmed cancellation is what changes the actual account balance, by its confirmed amount (details in
  Deliverable 4 §9). Every execution, reversal and recovery record is preserved; none is edited or deleted.
- A confirmed recovery or cancellation of a reversal made after its request was closed also reduces or releases its hold (X6, above).

**Unrecoverable amounts (O6, U2).**
- A Finance Manager may mark the outstanding recovery `NOT_RECOVERABLE`, with a **mandatory reason and supporting evidence**.
- The unrecovered amount is treated as a **recorded financial loss / write-off in ABIG FMS reports** (U2). It stays visible on the request,
  the reversal and in reports; it is never hidden or netted away.
- Marking it not recoverable does **not** increase any bank (or wallet, or cash) balance, posts no balance entry and never creates a
  recovery credit.
- Closing the recovery does not delete or modify the original execution, the reversal, any earlier recovery record, the evidence or the
  audit trail.
- **Reopening** a `NOT_RECOVERABLE` closure is a **new, audited action** (who, when, reason); the closing record stays in the history and is
  never edited or deleted. Once reopened, the amount is no longer reported as a loss/write-off. The accounting treatment of withdrawing the
  write-off belongs to F1's deferred journal feature (§15 B).
- **Accounting principle (F1, Finance-approved 2026-11-23).** Only the outstanding unrecovered amount is written off:

  | Account | Debit | Credit |
  |---|---:|---:|
  | Unrecoverable payment loss | outstanding amount | — |
  | Recovery receivable | — | outstanding amount |

  Example: reversed payment ETB 100,000, recovery actually received ETB 30,000, written off ETB 70,000 (Dr Unrecoverable payment loss
  70,000 / Cr Recovery receivable 70,000). No bank balance is increased and no recovery credit is created; the original execution, reversal,
  recovery history, evidence and audit records are preserved. The **automated journal feature is deferred to the next
  update**: the initial release posts no such journal, and no chart-of-accounts mapping is invented or hardcoded (§15 B). The classification, its
  evidence and its reporting as a loss (O6, U2) are not deferred.

**Reopening completed recovery outcomes (U8).**
- A Finance Manager may reopen an outcome previously closed as **fully recovered** or **cancellation confirmed**.
- A **reason and supporting evidence are mandatory**. The reopening is recorded as a **new audited action**; the original recovery or
  cancellation records and the status history are preserved, never deleted or overwritten.
- The outstanding recovery amount is **restored** (recalculated without the reopened outcome(s)), and the status follows from the
  recalculated amount.
- Every later recovery record needs its own evidence and confirmation, as any recovery record does.
- **Accounting principle (F2, Finance-approved 2026-11-23).** The original recovery entries are preserved. Separate accounting correction
  (reversal) entries are created for the recovery amounts previously recognized, where applicable. Reopening a status alone never changes a
  bank balance, and original bank transactions and historical recovery records are never modified. No journal account or
  ledger mapping is invented (§15 B).

**Recovery into a different account and recovery entitlement (O7, U9).**
- Recovered money may be received into an account other than the original source account, provided that:
  - the **receiving account is recorded** on the recovery record;
  - it is **legally owned by the company entitled to the recovery**, or that company has access to it under the existing shared-account
    access rules;
  - the recovery is **matched against the receiving account's actual bank statement**.
- **Entitlement follows the original payment's legal funding responsibility** (U9), not the bank account that receives the recovery and not
  automatically the legal owner of the source account. ABIG records one funding company per request, so **entitlement follows the
  request's `debtor_company_id`** (IC10). Example: ASKU's payment was made through a BEES-owned shared account; the money is recovered into
  an ASKU-owned account. The recovery belongs to **ASKU's original payment record**; only the ASKU receiving account is credited and
  reconciled; BEES's source account is not credited.
- **No multi-company funding allocation** is introduced in this feature (IC10). A future multi-company funding model needs its own design
  and approval; historical funding contributions are never guessed.
- The recovery is credited to the **receiving** account only; the original source account is never credited for money it did not receive.
- Traceability is preserved between the original payment, the funding company (`debtor_company_id`), the source account, the reversal, every
  recovery record, the actual receiving account and its bank reconciliation.

### 6a. Legacy and new execution models (D6)

| | Legacy requests | New requests |
|---|---|---|
| Which | Requests already AUTHENTICATED (or PAID) when installment execution goes live (the old model debited at authorization; whether a debit actually exists for each obligation is established by its T1 classification) | Every request authorized after go-live, and requests still RESERVED or VERIFIED at go-live |
| Debit | `LEGACY_ALREADY_DEBITED`: the historical debit, never repeated; `LEGACY_NOT_DEBITED`: no historical debit, one debit per new execution (T1) | One debit per installment, at its execution |
| Outstanding, reconciliation, Paid | Request level, exactly as today | Execution level |
| Installments | **Legacy documentary installments** (U6): historical records, clearly marked as such, no Verifier approval required, never executable | **Executable installments**: draft or planned, Verifier-approved, executed (§6d) |
| Installment execution records | **Documentary only**: created only for installments actually executed; may carry references; never post a debit | Post the debit (and the credit for internal transfers) |
| Bank letters | **Never** for a legacy documentary installment (R6 narrowed by U6, IC1, T1). Historical letters and their original references are preserved. A letter is generated only for a new authorized execution of a verified, genuinely outstanding obligation (below), with a new company-specific number | One per executed installment |
| Protection | Flagged `legacy_debited` permanently (the legacy request-level model, D6); classified per obligation (T1); no legacy documentary installment is executed or debited; integrity checks prevent duplicate debits | — |

A legacy request can therefore never be debited twice, and no letter is ever generated for an installment that was not executed.

**Legacy obligation classification (IC1, T1).**
- Every legacy obligation is classified from **verified historical payment records and bank evidence**, never guessed:

  | Classification | Meaning | What may happen |
  |---|---|---|
  | `LEGACY_ALREADY_DEBITED` | A verified original debit exists | **Never** another debit for the same obligation. Historical debit and letter references are preserved. If a genuinely outstanding obligation remains, it may proceed through a new authorized execution under the new workflow (IC1): the Accountant plans a new executable installment for the verified outstanding amount, a Verifier approves it, and its execution records the actual payment without debiting the bank account again; a bank-originated execution gets a new company-specific letter number |
  | `LEGACY_NOT_DEBITED` | No original debit exists | The genuinely outstanding obligation may proceed through **new authorization and execution**: it is verified and authorized again under the new workflow, then planned, approved and executed; each new execution creates **exactly one debit** and, for a bank-originated payment, receives a new company-specific letter number |

- **Documentary installments** stay separate from both classifications: they never create a debit, never generate a new letter, and the
  historical documentary records are preserved (U6).
- **Missing, conflicting or ambiguous evidence** (for example no bank evidence, records that disagree with ABIG's ledger, or more than one
  historical debit for one obligation) is **flagged for manual review**. Until a classification is recorded, the obligation stays on the
  legacy request-level path and no new execution of it is possible.
- An exactly-one historical debit is **not** assumed for every legacy obligation: the classification says whether a debit exists.
- Historical records are preserved unchanged. Historical letter numbers are never reused or altered, and no letter is generated merely to
  fill a historical numbering gap.
- **Request-level reconciliation** of a legacy request clearly distinguishes the **historical debit** (if any), the **documentary records**
  (no money moved) and the **new executions** (no debit for `LEGACY_ALREADY_DEBITED`, one debit each for `LEGACY_NOT_DEBITED`). An amount is
  counted in exactly one of them, and integrity checks prevent duplicate debits (T1).

**Clean-start baseline (T5, revised 2026-11-22).**
- T5 originally required the existing `abig_treasury` database to be cleaned and reconciled, evidenced by a Finance-approved
  reconciliation report, before implementation. On 2026-11-22 the user confirmed that `abig_treasury` is a development database, that the
  application has never been deployed, and authorized a complete reset of it instead. T5 now distinguishes four things:
  1. **Development database reset: done.** `abig_treasury` (localhost:5433) was reset on the user's explicit authorization; the reset
     committed on 2026-11-22 at 16:00:02 EAT, after a verified backup (restored into a disposable database and compared table by table)
     and a passing rehearsal on a disposable copy. Removed: every payment request, installment, request and approval event, adjustment, attachment record, notification, balance log
     entry, treasury week, balance-check item, reconciliation line and recurring template, and the audit events of those transactions;
     account balances were reset to the defaults of an account with no history. No structure, migration history or configuration was
     changed (`03` §7a).
  2. **Verified clean testing baseline: met.** Verified after the reset: no payment request, balance log entry, reserved amount, treasury
     week or reconciliation record remains, so no legacy obligation exists (no request is AUTHENTICATED or PAID, D6); all 46 integrity
     checks report zero; no orphaned row across the 105 foreign keys; schema, the 40 migrations, functions, triggers, indexes, constraints
     and grants are identical to before the reset. Retained as test fixtures: the four companies, 16 users (14 demo users, the system user
     and one user added by hand through the application) with their memberships, roles and group grants, banks, the four accounts and
     their access grants, company logos, suppliers with their bank details and company links, authentication events and configuration
     audit events.
  3. **ABIG-PMS implementation authorization: given by the user for Phase 1 (23 November 2026) and Phase 2 (25 November 2026) only, in the isolated development/test environment** (GO/NO-GO in `02` §0a). Later phases need further review. The reset itself is not
     implementation authorization.
  4. **Production readiness: separate and outstanding.** §15 C, E and H, the fresh production database with controlled master-data
     provisioning and its go-live clean-start verification (M3, §15), the rehearsal and the sample-letter acceptance (`02` §10) come later. The
     development reset is neither a production reconciliation nor production readiness.
- **Keeping the baseline.** The development baseline holds only while no payment request reaches AUTHENTICATED or PAID in `abig_treasury`
  under the current request-level model before the ABIG-PMS migrations run on it: such a request would be a legacy obligation (D6). The
  migration pre-check (`03` §7a) re-verifies this. Production is not this database: go-live starts from a fresh, dedicated production
  database (M3), which is verified before go-live to contain no unresolved legacy obligation. If an unresolved legacy obligation is discovered or proposed for migration, the clean-start
  condition **fails**: implementation does not proceed until that obligation is resolved, or until the user explicitly approves a
  separate exception-handling decision. No such exception decision exists, and this specification defines none.
- T5 does not replace or weaken the legacy rules above: the T1 classification, the T1a emergency rules (§6e), C5a, T3c legacy reporting
  and their integrity checks stay specified and built as safeguards for any future explicitly authorized legacy exception. The
  clarifications X1–X4 are not applicable to the verified baseline (§15).

### 6d. Installment amounts, remaining amount, planning capacity and installment approval (I1, I2, O1–O5)

**Two separate calculations (I1, O1).** The request's **Net Payment** (the net payment after VAT and withholding, the request's
`total_amount`) is the total available for installments. ABIG calculates, and the Accountant never calculates or enters:

- **Remaining payment amount** (I1): `Net Payment − Total Effective Executed Installments`
- **Available for new installment planning** (O1): `Net Payment − Total Effective Executed Installments − Total Active Planned Installments`

Definitions:
- An **effective execution** is one that has not been reversed.
- An **active planned installment** is one that is a draft (U7), awaiting approval or approved and has **not** been executed. Installments
  that are executed, closed as reversed (§6c) or deleted (O3) are not active planned installments. Drafts count against planning capacity
  but never reduce the remaining payment amount (IC8).
- **Legacy documentary installments** (U6, §6a) are historical records, not executable installments, and are outside both calculations.

Rules:
- Every active planned installment consumes planning capacity, whether it is a draft, awaiting approval or approved (O1, U7).
- When an installment is executed it moves from "active planned" to "effectively executed": its amount leaves the planned total as it enters
  the executed total, so it is never deducted twice (O1).
- A reversed execution restores its amount to the remaining payment amount (C5). Its installment is closed as reversed and stops consuming
  planning capacity, so the amount also becomes available for new planning (O1).
- A new installment's amount may not exceed the **available for new installment planning** amount; an execution that would exceed the
  remaining payment amount is refused (I1).
- At every moment **Total Active Planned Installments + Total Effective Executed Installments ≤ Net Payment**, including when several users
  plan, edit or execute installments of the same request at the same time (O1, O2).
- Both amounts are displayed whenever the Accountant plans or edits an installment.
- Approving an installment does **not** reduce the remaining payment amount; only an effective execution reduces it. (A planned
  installment already reduces the planning capacity from the moment it is planned.)
- With several installments, executions and reversals, each execution counts once while effective and not at all once reversed, so nothing
  is double-counted. The original execution and its reversal stay in the audit history.

**Partial installment plans (O2).**
- An installment plan does **not** have to add up to the Net Payment. Accountants may add installments over time.
- Any amount not yet planned or executed stays available for future installment planning.
- The ceiling above (planned + executed ≤ Net Payment) applies at all times.

**Editing installments (O3).**

| Installment state | Allowed change |
|---|---|
| Draft (before authorization, U7) | The Accountant may edit the amount (within the planning capacity) or delete the installment |
| Awaiting approval | The Accountant may edit the amount (within the planning capacity) or delete the installment |
| Approved, not executed | Any amount change returns the installment to awaiting approval; it needs a **fresh Verifier approval** before execution |
| Executed | The amount cannot be edited |
| Execution reversed | The installment is closed; a **replacement installment** is planned and needs fresh Verifier approval |

Every change keeps the previous values: who changed what, when, old and new amount, and the approvals that were withdrawn, all in the audit
history. A deleted installment is kept in the history.

**Installment approval (I2, O4).**
- The Accountant enters the planned amount of an installment.
- **Only a Verifier** can approve an installment amount among the business roles. An Authorizer cannot approve installment amounts, even when a combined role such as `OWNER_FM` also gives it Finance Manager
  permissions (H1, §12b). (The
  System Administrator can perform every action, including approving an installment it planned itself, SA and U3, §12a.)
- The Accountant who entered an installment cannot approve it.
- Installment approval is allowed **only after the payment request has passed verification and authorization** (O4).
- An installment cannot be executed until a Verifier has approved it.
- Installment approval is separate from the request's own verification and authorization, and from execution: it does not replace them, and
  they do not replace it. It moves no money, posts no ledger entry, creates no letter and does not reduce the remaining payment amount.

**Approved workflow (O4, U7).**

| Step | Who | Effect |
|---|---|---|
| 1. Create payment request | Accountant | Net Payment entered; reserved from submission |
| (optional) Prepare draft installments | Accountant (U7) | Draft amounts entered; both calculations displayed; planning capacity reduced; cannot be submitted for approval or executed |
| 2. Verify request | Verifier | Approves the request; moves no money |
| 3. Authorize request | Authorizer | Approves the whole request; moves no money; eligible drafts move automatically to awaiting approval (IC8) |
| 4. Plan installments | Accountant | Planned amount entered; both calculations displayed; planning capacity reduced; nothing debited |
| 5. Approve each installment | Verifier (not the Accountant who planned it; never an Authorizer) | The installment may be executed; remaining payment amount unchanged |
| 6. Execute approved installments | Accountant (§6) | Debit posted; remaining payment amount reduced; letter or voucher |
| Reversal (when needed) | Finance Manager (§6c) | Remaining amount and planning capacity restored; actual balance unchanged until recovery is confirmed (reservation when funds are short: X5; request already cancelled or rejected: X6; §6c) |

**Draft installments before authorization (U7).**
- Accountants may prepare installment plans before the request is authorized, **only as drafts**.
- A draft cannot be submitted for Verifier approval and cannot be executed.
- When the request becomes authorized, its eligible drafts (active, not deleted) **move automatically to awaiting approval** (IC8). A
  Verifier's approval is still mandatory before execution.
- Drafts count against the planning capacity and do not reduce the remaining payment amount; active planned installments plus effective
  executions never exceed the Net Payment (IC8).
- Drafts of rejected, cancelled or permanently closed requests are never activated and can never be executed (IC8).
- Planning (draft or planned), approval and execution stay three separate steps: preparing a draft approves nothing, and approving moves no
  money.

**Existing installments (O5, U6).**
- No existing installment becomes approved through the migration.
- A Verifier must approve each existing installment of a new-model request before it can be executed under the new workflow.
- Existing verification, authorization, execution and payment history of the requests is preserved; no historical record is rewritten.
- **Legacy documentary installments (U6):** historical installments of legacy requests (handled through the old request-level
  process, D6; whether each obligation was debited is its T1 classification) do **not** require Verifier approval, remain documentary/historical records, are clearly distinguished from
  new executable installments on every screen, report and record, and never trigger another debit or generate a new payment letter. New
  installments continue to require Verifier approval.

### 6e. Emergency payment procedure (O9, U1, U5, IC2–IC6, IC11)

A procedure **separate from the normal ABIG-PMS workflow** (§6–§6d, §11), with its own authorization, numbering and records. It never
replaces the normal workflow and never authorizes a normal request.

**When it may be used (IC2).** In either of two circumstances:
1. **System outage:** normal ABIG-PMS processing is unavailable; or
2. **Exceptional business urgency:** waiting for normal approval would cause serious business or operational consequences.

A system outage is **not** a prerequisite for every emergency payment. Every emergency payment needs documented justification and a full
audit history. An emergency payment may relate to an existing verified and authorized request, to an existing request that is not yet
authorized (IC3), or to a genuinely urgent new payment (U1).

**Outage declaration (U5, IC11).**
- A **Finance Manager** or the **System Administrator** may declare an ABIG-PMS outage and authorize emergency operations.
- A declaration is **group-wide by default**, or **company-specific** when only selected companies are affected.
- It records the start time, the reason, the declaring person, the affected services and companies, and the restoration and end time. Made
  while the system is down, it is kept with the offline records and registered in ABIG-PMS after restoration.
- Each company keeps its own emergency numbering register whatever the declaration's scope.

**Emergency authority (O9, SA).**
- A **Finance Manager** may independently establish and authorize an emergency payment. The Verifier function named in O9, U1, IC2 and
  IC3 is carried by the `FINANCE_MANAGER` role since the 2026-10-27 role refactor (H1); a holder of the combined `OWNER_FM` role has this
  authority through its Finance Manager permissions (§12b).
- No second person's approval is required.
- The **System Administrator** may perform every emergency payment action (SA, §12a).
- Every action, including the System Administrator's, is audited.

**Emergency payments and unauthorized requests (IC3).** If a normal request has not yet been authorized but an emergency payment is
necessary, the emergency payment is a **separate emergency transaction**: a Finance Manager (the Verifier function, H1) authorizes it
independently; it is
linked to the existing request; the normal request is **not** authorized automatically and continues through its own workflow; both
workflows and their audit histories are preserved; the emergency payment is reconciled against the normal request; and duplicate execution
is prevented.

**Emergency payment request record (IC4).** Every emergency payment has its own **payment request record**, clearly identified as
`EMERGENCY`, for tax, VAT, expense reporting and audit (for an emergency payment linked to a legacy request, VAT and withholding are
covered by the legacy request's per-request row, T3c). Its emergency authorization is separate from normal verification and authorization.
The emergency letter, the actual execution and the supporting evidence are recorded against it. Duplicate execution through the normal
workflow is prevented.

**Emergency payment reporting (T3).**
- Each actual payment transaction is counted **exactly once** in payment, tax, VAT, withholding and expense reporting.
- Each transaction is reported with the VAT and withholding **recorded against it**: the values allocated to it under T3a (below). The
  exception is a transaction against a legacy obligation, whose VAT and withholding stay on the legacy request's per-request row (T3c).
- The normal request's **original** Net Payment, VAT and withholding values are **preserved unchanged**. Emergency VAT or withholding is
  **never** subtracted automatically from them.
- An emergency payment is shown as a **linked execution against the normal request**. The normal request's **outstanding obligation is
  calculated separately** (Net Payment − effective executions, linked emergency executions included, §6d).
- Duplicate financial reporting is prevented, and both records and their relationship are retained for audit.

**Execution-level VAT and withholding allocation (T3a).**
- When a request is settled through one or more executions (normal, emergency or both), its **original** VAT and withholding are
  **allocated proportionally** across the actual executions, each by its share of the original Net Payment:
  `allocated VAT = original VAT × execution amount ÷ original Net Payment`, and the same for withholding.
- The allocated VAT and withholding are **recorded against each execution** for reporting. The request-level Net Payment, VAT and
  withholding stay **unchanged**.
- Allocation happens **only when an execution becomes effective**. Planned, draft, awaiting-approval, approved-but-unexecuted and other
  unexecuted installments receive no allocation.
- VAT and withholding are **never recalculated independently** for an emergency or a normal execution: a linked emergency execution takes its
  allocation from the normal request's original values, exactly like a normal execution of that request.
- **Rounding (T3b):** each **non-final** execution's VAT and withholding allocation is rounded **ROUND_HALF_UP** to two decimal places (the
  ETB santim). The **final execution** (the one that brings the effective executions up to the Net Payment) receives the remaining
  unallocated amount, so the cumulative allocations equal the original request-level VAT and withholding **exactly**. All calculations use
  exact decimal arithmetic (PostgreSQL `NUMERIC`); floating-point arithmetic is never used for financial calculations. The same rule applies
  to emergency and normal executions.
- Cumulative allocated VAT and withholding **never exceed** the original request-level totals.
- **Reversals and replacements:** an allocation record is never edited or deleted. A reversal adds a separate allocation-reversal record,
  dated like the reversal in the current open period (C4), that cancels the reversed execution's allocation; the original allocation stays
  in the history. A replacement execution is allocated as a new effective execution, so the reversed and the replacement executions are
  never both counted.

Example: original request Net Payment ETB 300,000, VAT ETB 45,000, withholding ETB 6,000; a linked emergency execution of ETB 100,000 and
a normal execution of ETB 200,000.

| Component | Emergency execution | Normal execution | Total (= original request, unchanged) |
|---|---:|---:|---:|
| Net Payment | 100,000 | 200,000 | 300,000 |
| VAT | 15,000 | 30,000 | 45,000 |
| Withholding | 2,000 | 4,000 | 6,000 |

- **Unlinked emergency payment:** its own `EMERGENCY` record is the original request; its entered Net Payment, VAT and withholding are
  allocated in full to its single execution. **Linked emergency payment:** the `EMERGENCY` record's VAT and withholding are taken from its
  T3a allocation of the normal request's original values, never entered independently (IC4, T3a).
- **Legacy obligations (T3c):** legacy obligations keep the existing **per-request** VAT and withholding reporting model, for both
  `LEGACY_ALREADY_DEBITED` and `LEGACY_NOT_DEBITED`. **No** T3a execution-level allocation is created for any execution of a legacy
  obligation, and new executions against legacy obligations never generate an additional VAT or withholding report entry. The original
  historical request-level values are preserved, and legacy per-request reporting is shown distinguishably from new-model execution-level
  reporting.
- **Emergency payments linked to legacy requests (T3c):** no T3a allocation and **no separate emergency VAT or withholding report entry**;
  the existing legacy per-request VAT and withholding row covers the payment. The emergency payment and its expense remain **visible in
  the payment and expense reports**, marked as emergency; the emergency transaction and its link to the legacy request are preserved for
  audit; tax and withholding are never reported twice. Its debit follows the obligation's T1 classification (T1a, below).
- **Original legacy reporting date (T3c):** a legacy request's per-request VAT and withholding row uses its **original authorization
  date**. Re-authorizing a `LEGACY_NOT_DEBITED` obligation does **not** change that date, does **not** create an additional tax-reporting
  row and does **not** move the request into another reporting period. Historical authorization and reporting information is preserved.

**Emergency numbering and the offline register (O9, U4, U5, IC5).**
- A separate series per issuing company and Ethiopian year: `{company abbreviation}-EMG-PMS-{sequence}/{Ethiopian year}`, for example
  `ASKU-EMG-PMS-001/2019`, `BERB-EMG-PMS-001/2019`. The company abbreviation is the one configured centrally (U4).
- **All emergency letters** take their number from the issuing company's controlled, **pre-numbered paper register** (T2), whether ABIG-PMS is
  unavailable or operational but exceptional urgency justifies emergency processing. ABIG-PMS never allocates an emergency number.
- Each issuing company's **Finance Manager has custody** of the register, with a protected digital backup where available, per Ethiopian
  calendar year.
- Each number is **allocated and recorded in the register before its letter is issued** (number, date and time, beneficiary, amount,
  authorizer). Numbers are never reused.
- A spoiled number is marked **`VOID`**, with the void reason, date, responsible person and **supporting evidence** (M2); a spoiled letter
  is retained if it was printed. What evidence is required where no letter was printed is settled in the sample-letter acceptance (register §9, SL7).
- Emergency letters use an **approved emergency letter template** carrying the company-specific `EMG-PMS` number. Every emergency template
  needs Finance approval before production (R3 as extended by M2); how many emergency templates there are and their final wording are
  settled in the sample-letter acceptance (register §9, SL2). **Proposed wording (approved by the project user 2026-11-23; not Finance-approved):** the
  company's normal letter with the heading `አስቸኳይ የክፍያ ደብዳቤ`, the subject `ጉዳዩ፡- አስቸኳይ የገንዘብ ዝውውር እንዲፈጸምልን ስለመጠየቅ፡፡` and `በአስቸኳይ` before
  `እንዲገባልን`; proposed templates per company: one for a bank account and one for a Telebirr short code, each also as a blank form.
- **Offline availability (M2):** approved emergency templates are kept as **controlled, printable offline copies**, so that emergency
  letters can be prepared while ABIG-PMS is unavailable. An offline copy is a blank form of one approved template version: it never
  generates or allocates a number; the number is written on it from the paper register, where it was allocated before the letter. Who
  holds the controlled copies and how superseded copies are withdrawn are settled in the sample-letter acceptance (register §9, SL7).
- Emergency numbers are kept separate from the normal system-generated numbers (§11); a duplicate emergency number is refused.
- The original emergency letter and number are **never silently changed**; the number is preserved when the letter is registered and is
  **never** converted into a normal `{abbreviation}-PMS-` number.

**Emergency record.** At minimum: issuing company and bank account; beneficiary and destination details; amount and payment purpose; the
linked payment request, if one exists; the emergency justification (outage declaration or the business urgency); the responsible Finance
Manager (the Verifier function, H1) or System Administrator; issue date and time; the letter number; the person who prepared and the person who delivered the
letter; the signed copy of the issued letter and the supporting documents; and, later, the actual payment execution and reconciliation
details.

**Registration (U5, IC5, T2).** The Finance Manager (or the System Administrator, SA) registers in ABIG-PMS every issued **and every voided**
emergency number, attaching the signed copies and supporting evidence, after service is restored (outage case) or when normal processing
resumes (urgency case). The original emergency number and supporting records are preserved. The
registration creates the `EMERGENCY` payment request record and links it to the normal request where one exists. ABIG-PMS checks each
company's register for **missing numbers and duplicates**; every gap, duplicate or number registered without a register entry is flagged
for investigation.

**Discrepancy investigation (U5, IC6).**
- Mismatches between the emergency letter, the registered details and the linked request's approved installments, and register gaps or
  duplicates, are **flagged for investigation**. They are never corrected by changing the original letter or number.
- The **Finance Manager investigates and documents** each discrepancy and may **close it as resolved** with an explanation and supporting
  evidence.
- Suspected fraud, misuse or an unresolved financial discrepancy is **escalated** to the appropriate management authority, and the
  escalation is recorded.
- **Normal execution of a linked request stays blocked** until the discrepancy is resolved.
- The System Administrator retains unrestricted authority; every action is audited.

**Distinct stages (never one status or event).**

| Stage | What is recorded | Who |
|---|---|---|
| Justification | Outage declaration (outage case) or documented business urgency (urgency case) | Finance Manager or System Admin (declaration); authorizer (urgency) |
| Emergency authorization | The independent authorization of the emergency payment | Finance Manager (the Verifier function, H1) or System Admin |
| Emergency letter issue | Number allocated in the paper register (always, T2), letter issued from the approved emergency template | Authorizer; preparer and deliverer named |
| Emergency request record | `EMERGENCY` payment request record, created at registration | Finance Manager (or System Admin) |
| Actual payment execution | The real payment, recorded separately | Finance Manager (or System Admin) |
| Bank processing and reconciliation | Balance-check tick, weekly reconciliation, Paid at lock | Normal process |
| Registration and register reconciliation | Issued and voided numbers registered; missing numbers and duplicates checked | Finance Manager (or System Admin) |
| Discrepancy investigation | Flag, investigation notes, resolution or escalation | Finance Manager (or System Admin) |

**No duplicate execution.** The emergency payment counts against the linked request (authorized or not) so the normal workflow can never
pay the same amount again, and the linked request's normal execution is blocked while a discrepancy is open.

**Emergency request lifecycle, reversal and replacement (M1, approved).**
- An `EMERGENCY` request is a **separate emergency transaction record** (IC4). It never passes through normal verification or
  authorization and is **never marked authorized** to satisfy normal execution rules. Its progress is its own emergency status:
  registered, executed, reversed (technical model in `02` Phase 6a). Normal authorization and emergency authorization stay distinct.
- **Execution.** A linked emergency execution counts against the linked normal request's remaining amount and releases the reservation it
  consumes there (IC3). An unlinked emergency execution debits its source account; it consumes no reservation and affects no normal
  request. Either way it is an emergency execution, never a normal execution of an installment, and it is debited once.
- **Reversal** (Finance Manager, C3; System Administrator, SA). Reversing a **linked** emergency execution restores its amount to the
  **linked normal request's remaining amount** and restores only the reservation it actually consumed (C5a). Reversing an **unlinked**
  emergency execution changes **no** normal request's remaining amount and creates no reservation (C5a). A reversal is an internal
  correction only: money comes back only through confirmed recovery records (C6). X5 and X6 (§6c) apply to the reservation a
  linked reversal restores on the linked normal request's account.
- **Replacement.** A replacement is a **new emergency execution**: a new emergency payment with a **new paper-register number**, its own
  registration and `EMERGENCY` request record (IC4), a **separate execution record**, a **new audit record**, and the emergency
  authorization controls applied again (O9, IC2). The reversed execution, its number and its records stay unchanged. A linked request's
  restored remaining amount otherwise follows the rules for any restored amount (I1, O1, O3). Finance confirmed on 2026-11-23 (register
  §6) that the replacement of a reversed emergency payment follows the emergency process with its own authorization and a new manually
  allocated number, that original numbers are never reused, and that it is linked to the original emergency payment **and its reversal**
  in the audit history. This also answers the case in which the linked normal request is closed.
- A reversed emergency execution never counts as an effective execution, so a replacement is never counted or debited twice.

**Emergency payments linked to legacy obligations (T1a, approved).** An emergency payment linked to a legacy request is an execution against
that request's legacy obligation, so the T1 debit rule applies:
- `LEGACY_ALREADY_DEBITED`: **never** another debit; the payment is recorded without debiting the bank account again.
- `LEGACY_NOT_DEBITED`: a new debit is permitted **only through the approved authorization and execution workflow, exactly once**.
- **Unclassified** legacy obligation: it cannot be executed or debited until its classification is supported by evidence (T1); the
  registration stands meanwhile and the unclassified obligation is flagged for investigation (IC6).
- The emergency transaction, its link to the legacy request and its audit history are preserved, without duplicate payment or tax
  reporting.
- **Clarifications (§15):** X1, which authorization satisfies "the approved authorization and execution workflow" for an emergency
  payment against a `LEGACY_NOT_DEBITED` obligation; X2, how the emergency payment is counted in payment and expense totals alongside the
  legacy request's per-request reporting without duplicate payment reporting. Both are not applicable to the verified clean-start baseline (T5, §6a, §15): no legacy request
  exists. They are not resolved: if a legacy obligation is ever carried into ABIG-PMS, they become applicable again.

### 7. Internal transfers (Approved)

- Same approval workflow as any payment request; classified separately (never income or expense).
- Destination: a different, active account or wallet **legally owned by the request's debtor company**. Shared access alone does not
  qualify.
- Routes: bank → own bank account or own wallet by its short code (never mobile); wallet → own bank account or own wallet.
- At each installment execution ABIG posts both sides atomically in its own ledger: debit the source, credit the destination, both linked to
  the same request and installment, exactly once. A failure posts neither side, keeps the request, and is audited and notified.
- No external bank or Telebirr API. No receipt confirmation for the internal posting.
- Excluded from income/expense, VAT, ordinary outstanding payments and weekly outflow; reported separately. Group cash is unchanged and
  shared accounts count once.
- **Incoming in transit:** the destination credit is not erased by a later balance check just because the bank has not shown it yet. It
  counts as incoming in transit until matched to the destination's bank statement, then the adjustment ends (details in Deliverable 4).

### 8. Documents (Approved)

| Transaction | Document |
|---|---|
| Bank-originated (`TRANSFER` + `BANK_ACCOUNT` or `TELEBIRR_SHORT_CODE`), including internal | Bank transfer letter (PDF, A4), mandatory, one per executed installment |
| Wallet-originated (`TELEBIRR`, any allowed destination) | Telebirr transaction voucher; never a bank letter |
| Cash, cheque | Existing vouchers, showing each installment's execution |
| Batch letters | Out of scope for the first release |

**Bank transfer letter** requires: an authorized request, a valid installment execution record, an approved template, a configured company
abbreviation (O8, U4) and a configured numbering register of the **issuing company**. These are checked **before** the execution is recorded (A1: execution, debit and letter are
one step), so a bank-originated execution is refused with a clear, actionable message when the letter cannot be produced.

**Telebirr transaction voucher** shows: paying company, source wallet, destination type and details, payee, purpose, amount in ETB, Telebirr
reference, preparer, verifier, authorizer, dates, execution status and execution date. It distinguishes authorized, executed and other
states, and never claims execution before confirmation. Styled like the existing payment voucher.

### 9. Bank letter issuer and shared accounts (Approved)

- The **issuer** is the legal owner of the source bank account: the `is_owner` row of `company_bank_account_access`, through
  `account_owner_company()`. (`company_bank_accounts` has no owner column; the requests' paying company is
  `payment_requests.debtor_company_id`, not `company_id`.)
- The letter uses the issuer's letterhead, approved wording and numbering register (number format per §11).
- **No on-behalf-of narrative**; the debtor company's name is not added to the letter. The request and voucher keep the debtor company.
- The paying company needs USE access to the source account. The destination must be active with a valid ownership/access relationship.
- Owner-company staff and authorized paying-company staff may generate and download the letter, within existing record access.
- If the owner of a shared account has no approved template or numbering register, **no** bank-originated transfer may use that account,
  whichever company requests it.
- **Reservation shortfall (X5, Finance-approved for shared accounts, §6c):** while unresolved, it blocks new submissions by the owner and
  every company with `USE` access alike. Ownership, `USE` access and the issuer rules above are unchanged.

### 10. Letter wording and templates (Approved)

- Internal transfers use **the same wording and format** as ordinary transfers (bank→bank same or different bank, bank→short code). No
  special paragraph.
- Four company templates: ASKU (Word template = wording master; the photographed letter = visual reference only), BEES and Berbero (derived
  from their archives, without copying inconsistent numbering or old transaction details), Daily (its Word template).
- **Standardization (D3):** the existing letters are references because their structure and wording are similar. Where a template lacks
  them, the beneficiary bank and branch fields are added; the approved Telebirr B2B short-code wording (short code only, T4) is included
  consistently in all four;
  company names, letterheads and branding stay company-specific; Daily uses `ቅርንጫፍ`, not `ብራንች`.
- Kechen Amba and Yehule are reference material only and are not ABIG companies.
- A4 for all four; `አዲስ አበባ` retained; an empty signature and stamp area.
- **Font (D4):** Noto Serif Ethiopic for all four, embedded in every PDF; tested for Amharic characters, punctuation, numbers, amount wording,
  spacing, wrapping and print; Finance approves a sample before production.
- **Wording table (D2, R1):** one common standardized table covers, for all four templates, Ethiopian calendar dates and month names,
  amounts in words, ETB and santim wording, and thousand, million and billion wording, consistently across ASKU, Berbero, Daily and BEES.
  Fixed choices: `ሚያዚያ` for the eighth month (April–May), `ሚሊዮን` for million. Company-specific letterheads, branding and layout stay
  unchanged. **Finance approved the wording without corrections on 2026-11-23 (R1)**; the approved wording is kept unchanged, except the
  **amount wording** (santim in words, closing `ብቻ`, `ሺህ`, `ሃያ`; † in `04` §8), which the project user changed on 2026-11-23; it is
  **not Finance-approved** and is decided in the sample-letter acceptance (§15 C). Templates
  must stay easy to customize: wording (this common table included) and layout are configuration, changed without rebuilding the application,
  through controlled, versioned and audited versions whose approval history is preserved. **Later wording changes (P12,
  Finance-approved):** authorized Finance personnel propose the change, a designated Finance approver approves it before activation, and the
  wording version, proposer, approver, approval record and effective date are retained; existing letters and historical records remain unchanged
  (roles: P15). The billion wording is missing from the recorded table (`04` §8; §15 C).
- **Beneficiary wording (R2, T4):** identical standardized Amharic wording in all four templates for the beneficiary bank and branch, and for
  the Telebirr B2B beneficiary's **short code**; company branding and layouts preserved. **Finance
  approved the wording without corrections on 2026-11-23 (R2)**; the exact approved sentences are to be kept on file (§15 C).
- **Telebirr B2B letter content (T4):** the letter prints **only the beneficiary's Telebirr B2B short code**. The beneficiary's registered name
  is **not printed** and is not required for letter generation. This applies identically to the ASKU, Berbero, Daily and BEES templates. The
  short code remains mandatory: non-empty, no whitespace, with no length, prefix or numeric-only restriction (R4).
- **Finance approval (Q9, R3):** a Finance Manager records approval (approver, date and time, template version, status). Only an approved
  version generates letters. Any material change creates a new version that needs approval again. Finance approval of each of the four
  **rendered PDF templates** is mandatory before production use and covers company name, letterhead and branding; beneficiary and bank
  information; Amharic wording and amount conversion; the embedded Noto Serif Ethiopic font; alignment, spacing, wrapping and layout; A4
  print quality; and correct company-specific numbering. No template is activated before its rendered sample is approved. The requirement
  is approved (R3); on 2026-11-23 Finance approved the templates **subject to reviewing sample letters before production use**, and that
  review is **pending**. **Update 26 November 2026:** Finance approved the sample-letter content and appearance (as reported by the project user; `07` §9 A); the templates and the common wording are approved in the application by two different people (`07` §12 P15). Draft review samples were prepared on 2026-11-23 ([sample-output](sample-output/README.md)): normal letters for the four
  companies, to a bank account and to a Telebirr short code, emergency letters of both kinds in the proposed wording (§6e), and blank emergency
  forms. Finance has not reviewed or accepted them. R3 also covers every emergency letter template and its controlled offline copy
  (M2, §6e).
- **Output (D1):** official letters are PDF, A4, with an on-screen preview. No DOCX is generated; the Word templates are references only.

### 11. Letter date and numbering (Approved)

- Date: the generation date in the Ethiopian calendar, format `ቀን፡ {month} {day} ቀን {Ethiopian year} ዓ.ም`. A generated letter keeps its date.
- **Number format (O8, superseding the `ABIG-PMS` prefix of C1):** the official number is
  `{company abbreviation}-PMS-{sequence}/{Ethiopian year}`. `PMS` marks a letter generated by ABIG-PMS; the **company abbreviation
  identifies the issuing company**; the sequence is that company's own sequence within the Ethiopian calendar year; the Ethiopian year is
  always part of the number. Examples:

  | Issuing company | First letter of Ethiopian year 2019 |
  |---|---|
  | ASKU PLC | `ASKU-PMS-001/2019` |
  | Berbero Petrochemical PLC | `BERB-PMS-001/2019` |
  | Daily Mart | `DAILY-PMS-001/2019` |
  | BEES PLC | `BEES-PMS-001/2019` |

  The sequence has at least three digits and is never truncated (`ASKU-PMS-1000/2019`). The complete number is stored in every numbering
  record and printed on every generated PDF. It contains no bank abbreviation. There is **no group-wide sequence**.
- **Company abbreviations (O8, U4):** each issuing company must have an abbreviation configured before it can issue letters (normal or
  emergency). The **System Administrator centrally creates and maintains** abbreviations (U4); Accountants never type them, and each one
  identifies exactly one company. Once the company has issued its **first letter**, its abbreviation is **locked**.
- **Exceptional correction (IC7, E1):** the System Administrator initiates the correction with its reason and supporting evidence and
  **approves it itself**; no Finance Manager approval is required (E1, consistent with SA and U3). The record keeps the old abbreviation,
  the new abbreviation, the reason, the supporting evidence, the System Administrator's identity and the date and time. The correction
  applies **prospectively only**: historical letter numbers and previously issued PDFs never change. Every issued number is stored as text
  exactly as issued, and the complete audit trail is preserved.
- One register per issuing company, **restarting each Ethiopian year**; ABIG-PMS enforces uniqueness per company and Ethiopian year. Every
  number in the normal series is system-generated.
- No number is ever reused or renumbered. Allocation is concurrency-safe. A cancelled number stays used.
- Each letter keeps its issuing company, year, request and installment execution.
- **Manual letters stop at go-live (C2):** from the day ABIG-PMS goes live, no bank transfer letter is prepared by hand or handwritten in the
  normal workflow, and there is no manual registration of normal numbers. The only exception is the separate **emergency procedure** (O9,
  IC2, §6e), whose letters use their own `{abbreviation}-EMG-PMS-` series from the controlled register (IC5) and never a normal number.
- **Start of the sequence (A3, C2, O8):** each issuing company's first letter in an Ethiopian year is `{abbreviation}-PMS-001/{year}`, and
  every company starts again at 001 on መስከረም 1 of each new Ethiopian year (the first restart is መስከረም 1 ቀን 2020 ዓ.ም, 12 September 2027: 2019 is an Ethiopian leap year, so ጳጉሜ has 6 days and ends on 11 September; corrected on 26 November 2026, approved by the project user).
  A3's cutover date, **21 November 2026** (ህዳር 12 ቀን 2019 ዓ.ም), is the earliest date the series can carry; since numbers are only generated
  by the live system, each company's first generated letter is 001 whenever go-live happens.
- **Historical letters (A3, C2):** every letter issued before go-live, including letters handwritten between 21 November 2026 and go-live,
  is a historical record. It keeps its original number on its document, is not imported into the register, consumes no sequence number and
  is never renumbered. The paper and Word archives are preserved as they are. Historical numbers are never stored in the register, so the
  register can never hold a duplicate of one (N1).
- **Legacy letters (R6 narrowed by U6, IC1, T1):** a legacy documentary installment **never** generates a new payment letter. A letter is
  generated for a legacy request only for a new authorized execution of a verified, genuinely outstanding obligation (§6a); it takes a **new**
  company-specific number from the same company/year register and allocation rules as every other letter, allocated only when the letter
  is generated. Historical numbers stay exactly as originally issued; no letter is generated to fill a historical numbering gap.

### 12. Company onboarding and activation (Approved)

- Mandatory at creation: name, TIN, phone (as today).
- A new company starts **inactive, setup required**, and may exist without accounts, wallets or templates.
- Activation needs at least one **active, legally owned** bank account **or** one active owned Telebirr wallet (not both). A USE-only shared
  account does not count.
- Activation needs at least one Inputter, one Verifier and one Authorizer; separation of duties applies to every request.
- Only a System Admin activates, after the system's validation passes.
- Only active companies can create payment requests.
- Bank letters additionally need an approved template, a configured company abbreviation (O8, U4) and a numbering register, only for
  bank-originated transfers. A wallet-only company never needs a letter template or abbreviation. Missing optional features never block
  activation.
- The four existing companies are recorded as active. One that does not meet the setup **stays active and is reported** (CA7); it can be repaired and loses
  nothing it has.

**Keeping it so (CA1–CA7 and P20–P22, Finance decisions supplied by the project user, 24 November 2026; `07` §12a).**
- **Details and status are separate (CA2).** Editing a company's name, TIN or phone never changes whether it is active. Activating, deactivating and
  reactivating are explicit actions; a page left open never overrules a newer decision.
- **An active company keeps its setup (CA4).** A change that would take away its last qualifying account, one of the three steps or the three different
  people (an account, a membership, a role given, a role or its permissions) is refused; deactivating a person is P21. A replacement comes first, or the company is deactivated
  first. Changes that keep the setup are allowed.
- **Reactivation needs the full setup (CA6)**, like the first activation.
- **A company in setup takes people, and so does a deactivated one, to be repaired (P20, which replaces that part of CA3).** A System Administrator adds people
  and corrects roles; what nobody changes stays as it is; every change is audited. The company stays deactivated: only the explicit reactivation, with the
  full setup, makes it active, and until then it submits and releases nothing.
- **A person can be deactivated at once, also one an active company depends on (P21).** Every active company that loses a required step, or its three different
  people, with them is deactivated in the same transaction, also when it has open payments; companies that do not depend on them are not touched. Memberships,
  roles, requests, financial records and history stay. Requests already Reserved, Verified or Authorized go on through their usual controls; nothing new is
  submitted or released. **Told, each person once, chosen when the notice is made:** the active system administrators and the company's active Inputters, Verifiers,
  Authorizers and Finance Managers. **The reason is mandatory, kept permanently in the audit history, and read by system administrators only:** not by the
  company's people or audit readers, not in notices, reports or downloads, and not by a former administrator who wrote it. Each company is repaired and
  reactivated explicitly. Reactivating the person reactivates no company. A password or two-step reset is not a deactivation. **Roles are unchanged:** a role
  an active company depends on still cannot be switched off.
- **Scheduled requests of a deactivated company are held (CA1).** They stay Scheduled with their date and details, are not submitted, reserved or cancelled,
  the reason is recorded, and they go on by the normal rules after reactivation.
  **Told once (P22):** the creator, the Verifiers of the company that pays, and that company's Finance Managers, chosen when the request is held. The notice names
  the request, company, scheduled date and reason, and says that nothing was executed, reserved or debited.

### 12a. System Administrator authority (SA, Approved)

- The **System Administrator** is the unrestricted superuser of ABIG-PMS and can perform **every application action**, across every
  company, including the actions normally assigned to Accountants, Verifiers, Finance Managers, Authorizers and other roles, and every
  emergency payment action (§6e).
- The System Administrator is **not** restricted through ordinary role permissions. Wherever this specification says "only a Finance
  Manager", "only a Verifier" or similar, it describes the business roles; the System Administrator can also perform that action.
- Every System Administrator action is **audited** exactly like any other user's action, including the actor's identity and the timestamp
  (who, when, what, old and new values).
- **Separation of duties (U3):** no separation-of-duties restriction applies to the System Administrator. It may perform conflicting
  workflow steps on the same record (for example create and verify a request, or plan and approve an installment). No override approval,
  override flag or warning is required; the audit trail records each step with its actor and time.
  The checks that exist today do not exempt administrators yet; changing them is a separate change, not part of Phase 2 (DM6).
- This unrestricted application authority does not change the normal business-role workflow for other users: Accountants, Verifiers,
  Finance Managers and Authorizers keep exactly the permissions and separation of duties described in this document.

### 12b. Current roles (H1, approved 2026-11-22)

| Business function | Current role | In this feature |
|---|---|---|
| Inputter | `ACCOUNTANT` | Creates requests; maintains destinations and branches; prepares, plans, edits and deletes installments; executes approved installments; generates letters; records recovery information and supporting documents, never confirming a recovery status (RM) |
| Verifier | `FINANCE_MANAGER` | Verifies requests; approves installment amounts (I2); emergency authority (O9); reverses executions (C3); manages recovery cases, confirms and reopens recovery outcomes (C6, O6, U8, RM); approves templates (Q9, R3); declares outages, registers emergency letters and executions, investigates discrepancies (U5, IC5, IC6) |
| Authorizer | `OWNER` | Authorizes (authenticates) requests; never approves installment amounts (I2); no emergency authority |
| Authorizer and Verifier, combined | `OWNER_FM` | A deliberately defined combined role with the combined permissions of `OWNER` and `FINANCE_MANAGER`: every Finance Manager permission above, including reversal, recovery and template approval, **except installment approval**, which I2 bars for anyone holding the Authorizer function |
| System Administrator | `users.is_system_admin` (not a role) | Every application action (SA, U3, §12a) |
| Group reporter | group grant `GROUP_REPORT_VIEW` | Reads only |

- "Verifier" in the approved decisions (for example I2, O4, O9, U1, IC2, IC3) means the **Verifier function**, carried by
  `FINANCE_MANAGER`. `INPUTTER`, `VERIFIER` and `AUTHENTICATOR` are historical role names from before the 2026-10-27 role refactor
  (migration `20261027000000_treasury_refactor`, which maps them to `ACCOUNTANT`, `FINANCE_MANAGER` and `OWNER`); they are not current
  roles and receive no grant in this feature.
- Wherever this document gives a permission to the Finance Manager, a holder of `OWNER_FM` has it too, with the single exception of
  installment approval.
- **I2 for combined roles:** a business user who holds the Authorizer function (`payment_request:authenticate`) in the request's company,
  through `OWNER`, `OWNER_FM` or any combination of roles, can never approve installment amounts, even with Finance Manager permissions.
  Installment approval needs the Verifier function without the Authorizer function. The System Administrator is outside the business
  roles (SA, U3).
- Separation of duties on every request is unchanged: creator, verifier and authorizer are three different people (business users).
- **Not verified here:** `OWNER_FM` exists in the development database as a custom role (observed in the 2026-11-22 inventory); it is not
  created by a migration, and its actual permission assignments have not been verified by this specification. The grants it must hold
  are defined here and in `02`.

### 13. Existing Telebirr references (Approved)

- Existing Telebirr references in `bank_reference` are copied into a new `telebirr_reference`; the original `bank_reference` is kept.
- New Telebirr payments use `telebirr_reference`; bank payments keep `bank_reference`.

### 14. Decision register

| Ref | Decision | Section |
|---|---|---|
| Q1 | Bank numbers, mobiles and short codes not sensitive; no extra reveal permission or reveal audit. Narrowed by DM4 for shared company accounts | §3, §9 |
| Q2 | Incoming-in-transit handling for internal credits | §7 |
| Q3 | True installment-level execution | §6 |
| Q4 | No destination-detail maker-checker; destination change returns the request to verification | §4 |
| Q5 | Template content standardized (superseded in detail by D3) | §10 |
| Q6 | Numbering restarts each Ethiopian year (hand-issued numbers in gaps: superseded by C2) | §11 |
| Q7 | Onboarding: TIN and phone mandatory, owned bank account or wallet, Inputter/Verifier/Authorizer, USE-only accounts do not count | §12 |
| Q8 | Branch: actual name + `ቅርንጫፍ`; Head Office default (completed by D5) | §5 |
| Q9 | Finance Manager records template approval | §10 |
| Q10 | Telebirr references copied from `bank_reference`; originals kept | §13 |
| Q11 | One-time payees classified BUSINESS / INDIVIDUAL | §3 |
| Q12 | Internal transfers use the ordinary wording | §10 |
| Q13 | Owner without template or register blocks bank transfers from its shared account | §9 |
| Q14 | Telebirr execution needs reference, date and explicit success confirmation | §6 |
| Q15 | ~~Short-code format pending Ethio Telecom~~ (superseded 2026-11-23); rule non-empty, no whitespace (confirmed as R4) | §3 |
| D1 | PDF A4 + preview; no DOCX; Word templates are references | §8, §10 |
| D2 | One wording table; `ሚያዚያ`, `ሚሊዮን`; Finance approval | §10 |
| D3 | Four standardized templates; beneficiary bank/branch; short-code wording (short code only, T4); Daily `ቅርንጫፍ`; Finance approval | §5, §10 |
| D4 | Noto Serif Ethiopic, embedded; Finance sample approval | §10 |
| D5 | `ዋና መስሪያ ቤት` without `ቅርንጫፍ`; branches `[name] ቅርንጫፍ` | §5 |
| D6 | Legacy debited requests stay request-level; their installment records are documentary only (whether each obligation was actually debited is set by the T1 classification) | §6a |
| D7 | One execution per installment, exactly its approved amount (refined by N3, I2 and O3: after a reversal the replacement is a new installment) | §6 |
| D8 | Cash and cheque use installment-level execution | §2, §6 |
| R5 | Cash execution: date, recipient's full name, explicit hand-over confirmation (confirmer and time automatic); optional receipt number and evidence; amount from the installment, not editable | §6 |
| R6 | Legacy letters share the company/year register; existing numbers preserved; numbers allocated only on issue; no letter for an unexecuted installment (cutover refined by A3; hand-issued numbers after go-live removed by C2; **narrowed by U6 and IC1**: no letter for a legacy documentary installment; a letter only for a new authorized execution of an outstanding legacy obligation, with a new number) | §6a, §11 |
| A1 | Bank-originated execution (Option A): recording execution = issuing the instruction; debit and letter in the same step; bank processing confirmed later by reconciliation | §6, §6b, §8 |
| A2 | Cheque execution: cheque number and actual date; no extra confirmation | §6 |
| A3 | Fresh numbering from 21 November 2026: each company starts at 1, restarts at 1 every Ethiopian year; historical numbers kept, archives not imported; legacy letters after go-live use the new register (start refined by C2; legacy letters narrowed by IC1) | §11 |
| N1 | Distinct new-series identifier, stored and printed on every new PDF; no duplicate of historical numbers (format set by C1, then by O8: `{company abbreviation}-PMS-…`; "same for all companies" superseded by O8) | §11 |
| N2 | ~~Hand-issued letters between cutover and go-live registered in the new register~~ **Superseded by C2**: those letters are historical records, not registered, consuming no number | §11 |
| N3 | Immutable reversal and replacement: separate reversal record and accounting reversal; replacement = new execution with a new letter number (made through a replacement installment, O3); accounting correction never implies an external outcome | §6, §6c |
| C1 | ~~Identifier `ABIG-PMS`; number `ABIG-PMS-001/2019`~~ prefix **superseded by O8**; still in force: sequence per issuing company and Ethiopian year, Ethiopian year in the number, stored and printed on every generated PDF, historical numbers kept | §11 |
| C2 | Manual and handwritten letters stop at go-live (except the separate emergency procedure, O9); each company's sequence starts at 001 per Ethiopian year; historical letters not imported and consume no number; no manual backlog registration | §11 |
| C3 | Only Finance Managers (among business roles; System Admin also, SA) reverse executions; no second-person approval; original immutable; separate reversal record and accounting reversal | §6c |
| C4 | Reversal allowed after bank processing and after the week is locked; historical and locked records never modified; posted as an adjustment in the current open period; recovery tracked separately | §6c |
| C5 | Reversal restores the request's remaining amount; actual account balance not increased automatically; unrecovered money stays an outstanding recovery; request and account balances kept distinct (reservation restoration refined by C5a) | §6c, §6d |
| C6 | Recovery outcomes need evidence and Finance Manager confirmation; multiple partial recovery records; outstanding recovery calculated; total never above the reversed amount; statuses pending, partially recovered, fully recovered, cancellation confirmed, not recoverable; cancellation ≠ recovery | §6c |
| I1 | Remaining Amount = Net Payment − total effective executed installments, calculated by the system and displayed when planning; approval does not reduce it; reversal restores it (planning limit refined by O1) | §6d |
| I2 | Installment-level approval: Accountant plans, only a Verifier approves (never an Authorizer, never the planner); required before execution; separate from request verification/authorization and from execution (timing set by O4) | §6d |
| O1 | Two calculations: remaining payment amount (I1) and available for new planning = Net Payment − effective executions − active planned installments; all active planned installments (awaiting approval or approved; drafts included, IC8) consume capacity; execution moves an amount from planned to executed without double deduction; reversal restores remaining; reversed installments stop consuming capacity; concurrency cannot exceed Net Payment | §6d |
| O2 | Installment plan need not equal Net Payment; installments may be added over time; active planned + effective executed ≤ Net Payment; unallocated amount stays available | §6d |
| O3 | Awaiting approval: Accountant may edit or delete; approved: any amount change needs fresh Verifier approval; executed: amount not editable; after a reversal the replacement installment needs fresh approval; all previous values kept in audit history | §6d, §6c |
| O4 | Installment approval only after the request is verified and authorized; workflow create → verify → authorize → plan → approve each installment → execute; approval separate from verification, authorization and execution | §6d |
| O5 | Existing installments are not approved by migration; a Verifier approves each before execution under the new workflow; history preserved, nothing rewritten | §6d |
| O6 | Finance Manager may mark recovery `NOT_RECOVERABLE` with reason and evidence; amount stays visible as outstanding loss; no balance increase; execution and reversal untouched; reopening is a new audited action (treatment set by U2; reopening of other closed outcomes by U8) | §6c |
| O7 | Recovery may be received into a different account: receiving account recorded; owned by the entitled company or accessible under existing shared-account rules; matched to that account's statement; source not credited; links preserved | §6c |
| O8 | Company-specific numbering `{abbreviation}-PMS-{seq}/{Ethiopian year}` (e.g. `ASKU-PMS-001/2019`, `BERB-…`, `DAILY-…`, `BEES-…`); own sequence per company and Ethiopian year from 001; uniqueness enforced per company and year; printed on every PDF; abbreviations centrally configured before letters (governance set by U4); no group-wide sequence; cutover and no-import rules kept | §11 |
| O9 | Emergency manual-letter business continuity procedure: Finance Manager or Verifier establishes and authorizes alone, System Admin may do everything, all audited; separate `{abbreviation}-EMG-PMS-{seq}/{year}` series per company and year, no duplicates, number kept on registration and never converted; minimum record; registration after restoration, linked, executed and reconciled separately, never executed again (eligibility set by U1 and widened by IC2; operations set by U5, IC3–IC6, IC11) | §6e |
| SA | System Admin is the unrestricted superuser: may perform every application action, not restricted by role permissions, always audited; normal business-role workflow for other users unchanged | §12a |
| U1 | (circumstances widened by IC2) Emergency payments may cover both existing verified and authorized requests and genuinely urgent new payments that cannot reasonably wait for the normal workflow; procedure separate from the normal workflow; Finance Manager or Verifier establishes and authorizes alone; System Admin unrestricted; registration after restoration with letter, evidence, execution and reconciliation recorded separately; no duplicate execution | §6e |
| U2 | `NOT_RECOVERABLE` (Finance Manager, reason and evidence mandatory): outstanding amount treated as a recorded financial loss/write-off in ABIG FMS reports; no bank balance increase or false recovery credit; all history preserved (accounting principle F1) | §6c |
| U3 | No separation-of-duties restriction applies to the System Admin, including conflicting steps on the same record; no override approval or warning; every action audited with actor and timestamp | §12a |
| U4 | System Admin centrally creates and maintains company abbreviations; required before letters; locked after the company's first letter; exceptional corrections only through a separately audited administrative correction; historical numbers never changed | §11 |
| U5 | Finance Manager or System Admin declares an outage and authorizes emergency operations; controlled offline emergency-number registers per company and Ethiopian year; approved emergency template with the company `EMG-PMS` series; Finance Manager registers letters after restoration with signed copies and evidence; mismatches flagged for investigation; original letters and numbers never silently changed; no duplicate execution | §6e |
| U6 | Legacy installments (old request-level model, D6; debit status per T1 classification): no Verifier approval, documentary/historical only, clearly distinguished from executable installments, never another debit or a new payment letter; new installments still need Verifier approval | §6a, §6d |
| U7 | Accountants may prepare draft installments before authorization; drafts cannot be submitted for approval or executed; eligible for the approval workflow after verification and authorization; drafts of rejected, cancelled or closed requests never executed | §6d |
| U8 | Finance Manager may reopen fully recovered or cancellation-confirmed outcomes with mandatory reason and evidence; originals and status history preserved; outstanding recalculated; new audited action; later updates need their own evidence (accounting principle F2) | §6c |
| U9 | Recovery entitlement follows the original payment's legal funding responsibility, not the receiving account or the source account's owner; only the actual receiving account is credited and reconciled; full traceability (one funder per request, no multi-company allocation: IC10) | §6c |
| IC1 | R6 narrowed by U6: legacy documentary installments never generate a new letter or another debit or execution; historical letters and references preserved; a legacy request with a genuinely outstanding obligation may proceed through a new authorized execution with all required approvals and a new company-specific number; historical numbers never reused or altered; no letters to fill numbering gaps (amount and debit rule set by T1) | §6a, §11 |
| IC2 | Emergency payments allowed (1) during a system outage or (2) for exceptional business urgency where waiting would cause serious consequences; an outage is not a prerequisite; Finance Manager or Verifier authorizes independently; System Admin unrestricted; documentation and audit always | §6e |
| IC3 | Emergency payment for a not-yet-authorized request: separate emergency transaction, independently authorized, linked to the request; the normal request is not authorized automatically; both workflows and histories preserved; reconciled against the request; no duplicate execution | §6e |
| IC4 | Every emergency payment has its own payment request record marked `EMERGENCY` for tax, VAT, expense reporting and audit; emergency authorization separate from normal verification and authorization; letter, execution and evidence recorded; no duplicate execution (reporting set by T3) | §6e |
| IC5 | Offline emergency-number register: Finance Manager custody per company; controlled pre-numbered paper register with protected digital backup where available; number allocated and recorded before the letter; never reused; spoiled numbers `VOID` with reason, date and person (supporting evidence mandatory, M2), spoiled letters retained; issued and voided numbers registered after restoration (or when normal processing resumes, T2); system checks missing numbers and duplicates | §6e |
| IC6 | Finance Manager investigates and documents discrepancies and may close them as resolved with explanation and evidence; suspected fraud, misuse or unresolved discrepancies escalated to management; linked request's normal execution blocked until resolved; System Admin unrestricted; all audited | §6e |
| IC7 | Abbreviation correction after lock: System Admin submits reason and evidence; old and proposed recorded; ~~Finance Manager approval mandatory~~ (**superseded by E1**: System Admin approves its own correction); applied prospectively; historical numbers and PDFs unchanged; actor, date, time and reason recorded | §11 |
| IC8 | On authorization eligible drafts move automatically to awaiting approval; drafts count against planning capacity but not the remaining payment amount; planned + executed ≤ Net Payment; Verifier approval still mandatory; drafts of rejected or cancelled requests never activated | §6d |
| IC9 | Destination change returning a request to verification: unexecuted installments return to awaiting approval, earlier approvals invalidated, re-approval after re-verification and re-authorization; drafts stay drafts until authorization; executed installments, letters, records and history unchanged | §4, §6d |
| IC10 | Recovery entitlement follows the request's single `debtor_company_id`; source-account ownership does not establish entitlement; no multi-company funding allocation in this feature; future model needs separate design and approval; historical contributions never guessed | §6c |
| IC11 | Outage declarations group-wide by default or company-specific; record start, reason, declaring person, affected services and companies, restoration and end time; each company keeps its own emergency register | §6e |
| F1 | **Finance-approved 2026-11-23:** write off only the outstanding unrecovered amount, Dr Unrecoverable payment loss / Cr Recovery receivable; no bank balance increase or fictitious recovery credit; all history preserved; **automated journal feature deferred to the next update**, with its mapping and the accounting treatment of withdrawing a write-off; no mapping invented | §6c, §15 |
| F2 | **Finance-approved 2026-11-23:** on reopening a fully recovered or cancellation-confirmed outcome, original entries preserved, separate correction entries for previously recognized recovery amounts where applicable, outstanding restored, status recalculated, later updates need evidence, reopening alone changes no bank balance; no journal account or mapping is invented | §6c, §15 |
| R1 | One common standardized Amharic wording table for all four templates (Ethiopian dates and months, amounts in words, ETB and santim, thousand, million and billion), consistent across ASKU, Berbero, Daily and BEES; letterheads, branding and layout unchanged; **wording approved by Finance without corrections 2026-11-23**, except the later amount wording (†, `04` §8), decided in the sample-letter acceptance; templates easy to customize without rebuilding the application, controlled versions, approval history preserved | §10, §15 |
| R2 | Identical standardized Amharic wording in all four templates for the beneficiary bank and branch, and for the Telebirr B2B beneficiary's short code (registered name not printed, T4); branding and layouts kept; **approved by Finance without corrections 2026-11-23** | §10, §15 |
| R3 | Finance approval mandatory for all four rendered PDF templates before production (company name, letterhead and branding; beneficiary and bank information; Amharic wording and amount conversion; embedded Noto Serif Ethiopic; alignment, spacing, wrapping and layout; A4 print quality; correct company-specific numbering); no template activated before its rendered sample is approved; **extended by M2** to every emergency letter template and its controlled offline copy; **approved by Finance 2026-11-23 subject to its review of sample letters before production use (pending)** | §10, §6e, §15 |
| R4 | Interim short-code rule approved and active: required, no whitespace, no numeric-only, prefix or length restriction; variable length (6, 8 or 10 digits depending on Telebirr); no external confirmation needed for the first release (2026-11-23); any official format is adopted through a separately reviewed change | §3, §15 |
| E1 | System Admin may initiate and approve its own company abbreviation correction; no Finance Manager approval required; old and new abbreviation, reason, evidence, System Admin identity, date and time recorded; prospective only; historical numbers and issued PDFs never changed; complete audit trail | §11 |
| T1 | Legacy obligations classified from verified historical records and bank evidence as `LEGACY_ALREADY_DEBITED` (never another debit; historical debit and letter references kept) or `LEGACY_NOT_DEBITED` (new authorization and execution; exactly one debit per new execution; new company-specific number); documentary installments never debit or generate letters; missing, conflicting or ambiguous evidence flagged for manual review, never guessed; no exactly-one-debit assumption; integrity checks prevent duplicate debits; request-level reconciliation distinguishes historical debits, documentary records and new executions | §6a |
| T2 | All emergency letters take their number from the issuing company's controlled pre-numbered paper register, during an outage and in the urgency case alike; number allocated before the letter; never reused; registered in ABIG-PMS after restoration or when normal processing resumes; original number and records preserved | §6e |
| T3 | Each actual payment transaction counted exactly once with the VAT and withholding recorded against it (allocated under T3a); normal request's original Net Payment, VAT and withholding unchanged; no automatic subtraction of emergency values; emergency payments shown as linked executions against the normal request; outstanding obligation calculated separately; no duplicate reporting; both records and their relationship kept | §6e |
| T3a | Execution-level allocation: original request VAT and withholding allocated proportionally to each effective execution by its share of the original Net Payment; recorded per execution; request-level values unchanged; rounding residual to the final execution so totals reconcile exactly; cumulative never above the originals; no independent recalculation for emergency or normal executions; no allocation before an execution is effective; reversals keep the allocation history and replacements are never allocated twice | §6e |
| T3b | Allocation rounding: ROUND_HALF_UP to two decimal places (santim) for each non-final execution; final execution takes the remaining unallocated amount; cumulative allocations equal the originals exactly; exact decimal (PostgreSQL `NUMERIC`) arithmetic, never floating point; same for emergency and normal executions | §6e |
| T3c | Legacy obligations (`LEGACY_ALREADY_DEBITED` and `LEGACY_NOT_DEBITED`) keep per-request VAT and withholding reporting; no T3a allocation for legacy executions; no duplicate report entries from new legacy executions; original historical values preserved; legacy per-request reporting distinguishable from execution-level reporting. **Clarified:** (1) emergency payments linked to legacy requests get no allocation and no separate VAT or withholding entry, the legacy row covers them, the emergency payment and expense stay visible in their reports and the link is kept; (2) the legacy row uses the original authorization date, and re-authorizing a `LEGACY_NOT_DEBITED` obligation neither changes it, nor adds a row, nor moves the request into another period | §6e |
| T1a | Emergency payments linked to legacy obligations: `LEGACY_ALREADY_DEBITED` never debited again; `LEGACY_NOT_DEBITED` debited only through the approved authorization and execution workflow, exactly once; unclassified obligations neither executed nor debited until classification is supported by evidence; emergency transaction, link and audit history preserved without duplicate payment or tax reporting (clarifications X1, X2: not applicable to the verified clean-start baseline, T5) | §6e |
| C5a | Reversal restores only the reservation consumed by the original execution; none created when none was consumed (no-debit legacy executions, emergency payments without a linked request); original execution and reversal remain separate immutable records | §6c |
| T4 | Telebirr B2B letters print only the beneficiary's short code, never the registered name, which is not required; same in all four templates; short code mandatory, non-empty, no whitespace, no other restriction | §3, §10 |
| T5 | ~~Clean-start prerequisite: `abig_treasury` cleaned and reconciled before implementation, evidenced by a Finance-approved reconciliation report~~ **Revised 2026-11-22 by the user:** (1) authorized reset of the development database `abig_treasury`, executed 2026-11-22 after a verified backup and a passing rehearsal; (2) verified clean testing baseline: no payment request, balance log entry, reservation or legacy obligation, integrity checks zero, structure and migration history unchanged, demo master data retained as test fixtures; (3) ABIG-PMS implementation needs the user's separate authorization (given 2026-11-23 for Phase 1 only); (4) production-readiness requirements separate and unchanged. A legacy obligation discovered or proposed for migration fails the clean-start condition (implementation stops until it is resolved or a separate exception decision is explicitly approved); T1, T1a, C5a and T3c safeguards retained (production target set by M3) | §6a, §15 |
| H1 | Current roles (approved 2026-11-22): `VERIFIER` is an obsolete role name since the 2026-10-27 role refactor; `FINANCE_MANAGER` carries the Verifier function; `OWNER_FM` is a deliberately defined combined role with the combined permissions of `OWNER` and `FINANCE_MANAGER`, including reversal, recovery and template approval; I2 preserved absolutely: a user holding the Authorizer function never approves installment amounts, whatever combined role it holds; separation of duties unchanged | §12b |
| M1 | Emergency request lifecycle (approved 2026-11-22): an `EMERGENCY` request is a separate emergency transaction record, never marked authorized to satisfy normal execution rules; reversing a linked emergency execution restores the linked normal request's remaining amount; reversing an unlinked one changes no normal request's remaining amount; a replacement is a new emergency execution with a new paper-register number, separate execution and audit records and the emergency authorization controls applied again; C5a preserved | §6e |
| M2 | Emergency templates (approved 2026-11-22): R3 Finance approval covers the four normal company templates and every emergency letter template before production; approved emergency templates available as controlled printable offline copies when ABIG-PMS is unavailable; Finance Manager custodian of the paper register; numbers allocated before the letter and never reused; spoiled and voided numbers need supporting evidence; offline templates never generate or allocate numbers | §6e, §10, §15 |
| M3 | Production target (approved 2026-11-22): go-live starts with a fresh, dedicated production database, never a restore or clone of the development database; approved master data (companies, users, roles, bank accounts, suppliers, access grants) provisioned or migrated through a controlled, verified process; no historical payment requests, installments, executions or legacy obligations imported; rehearsal on a production-like fresh database; before go-live production is verified to contain no unresolved legacy obligation, and go-live stops and the legacy safeguards apply if one is found | §6a, §15 |
| X5 | **Finance-approved 2026-11-23, Option A:** full consumed reservation restored; current balance unchanged; shortfall recorded and displayed; submissions blocked on an affected shared account for every company; `LEGACY_NOT_DEBITED` re-authorization blocked; Finance Managers alerted and coordinate; audited. **Unshared accounts included (P1, Finance-approved)** | §6c, §15 E |
| X6 | **Finance-approved 2026-11-23, Option B:** closed request stays closed, restored amount historical and excluded; new request under normal approvals; partial and several replacements allowed within one cumulative cap (P11, P14); ordinary new requests after full recovery or for a confirmed recovered portion, with the recovery-case lock (P14); obligation counted once; no execution until recovery is confirmed or the bank confirms the debit did not occur, except under the three `NOT_RECOVERABLE` conditions (P3); same rules for rejected requests | §6c, §15 E |
| RM | **Finance-approved 2026-11-23:** separate Recovery module linked to the original payment, execution, reversal, debtor company and bank account; Accountants record, Finance Managers manage and confirm; partial recovery reduces the hold proportionally, each recovery and hold adjustment recorded separately; `NOT_RECOVERABLE` hold release only after Finance approval and accounting treatment are completed; cancelled replacement keeps the hold, with the `NOT_RECOVERABLE` exception (P10); reopening preserves originals; recovery reporting; no automatic replacement execution | §6c |
| EM | **Finance-approved 2026-11-23:** emergency replacement through the emergency process: own authorization, new manually allocated number, never reused; relationship between the original emergency payment, reversal and replacement maintained (confirms M1) | §6e |
| DV | **Finance permission 2026-11-23:** implementation and testing of X5/X6 behaviour and the Recovery module in an isolated development/demo environment, urgently; not production approval, and not the user's implementation authorization (T5) | §15 G |
| DM1–DM14 | **Project decisions 2026-11-25, not Finance-approved:** destination model: hold for authorized requests, only the edited request returns, notice of supplier changes, shared account numbers, inactive companies and scheduled requests, U3 apart, shared numbers, defaults, Amharic bank names, who changes a held request and when (register §12b) | §3–§5, §12a |


### 15. Implementation gate and remaining items before production

Every business decision listed in §14 is made, including IC1–IC11, E1, T1–T5, T3a–T3c with its two clarifications, T1a, C5a, H1 and M1–M3. Before any
implementation begins, the T5 gate (G) must be met. What remains before production is listed below by kind: deferred accounting (B), the
one Finance approval blocker (C), clarifications (D), decisions and open points (E) and the mandatory production-release conditions (H). Nothing here is answered by assumption in this specification.

**G. Implementation gate (T5): before any implementation begins** (not a production-release item; GO/NO-GO in `02` §0a)

| Condition | Evidence | Status |
|---|---|---|
| Development database `abig_treasury` reset on the user's explicit authorization | Verified backup and disposable restore, passing rehearsal, execution log; committed 2026-11-22 16:00:02 EAT (`03` §7a) | **Done** |
| Verified clean testing baseline: no payment request, balance log entry, reservation or legacy obligation; integrity checks zero; no orphaned rows; structure and migration history unchanged | Post-reset verification, 2026-11-22 (§6a, `03` §7a) | **Met**; re-verified by the migration pre-check (`03` §7a) |
| ABIG-PMS implementation separately authorized by the user | Finance's permission for isolated development and testing of X5/X6 and the Recovery module is recorded (register §8); the user's own authorization of ABIG-PMS implementation, which T5 requires, is separate | **Given for Phase 1 (2026-11-23) and Phase 2 (2026-11-25) only**, isolated development/test environment; later phases after further review |

If an unresolved legacy obligation is discovered or proposed for migration, the clean-start condition fails and implementation does not
proceed until it is resolved or the user explicitly approves a separate exception-handling decision.

**Urgency (Finance, 2026-11-23).** Finance wants to start using the application as soon as possible. A proposed first usable release, its
dependencies and its blockers are in `02` §1b; Finance approved a phased approach (P13), the composition is the project's recommendation. Urgency removes no control: separation of duties, verification and authorization,
financial-integrity and duplicate-payment protections, immutable audit history, shared-account protections, Finance acceptance and the
production release controls all stay.

**B. Accounting scope of the initial release** (no Finance approval blocker)

| Ref | Approved principle | Initial release |
|---|---|---|
| F1 | `NOT_RECOVERABLE` write-off of the outstanding amount only: Dr Unrecoverable payment loss / Cr Recovery receivable (§6c); **principle Finance-approved 2026-11-23** | **Automated journal feature deferred to the next update**, with the chart-of-accounts codes, mapping, the carrying of the Recovery receivable and the withdrawal of a write-off on reopening (O6). No mapping is invented or hardcoded. Dependencies: `02` §1b |
| F2 | Reopening a fully recovered or cancellation-confirmed outcome: originals preserved, separate auditable correction entries; reopening alone changes no bank balance (§6c); **principle Finance-approved 2026-11-23** | Applies. No journal account or ledger mapping is invented; missing mappings are not a release blocker |

**C. The only remaining Finance approval blocker: sample-letter review and acceptance (R3)**

Status: **pending; no Finance review or acceptance recorded.** One acceptance covers the review items SL1–SL8 of the register (§9). No template is activated,
no production letter and no controlled offline emergency copy is issued before it.

| Ref | Approved | Settled by the sample-letter acceptance | Until then |
|---|---|---|---|
| R1 | One common standardized Amharic wording table for all four templates (**Finance-approved without corrections, 2026-11-23**) | The approved table kept on file and the billion wording (`04` §8 records none); the changed amount wording (†, `04` §8: santim in words, closing `ብቻ` also for whole amounts, `ሺህ`, `ሃያ`; whether `ሀምሳ` changes too) (SL5) | No billion word is invented; the † wording is not Finance-approved |
| R2 | Identical standardized wording for beneficiary bank and branch, and for the Telebirr B2B beneficiary's short code only (T4) (**Finance-approved without corrections, 2026-11-23**) | The exact approved sentences kept on file: this specification does not contain them (SL3, SL4) | Templates cannot be built to unrecorded sentences |
| R3 | Finance approval of every rendered PDF template before production: the four normal company templates and every emergency letter template (M2) (**approved 2026-11-23 subject to sample review**) | Review and acceptance of every normal and emergency sample; the proposed emergency wording and the number of emergency templates; company differences; blank forms and offline-copy controls; printed check (SL1, SL2, SL6–SL8) | Samples stay samples |
| R4 | Short-code rule: required, no whitespace, no length, prefix or numeric-format restriction (**active**) | Only the short-code sentence (SL4); **no external confirmation is needed** | The rule stays in force; any change through a separately reviewed specification change |

**D. Clarifications** (the specification assumes no answer; the affected behaviour is not built until confirmed)

X1 and X2 arise from T1a, X3 and X4 from the original T5. All four are **not applicable to the verified clean-start baseline** of 2026-11-22: the
post-reset verification found no payment request at all, so no legacy obligation exists (§6a). None of them was resolved by a business
decision; they stay recorded here. Each becomes applicable again if a legacy obligation is ever carried into ABIG-PMS (for example a
request authorized in `abig_treasury` before the migration, or a future explicitly authorized legacy exception) and must then be confirmed
before any affected path is built. The T1 and T1a refusals stay specified in every case.

| Ref | Item | Arises from | Why not applicable to the verified baseline |
|---|---|---|---|
| X1 | For an emergency payment linked to a `LEGACY_NOT_DEBITED` obligation, which authorization satisfies "the approved authorization and execution workflow" for its single debit: the emergency authorization itself (O9, IC3) or the T1 re-authorization of the obligation (Verifier, then Authorizer) before the emergency execution is recorded. While applicable, the emergency execution against such an obligation is not recorded and nothing is debited; the registration stands | T1a, T1, O9, IC3 | No legacy request exists, so no obligation can be classified `LEGACY_NOT_DEBITED` |
| X2 | How an emergency payment linked to a legacy request is counted in **payment and expense totals**. T3c keeps it visible in those reports and covers its VAT and withholding by the legacy per-request row; T1a forbids duplicate payment reporting; but whether the payment total is carried by the legacy request's per-request reporting (with the emergency payment shown as a linked execution) or by the emergency transaction is not stated. While applicable, such payments are listed visibly and the report integrity check flags any legacy request whose amount would be counted twice | T1a, T3c | No legacy request exists for an emergency payment to be linked to |
| X3 | **Clean-start cut-off.** A reconciliation report is prepared as at a point in time while `abig_treasury` stays in use; how activity after the report is brought within the baseline was not stated | T5 (original) | No reconciliation report is used: the baseline is the database as verified after the reset. Activity after the reset is re-checked by the migration pre-check (`03` §7a) |
| X4 | **Resolution criteria and requests in process at cut-over.** The data by which an obligation is verified as resolved, and the treatment of AUTHENTICATED requests not yet reconciled and of RESERVED and VERIFIED requests at cut-over, were not stated | T5 (original), D6 | No payment request of any state existed after the reset, so nothing was in process and nothing needs resolution criteria |

**E. X5, X6 and recovery: decided points and open points**

X5 (Option A) and X6 (Option B) are Finance-approved (register; `06` keeps the alternatives put to Finance and records the decision). **Decided
since (Finance-approved, 2026-11-23):** P1 (unshared accounts included), P3 (replacement after `NOT_RECOVERABLE` under three conditions), P10 (hold after a
cancelled replacement), P11 (cumulative cap), P12 (wording changes), P13 (phased release), P14 (recovery, eligibility, lock and remaining obligation; it also settles P2).

**Open points.** They are not Finance approval blockers; nothing is answered by assumption, and the interim behaviour named is the stricter one or today's.
A function whose open point leaves it unusable is not enabled in production until the point is clarified.

| Ref | Open point | Interim behaviour |
|---|---|---|
| P4 | Who gives the "required Finance approval" of the `NOT_RECOVERABLE` conditions (the confirming Finance Manager alone, or a second person), and what evidences **completed accounting treatment** while F1's journal feature is deferred | The P3 and P10 exceptions are specified and tested, but not enabled in production |
| P5 | Whether reopening a completed recovery (U8) re-creates a hold already released | No hold re-created |
| P6 | A request cancelled **after** one of its executions was reversed releases its whole remainder, restored amount included (`CANCEL_RELEASE`). P10 and register §5 item 6 speak of a **replacement** request; whether the original request is meant too | Only the replacement-request case follows register §5 item 6 |
| P7 | Whether the execution condition (X6 item 8) and the cumulative cap also apply to **emergency** replacements | Emergency process as approved; not assumed either way |
| P8 | Whether a Finance Manager may confirm recovery information that the same person recorded | C6 unchanged: one Finance Manager confirms |
| P9 | How the proportional hold reduction is rounded where the hold differs from the reversed amount | `04` §9 states a proposal; equal amounts need no rounding |
| P15 | P12: which roles are "authorized Finance personnel" and the "designated Finance approver"; whether they must be two people; whether a change to the common wording requires every template to be approved again | Two different people; no role granted yet; a template keeps its wording version until it is approved again (Q9) |
| P18 | P14.4: by what facts two requests are recognized as the **same underlying obligation** when the second does not declare it (for example debtor company, payee, invoice) | To be settled before Phase 4a is built; no linked or recovered-portion route is enabled without the lock |
| P19 | Effect of reopening a recovery (U8) after an ordinary request under P14.2 or P14.3 was submitted or paid | The reopening is recorded (U8); no new ordinary or linked request beyond the recalculated amounts |
| P16 | "Finance-approved reconciliation evidence" as a release condition, although T5 (revised 2026-11-22) replaced the reconciliation report by the reset and M3 imports no historical data | Listed as a condition in H; not marked complete |
| P17 | `docs/OPERATIONS.md` requires a written Treasury and Finance sign-off of the policy defaults before go-live; whether that counts as a Finance approval | Kept in H as an existing release check |

**H. Mandatory production-release conditions** (register §9 B). Technical and operational, not Finance approval blockers, and not met by the sample-letter
acceptance. Each is complete only when its evidence is recorded (`05` §15); **none is complete now.**
- Technical testing and test evidence; migration and deployment checks; production-like rehearsal (`02` Phase 8).
- Fresh, dedicated production database and controlled, verified master-data provisioning (below).
- Legacy cleanup/reconciliation prerequisite and documented Finance-approved reconciliation evidence (P16).
- Backup and restore readiness; security, access-control and operational checks; the other checks of `docs/OPERATIONS.md` (P17).
- Operational readiness of the offline emergency procedure; owner approval of the release.

**Production go-live requirements (M3)**
- A fresh, dedicated ABIG-PMS production database, never a restore or clone of the development database.
- Approved master data (companies, users, roles, bank accounts, suppliers, access grants) provisioned or migrated through a controlled,
  verified process. The procedure itself (source of each item, who provisions, who verifies) is not yet defined and must be approved
  before go-live.
- No historical payment requests, installments, executions or legacy obligations imported into the clean-start baseline.
- A rehearsal on a production-like fresh database (`02` Phase 8).
- Before go-live, production verified to contain no unresolved legacy obligation; if one is found, go-live stops and the legacy safeguards
  (T1, T1a, C5a, T3c) apply before proceeding.
- None of this has happened yet.

All other design points are decided: T1–T5, T3a–T3c, T1a, C5a, H1, M1–M3, X5, X6, P1–P3 and P10–P14 (§14, register), except the open points in E. X1–X4
are not applicable to the verified clean-start baseline. A separate exception-handling decision would be needed only if a legacy
obligation is ever carried into ABIG-PMS.

The GO/NO-GO condition is in `02-implementation-plan.md` §0a; readiness by category, and what may start in a controlled development
environment once the gate is met, is set out in `02-implementation-plan.md` §10.
