# ABIG Payments & Letters System
## Consolidated Finance Decision Register

**Date of Finance feedback:** 23 November 2026 (first set, and the latest decisions received the same day; history in §13)
**Source:** Finance feedback provided during the project decision review
**Purpose:** the authoritative record and **source of truth for decision status**: Finance's decisions, conditions and open points, and the implementation
priorities. Where another document disagrees on a decision's status, this register wins.
**Evidence:** recorded from the feedback given in the review. No signed approval is held; formal signatures and any separate written Finance
sign-off are added here as supporting evidence when available. The name of the approving Finance representative was not supplied.

How the decisions are applied: [01 business requirements](01-business-requirements.md), [02 implementation plan](02-implementation-plan.md),
[03 data migration and compatibility](03-data-migration-and-compatibility.md), [04 accounting and concurrency](04-accounting-and-concurrency.md),
[05 test plan](05-test-plan.md). The alternatives that were put to Finance for X5 and X6: [06 Finance decision note](06-finance-decision-note-x5-x6.md).

### Status labels used in all seven documents

| Label | Meaning |
|---|---|
| **Finance-approved** | An explicit Finance decision recorded in §1–§8 |
| **Project recommendation** | Proposed by the project or instructed by the project user, not decided by Finance: the changed amount wording (§1, R1) and the emergency letter wording (§1, R3), both put to Finance through the sample-letter acceptance; and the composition of the first release (§8). Never described as Finance-approved |
| **Project decision** | Decided by the project user, not by Finance: DM1–DM17 (§12b), on the destination model. Never described as Finance-approved |
| **Deferred feature** | Approved in principle, not part of the initial release: the automated unrecoverable-payment journal (§2, F1) |
| **Outstanding Finance acceptance** | Finance's review and acceptance of the sample letters: **the only remaining Finance approval blocker** (§9) |
| **Mandatory production-release condition** | Technical or operational; not a Finance approval blocker, and just as mandatory (§9). Complete only when its evidence exists |
| **Open point** | A question the decisions leave open (§12). Not a Finance approval blocker; the affected behaviour stays on the stricter interim rule |
| **Superseded** | Kept for history, no longer in force |
| **Development permission** | Permission to build and test in an isolated development/demo environment (§8). Never production approval |

### 1. Payment-letter decisions

| Ref. | Decision | Recorded outcome |
|---|---|---|
| R1 | Standard Amharic payment-letter wording | **Finance-approved** without corrections. Templates must be easy to customize in the future |
| R2 | Beneficiary bank, branch and Telebirr wording | **Finance-approved** without corrections |
| R3 | Normal and emergency payment-letter templates | **Finance-approved**; Finance reviews sample letters before production use (**pending condition**) |

**R1.** The currently approved wording stays unchanged. Templates are designed so that future wording and layout changes can be made without
rebuilding the application, through controlled template versions; the approval history is preserved and every change is auditable.

**Future wording changes (P12, Finance-approved).** Authorized Finance personnel propose a change; a designated Finance approver approves it
before activation. The wording version, proposer, approver, approval record and effective date are retained. Existing letters and historical
records remain unchanged. Details not stated: P15 (§12).

**R1, changed amount wording (project note, not a Finance decision).** After Finance's approval, on 23 November 2026, the project user instructed a
different amount wording: santim in words, a closing `ብቻ`, `ሺህ` for 1,000 and `ሃያ` for 20, for example `ሁለት መቶ ሃያ ሁለት ሺህ ሁለት መቶ ሃያ ሁለት ብር
ከሃያ ሁለት ሳንቲም ብቻ`. It is recorded in `04` §8 (marked †), with the previous values. It is **not Finance-approved**: Finance decides it within the
sample-letter acceptance (§9). Finance's R1 decision above is unchanged and does not cover it.

**R2 and Telebirr short codes (R4).** A Telebirr short code has variable length; depending on Telebirr it may contain 6, 8 or 10 digits. No fixed length,
prefix or other numeric-format rule may be imposed: the rule is non-empty and no whitespace. Letters print the short code only, not the
beneficiary's registered name (T4). **No external confirmation is needed as a first-release condition** (superseded: the pending Ethio Telecom confirmation).

**R3.** Completing the sample letters, and Finance's review and acceptance of them, is an outstanding production condition. Draft samples were
prepared on 23 November 2026 ([sample-output](sample-output/README.md)). The review has **not**
taken place. The approval of the wording and templates does not remove this condition. The existing emergency paper-register controls are preserved.

