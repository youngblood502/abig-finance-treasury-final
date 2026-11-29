# Vendor bank accounts (ABIG-PMS Phase 3)

Status, 28 November 2026: implemented on `treasury-phase1`, not committed. Migration `20261128000000_vendor_bank_accounts`. Decisions 1 to 11 of the Phase 3
inspection report, approved 28 November 2026. Phase 2 (Companies and Vendors restructuring) is deferred: suppliers and people stay two modules.

## Model

| Part | Where |
|---|---|
| Account identity | `supplier_bank_accounts`, `person_payment_accounts` (id, payee, kind). Every version names its account; a composite foreign key keeps payee and kind the same. Never updated or deleted. |
| Versions | `supplier_bank_details`, `person_payment_details`, as before, plus `account_id`, `account_holder`, `bank_id`, `bank_name_am`; people also `is_active` and the deactivation fields. |
| Current | One current version per account (`*_one_current_per_account`); Telebirr: one current per payee and kind (`*_one_current_telebirr`), as before. |
| Status history | `supplier_bank_detail_status_events` (now with `account_id`), `person_payment_detail_status_events` (new). |
| Existing data | Each payee's versions of a kind became one account (a payee had one bank account until now). No version, status, link or request changed. |

## Rules

1. **Several bank accounts** per supplier or person. Telebirr details are unchanged.
2. **Bank from the registry** (`banks`): its English and Amharic names are stored on each version. A bank without an Amharic name is refused, with the step to take.
3. **Account holder** required for every account added through the application (2 to 200 characters). Versions from before keep no holder ("not recorded").
   Letters do not print it.
4. **Corrections** are new versions of the same account (`*_bank_account_correct`); the number may be left out to keep the current one. **Deactivation and
   reactivation** apply to every version of the account (`*_bank_account_deactivate` / `_reactivate`); the detail-level functions of before now act on the account.
5. **Who:** suppliers as before (enter: an Inputter anywhere; deactivate: `supplier:manage` or `payment_request:verify`; reactivate: `payment_request:verify`, not the
   person who entered the current version). People: `payee:manage` in the person's company to add and correct; deactivate with `payee:manage` or `payment_request:verify`
   there; reactivate with `payment_request:verify` there, not the person who entered it.
6. **Full numbers** for any signed-in user (`app_can_reveal_supplier`, `app_can_reveal_person`); never without a user. Encryption and the reveal-only path are unchanged.
   Company accounts keep their own rule.
7. **No duplicate active number within a payee**: checked by the application (`assertNotDuplicate`, under `bank_account_lock`), since the numbers are encrypted.
   Warnings across payees are unchanged.
8. **Requests**: `destination_current` follows the request's own account. A second account leaves requests on the first current; a correction makes requests on the
   earlier version `OUTDATED` and a deactivation `DEACTIVATED`, with the request-level hold and review of before (`wf_change_destination`, `wf_confirm_destination`).
   A person's deactivated account is `DEACTIVATED` too, and cannot be chosen.
9. **Notices** to the linked companies' Finance Managers on supplier account additions, corrections (`SUPPLIER_DESTINATION_CHANGED`), deactivations and
   reactivations. Every change is audited with the account and the old and new values.
10. Telebirr details and one-time payees are unchanged. 11. Supplier accounts stay ETB.

## For Phase 4

`supplier_bank_accounts_of(supplier)` and `person_bank_accounts_of(person)` list a payee's bank accounts with their current version and status; the selectable ones
are those with `is_active`. Nothing in Phase 3 selects an account for a request: the request form lists each active account's current version as it listed current
details before, and preselects no bank account.

## Screens

Suppliers and People: a **Bank accounts** section in each panel (list with bank in English and Amharic, branch, holder, full number behind the eye button, status;
Correct, Deactivate, Reactivate; Add a bank account). The section below keeps Telebirr details and every version of all details.

## Not changed

Payment authorization, verification, scheduling, recovery, letters, Telebirr, one-time payees, encryption. Legacy database functions (`supplier_destination_add`,
`person_destination_add` and their wrappers) still accept bank details for compatibility (seed, scripts, tests): they correct a payee's only active account or start
one without a holder, and are refused when the payee has several. The application no longer uses them for bank accounts.

## Checks

`ops/verify-integrity.sql`: one current version per account and per Telebirr kind, newest version current, one active status per account, holder and Amharic name on
every version entered since Phase 3. The migration stops, changing nothing, if a payee has two current details of a kind or a request pays to another payee's details.
