# Deliverable 6: Finance decision note — X5 and X6

## 1. Document purpose and status

Status: **decided by Finance on 23 November 2026: X5-A and X6-B** (recorded in §8; authoritative record: [07, the decision
register](07-finance-decision-register.md), "the register"). This note put two open business questions to Finance:

- **X5:** whether a reversal restores the reservation its execution consumed when that would make the account's available balance
  negative or its reservations exceed its current balance (terms defined in §2).
- **X6:** what a reversal restores when the payment request has since been cancelled or rejected.

**How to read it.** §3–§6 keep the questions and alternatives as they were put to Finance, so that the decision can be read against what was
asked; they describe the position **before** the decision, and the options not selected are not rules. What Finance decided is in §8. Where
this note and the register differ, the register wins. Applied in `01` §6c, `02` Phases 4, 4a, 6a and 7, `03` §9, `04` §5 and §9, `05` §6d.

**Status of each part:**

| Part | Status |
|---|---|
| X5 Option A, for shared and unshared accounts (P1); X6 Option B, with P3, P10 and P11; partial and multiple replacements; recovery and hold rules; Recovery module; emergency replacement; rejected requests | **Finance-approved** |
| Open points the decisions leave (P4–P9, P18, P19) | **Open points**, not Finance approval blockers; interim behaviour in `01` §15 E |
| Development and testing of X5/X6 and the Recovery module | Permitted by Finance in an isolated development/demo environment; **not production approval** |

The facts below come from the specification documents. Where this note draws a consequence that the documents do not state in so many
words, it says so.

## 2. Background and relevant approved rules

**How reservations and balances work (`04` §1, §6).**
- Every bank, wallet or cash account carries a **current balance** (the money ABIG records as being in the account), a **reserved balance**
  (money earmarked for approved payments not yet made) and a **minimum buffer**.
- **Available balance = current balance − reserved balance − minimum buffer** (`04` header).
- Submitting a payment request reserves its Net Payment on the source account. Authorization moves no money. Each installment execution
  reduces both the current and the reserved balance by its amount (`04` §1, Example A).
- The reserved balance always equals the reservations of reserved and verified requests plus the remaining amounts of authorized requests
  (`04` §6 invariant; an `EMERGENCY` request holds no reservation of its own, M1).
- New submissions that reserve funds are refused when the account's available balance is insufficient (`01` §6c, X5 implications).

**Balance terms used in this note.** Because the minimum buffer is already deducted in the formula above, this note uses these terms and
no others:
- **Available balance negative** (below zero): current balance − reserved balance < minimum buffer. The unreserved money in the account no
  longer covers the minimum buffer.
- **Reservations exceed the current balance:** reserved balance > current balance (equivalently, available balance < −minimum buffer). The
  application already records this as the account's **shortfall**, `shortfall_amount = reserved balance − current balance` when positive
  (integrity check in `ops/verify-integrity.sql`; the specification refers to it as a "shortfall" in `01` §6c).
  **Correction (23 November 2026):** this note did not say that the application **already** refuses every new or larger reservation on any
  account in shortfall, bank, wallet or cash, shared or unshared, and alerts the Finance Managers of every company with access. Finance has
  since decided that the block covers unshared accounts too (P1), which keeps that control.
- **Current balance below the minimum buffer:** current balance < minimum buffer, regardless of reservations.

A reversal never changes the current balance (C5); it changes only the reserved balance. So a reversal can make the available balance
negative or make reservations exceed the current balance, but it cannot by itself move the current balance below the minimum buffer.
"Current balance at or above the minimum buffer" and "available balance at or above zero" are **not** equivalent conditions: they coincide
only when the reserved balance is zero.

**What a reversal does today, as approved (`01` §6c; `04` §9).**
- A reversal is an **internal correction**. It never deletes or edits the original execution, its ledger rows or its letter (N3, C3, C4).
- It restores the reversed amount to the request's **remaining amount** and planning capacity (C5, O1).
- It does **not** put money back in the account: the current balance is unchanged, and the amount becomes an **outstanding recovery**
  until a confirmed recovery or cancellation record exists (C5, C6).