**R3, emergency letter wording (project note, not a Finance decision).** Finance's R3 approval recorded no emergency wording. On 23 November 2026 the
project drafted one and the project user approved it: heading `አስቸኳይ የክፍያ ደብዳቤ`; subject `ጉዳዩ፡- አስቸኳይ የገንዘብ ዝውውር እንዲፈጸምልን ስለመጠየቅ፡፡`;
`በአስቸኳይ` before `እንዲገባልን`; otherwise the company's normal letter. It is **not Finance-approved** and may not be used before Finance accepts it within
the sample-letter acceptance (M2, R3, §9).

### 2. Accounting decisions

| Ref. | Decision | Recorded outcome |
|---|---|---|
| F1 | Unrecoverable payment accounting | **Finance-approved:** Debit Unrecoverable payment loss; Credit Recovery receivable. Finance noted that these cases are rare |
| F2 | Reopening completed recovery | **Finance-approved:** preserve the original recovery records and bank transactions; never delete or overwrite them; record corrections as separate, auditable entries |

The rarity of unrecoverable cases does not remove the need for accounting controls and audit history.

No chart-of-accounts mapping and no additional journal entry may be invented or hardcoded.

**Initial-release scope.** F1's principle stays approved; the **automated unrecoverable-payment journal feature is deferred to the next update**. Missing
chart-of-accounts mappings are not a separate Finance approval blocker for the initial release. F2's correction and audit-history
principles are preserved. Dependency to keep in view: §4 item 8 and §5 items 3 and 6 require **completed accounting treatment**, which the deferred feature
will not provide; how completion is evidenced meanwhile is P4 (§12; `02` §1b).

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

**Scope (P1, Finance-approved): shared and unshared accounts.** While an unresolved reservation shortfall exists, new payment submissions against the
affected account are blocked, shared or not. This matches the current application, which blocks every account in shortfall. (Superseded: the
earlier status of unshared accounts as a project recommendation.)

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
7. A replacement is not executed until recovery is confirmed or the bank confirms that the original debit did not occur, except under item 8. (P14.2: after
   **full** recovery the linked route is closed and an ordinary new request is used.)
8. **Exception (P3, Finance-approved).** A replacement may proceed without recovery confirmation when all three have happened: the remaining amount has
   been formally classified as `NOT_RECOVERABLE`; the required Finance approval has been obtained; the required accounting treatment has been
   completed. It still needs a new payment request and the normal verification and authorization workflow.

**Partial and multiple replacement requests (Finance-approved)**

- Partial replacement requests are allowed.
- Multiple replacement requests may refer to the same original reversal.
- Cumulative replacement amounts are tracked.
- **Cumulative cap (P11, Finance-approved).** Across all linked replacement requests, the cumulative replacement amount must not exceed the lower of
  (a) the reversed execution amount still eligible after confirmed recoveries and previous allocations, and (b) the remaining outstanding
  underlying obligation. It is one cap across linked requests; it does not reset for each replacement.
  Its terms are fixed by P14 (below).
- Each replacement request follows normal verification and authorization.

**P14 — recovery, replacement eligibility and the recovery-case lock (approved, supplied by the project user 23 November 2026)**

| Ref | Rule |
|---|---|
| P14.1 | The linked-replacement cap is the lower of (A) reversed execution amount − confirmed recoveries − previous replacement allocations and (B) the remaining outstanding underlying obligation (P14.5). Confirmed recoveries reduce the cap and never increase it. A bank-confirmed cancellation where the original debit did not occur is not a recovery |
| P14.2 | **Full recovery:** linked-replacement eligibility becomes zero and the linked route closes. The outstanding obligation may be paid through an ordinary new payment request under normal verification and authorization. It must reference the original request, reversal and recovery case, and must not reuse the original request or reservation |
| P14.3 | **Partial recovery:** a confirmed recovered portion may be paid to the correct beneficiary through a separate ordinary new payment request. The portion is confirmed before the request is submitted; the request references the original request and recovery case; normal verification and authorization apply. The unrecovered portion stays under the linked-replacement controls, cumulative caps and reservation safeguards. A replacement still cannot execute while recovery is pending or only partly recovered |
| P14.4 | **Recovery-case lock:** while recovery is pending or partial, an ordinary request cannot be used to bypass the linked-replacement process for the same underlying obligation. A request relating to an open recovery case references the original request and reversal and is classified under the applicable rule. Ordinary requests are permitted after full recovery (P14.2) and, after partial recovery, only for the confirmed recovered portion (P14.3). The restriction follows the **underlying obligation**, not merely the original request ID. Audit references to the original request, reversal and recovery case are retained. Enforced server-side and at the database transaction boundary, concurrent submissions included |
| P14.5 | **Remaining obligation** = original underlying obligation − amounts successfully paid to the correct beneficiary, through original valid payments where applicable, linked replacement requests, ordinary requests for confirmed recovered portions and ordinary requests after full recovery. A reversal or recovery alone does not fulfil the obligation |
| P14.6 | The `NOT_RECOVERABLE` exception (§4 item 8, §5 items 3 and 6) **remains subject to P4** and is not enabled before P4 is resolved |

