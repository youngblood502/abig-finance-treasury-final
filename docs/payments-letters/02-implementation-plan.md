# Deliverable 2: Technical implementation plan

Status: **specification, not implemented.** Names below are the repository's actual names; where the business wording differs, the mapping is
stated. Line references are to the current `treasury-phase1` tree.

**Status of Finance decisions** ([07, the register](07-finance-decision-register.md), source of truth). **Finance-approved:** R1, R2, R3 (templates), R4, F1, F2, X5
Option A for shared and unshared accounts (P1), X6 Option B with P3, P10, P11 and P14, wording changes (P12), phased release (P13), the Recovery module,
emergency replacement, rejected requests. **Deferred feature:** F1's automated journal. **Project recommendation:** amount wording (†), emergency
wording, composition of the first release. **Only remaining Finance approval blocker:** sample-letter acceptance. **Mandatory production-release
conditions** (§10) are not Finance approval blockers and stay mandatory. **Open points:** P4–P9, P15–P19 (`01` §15 E). Isolated development permission is
**not** production approval. Table, column, function, permission and event names for these decisions are this plan's technical design, not Finance's.

## 0. Decisions and remaining dependencies

Decisions Q1–Q15, D1–D8, R1–R6, A1–A3, N1–N3, C1–C6, I1–I2, O1–O9, U1–U9, IC1–IC11, E1, T1–T4, T3a–T3c, T1a, C5a, T5, H1, M1–M3, X5, X6, RM, EM, the accounting principles F1–F2 and SA are made (register in `01-business-requirements.md` §14).
Those applied in this plan:

| Ref | Decision | Applied in |
|---|---|---|
| D1 | Official letters: PDF, A4, on-screen preview; no DOCX; Word templates are references only | Phase 6 |
| D2 | One wording table; `ሚያዚያ`, `ሚሊዮን`; Finance approves the final table | Phase 5, `04` §8 |
| D3 | Four standardized templates: beneficiary bank/branch fields added where missing, approved short-code wording (short code only, T4) in all four, company names and letterheads kept, Daily `ቅርንጫፍ` | Phase 6 |
| D4 | Noto Serif Ethiopic (SIL Open Font Licence), embedded | Phase 5, Phase 6 |
| D5 | `ዋና መስሪያ ቤት` never followed by `ቅርንጫፍ`; real branches `[name] ቅርንጫፍ` | Phase 5, Phase 6 |
| D6 | Legacy requests stay request-level; their installment records are documentary only, never debit (new executions of classified obligations follow T1) | Phase 4, `03` §7 |
| D7 | At most one execution per installment, for exactly its Verifier-approved amount; after a reversal the replacement is a new installment (refined by N3, I2, O3) | Phase 4 |
| D8 | Cash and cheque also use installment-level execution | Phase 3, Phase 4 |
| R5 | Cash execution: actual payment date, recipient's full name, explicit hand-over confirmation (confirmer and time automatic); optional receipt number and evidence attachment; amount from the installment, not editable | Phase 3, Phase 4 |
| R6 | Legacy letters use the same company/year register; existing numbers preserved; numbers allocated only when a legacy letter is issued; never for an unexecuted installment (narrowed by U6 and IC1: never for a legacy documentary installment; only for a new authorized execution of an outstanding legacy obligation, with a new number) | Phase 4, Phase 6, `03` §9 |
| A1 | Bank-originated execution, Option A: recording the execution issues the instruction; debit and letter in the same transaction; bank processing only via balance-check tick and reconciliation | Phase 4, Phase 6, Phase 7 |
| A2 | Cheque: cheque number and actual date, no confirmation step | Phase 4 |
| A3 | Numbering cutover 21 November 2026: each company starts at 1, restarts at 1 every Ethiopian year; historical numbers kept, archives not imported; legacy letters after go-live use the new register (start refined by C2; legacy letters narrowed by IC1) | Phase 6, `03` §9 |
| N1 | Distinct new-series identifier stored on every numbering record and printed on every new PDF (format now set by O8; "same for all companies" superseded) | Phase 6 |
| N2 | **Superseded by C2** (no registration of hand-issued letters; no manual backlog) | — |
| N3 | Immutable reversal and replacement; accounting reversal separate from the external outcome; replacement = new execution and new letter number, through a replacement installment (O3) | Phase 4 |
| C1 | `ABIG-PMS` prefix **superseded by O8**; kept: sequence per company and Ethiopian year, year in the number, stored on every numbering record, printed on every generated PDF | Phase 6 |
| C2 | Manual letters stop at go-live (except the separate emergency procedure, O9); sequence starts at 001 per company and Ethiopian year; historical letters not imported, consume no number; no manual registration of normal numbers | Phase 6, `03` §9 |
| C3 | Only a Finance Manager reverses (System Admin also, SA); no second approval | Phase 4 |
| C4 | Reversal allowed after bank processing and after week lock; posted in the current open period; locked records untouched | Phase 4, `04` §9 |
| C5 | Reversal restores the request's remaining amount; no automatic increase of the account balance; outstanding recovery tracked (reservation restoration refined by C5a) | Phase 4, `04` §9 |
| C6 | Recovery records with evidence and Finance Manager confirmation; multiple partial records; outstanding calculated; capped at the reversed amount; five statuses; cancellation ≠ recovery | Phase 4, `04` §9 |
| I1 | Remaining Amount = Net Payment (`total_amount`) − effective executions; system-calculated, displayed when planning; reversal restores it | Phase 4, `04` §6 |
| I2 | Installment approval by a Verifier only (not an Authorizer, not the planner), required before execution, separate from request approval and from execution | Phase 4 |
| O1 | Planning capacity = Net Payment − effective executions − active planned installments (draft, awaiting approval or approved, not executed); no double deduction; reversed installments release capacity; concurrency-safe | Phase 4, `04` §5–§6 |
| O2 | Partial plans allowed; installments added over time; active planned + effective executed ≤ Net Payment | Phase 4 |
| O3 | Pending: edit or delete; approved: amount change needs fresh approval; executed: no edit; replacement after reversal needs fresh approval; all changes audited | Phase 4 |
| O4 | Installment approval only after request verification and authorization | Phase 4 |
| O5 | Existing installments not approved by migration; Verifier approval before execution under the new workflow | Phase 4, `03` §7 |
| O6 | `NOT_RECOVERABLE` with reason and evidence; outstanding loss visible; no balance posting; reopening is a new audited action | Phase 4, `04` §9 |
| O7 | Recovery into a recorded receiving account owned by, or accessible to, the entitled company; matched to that account's statement; source not credited | Phase 4, `04` §9 |
| O8 | `{company abbreviation}-PMS-{seq}/{Ethiopian year}`; per-company sequence and uniqueness; abbreviation centrally configured before letters | Phase 6 |
| O9 | Emergency procedure (outage or business urgency, IC2): separate `{abbreviation}-EMG-PMS-` series, independent authority (Finance Manager, the Verifier function, H1), registration after restoration, no second execution | Phase 6a |
| SA | System Admin may perform every application action, bypassing role permissions, always audited | §1a and every phase |
| U1 | Emergency payments for existing verified and authorized requests and for genuinely urgent new payments | Phase 6a, `04` §10 |
| U2 | `NOT_RECOVERABLE` amount recorded as a financial loss/write-off in ABIG FMS reports; no balance increase (accounting principle F1) | Phase 4, Phase 7 reports, `04` §9 |
| U3 | No separation-of-duties restriction for the System Admin; no override flag or warning; every action audited with actor and time | §1a |
| U4 | System Admin creates and maintains abbreviations; required before letters; locked after the first letter; audited correction process only | Phase 6 |
| U5 | Outage declared by Finance Manager or System Admin; offline emergency-number registers per company and year; approved emergency template; Finance Manager registers after restoration with signed copies and evidence; mismatches flagged | Phase 6a |
| U6 | Legacy installments documentary only: no Verifier approval, clearly distinguished, never a debit or a new payment letter | Phase 4, Phase 6, `03` §7 |
| U7 | Draft installments before authorization; cannot be submitted for approval or executed until the request is authorized | Phase 4 |
| U8 | Finance Manager may reopen fully recovered or cancellation-confirmed outcomes (reason, evidence, recalculation, audited) | Phase 4, `04` §9 |
| U9 | Recovery entitlement follows the original payment's funding responsibility; only the actual receiving account credited and reconciled | Phase 4, `04` §9 |
| IC1 | Legacy documentary installments never generate a letter, debit or execution; an outstanding legacy obligation may be paid by a new authorized execution with a new number (debit rule per T1 classification: none for `LEGACY_ALREADY_DEBITED`, one per execution for `LEGACY_NOT_DEBITED`) | Phase 4, Phase 6, `03` §7, §9 |
| IC2 | Emergency payments for a system outage or for exceptional business urgency; outage not a prerequisite | Phase 6a |
| IC3 | Emergency payment for an unauthorized request: separate transaction, linked, normal request not authorized, reconciled, no duplicate | Phase 6a, `04` §10 |
| IC4 | Every emergency payment has an `EMERGENCY` payment request record | Phase 6a, Phase 7 |
| IC5 | Finance Manager custody of a pre-numbered paper register (digital backup); allocate before issue; `VOID` with reason, date, person; register issued and voided numbers; system checks gaps and duplicates | Phase 6a |
| IC6 | Finance Manager investigates, resolves with explanation and evidence, escalates suspected fraud or misuse; linked request blocked until resolved | Phase 6a |
| IC7 | Abbreviation correction: System Admin submits with reason and evidence; applied prospectively; history unchanged (Finance Manager approval step superseded by E1) | Phase 6 |
| IC8 | Eligible drafts move automatically to `AWAITING_APPROVAL` at authorization; drafts count in planning capacity, not in remaining | Phase 4 |
| IC9 | Destination-change return: unexecuted installments back to `AWAITING_APPROVAL`, approvals invalidated; drafts stay drafts; executed unchanged | Phase 4 (DM1) |
| DM1–DM14 | Project decisions on the destination model, not Finance-approved (register §12b) | Phase 2; DM1, DM10 and DM11 until Phase 4; DM6 §1a |
| IC10 | Entitlement follows `debtor_company_id`; no multi-company funding allocation | Phase 4 |
| IC11 | Outage declarations group-wide (default) or company-specific, with start, reason, declarer, affected services and companies, end | Phase 6a |
| F1 | Write-off principle Dr Unrecoverable payment loss / Cr Recovery receivable for the outstanding amount only; **automated journal feature deferred to the next update** | Phase 4, `04` §9 |
| F2 | Reopening principle: separate correction entries for previously recognized recovery amounts; no bank balance change; no mapping invented | Phase 4, `04` §9 |
| E1 | System Admin initiates and approves its own abbreviation correction; no Finance Manager approval; old/new, reason, evidence, actor and time recorded; prospective only | Phase 6 |
| T1 | Legacy obligations classified `LEGACY_ALREADY_DEBITED` (never another debit) or `LEGACY_NOT_DEBITED` (new authorization and execution, one debit per execution) from verified evidence; unclear evidence flagged, never guessed; no exactly-one-debit assumption; duplicate-debit integrity checks; three-way request-level reconciliation | Phase 4, `03` §7, `04` §1 |
| T2 | Every emergency letter numbered from the company's pre-numbered paper register (outage and urgency alike); registered after restoration or when normal processing resumes | Phase 6a |
| T3 | Each transaction counted once with the VAT and withholding allocated to it (T3a); normal request's original values unchanged (no subtraction); emergency shown as a linked execution; outstanding obligation calculated separately | Phase 6a, Phase 7, `04` §7, §10 |
| T3a | Original VAT and withholding allocated proportionally to each effective execution by its Net Payment share; recorded per execution; residual to the final execution; cumulative never above the originals; no independent recalculation; no allocation before execution; reversal history kept; no duplicate allocation on replacement | Phase 4, Phase 6a, Phase 7, `04` §5, §7, §9 |
| T3b | ROUND_HALF_UP to two decimals for non-final allocations; final execution takes the remainder; exact `NUMERIC` arithmetic, never floating point | Phase 4, `04` §7 |
| T3c | Legacy obligations (both classifications) keep per-request VAT and withholding reporting; no T3a allocation for legacy executions; no duplicate report entries; distinguishable from execution-level reporting; clarified: legacy-linked emergency payments have no allocation or separate VAT entry but stay visible in payment and expense reports; the legacy row keeps its original authorization date through any re-authorization | Phase 4, Phase 6a, Phase 7, `03` §9 |
| T1a | Emergency payments linked to legacy obligations: no debit for `LEGACY_ALREADY_DEBITED`; for `LEGACY_NOT_DEBITED` one debit only through the approved authorization and execution workflow; none while unclassified; link and audit kept; no duplicate payment or tax reporting (X1, X2: not applicable to the verified clean-start baseline, T5) | Phase 6a, Phase 7, `04` §10 |
| C5a | Reversal restores only the reservation the execution consumed; none created otherwise | Phase 4, `04` §9 |
| T4 | Telebirr B2B letters print only the short code; registered name neither printed nor required; all four templates | Phase 6 |
| T5 | Clean-start baseline (revised 2026-11-22): authorized reset of the development database `abig_treasury`, done and verified; ABIG-PMS implementation needs separate authorization; production readiness separate; no unresolved legacy obligation enters ABIG-PMS; T1, T1a, C5a and T3c safeguards retained; production target set by M3 | §0a, §1, §10, Phase 8, `03` §7a |
| H1 | Current roles: `FINANCE_MANAGER` carries the Verifier function (`VERIFIER` is a historical name, no grant); `OWNER_FM` holds the combined permissions of `OWNER` and `FINANCE_MANAGER`; I2: a user holding the Authorizer function never approves installments, whatever combined role it holds | §1a, Phase 4, Phase 6, Phase 6a, `03` §9 |
| M1 | `EMERGENCY` request is a separate emergency record, never authorized as a normal request; linked reversal restores the linked request's remaining amount, unlinked reversal changes no normal request; replacement is a new emergency execution with a new paper number and authorization applied again; C5a kept | Phase 4, Phase 6a, `04` §5, §6, §9, §10 |
| M2 | R3 covers the four normal company templates and every emergency template; controlled printable offline copies of approved emergency templates; paper register in Finance Manager custody; `VOID` needs evidence; offline copies never allocate numbers | Phase 6, Phase 6a, §10 |
| M3 | Go-live on a fresh, dedicated production database with controlled, verified master-data provisioning; no historical transactions imported; rehearsal on a production-like fresh database; go-live stops if a legacy obligation is found | §10, Phase 8, `03` §0, §7a |
| X5 | Finance-approved 2026-11-23 (Option A): full restoration, shortfall recorded, existing submission block and alerts kept, shared and unshared accounts (P1) | Phase 4, `04` §9 |
| X6 | Finance-approved 2026-11-23 (Option B): new request after closure, hold, one cumulative cap (P11); `NOT_RECOVERABLE` exceptions (P3, P10); rejected requests included | Phase 4, Phase 4a, Phase 7, `04` §9 |
| RM | Separate Recovery module; Accountant records, Finance Manager confirms | Phase 4a |
| EM | Emergency replacement through the emergency process, linked to the original payment and reversal | Phase 6a |

**Implementation gate (T5):** no implementation begins until the GO/NO-GO condition in §0a is met. The clean development baseline was
verified on 2026-11-22; implementation authorization is **given by the user for Phase 1 (2026-11-23) and Phase 2 (2026-11-25) only, in the isolated development/test environment**.

**What remains before production (not assumed by this plan; full list in `01` §15, readiness in §10 below):** one Finance approval blocker, the review and
acceptance of the sample letters (R3), which also settles the R1 and R2 texts on file, the billion and amount wording, the emergency wording and
templates, and the offline-copy controls (register §9, SL1–SL8); and the mandatory production-release conditions of §10. F1's journal
feature is deferred; chart-of-accounts mappings and an Ethio Telecom confirmation are not conditions of the initial release. X1–X4 are not
applicable to the verified clean-start baseline (`01` §15). Finance permits isolated development and testing of X5/X6 and the Recovery module;
that is neither production approval nor the user's implementation authorization (§0a).

**R1–R4** (R1 and R2 wording Finance-approved without corrections, 2026-11-23; R3 approved subject to sample acceptance; R4 active).

| # | Approved approach | Settled by the sample-letter acceptance | Blocks |
|---|---|---|---|
| R1 | One common standardized wording table for all four templates: Ethiopian dates and months, amounts in words, ETB and santim, thousand, million and billion (`04` §8) | Approved. Still needed: the billion wording (never seen in the archives; not invented), the approved table on file and the † amount wording (`04` §8) | Production use of Phase 5/6 output |
| R2 | Identical standardized wording in all four templates for the beneficiary bank and branch and for the Telebirr B2B beneficiary's short code (registered name not printed, T4). The archives contain only one short-code form (`ወደ Telebirr Short Code Account {code}`, Berbero/Yehule) | Approved. Still needed: the exact approved sentences on file | Template approval (Phase 6) |
| R3 | Every rendered PDF template approved by Finance before production (company name, letterhead and branding; beneficiary and bank information; Amharic wording and amount conversion; embedded Noto Serif Ethiopic; alignment, spacing, wrapping and layout; A4 print quality; correct company-specific numbering); no template activated before its rendered sample is approved; extended by M2 to every emergency letter template and its controlled offline copy | Approved subject to Finance reviewing and accepting sample letters for each normal and emergency template (**pending**; the only Finance approval blocker), including the proposed emergency wording and the number of emergency templates | Release |
| R4 | Interim short-code rule approved and **active**: required, no whitespace, no numeric-only, prefix or length restriction (Q15) | Nothing: no external confirmation is needed. Variable length (6, 8 or 10 digits depending on Telebirr), no length enforced; any change goes through a separately reviewed specification change | Nothing |

