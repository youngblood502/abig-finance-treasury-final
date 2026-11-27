# One-time payees in Phase 2: proposed design

25 November 2026. **Design A was approved by the project user the same day and is built** (`20261125000400_one_time_destinations`). Kept as it was put to the user.

## What exists today
- `one_time_payees` is append-only: triggers refuse UPDATE, DELETE and TRUNCATE. One row belongs to one request (`payment_requests_one_time_payee_once`).
- A row has a name, a phone, and optionally bank, last four digits and the encrypted number. The phone is both the contact number and the Telebirr number.
- A correction while the request is a draft is already a **new row**: `one_time_payee_revise` points the draft at it, and both the entry and the change are audited. Only the creator can do it.
- After submission nothing can be corrected except by returning the request. An authorized request cannot be corrected at all.

## Two designs

| | **A. New rows, linked to the one they replace (recommended)** | B. Side table of destinations |
|---|---|---|
| Data | New columns on `one_time_payees`, empty for existing rows; a correction is a new row with `replaces_id` | New append-only table `one_time_payee_destinations`, several rows for each payee |
| Append-only | Kept exactly: adding an empty column updates no row, triggers stay on, the chain of rows is the history | Kept; but a payee's data is then in two places |
| Existing requests | Read as they are; no backfill of rows | Existing phone and bank must be copied or read through a rule |
| Fits today's model | Yes: the same pattern as a draft's correction, the same reveal functions, the same policies | A second model, with its own policies, reveal functions and integrity checks |
| Cost | One more link to follow | More tables, more places for a mistake |

**Recommended: A.** It is the smaller change, keeps one record of what was entered, and needs no switched-off trigger.

## Data model (A)
New columns, all empty on existing rows:

| Column | Meaning |
|---|---|
| `payee_class` | `BUSINESS` or `INDIVIDUAL`. Required for every new row by a check that does not look at existing rows (`NOT VALID`). Existing rows stay empty, are listed for review, and are never guessed |
| `telebirr_mobile` | `+2517…`/`+2519…`, separate from the contact phone |
| `telebirr_short_code` | Not empty, no whitespace |
| `branch_name_en`, `branch_name_am` | Only with bank details. Head Office is a print-time default |
| `replaces_id` | The row this one corrects. Unique: a row is corrected at most once, so the chain has one end |
| `replaced_reason` | Why, required when `replaces_id` is set |

- **Rows from before:** a request that pays an old row by Telebirr keeps using its phone, if it is a mobile number, as today. No row is changed and nothing is copied. A correction of such a row is a new row and needs a class.
- **Destination of the request:** `payment_requests.destination_type` says which of the row's details is paid. Defaults: business → short code, individual → mobile (wallet only). Nothing is preselected if that detail is missing or not allowed (DM8).
- **"No longer current":** a row that another row replaces. This is the equivalent of an outdated supplier detail (DM11). One-time details have no separate deactivation, so nothing is ever "deactivated".

## Workflow
1. **Draft:** as today, the creator corrects freely; each correction is a new row. Choosing a class is required the next time a draft with an old row is saved.
2. **Correct the details** of a request that is SCHEDULED, RESERVED, VERIFIED or AUTHORIZED: an Accountant of the company enters the right details and a reason. This creates the new row. **The request still points to the old one**, is flagged and cannot be sent (DM2).
3. **Choose them on the request:** the Accountant then chooses the corrected row. On the screen steps 2 and 3 are one form with one confirmation; in the database they are two recorded steps of one transaction.
   - SCHEDULED: stays Scheduled, same date.
   - RESERVED or VERIFIED: back to RESERVED, reservation kept.
   - AUTHORIZED: stays authorized and is held; verified, then authorized again by two other people (DM1, DM10). No balance entry. Refused once sent.
4. **Or confirm the old details:** by verification and authorization, as for other payees (DM2).

## Safeguards
- Who: an Accountant of the request's company (`payment_request:update`), never a person outside it. The person who corrected can neither verify nor authorize that request.
- The rule "entered by the person who creates the request" stays for drafts. For a correction the new row's `created_by` is the Accountant who corrected, allowed only through this function and only if the row replaces the request's own row.
- The name of the payee may be corrected too; if it changes, it is part of the audit entry and of what is verified again. A different payee is a new request.
- Same number as another payee: allowed with a warning (DM7).
- A row still belongs to one request only.

## Audit
`ONE_TIME_DESTINATION_CHANGED`: who, when, request, reason, old and new row ids, and for each changed field the old and new value (account numbers as last four digits; the full ones stay encrypted in the two rows). Plus the request's own `adjustment_history` and `approval_events`, as for suppliers.

## Compatibility
- Existing rows, requests, reports, vouchers and reveal functions keep working; nothing existing is updated.
- The new check is `NOT VALID` on purpose: validating it would fail on honest old rows.
- Read access stays: the creator, and members who may see a request that uses the row. A replaced row stays readable to members who can see the request that used it.
- Recovery: nothing to undo but a new column; no data is transformed.

## Decision
Approved: design A. Everybody who entered a row of the chain is barred from verifying and authorizing (DM12), and a payment ever recorded as sent is not corrected (DM11). One point was made stricter while building: a correction is refused for a cash or cheque payment, which goes to no details.