Superseded: the earlier open readings of P11 and the project user's two partial clarifications, which P14 restates. Details P14 does not state: P18, P19 (§12).

### 5. Recovery and reservation-hold rules

**Finance-approved:**

1. A partial recovery reduces the reservation hold proportionally. Each recovery and its corresponding hold adjustment are recorded separately.
2. The unrecovered portion remains protected.
3. When Finance formally classifies the remaining amount as `NOT_RECOVERABLE`, the remaining reservation hold may be released. The required
   Finance approval and accounting treatment must be completed first.
4. A replacement payment may then proceed through a new payment request and normal controls.
5. If a completed recovery is reopened, the original recovery records and bank transactions are preserved and corrections are recorded as
   separate transactions. Original financial records are never deleted or overwritten.
6. If a replacement request is cancelled after reversal, the reservation hold is retained until recovery is confirmed or the bank confirms that the
   original debit did not occur. **Exception (P10, Finance-approved):** it may be released after formal `NOT_RECOVERABLE` classification, required
   Finance approval and completed accounting treatment. Any later replacement uses a new request and the normal workflow.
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
gate requires (`02` §0a) and which the user gave for **Phase 1** (23 November 2026) and **Phase 2** (25 November 2026) only (§9 C).

**Release approach (P13, Finance-approved): phased.** The composition of each release (`02` §1b) is a project recommendation.

Delivery prioritizes a safe first usable release, completes Finance's sample-letter review, and retains every required financial,
authorization, audit and release control (`02` §1b).

### 9. Remaining Finance approval blocker and production-release conditions

Per the project user's clarification of 23 November 2026, **sample-letter acceptance is the only remaining Finance approval blocker**. Acceptance does not make
the system production-ready and does not authorize a launch.

**A. Finance approval blocker: sample-letter review and acceptance (R3).** Status, 26 November 2026: **Finance approved the sample-letter content and appearance** (reported by the project user; signed evidence not held, §9 C). The application implements the approved wording and layout; each company's template and the common wording version are still approved in the application (§12 P15), which records who approved, when and which version. Out of scope of this release and not covered by the deployment: emergency letters (SL2, SL7). Earlier status: pending. Drafts were prepared on
23 November 2026 ([sample-output](sample-output/README.md)); they stay samples, not issued or approved production letters, until accepted.
One acceptance covers all of these review items, each still open:

| # | Review item |
|---|---|
| SL1 | Normal letter samples of the four companies (bank account) |
| SL2 | Emergency letter samples and the proposed emergency wording (§1); number of emergency templates (M2) |
| SL3 | Bank and branch wording: exact R2 sentences kept on file |
| SL4 | Telebirr short-code wording: exact R2 sentence kept on file; short-code samples, normal and emergency |
| SL5 | Amount in words (†, `04` §8): santim in words, `ብቻ` (also for whole amounts), `ሺህ`, `ሃያ`, spelling of 50; the approved R1 table kept on file; the billion word |
| SL6 | Company-specific letterheads, company names and differences in wording and spelling; whether ASKU's sentence replaces the others; Latin font |
| SL7 | Blank emergency forms and offline-copy controls: custody and withdrawal of copies; evidence for a `VOID` number when no letter was printed (M2) |
| SL8 | Printed sample at 100% scale (R3, D4) |

**B. Mandatory production-release conditions** (not Finance approval blockers). Status of every row: **no completion evidence recorded.**

