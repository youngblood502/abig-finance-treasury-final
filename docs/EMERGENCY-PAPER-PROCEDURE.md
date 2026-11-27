# Manual paper emergency procedure (release of 26 November 2026)

**Mandatory for this release** (project user's decision of 26 November 2026; register `07` §9 B, `05` §15 item 11). Emergency letters are **not** produced by
ABIG-PMS in this release: there is no emergency screen, number series, registration or report in the application (Phase 6a). This procedure is the
safeguard instead. It follows the approved rules of `payments-letters/01-business-requirements.md` §6e (O9, U1, U5, IC2–IC6, IC11, M2, T2), except where it
says what replaces a step that needs Phase 6a. Nothing in it changes the normal workflow, and ABIG-PMS never treats an emergency payment as executed or paid.

## 1. When it may be used (IC2)
1. **System outage**: ABIG-PMS is unavailable; or
2. **Exceptional business urgency**: waiting for the normal approval would cause serious business or operational consequences.

Every use needs a written justification. It never replaces or authorizes a normal request.

## 2. Who
- A **Finance Manager** of the issuing company (or an `OWNER_FM`) may declare an outage, and establishes and authorizes an emergency payment alone; no second
  approval is required (O9). The **System Administrator** may do the same (SA).
- The **issuing company** is the legal owner of the bank account the money leaves (as for normal letters, §9).
- **Custody:** each issuing company's Finance Manager holds that company's paper register and its controlled blank forms.

## 3. What must exist before go-live (readiness, `05` §15 item 11)
| Item | Owner | Evidence |
|---|---|---|
| A **pre-numbered paper register** per issuing company and Ethiopian year, series `{ABBREV}-EMG-PMS-{sequence}/{Ethiopian year}` (e.g. `ASKU-EMG-PMS-001/2019`), bound, pages numbered | Each company's Finance Manager | Photograph of the first page; register handed over and signed for |
| **Controlled blank forms** of the approved emergency letters (samples EF1–EF4: one page for a bank account, one for a Telebirr short code), printed **without** the samples' review markings, each copy numbered and listed | Each company's Finance Manager | Copy list with copy numbers and holder; one printed copy checked at 100% scale |
| An **outage declaration form** (start, reason, declaring person, affected services and companies, end) | Finance | Blank form on file |
| An **emergency record form** (section 5) | Finance | Blank form on file |
| A named **System Administrator** and Finance Manager reachable for each company | Owner | Contact list |
| A **cross-reference list** per company (section 7) | Each company's Finance Manager | Empty list opened |

The samples carry review markings and may not be used as they are; producing the clean controlled copies is a release task (see `07` §9 A).

## 4. Steps for one emergency payment
1. **Declare** (outage case) on the declaration form: time, reason, scope (group-wide by default, or the companies affected), name. Keep it with the register.
2. **Justify and authorize**: the Finance Manager writes the justification (outage or urgency) and authorizes the payment on the emergency record (section 5).
3. **Allocate the number first**: write the next number in the company's register, with date and time, beneficiary, amount and authorizer, **before** the letter
   is written. A number is never reused, never skipped, never a normal `-PMS-` number.
4. **Prepare the letter** on a controlled blank form of the issuing company, writing the register number, the date in the Ethiopian calendar
   (`ቀን፡ {month} {day} ቀን {year} ዓ.ም`), the accounts, the amount in figures and words, and the beneficiary as the form requires (short code only for a
   Telebirr short code, T4). Sign and stamp it.
5. **Spoiled letter or number**: mark the register line `VOID` with the reason, date, responsible person and evidence; keep the spoiled letter if it was
   printed. Where no letter was printed, the evidence is the Finance Manager's signed note on the register line.
6. **Deliver** to the bank; record who delivered it and when. Keep a signed copy.
7. **If the payment relates to an existing ABIG-PMS request** (authorized or not): write the request number on the emergency record and on the
   cross-reference list. From then on **no normal letter is generated for the installment it pays** (section 7).

## 5. The emergency record (minimum, `01` §6e)
Issuing company and bank account; beneficiary and destination details; amount and payment purpose; the linked request number, if any; the justification
(declaration or urgency); the authorizing Finance Manager or System Administrator; issue date and time; the register number; who prepared and who delivered
the letter; the signed copy and supporting documents; and, later, the bank's confirmation and the reconciliation reference.

## 6. After the emergency
- **Outage end**: record the end time on the declaration.
- **Records stay on paper and in the company's controlled file** (scans in the company's document store). The application has no place for them in this
  release; they are registered in ABIG-PMS when Phase 6a is delivered, with their original numbers unchanged.
- **Weekly reconciliation**: the Accountant matches the bank-statement line of each emergency payment to its register entry; it is not matched to a normal
  request's payment line unless the cross-reference list names that request (section 7).
- **Discrepancies** (a register gap or duplicate, a mismatch with the letter or the request): the Finance Manager investigates, documents, and closes or
  escalates (IC6). The original letter and number are never altered.

## 7. Preventing a double payment (no application support in this release)
The application cannot see an emergency payment. Therefore, for every request on the cross-reference list:
1. The Accountant **does not generate** a normal bank transfer letter for the installment the emergency letter paid. If one was already generated and sent,
   the Finance Manager informs the bank in writing that it must not be executed, and keeps the bank's acknowledgement.
2. The Finance Manager handles the normal request with the existing workflow (it stays as it is, or is cancelled or rejected where the workflow allows),
   and keeps the emergency register number with the request's paper file.
3. The weekly reconciliation confirms that the payment left the account **once**.

## 8. Not covered by this release
Emergency letters generated by ABIG-PMS, the `EMG-PMS` series in the database, registration and gap checks in the application, and emergency reporting
(Phase 6a). Payment execution is not in this release at all (Option A): a letter, normal or emergency, is not proof of payment.
