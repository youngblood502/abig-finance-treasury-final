# ABIG Payments & Letters System
## Consolidated Finance Decision Register

**Date of Finance feedback:** 23 November 2026
**Source:** Finance feedback provided during the project decision review
**Purpose:** the authoritative record of Finance's decisions, conditions and outstanding confirmations, and of the implementation priorities.
**Evidence:** recorded from the feedback given in the review. No signed approval is held; formal signatures and any separate written Finance
sign-off are added here as supporting evidence when available. The name of the approving Finance representative was not supplied.

How the decisions are applied: [01 business requirements](01-business-requirements.md), [02 implementation plan](02-implementation-plan.md),
[03 data migration and compatibility](03-data-migration-and-compatibility.md), [04 accounting and concurrency](04-accounting-and-concurrency.md),
[05 test plan](05-test-plan.md). The alternatives that were put to Finance for X5 and X6: [06 Finance decision note](06-finance-decision-note-x5-x6.md).

### Status labels used in all seven documents

| Label | Meaning |
|---|---|
| **Finance-approved** | An explicit Finance decision recorded in §1–§8 |
| **Project recommendation, pending Finance confirmation** | Proposed by the project, not decided by Finance. There are three in this register: applying the X5 shortfall block to **unshared** accounts (§3), the changed amount wording (§1, R1), and the emergency letter wording (§1, R3). Never described as Finance-approved |
| **Pending condition** | Something still to be completed or confirmed (§9). Open until its evidence exists |
| **Development permission** | Permission to build and test in an isolated development/demo environment (§8). Never production approval |

### 1. Payment-letter decisions

| Ref. | Decision | Recorded outcome |
|---|---|---|
| R1 | Standard Amharic payment-letter wording | **Finance-approved** without corrections. Templates must be easy to customize in the future |
| R2 | Beneficiary bank, branch and Telebirr wording | **Finance-approved** without corrections |
| R3 | Normal and emergency payment-letter templates | **Finance-approved**; Finance reviews sample letters before production use (**pending condition**) |

**R1.** The currently approved wording stays unchanged. Templates are designed so that future wording and layout changes can be made without
rebuilding the application, through controlled template versions; the approval history is preserved and every change is auditable.

**R1, changed amount wording (project note, not a Finance decision).** After Finance's approval, on 23 November 2026, the project user instructed a
different amount wording: santim in words, a closing `ብቻ`, `ሺህ` for 1,000 and `ሃያ` for 20, for example `ሁለት መቶ ሃያ ሁለት ሺህ ሁለት መቶ ሃያ ሁለት ብር
ከሃያ ሁለት ሳንቲም ብቻ`. It is recorded in `04` §8 (marked †), with the previous values, and is **pending Finance confirmation**. Finance's R1 decision
above is unchanged and does not cover it.

**R2.** No additional Telebirr short-code restriction may be invented. The outstanding external confirmation is a separate item (§9, Telebirr).

**R3.** Completing the sample letters, and Finance's review and acceptance of them, is an outstanding production condition. Draft samples were
prepared on 23 November 2026 ([sample-output](sample-output/README.md)). The review has **not**
taken place. The approval of the wording and templates does not remove this condition. The existing emergency paper-register controls are preserved.

**R3, emergency letter wording (project note, not a Finance decision).** Finance's R3 approval recorded no emergency wording. On 23 November 2026 the
project drafted one and the project user approved it: heading `አስቸኳይ የክፍያ ደብዳቤ`; subject `ጉዳዩ፡- አስቸኳይ የገንዘብ ዝውውር እንዲፈጸምልን ስለመጠየቅ፡፡`;
`በአስቸኳይ` before `እንዲገባልን`; otherwise the company's normal letter. It is **pending Finance approval** (M2, R3) and may not be used before it.

### 2. Accounting decisions

| Ref. | Decision | Recorded outcome |
|---|---|---|
| F1 | Unrecoverable payment accounting | **Finance-approved:** Debit Unrecoverable payment loss; Credit Recovery receivable. Finance noted that these cases are rare |
| F2 | Reopening completed recovery | **Finance-approved:** preserve the original recovery records and bank transactions; never delete or overwrite them; record corrections as separate, auditable entries |

The rarity of unrecoverable cases does not remove the need for accounting controls and audit history.

No chart-of-accounts mapping and no additional journal entry may be invented. Any missing detailed accounting mapping requires Finance's
confirmation before production accounting is configured (**pending condition**, §9).

### 3. X5 — Reservation restoration after payment reversal

**Finance-approved: Option A — restore the full reservation consumed by the reversed execution.**

1. Restore the full reservation consumed by the original execution, and only that reservation (C5a is preserved).
2. Do not change the current bank balance merely because a reversal is recorded.
3. Record and display any resulting reservation shortfall.
4. Block new payment submissions against an affected account while its reservation shortfall remains unresolved.
5. For shared accounts, apply the block to every company using the account, including companies that did not initiate the reversed payment.
6. Block `LEGACY_NOT_DEBITED` reauthorization against an affected account while the shortfall remains unresolved.
7. Finance Managers receive shortfall alerts and coordinate resolution.
8. Record the shortfall, the notifications, the resolution and the release of the block in the audit history.