| Condition | Where |
|---|---|
| Technical testing and test evidence | `05` §15 |
| Fresh, dedicated production database; never a restored development database | M3, `03` §0 |
| Controlled provisioning and verification of approved master data | M3, `03` §0 |
| Migration and deployment checks, including the go-live clean-start pre-check | `03` §7a |
| Production-like rehearsal | `02` Phase 8 |
| Legacy cleanup/reconciliation prerequisite: **the authorized reset** (T5) is the evidence; no historical reconciliation report (P16, decided 26 November 2026) | T5, M3, P16 (§12) |
| Backup and restore readiness | `docs/OPERATIONS.md` |
| Security, access-control and operational checks, including the offline emergency procedure: a **documented manual paper procedure, mandatory** (decided 26 November 2026; emergency letters stay outside the application) | `docs/OPERATIONS.md`, `docs/EMERGENCY-PAPER-PROCEDURE.md`, `05` §15 |
| Other existing release checks: **written Treasury and Finance sign-off of the policy defaults (mandatory, P17)**, independent security review, pilot, named system owner | `docs/OPERATIONS.md`; P17 (§12) |
| Owner approval of the release | `05` §15 |

The clean-start baseline stays as approved (M3): no historical payment request, installment, execution or legacy obligation is imported.

**C. Other status.** Signed evidence of Finance's decisions: **not held**. The user's implementation authorization (T5): **given by the user for Phase 1 (2026-11-23) and Phase 2 (2026-11-25) only, in the isolated development/test environment**; later phases need further review, and production deployment and production database changes are not authorized.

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

### 12. Decision status and open points

P1–P13 were raised by the project while applying the decisions. Full wording and interim behaviour of the open ones: `01` §15 E.

