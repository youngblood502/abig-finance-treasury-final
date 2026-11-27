# ABIG-PMS Phase 2: readiness handover

25 November 2026, after the Phase 1 commit `cdd5147` (branch `treasury-phase1`, not pushed). **Written before Phase 2; it was authorized on 25 November 2026 and is built in the isolated environment** (`PHASE2-CLOSURE-REPORT.md`). This document records the
project user's answers to the questions of section 2, which are in the register as DM1–DM11 (§12b) and are not an authorization of Phase 2. It was prepared by reading the documents and the code; no database was used.

**Phase 1 is not production-ready**; see `PHASE1-CLOSURE-REPORT.md` sections 7 and 8. Open concern carried forward: protection of the **last system administrator** (R5). No policy on removing administrators was changed.

Phase 2 = destination model, identifier visibility, removal of destination maker-checker (`02` Phase 2; `01` §2–§5; `03` §1–§5; `05` §1, §12, §13).

## 1. Approved and available

| Topic | Approved rule | Where |
|---|---|---|
| Routes | Bank → bank account or Telebirr short code, never Telebirr mobile. Wallet → bank account, short code or mobile. Cash and cheque as today, without a destination type. Refused at every layer | `01` §2 |
| Identifiers | Account number, mobile and short code always kept apart. Mobile rule unchanged. Short code: required, no whitespace, no length, prefix or number rule (R4) | `01` §3 |
| Defaults | Suppliers: short code. Persons: mobile (wallet only). One-time payees: required `BUSINESS`/`INDIVIDUAL`; existing ones are never guessed | `01` §3 |
| Visibility | Whoever may see the record sees the full identifier; no extra permission, no reveal audit entry; record access unchanged (narrowed for shared company accounts: Q4); encryption at rest stays | `01` §3, `02` |
| Responsibility | Accountants enter and change destinations and branches; no second-person verification of details; history kept; every change audited with old and new value; no authorization power gained | `01` §4 |
| Review of the request | A destination changed on a request in progress: verified and authorized again; unexecuted installments approved again (IC9) | `01` §4 |
| Banks, branches | Bank and branch names in English and Amharic; Head Office is a default when printed, never stored | `01` §5 |
| Existing data | Backfills and review lists; pending and rejected details may be used and keep their status on view | `03` §1–§5 |
| Administrators | SA, U3 | `01` §12a, `02` §1a |

## 2. Questions raised, and the owner's answers

Found by comparing the specification with the code. Nothing is assumed. All were answered by the project user on 25 November 2026; none is recorded as a Finance decision.
In the register: Q1 and Q1a are DM1, Q2 DM2, Q3 DM3, Q4 DM4, Q5 DM5, Q6 DM6, Q7 DM7, Q8 DM8, Q9 DM9, Q10 DM10, Q11 DM11. During the build: design A for one-time payees, and DM12.
Not decided: when the separate change of Q6 (U3) is made; and R1.

### Question 1 — A changed destination on an AUTHORIZED request before Phase 4
- **What I found.** `02` returns such a request to RESERVED and "keeps the reservation of the remainder". Today authorization already **debits the account** and releases the reservation (`payment_request_funds_guard`); only the Phase 4 ledger moves the debit to execution. Today's code therefore keeps the request AUTHORIZED and holds it (`destination_review`: re-verify, then re-authorize), for suppliers only. `02` retires that in Phase 2.
- **Why it matters.** Returning it in Phase 2 would need a credit back and a second debit: a balance entry no decision describes. IC9 (installment approval) also does not exist before Phase 4.
- **Recommended.** Phase 2: RESERVED and VERIFIED return to RESERVED, reservation kept. AUTHORIZED: keep today's hold, extended to persons and one-time payees. The return to RESERVED, and IC9, with Phase 4.
- **Alternative.** Build Phase 2's AUTHORIZED part together with Phase 4; until then no change of destination on an authorized request.
- **Owner's decision (project user, 25 November 2026): keep today's hold.** Until Phase 4 an AUTHORIZED request whose destination changes stays AUTHORIZED and held until it is verified and authorized again; no balance entry is made. The return to RESERVED and IC9 come with Phase 4. Not recorded as a Finance decision, and no authorization of Phase 2.
- **Question 1a, scope of the hold. Owner's decision (project user, 25 November 2026): all payees.** Today's hold covers suppliers only; it is extended to persons and one-time payees. Not recorded as a Finance decision.
- **Question 10, who changes the details of a held request. Owner's decision (project user, 25 November 2026): an Accountant**, as `01` §4 says; a Verifier and an Authorizer, two other people, then act. Today it is a Finance Manager. Not recorded as a Finance decision.
- **Question 11, when. Owner's decision (project user, 25 November 2026): only if unusable** (deactivated or no longer current), never once sent. A wrong number is corrected on the payee first. One-time payees: the equivalent step is designed and shown before it is built. Not recorded as a Finance decision.

