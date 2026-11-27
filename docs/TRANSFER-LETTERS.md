# Bank transfer letters (01 §8–§11, 02 Phase 6)

Status, 26 November 2026: **implemented and tested on the isolated test server.** Finance approved the sample letters; official letters still need, in the application, an approved wording version and each company's approved template (below). Deployment scope: Option A, letters without payment execution; **a letter is not proof of payment**. Not committed.

## What exists

| Part | Where |
|---|---|
| Migration | `prisma/migrations/20261126000000_transfer_letters` (applied after the Phase 2 release, on its own) |
| Company abbreviation (O8, U4) | `companies.letter_abbrev`; `set_company_letter_abbrev` (System Administrator only); locked by the company's first letter number. Correction (IC7) **not implemented** |
| Common wording (R1, P12) | `letter_wording_versions`; version 1 is a **DRAFT** holding `04` §8 as recorded (amount wording †, not Finance-approved; no billion word). `letter_wording_propose` / `_approve`: two different people, each a Finance Manager (`letter_wording:propose` / `:approve`) or a System Administrator (P15, decided 26 November 2026); approver, time and version audited; screen: `/letters` |
| Templates (Q9, R3) | `letter_templates` (DRAFT → APPROVED → RETIRED), versioned, approved and retired versions never change; `letter_template_save` (Finance Manager, `letter_template:edit`), `letter_template_approve` / `_retire` (another Finance Manager of the same company, `letter_template:approve`, through a membership: the System Administrator cannot approve). Approval requires an approved wording version and a note of what was reviewed |
| Letterhead images | `letter_assets`, private storage, validated as logos are (PNG/JPEG, ≤ 1 MB, ≤ 2,000 px); named by id in a template version |
| Numbering (O8, C2, A3) | `letter_number_registers` (issuer, Ethiopian year, `PMS`) and `letter_numbers`; `{ABBREV}-PMS-{seq ≥ 3 digits}/{Ethiopian year}`; the register row is locked by the allocating update, so concurrent generations queue; a rollback uses no number; unique per company/year/sequence and per text; never edited or deleted; superseded numbers are kept and marked cancelled. No manual numbers (C2). Emergency series (Phase 6a) **not implemented** |
| Letters | `transfer_letters`: request, installment, issuer, debtor, template, wording version, number, Gregorian and Ethiopian date, amount, destination type, snapshot (printed values, full numbers encrypted), object key, SHA-256, size, generator and time, supersession. One letter in force per installment; regeneration needs a reason and supersedes. A letter cannot be committed without its PDF |
| Eligibility (`transfer_letter_facts`) | `TRANSFER` only; destination `BANK_ACCOUNT` or `TELEBIRR_SHORT_CODE`; request `AUTHENTICATED` or `PAID`; not held; details current or confirmed; source is a **bank** account (wallets use the voucher) and active; issuer = `account_owner_company(source)` with an abbreviation, an approved template and approved wording; installment amount with at most two decimals; valid short code |
| Who | Generates: an Accountant of the paying company (`payment_request:create`, as for recording execution) whose company has an **active access grant** to the source account: FULL, USE or TICK (`letter_account_access`; decision of 26 November 2026, DM17). Reads/downloads: the same access, and either the request is visible to them (paying company) or they belong to the issuing company (owner). Another company that only shares the account does not read it. Revoked or expired grants and memberships end access. The source number on the letter comes from `letter_source_account`; DM4 is unchanged elsewhere. The System Administrator keeps its existing full access. Every generation, supersession, number allocation and download is audited |
| PDF | `src/lib/transfer-letter-pdf.ts`: pdfkit, A4, Noto Serif Ethiopic (OFL, `@fontsource/noto-serif-ethiopic@5.3.0`) Ethiopic and Latin subsets **both embedded**; layout from the template only; no debtor company and no on-behalf-of text; empty signature and stamp area. Draft preview: watermarked `DRAFT — NOT ISSUED`, no number, nothing written |
| Calendar and words | `src/lib/ethiopian.ts`: Julian-day conversion (Pagume 5/6), date `ቀን፡ {month} {day} ቀን {year} ዓ.ም`; amounts in words from the wording version; ≥ 1,000,000,000 refused (no billion word) |
| Screens | `/letters` (abbreviation, wording status, images, draft versions, approve/retire); request page "Bank transfer letters"; `/requests/{id}/letters/{installment}` (HTML preview, reason it cannot be generated, Generate/Regenerate, history); `/requests/{id}/letters/{installment}/pdf` (draft PDF); `/requests/{id}/letters/file/{letter}` (stored PDF, hash checked before serving) |
| Starting points | `src/lib/letter-starters.ts`: the four companies' wording from the reviewed samples (`sample-output/source/templates.json`). Drafts only |
| Integrity, backup | 9 checks in `ops/verify-integrity.sql`; letter PDFs and letterhead images in `ops/backup-manifest.sql`, `ops/verify-files.mjs`, `ops/restore-drill.sh` |
| Tests | `tests/transfer-letters.test.ts` (26 tests) |

## Installments: what a letter is today

The approved design has **one execution per installment** (Phase 4), and the letter is generated in the execution transaction (A1). That ledger does not exist: today a request
is debited as a whole when it is authorized, and `payment_installments` holds only a sequence, due date and amount. So a letter is generated **per persisted installment
of an authorized bank transfer**, as a document. It records no execution, moves no balance, and is not refused at execution time (there is no execution step).
**Consequence:** a letter for a later installment can be generated before its due date. Until Phase 4, the Accountant decides when to generate it.

## Blocked until recorded (Finance or project decisions)

1. ~~Sample-letter acceptance (R3, SL1–SL8)~~: Finance approved the sample content and appearance (26 November 2026, as reported; emergency letters out of scope). Each company's template is still approved in the application by a Finance Manager other than its preparer.
2. **Common wording (R1, SL5)**: the approved samples cover the amount wording they show; the words for 4, 7, 8, 9, 40, 70 and 90 never appear in them and no billion word exists, so whoever approves wording version 1 (as a copy) in the application approves those too. Amounts of a billion birr or more stay refused.
3. ~~P15~~: decided 26 November 2026: Finance Managers or a System Administrator propose and approve the wording, two different people. Until a wording version is approved in the application, no template can be approved and no official letter can be generated.
4. **R2 and T4 sentences**: the beneficiary bank/branch sentence and the short-code sentence are those of the approved samples.
5. ~~Shared accounts~~: decided 26 November 2026 (DM17): any active grant (FULL, USE, TICK) suffices for the letter, which may show the full source number; viewing limited to the paying and issuing companies; System Administrator unchanged. Implemented and tested.
6. ~~Latin font~~: decided by the project user on 26 November 2026: Latin letters, digits and punctuation use the Latin subset of Noto Serif Ethiopic (OFL, embedded), instead of the samples' Times New Roman, which may not be redistributed.
7. **Start of the new Ethiopian year**: `01` §11 says Meskerem 1, 2020 is 11 September 2027; the calendar gives **12 September 2027** (2019 is a leap year, Pagume has 6 days; officeholidays.com and publicholidays.africa list 12 September 2027). The code follows the calendar; `01` §11 and `05` were corrected on 26 November 2026 with the project user's approval.

## Not implemented (separate phases)
Installment-level execution and the letter in the execution step (Phase 4, A1); internal-transfer posting (Phase 7; the letter wording is the same, so no letter change is expected); emergency letters and the `EMG-PMS` series (Phase 6a); abbreviation correction (IC7); refusal at **submission** of bank-originated requests from an account whose owner cannot issue letters (02 Phase 6 "Issuer"); batch letters (out of scope).