| Ref | Question | Status |
|---|---|---|
| P1 | Shortfall block on unshared accounts | **Decided, Finance-approved: yes** (§3). The decision does not mention account kinds; the current application blocks bank, wallet and cash accounts alike, and that is kept |
| P2 | Executing a partial replacement after only a partial recovery | **Decided: no** (P14.3). The recovered portion is paid through an ordinary new request |
| P3 | Executing a replacement after `NOT_RECOVERABLE` | **Decided, Finance-approved: yes**, under three conditions (§4 item 8) |
| P4 | Who gives the required Finance approval, and what evidences completed accounting treatment while the F1 journal feature is deferred | **Open point.** Interim: the exceptions of §4 item 8 and §5 items 3 and 6 are specified, but not enabled in production **Decided by the project user, 26 November 2026:** deferred to the phase that implements it (Phase 4a, recovery). The `NOT_RECOVERABLE` exceptions stay disabled until P4 is resolved. |
| P5 | Whether reopening a completed recovery re-creates a hold already released | **Open point.** Interim: no **Decided by the project user, 26 November 2026:** deferred to the phase that implements it (Phase 4a, recovery). The `NOT_RECOVERABLE` exceptions stay disabled until P4 is resolved. |
| P6 | Whether the retained hold also covers the **original** request cancelled after a reversal | **Open point.** P10 speaks of a replacement request **Decided by the project user, 26 November 2026:** deferred to the phase that implements it (Phase 4a, recovery). The `NOT_RECOVERABLE` exceptions stay disabled until P4 is resolved. |
| P7 | Whether the execution condition and the cap apply to emergency replacements | **Open point.** Emergency process as approved **Decided by the project user, 26 November 2026:** deferred to the phase that implements it (Phase 4a, recovery). The `NOT_RECOVERABLE` exceptions stay disabled until P4 is resolved. |
| P8 | Whether a Finance Manager may confirm recovery information that the same person recorded | **Open point.** C6 unchanged **Decided by the project user, 26 November 2026:** deferred to the phase that implements it (Phase 4a, recovery). The `NOT_RECOVERABLE` exceptions stay disabled until P4 is resolved. |
| P9 | Rounding of the proportional hold reduction | **Open point.** `04` §9 proposal **Decided by the project user, 26 November 2026:** deferred to the phase that implements it (Phase 4a, recovery). The `NOT_RECOVERABLE` exceptions stay disabled until P4 is resolved. |
| P10 | Hold after a cancelled replacement and `NOT_RECOVERABLE` | **Decided, Finance-approved** (§5 item 6) |
| P11 | Cumulative replacement cap | **Decided, Finance-approved** (§4); terms fixed by P14 |
| P12 | Later changes to the common wording | **Decided, Finance-approved** (§1); details: P15 |
| P13 | Release approach | **Decided, Finance-approved: phased** (§8) |
| P14 | Reading of P11; paying again after recovery; bypass; remaining obligation | **Decided** (P14.1–P14.5, §4). P14.6 keeps the `NOT_RECOVERABLE` exception subject to P4 |
| P15 | P12: which roles are "authorized Finance personnel" and the "designated Finance approver"; whether they must be two people; whether a change to the common wording requires every template to be approved again | **Open point.** Interim: two different people; no role granted; a template keeps its wording version until approved again (Q9) **Decided by the project user, 26 November 2026:** the common wording is proposed and approved by **Finance Managers or a System Administrator**, and the approver is always a **different person** from the proposer; approver, time and version are audited. A template keeps its wording version until it is approved again. Implemented: permissions `letter_wording:propose` / `:approve` granted to the Finance Manager role; the System Administrator may act; `letter_wording_approve` refuses the proposer. **Confirmed 26 November 2026:** **all Finance Managers** may propose and approve; no narrower designation. |
| P16 | "Finance-approved reconciliation evidence" as a release condition, although T5 (revised 2026-11-22) replaced the reconciliation report by the authorized reset and M3 imports no historical data | **Open point (contradiction to clarify).** Listed as a release condition; not marked complete **Decided by the project user, 26 November 2026:** release evidence follows T5: the **authorized reset** is the reconciliation-related release evidence; no historical reconciliation report is required, consistent with M3 importing no historical data (§9 B). |
| P17 | `docs/OPERATIONS.md` requires Treasury and Finance to sign off the policy defaults in writing before go-live, which is a further Finance sign-off | **Open point.** Kept as an existing release check; whether it counts as a Finance approval is not stated **Decided by the project user, 26 November 2026:** the written sign-off of the policy defaults by Treasury and Finance **remains a mandatory go-live condition** (§9 B). |
| P18 | P14.4: by what facts two requests are recognized as the **same underlying obligation** when the second does not declare it (for example debtor company, payee, invoice) | **Open point.** To be settled before Phase 4a is built; no linked or recovered-portion route is enabled without the lock **Decided by the project user, 26 November 2026:** deferred to Phase 4a. Linked and recovered-portion routes stay disabled until P18 is resolved. |
| P19 | Effect of reopening a recovery (U8) after an ordinary request under P14.2 or P14.3 was submitted or paid | **Open point.** Interim: the reopening is recorded (U8); no new ordinary or linked request is accepted beyond the recalculated amounts **Decided by the project user, 26 November 2026:** deferred to Phase 4a. Linked and recovered-portion routes stay disabled until P18 is resolved. |
| P20 | CA3 with CA6: repairing a deactivated company that lost a required person while deactivated | **Decided, Finance-approved** (§12a): it takes people and role corrections and stays deactivated |
| P21 | CA4 item 6: urgent deactivation of a person an active company depends on | **Decided, Finance-approved** (§12a): allowed, and the companies that depend on them are deactivated with them |
| P22 | CA1: who the "appropriate finance users" are | **Decided, Finance-approved** (§12a): the creator, the company's Verifiers and its Finance Managers |
| M2 | Number and wording of emergency templates, `VOID` evidence, custody of offline copies | Within the sample-letter acceptance (§9, SL2, SL7) |

### 12a. Company activation (ABIG-PMS Phase 1)

**Decisions of 24 November 2026, after the independent code review. Supplied by the project user as reviewed and approved by Finance;** no signed approval is
held. CA6 and CA7 are the project user's answers of the same day to two questions the first five left open.

| Ref | Decision |
|---|---|
| CA1 | Scheduled requests of a deactivated company stay Scheduled: not submitted, reserved, executed or cancelled; date, details and history kept; the reason recorded; the appropriate finance users told without repetition; after reactivation they may go on through the normal controls, none of which is bypassed |
| CA2 | Company details and activation status are separate. Editing details never changes the status; status changes are explicit actions; enforced by the server and the database; a stale form never overrules a newer decision |
| CA3 | A company in setup takes people and role corrections. A deliberately deactivated company takes no new membership or role assignment; existing ones stay. Enforced by the screen, the server and the database. **Superseded in part by P20** (the second sentence) |
| CA4 | Activation and setup changes cannot race. An active company keeps an active qualifying account of its own, a valid Inputter, Verifier and Authorizer, and three different eligible people. A change that would break this needs the company to be deactivated first; a role may not be disabled if an active company depends on it; changes that keep the setup stay possible. **Deactivating a person: P21** |
| CA5A | Migrations are forward-only, with a documented and rehearsed recovery procedure; no destructive down migration |
| CA5B | `prisma/schema.prisma` agrees with the actual database |
| CA6 | Reactivation requires the full setup, like activation |
| CA7 | A company that was already active without the full setup stays active and is reported; nothing it has may be lost; repairs are always allowed |