### Question 2 — What counts as changing the destination of a request
- **What I found.** A request points to one version of the payee's details. Changing a supplier's or person's details makes a new version; requests in progress keep the old one. `01` §4 speaks of changing "the destination of a request".
- **Why it matters.** Either every open request of that payee returns to verification when the details change, or only the request someone changes. In the second case a request may be paid to details that are no longer current.
- **Recommended.** Only the request that is changed returns; the others keep what was verified, and those pointing to details that are no longer current are shown and cannot be executed until changed or confirmed.
- **Alternative.** All open requests of the payee take the new details and return to verification.
- **Owner's decision (project user, 25 November 2026): only the edited request** returns to review. Recorded with the rest of the option as it was put to the user: other open requests that point to details no longer current are shown, and cannot be executed until someone chooses the current details (which returns that request to review) or the old ones are confirmed, by the same verification and authorization. Not recorded as a Finance decision.

### Question 3 — Supplier details are shared by companies
- **What I found.** A supplier and its details belong to the whole group (`company_suppliers` only links). With no second person, one Accountant of one company can change the details every other company pays to.
- **Why it matters.** It is the main fraud risk of this phase. The remaining control is the request's Verifier and Authorizer, who see the details of that request only.
- **Recommended.** As approved, without a second person, plus: the change is audited and the Finance Managers of every company linked to the supplier are told; the request shows that its details changed since the last payment.
- **Alternative.** No notice; audit only.
- **Owner's decision (project user, 25 November 2026): tell the Finance Managers** of every company linked to the supplier, of each change; no second person; audited. Recorded with the rest of the option as it was put to the user: a request shows when the details have changed since the last payment. Not recorded as a Finance decision.

### Question 4 — Full numbers and companies with limited access
- **What I found.** Today a company account's full number needs full access to the account, a supplier's needs verify, authorize or supplier rights, a person's needs `payee:view_identity`. The approved rule is "whoever may see the record". For suppliers the record itself is readable by every member of any company (policy `bank_read`, `20261013000000`, unchanged since), so the whole group could read every supplier's full number.
- **Why it matters.** Companies that use a shared account with limited access, and readers of requests, would newly see full numbers of accounts and people. `01` says record access stays; `02` says the reveal functions drop the full-access condition, so limited access counts. That consequence was not put to the owner by name.
- **Recommended.** Keep exactly today's record access, confirm that limited access to a shared account counts, and prove with tests that no record becomes visible.
- **Alternative.** Full numbers only with full access for shared accounts.
- **Owner's decision (project user, 25 November 2026): full access for shared accounts.** The full number of a shared company account stays with those who have full access to it (`app_account_access` = `FULL`: today the owner company's people with certain treasury rights, and administrators); accounts that are not shared follow the approved rule. Suppliers and persons follow the approved rule, with the consequence named to the user: supplier records are readable by every member of any company, so their full numbers become so too. Not recorded as a Finance decision.
- **Effect on the approved documents.** This narrows Q1 (`01` §3, `02`) for shared accounts; both are amended. Q1 was approved by the business owner and is not one of the Finance decisions of the register, so an earlier note here that Finance must be told went too far; whether to tell Finance is the owner's choice.