- **C5a (approved):** a reversal restores **only the reservation the original execution consumed**. If the execution consumed none (a
  `legacy_prepaid` execution, or an emergency execution with no linked request), the reversal creates none.
- For a linked emergency execution, the remaining amount and the consumed reservation are restored on the **linked normal request** (M1).

So after a reversal the reservation comes back but the money does not. Available balance therefore falls by the reversed amount until a
recovery is confirmed (`04` §9). This is the root of X5.

**Shared accounts (`01` §9; `04` §7).** An account has one legal owner company; other companies may use it under `USE` access. All
companies' reservations on the account reduce the same available balance. Cash is reported once, under the owner.

**Cancelled and rejected requests.**
- Cancelling an authorized request with a remainder releases the remainder's reservation (`CANCEL_RELEASE`); executed installments stay
  untouched (`02` Phase 4; `04` Example B).
- No installment can be planned on a REJECTED or CANCELLED request (`02` Phase 4, `plan_installment`), and drafts of such requests are
  never activated (`01` §6d, IC8). Under the current specification, a replacement installment (O3) therefore cannot be created on a
  cancelled or rejected request.
- **Cancelled after execution — documented.** An authorized request with executed installments can be cancelled: its remainder's
  reservation is released and the executed installments stay (`02` Phase 4; `04` Example B). A reversal of one of those executions is
  therefore a documented case for X6.
- **Rejected after execution — inferred, requires confirmation.** No document describes rejecting a request that already has an
  execution. Two scenarios follow only from combining documented rules, and are listed here as inferences for Finance to confirm, not as
  established workflow paths:
  - *Documented:* an emergency payment may be linked to a RESERVED or VERIFIED request; its execution counts against that request, whose
    own workflow continues (IC3; `02` Phase 6a; `05` §6c "Linked requests"). *Inferred:* that workflow could end in a rejection while the
    linked emergency execution stands. The specification neither allows nor forbids this, and does not state what a rejection then does to
    the reservation.
  - *Documented:* a destination change returns an authorized request with executed installments to verification (`RESERVED`), leaving the
    executed installments unchanged (IC9; `02` Phase 2; `05` §6). *Inferred:* the re-verification could end in a rejection with those
    executions in place. The specification does not state whether such a rejection is permitted.
  - **Decided (register §7, Finance-approved):** when a request is rejected after an execution has been recorded, the same reversal and
    recovery rules apply.

**Status when the questions were asked.** Both were open and blocked the affected behaviour and production release. Since 23 November 2026 they
are decided; what still blocks production release is listed in `02` §10 and `05` §15.

## 3. X5 — decision question

> **When an execution is reversed, should the system restore the reservation consumed by the original execution even if, after the
> restoration, the account's available balance would be negative (unreserved money below the minimum buffer), or its reservations would
> exceed its current balance (a shortfall)?**

(The specification's wording "available balance below its buffer or below zero" in `01` §6c and §15 E, `02` Phase 4 and `04` §9 refers to
these same situations; this note uses the terms defined in §2.)

What the question does **not** affect:
- It never concerns an execution that consumed no reservation: under C5a, such a reversal creates no reservation in any option.
- It does not change the remaining-amount restoration (C5), the outstanding recovery (C6), or the current balance (unchanged by every
  reversal).

**Restoring a reservation is not restoring money.** A reservation only earmarks part of the recorded balance for a future payment. Restoring
it after a reversal does not credit the account; the money that left stays gone until a recovery is confirmed. The question is only how much
of the account's recorded balance is earmarked again for the reversed request's replacement payment.

**Effect on the account owner.** The owner's available balance drops by the restored reservation. With current funds already committed, the
available balance can become negative, and the reservations can exceed the current balance, in which case the shortfall is shown on the
account (`01` §6c). The current balance itself does not change.

**Effect on other companies sharing the account.** Their existing reservations are not reduced by any option in this note, but they share
the same available balance. While it is insufficient, their new submissions on that account are refused (`01` §6c). One company's
reversal can therefore block another company's new payments on a shared account.