## 0a. Implementation gate: GO/NO-GO (T5)

This gate comes before Phase 1 and before any implementation work, including work in a controlled development environment (the isolated
test server and `abig_test_*` databases). It is separate from, and earlier than, the production-release requirements (§10, Phase 8).

**GO** only when both hold:
1. **Verified clean development baseline: met.** On the user's explicit authorization the development database `abig_treasury` was
   reset on 2026-11-22 (committed 16:00:02 EAT) after a verified backup and a passing rehearsal on a disposable copy, and verified
   afterwards: no payment request, balance log entry, reservation, treasury week, reconciliation record or legacy obligation; all 46
   integrity checks (`ops/verify-integrity.sql`) report zero; no orphaned row; schema, migration history (40 migrations), functions,
   triggers, indexes, constraints and grants unchanged (`01` §6a, `03` §7a).
2. **Implementation authorized: for Phases 1 and 2 only.** On 23 November 2026 the user authorized Phase 1 (company onboarding), and on 25 November 2026 Phase 2 (destinations), in the
   isolated development/test environment; later phases, production deployment and production database changes are not authorized. Neither the reset nor
   this specification is that authorization. Finance's permission of 2026-11-23 for isolated development and testing of X5/X6 and the Recovery
   module (`07` §8) is recorded; X5/X6 and recovery build on the Phase 4 ledger, so they cannot be built ahead of it.

**NO-GO** while implementation is not authorized, or when an unresolved legacy obligation is discovered or proposed for migration,
whether before implementation starts or at any later point before go-live (for example a payment request authorized or paid in
`abig_treasury` under the current request-level model before the ABIG-PMS migration, found by the migration pre-check, `03` §7a). The
clean-start condition then fails: implementation does not proceed until that obligation is resolved, or until the user explicitly
approves a separate exception-handling decision. No such exception decision exists, and this plan defines no exception path.

**Current status: GO for Phases 1 and 2 only**, on the isolated test server and `abig_test_*` databases. `abig_treasury` is not accessed for it, so its baseline of
2026-11-22 is not re-verified here; the migration pre-check (`03` §7a) re-verifies it before any migration ever runs there. **NO-GO for every later phase.**

**What the gate does not change.** T1, T1a, T3c, C5a and the legacy migration steps (`03` §7) stay specified and are built as
safeguards for any future explicitly authorized legacy exception; the migration still re-verifies the baseline (`03` §7a). X1–X4 are not
applicable to the verified baseline (`01` §15); the paths X1 and X2 concern are built only as the refusals T1 and T1a already require.

## 1. Phase order

| Phase | Name | Depends on |
|---|---|---|
| 1 | Company onboarding and the active-company guard | T5 gate met (§0a: GO) |
| 2 | Destination model, identifier visibility and removal of destination maker-checker | 1 |
| 3 | Telebirr reference, Telebirr transaction voucher, execution display on cash/cheque vouchers | 2 |
| 4 | Installment-level execution for every method (all ledger changes); bank-originated executions are enabled together with Phase 6, because execution and letter are one step (A1) | 2 |
| 4a | Recovery module (RM): recovery cases, Accountant recording, Finance Manager confirmation, hold releases | 4 |
| 5 | Amharic toolkit (Noto Serif Ethiopic, Ethiopian calendar, amount in words) | R1 for production wording |
| 6 | Templates, numbering register and bank transfer letters (PDF, A4) | 4, 5, R2; R3 before production |
| 6a | Emergency payments: justification and outage declaration, emergency request records, paper register and `VOID` numbers, registration, register reconciliation, investigations, reporting (O9, U1, U5, IC2–IC6, IC11, T2, T3) | 4, 6 |
| 7 | Internal transfers, incoming in transit and reporting separation | 4, 6 |
| 8 | Rehearsal on a fresh production-like database, Finance acceptance, release (M3) | all |

No phase starts before the T5 gate is met (§0a). The "Depends on" column lists technical dependencies between phases; Phase 5 depends on no
other phase, but it too waits for the gate.

Each phase is one migration (or a small set) plus code, reviewed and rehearsed separately. Every migration is additive and nullable first,
backfilled, then constrained; it opens with a pre-check that aborts on unexpected data. The runner (`ops/migrate.mjs`) has no down
migrations: rollback = restore the pre-migration backup (taken every time) or a forward-fix migration; additive columns let the previous code
keep running until the switch.

## 1a. System Administrator authority (SA), applies to every phase

**Current behaviour (confirmed).** The System Administrator is not a role row: it is `users.is_system_admin`, global and not tied to a
company (`20261027000000_treasury_refactor` line 65). `app_is_admin()` (`20261012000000_foundation` line 118) is true for an active System
Administrator, and `app_has_permission(company, permission)` already returns true for one (`20261027000000` line 223:
`app_is_admin() OR …`). Some functions check `company_permission_users(…)` directly and add `u.is_system_admin` by hand (for example
`20261110000000` line 121).

**Rule for every new function, view, policy and screen in this plan.**
- Every permission check goes through `app_has_permission` (or an equivalent that starts with `app_is_admin() OR …`), so an active System
  Administrator holds **every** permission in **every** company: `installment:approve`, `execution:reverse`, `execution:recovery_confirm`,
  `emergency_payment:authorize`, `emergency_outage:declare`, `emergency_payment:register`, `emergency_investigation:manage`,
  `letter_template:approve`, company abbreviation
  maintenance and correction (E1), Accountant actions (planning, execution, letter generation) and all others.
  No new function checks a role name or a membership alone.
- Role grants (`role_permissions`) list the **business roles** only; the System Administrator needs no grant and is never excluded by one
  ("never `OWNER`", "`FINANCE_MANAGER` only" and similar statements below describe business-role grants).
- Every System Administrator action writes the same audit event as for any other user, with the actor id and the timestamp; nothing is
  exempt from audit.
- **Separation of duties (U3).** No separation-of-duties restriction applies to an active System Administrator. Today the checks in the
  workflow functions (`20261014000000_workflow` line 135, `20261030000000_approvals` line 9: creator ≠ verifier ≠ authenticator) apply to
  administrators too (`20261031000000_rbac_admin` header: "Separation of duties is unchanged"). Each such check, and every new one in this
  plan (planner ≠ installment approver, and any other actor-inequality rule), gains the condition `NOT app_is_admin()`, so an administrator
  may perform conflicting steps on the same record. There is **no** override approval, `SOD_OVERRIDE` flag or warning; the audit trail
  records each step with its actor and time, which is what identifies such cases.
  **The checks that exist today are changed in a separate change with its own review, not in Phase 2 (DM6);** its place in the order is not decided. New functions follow U3 from the start.
- The normal workflow for other users is unchanged: business-role grants and separation of duties stay exactly as described per phase.

## 1b. Delivery priority and first usable release

Finance wants to start using the application as soon as possible (register §8, §10). This section is a **project proposal**: the scope of
the first usable release (FR1) is the project's recommendation; Finance approved a **phased release approach** (P13). It authorizes nothing and removes no gate.

**Dependencies that decide what must be released together.**
1. Execution and letter are one step for bank transfers (A1): Phase 4 goes with Phases 5 and 6.
2. Executions change VAT, withholding and outstanding reporting (T3, T3a): the reporting part of Phase 7 goes with Phase 4.
3. An execution that cannot be corrected is not safe to release (N3), and a reversal without confirmed recovery could never bring the actual
   balance right (C5, C6): reversal, the X5 and X6 rules and the Recovery module (4a) go with Phase 4.
4. Manual letters stop at go-live (C2) and the emergency procedure is the only other path (O9): without Phase 6a there is no approved way
   to pay by letter during an outage.
5. The current request-level application cannot be used in production first as a shortcut: every request authorized in it would be a
   legacy obligation (D6), which fails the clean-start condition (T5) and makes X1–X4 applicable.

**Proposed FR1.**

| Part | In FR1 | Note |
|---|---|---|
| Onboarding, destinations, Telebirr references and vouchers (Phases 1–3) | Yes | Existing approvals, separation of duties and account controls unchanged |
| Installment planning, approval, execution, reversal, existing shortfall block (Phase 4) | Yes | Core workflow; dependencies 1–3 |
| Recovery module (4a): cases, recording, confirmation of recoveries and cancellations, reporting | Yes | Dependency 3 |
| Amharic toolkit, templates, numbering, letters (5, 6) | Yes | R3 sample review before production |
| Emergency procedure (6a) | Yes | Dependency 4; its templates are in the sample-letter acceptance |
| Payment, outstanding, VAT and withholding, recovery reports (part of 7) | Yes | Dependency 2 |
| Internal transfers and incoming in transit (rest of 7) | Proposed for the next release | Until then the system offers no own-account transfer route |
| Replacement requests after closure, with the P11 cap and the P3 exception | Phase 4a, with the ordinary-request routes and the recovery-case lock of P14. The lock needs P18 before it is built; the P3 exception stays off until P4 is resolved | The reversal, the hold and the closed-request rules stay in FR1 |
| `NOT_RECOVERABLE` classification, its evidence, its reporting as a loss; reopening a completed recovery (F2) | Yes | Without the deferred journal |
| F1 automated unrecoverable-payment journal | **No: deferred to the next update** | No chart-of-accounts mapping invented or hardcoded |
| Hold release under the `NOT_RECOVERABLE` conditions (P10) | Built and tested; not enabled in production until P4 is clarified | See the dependencies below |

**Initial-release dependencies on the deferred F1 journal feature (checked, not assumed away).**
1. The P3 exception (replacement after `NOT_RECOVERABLE`) and the P10 exception (hold release) require **completed accounting treatment**. The deferred
   feature would have produced it. FR1 can only record evidence that the treatment was completed outside ABIG-PMS; whether that suffices, and who
   confirms it, is not decided (P4). Until then neither exception is enabled in production: a hold stays, and a replacement waits for
   recovery or the bank's confirmation.
2. Withdrawing a write-off when a `NOT_RECOVERABLE` case is reopened (O6) has no journal side in FR1; the reopening itself works.
3. The loss report (U2) shows the classified amount without a journal event.
No other FR1 workflow depends on it: normal payment, execution, reversal, recovery, cancellation, reopening under F2 and the shortfall block do not.

**What can run in parallel once the G gate is met (§0a).** Phase 5, and the template and renderer part of Phase 6, need no execution data, so the sample letters can be
prepared early; Finance's review is then not left to the end. Phases 1, 2, 4 and 4a follow one another.

**What can start now, without code:** Phase 1 (authorized); Finance's sample-letter review (SL1–SL8); clarifying the
open points, P4 and P18 first; the master-data provisioning procedure (M3); the paper registers.

**FR1 release:** the G gate first; the one Finance approval blocker (sample-letter acceptance); and every mandatory production-release condition of §10. None
replaces another, and acceptance of the samples alone authorizes no launch.

**Never removed for speed:** separation of duties; verification and authorization; financial-integrity and duplicate-payment protections;
immutable audit history; shared-account protections; Finance acceptance; production release controls.

---

## Phase 1 — Company onboarding and activation

**Scope.** Setup state, activation check, activation, and the guard that only active companies create requests.

**Current behaviour (confirmed).** `admin_create_company(code, name, tin, phone)` creates the company **active** (`companies.is_active`
defaults to true). Members can create requests in inactive companies: membership functions ignore `is_active`
(`20261109000400_company_deactivation` header); only recurring generation checks it (`20261111000000` line 275).

**Database.**
- `companies.activated_at timestamptz`, `companies.activated_by uuid REFERENCES users`. Setup required = `NOT is_active AND activated_at IS NULL`;
  deactivated = `NOT is_active AND activated_at IS NOT NULL`. `is_active` keeps its meaning everywhere else.
- `admin_create_company`: inserts `is_active = false`.
- New `admin_company_activation_check(company) RETURNS jsonb` listing each failed rule:
  details present; at least one active account with `account_kind IN ('BANK','WALLET')` whose `account_owner_company()` is the company;
  at least one member each holding `payment_request:create`, `payment_request:verify`, `payment_request:authenticate`, and at least three
  distinct such people (derived from separation of duties: verifier ≠ creator, authenticator ≠ both).
- New `admin_activate_company(company)`: System Admin only (`app_is_admin()`), refuses unless the check is clean, sets `is_active`,
  `activated_at`, `activated_by`, audits `COMPANY_ACTIVATED`.
- New guard: a `BEFORE INSERT` trigger on `payment_requests` refuses an inactive `debtor_company_id`. Submission also checks it.
  Verification, authorization and execution of requests already in progress are **not** blocked, matching today's deactivation rule
  ("never stops work already under way").

**Backfill.** The four existing companies: `activated_at = created_at`, `activated_by = NULL` (unknown, not invented), flagged
`activation_backfilled` in the audit entry. Deactivated companies keep `is_active = false` with `activated_at` set.

**Server.** `createCompany` and the Companies tab show "Setup required" with the check's list; an Activate button for System Admin.

**RBAC.** No new permission; activation is `app_is_admin()` (System Administrator, §1a).

**Audit.** `COMPANY_CREATED` (existing), `COMPANY_ACTIVATION_CHECKED`, `COMPANY_ACTIVATED`.

**Tests.** Create a company with nothing → check fails with each item → add an owned bank account → still fails (users) → add three users →
activates; wallet-only path; USE-only shared account does not count; request creation refused while inactive; existing companies unaffected.

**Status.** Built in the isolated environment (`20261123000000_company_activation`), reviewed independently, then corrected by
`20261124000000_company_activation_corrections` (CA1–CA7, `07` §12a). Not accepted, not committed and not deployed. Both migrations have been applied only to
`abig_test_*` databases. Evidence for that: they were written on 23 and 24 November 2026, are in no commit, and every run the project knows of was on such a database; the
protected database was not inspected to confirm it. For that reason the first migration was left as it was and the corrections are a new one.

**Corrections, database.**
- `companies.activation_version` moves with every change of status. `admin_activate_company`, `admin_deactivate_company`, `admin_reactivate_company`
  (company, version): System Admin only, refused when the version is not the one the page showed. `admin_update_company(id, name, tin, phone)` has no status;
  the five-argument version is dropped. Replaces the single function described above.
- `companies_activation_guard` checks the setup whenever a company becomes active, by any route.
- Setup safeguards on `company_memberships`, `membership_roles`, `users`, `roles`, `role_permissions`, `company_bank_accounts` and the owner link: lock the
  company, remember what it lacks, compare when the transaction commits (`04` §11).
- Deactivated company: memberships and role assignments refused by the same triggers (until P20, below).
- `release_scheduled_requests` holds requests of an inactive company; `payment_request_active_company_guard` also refuses SCHEDULED → RESERVED.
  `outbox_recipients`: creator and verifiers for a held request. Audit: `REQUEST_SCHEDULE_HELD`.
- `deactivate_account` locks the company before the account.
- Audit: `COMPANY_DEACTIVATED`, `COMPANY_REACTIVATED` (previously `COMPANY_UPDATED` with both values of `active`).

**Corrections, elsewhere.** Server actions `activateCompany`, `deactivateCompany`, `reactivateCompany`, `updateCompany`, `setMembershipRoles`,
`revokeMembership`; company panel and person page; `ops/verify-integrity.sql`; `prisma/schema.prisma` and `tests/prisma-schema.test.ts`;
`docs/RECOVERY.md` and `tests/recovery-rehearsal.test.ts`; `tests/e2e/`.

**P20, P21, P22** (`20261124000100_company_repair_and_person_deactivation`, a third forward-only migration, also applied only to `abig_test_*`).
- P20: the membership and role triggers no longer refuse a deactivated company. `company_memberships_audit` and `membership_roles_audit` record every change
  (`MEMBERSHIP_ADDED`, `_ENDED`, `_RESTORED`, `_CHANGED`, `_DELETED`, `ROLE_GIVEN`, `ROLE_TAKEN`) with the actor, the person, the role and the company's status.
- P21: `admin_deactivate_user(person, reason)` and `admin_reactivate_user(person)`, System Admin only. The trigger `users_companies_deactivated` deactivates the
  dependent companies for **every** statement that deactivates a person; the application has lost its right to write `users.is_active`.
  `admin_user_deactivation_impact` shows the companies first. Audit: `USER_DEACTIVATED` (reason, companies), `COMPANY_DEACTIVATED` (automatic, cause, person, what is
  lost, counts of open work), one correlation id. Event `COMPANY_DEACTIVATED`. The companies' own refusals of an ordinary deactivation (open payments, a
  reconciliation in progress) do not stop it.