### Question 5 — Scheduled requests, and requests of an inactive company
- **What I found.** The rule names RESERVED, VERIFIED and AUTHORIZED. A SCHEDULED request is not named, nor whether a destination may be changed while the company is inactive, when nobody may be left to verify it again.
- **Why it matters.** The first decides what is submitted on the day; the second whether P21's "goes on" includes a change that sends the request back.
- **Recommended.** SCHEDULED: the change is allowed and audited, with no return, since it is verified after submission. Inactive company: allowed, because it is a usual control; the request waits until someone can verify it.
- **Alternative.** Refuse changes of destination while the company is inactive.
- **Question 5a, inactive company. Owner's decision (project user, 25 November 2026): allowed.** The destination of an open request may be changed while its company is inactive, as one of the usual controls; the request waits until someone can verify it again, and nothing is paid to details that were not reviewed. Not recorded as a Finance decision.
- **Question 5b, SCHEDULED requests.** Today the creator may edit a scheduled request; nothing is reserved yet. **Owner's decision (project user, 25 November 2026): no return.** The change is allowed and audited, the request stays Scheduled with its date, and it is verified and authorized normally after it is submitted. Not recorded as a Finance decision.

### Question 6 — Administrators and separation of duties (U3, SA)
- **What I found.** U3 exempts an active administrator; the existing checks (creator, verifier, authorizer) do not. `02` §1a says they change, but no phase names it. Administrators also cannot act for an inactive company (R1).
- **Why it matters.** Phase 2 touches the same functions. The exemption removes the three-people rule for administrators, so it should be a deliberate step.
- **Recommended.** A separate, small change with its own review; Phase 2 applies SA and U3 to its new functions only.
- **Alternative.** Change the existing checks within Phase 2.
- **Owner's decision (project user, 25 November 2026): a separate change**, with its own review. Phase 2 applies SA and U3 to its new functions only; the existing checks and R1 stay as they are. Its place in the order is not decided; R1 needs its own decision. Not recorded as a Finance decision.

### Smaller points
- **Question 7, two payees with the same short code or mobile number.** No unique rule exists for suppliers' or persons' details today; only a company's own wallets have one. **Owner's decision (project user, 25 November 2026): allowed, with a warning** that it is already in use, recorded in the audit trail. The warning must not reveal a payee the person may not see. Own wallets stay unique. Not recorded as a Finance decision.
- **Question 8, the default when the payee has no usable detail of the default kind** (for example a supplier with bank details only, or a person paid from a bank). **Owner's decision (project user, 25 November 2026): nothing is preselected**; the creator chooses among what the payee has and the route allows. Not recorded as a Finance decision.
- **Question 9, who enters a bank's Amharic name.** Bank records are shared by all companies. **Owner's decision (project user, 25 November 2026): Accountants too**, with administrators, as `03` says; old and new values audited. Not recorded as a Finance decision.

## 3. Open Finance decisions and their effect

| Ref | Open point | Blocks Phase 2? | Needed before |
|---|---|---|---|
| P4 | Approval and evidence for the `NOT_RECOVERABLE` exceptions | No | Enabling them in production (4a) |
| P5 | Hold after a reopened recovery | No | 4a |
| P6 | Hold for the original request cancelled after a reversal | No | Phase 4/4a |
| P7 | Emergency replacements: condition and cap | No | 6a |
| P8 | Confirming one's own recorded recovery | No | 4a |
| P9 | Rounding of the proportional hold | No | Phase 4/4a |
| P15 | Who proposes and approves common wording | No | Phase 6, later wording |
| P16 | Reconciliation evidence as a release condition | No | Production |
| P17 | Policy-defaults sign-off | No | Production |
| P18 | Recognizing the same obligation | No | **Before 4a is built** |
| P19 | Reopening after an ordinary request | No | 4a |
| R3, SL1–SL8 | Sample-letter acceptance | No (only the printed short-code and branch sentences, SL3, SL4, depend on it) | Production; templates in Phase 6 |
| R5 | Protection of the last administrator | No | Production |