**Effect on existing reservations and on later decisions.** Existing reservations stay as they are. Every check or screen that relies on
available balance (submission checks, the account's available and shortfall figures on the dashboard) reflects the restored reservation.
Whether any other forecasting or recommendation report uses available balance is not stated in the specification.

**Concurrency.** A reversal and concurrent submissions or executions on the same account serialize on the account row (`04` §5); whichever
commits after the reversal sees the reduced available balance. Any option that depends on "available funds at the moment of reversal"
gives a result that depends on that commit order.

## 4. X5 — alternatives and consequences

The options were presented neutrally. **Finance selected X5-A** (§8). In every option, C5a holds (no reservation is created that was never consumed), the
original execution and the reversal stay immutable, and the outstanding recovery is tracked as approved.

### X5-A. Restore the consumed reservation in full, whatever the resulting available balance, and record the shortfall — **selected, Finance-approved**

- **Accounting:** reserved balance + the consumed amount; current balance unchanged; outstanding recovery = the reversed amount. No new
  ledger or accounting event beyond the approved `REVERSAL` entry. The available balance may become negative and the reservations may
  exceed the current balance (a recorded shortfall).
- **Reservation:** the remaining amount of the request is fully reserved again, so the reserved-balance invariant (`04` §6) holds without
  change, and a replacement installment needs no new reservation.
- **Shared accounts:** a shortfall caused by one company's reversal blocks new submissions by every company using the account until funds
  are restored (recovery, deposit or release of other reservations).
- **Operational:** reversals are never refused for lack of funds, so corrections are never delayed. How a
  shortfall is monitored and resolved was open when asked; decided: block while unresolved, Finance Managers alerted and coordinating,
  audit history (register §3).

### X5-B. Restore the reservation only to the extent available funds permit, and handle the rest through an explicitly defined process (not selected)

- **Accounting:** reserved balance + only the part that fits within a limit Finance would choose; current balance unchanged; outstanding
  recovery = the full reversed amount. The candidate limits, stated with the terms in §2, are:
  - **Limit B1 — available balance stays at or above zero:** restore at most the amount that keeps current balance − reserved balance ≥
    minimum buffer, so the unreserved money still covers the buffer.
  - **Limit B2 — reservations stay within the current balance:** restore at most the amount that keeps reserved balance ≤ current balance
    (available balance ≥ −minimum buffer), so the buffer may be used but no shortfall arises.
  A limit of "current balance at or above the minimum buffer" would not work as a restriction on a reversal: a reversal does not change the
  current balance, so that condition is either already met or already broken before the reversal. It is also not equivalent to limit B1
  except when the reserved balance is zero.
- **Reservation:** part of the request's remaining amount would be **unreserved**. The specification has no such state today, so Finance
  would need to define, at least:
  - how the unreserved part is recorded and shown on the request;
  - when and how it is reserved later (for example when funds become available, or when a replacement installment is planned), and who
    acts;
  - what happens if it can never be reserved.
  The reserved-balance invariant and its integrity check (`02` Phase 4; `04` §6) would have to change to allow this.
- **Shared accounts:** other companies' new submissions are not blocked by the reversal itself. Instead, the reversed request's
  replacement payment may have to wait for funds.
- **Operational and concurrency:** the amount restored depends on the available balance at the exact moment of the reversal, so two
  reversals or a reversal and a submission racing on the same account can produce different splits depending on commit order. This would
  need to be accepted or controlled.

### X5-C. Another approach proposed and approved by Finance (not selected)

Finance may define a different rule. Two possibilities a Finance proposal would need to address explicitly, offered only as examples and
not as recommendations:
- **Refusing or deferring the reversal until funds are available.** This would delay corrections. C4 allows a reversal after bank
  processing and after the week is locked, so Finance would need to consider whether a funds condition is consistent with that rule.
- **A different threshold** than B1 or B2 (for example a stated percentage of the minimum buffer), combined with A or B.

Any Finance alternative must state its accounting, reservation, shared-account and concurrency effects as A and B do above.

## 5. X6 — decision question

> **What should happen when an execution is reversed after its payment request (or, for a linked emergency execution, the linked normal
> request) has been cancelled or rejected?**

Finance was asked to decide (answers in §8):
1. Whether the request's **remaining amount** is restored by the reversal (C5 says a reversal restores it; C5 does not address closed
   requests).