- P22: `schedule_hold_recipients`; the notice carries its recipients, company and date; `outbox_recipients` uses them, leaving out people no longer active.
- `company_setup_failures` is the one setup check, read with the clock; `company_activation_failures` calls it.
- Membership dates: the application can no longer write them (it never did).

**Closing fixes** (`20261124000200_person_deactivation_hardening`, the fourth migration, also applied only to `abig_test_*`). Each was reproduced first.
- The audit entry of a person's deactivation (`USER_DEACTIVATED`) is read by system administrators only, by row-level policy on the kind of entry; only the database
  writes it; it can never belong to a company (`audit_events_restricted_chk`).
- One setup lock (shared for a company, exclusive for a person, a role or its permissions) before the company rows: a company created, staffed or activated
  while a person's deactivation is open waits for it. `users_companies_deactivated` is a statement trigger: all people of one statement are judged together.
- `admin_deactivate_user` and `admin_reactivate_user` ask again, once they hold the lock, whether the caller is an administrator: two who deactivated each other at the
  same moment both succeeded.
- `company_deactivation_recipients` and `schedule_hold_recipients` are separate and read roles with the clock.
- `payment_requests.schedule_held_version`: one hold notice for each time the company is inactive.
- `ops/verify-integrity.sql`: two checks, that no such audit entry names a company and that the rules on who reads and writes it are in place.
- `ops/backup.sh`, `ops/restore-drill.sh`, `ops/backup-manifest.sql`, `ops/setup-gaps.sql`: `docs/RECOVERY.md`.

---

## Phase 2 — Destination model, visibility and destination maker-checker removal

**Scope.** `destination_type`, short codes, mobile separation, one-time classification, branches and Amharic bank names, identifier
visibility, removal of destination-detail verification, request-level review on destination change.

**Current behaviour (confirmed).**
- Method decides destination: supplier + `TELEBIRR` pays the supplier's **bank** details (`src/app/actions.ts:83`); a person's detail kind is
  chosen by method (`personDetail`, `actions.ts` ~line 94); one-time `TRANSFER` needs a full bank number and `TELEBIRR` needs a mobile in
  `phone` (`assert_submittable`, `20261118000000` lines 346–352).
- `company_bank_accounts_kind_chk` requires `wallet_phone` for wallets; `wallet_phone` unique (`20261106000000` lines 35–38).
- `person_payment_details_kind_chk`: `TELEBIRR` = mobile only (line 139). `supplier_bank_details.bank_name`/`account_last4` NOT NULL.
- One-time `phone` is both contact number and Telebirr destination.
- Verification: `supplier_bank_details.status` (`PENDING`, `VERIFIED`, `REJECTED`, `SUPERSEDED`) with guard
  `supplier_bank_details_guard` (`20261013000000` line 154; redefined in `20261116000400` ~lines 70–95); `assert_supplier_destination`
  requires `VERIFIED` (`20261116000400` line 184); person details via `person_detail_decide` (`20261106000000` line 237) and
  `person_payment_details_guard` (line 168); recurring checks (`20261110000100` lines 183–211; `20261116000400` line 257).
- Request-level hold: `payment_requests.destination_review` (`REVERIFY`, `REAUTHORIZE`), only for AUTHENTICATED supplier requests whose
  details were deactivated (`20261116000400` line 291, `wf_reverify_destination` line 348).
- Identifier access: encrypted `account_number_enc` read only through `reveal_*` functions that require FULL access (company accounts) or
  specific permissions, and write `ACCOUNT_NUMBER_REVEALED` audits (`20261109000500`).

**Database.**
- `CREATE TYPE destination_type AS ENUM ('BANK_ACCOUNT','TELEBIRR_SHORT_CODE','TELEBIRR_MOBILE')`.
- `payment_requests.destination_type destination_type NULL`; check:
  `(payment_method IN ('CASH','CHEQUE') AND destination_type IS NULL) OR (payment_method = 'TRANSFER' AND destination_type IN ('BANK_ACCOUNT','TELEBIRR_SHORT_CODE')) OR (payment_method = 'TELEBIRR' AND destination_type IS NOT NULL)`,
  added `NOT VALID`, then validated after backfill. This is the database layer that makes `TRANSFER + TELEBIRR_MOBILE` impossible.
- Same column and check on `recurring_payment_templates`.
- `company_bank_accounts.wallet_short_code text` (unique, no whitespace); kind check: wallet needs `wallet_phone` **or** `wallet_short_code`.
- `supplier_bank_details.kind text NOT NULL DEFAULT 'BANK'` (`BANK`, `TELEBIRR_SHORT_CODE`, `TELEBIRR_MOBILE`), `telebirr_short_code`,
  `telebirr_mobile`; `bank_name`/`account_last4` NOT NULL dropped and replaced by a per-kind check. Table name kept (renaming would touch
  every query); a view `supplier_destinations` may be added for clarity.
- `person_payment_details`: kind `TELEBIRR_SHORT_CODE` with `telebirr_short_code`; existing `TELEBIRR` keeps meaning mobile.
- `one_time_payees`: `payee_class text CHECK (payee_class IN ('BUSINESS','INDIVIDUAL'))` (named `payee_class` because `payee_type`
  already exists on `payment_requests` with another meaning), `telebirr_mobile`, `telebirr_short_code`.
- `banks.name_am`, entered by Accountants and administrators through one audited function (DM9) (no bank `letter_abbrev`: the number contains no bank abbreviation, only the issuing company's, O8, Phase 6); `branch_name_en`, `branch_name_am` on `company_bank_accounts` and on bank-kind
  destination rows. NULL means "use the Head Office default" at render time; the default is not stored, so a real branch entered later is
  never confused with it.
- No unique rule on suppliers' and persons' short codes and mobiles (DM7): the warning is given by a function that answers only yes or no, and is audited.
- Short-code rule as a single function `valid_short_code(text)` (non-empty, no whitespace) so an official format can replace it later if one is ever adopted.
- **Maker-checker removal:** destination rows no longer need `VERIFIED` to be used: `assert_supplier_destination`, `assert_submittable`,
  recurring checks and `supplierDetail`/`personDetail` select the **current active** row instead. New rows are created current; edits create
  a new version that becomes current immediately (history kept, audited). `verified_by`/`status` columns are kept for history; guards that
  force `verified_by <> created_by` are replaced. Integrity checks "supplier with more than one verified bank detail", "person with more
  than one verified detail of a kind" and "person payment details verified by the person who entered them" become "more than one current
  destination per kind".
- **Request-level review in Phase 2 (DM1, DM2, DM5; project decisions).** Authorization still debits the account (`payment_request_funds_guard`), so Phase 2 does not return an
  authorized request: `RESERVED` and `VERIFIED` requests whose destination is changed go to `RESERVED`, reservation kept, verification cleared, recorded in `approval_events` and
  audit. `AUTHENTICATED` requests keep today's hold (`destination_review`: verified again, then authorized again), extended from suppliers to persons and one-time payees; state, debit and balance log
  are not touched; execution is refused meanwhile; an Accountant changes the details (DM10) in place of today's Finance Manager (`wf_replace_destination`), and can neither verify nor authorize that request afterwards; only if they are deactivated or no longer current, and never once the payment was sent (DM11). `wf_replace_destination` is adapted: "not VERIFIED" is no longer a reason. One-time payees: a design to be shown to the user first. `destination_review` is **not** retired in Phase 2. Only the edited request is affected; an open request
  whose details are no longer current is marked and cannot be executed until they are changed (review) or confirmed by verification and authorization. Allowed while the
  company is inactive. `SCHEDULED`: no change of state or date.
- **Request-level review from Phase 4 on:** a trigger on destination change of a request in `RESERVED`, `VERIFIED` or `AUTHENTICATED` (with an unexecuted
  remainder) moves it to `RESERVED` (the business's "pending verification"), clears the pending verification/authorization for the
  remainder, keeps executed installments, keeps the reservation of the remainder, and records the change in `approval_events` and audit.
  In the same transaction (IC9): every unexecuted `APPROVED` installment returns to `AWAITING_APPROVAL` with `approved_by/at` cleared (the
  invalidated approval kept in the audit entry `INSTALLMENT_APPROVAL_INVALIDATED`); `AWAITING_APPROVAL` installments stay so; `DRAFT`
  installments stay drafts; executed installments, their letters, execution records and history are untouched. Approval is refused until
  the request is re-verified and re-authorized (O4); then a Verifier approves each again, and drafts activate as in Phase 4 (IC8).
  `destination_review` and `wf_reverify_destination` are retired then (columns kept for history).
- **Visibility (Q1, DM4):** the reveal functions for suppliers and persons drop the permission condition and the reveal audit; they return the number to anyone who can
  read the owning record (existing row-level security). For a **shared company account** (one with access for a company other than its owner) the FULL-access condition stays (`app_account_access` = `FULL`, today's meaning: the owner company's people with the treasury rights it names, and administrators); for other company accounts it is dropped. The reveal audit is dropped (Q1). Encryption at rest stays (no plaintext migration; reversible).

**Backfill.** See `03-data-migration-and-compatibility.md` §1–§4.

**Server.** `actions.ts` create/edit take `destination_type`; detail selection by destination, not method; form offers only valid
destinations for the chosen source and defaults per §3 of Deliverable 1, and preselects nothing when the payee has no usable detail of the default kind (DM8).

**UI.** Supplier/payee screens lose Verify/Reject; show historical status read-only; destination kind selector; branch fields; one-time
classification; full identifiers shown where the record is visible (shared company accounts: with full access, DM4); a request shows that its details changed since the
last payment or are no longer current.

**RBAC.** Accountants keep `supplier:manage`/`payee:manage` for destinations; nothing added to authorization.

**Audit.** `SUPPLIER_DESTINATION_CHANGED`, `PERSON_DESTINATION_CHANGED`, `ONE_TIME_DESTINATION_CHANGED` with old/new values;
`REQUEST_RETURNED_FOR_DESTINATION_REVIEW`. A changed supplier destination is told to the Finance Managers of every company linked to the supplier (DM3).

**Tests.** Route matrix at every layer; backfill fixtures; destination edit on a `RESERVED` or `VERIFIED` request returns it to `RESERVED`, and on an
authorized one holds it without a balance entry (DM1); historical statuses preserved; reveal works for any record viewer, for shared company accounts with full access (DM4), and writes no reveal audit; `05` §11a.

**As built (25 November 2026, isolated environment only; `docs/PHASE2-CLOSURE-REPORT.md`).** Migrations `20261125000000_destination_structure` (2a), `20261125000100_destination_routes` (2b),
`20261125000200_current_destinations` (2c and 2d together), `20261125000300_identifier_visibility` (2e), `20261125000400_one_time_destinations` (one-time payees, design A). Technical choices that differ from the text above, none a business rule:
- `destination_type` may be empty on a **draft** (and a draft that was cancelled), because nothing is preselected that is not there (DM8). Everything further has one (`payment_requests_destination_chk`).
- `is_current` marks the current version; `status` is empty on versions entered since and stays as it was on the others. `replaces_id` names the version before.
- `one_time_payees` keeps its no-update trigger: the new columns are empty on existing rows; the class is required by a check that is not validated for them; `telebirr_mobile` is not copied from the phone, an old row is read by its phone as before.
- The order of rules: `assert_request_destination` (the payee's own, active, current or confirmed, of the kind the request says) and `assert_destination_route`, called by every step; the checks on the table stand behind them.
- After the independent review (`docs/PHASE2-REVIEW-REPORT.md`): the release gate (DM13) in `ops/migrate.mjs`, M5 and M7; `first_sent_at` and `assert_never_sent` (DM11); `destination_enterers` and `destination_choosers` (DM12); vouchers of held and outdated payments say they are not payable and name only the people who reviewed the destination shown.
- DM12 (register §12b) is `assert_destination_independent`, in verification, authorization, confirmation and the two reviews of a held payment.

---

## Phase 3 — Telebirr reference and voucher

**Database.** `payment_requests.telebirr_reference text` kept for history/compatibility; the authoritative per-installment reference lives
on the execution record (Phase 4). Unique index on `(source_account_id, telebirr_reference)` where not null: a Telebirr transaction
belongs to one wallet; scoping by wallet tolerates any reuse across wallets.

**Backfill.** Copy `bank_reference` into `telebirr_reference` for `payment_method = 'TELEBIRR'` requests; `bank_reference` untouched.
Duplicates under the new index are listed for manual review before the index is created (none can be guessed away).

**Voucher.** New `src/lib/telebirr-voucher.ts` (+ PDF, print, Excel) built on `loadVoucher` (`src/lib/voucher.ts`), titled as a Telebirr
transaction; `destination()` (voucher.ts line 40) extended for short codes and per-kind destinations. Status line: Authorized / Partly
executed / Executed / Paid, from execution records; "Executed" only after explicit confirmation.

**Cash and cheque vouchers (D8).** The existing payment voucher (print, PDF, Excel) gains a per-installment execution table: execution date,
executor, status, and for cheques the cheque number; for cash (R5) the recipient's full name, the confirmer and confirmation time, and the
receipt number when recorded. An installment shows "Executed" only after its confirmation (cash, Telebirr) or its execution record (cheque,
transfer). Title and access stay as today.

**Tests.** Copy keeps both values; duplicate rule; voucher text per state; never titled as a bank letter.

---

## Phase 4 — Installment-level execution (ledger)

**Current behaviour (confirmed).** `payment_request_funds_guard` (`20261111000000` line 170) reserves at `RESERVED`/`VERIFIED` and, at
`VERIFIED → AUTHENTICATED`, debits `current_balance` and releases `reserved_balance` by the full `total_amount`, writing one
`bank_balance_history` row with `request_id` (unique index `bank_balance_history_one_debit`). `record_execution` (line 249) only notes
cheque number / bank reference. Balance checks (`record_figure`, `20261107000000` line 229) subtract AUTHENTICATED requests not yet
`bank_processed_at`; reconciliation candidates are AUTHENTICATED requests (`recon_candidates`, line 363); Paid is set per request at lock.

**Database.**
- New `installment_executions`: `id`, `request_id`, `installment_id` (**unique**: at most one execution per installment, ever; after a
  reversal the installment is closed and the replacement is a new installment, D7 as refined by N3 and O3), `amount`,
  `executed_on date`, `executed_by`, `confirmed_by`, `confirmed_at`, `payment_method` (copied), `bank_reference`, `telebirr_reference`,
  `cheque_no` (cheque), `cash_recipient_name`, `cash_receipt_no` (cash, R5), `source_account_id`, destination snapshot, `debit_entry_id`,
  `credit_entry_id` (internal only),
  `bank_processed_at/by`, `balance_check_id`, `paid_at`, `documentary boolean` (legacy, D6), `legacy_prepaid boolean` (IC1),
  `emergency_payment_id` (Phase 6a), `created_at`.
  Checks: `amount` = the installment's `amount` (enforced by a trigger reading `payment_installments`, since a check constraint cannot read
  another table); `documentary` and `legacy_prepaid` rows have no `debit_entry_id`/`credit_entry_id`; all other rows have a `debit_entry_id`.
- **Installment class and state (I2, O1, O3, U6, U7).** `payment_installments` gains `installment_class` (`EXECUTABLE`,
  `LEGACY_DOCUMENTARY`, U6), `approval_status` (`DRAFT`, `AWAITING_APPROVAL`, `APPROVED`; NULL for `LEGACY_DOCUMENTARY`, by check),
  `state` (`ACTIVE`, `EXECUTED`, `REVERSED`, `DELETED`), `planned_by`, `planned_at`, `approved_by`, `approved_at`,
  `replaces_installment_id` (the reversed installment a replacement stands for, O3). `EXECUTED` and `REVERSED` are set only by
  `execute_installment` and `reverse_execution`; `DELETED` only by `delete_installment`. Rows are never physically deleted.
  `LEGACY_DOCUMENTARY` rows (historical installments of `legacy_debited` requests) are never planned, edited, approved or executed through
  the functions below, never trigger a debit or a letter, are excluded from both calculations, and are labelled "Legacy (documentary)" on
  every screen, voucher and report.
- **Planning (O1, O2, O4, U7).** New `plan_installment(request, amount, planned_date, replaces, expected_version)`: Accountant of the debtor
  company (`payment_request:create`); refused for a REJECTED or CANCELLED request; on a `legacy_debited` request it is allowed only for a
  genuinely outstanding obligation of a **classified** `legacy_obligations` row (IC1, T1), never for an unclassified obligation or a legacy
  documentary installment, and the planned and executed new installments of the obligation may never exceed its verified outstanding
  amount; `amount > 0`
  and `amount ≤ planning_capacity(request)` under the request row lock; inserts `ACTIVE` with `approval_status = DRAFT` while the request
  is not yet authorized (DRAFT, RESERVED or VERIFIED) and `AWAITING_APPROVAL` once it is AUTHENTICATED; returns both calculations for
  display. No rule requires the installments to add up to the Net Payment (O2):
  `assert_submittable`'s "installments total = request total" condition is removed and replaced by "active planned + effective executed ≤
  Net Payment" (enforced by `plan_installment`, `edit_installment` and an integrity check). Installments captured on the draft request form
  are stored the same way, as `DRAFT` (U7).
- **Legacy obligation classification (T1).** New `legacy_obligations`, one row per legacy obligation, created by the migration for every
  `legacy_debited` request (`03` §7): `request_id`, `obligation_amount`, `historical_debit_count` and `historical_debit_total` (ledger
  facts read from the request's legacy `bank_balance_history` rows at migration, never typed), `classification` (`LEGACY_ALREADY_DEBITED`,
  `LEGACY_NOT_DEBITED`, or NULL while unclassified), `review_flags` (missing evidence, evidence conflicting with the ledger facts, more than
  one historical debit, other ambiguity), `outstanding_amount` (verified; NULL until recorded), `basis` (summary of the verified historical
  payment records), evidence attachments `LEGACY_PAYMENT_RECORD` and `LEGACY_BANK_EVIDENCE`, `classified_by` (Accountant of the debtor
  company; System Administrator per §1a), `classified_at`. Function `classify_legacy_obligation(obligation, classification,
  outstanding_amount, basis, evidence)`: refused without bank evidence; refused, and the obligation flagged for review instead, when the
  evidence conflicts with the ledger facts (`LEGACY_ALREADY_DEBITED` with no historical debit row, `LEGACY_NOT_DEBITED` with one, or more
  than one historical debit row). A classification is never set by the migration or by default, and a correction is a new superseding row
  (`supersedes_id`), audited `LEGACY_OBLIGATION_CLASSIFIED`. The verified outstanding amount may never exceed the obligation amount less the
  amount the evidence shows was already paid. The Verifier's approval of each new installment planned against the obligation is the
  required installment approval (I2).
- **`LEGACY_NOT_DEBITED` obligations (T1): new authorization.** `start_legacy_reauthorization(obligation)` (Accountant of the debtor
  company), allowed only for a classified `LEGACY_NOT_DEBITED` obligation with an outstanding amount: the request returns to `RESERVED` and
  `payment_request_funds_guard` reserves the outstanding amount; it is then verified and authorized again under the normal rules (Verifier,
  then Authorizer, separation of duties for business users) before any installment against it can be approved. Its earlier approval
  history is kept unchanged.
- **Drafts (U7, IC8).** A `DRAFT` installment cannot be approved (`approve_installment` refuses it) or executed (`execute_installment`
  refuses anything not `APPROVED`). In the `VERIFIED → AUTHENTICATED` transaction, every `ACTIVE` `DRAFT` installment of the request moves
  **automatically** to `AWAITING_APPROVAL` (audit `INSTALLMENT_ACTIVATED`); a Verifier's approval is still required before execution.
  Drafts count as active planned installments (planning capacity) and never reduce the remaining payment amount. Drafts of a REJECTED,
  CANCELLED or otherwise closed request are never activated, stay `DRAFT` (history) and can never be approved or executed. On a
  destination-change return, see Phase 2 (IC9).
- **Editing (O3).** New `edit_installment(installment, amount, planned_date, expected_version)` and `delete_installment(installment, reason,
  expected_version)`, same permission as planning, under the request row lock:
  - `DRAFT` or `AWAITING_APPROVAL`: amount change allowed when `new amount ≤ planning_capacity + old amount`; delete sets `DELETED`
    (excluded from capacity, row kept);
  - `APPROVED`, not executed: an amount change sets `approval_status = AWAITING_APPROVAL` and clears `approved_by/at` (fresh Verifier
    approval required); the capacity check is the same; the withdrawn approval is kept in the audit entry;
  - `EXECUTED` or `REVERSED`: refused (trigger as well as function);
  - every change writes `INSTALLMENT_EDITED` / `INSTALLMENT_DELETED` with old and new values and the withdrawn approval, if any.
- **Approval (I2, O4).** New `approve_installment(installment, expected_version)`: new permission `installment:approve`, granted to
  `FINANCE_MANAGER` (the Verifier function since the 2026-10-27 role refactor; `VERIFIER` is a historical name and receives no grant, H1)
  and to `OWNER_FM` as part of its Finance Manager permissions, and **never** to `OWNER`; System Administrator per §1a; refused unless the request is `AUTHENTICATED` (verified and authorized, O4) and the installment is `ACTIVE` and
  `AWAITING_APPROVAL` (never `DRAFT`, U7); refused when `approved_by = planned_by` for a business user; refused (I2, H1) when the approver holds the
  Authorizer function (`payment_request:authenticate`) in the request's company through any role, so an `OWNER_FM` holder, or a user
  holding both `OWNER` and `FINANCE_MANAGER`, never approves an installment (both refusals by trigger as well as function; an active System
  Administrator is exempt, SA, U3); the approval audit entry records the approver's roles in the company; posts nothing,
  changes no balance, no reservation and neither calculation. An executed installment's amount never changes (trigger), so the amount an
  execution must match cannot move underneath it.
- **Two calculations (I1, O1).** One SQL function each, used by every screen, check and report; never stored as an input and never entered
  by a user:
  - `remaining(request) = total_amount − Σ amount of the request's executions that have no reversal`;
  - `planning_capacity(request) = remaining(request) − Σ amount of the request's ACTIVE EXECUTABLE installments` (draft, awaiting approval
    or approved, not executed; legacy documentary installments excluded, U6).
  An execution moves its installment from `ACTIVE` to `EXECUTED`, so its amount leaves the planned sum as it enters the executed sum (no
  double deduction). A reversal sets the installment `REVERSED` (not active) and removes the execution from the executed sum, so both
  calculations rise by the amount. Installment approval changes neither. `total_amount` is the request's Net Payment (after VAT and
  withholding, as the tax report's "Net payment ETB" column already reads it).
- `bank_balance_history.execution_id uuid REFERENCES installment_executions`; entry kind `TRANSFER_IN` added;
  replace `bank_balance_history_one_debit` with: unique `(request_id)` where `execution_id IS NULL AND request_id IS NOT NULL` (legacy rows),
  unique `(execution_id)` where `entry_kind = 'PAYMENT'`, unique `(execution_id)` where `entry_kind = 'TRANSFER_IN'`. Entry kinds
  `REVERSAL`, `RECOVERY` and `CANCELLATION` are added with `reversal_id` / `recovery_id` references: unique `(reversal_id)` for
  `REVERSAL`, unique `(recovery_id, account_id)` for `RECOVERY` and `CANCELLATION`. X6 (below): kind
  `HOLD_RELEASE` (reserved − amount on the hold's account, current unchanged), with `reversal_id` and either `recovery_id` (confirmed
  recovery or cancellation) or `hold_release_id` (release after `NOT_RECOVERABLE`, Phase 4a); unique on each.
  `bank_balance_history_stamp` sets the kind from `execution_id` + direction instead of `request_id`.
- `payment_request_funds_guard`: the hold now covers `RESERVED`, `VERIFIED` and `AUTHENTICATED` with a remainder
  (the I1 remaining amount). `VERIFIED → AUTHENTICATED` moves no money (still checks approvers recorded, account active, reservation as
  approved).
- **Shortfall block and alerts (X5). Existing behaviour, kept.** Confirmed in the current code: `company_bank_accounts.shortfall_amount` is a
  stored generated column (`GREATEST(reserved − current, 0)`); `payment_request_funds_guard` (`20261111000000`) refuses every new or larger
  reservation on an account with `shortfall_amount > 0`, under the account row lock, for every company, every account kind, shared or
  not, before the available-balance check; `note_shortfall` (`20261107000000`) audits `ACCOUNT_SHORTFALL_DETECTED` and queues
  `ACCOUNT_SHORTFALL` when a shortfall appears or grows; `outbox_recipients` sends it to the Finance Managers of every company with live
  access. Tests: `tests/phase1.test.ts`, `tests/payees.test.ts`. What X5 adds:
  - `reverse_execution` calls `note_shortfall` after restoring the reservation, so a shortfall it causes or enlarges is audited and alerted
    the same way; no second shortfall event or stored figure is introduced.
  - `start_legacy_reauthorization` passes through the same guard, so it is refused as Finance decided.
  - **Resolution audit (new):** the transaction that brings `shortfall_amount` from above zero to zero writes `ACCOUNT_SHORTFALL_RESOLVED`
    (account, ledger entry, actor, time), which also records the release of the block; today nothing records it.
  - **Notification audit (new):** today an alert is only an outbox event and in-app copies; delivered outbox events are purged after six months
    (`20261110000300_outbox_retention`) and `ACCOUNT_SHORTFALL_DETECTED` names no recipient. To keep the notifications in the audit history, as
    Finance decided, the fan-out writes `ACCOUNT_SHORTFALL_ALERTED` (account, shortfall, recipients, time). The existing audit event belongs to
    the account's owner company; whether the other companies using a shared account can read it was not checked and is left to design review.
  - **Alert recipients:** `company_role_users` matches the role code, so holders of the custom `OWNER_FM` role alone are not alerted today;
    because H1 gives them Finance Manager permissions, the recipient query includes them.
  - **Unshared accounts (P1, Finance-approved):** the existing block applies to every account in shortfall, shared or not, and no setting relaxes it
    (the setting `shortfall_block_unshared` of an earlier draft is superseded and not built). It triggers on a shortfall (reserved above
    current), not on a negative available balance alone. Reservations already held, verification, authorization and reducing a reservation
    are not blocked, as today.
- New `execute_installment(request, installment, expected_version, executed_on, details, confirm boolean)`: Accountant of the debtor company
  (`payment_request:create`; System Administrator per §1a); request AUTHENTICATED; for a `legacy_debited` request only an executable
  installment planned against a classified `legacy_obligations` row (IC1, T1): for `LEGACY_ALREADY_DEBITED` the execution posts **no**
  debit (`legacy_prepaid = true`, no `debit_entry_id`, by check), so the obligation is never debited twice; for `LEGACY_NOT_DEBITED` (after
  the new authorization above) the execution posts **exactly one** debit like any new execution; in both cases a bank-originated execution
  gets a new company-specific letter number; refused for an unclassified or review-flagged obligation; installment belongs to the
  request, is `EXECUTABLE`, `ACTIVE` and `APPROVED` (I2, O5, U7) and has no execution; refused while an emergency registration linked to
  the request has an unresolved emergency discrepancy (Phase 6a, IC6); refused for a replacement request after closure (X6,
  below) until its reversal's recovery status is `FULLY_RECOVERED` or `CANCELLATION_CONFIRMED`, or the P3 exception holds; its amount does not exceed the remaining amount (I1, checked under the
  request row lock) or the account's current balance (the check `payment_request_funds_guard` makes today at authorization moves here with the
  debit; it also holds during a shortfall); sets the installment `EXECUTED`;
  the amount is the installment's approved amount (no amount parameter is accepted, so partial, split or over-execution cannot be expressed);
  source active; route valid. Method rules: `TELEBIRR` requires a reference, the execution date and `confirm = true`; `CHEQUE` requires
  the cheque number and date; `CASH` requires the actual payment date, the recipient's full name (non-blank) and `confirm = true`, with the
  receipt number optional (R5); `TRANSFER` requires the date and allows the bank reference later. Without `confirm = true` a Telebirr or
  cash call is refused and nothing is stored. Cheque calls take no confirmation (A2).