P1–P3, P10–P14 and P20–P22 are decided. None of these Finance points is answered here; each stays blocked until the owner decides.

## 4. Technical prerequisites and dependencies

1. Authorization of Phase 2 by the user; Q1–Q11 are answered (section 2) and written into `01`–`05` and `07` (§12b, DM1–DM11).
2. Phase 1 committed (done) and, before a release, its production prerequisites.
3. Isolated server only. The baseline check of `03` §7a belongs to the day a migration would run on the development or production database, not to this phase's development.
4. A new forward-only migration set after `20261124000200`; M1–M4 are committed and must not be edited. `prisma/schema.prisma` is regenerated and its test must agree.
5. `one_time_payees` is append-only and its rows cannot be updated. The backfill of `telebirr_mobile` and the classification need a design that keeps this (a new row or a side table), not a switched-off trigger.
6. Unique index "one verified supplier detail", the guards that force `verified_by <> created_by`, and three integrity checks are replaced **together** with the new "current row" rule, in one transaction, with the replacement as strict about one current row for each kind.
7. Recurring templates, scheduled release, vouchers, reports and exports read the verified detail today; each must move in the same release. The company activation check does not use payee details.
8. Names differ from the specification: the audit entries are `ACCOUNT_NUMBER_VIEWED`, `SUPPLIER_ACCOUNT_NUMBER_VIEWED`, `PERSON_ACCOUNT_NUMBER_VIEWED`, not `ACCOUNT_NUMBER_REVEALED`; existing entries stay.
9. Previous and new application do not work together here either: downtime again, with a proved backup.
10. Tests that assert the maker-checker or the reveal (`payees`, `payee-screens`, `supplier-bank-actions`, `supplier-bank-deactivation`, `account-numbers`, `one-time-payees`, `shared-account-privacy`, `notification-events`, `weekly-treasury` and others) change because the **rule** changes. Each such change must name the decision, and the old assertion must be replaced, not deleted.

## 5. Recommended order (each step its own review; nothing starts without authorization)

1. **Amend the documents:** done on 25 November 2026 (register §12b, DM1–DM11).
2. **2a. Structure, additive:** destination types, short codes, classification, branches, Amharic bank names, route check `NOT VALID`; backfill and review lists; validation. No behaviour changes.
3. **2b. Routes at every layer:** database first, then server, then form. The safest gain, independent of the rest.
4. **2c. Current destination rule and end of maker-checker**, with audit and the notice of Q3.
5. **2d. Review of the request** after a change (Q1, Q2, Q5). Not after 2c in a release: 2c without 2d would remove a control before its replacement exists.
6. **2e. Visibility** (Q4), last, since it loosens access and is easiest to review alone.
7. Full regression, recovery rehearsal with the new migrations, browser test of destinations, independent review, closure report.

Then Phase 3, Phase 4 (with what Q1 leaves), 4a (P18 first), 5 and 6 (sample letters), 6a, 7, 8, as in `02` §1. Finance's answers to P4 and P18, and the sample letters, can be prepared meanwhile.

## 6. Deferred, and risks

- **Not in Phase 2:** Telebirr reference and voucher (3); execution by installment, IC9 and reversal (4); recovery (4a); letters and templates (5, 6); emergency (6a); transfers and reports (7); automated journal F1 (next update).
- **Risks:** fraud by a changed destination without a second person (Q3); wrong balance if Q1 is built before the ledger; a window without any control if 2c is released without 2d; newly visible numbers (Q4); pending and rejected details become usable (the review list must be worked through before the release); payees not classified in time; wide change of existing tests; Phase 1's own risks R1–R11.