| P20 | **Finance-approved.** A deliberately deactivated company may be repaired: authorized administrators add people, replace people and correct roles. Existing assignments stay unless explicitly changed; all changes audited. It stays deactivated throughout and never becomes active by a repair; reactivation is explicit and rechecks the full setup, three different people included; until then submissions and scheduled releases stay blocked |
| P21 | **Finance-approved.** An authorized administrator may deactivate a required person at once. Every active company whose Inputter, Verifier or Authorizer assignment becomes invalid by it is deactivated in the same transaction, all or nothing; unaffected companies are not. Memberships, roles, requests, financial records and history are kept; nothing is cancelled. Both are audited, with the reason where the audit model holds it; administrators and Finance users are told. Reactivation needs the normal setup checks. Not a password or two-step reset; not a policy for switching off roles, whose safeguards stay |
| P22 | **Finance-approved.** A scheduled payment blocked because its company is inactive is told to the request's creator, the company's currently assigned Verifiers, and its Finance Managers where they already have a notification responsibility, chosen when the notice is made, for the company that pays and not the account's owner; with the request, date and reason, saying that nothing was executed; without duplicates |

P20–P22 were approved on 24 November 2026, after CA1–CA7, and are recorded as supplied by the project user. **Details of P21 approved the same day:** requests already
Reserved, Verified or Authorized go on through their usual controls while the company is inactive, and open payments do not stop the automatic deactivation; told are
the active system administrators and the company's active Inputters, Verifiers, Authorizers and Finance Managers, each once; the reason is mandatory, permanent in
the audit history, and visible to system administrators only. P22 has its own, different recipients.

Where they are applied: `01` §12, `02` Phase 1, `03` §8, `04` §11, `05` §11, `docs/RECOVERY.md`.

### 12b. Destination model (ABIG-PMS Phase 2)

**Project decisions of 25 November 2026, answered by the project user one at a time (`docs/PHASE2-HANDOVER.md` §2). Not Finance decisions. Phase 2 was authorized separately, on 25 November 2026, for the isolated development/test environment.**