- **Bank-originated (A1, Option A):** for `TRANSFER`, the letter preconditions (issuer's approved template, configured company abbreviation
  (O8, U4) and register, Amharic bank name) are checked first; then, in one transaction, the execution is recorded, the source is debited, the letter number is allocated
  and the letter record is written; the PDF is stored in private storage inside that transaction with the same rollback-and-cleanup rule as
  logo uploads (a storage failure rolls everything back; a lost commit reply is checked before cleanup). The execution's status is
  "instruction issued"; it becomes "processed by the bank" only through the balance-check tick and "paid" only through the locked week. `confirmed_by`/`confirmed_at` are set by the function from the session, never from input.
  Table checks: `CASH` rows have `cash_recipient_name`, `confirmed_by`, `confirmed_at`; `TELEBIRR` rows have `telebirr_reference`,
  `confirmed_by`, `confirmed_at`; `CHEQUE` rows have `cheque_no`.
- Optional cash evidence (R5): the existing `attachments` table gains `execution_id` and a kind `CASH_EVIDENCE`, stored through the existing
  private storage and validation (`src/lib/attachments.ts`: PDF, PNG or JPEG, up to 10 MB, real-content check), uploaded by the executing
  Accountant, readable by whoever can read the request. Locks the request row, then accounts in id order (existing lock
  order: request before account), debits current and reserved by the amount, writes the PAYMENT row (and the TRANSFER_IN row for internal
  transfers, Phase 7), inserts the execution, audits, notifies.
- New `record_documentary_execution(request, installment, executed_on, details)` (documentary installments create no debit and no letter, T1): only for `legacy_debited` requests (D6); records an
  installment that was **actually executed** (actual date and details required, and for cash the R5 confirmation); same one-per-
  installment and exact-amount rules; posts nothing; may carry the reference of an original historical letter. Legacy installments are
  `LEGACY_DOCUMENTARY` and need no Verifier approval (U6). It never posts a debit, never creates an execution that moves money and never
  generates a letter (IC1).
