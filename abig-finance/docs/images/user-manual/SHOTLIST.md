# Screenshots for USER-MANUAL.md

Captured 1 December 2026 from the real application (after the Stage 5 redesign), with demo data only, at 1440 px wide, in light mode.
Instance: the existing disposable preview database `abig_test_preview` on the isolated test server (127.0.0.1:55432), started with the
`abig-preview` launch configuration; no migrations were run. Changes made there for the pictures: demo passwords set, Amharic names of
Awash and CBE, ASKU Awash current full number and Amharic branch, a CBE account for Addis Hardware Traders, requests PR-000008 to PR-000010,
PR-000002 and PR-000010 verified and authenticated, an opening balance, a balance check and a reconciliation in progress, and the worker's
bell step run once. Red numbered circles were added in the browser before capture; the two-step QR code and key are covered.
To retake, repeat the same steps; replace a file with the same name.

| ID | File | Signed in as | Page / state | Manual section |
|---|---|---|---|---|
| S-01 | s01-sign-in.png | (signed out) | /login | 3.1 |
| S-02 | s02-account-menu.png | meron@abig.test | Account menu open | 3.3 |
| S-03 | s03-two-step-setup.png | meron@abig.test | /account/security after "Set it up" (demo account only; the QR code is a throwaway secret) | 3.4 |
| S-04 | s04-main-layout.png | dawit@abig.test | Dashboard, whole frame, numbered parts | 4 |
| S-05 | s05-dashboard-accountant.png | meron@abig.test | Dashboard | 5 |
| S-06 | s06-status-tracker.png | meron@abig.test | A request page, status tracker | 7.1 |
| S-07 | s07-companies.png | admin@abig.test | /admin?tab=companies | 8 |
| S-08 | s08-people.png | admin@abig.test | /admin?tab=users | 9 |
| S-09 | s09-roles.png | admin@abig.test | /admin?tab=roles, Finance Manager permissions open | 9.9 |
| S-10 | s10-suppliers.png | meron@abig.test | /suppliers with "Add a supplier" open | 10.1 |
| S-11 | s11-supplier-bank-accounts.png | dawit@abig.test | Supplier Details, Bank accounts section | 10.2 |
| S-12 | s12-accounts.png | kebede@abig.test | /accounts | 11.1 |
| S-13 | s13-new-request.png | meron@abig.test | /requests/new filled in, not saved | 12 |
| S-14 | s14-request-list.png | meron@abig.test | /requests with filter bar | 12.7 |
| S-15 | s15-request-detail.png | meron@abig.test | A Reserved request page | 12.7 |
| S-16 | s16-approvals.png | dawit@abig.test | /approvals with Review panel open | 13 |
| S-17 | s17-recurring.png | meron@abig.test | /recurring with "Add a recurring payment" open | 15.3 |
| S-18 | s18-letter-templates.png | dawit@abig.test | /letters | 16.2 |
| S-19 | s19-letter-preview.png | meron@abig.test | /requests/{id}/letters/{inst} of an authenticated transfer | 16.4 |
| S-20 | s20-weekly-treasury.png | meron@abig.test | /treasury | 17.1 |
| S-21 | s21-balance-check.png | meron@abig.test | /treasury/{account} with balance check form | 17.3 |
| S-22 | s22-reconciliation.png | meron@abig.test | /treasury/week/{id} while preparing | 17.4 |
| S-23 | s23-reports.png | dawit@abig.test | /reports | 18 |
| S-24 | s24-notifications.png | dawit@abig.test | Bell open | 19 |
| S-25 | s25-authenticate-confirm.png | kebede@abig.test | Authenticate confirmation box with the balance effect | 13.4 |

Which instance to use must be agreed with the project user first (for example an existing `npm run preview:setup`
preview, or an isolated throwaway PostgreSQL 18 cluster). Do not migrate the shared local server or the test server on port 55432.