| Ref | Project decision |
|---|---|
| DM1 | A changed destination on an **authorized** request before Phase 4: today's hold is kept (the request stays authorized, is held, and is verified and authorized again; no balance entry), and covers **all payees**: suppliers, persons and one-time payees. The return to `RESERVED` and IC9 come with Phase 4 |
| DM2 | Only the **edited request** returns to review. Other open requests that point to details no longer current are shown and cannot be executed until someone chooses the current details (which returns that request to review) or the old ones are confirmed by the same verification and authorization |
| DM3 | A changed supplier destination is told to the **Finance Managers of every company linked to the supplier**; no second person; audited; a request shows that the details changed since the last payment |
| DM4 | The **full number of a shared company account** is seen with full access to that account only (`app_account_access` = `FULL`, today's meaning); accounts that are not shared follow Q1. Supplier and person numbers follow Q1 as approved, including its effect that every member of any company can read every supplier's full number. **Narrows Q1** (`01` §3), which the business owner approved |
| DM5 | (a) A destination may be changed while the company is **inactive**; the request waits until someone can verify it again. (b) A **scheduled** request keeps its state and date when its destination changes; it is verified and authorized after it is submitted |
| DM6 | U3 on the **existing** separation-of-duties checks: a separate change with its own review. Phase 2 applies SA and U3 to its new functions only. When that change is made is not decided |
| DM7 | Two payees **may share** a short code or mobile number, with a warning that is recorded in the audit trail and reveals no payee the person may not see. A company's own wallets stay unique |
| DM8 | If the payee has no usable detail of the default kind, **nothing is preselected** |
| DM9 | A bank's Amharic name is entered by **Accountants and administrators**; old and new values audited |
| DM10 | The details of a **held authorized request** (DM1) are changed by an **Accountant**, as `01` §4 says; a Verifier then verifies and an Authorizer authorizes again: three different people |
| DM11 | Until Phase 4 the details of an authorized request may be changed **only if they are unusable** (deactivated, or no longer current), and never once the payment was sent. A wrong number is corrected on the payee first. For one-time payees: design A of `docs/PHASE2-ONE-TIME-PAYEE-DESIGN.md`, approved by the project user on 25 November 2026 (a correction is a new row that replaces the earlier one, which is then no longer current). **After the independent review (25 November 2026):** a payment that was **ever** recorded or ticked as sent never changes its destination before Phase 4, even if that record was a mistake and was removed or undone; it needs the correction or reversal process. **26 November 2026 (decision 1):** a payment matched on a bank statement counts as sent, also if the match is removed later. A database trigger refuses any change of where a sent payment goes and to whom, whatever function or statement makes it |
| DM12 | Whoever **entered** the details a request pays to, or **chose** them for it by any path (an Accountant's change, a reviewer's adjustment), neither verifies nor authorizes that request. Nobody is exempt, administrators included. **After the independent review:** that is everybody who entered any row of a one-time payee's chain, everybody who ever chose the details the request names, and whoever last set the payee, method or kind of the recurring payment it comes from. **26 November 2026, after the second independent review:** a one-time payee's chain includes the entries a draft was edited from; everybody who **ever** set the recurring payment's present destination (an unchangeable history, not only the last); whoever **reactivated** the details it pays (decision 4); and a reviewer who moved a cheque or cash payment to another payee (decision 5). Accepted limitation (decision 3): the same number entered again by someone else, as new details, is a different entry and does not bar the first person |
| DM13 | **Release gate.** The release stops if payment details that are `PENDING` or `REJECTED` would become current. They are verified, or replaced by verified ones, in the earlier application first. Nothing is activated automatically and no status control is weakened. **26 November 2026:** the database itself refuses current details that are `PENDING` or `REJECTED` (a constraint), the tables are locked from the gate to the end, and the five destination migrations are applied in one transaction, all or none |
| DM14 | A payment that is held, or whose details are outdated or deactivated, **does not start ticked** in a balance check (a tick would lock its destination by DM11). A person may still tick it. **26 November 2026 (decision 2):** ticking such a payment requires a reason, which is audited; a balance check made from a page opened before a payment changed is refused; the voucher says when a payment was ticked or recorded while held, outdated or deactivated |
| DM15 | (decision 6, 26 November 2026) **Confirmed:** the full numbers of suppliers stay visible to every member of any company (Q1 as approved, DM4); reading them is not logged |
| DM17 | (26 November 2026) **Bank transfer letters on a shared account:** anyone whose company has an active access grant to the source account (FULL, USE or TICK) may generate the letter and read it in full, including the source account's full number. Letter-specific; DM4 is unchanged elsewhere. Reading is limited to the paying company and the issuing (owner) company; the System Administrator keeps its existing access. The owner remains the issuer (letterhead, details, numbering); no on-behalf-of text |
| DM16 | (decision 7, 26 November 2026) The numbers of a **shared company wallet** (Telebirr mobile and short code) are shown only with full access to that account; others see the last digits |

**Open points of these decisions** (project, not Finance): none of DM1–DM17. **Decided 26 November 2026:** DM6/U3: the System Administrator's behaviour in the existing workflows stays as it is; the two-person rule for approving the common wording also binds System Administrators; any broader U3 change is a separate, separately reviewed change. R1 (`docs/PHASE1-CLOSURE-REPORT.md`): accepted: a System Administrator cannot verify or authorize requests of an inactive company; its members can. R5: the last active System Administrator can be neither deactivated nor stripped of administrator rights, enforced in the database under a transaction lock (migration `20261126000100_last_system_admin`).

**Deployment scope, decided 26 November 2026 (Option A):** the release covers the current workflow, scheduling and bank transfer letters, **without payment execution**. Transfers are made at the bank, outside the application. Generating or downloading a letter never marks a payment sent, executed or paid; a letter is not proof of payment; no status, screen, report or notification says that a transfer happened because a letter was issued. Phase 4 (installment execution), 4a, 6a, 7 and batch letters are not part of it.

Where they are applied: `01` §3–§5, §12a, §14; `02` §1a, Phase 2; `03` §3, §4, §12; `04` §6; `05` §2, §3, §11a, §12.

### 13. Record history

| Date | Entry |
|---|---|
| 23 November 2026 | First text of the register, from the Finance review |
| 23 November 2026 | Consolidated text. Adds or makes explicit: status labels; R2 and Telebirr kept separate; notifications in the X5 audit record; each recovery and hold adjustment recorded separately (§5 item 1); Finance approval and accounting treatment completed **first** (§5 item 3); a replacement may "proceed" after `NOT_RECOVERABLE` (§5 item 4, previously "be initiated"); the hold after a cancelled replacement released **only** on the two confirmations (§5 item 6); the debtor company and the Recovery module's functions, with reporting; §12 and this history. No decision of the first text was withdrawn |
| 23 November 2026 | Project note added (§1 R1, §9): amount wording changed on the project user's instruction after Finance's R1 approval; pending Finance confirmation. No Finance decision changed |
| 23 November 2026 | Project note added (§1 R3, §9): draft sample letters prepared for Finance's review. The R3 condition stays open; no Finance decision changed |
| 23 November 2026 | Project note added (§1 R3, §9): emergency letter wording drafted by the project and approved by the project user; pending Finance approval. No Finance decision changed |
| 23 November 2026 | Latest Finance decisions applied: P1, P3, P10, P11, P12, P13 decided; F1 journal feature deferred; chart mappings and Telebirr confirmation no longer first-release conditions; sample-letter acceptance the only remaining Finance approval blocker (user's clarification), with its review items consolidated (§9). Superseded: the earlier pending status of these items, and the "only" in the first wording of §5 item 6. New open points P14–P17 |
| 23 November 2026 | P14 in part: the project user clarified that confirmed recoveries reduce the cumulative replacement cap and do not increase it (§4). Superseded: the other reading. Remaining points of P14 in §12 |
| 23 November 2026 | P14 in part: after full recovery the payment is made again through an ordinary new payment request (project user's answer). Remaining points of P14 in §12 |
| 23 November 2026 | P14 decided in full (P14.1–P14.5; P14.6 keeps P4); P2 decided by P14.3; new open points P18, P19. The user authorized Phase 1 in the isolated development/test environment |
| 24 November 2026 | CA1–CA5 (company activation) supplied after the independent review of Phase 1; CA6 and CA7 answered the same day; new open points P20–P22 (§12, §12a). No other decision changed |
| 24 November 2026 | P20, P21 and P22 decided, Finance-approved, supplied by the project user (§12, §12a). Superseded: the sentence of CA3 that closed a deactivated company to people. No other decision changed |
| 24 November 2026 | Details of P21 approved: continuation of open requests, recipients, mandatory reason visible to system administrators only (§12a). These were the project's readings until then. No other decision changed |
| 25 November 2026 | DM1–DM9 (destination model) decided by the project user (§12b): project decisions, not Finance decisions. DM4 narrows Q1. No Finance decision changed; Phase 2 not authorized |
| 25 November 2026 | DM10 decided by the project user (§12b): an Accountant changes the details of a held authorized request. No Finance decision changed |
| 25 November 2026 | DM11 decided by the project user (§12b): those details may be changed only if they are unusable. No Finance decision changed |
| 25 November 2026 | The user authorized Phase 2 in the isolated development/test environment, approved design A for one-time payees, and decided DM12 during the build (§12b). No Finance decision changed |
| 25 November 2026 | After the independent review the project user decided the stricter DM11, DM13 (release gate) and DM14 (§12b). No Finance decision changed |
| 26 November 2026 | After the second independent review the project user decided eight corrections (§12b: DM11–DM16). Project decisions, not Finance decisions. No Finance decision changed; Phase 2 not approved |
| 26 November 2026 | Decided by the project user: P4–P9, P18, P19 deferred to their phases (exceptions and linked routes stay disabled); P16 aligned with T5 and M3 (authorized reset as evidence); P17 kept as a mandatory go-live condition; P15 settled (Finance Managers or a System Administrator, two different people); R1 accepted; R5 implemented; U3 unchanged for existing workflows; deployment scope Option A. Finance approved the sample-letter content and appearance (as reported; signed evidence not held). DM17 (§12b). `01` §11 corrected: Ethiopian year 2020 begins on 12 September 2027 |
| 26 November 2026 | Decided by the project user: letters set Latin letters, digits and punctuation in the Latin subset of Noto Serif Ethiopic (OFL, embedded) instead of the samples' Times New Roman (SL6, Latin font) |
| 26 November 2026 | Decided by the project user: a documented **manual paper emergency procedure is mandatory** for this release (`docs/EMERGENCY-PAPER-PROCEDURE.md`); emergency letters stay outside the application; the safeguard is not waived. All Finance Managers may propose and approve the common wording (two different people; proposer, approver, time and version audited). Noto Latin accepted for this release |