- Cash executions are bank-processed at execution (cash leaves when it is paid out, as today's "authenticated cash payment not marked as
  processed" rule assumes); cheque and transfer executions are processed by the balance-check tick, as today.
- **Reversal (N3).** `installment_executions` rows are immutable (trigger refuses DELETE and every UPDATE except: the processed and paid
  markers set by the balance check and reconciliation, and adding a bank reference that was still empty on a transfer execution, which the
  approved table allows "later"; each such change is audited, and no other field, including amount, date, actor or destination, can change).
- **Reversal (N3, C3, C4, C5, C5a).** New `execution_reversals`: `id`, `execution_id` (unique: an execution is reversed at most once), `reason`
  (required), `reversed_by`, `reversed_at`, `reversal_entry_id`, `amount` (= the execution amount). For X5 and X6 it also records, set by the function inside the reversal transaction and never from input: `reservation_account_id`
  and `restored_reservation` (the reservation restored, 0 when the execution consumed none, C5a), the account's `current_after`,
  `reserved_after`, `available_after` and `shortfall_after` (= GREATEST(reserved − current, 0)) once the restoration is applied, and
  `request_closed_at_reversal` (true when the request, or for a linked emergency execution the linked normal request, was `CANCELLED` or
  `REJECTED`; then `restored_reservation` is that reversal's **reservation hold**). Function
  `reverse_execution(execution, reason, expected_version)`: new permission `execution:reverse`, granted **only** to `FINANCE_MANAGER` and to `OWNER_FM` (its Finance Manager permissions, H1), for
  requests of a company where the caller holds it (System Administrator per §1a); no second approval (C3). Allowed whether or not the
  execution is bank-processed and whether or not its week is locked (C4). Effects, in one transaction (request row lock, then accounts in
  id order):
  - the reversal record is inserted; the installment is set `REVERSED` (closed: no further execution, no planning capacity consumed, O1);
    the request's remaining amount and its planning capacity both rise by the execution amount (I1, C5, O1);
  - one `bank_balance_history` row of new kind `REVERSAL` restores the reservation of that amount on the account whose reservation the
    execution consumed (the source account; for a linked emergency execution, the linked request's debit account, Phase 6a) (reserved + amount;
    **current unchanged**, C5), **only to the extent the execution consumed a reservation** (C5a, approved): an execution that consumed none (a
    `legacy_prepaid` execution of a `LEGACY_ALREADY_DEBITED` obligation, or an emergency execution with no linked request) gets no
    `REVERSAL` row, so no reservation is created that never existed; the request's remaining amount (or, for a legacy obligation, its
    outstanding amount) is still restored, while an unlinked emergency execution restores no normal request's remaining amount (M1, Phase
    6a), and recovery rules apply unchanged. When funds are short (X5, Finance-approved Option A) the consumed reservation is restored **in full** (never more, C5a)
    whatever the resulting available balance, and the reversal is never refused for insufficient funds; the current balance is
    unchanged; `available_after` and `shortfall_after` are recorded on the reversal; `note_shortfall` then audits and
    alerts a shortfall that appeared or grew, and the existing block applies while it lasts (above). The
    restoration and the figures are computed in exact `NUMERIC` under the account row lock, so a concurrent submission commits either
    before the reversal (and is counted in it) or after (and sees the shortfall);
  - no other row is changed: the original execution, its `PAYMENT` (and `TRANSFER_IN`) rows, its letter, its processed and paid markers and
    any locked week and reconciliation lines stay exactly as they are. The `REVERSAL` row is dated now, so a reversal of an execution from a
    locked week falls into the **current open period** as an adjustment (C4);
  - internal transfers: no entry on either side beyond the source reservation (C5); money moves back only through a confirmed recovery;
  - documentary executions (D6): no balance entry at all; the reversal withdraws the record only;
  - emergency executions: Phase 6a (M1);
  - an execution whose request (or linked normal request) has since been cancelled or rejected (X6, Finance-approved Option B; `07` §4, §7):
    the request's state is not changed (no function reopens it); its `remaining()` rises by the amount as for any reversal (C5), but
    outstanding figures exclude closed requests (Phase 7); the restored reservation (C5a; in full, X5), written by the same `REVERSAL` row,
    is the reversal's **reservation hold**: `request_closed_at_reversal = true`, no installment can consume it, and it stays in the account's
    reserved balance until `HOLD_RELEASE` rows reduce it (Phase 4a). Audit `RECOVERY_HOLD_CREATED`. Today's `wf_reject` accepts only a
    VERIFIED request (by the Owner) and `wf_cancel` only DRAFT, SCHEDULED, RESERVED and VERIFIED; both must release only the **remaining**
    reservation of a request with executions, and cancelling an authorized request is new.

  **Replacement requests after closure (X6).** `payment_requests.replaces_reversal_id uuid REFERENCES execution_reversals` (NULL otherwise):
  set when an Accountant of the debtor company creates the request, only for a reversal with `request_closed_at_reversal = true`;
  immutable afterwards; audit `REPLACEMENT_REQUEST_LINKED`. Otherwise an ordinary request: submitted (reserving its Net Payment, subject to
  the shortfall block), verified, authorized, planned and approved under the normal rules (O4, I2; no approval inherited). **Several may
  reference one reversal.** Submission, and any increase of the amount, locks the reversal row and is refused when the cumulative
  replacement amount would exceed the cap (P11, Finance-approved): the lower of (a) the reversed execution amount still eligible after confirmed
  recoveries and previous allocations and (b) the remaining outstanding underlying obligation; one cap over all linked requests, never reset per
  request. (a) = reversed amount − confirmed recoveries − previous replacement allocations (P14.1): a confirmed recovery reduces the cap and never raises
  it; a `CANCELLATION` is not a recovery and leaves it unchanged. (b) = `remaining_obligation` (P14.5, below). The cap is checked at submission, on every
  increase **and at execution**, under the reversal row lock (technical consequence of "must not exceed"); a recovery is never refused because of it, and a
  replacement request left above the cap cannot be executed until it is reduced or cancelled. Cumulative
  amount = Net Payment of each linked request that is not CANCELLED or REJECTED, plus the effective executions of those that are. Cancelling
  a replacement releases its own reservation only, never the hold. `execute_installment` and `record_emergency_execution` (Phase 6a) refuse
  its execution until the reversal is `FULLY_RECOVERED` or `CANCELLATION_CONFIRMED`, read under the reversal row lock, **or (P3, Finance-approved)** it is
  `NOT_RECOVERABLE` with a complete `not_recoverable_clearances` record (Phase 4a): formal classification, required Finance approval and completed
  accounting treatment (off until P4 is resolved, P14.6). The normal submission, verification, authorization and installment approval apply in every
  case. A replacement never executes while recovery is pending or partial (P14.3), and after full recovery the linked route is closed (P14.2).

  **Paying again and the recovery-case lock (P14; built with Phase 4a).**
  - New `underlying_obligations`: one row per obligation; the original request carries it and every request that pays it carries the same
    `obligation_id`, so the rules follow the obligation and not the request ID. `remaining_obligation` = original amount − Σ effective executions paid
    to the correct beneficiary (a reversed execution never counts; a recovery or reversal alone never reduces it), over original valid payments, linked
    replacements, recovered-portion requests and requests after full recovery.
  - `payment_requests.recovery_class` (`LINKED_REPLACEMENT`, `RECOVERED_PORTION`, `AFTER_FULL_RECOVERY`, NULL otherwise) with `original_request_id`, `reversal_id`
    and `recovery_case_id`; required together, immutable after submission, audited `RECOVERY_REQUEST_CLASSIFIED`.
  - `RECOVERED_PORTION`: Σ amounts of these requests ≤ confirmed recoveries of the case, confirmed before submission. `AFTER_FULL_RECOVERY`: only while the case is
    `FULLY_RECOVERED`. Both also ≤ `remaining_obligation` less other open requests of the obligation. Neither reuses the original request or its reservation:
    each reserves on its own submission.
  - **Lock:** submitting any request, or raising its amount, locks the obligation row and then the reversal row; while a case of that obligation is pending or
    partial, an unclassified request of the same obligation is refused. Enforced by a trigger on `payment_requests` as well as the server. When the
    case becomes `FULLY_RECOVERED`, an open linked request is cancelled in the same transaction, releasing its own reservation only.
  - Not built until settled: recognizing an undeclared request of the same obligation (P18); reopening after such a request (P19).

  On a request that is still open, a replacement is a **new installment** (O3): the Accountant plans it with `plan_installment(…, replaces = the reversed installment)`, a
  Verifier approves it (fresh approval; never inherited from the reversed installment) and it is executed through `execute_installment` as
  a new execution; for bank-originated transfers it gets a **new** letter number (the original letter stays, marked "superseded by
  reversal", and its number is never reused).
- **External recovery (C6, O6, O7).** New `execution_recoveries`: `id`, `reversal_id`, `outcome` (`RECOVERY`, `CANCELLATION`,
  `NOT_RECOVERABLE`, `REOPENED`), `amount`, `outcome_date`, `reference` (where applicable), `receiving_account_id` (`RECOVERY` only, O7),
  `reason` (required for `NOT_RECOVERABLE` and `REOPENED`), `evidence_attachment_id` (required for `RECOVERY`, `CANCELLATION` and
  `NOT_RECOVERABLE`; existing `attachments` with kind `RECOVERY_EVIDENCE`, same private storage and validation as cash evidence),
  `confirmed_by`, `confirmed_at` (both from the session), `balance_entry_id` / `counter_entry_id`, `note`. Rows are immutable. Function
  `record_recovery_outcome(reversal, outcome, amount, date, reference, receiving_account, reason, evidence, confirm boolean,
  expected_version)`: permission `execution:recovery_confirm`, granted only to `FINANCE_MANAGER` and `OWNER_FM` (H1; System Administrator per §1a); refused
  without the required evidence or reason, or without `confirm = true` (nothing stored). Under the reversal row lock:
  - `RECOVERY`: `amount > 0` and `Σ confirmed recoveries + amount ≤ reversal amount`; the receiving account is required and must be active
    and either legally owned by the company entitled to the recovery (`account_owner_company()`) or accessible to it through
    `company_bank_account_access` (O7). **Entitlement (U9)** follows the original payment's funding responsibility: the entitled company is
    the request's single funding company, `debtor_company_id` (IC10), stored on the row as `entitled_company_id`, never derived from the
    source account's owner or from the receiving account. No multi-company funding allocation exists in this feature (IC10). Posts a
    `RECOVERY` credit on the **receiving** account only (current + amount; the source is never credited
    unless it is the receiving account), counted as incoming until that account's balance check ticks it received and matched in that
    account's reconciliation as a known deposit (`04` §9). The record keeps `reversal_id`, and through it the original execution. Internal
    transfers: also a `RECOVERY` debit on the destination, in the same transaction. X6: when the reversal
    carries a hold, the same transaction writes one **separate** `HOLD_RELEASE` row, linked to this recovery, on the hold's account
    (`reservation_account_id`) for the **proportional** part (`04` §9), whichever account received the money (O7); audit `RECOVERY_HOLD_RELEASED`.
  - `CANCELLATION`: only when the original execution was never bank-processed and the reversal has no recovery rows; amount = the reversal
    amount; posts a `CANCELLATION` credit on the source (current + amount) and the original execution stops counting as outstanding
    (derived from the confirmed cancellation; the execution row itself is not updated). Internal transfers: the destination's credit is
    taken back and its in-transit amount cleared. Cash executions are processed at execution, so they can only be recovered, never cancelled.
    X6: a reversal's hold is released in full by a `HOLD_RELEASE` row in the same transaction.
  - Hold (X6): `NOT_RECOVERABLE` itself posts nothing, as O6 requires; the remaining hold is released only by the separate step of Phase 4a (P10).
    `REOPENED` re-creates no hold (P5, open). Outstanding hold = `restored_reservation − Σ HOLD_RELEASE` (view `reversal_recovery_holds`),
    never negative.
  - `NOT_RECOVERABLE` (O6, U2): reason and evidence required; amount = the outstanding recovery at that moment; posts **nothing** in
    `bank_balance_history` (no balance increase, no recovery credit; the money is already out of the balance); the amount is reported as
    a **recorded financial loss / write-off** in ABIG FMS reports (view `execution_recovery_status.written_off_amount`, Phase 7 reports).
    **Initial release:** the F1 journal feature is deferred, so no `WRITE_OFF` event and no journal entry is written and no account mapping exists; the
    classification row with its reason and evidence is the record. (Design kept for the next update: one `recovery_accounting_events` row, kind
    `WRITE_OFF`, outstanding amount only, debit role "Unrecoverable payment loss", credit role "Recovery receivable".)
  - `REOPENED` (O6, U8): a new audited row with a reason, naming the closing row(s) it reopens (`reopens_recovery_ids`):
    - after `NOT_RECOVERABLE` (O6): reason required; no bank balance entry; the amount stops being reported as written off. (The
      accounting counterpart of withdrawing a recorded write-off belongs to the deferred F1 journal feature.)
    - after `FULLY_RECOVERED` or `CANCELLATION_CONFIRMED` (U8, F2): reason **and evidence** required; the reopened outcome rows, their
      `bank_balance_history` entries and every original bank transaction stay unchanged, and **no** bank balance changes; the view
      restores the outstanding recovery without the reopened rows. For each reopened row whose amount was recognized as recovered, one
      `recovery_accounting_events` row of kind `RECOVERY_CORRECTION` (amount = the recognized amount, linked to the reopened row) records
      the separate, auditable correction entry F2 requires; it names no account, and no mapping is invented (F2).
    The status then follows the recalculated outstanding amount (`PENDING` or `PARTIALLY_RECOVERED`). Later records need their own
    evidence and confirmation.
  - Otherwise, after `FULLY_RECOVERED`, `CANCELLATION_CONFIRMED` or `NOT_RECOVERABLE` further rows are refused.

  View `execution_recovery_status`: `outstanding_recovery = reversal amount − Σ RECOVERY amounts − CANCELLATION amount` (outcome rows
  reopened by a `REOPENED` row excluded), `written_off_amount` (= outstanding recovery while `NOT_RECOVERABLE`, U2), and status
  `PENDING` (no row, or reopened with no recovery), `PARTIALLY_RECOVERED`,
  `FULLY_RECOVERED`, `CANCELLATION_CONFIRMED`, `NOT_RECOVERABLE` (from the latest closing or reopening row). No status is set by the
  reversal itself, and no screen, voucher or report shows a payment as cancelled, refunded, returned, recovered or reversed externally except
  from a confirmed row.
- **Execution-level VAT and withholding allocation (T3a).** New `execution_tax_allocations`, immutable: `id`, `execution_id`,
  `allocation_request_id` (the request whose original values are allocated: the execution's own request, or for a linked emergency
  execution the linked normal request), `kind` (`ALLOCATION`, `ALLOCATION_REVERSAL`), `net_share` (the execution amount), `vat_allocated`,
  `withholding_allocated` (numeric, two decimals), `is_final_residual` boolean, `reversal_id` (for `ALLOCATION_REVERSAL`), `allocated_at`
  (the period date). Unique `(execution_id, kind)`. Written only inside `execute_installment`, `record_emergency_execution` and
  `reverse_execution`, under the allocation request's row lock:
  - **On an effective execution** (never at planning, approval or any other unexecuted state): `vat_allocated` = original VAT × amount ÷
    original Net Payment, rounded **ROUND_HALF_UP to two decimal places** (T3b), and the same for withholding. Arithmetic is exact
    (`NUMERIC`, never `float`/`double precision` in SQL or `number` arithmetic in TypeScript for these values). To apply ROUND_HALF_UP to the
    exact quotient rather than to an intermediate rounded division, the function computes in santim as integers: with V, A and N the
    original VAT, the execution amount and the original Net Payment in santim, allocated santim = (2·V·A + N) div (2·N) (all positive, so
    this is ROUND_HALF_UP). The same function serves emergency and normal executions. If, after this execution,
    the effective executions of the allocation request equal its Net Payment, this is the **final execution**: it receives instead
    `original VAT − Σ net allocations of the other effective executions` (and the same for withholding), with `is_final_residual = true`,
    so the cumulative allocations equal the originals exactly.
  - **Ceiling:** a non-final allocation is limited to the original total less the allocations already effective, so cumulative effective
    VAT and withholding can never exceed the request-level originals and the final residual is never negative; an execution is never refused
    because of allocation rounding. The integrity check lists any breach.
  - **On a reversal:** one `ALLOCATION_REVERSAL` row with the negated amounts of the reversed execution's `ALLOCATION`, dated now (current
    open period, C4); the original `ALLOCATION` row is never changed. If the reversed execution carried the residual, the next execution
    that brings the effective executions back to the Net Payment becomes the new final execution and receives the new residual.
  - **On a replacement:** the replacement execution gets its own `ALLOCATION` as a new effective execution; because the reversed
    execution's allocation is cancelled by its `ALLOCATION_REVERSAL`, nothing is allocated twice.
  - The request-level `total_amount`, `vat_amount` and `withholding_amount` are never written by any of this.
  - Unlinked `EMERGENCY` requests are allocated from their own entered values (their single execution is final and takes everything);
    for a linked emergency execution the `EMERGENCY` record's VAT and withholding fields are filled from its allocation, never entered.
  - **Legacy obligations (T3c):** `execute_installment` writes **no** `execution_tax_allocations` row for any execution of a legacy
    obligation, whether `LEGACY_ALREADY_DEBITED` or `LEGACY_NOT_DEBITED` (check: an allocation's request may not be `legacy_debited`);
    nor does `record_emergency_execution` for an emergency payment linked to a legacy request, whose `EMERGENCY` record then carries no
    separately reported VAT or withholding (the legacy per-request row covers it; the emergency payment stays visible in payment and
    expense reports; totals: X2).
    Legacy requests keep their per-request VAT and withholding report row. A `LEGACY_NOT_DEBITED` re-authorization (above) never creates a
    second per-request row and never changes the request's original Net Payment, VAT, withholding or the original authorization date used
    by that row (the original authorization timestamp is preserved for reporting), so the request never moves into another reporting
    period; the re-authorization is recorded in the approval history alongside the original.
  Audit `EXECUTION_TAX_ALLOCATED`, `EXECUTION_TAX_ALLOCATION_REVERSED`.
- Audit additions: `INSTALLMENT_PLANNED` (amount, both calculations shown), `INSTALLMENT_ACTIVATED` (IC8), `INSTALLMENT_APPROVAL_INVALIDATED` (IC9), `INSTALLMENT_EDITED` (old and new values, withdrawn
  approval), `INSTALLMENT_DELETED` (values, reason), `INSTALLMENT_APPROVED` (approver), `EXECUTION_REVERSED` (original execution, reason,
  entry, open period), `EXECUTION_REPLACED` (reversed installment and replacement installment), `RECOVERY_CONFIRMED` (with receiving
  account and entitled company), `INSTRUCTION_CANCELLATION_CONFIRMED`, `RECOVERY_NOT_RECOVERABLE_CONFIRMED` (with reason),
  `RECOVERY_REOPENED` (with reason, reopened rows and evidence where required); for X5 and X6: the existing
  `ACCOUNT_SHORTFALL_DETECTED`, new `ACCOUNT_SHORTFALL_ALERTED` and `ACCOUNT_SHORTFALL_RESOLVED`, `RECOVERY_HOLD_CREATED`,
  `RECOVERY_HOLD_RELEASED` (with the recovery row), `REPLACEMENT_REQUEST_LINKED`
  (each with amount, evidence where required, actor, time).
- Request completion: when the remaining amount is 0, the request is fully executed; Paid when every effective execution is matched in a
  locked week. A later reversal reopens the remaining amount; it never changes a locked week. (On a cancelled or rejected request the
  reopened amount is historical only and the request stays closed: X6, above.)
- Cancelling an authorized request with a remainder releases the remainder (`CANCEL_RELEASE` entry, existing kind); executed installments
  are untouched.
- **Request-level reconciliation of legacy requests (T1).** A legacy request's balance-check and reconciliation view shows three separate
  lines: the **historical debit** (its legacy `PAYMENT` row with `request_id`, if any), its **documentary records** (no money, never in a
  total) and its **new executions** (per execution: no debit for `LEGACY_ALREADY_DEBITED`, one debit each for `LEGACY_NOT_DEBITED`). Once
  an obligation is classified, the request-level outstanding item of the
  legacy request is reduced by the amounts carried by its new executions, which are outstanding and reconciled per execution instead; no
  amount is ever outstanding or reconciled both at request level and at execution level.
- `record_figure`: outstanding = executions not yet bank-processed and without a confirmed cancellation (plus legacy requests at request
  level, less the amounts carried by their new executions, D6, T1; a request whose obligation is classified `LEGACY_NOT_DEBITED` has no
  historical debit and so no request-level outstanding item, only its new executions);
  incoming in transit includes confirmed `RECOVERY` credits not yet ticked received; balance-check items reference executions and recoveries.
  A reversal alone changes neither (C5).
- `recon_candidates` / reconciliation lines reference executions; `wf_mark_paid` runs when the last execution of a request is matched.
- Integrity checks replaced: "authenticated request not debited exactly once" → "execution not debited exactly once"; "account whose
  reserved balance differs from its reserved and verified requests" → includes authenticated remainders of normal requests (an `EMERGENCY` request holds no reservation of its own, M1); "authenticated cash payment not
  marked as processed" → per cash execution; plus "execution amount differs from its installment", "more than one execution for an
  installment", "execution of an installment not approved by a Verifier", "installment approved by its planner or by a user without
  `installment:approve`", "installment approved by a user holding the Authorizer function in its company (I2, H1)", "installment approved before its request was authorized", "active planned plus effective executions above the
  Net Payment", "edited or deleted installment that was executed or reversed", "reversed installment still active", "reversal without a
  reservation-restoring `REVERSAL` entry, where the execution consumed a reservation", "`REVERSAL` entry for an execution that consumed no
  reservation", "reversal by a user without `execution:reverse`", "confirmed recoveries above the reversed
  amount", "recovery row without evidence or confirmation", "recovery credited to an account other than its receiving account", "receiving
  account neither owned by nor accessible to the entitled company", "recovery whose entitled company is not the request's funding
  company", "not-recoverable row with a balance entry", "reopened completed outcome
  without its `RECOVERY_CORRECTION` event", "draft installment approved or executed", "draft of an authorized request not activated",
  "approval kept on an installment of a request returned for destination review", "legacy documentary installment with an approval, a
  debit, an execution or a letter", "legacy-prepaid execution with a debit", "debit posted for a `LEGACY_ALREADY_DEBITED` obligation after
  go-live", "`LEGACY_NOT_DEBITED` execution without exactly one debit", "debits of a legacy obligation (historical plus new) above its
  amount", "new execution of an unclassified or review-flagged legacy obligation, or above its verified outstanding amount", "legacy request
  amount counted at both request and execution level", "emergency execution above the linked request's remaining
  amount", "cancellation of a
  bank-processed execution", "documentary execution with a ledger entry", "more than one debit for the same legacy obligation" (T1), "`EMERGENCY` request in a normal workflow state" (M1) and
  "Telebirr execution without a confirmation". For X5 and X6: the reserved-balance
  check also counts each reversal's outstanding hold; plus "reversal restoring less or more reservation than the execution
  consumed", "reversal that enlarged a shortfall without its `ACCOUNT_SHORTFALL_DETECTED` event", "shortfall detected without its notification audit", "shortfall cleared without `ACCOUNT_SHORTFALL_RESOLVED`", "reservation created on an account in
  shortfall", "execution of a replacement request with the cumulative amount above the cap of its reversal", "hold released in a different proportion than recovered",
  "recovery entry confirmed by a user without `execution:recovery_confirm`", "cancelled or rejected request whose
  state changed after a reversal", "`HOLD_RELEASE` without a confirmed recovery, cancellation or complete `NOT_RECOVERABLE` clearance, or above the outstanding hold",
  "replacement request linked to a reversal of an open request", "execution of a replacement request before its reversal was fully
  recovered or cancellation confirmed, without a complete `NOT_RECOVERABLE` clearance" and, in reports, "closed request's restored amount counted in outstanding-payable totals" and "the
  same obligation counted in outstanding-obligation totals by both a closed request and its replacement". (Permission checks in these
  integrity checks count the System Administrator as holding every permission, §1a.)