**Scope: shared and unshared accounts.** Finance confirmed the shared-account impact. The project also recommends applying the block to **all**
accounts, unshared accounts included. This broader scope is a **project recommendation, pending Finance confirmation**; it is documented and
may be built as provisional/configurable behaviour, and it must not be described as Finance-approved. Required confirmation: §9, X5 scope
(P1, `01` §15 E). The Finance-approved shared-account behaviour is kept in every case.

**Three different conditions, never shown as one another:** negative available balance; reservation shortfall; current balance below the
minimum buffer.

### 4. X6 — Reversal after a cancelled or rejected request

**Finance-approved: Option B — require a new payment request.**

1. The original cancelled or rejected request remains closed.
2. The original execution and reversal records are preserved.
3. The restored amount is kept as historical information on the original request and excluded from its outstanding-payable totals.
4. A replacement payment requires a new payment request.
5. Every replacement request follows normal verification and authorization.
6. The underlying obligation is counted only once.
7. A replacement is not executed until recovery is confirmed or the bank confirms that the original debit did not occur.

**Partial and multiple replacement requests (Finance-approved)**

- Partial replacement requests are allowed.
- Multiple replacement requests may refer to the same original reversal.
- Cumulative replacement amounts are tracked.
- The combined replacement amount never exceeds the eligible reversed amount or the underlying outstanding obligation.
- Each replacement request follows normal verification and authorization.

### 5. Recovery and reservation-hold rules

**Finance-approved:**

1. A partial recovery reduces the reservation hold proportionally. Each recovery and its corresponding hold adjustment are recorded separately.
2. The unrecovered portion remains protected.
3. When Finance formally classifies the remaining amount as `NOT_RECOVERABLE`, the remaining reservation hold may be released. The required
   Finance approval and accounting treatment must be completed first.
4. A replacement payment may then proceed through a new payment request and normal controls.
5. If a completed recovery is reopened, the original recovery records and bank transactions are preserved and corrections are recorded as
   separate transactions. Original financial records are never deleted or overwritten.
6. If a replacement request is cancelled after reversal, the reservation hold is retained. It is released only when recovery is confirmed or
   the bank confirms that the original debit did not occur.
7. Recovery is a **separate Recovery module**, explicitly requested by Finance.
8. Finance Managers manage recovery cases and approve or confirm the final recovery status.
9. Accountants may record recovery information and supporting documents. They must not approve or confirm the final recovery status.

**The Recovery module must:** link recovery cases to the original payment, execution, reversal, debtor company and relevant bank account; support
full and partial recovery; track evidence and confirmation; support `NOT_RECOVERABLE` classification; track reservation-hold adjustments and
releases; support reopening a completed recovery; preserve immutable financial history and audit records; provide recovery reporting. It must
**not** automatically execute replacement payments: they use the approved payment-request workflow.

### 6. Emergency replacement payments

**Finance-approved:**

- A replacement for a reversed emergency payment follows the separate emergency-payment process.
- It requires its own emergency authorization.
- It receives a new manually allocated paper-register number.
- Original numbers are never reused.
- The relationship between the original emergency payment, the reversal and the replacement is maintained in the audit history.

### 7. Rejected requests after execution

**Finance-approved:** the same reversal and recovery rules apply when a request is rejected after an execution has been recorded.

- Preserve the rejected status, the original execution and the reversal history.
- Record the reversal separately.
- Handle recovery separately, through the Recovery module.
- Apply the same reservation-hold and replacement-payment safeguards.

### 8. Development authorization and urgency

Finance approved immediate development and testing of the provisional X5/X6 behaviour and the Recovery module in an **isolated
development/demo environment**. Finance emphasized that the project is urgent and wants to start using the application as soon as possible.

This is **not production deployment approval**. It is also separate from the user's own authorization of ABIG-PMS implementation, which the T5
gate requires (`02` §0a) and which has not been given.

Delivery prioritizes a safe first usable release, completes Finance's sample-letter review, and retains every required financial,
authorization, audit and release control (`02` §1b).

### 9. Outstanding conditions and confirmations