2. Whether any **reservation** is restored (C5a would allow at most the consumed amount; but cancellation already released the request's
   reserved remainder, so a restored reservation would be held for a request that can no longer be executed).
3. Whether the restored amount stays associated with the cancelled or rejected request.
4. Whether a **new payment request** is required before the payment can be made again.
5. Whether **additional authorization** is required.
6. How any restored amount on the closed request is **reported**: as historical information only, excluded from outstanding-payable totals,
   or as part of outstanding-obligation reporting, so that the same underlying obligation is never counted twice.

This applies to the documented cancellation case and, as Finance decided (register §7), to requests rejected after an execution.

Points the specification already fixes:
- Restoring an amount must **not** reopen the cancelled or rejected request or silently change its state. No document provides a path that
  reopens such a request, and none may be assumed.
- Under the current specification no replacement installment can be planned on a cancelled or rejected request (`02` Phase 4).
- The outstanding recovery (C6) exists in every case: the money still left the account and must be recovered or written off.

Consequences this note draws (not stated in the documents in these words):
- Restoring a reservation on a cancelled or rejected request would keep funds earmarked for a payment that cannot be executed, reducing
  available balance (with the X5 effects on shared accounts) with nothing to release it.
- Restoring a remaining amount on a closed request leaves an amount shown as payable that no workflow can pay.

## 6. X6 — alternatives and consequences

**Finance selected X6-B** (§8). In every option, the original request, its execution and the reversal stay immutable and linked; the request is not
reopened; the outstanding recovery is tracked (C6).

### X6-A. Restore the remaining amount on the original request, keep the request cancelled or rejected, and prevent further execution (not selected)

- **Request and traceability:** the request stays closed; its remaining amount rises by the reversed amount as a record of what was not
  effectively paid. Execution, reversal and recovery stay linked to it.
- **Reservation:** Finance would need to decide whether the consumed reservation is restored. If it is, it would sit on a closed request
  with no way to be consumed or released, so a release step would also need defining; if it is not, the reserved-balance invariant already
  excludes closed requests and stays consistent.
- **Paying again:** not possible on this request. Whether and how the payment can be made again would remain open unless combined with B.
- **Reporting:** Finance would need to decide whether this restored amount is historical information only (excluded from
  outstanding-payable totals) or part of outstanding-obligation reporting (question 6 in §5). This note does not decide it.
- **Operational:** the request shows a remaining amount that nobody can pay, which may need explicit labelling to avoid confusion.

### X6-B. Restore the amount, but require a new payment request and the normal approval workflow for any replacement payment — **selected, Finance-approved**

The sub-questions below were open when asked; §8 gives Finance's answers.

- **Request and traceability:** the original request stays closed and unchanged in state. Any replacement payment is a **new** request that
  is submitted, verified, authorized and approved under the normal workflow (O4, I2), reserving funds on its own submission. A link from the
  new request to the original request and the reversal would be needed for traceability; the specification has no such link today, so it
  would have to be designed.
- **Reservation:** the new request reserves its own Net Payment on submission; whether the reversal itself restores any reservation on the
  closed request is the same sub-question as in A.
- **Authorization:** full normal authorization applies to the replacement; no approval is inherited from the closed request.
- **Reporting of the restored amount on the old request:** Finance must decide whether it is
  - **historical information only**, excluded from outstanding-payable and outstanding-obligation totals, with the new request carrying
    the payable amount; or
  - **still included in outstanding-obligation reporting**, in which case the new request's amount must not be added on top of it.
  Either way, once a new request exists, the old request and the new request relate to **one** underlying obligation, which must be counted
  once in outstanding and obligation reporting. (Actual payment transactions are already counted exactly once under T3; this question is
  about the outstanding amounts, which T3 does not settle.) This note does not decide the accounting or reporting treatment.
- **Operational:** more steps for the Accountant, Verifier and Authorizer, but no change to closed records.

### X6-C. Another approach proposed and approved by Finance (not selected)

Finance may define a different rule, for example a separately authorized and audited way to resume a closed request. Any such approach
would need explicit approval, because no approved rule allows a cancelled or rejected request to be reopened, and it must state its effects
on the remaining amount, the reservation, authorization and traceability as A and B do above.

## 7. Controls that remain mandatory