- `payment_requests.cheque_no` (request level) stays for legacy requests; new cheques are recorded per execution. `record_execution` keeps
  working for legacy requests only.

**Backfill / compatibility.** `03-data-migration-and-compatibility.md` §7 (legacy debited requests, D6).

**Server/UI.** On the request page: "Plan installment" (amount input with the remaining payment amount and the amount available for new
planning shown beside it, read-only), "Edit" and "Delete" on installments awaiting approval, "Edit" on approved unexecuted installments
(with a warning that a fresh approval will be needed); "Approve installment" for Finance Managers (never for a user holding the Authorizer function, I2, H1), only once the request is authorized; "Record
execution" per approved installment (drafts shown as "Draft, not yet eligible for approval" until the
request is authorized, then automatically "Awaiting approval"; legacy documentary installments shown separately as "Legacy
(documentary)", never with an execute or letter action) (amount shown, not editable; date, reference, Telebirr success confirmation); "Reverse execution" for
Finance Managers and `OWNER_FM` holders (reason required); "Plan replacement" on a reversed installment; a recovery panel per reversal (records, receiving
account, entitled company, evidence, outstanding recovery, written-off amount, status, reopen). Totals: Net Payment / active planned / effectively executed /
paid / remaining payment amount / available for new planning, and separately per reversal: reversed / recovered / outstanding recovery /
written off. Account balances are never shown as part of a request's remaining amount. Balance-check and reconciliation screens list
executions and recoveries (each recovery under its receiving account). The account screens
and dashboard keep the existing shortfall chip and "Accounts in shortfall" panel and add a separate "Available balance negative" label,
never "below minimum buffer", which describes only the current balance; a submission refused by the shortfall block
says so and names the account; a closed request shows a restored amount as "Restored after closure (historical, not payable)" with its
reservation hold, the linked replacement requests and their cumulative amount against the limit; a replacement request shows its original request, the reversal and "Execution
waits for confirmed recovery or cancellation" until that status, or the P3 exception, is reached.

