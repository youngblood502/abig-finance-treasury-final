# Payment destination integration (ABIG-PMS Phase 4)

Migration `20261129000000_request_bank_accounts`, on top of Phase 3 (`20261128000000_vendor_bank_accounts`, see `VENDOR-BANK-ACCOUNTS.md`).
Phase 3 gave each supplier and person several bank accounts, each with a stable identity across its versions. Phase 4 makes payment requests and
recurring payments name that identity, and never chooses an account for anybody.

## What a request records

| Column | Meaning |
|---|---|
| `supplier_bank_detail_id` / `person_payment_detail_id` | The version chosen (unchanged since Phase 2). |
| `supplier_bank_account_id` / `person_payment_account_id` | **New.** The account that version belongs to. |

* The account is **derived by the database**: the trigger `payment_requests_destination_account` (BEFORE INSERT OR UPDATE) sets it from the version
  every time. The application cannot write the columns (it has SELECT on them only). A forged value from anyone else is replaced.
* Composite keys `(detail, account) → details(id, account_id)` and the CHECKs `payment_requests_supplier_account_chk` / `_person_account_chk`
  (a version and an account together, or neither) hold even with the trigger switched off.
* A Telebirr short code's details also belong to a Phase 3 account (one per payee and kind), so a request to a short code names that identity
  too. Nothing about Telebirr payments changed.
* One-time payees name no account (they have no Phase 3 accounts).
* `request_snapshot()` (the audit snapshot of each workflow step) includes both account columns.
* Issued letters keep their printed content. Their snapshot gains `bankAccount`, the identity of the account paid.

## Choosing a bank account

* The request form lists each **active** account's **current** version, labelled
  `Bank account: <bank> · <Amharic bank name> ••••<last 4> — <holder>, <branch> branch`. A full account number never appears in a form.
* A bank account is **never preselected**, even when the payee has only one. (A supplier's Telebirr short code is still preselected, as before.)
* The server checks what is posted: it must be one of this payee's active accounts (or current Telebirr details), in its current version.
  Otherwise the request is refused with *"Choose one of this payee's active bank accounts or current payment details. The one chosen is not this
  payee's, is inactive, or was corrected since."*, and nothing is saved.
* Without a choice, the request is saved as a draft without a destination. Submitting or scheduling it says what to do:
  * *"… Choose the bank account it goes to: none is chosen automatically"*, or
  * *"… This payee has no active bank account: add one under Suppliers or People, or choose another method or destination"*.
* Editing a draft keeps a valid choice. Changing the payee or the method starts the destination again, from nothing.

## Through the workflow

Submission, scheduling, release, verification, authorization and execution keep both the version and the account. The existing holds are unchanged:

| Event on the account | The request | What happens next |
|---|---|---|
| Another account added | unchanged | nothing |
| Corrected (new version) | `OUTDATED` | the creator changes it to the current version (`wf_change_destination`), which is reviewed again; or verification and authorization confirm the old one |
| Deactivated | `DEACTIVATED` | cannot proceed; choose another account, or have it reactivated |
| Reactivated | `CURRENT` again | as before |

Changing the destination to another version keeps the account in step with the version.

## Recurring payments

* A recurring payment **to a bank account** must name one of the payee's bank accounts, chosen explicitly and active when saved
  (`recurring_template_save`, new last argument `p_bank_account`). Refusals:
  * *"choose the bank account this recurring payment goes to; none is chosen automatically"*,
  * *"choose one of this supplier's (person's) bank accounts"*,
  * *"this bank account is inactive; choose an active one"*,
  * *"a bank account is chosen only for a payment to a bank account"* (Telebirr, cash, cheque).

  These messages come after the earlier checks (dates, amount, payee, debit account), so the earlier messages still come first.
* Each Draft pays the chosen account's **current active version**, so it follows the account's corrections. It never uses another account.
* If that account is inactive, or the template names none (templates from before Phase 4), the Draft is still created, **without a destination**.
  The reason is recorded on the template (`last_notice`, `last_notice_at`, shown as *Needs attention*) and in the Draft's audit (`destination_notice`).
  Someone must choose an account on the Draft before it can be submitted. Saving the template with an active account clears the notice.
* Telebirr destinations take the payee's current, active details of that kind (the person branch now checks `is_active`).
* Also fixed: generation failed for a supplier with several active bank accounts (a scalar subquery returned more than one row).
* `recurring_destination_history.bank_account_id` records the account with each destination change. Changing the account is a change of
  destination for DM12: whoever set it cannot verify or authorize the Drafts.

## Notices

* Deactivating a **supplier's** bank account notifies (`SUPPLIER_BANK_DETAILS_DEACTIVATED`) the linked companies' verifiers and the creators of open
  requests (Draft, Scheduled, Reserved, Verified, Authenticated) on **any version** of the account.
* Deactivating a **person's** bank account now has its own notice, `PERSON_BANK_DETAILS_DEACTIVATED` (*"<name>: a bank account was
  deactivated"*). It goes to the company's verifiers and the creators of open requests on the account.

## The migration

* It adds the columns and keys, then fills each existing request's account from its version, with triggers suspended for that one UPDATE.
  Nothing else changes: versions, destination states, workflow states, audit history, issued letters and their PDFs.
* Existing recurring payments are left **without** an account. No one is chosen for them. Their next Draft is created without a destination,
  with a notice to choose one.
* `ops/verify-integrity.sql` adds two checks, both guarded so the script still runs on older schemas:
  * *request whose bank account is not the account of the payment details it names*
  * *recurring payment whose bank account is not a bank account of its payee*

  The supplier status-history check now applies an account's deactivations and reactivations to every version that existed at the time. Before
  this, older versions of a deactivated, corrected account were counted wrongly.

## Decisions approved during implementation (29 November 2026)

1. A request to a Telebirr short code also names its details' identity (the Phase 3 account for that payee and kind). Telebirr payments are unchanged.
2. A recurring payment's bank-account messages come after the earlier checks (dates, amount, payee, debit account), so those messages still come first.

## Tests

* `tests/request-bank-accounts.test.ts`: derivation, keys, the server's checks, never preselected, edits, workflow, corrections and deactivations,
  recurring payments (several accounts, inactive, people, templates without an account), notices, integrity, and the migration from the schema before.
* `tests/e2e/request-bank-accounts.e2e.ts`: the request form and the recurring form in a real browser.