| Item | Required action | Status |
|---|---|---|
| R3 samples | Complete the normal and emergency sample letters; Finance reviews and accepts them | **Pending.** Drafts prepared 23 November 2026: normal letters for the four companies (bank account, and Telebirr short code) with open wording points; emergency letters of both kinds in the project's proposed wording; blank emergency forms. Controlled offline copies not prepared. **No Finance review or acceptance recorded** |
| R1 amount wording | Finance confirms or rejects the changed amount wording (§1; †, `04` §8), including whole amounts ending in `ብቻ` and the spelling of 50 | **Pending Finance confirmation**; not used in production until confirmed |
| Emergency wording | Finance approves or changes the proposed emergency letter wording and confirms the number of emergency templates (§1; M2) | **Pending Finance approval**; not used before it |
| X5 scope | Finance confirms whether the shortfall block also applies to unshared accounts | **Pending Finance confirmation**; project recommendation: all accounts |
| Accounting mappings | Finance confirms the exact chart-of-accounts mappings and journals not supplied (F1, F2) | **Pending** |
| Telebirr | Ethio Telecom confirms applicable short-code requirements (R4) | **Pending external confirmation**; no restriction invented |
| Production readiness | Testing, Finance acceptance and release checks (`05` §15) | **Pending** |
| Signed evidence | Formal signatures or written Finance sign-off retained as evidence | **Not held** |
| Questions left open by the decisions | §12 | **Pending Finance confirmation** |

### 10. Implementation priorities

1. Reconcile the current application and requirements before changing code.
2. Identify the smallest safe first release that Finance can begin using.
3. Prioritize the normal payment workflow, bank-account controls, approvals, execution records, payment letters and essential reporting.
4. Implement the approved reversal and reservation rules.
5. Build the separate Recovery module and its role permissions.
6. Prepare sample letters for Finance review.
7. Complete end-to-end, authorization, financial-integrity, concurrency and audit testing.
8. Obtain Finance acceptance and complete production-readiness checks.

### 11. Approval-status rules

- A Finance-approved decision must be labelled Finance-approved.
- A project recommendation must not be labelled Finance-approved.
- A condition such as sample-letter review remains open until completed.
- Isolated development permission does not authorize production use.
- No missing accounting, legal or operational detail may be invented.
- All original financial records and audit history must be preserved.

### 12. Questions the decisions leave open (project notes, not Finance decisions)

Found while applying the decisions. None is answered here. Full wording and the interim behaviour: `01` §15 E.

| Ref | Question | Arises from |
|---|---|---|
| P1 | Shortfall block on unshared accounts; whether "account" includes wallets and cash accounts | §3. **Fact for this question:** the current application already refuses new or larger reservations on every account in shortfall, shared or not, of every kind. Confirming the recommendation keeps that control; limiting the block to shared accounts would relax it |
| P2 | Executing a partial replacement after only a partial recovery | §4 items 5–7 and the partial-replacement rules |
| P3 | Executing a replacement after `NOT_RECOVERABLE` | **Conflict:** §5 item 4 ("may then proceed") and §4 item 7 ("not executed until recovery is confirmed or the bank confirms…") |
| P4 | Who gives the "required Finance approval", and what counts as the accounting treatment being completed | §5 item 3, §2 |
| P5 | Whether reopening a completed recovery re-creates a hold already released | §5 items 2 and 5 |
| P6 | Whether the retained hold also covers the **original** request cancelled after a reversal | §5 item 6 names a replacement request |
| P7 | Whether the execution condition and the cumulative limit apply to emergency replacements | §4 item 7 and §6 |
| P8 | Whether a Finance Manager may confirm recovery information that the same person recorded | §5 items 8–9 |
| P9 | Rounding of the proportional hold reduction | §5 item 1 |
| P10 | Whether a hold may be released after `NOT_RECOVERABLE` once a replacement request was cancelled | **Conflict:** §5 item 6 ("only when…") and §5 item 3 |
| P11 | How the "eligible reversed amount" and the "underlying outstanding obligation" of a closed request are calculated | §4, partial replacements |
| P12 | Who approves a later change to the wording table common to all templates, and whether it requires every template to be approved again | §1, R1 |
| P13 | Scope of the first usable release (`02` §1b) | §8, §10 item 2 |
| M2 | Already open before this register and not answered by the R3 approval: the number and final wording of the emergency templates, the evidence for a `VOID` number when no letter was printed, and custody of the offline copies (`01` §6e) | §1, R3 |

### 13. Record history

| Date | Entry |
|---|---|
| 23 November 2026 | First text of the register, from the Finance review |
| 23 November 2026 | Consolidated text. Adds or makes explicit: status labels; R2 and Telebirr kept separate; notifications in the X5 audit record; each recovery and hold adjustment recorded separately (§5 item 1); Finance approval and accounting treatment completed **first** (§5 item 3); a replacement may "proceed" after `NOT_RECOVERABLE` (§5 item 4, previously "be initiated"); the hold after a cancelled replacement released **only** on the two confirmations (§5 item 6); the debtor company and the Recovery module's functions, with reporting; §12 and this history. No decision of the first text was withdrawn |
| 23 November 2026 | Project note added (§1 R1, §9): amount wording changed on the project user's instruction after Finance's R1 approval; pending Finance confirmation. No Finance decision changed |
| 23 November 2026 | Project note added (§1 R3, §9): draft sample letters prepared for Finance's review. The R3 condition stays open; no Finance decision changed |
| 23 November 2026 | Project note added (§1 R3, §9): emergency letter wording drafted by the project and approved by the project user; pending Finance approval. No Finance decision changed |