**RBAC.** Business-role grants (System Administrator per §1a holds all of them): planning, editing, deleting and execution: Accountant of
the debtor company (today's `record_execution` rule); never Verifier/Authorizer powers. Installment approval: `installment:approve`
(`FINANCE_MANAGER`, and `OWNER_FM` within its Finance Manager permissions; never `OWNER`; never the planner; never a user holding the
Authorizer function in the company, I2, H1). Reversal: `execution:reverse` (`FINANCE_MANAGER`, `OWNER_FM`). Recovery outcomes and
reopening (O6, U8): `execution:recovery_confirm` (`FINANCE_MANAGER`, `OWNER_FM`). `VERIFIER` is a historical role name and receives no
grant (H1). Separation of duties never restricts the System Administrator
(U3).

**Audit.** `INSTALLMENT_EXECUTED`, `INSTALLMENT_EXECUTION_FAILED`, `TELEBIRR_EXECUTION_CONFIRMED`, `CASH_HANDOVER_CONFIRMED` (recipient,
receipt number, confirmer, time), `CASH_EVIDENCE_ATTACHED`, `DOCUMENTARY_EXECUTION_RECORDED`, `AUTHORIZED_REMAINDER_RELEASED`, plus the
installment, reversal and recovery events listed above. Every event records the actor, including a System Administrator (§1a).

**Tests.** `05-test-plan.md` §6–§8 (X5, X6 and recovery: §6d).

---

## Phase 4a — Recovery module (RM, Finance-approved 2026-11-23)

A separate module (own navigation entry, server actions and database functions) over the Phase 4 reversal and recovery tables. It never
creates, submits or executes a replacement payment.

**Database.**
- New `recovery_cases`: one per reversal, opened in the reversal transaction: `reversal_id` (unique), `execution_id`, `request_id`,
  `debtor_company_id` (the request's, U9, IC10), `source_account_id`, `opened_at`. Links never change; status is read from
  `execution_recovery_status`, never stored.
- New `recovery_entries` (what an Accountant records): `case_id`, proposed outcome (`RECOVERY`, `CANCELLATION`, `NOT_RECOVERABLE`), amount,
  date, reference, receiving account, note, supporting attachments, `recorded_by`, `recorded_at`; immutable; a correction is a new
  entry. An entry changes **no** balance, hold, allocation or status.
- New `recovery_entry_reviews`: one per entry: `CONFIRMED` (with the `execution_recoveries` row it produced) or `RETURNED` (reason),
  `reviewed_by`, `reviewed_at`. Confirmation goes through `record_recovery_outcome` (Phase 4), so every C6, O6, O7, U8 and U9 check applies
  unchanged; a Finance Manager may also record and confirm directly, as C6 allows (P8, `01` §15 E).
- New `not_recoverable_clearances` (P3, P10): one per `NOT_RECOVERABLE` classification row: the classification, the required Finance approval (by, at, evidence) and
  the completed accounting treatment (confirmed by, at, evidence); immutable; superseded, never edited, when the case is reopened. Complete only
  when all three parts are recorded. It posts nothing. Who may record the approval and what evidences the treatment while the journal feature is
  deferred: P4; until clarified no business role is granted the permission and the function is switched off in the release configuration, for the
  System Administrator too.
- New `recovery_hold_releases`: release of the remaining hold: `reversal_id`, amount, the complete clearance, actor and time; writes `HOLD_RELEASE`; refused
  without a complete clearance. It also serves a hold whose replacement request was cancelled (P10); cancelling the replacement itself never releases it.

**Reporting (Finance requires it; the layout is proposed).** Recovery cases by debtor company, account, status and period: reversed, recovered,
cancelled, outstanding and written-off amounts, receiving account, remaining hold with each adjustment and release, entries awaiting
confirmation, evidence, reopenings, replacement requests and their cumulative amount. All figures come from the Phase 4 views; none is stored twice.

**RBAC.** New permission `recovery:record` (record entries and documents) for `ACCOUNTANT` (and `FINANCE_MANAGER`, `OWNER_FM`); confirming,
returning, reopening and hold release need `execution:recovery_confirm` (`FINANCE_MANAGER`, `OWNER_FM`); the parts of a clearance need `recovery:clear`, not granted (and the function off) until P4 is clarified; Accountants never hold it. Visibility
follows the request's existing record access. System Administrator per §1a.

**Audit.** `RECOVERY_CASE_OPENED`, `RECOVERY_ENTRY_RECORDED`, `RECOVERY_ENTRY_CONFIRMED`, `RECOVERY_ENTRY_RETURNED`,
`NOT_RECOVERABLE_CLEARANCE_RECORDED` (each part), `RECOVERY_NOT_RECOVERABLE_HOLD_RELEASED`, plus the Phase 4 recovery events.

**Tests.** `05` §6d.

---

## Phase 5 — Amharic toolkit

`src/lib/amharic/`: Ethiopian calendar conversion (Gregorian ↔ Ethiopian, leap years, Pagume), date formatting
`ቀን፡ {month} {day} ቀን {year} ዓ.ም`, amount in words (exact cents via `parseCents`) using the single wording table (`ሚያዚያ`, `ሚሊዮን`, D2),
branch phrase (`[name] ቅርንጫፍ`, Head Office `ዋና መስሪያ ቤት` without suffix, D5). **The wording table is data, not code (R1):** the functions
take the approved wording version (Phase 6) as input, so a wording change needs no rebuild. Also the **Noto Serif Ethiopic** font files in the repository
with their SIL Open Font Licence (D4). Pure functions, golden-value tests. No database change in this phase.

---

## Phase 6 — Templates, numbering and bank transfer letters

**Database.**
- `letter_templates`: `company_id`, `version`, `status` (`DRAFT`, `APPROVED`, `RETIRED`), `layout jsonb` (letterhead/footer assets,
  positions, paragraphs with placeholders per destination type), `paper` ('A4'), `approved_by`, `approved_at`, `created_by`. Approved
  versions immutable (trigger); any edit = new draft version.
- **Common wording (R1):** `letter_wording_versions`: `version`, `status`, `entries jsonb` (months, number words, ETB and santim, branch and
  Head Office wording, the R2 sentences), `proposed_by`, `proposed_at`, `approved_by`, `approved_at`, `approval_record`, `effective_from`; approved
  versions immutable, history kept, audited (`LETTER_WORDING_VERSION_PROPOSED`, `LETTER_WORDING_VERSION_APPROVED`). The first version holds the Finance-approved wording unchanged; no word is added that Finance has not
  supplied (billion). A template version names the wording version it was approved with and keeps using it until that template is approved
  again. **Later versions (P12, Finance-approved):** authorized Finance personnel propose (`letter_wording:propose`), a designated Finance approver approves
  (`letter_wording:approve`) before activation, and a version is never used before its approval and its effective date; existing letters and
  historical records never change. Interim until P15 is clarified: proposer and approver are two people, no role is granted either
  permission, and the function is switched off in the release configuration (for the System Administrator too).
- Letterhead assets in private storage (same validation and storage pattern as company logos, wider size limits).
- **Company abbreviation (O8, U4).** `companies.letter_abbrev text` (upper-case letters and digits, no whitespace or hyphen; unique across
  companies), `letter_abbrev_set_by`, `letter_abbrev_set_at`, `letter_abbrev_locked_at`. Created and maintained only by the System
  Administrator through `set_company_letter_abbrev` (`app_is_admin()`, U4); no Accountant screen or action writes it. It is **locked**
  (`letter_abbrev_locked_at` set) in the transaction that allocates the company's first normal letter number or registers its first
  emergency letter; after that `set_company_letter_abbrev` refuses every change.
- **Abbreviation correction (IC7, E1).** New `company_letter_abbrev_corrections`: `company_id`, `old_abbrev`, `new_abbrev`, `reason`
  (required), evidence attachment (required), `corrected_by` (System Administrator), `corrected_at`. One function,
  `correct_company_letter_abbrev(company, new_abbrev, reason, evidence)` (System Administrator, `app_is_admin()`): the System Administrator
  initiates and approves the correction in one audited action; no Finance Manager approval exists or is required (E1). It changes
  `companies.letter_abbrev` for letters generated afterwards only (prospective). Rows are immutable; audit `COMPANY_LETTER_ABBREV_CORRECTED`
  with old and new abbreviation, reason, evidence, actor, date and time. No function ever touches an issued number or a stored PDF (below). A company without a configured abbreviation cannot issue letters (checked with the other letter
  preconditions). Examples given in O8: `ASKU`, `BERB`, `DAILY`, `BEES`.
- `letter_number_registers (company_id, ethiopian_year, series, last_sequence)`, keyed `(company_id, ethiopian_year, series)`; series
  `PMS` (normal) or `EMG-PMS` (emergency, Phase 6a).
- `letter_numbers`: `company_id`, `ethiopian_year`, `series` (`PMS`), `company_abbrev` (snapshot), `sequence`, `number_text`
  (= `{company_abbrev}-PMS-{sequence padded to at least 3 digits}/{ethiopian_year}`, written by the allocation function, never by a user),
  `issued_on` (Ethiopian and Gregorian), `letter_id`, `recorded_by`, `recorded_at`, `cancelled_at/by/reason`. Unique `(company_id,
  ethiopian_year, series, sequence)` (per-company, per-year uniqueness, O8) and unique `number_text`. Every row is system-generated (C2):
  there is no `source` column, no `MANUAL` value and no user-supplied number text. There is no group-wide sequence and no
  `letter_number_series` configuration (the `ABIG-PMS` prefix is superseded by O8). Historical letters are never stored in the register.
  `number_text` is stored, never recomputed, so a later abbreviation change could never alter an issued number.
- `transfer_letters`: `execution_id`, `request_id`, `issuer_company_id`, `debtor_company_id`, `template_id`, `wording_version_id`, `number_id`, `letter_date`
  (Ethiopian and Gregorian), values snapshot, `object_key`, `sha256`, `generated_by`, `generated_at`, `superseded_at/by/reason`.
- Functions: `allocate_letter_number(company, year)` (lock register row `(company, year, 'PMS')`, next = max(recorded)+1, insert, compose
  `number_text` from the company's configured abbreviation; no function records a hand-issued normal number, C2),
  `approve_letter_template(template)` (Finance Manager of the company; new permission `letter_template:approve` granted to
  `FINANCE_MANAGER` and `OWNER_FM` (H1); System Administrator per §1a), `generate_transfer_letter(execution)` (all §8 preconditions).

**Server.** Renderer `src/lib/transfer-letter-pdf.ts` (pdfkit, Noto Serif Ethiopic embedded, A4) driven only by the template JSON; an
on-screen preview of the same content; a PDF download route following the voucher route pattern. **No DOCX output** (D1); the Word files in
`letter template/` are reference material only and are never read at run time. The four masters (D3) are built as template JSON from the
references: beneficiary bank/branch placeholders added where missing, the approved short-code paragraph in each, company letterheads and
names kept, Daily with `ቅርንጫፍ`. **Telebirr B2B (T4):** the short-code paragraph has a placeholder for the beneficiary's short code only;
no template has a registered-name placeholder, the renderer never prints a registered name, and letter generation never requires one. The
short code must pass `valid_short_code` (R4) before the letter is generated. One letter per execution. **Legacy letters (R6 narrowed by U6, IC1):** `generate_transfer_letter`
refuses every documentary execution and every `LEGACY_DOCUMENTARY` installment, so no number is consumed for them; original historical
letter references stay on the documentary records. A new authorized execution of an outstanding legacy obligation (Phase 4) is a normal
bank-originated execution: its letter is generated in the execution transaction with a **new** number from the same
`letter_number_registers` row and `allocate_letter_number` path as every other letter. No letter is generated to fill a historical
numbering gap, and historical numbers are never reused or altered.

**Start of numbering (A3, C2).** Configuration value `letter_numbering_start = 2026-11-21` (Ethiopian ህዳር 12, 2019) is the earliest date
the series may carry. Registers start empty for every company at go-live; the first allocation in a company/Ethiopian year returns 1
(`{abbreviation}-PMS-001/{year}`, e.g. `ASKU-PMS-001/2019`); the year is the Ethiopian year of the letter's generation date, so the first
letter on or after መስከረም 1 of a new year starts that year's sequence at 001. No historical number is imported, registered or checked, and
none consumes a sequence number; letters handwritten between 21 November 2026 and go-live are historical records (C2). After go-live there
is no manual path for normal numbers: no manual registration function, screen or backlog step exists. (Emergency letters are registered in
their own series only, Phase 6a.) Every letter is generated inside its execution transaction (A1), including a new execution of an
outstanding legacy obligation (IC1).

**Number on the PDF (N1, C1, O8).** The renderer prints the complete number (e.g. `ASKU-PMS-001/2019`, from `letter_numbers.number_text`)
on every generated letter, in the number position the approved template defines. The number line is part of each template's approved
layout (R3).

**Issuer.** Issuer = `account_owner_company(source)`; refusal if the issuer lacks an approved template, a configured abbreviation or a
register; also refused at **request submission** for bank-originated requests from such an account (business rule H).

**Audit.** `COMPANY_LETTER_ABBREV_SET`, `COMPANY_LETTER_ABBREV_LOCKED`, `COMPANY_LETTER_ABBREV_CORRECTED`, `LETTER_TEMPLATE_APPROVED`, `LETTER_NUMBER_ALLOCATED`, `LETTER_NUMBER_CANCELLED`,
`TRANSFER_LETTER_GENERATED`, `TRANSFER_LETTER_DOWNLOADED`, `TRANSFER_LETTER_SUPERSEDED`.

---

## Phase 6a — Emergency payments (O9, U1, U5, IC2–IC6, IC11)

**Scope.** The emergency procedure, separate from the normal workflow (Phases 4 and 6): justification (outage declaration or business
urgency), emergency authorization, the controlled register and its `VOID` numbers, the `EMERGENCY` payment request record, the actual
execution, bank processing and reconciliation, registration and register reconciliation, and discrepancy investigations. Each is its own
record or event; none is collapsed into another. Nothing here authorizes a normal request.

**When (IC2).** An emergency payment needs either a registered **outage declaration** covering its company and time, or a documented
**business-urgency justification** (why waiting for normal approval would cause serious business or operational consequences). An outage
is not required for the urgency case.

**What happens outside the system (U5, IC5).**
1. Outage case: a Finance Manager or the System Administrator declares the outage, group-wide by default or for selected companies (IC11),
   recording start time, reason, declaring person, affected services and companies.
2. A Finance Manager (the Verifier function, H1; an `OWNER_FM` holder included) or the System Administrator establishes and authorizes the
   emergency payment alone (O9).
3. The issuing company's Finance Manager allocates the next number in the company's controlled **pre-numbered paper register** for the
   Ethiopian year (protected digital backup where available) and records it **before** the letter is issued.
4. The letter is prepared on a controlled offline copy of the company's approved emergency template (`kind = 'EMERGENCY'`, M2), with
   that `{abbreviation}-EMG-PMS-{sequence}/{year}` number written on it from the register, signed and delivered. A spoiled number is
   marked `VOID` in the register with reason, date, responsible person and supporting evidence (M2); a printed spoiled letter is retained.
5. The original letter and number are never changed afterwards.

**Numbering source (T2).** Steps 3–5 apply to every emergency letter, during an outage and in the urgency case while ABIG-PMS is
operational alike: the number always comes from the paper register and is allocated before the letter is issued. ABIG-PMS has no function
that allocates an emergency number; it only records numbers already taken (registration) after restoration or when normal processing
resumes, keeping the original number and records.

**Database.**
- New permissions (business-role grants; System Administrator per §1a): `emergency_outage:declare` (U5),
  `emergency_payment:authorize` (O9; one holder establishes and authorizes alone), `emergency_payment:register` (U5, IC5) and
  `emergency_investigation:manage` (IC6), each granted to `FINANCE_MANAGER` and `OWNER_FM` (H1). `VERIFIER` is a historical role name and
  receives no grant.
- `letter_templates.kind` (`NORMAL`, `EMERGENCY`). An emergency template is approved through the same Finance Manager approval and
  versioning as any template (Q9, R3 as extended by M2); its number field is blank and is filled in by hand from the paper register, so it
  can never allocate a normal or an emergency number. `export_emergency_template_copy(template)` (permission `emergency_payment:register`;
  System Administrator per §1a) produces the controlled printable offline copy of an **approved** version only: a blank PDF form showing the
  company, the template version and an empty number field, audited `EMERGENCY_TEMPLATE_COPY_EXPORTED`; draft and retired versions are
  refused. Who holds the copies and how superseded copies are withdrawn are settled in the sample-letter acceptance (M2, SL7).
- New `emergency_outages`: `id`, `scope` (`GROUP` default, `COMPANIES`), affected companies (for `COMPANIES`), `affected_services`,
  `declared_by` (Finance Manager or System Administrator), `started_at`, `reason`, `restored_at`, `ended_at`, declaration evidence,
  `registered_by`, `registered_at`. Immutable once registered except `restored_at`/`ended_at` (audited).
- New `emergency_register_entries` (the paper register transcribed): `company_id`, `ethiopian_year`, `emergency_sequence`, `status`
  (`ISSUED`, `VOID`), `allocated_at`, `allocated_by_name`, `void_reason`, `voided_on`, `voided_by_name` and a void evidence attachment (all required for `VOID`, M2),
  `recorded_by`, `recorded_at`; unique `(company_id, ethiopian_year, emergency_sequence)`; scans of the register pages and of retained
  spoiled letters as attachments.
- New `emergency_payments`: `id`, `justification_kind` (`OUTAGE`, `BUSINESS_URGENCY`), `outage_id` (for `OUTAGE`), `urgency_justification`
  (for `BUSINESS_URGENCY`), `company_id` (issuer), `source_account_id`, beneficiary and destination snapshot, `amount`, `purpose`,
  `emergency_request_id` (its `EMERGENCY` payment request record, IC4), `linked_request_id` (the normal request, if any, authorized or
  not, IC3), `installment_id` (nullable), `authorized_by` (Finance Manager, `OWNER_FM` holder or System Administrator, H1) and `authorized_at` (as
  issued), `issued_at`, `ethiopian_year`, `emergency_sequence`, `emergency_number_text` (`{abbreviation}-EMG-PMS-{sequence ≥ 3 digits}/
  {year}`, must match the company's abbreviation and the year), `prepared_by_name`, `delivered_by_name`, `registered_by`, `registered_at`,
  `execution_id` (recorded separately), `replaces_emergency_payment_id` (the reversed emergency payment a replacement stands for, M1).
  Unique `(company_id, ethiopian_year, emergency_sequence)` and unique `emergency_number_text`.
  Registered letter details and number are never edited.
- `payment_requests.request_kind` (`NORMAL` default, `EMERGENCY`) and `emergency_payment_id`. An `EMERGENCY` request (IC4) carries the
  same payee, tax, VAT and expense fields as any request (for a linked emergency payment the VAT and withholding fields are filled from its
  T3a allocation of the normal request, never entered), is shown everywhere as "Emergency", never passes through normal verification or
  authorization (`wf_*` functions refuse it), and has its own emergency-authorization record instead. **State model (M1):** its
  `workflow_state` is a dedicated value `EMERGENCY` that no normal workflow function accepts or produces, so it is never AUTHENTICATED,
  never holds a reservation and never appears in normal approval queues or the reserved-balance check; its progress is `emergency_status`
  (`REGISTERED`, `EXECUTED`, `REVERSED`), set only by the emergency functions below. Reporting of a linked pair follows T3
  (Phase 7).
- New `emergency_investigations`: `id`, `emergency_payment_id` or register reference, `kind` (amount, beneficiary, account, missing
  installment, above remaining, register gap, register duplicate, registration without entry), `status` (`OPEN`, `ESCALATED`, `RESOLVED`),
  `findings` (kinds also include "legacy obligation unclassified"), `resolution_explanation` and evidence (required for `RESOLVED`), `escalated_to`, `escalated_at`, `escalation_reason`,
  `opened_by`, `resolved_by`, `resolved_at`. Every change audited.
- Attachments: `EMERGENCY_LETTER_SIGNED` (required), `EMERGENCY_SUPPORTING`, `EMERGENCY_REGISTER_SCAN`, `EMERGENCY_VOID_LETTER`,
  `INVESTIGATION_EVIDENCE`; existing private storage and validation.
- The emergency number is stored as issued. It is never written to `letter_numbers` (series `PMS`) and never converted into a normal number.
- `installment_executions.emergency_payment_id` (Phase 4): an emergency execution belongs to the `EMERGENCY` request and has no installment
  of the linked request unless it matches one exactly.

**Functions.**
- `register_emergency_outage(…)`: permission `emergency_payment:register`; refused unless `declared_by` held `emergency_outage:declare` or
  was a System Administrator at `started_at`.
- `record_emergency_register_entries(company, year, entries, scans)`: permission `emergency_payment:register`; records **issued and voided**
  numbers (IC5).
- `register_emergency_payment(…)`: permission `emergency_payment:register` (Finance Manager; System Administrator per §1a); used after
  restoration (outage case) or when normal processing resumes (urgency case), T2. Validates every
  minimum field (`01` §6e), the signed letter copy, the justification (an outage covering the company and `issued_at`, or a
  business-urgency justification), number format and uniqueness, issuing company = `account_owner_company(source)`, and that
  `authorized_by` held `emergency_payment:authorize` for the company or was a System Administrator at `issued_at`. Creates the `EMERGENCY`
  payment request record (IC4) and links the normal request if one exists, whatever its state (IC3; the normal request's state is not
  changed). Opens an investigation, never a correction, for each mismatch with the letter or with the linked request's approved
  installments, and for an amount above the linked request's remaining amount (U5, IC6). Locks the company abbreviation if not yet locked
  (Phase 6). Audits `EMERGENCY_PAYMENT_REGISTERED`.
- `emergency_register_reconciliation(company, year)` (view): compares register entries with registrations; lists missing numbers, duplicates
  and registrations without an entry; each listed item opens an investigation (IC5, IC6). `VOID` entries need no registration.
- `record_emergency_execution(emergency_payment, executed_on, details)`: permission `emergency_payment:register`; records the actual
  execution on the `EMERGENCY` request, separately from registration. Its `PAYMENT` debit is dated in the current open period (actual date
  kept on the row). When a normal request is linked, the executed amount counts against that request's `remaining()` and
  `planning_capacity()` and releases the same amount of its reservation; a matching approved installment becomes `EXECUTED`. It then
  follows the normal balance-check and reconciliation path. It sets `emergency_status = EXECUTED` and locks the linked normal request's row
  first (if any), then the `EMERGENCY` request's, then accounts in id order (`04` §5). Refused when the
  linked request is a replacement request after closure whose reversal is not yet `FULLY_RECOVERED` or `CANCELLATION_CONFIRMED` and not cleared under P3 (X6, Phase 4).
  **Linked to a legacy request (T1a, T3c):** refused until the legacy obligation's classification is supported by evidence (the
  registration opens an investigation of kind "legacy obligation unclassified" meanwhile); for `LEGACY_ALREADY_DEBITED` the execution
  posts **no** debit (`legacy_prepaid`) and counts against the obligation's verified outstanding amount; for `LEGACY_NOT_DEBITED` the
  single permitted debit depends on X1 (which authorization satisfies the approved workflow), so recording such an execution is refused
  until X1 is confirmed. No `execution_tax_allocations` row is written and the `EMERGENCY` record carries no separately reported VAT or
  withholding. How the payment counts in payment and expense totals is X2. The verified clean-start baseline (T5) contains no legacy
  request, so X1 and X2 are not applicable to it; the refusals above are still built as safeguards.
- `investigate_emergency_discrepancy`, `escalate_emergency_discrepancy`, `resolve_emergency_discrepancy`: permission
  `emergency_investigation:manage` (Finance Manager; System Administrator per §1a). Resolving requires an explanation and evidence;
  escalation (suspected fraud, misuse or an unresolved financial discrepancy) records to whom and why and keeps the investigation open until
  resolved.
- **No duplicate execution (O9, U1, U5, IC3, IC4, IC6).** A matching installment becomes `EXECUTED`, so the one-execution index refuses a
  normal execution of it; the emergency amount counts in the linked request's `remaining()`, so the linked request can never be paid
  beyond its Net Payment; while any investigation of a linked emergency payment is `OPEN` or `ESCALATED`, `execute_installment` refuses
  every installment of the linked request. Neither the emergency authorization nor the registration ever verifies or authorizes the normal
  request.
- **Reversal and replacement (M1).** An emergency execution is reversed through `reverse_execution` (Phase 4: Finance Manager or
  `OWNER_FM` holder, C3; System Administrator per §1a), locking the linked normal request (if any), then the `EMERGENCY` request, then
  accounts:
  - **linked:** the execution leaves the linked normal request's `remaining()` and `planning_capacity()`, which both rise by its amount; a
    matched installment becomes `REVERSED` as in Phase 4; the `REVERSAL` row restores only the reservation the execution released on the
    linked request's debit account (C5a); an `ALLOCATION_REVERSAL` cancels its allocation from the linked request (T3a);
  - **unlinked:** no normal request changes; there is no `REVERSAL` row, because no reservation was consumed (C5a); an
    `ALLOCATION_REVERSAL` cancels its allocation from the `EMERGENCY` request's own values;
  - in both cases `emergency_status = REVERSED`; the emergency payment, its number, its `EMERGENCY` request and its execution stay
    unchanged; recovery follows Phase 4 (C6: a reversal is never proof of recovery); X5 and X6 apply to a linked reversal
    as to any reversal;
  - **replacement:** a new emergency payment registered through `register_emergency_payment` with a new paper-register number, its own
    `EMERGENCY` request, `replaces_emergency_payment_id` pointing at the reversed payment, its own authorization checks (O9, IC2),
    execution record and audit (`EMERGENCY_PAYMENT_REPLACED`, naming the original emergency payment **and its reversal**, EM; the reversal is reached from
    the original payment's single execution, so the three stay related), also when the
    linked normal request is closed (whether the X6 execution condition and limit apply: P7, `01` §15 E); replacing a payment that was not reversed is refused, and the reversed
    payment's number and execution are never reused.

**RBAC.** Business roles: `FINANCE_MANAGER` and `OWNER_FM` (H1) for outage declaration, emergency authority, registration, register
transcription, controlled offline copies, execution recording and investigations; `VERIFIER` is a historical role name and receives no
grant. System Administrator per §1a for every emergency action, without
separation-of-duties limits (U3). Every action is audited with actor and time.

**Audit.** `EMERGENCY_OUTAGE_REGISTERED`, `EMERGENCY_REGISTER_TRANSCRIBED`, `EMERGENCY_NUMBER_VOIDED`, `EMERGENCY_PAYMENT_REGISTERED`,
`EMERGENCY_REQUEST_CREATED`, `EMERGENCY_EXECUTION_RECORDED`, `EMERGENCY_INVESTIGATION_OPENED`, `…_ESCALATED`, `…_RESOLVED`,
`EMERGENCY_ATTACHMENT_ADDED`, `EMERGENCY_TEMPLATE_COPY_EXPORTED`, `EMERGENCY_PAYMENT_REPLACED`, plus the normal execution, reversal and
recovery events.

---

## Phase 7 — Internal transfers and reporting separation

**Database.** `payee_type` enum gains `INTERNAL`; `payment_requests.destination_account_id`; `payment_requests_payee_chk` gains the
INTERNAL case. Checks: destination ≠ source, active, `account_owner_company(destination) = debtor_company_id`, route matrix by destination
account kind (bank → BANK, or WALLET by `wallet_short_code`; wallet → BANK or WALLET). `execute_installment` posts PAYMENT on the source and
TRANSFER_IN on the destination in one transaction. `record_figure` adds incoming-in-transit; `recon_figures` adds matched incoming to the
deposit comparison; reconciliation line kind `TRANSFER_IN`. See Deliverable 4.

**Reports.** `paymentRows`, `pendingRows`, `taxRows`, `outstandingRows` (`src/lib/reports.ts`), `weekOutflow` (`src/lib/dashboard.ts`)
exclude `payee_type = 'INTERNAL'`; a separate "Internal transfers" report. `cashByCompany` already counts a shared account once under its
owner (`dashboard.ts`, `account_owner_company`).

**Restored amounts after closure (X6).** Outstanding-payable and outstanding-obligation figures take
`remaining()` only from open requests (`RESERVED`, `VERIFIED`, `AUTHENTICATED`); a `CANCELLED` or `REJECTED` request's remaining amount,
including an amount restored by a reversal after closure, is shown on the request and in a separate "Restored after closure" list as
historical information, never in those totals. Each replacement request counts in them as any open request, within the cumulative limit, so the underlying obligation is
counted once. Until a replacement exists, the money concerned appears only as the reversal's outstanding recovery and its reservation hold.
The integrity checks of Phase 4 for these two report rules report zero.

**Loss / write-off reporting (U2).** A "Not recoverable (written off)" report lists every reversal whose latest status is
`NOT_RECOVERABLE`: original execution, funding company, source account, reversal, recovery records, reason, evidence, Finance Manager, time
and the written-off amount (`execution_recovery_status.written_off_amount`). The amount is shown as a recorded financial loss/write-off in
ABIG FMS reports; no bank balance or recovery credit is created. Its journal entry (Dr Unrecoverable payment loss / Cr Recovery receivable, F1)
belongs to the deferred feature, so the initial release shows no journal event and no account code. A reopened item leaves the report and
keeps its history.

**Emergency payments (U1, U5, IC2–IC6).** An "Emergency payments" report lists every `EMERGENCY` request with its justification (outage
or urgency), number, linked normal request (if any), execution, reconciliation and investigation status, and the register reconciliation
(issued, void, missing, duplicate) of each company and year. An emergency payment linked to a legacy request appears here and is visible in
the payment and expense reports (marked emergency, with its link to the legacy request), but adds no row to the VAT and withholding report
(T3c). Which record carries its amount in payment and expense **totals**, so that nothing is reported twice (T1a), is X2 (not applicable to the verified clean-start baseline, `01` §15); until confirmed, the
report integrity check "same payment transaction counted more than once" also lists every legacy request with a linked emergency payment
for review.

**Emergency reporting without double counting (IC4, T3).**
- Report totals count each **actual payment transaction exactly once**: each effective execution of a normal request and each `EMERGENCY`
  transaction.
- **VAT and withholding report (T3a):** for new-model and `EMERGENCY` requests, `taxRows` becomes execution-level: one row per
  `execution_tax_allocations` row (`ALLOCATION` positive, `ALLOCATION_REVERSAL` negative), dated by its period date, showing the allocated
  VAT and withholding next to the request's unchanged original values. Totals over a fully executed request equal its original VAT and
  withholding exactly.
- **Legacy reporting (T3c):** legacy requests stay on today's per-request rows, one per request, with their original values and original
  authorization date, labelled "Legacy (per request)" and kept apart from the execution-level rows (separate section and a
  `reporting_basis` column `REQUEST`/`EXECUTION`). New executions of legacy obligations add no VAT or withholding row. Integrity checks:
  "allocation row for a legacy request" and "legacy request with more than one per-request VAT row" report zero.
- The normal request's **original** Net Payment, VAT and withholding stay exactly as recorded; no report or function subtracts emergency
  values from them (the earlier proposal to do so is withdrawn).
- On the normal request's rows and screens a linked emergency payment appears as a **linked execution**, and the outstanding obligation is
  shown as a separate figure (`remaining()`, which already counts linked emergency executions); neither changes the request's original
  values.
- A report integrity check "same payment transaction counted more than once" must report zero; both records and their link are kept.
- Report integrity checks (T3a): "cumulative allocated VAT or withholding above the request's original", "fully executed request whose
  effective allocations differ from its original VAT or withholding", "allocation for an execution that is not effective" and "reversed
  execution without its `ALLOCATION_REVERSAL`" all report zero.

---

## 9. Risks and open design questions

| Risk or question | Status | Reason |
|---|---|---|
| When a bank transfer counts as executed | **Resolved** | A1 |
| Cheque confirmation asymmetry | **Resolved** | A2, by decision |
| Historical numbers: preserve or import | **Resolved** | A3: kept on documents, not imported |
| New numbers equal to historical ones in Ethiopian year 2019 | **Resolved** in the register | Historical numbers are never stored in the register (A3, C2); new numbers carry `-PMS-` (O8). Whether any historical paper letter happens to use the same printed form was not checked against the archives |
| Hand-issued letters between cutover and go-live | **Resolved** | C2: historical records, not registered, no number consumed; manual letters stop at go-live |
| Same printed number in different companies | **Resolved** | O8: the company abbreviation is part of the number |
| Company abbreviation governance | **Resolved** | U4, IC7, E1 |
| No letter path while the system is unavailable | **Resolved** in rule | O9: emergency procedure with its own series |
| Emergency eligibility | **Resolved** in rule | U1, IC2 (outage or business urgency), IC3, IC4 |
| Emergency operational details | **Resolved** | U5, IC5, IC6, IC11, T2 (paper register always), T3 (each transaction once; originals unchanged) |
| VAT and withholding per transaction for multi-execution requests | **Resolved** | T3a, T3b (ROUND_HALF_UP, exact decimals), T3c (legacy stays per request, original authorization date; legacy-linked emergency payments covered by the legacy row) |
| Emergency payment linked to a legacy obligation: debit | **Resolved** (approved, T1a) except X1, which is not applicable to the verified clean-start baseline (T5) | No debit for `LEGACY_ALREADY_DEBITED`; for `LEGACY_NOT_DEBITED` one debit through the approved workflow (which authorization: X1); none while unclassified |
| Legacy-linked emergency payment in payment and expense totals | **Not applicable** to the verified clean-start baseline (T5); applicable again if a legacy obligation is carried into ABIG-PMS | X2 |
| Clean development baseline before implementation | **Met** (T5, 2026-11-22) | Authorized reset of `abig_treasury`, verified; Phase 1 authorized 2026-11-23 and Phase 2 2026-11-25, later phases not (§0a) |
| Clean-start cut-off; resolution criteria and requests in process at cut-over | **Not applicable** to the verified clean-start baseline (T5) | X3, X4 (`01` §15): no reconciliation report is used and no request existed after the reset |
| Reversal of an execution that consumed no reservation | **Resolved** (approved, C5a) | No `REVERSAL` reservation row; original execution and reversal stay separate immutable records |
| System Administrator and separation of duties on one record | **Resolved** in rule | U3: existing and new checks exempt an active administrator; audit only. Existing checks: a separate change, time not decided (DM6) |
| Cash execution fields | **Resolved** | R5 |
| Legacy letters and outstanding legacy obligations | **Resolved** | R6 narrowed by U6, IC1, T1 |
| Partial, split or over-execution | **Resolved** | D7 (one execution per installment; replacement after reversal is a new installment, N3, O3) |
| Two debit timings (cash/cheque) | **Resolved** | D8 |
| Double debit of legacy requests | **Resolved** | D6, T1: per-obligation classification, documentary-only records, no-debit execution for `LEGACY_ALREADY_DEBITED`, one debit per execution for `LEGACY_NOT_DEBITED`, duplicate-debit integrity checks |
| Correcting a wrongly recorded execution | **Resolved** in rule | N3, C3 (Finance Manager only), C4 (after processing and lock, in the open period) |
| Reversal treated as money returned | **Resolved** in rule | C5, C6: no automatic balance increase; recovery only from confirmed, evidenced records; five statuses |
| Recovery posting and balance-check treatment (`RECOVERY`/`CANCELLATION` entries, incoming-recovery tick, reconciliation match) | **Outstanding** (implementation) | Design in `04` §9 derived from C5/C6 and the Q2 in-transit mechanism; proven by tests |
| Reservation restored by a reversal when available funds are short | **Resolved** (X5, P1, Finance-approved 2026-11-23) | Option A; existing shortfall block and alerts kept for shared and unshared accounts |
| Reversal of an execution whose request was cancelled or rejected | **Resolved** (X6, P3, P10, P11, Finance-approved 2026-11-23) P14 included, except open points P4–P6, P9, P18 and P19 | Option B with partial and multiple replacements; rejected requests included |
| Recovery module and roles | **Resolved** in rule (RM) | Phase 4a; P4 and P8 open; report layout proposed |
| Shortfall notifications in the audit history | **Outstanding** (implementation) | Required by X5; not recorded today; Phase 4 |
| Wording changes without rebuilding | **Resolved** in rule (R1, P12 Finance-approved) | Versioned data with proposer, approver, record and effective date (Phase 6); P15 open |
| First usable release | Phased approach **Finance-approved** (P13); composition **proposed** | §1b |
| Initial release and the deferred F1 journal | **Dependency identified** | §1b: the P3 and P10 exceptions need completed accounting treatment (P4) |
| Emergency replacement | **Resolved** in rule (EM, M1) | P7 open |
| Role model (`VERIFIER` obsolete, `OWNER_FM` combined) | **Resolved** (H1) | `FINANCE_MANAGER` carries the Verifier function; `OWNER_FM` gets the combined permissions; I2 enforced against any Authorizer; actual `OWNER_FM` assignments in the development database not verified |
| Emergency request lifecycle, reversal and replacement | **Resolved** (M1) | Phase 6a state model and reversal rules |
| Emergency templates while ABIG-PMS is unavailable | **Resolved** in rule (M2) | Controlled offline copies; number, wording and copy custody within the sample-letter acceptance |
| Production migration target | **Resolved** in rule (M3) | Fresh production database; the master-data provisioning procedure is still to be defined and approved |
| "Not recoverable" handling, reopening, receiving account | **Resolved** in rule | O6, O7 |
| "Not recoverable" treatment | **Resolved** (F1 Finance-approved) | U2, F1; automated journal feature **deferred to the next update** |
| Reopening fully recovered or cancellation-confirmed outcomes | **Resolved** (F2 Finance-approved) | U8, F2; no mapping invented |
| Entitled company for a recovery from a shared source account | **Resolved** | U9, IC10 (`debtor_company_id`) |
| Installment remaining amount, planning capacity and double counting | **Resolved** in rule | I1, O1: two functions; tested with multiple installments, edits and reversals |
| Installment approval separate from request approval and execution | **Resolved** in rule | I2, O4 |
| Installment planning details (partial plans, edits, existing installments) | **Resolved** in rule | O2, O3, O5 |
| Planning before authorization; documentary records of legacy installments | **Resolved** | U7, IC8, IC9, U6 |
| Request-level → installment-level ledger rewrite (`payment_request_funds_guard`, `record_figure`, `recon_candidates`, `recon_figures`, six integrity checks) | **Outstanding** (implementation) | Mitigated by phasing, tests and a rehearsal on a fresh production-like database (M3) |
| Incoming-in-transit formula | **Outstanding** (implementation) | Approved (Q2); correctness proven by the balance-check and reconciliation tests |
| `bank_balance_history` uniqueness (per execution and entry kind, legacy rows, now also `REVERSAL`, `RECOVERY`, `CANCELLATION` and `HOLD_RELEASE`) | **Outstanding** (implementation) | Design specified; migration pre-checks |
| Destination maker-checker removal across seven test files | **Outstanding** (implementation) | Scope known |
| Execution and letter in one transaction (A1) | **Outstanding** (implementation) | Must stay short and roll back cleanly; logo-upload rollback pattern reused |
| Number allocation concurrency (all numbers system-generated, C2) | **Resolved** in design | Register row lock plus unique index; tested |
| Template fidelity on A4 with Noto Serif Ethiopic | **Outstanding** (approved subject to sample review) | R3 |
| Wording and short-code format | R1, R2, R4 **approved** | Texts, billion and † amount wording settled in the sample-letter acceptance; short code of variable length, no external confirmation needed |
| Telebirr B2B letter content | **Resolved** | T4: short code only |

## 10. Implementation readiness assessment

No implementation is authorized by this assessment; it only states what the specification is ready for. Category G is an implementation
gate and comes before everything else; category C is the only remaining Finance approval blocker and category H lists the mandatory production-release
conditions; both come later.

| Cat. | Meaning | Items |
|---|---|---|
| **G** | Implementation gate (before any implementation) | T5: verified clean development baseline (**met**, 2026-11-22) and the user's separate implementation authorization (**given for Phase 1 (2026-11-23) and Phase 2 (2026-11-25) only**) (§0a). **Met for Phases 1 and 2 only** |
| **A** | Approved and ready for implementation once the G gate is met | Phases 1–5 and 7 as specified; Phase 4 installment model (I1, I2, O1–O5, U7, IC8, IC9), legacy obligation classification and execution (IC1, T1), reversal and recovery rules (N3, C3–C6, C5a, O6, O7, U8, U9, IC10), `NOT_RECOVERABLE` and reopening behaviour with F2's correction records (F1's journal feature is deferred); Phase 6 numbering, abbreviations and correction (O8, U4, IC7, E1), templates and letters (D1–D5, R6 as narrowed by IC1, T4), legacy documentary installments (D6, U6); Phase 6a emergency procedure (O9, U1, U5, IC2–IC6, IC11, T2), including legacy-linked emergency payments (T1a; the cases X1 and X2 concern are built only as refusals, being not applicable to the verified clean-start baseline); emergency and normal reporting (T3) with execution-level VAT and withholding allocation (T3a, T3b) and legacy per-request reporting (T3c); System Admin authority (SA, U3) with the current role model (H1); emergency lifecycle, reversal and replacement (M1) and controlled offline emergency templates (M2); R4 short-code rule. X5 (shared and unshared accounts, P1), X6 with P3, P10 and P11, wording changes (P12), the Recovery module and the emergency replacement (Phases 4, 4a, 6a; Finance-approved 2026-11-23). **Not included:** what the open points leave undecided, see E |
| **B** | Deferred feature | F1 automated unrecoverable-payment journal, with its chart-of-accounts mapping, the carrying of the Recovery receivable and the withdrawal of a write-off on reopening: next update. Not a Finance approval blocker of the initial release |
| **C** | **Only remaining Finance approval blocker** | Review and acceptance of the sample letters (R3), one acceptance covering SL1–SL8 of the register: normal and emergency samples, proposed emergency wording and number of templates, R2 bank, branch and short-code sentences, amount wording and the R1 table with the billion word, company differences, blank forms and offline-copy controls, printed check. **Pending** |
| **D** | Technical design clarification still required | None for the verified clean-start baseline: X1 and X2 (from T1a) and X3 and X4 (from the original T5) are not applicable to it (`01` §15); each returns to this category if a legacy obligation is ever carried into ABIG-PMS |
| **E** | Open points (not Finance approval blockers) | P4–P9, P15–P19 (`01` §15 E). Until clarified, the stricter or current behaviour named there applies. Not enabled in production meanwhile: the routes of P14 without the lock's recognition rule (P18), the `NOT_RECOVERABLE` exceptions (P4), later wording versions (P15) |
| **H** | Mandatory production-release conditions (not Finance approval blockers; none complete) | Technical testing and evidence; fresh dedicated production database; controlled, verified master-data provisioning; migration and deployment checks with the go-live pre-check; production-like rehearsal; legacy cleanup/reconciliation prerequisite and documented Finance-approved reconciliation evidence (P16); backup and restore readiness; security, access-control and operational checks with the offline emergency procedure; the other checks of `docs/OPERATIONS.md` (P17); owner approval |

**Controlled development.** Category A could begin in a controlled development environment (the isolated test server and `abig_test_*`
databases) only for phases the user has authorized (§0a): **Phase 1** since 2026-11-23; every later phase after further review.
X1 and X2 affect only emergency payments linked to legacy requests and are not applicable to the verified clean-start baseline: those paths are
built only as the T1 and T1a refusals. If a legacy obligation is ever carried into ABIG-PMS, X1–X4 return to category D and
implementation stops as §0a states.

**Production release is blocked** until both: (1) **the one Finance approval blocker** is cleared: Finance reviews and accepts the sample letters (C); and (2)
**every mandatory production-release condition** (H) is complete with recorded evidence: a fresh, dedicated production database with the approved
master data provisioned through an approved, controlled and verified process (M3); the go-live pre-check confirming that production holds no
unresolved legacy obligation (`03` §7a), so that X1–X4 remain not applicable (otherwise go-live stops and §0a applies); the Phase 8 rehearsal; every
required automated and manual test, the X5, X6 and recovery tests included; backup and restore, security, access-control and operational readiness,
with the offline emergency procedure; the reconciliation evidence (P16); and owner approval. The release checklist is `05` §15. Accepting the sample
letters does **not** make the feature production-ready, and nothing here authorizes a launch. The T5 gate itself (G) is not one of these release
requirements: it must be met before any of this work begins.

---

## Phase 8 — Rehearsal and release

**Rehearsal (M3).** On the isolated test server, build a fresh production-like database the way production will be built: run every
migration from an empty database, provision the approved master data through the approved controlled provisioning process, then run all
integrity checks, the review queries (`03` §12), the clean-start pre-check (`03` §7a) and an acceptance pass of the rehearsed system by
Finance users (a release check; the Finance **approval** it relies on is the sample-letter acceptance). The development database is not
restored or cloned for this.

**Go-live (M3).** Production is a fresh, dedicated database built the same way; no historical payment request, installment, execution or
legacy obligation is imported. Before go-live the pre-check verifies that it holds no unresolved legacy obligation; if one is found,
go-live stops and the legacy safeguards (T1, T1a, C5a, T3c) apply before proceeding (§0a). Release only after the release checklist
(`05` §15), with the sample-letter acceptance recorded, and owner approval. None of these steps has been carried out.