Under the decisions taken, the following stay in force and may not be weakened:

- **Immutable records:** the original execution, its ledger rows and letter, and the reversal record are never deleted, edited or
  overwritten (N3, C3, C4). No option proposes changing an original financial record.
- **Complete audit history:** every reversal, recovery and any new step records actor, time and reason.
- **C5a:** a reversal never creates a reservation the original execution did not consume.
- **Separation of approval and execution:** installment approval stays separate from request verification, authorization and execution
  (I2, O4), including the H1 rule that no user holding the Authorizer function approves installments.
- **Normal authorization:** no payment is made without the approvals the workflow requires; no approval is inherited by a new or
  replacement payment.
- **Shared-account controls:** ownership, `USE` access and the issuer rules (`01` §9) are unchanged.
- **Concurrency and double-debit protection:** request and account row locks, one execution per installment, and the duplicate-debit
  integrity checks stay as specified (`04` §4, §5).
- **Reversal is not recovery:** an internal reversal never implies that money came back; only confirmed recovery or cancellation records
  change the actual balance (C5, C6).

## 8. Finance decision record

| Field | X5 | X6 |
|---|---|---|
| Decision ID | X5 | X6 |
| Exact question | When an execution is reversed, should the system restore the reservation consumed by the original execution even if, after the restoration, the account's available balance would be negative (unreserved money below the minimum buffer), or its reservations would exceed its current balance (a shortfall)? If restoration is limited (X5-B), which limit applies: B1 (available balance ≥ 0) or B2 (reserved balance ≤ current balance)? | What should happen when an execution is reversed after its payment request (or, for a linked emergency execution, the linked normal request) has been cancelled or rejected: is the remaining amount restored, is any reservation restored, does the amount stay with the closed request, is a new request required, is additional authorization required, and is a restored amount on the closed request reported as historical information only or as part of outstanding-obligation reporting (counted once either way)? Finance is also asked to confirm whether the inferred rejected-request scenarios in §2 can occur. |
| Selected option | **X5-A** (X5-B and its limits B1 and B2 not selected) | **X6-B** |
| Finance's conditions and answers | Register §3: only the consumed reservation (C5a); current balance unchanged; shortfall recorded and displayed; new submissions blocked while unresolved, for every company on a shared account; `LEGACY_NOT_DEBITED` reauthorization blocked; Finance Managers alerted and coordinating; all in the audit history | Register §4–§7: request stays closed; restored amount historical and excluded from outstanding-payable totals; new request with normal verification and authorization; partial and multiple replacements within a tracked limit; obligation counted once; no execution until recovery is confirmed or the bank confirms the debit did not occur; hold reduced proportionally by partial recovery; separate Recovery module; emergency replacements through the emergency process; same rules after a rejection |
| Finance comments and rationale | No rationale recorded for the choice of X5-A. Finance emphasized that the project is urgent (register §8) | No rationale recorded for the choice of X6-B |
| Approving Finance representative | Not supplied | Not supplied |
| Date | Feedback received 23 November 2026 | Feedback received 23 November 2026 |
| Evidence | Recorded from the decision review; signed approval not held | Recorded from the decision review; signed approval not held |
| Status | **Finance-approved** (Option A, shared and unshared accounts, P1; the earlier "pending" status of unshared accounts is superseded) | **Finance-approved** (Option B and its additional rules; since extended by P3, P10 and P11) |
| Later decisions (23 November 2026) | P1: the block applies to unshared accounts too | P3: replacement after `NOT_RECOVERABLE` under three conditions; P10: hold after a cancelled replacement, with the `NOT_RECOVERABLE` exception; P11 and P14: one cumulative cap, which confirmed recoveries reduce; ordinary new requests after full recovery or for a confirmed recovered portion; recovery-case lock; remaining obligation. P2 is settled by P14.3. The earlier conflicts P3 and P10 are resolved |
| Open points | None | P4–P9, P18 and P19 (register §12); the `NOT_RECOVERABLE` exception waits for P4 |

The decisions are incorporated in `01`–`05`. They authorize no production use: the sample-letter acceptance (the only
remaining Finance approval blocker) and every mandatory release condition remain (register §9; `05` §15).
