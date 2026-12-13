# ABIG-PMS (Payment Management System) User Manual

**ABIG-PMS: the Payment Management System, configured for ABIG**

For Accountants, Finance Managers, Owners (Authorizers) and System Administrators.

| | |
|---|---|
| Version of this manual | Draft 2, 1 December 2026 |
| Checked against | The application on branch `treasury-phase1`, after the screen redesign, as it was on 1 December 2026 |
| Screenshots | Taken from the real application on 1 December 2026, with demo data only (training copy). Red numbered circles were added to point at parts of the screen. |

> **Important.** PMS records and approves payments. It does **not** send money. Money only moves when someone at your company makes the transfer, writes the cheque or pays the cash, outside this application. A bank transfer letter is a document for the bank. Generating it does not mean the money has moved.

---

## Contents

1. [About this manual](#1-about-this-manual)
2. [What PMS does](#2-what-pms-does)
3. [Signing in and out](#3-signing-in-and-out)
4. [Finding your way around](#4-finding-your-way-around)
5. [The dashboard](#5-the-dashboard)
6. [Roles: who can do what](#6-roles-who-can-do-what)
7. [The complete payment workflow](#7-the-complete-payment-workflow)
8. [Companies (System Administrators)](#8-companies-system-administrators)
9. [People, roles and permissions (System Administrators)](#9-people-roles-and-permissions-system-administrators)
10. [Vendors: suppliers, individuals and one-time payees](#10-vendors-suppliers-individuals-and-one-time-payees)
11. [Company bank accounts and shared access](#11-company-bank-accounts-and-shared-access)
12. [Creating payment requests](#12-creating-payment-requests)
13. [Reviewing: verifying and authenticating](#13-reviewing-verifying-and-authenticating)
14. [After authentication: paying and recording](#14-after-authentication-paying-and-recording)
15. [Installments, scheduled requests and recurring payments](#15-installments-scheduled-requests-and-recurring-payments)
16. [Bank transfer letters](#16-bank-transfer-letters)
17. [Weekly treasury: balances and reconciliation](#17-weekly-treasury-balances-and-reconciliation)
18. [Reports](#18-reports)
19. [Notifications](#19-notifications)
20. [Audit history](#20-audit-history)
21. [Other administration settings](#21-other-administration-settings)
22. [Troubleshooting](#22-troubleshooting)
23. [Frequently asked questions](#23-frequently-asked-questions)
24. [What is not available yet](#24-what-is-not-available-yet)
25. [Glossary](#25-glossary)
26. [Appendix A: Demo people for training](#appendix-a-demo-people-for-training)
27. [Appendix B: Points to confirm](#appendix-b-points-to-confirm)

---

## 1. About this manual

### Who it is for
This manual is for everyone who uses PMS at work:

- **Accountants**, who prepare payment requests, keep bank balances up to date and reconcile accounts.
- **Finance Managers**, who check (verify) requests and review reconciliations.
- **Owners**, who give the final approval (authenticate) and manage bank accounts. In this manual "Owner" and "Authorizer" mean the same role.
- **System Administrators**, who set up companies, people and roles.

You do not need any technical knowledge.

### How to read it
- Sections 2 to 7 explain the basics. Everyone should read them.
- Sections 8 to 21 explain each part of the application. Read the parts that match your role. Each section starts with **Who can do this**.
- Sections 22 to 25 help when something goes wrong, and explain words you may not know.

### Writing conventions
- **Bold words** are names you see on the screen, such as a button (**Save and submit (reserve funds)**) or a menu item (**Payments > Approvals**).
- "Click" means click with the mouse, or tap on a phone or tablet.
- Amounts are shown as **ETB 1,250.00**. Times are shown in Addis Ababa time.
- Examples use the demo companies (ASKU PLC, BEES PLC, Berbero Petrochemical PLC, Daily Mart) and demo people. They are not real.

### A note about screen names
The names of buttons and menus in this manual were checked against the screens on 1 December 2026. If a later version changes a name slightly, look for the closest match. The steps stay the same.

The pictures come from a training copy with demo companies and people. Your figures, companies and names will differ.

---

## 2. What PMS does

PMS helps the ABIG group of companies control payments. It answers four questions:

1. **How much money do we have?** Each bank account, Telebirr wallet and cash box has a balance that your Accountants keep up to date.
2. **What do we want to pay?** Accountants enter payment requests: who is paid, how much, when, and from which account.
3. **Who approved it?** Every request goes through two approvals by two different people: a Finance Manager verifies it and an Owner authenticates it.
4. **Was it really paid?** Every week, the Accountant compares the system with the bank statement. A payment becomes **Paid** only when it is found on the statement.

### What PMS does not do
- It has **no connection to any bank**. Balances and statements are typed in by people.
- It does **not send money**. Your staff make the transfer, cheque or cash payment themselves.
- It does not do general accounting (journals, ledgers, financial statements).

### Key ideas

**Company.** Each company in the group (for example ASKU PLC) has its own requests, suppliers it uses, people and accounts.

**Account.** A place money is paid from. There are three kinds:

| Kind | Used to pay by |
|---|---|
| Bank account | Transfer or cheque |
| Telebirr wallet | Telebirr |
| Cash | Cash |

**Shared account.** One account can be used by several companies. It still has one balance. One company is its **legal owner**.

**The three balance figures.** Every account shows:

| Figure | Meaning |
|---|---|
| **Current** (system balance) | The last balance recorded for the account, less payments already approved. |
| **Reserved** | Money set aside for requests that are waiting for approval. It cannot be used for anything else. |
| **Available** | What is free to use: Current minus Reserved minus the **minimum buffer**. |

*Example.* ASKU Awash current shows Current ETB 500,000.00, Reserved ETB 120,000.00 and a minimum buffer of ETB 30,000.00. Available is ETB 350,000.00. A new request for ETB 400,000.00 cannot be submitted from this account.

**Payment request.** A request to pay one supplier or one person. It moves through **statuses**:

| Status | What it means | Money effect |
|---|---|---|
| **Draft** | Being prepared. Only the person who created it can see it. | None |
| **Scheduled** | Will be submitted automatically on a chosen date. | None yet |
| **Reserved** | Submitted. Waiting for a Finance Manager to verify. | Amount is reserved |
| **Verified** | Checked by a Finance Manager. Waiting for an Owner. | Amount stays reserved |
| **Authenticated** | Final approval given. The amount is taken off the account's system balance. **Not yet paid.** | Current balance goes down; reservation released |
| **Paid** | Found on the bank statement in the weekly reconciliation. Final. | None (already taken off) |
| **Rejected** | Refused by an Owner. Final. | Reservation released |
| **Cancelled** | Cancelled by its creator. Final. | Reservation released |

---

## 3. Signing in and out

### 3.1 Signing in
**Who can do this:** everyone with an account.

1. Open the PMS address your administrator gave you in a web browser (for example Chrome or Edge).
2. Type your **Email** and **Password**.
3. If you have set up two-step verification, type the 6-digit code from your phone in **Authentication code**. If not, leave it empty.
4. Click **Sign in**.

You arrive on the **Dashboard**.

![The Sign in page, with the Email, Password and Authentication code fields numbered 1 to 3 and the Sign in button numbered 4](images/user-manual/s01-sign-in.png)

*Figure 1. The Sign in page, with the Email, Password and Authentication code fields numbered 1 to 3 and the Sign in button numbered 4.*

**Your first sign-in.** Your administrator gives you a **temporary password**. After you sign in with it, the application asks you to choose your own password before you can do anything else (see 3.3).

**Two-step verification is optional.** Nobody is made to set it up, on the live system or anywhere else. It is recommended, especially for approvers and System Administrators (see 3.4). Once you turn it on, every sign-in asks for the code.

**Common problems**

| Message | What to do |
|---|---|
| Your email or password is wrong (a general "not right" message) | Check your email address and Caps Lock, then try again. The message does not say which part is wrong, on purpose. |
| **Too many attempts. Try again in a few minutes.** | After 5 wrong tries, your account is locked for 15 minutes. Wait, or ask an administrator to unlock it. |
| You forgot your password | There is no "reset by email". The sign-in page says: **Forgot your password? Ask your system administrator for a new temporary one.** |

### 3.2 Staying signed in and signing out
- A session lasts up to **8 hours**. It ends earlier if you do nothing for **30 minutes**. Then you must sign in again.
- **To sign out:** click your name at the top right, then **Sign out**. You see "You have signed out."
- Always sign out on a shared computer.

### 3.3 Changing your password
**Who can do this:** everyone.

1. Click your name at the top right.
2. Click **Password**.
3. Type your **Current password**.
4. Type a **New password (at least 12 characters)** and type it again in **New password again**.
5. Click **Change password**.

You see "Password changed." You are signed out of your other devices.

![The account menu (name at top right) open, showing Password, Two-step sign-in, the light/dark theme option and Sign out](images/user-manual/s02-account-menu.png)

*Figure 2. The account menu (name at top right) open, showing Password, Two-step sign-in, the light/dark theme option and Sign out.*

**Common mistakes:** a new password shorter than 12 characters; the two new passwords are different ("The two new passwords are different.").

### 3.4 Setting up two-step verification
Two-step verification means you need your password **and** a code from your phone to sign in. It protects the company if someone learns your password.

**What you need:** a smartphone with an authenticator app, such as Google Authenticator, Microsoft Authenticator or Authy.

1. Click your name at the top right, then **Two-step sign-in**.
2. Click **Set it up**.
3. Open the authenticator app on your phone and scan the square picture (QR code). If you cannot scan it, type the key shown under the picture into the app.
4. The app shows a 6-digit code that changes every 30 seconds. Type it in **2. Enter the 6-digit code it shows**.
5. Click **Turn on**.

You see "Two-step verification is on." From now on, type the code from the app every time you sign in.

![The Two-step verification page after **Set it up**: the QR code, the key to type if you cannot scan, and the code field. (The code and key are hidden in this manual.)](images/user-manual/s03-two-step-setup.png)

*Figure 3. The Two-step verification page after **Set it up**: the QR code, the key to type if you cannot scan, and the code field. (The code and key are hidden in this manual.)*

**If the code is refused:** "That code is not right. Check the time on your phone and try again." The phone's clock must be correct. Set it to automatic time.

**To turn it off:** open **Two-step sign-in**, type your **Password** and **Current code**, and click **Turn off**.

**Lost your phone?** Ask a System Administrator to reset your two-step sign-in (section 9.6). Two-step sign-in is then off for you, and you sign in with your password until you set it up again.

### 3.5 Light and dark display
Click your name at the top right and use the theme option to switch between light and dark display. This only changes how the screen looks.

---

## 4. Finding your way around

![The main screen, with numbered labels: 1 menu (sidebar), 2 company switcher, 3 notification bell, 4 account menu, 5 page title, 6 main content](images/user-manual/s04-main-layout.png)

*Figure 4. The main screen, with numbered labels: 1 menu (sidebar), 2 company switcher, 3 notification bell, 4 account menu, 5 page title, 6 main content.*

### 4.1 The menu
The menu is on the left on a computer. On a phone, open it with the menu button at the top left. You only see the parts your role allows.

| Group | Menu item | What it is for |
|---|---|---|
| (top) | **Dashboard** | Your summary page |
| | **Notifications** | Everything you were told about, with filters (section 19) |
| Payments | **Payment requests** | All requests you can see |
| | **Approvals** | Requests waiting for your verification or authentication, and reversal or returned-funds requests waiting for your decision |
| | **Recurring payments** | Rent, salaries and other repeating payments |
| Cash & treasury | **Accounts** | Bank accounts, wallets and cash, with balances |
| | **Weekly treasury** | Opening balances, balance checks and reconciliation |
| Directory | **Vendors** | Suppliers and Individuals (people you pay) |
| | **Companies** | (System Administrators only) |
| Insights | **Reports** | Reports and downloads |
| Settings | **Letter templates** | Bank transfer letter templates and wording |
| | **Administration** | (System Administrators only) |

A small number next to a menu item shows how many things are waiting for you there.

### 4.2 Choosing a company
If you work for more than one company, a list at the top of the page lets you choose one company, or **All my companies**. Lists, totals and reports then show only that choice. The list only contains your own companies. If you work for one company, you just see its name.

### 4.3 Notifications
The bell at the top right shows a red number when you have unread notifications, and **Notifications** in the menu shows the same count. See section 19.

### 4.4 Lists and tables
Most pages show a table. You can usually:
- **Search** with the box above the table.
- **Filter** with the drop-down lists (for example Status or Method).
- **Sort** by clicking a column title.
- Move between pages at the bottom of the table.
- On a phone, scroll the table sideways.

### 4.5 Messages and confirmations
- After an action, a message appears at the top of the page. A green message means it worked. A red message tells you what went wrong and what to do.
- Important actions open a **confirmation box** first. It says what will happen, sometimes with figures (for example "Balance before" and "Balance after"). Read it before you click the confirm button. Click the other button (for example **Keep it** or **Not now**) to go back without changes.
- Many actions ask for a **reason**. The reason is saved in the history and shown to others.

### 4.6 Side panels
Buttons such as **Details** or **Review** open a panel on the side of the screen. It shows more information and the actions you can take. Close it to return to the list.

---

## 5. The dashboard

**Who can see it:** everyone. What you see depends on your role.

![The dashboard of an Accountant (Meron): the key figures, "Your week" with the accounts to check, and the charts](images/user-manual/s05-dashboard-accountant.png)

*Figure 5. The dashboard of an Accountant (Meron): the key figures, "Your week" with the accounts to check, and the charts.*

**Key figures at the top** (if your role can see them):

| Card | Meaning |
|---|---|
| **Available cash** | What is free to use on the active accounts you can see. A shared account counts once. |
| **Pending approval** | Requests that are Reserved or Verified. Money is reserved; nothing is paid yet. |
| **Approved, not yet paid** | Requests that are Authenticated: taken off the system balance, waiting for the bank statement. |
| **Scheduled obligations** | Requests that will be submitted automatically on their dates. Nothing is reserved yet. |

**Sections by role**

- **Your week** (Accountants): accounts with no opening balance, outstanding payments (with those over 14 days), your drafts, and requests **Returned to you** with the reason.
- **To verify** (Finance Managers): requests waiting for verification, and accounts in shortfall.
- **To authenticate** (Owners): requests waiting for authentication, and money paid out this week.
- **Charts:** cash position, requests by status, monthly activity and cash by company.
- **Upcoming obligations**, **Recent payment requests** and **Approval activity**.
- **Cash across your accounts**: every account with Current, Reserved and Available.

The page says: "Balances are the last recorded figures, not live bank balances." Remember this when you read the figures.

Accountants also see the **New payment request** button here.

---

## 6. Roles: who can do what

Your access comes from your **role in each company**. One person can have different roles in different companies. The table below shows the standard roles as they are set up when the system is installed. A System Administrator can change what a role may do (section 9.8), within the limits explained below.

### 6.1 The standard roles

| What | Accountant | Finance Manager | Owner | System Administrator |
|---|:-:|:-:|:-:|:-:|
| Number of companies | Exactly one | One or more (set on the role) | One or more | All |
| See dashboard, accounts, requests, reports | Yes | Yes | Yes | Yes |
| Create, edit, submit, schedule and cancel own requests | **Yes** | No | No | Yes |
| Record cheque number / bank reference after approval | **Yes** | No | No | Yes |
| Generate bank transfer letters | **Yes** (with account access, section 16) | No | No | Yes |
| Verify requests | **Never** | **Yes** | No | Yes |
| Authenticate (final approval) | **Never** | **Never** | **Yes** | Yes |
| Return a request for correction | No | Yes (when verifying) | Yes (when authenticating) | Yes |
| Reject a request (final) | No | **Yes** (when verifying) | **Yes** (when authenticating) | Yes |
| Reverse an unsent debit, or record returned funds, directly | No (asks instead) | **Yes** | **Yes** | Only through a Finance Manager or Owner role in the company |
| Ask for a debit reversal or for returned funds to be recorded | **Yes** | No (acts directly) | No (acts directly) | No |
| Approve or reject such a request | **Never** | **Yes** (not their own) | **Yes** (not their own) | Only through a Finance Manager or Owner role in the company |
| Adjust a request during review | No | Yes | Yes | Yes |
| Add and correct suppliers and their bank accounts | Yes | Yes | No (view only) | Yes |
| Add and correct individuals (people paid) | Yes | Yes | No (view only) | Yes |
| See a person's full ID number on a request | Yes | Yes | Yes | Yes |
| Reactivate a payee's deactivated bank account | No | Yes (not if they entered it) | No | Yes |
| Manage recurring payments | Yes | View only | View only | Yes |
| Enter balances (opening and balance checks) | Yes | No | No | Yes |
| Prepare the weekly reconciliation | Yes | No | No | Yes |
| Review and lock the weekly reconciliation | No | **Yes** | No (view only) | Yes |
| Register accounts, share them, set buffers, deactivate | No | No | **Yes** | Yes |
| Letter templates and standard wording | No | **Yes** | No | Yes |
| Company letter settings (abbreviation, letterhead, footer) | No | No | No | **Yes** |
| Companies, people, roles, tax and email settings | No | No | No | **Yes** |

### 6.2 Rules that always apply
These rules are built into the system. Nobody can switch them off, not even an administrator.

- **Three different people.** The person who creates a request, the person who verifies it and the person who authenticates it must be three different people. This holds even for someone who has several roles. *Example:* Yared is Accountant, Finance Manager and Owner at ASKU. He cannot verify or authenticate his own request, and after he verifies Meron's request he is not offered Authenticate for it.
- **Payment details.** Whoever entered or chose where a payment goes cannot verify or authorize that same payment.
- **Accountants never approve.** An Accountant role can never be given verification, authentication or rejection, direct reversal or recording of returned funds, or the approval of reversal and returned-funds requests.
- **Nobody decides their own reversal or returned-funds request.** This holds even for someone with several roles: Yared can ask as an Accountant, but another Finance Manager or Owner must decide.
- **Finance Managers never authenticate.**
- **Nobody gets administration through a role.** Managing users and companies belongs only to System Administrators.
- **An Accountant works for one company only.** This limit cannot be changed.
- **History cannot be changed.** Approvals, changes, payments and the audit trail cannot be edited or deleted.

### 6.3 Group reporting (read only)
Some people, for example group finance staff, get **group reporting** for one or more companies. They can read requests, accounts and reports of those companies, but cannot act. They see amounts, accounts, dates and statuses. They do **not** see who is paid, invoices, documents or who approved. *Example:* Selam has group reporting for ASKU and BEES.

### 6.4 System Administrators
System Administrators have full access to every company. They can also verify and authenticate, but the "three different people" rule still applies to them, and their approvals are recorded as made by an administrator. In normal work, approvals should be left to the Finance Managers and Owners.

---

## 7. The complete payment workflow

### 7.1 The steps

```
 Accountant              Finance Manager          Owner                    Accountant / Bank
 ----------              ---------------          -----                    -----------------
 1 Create request
   (Draft)
 2 Submit  ------------> 3 Verify  -------------> 4 Authenticate  -------> 5 Make the payment
   (Reserved:              (Verified)               (Authenticated:          at the bank (outside
    money set aside)                                 taken off system         the app), record the
                                                     balance)                 cheque no./reference,
   or Schedule                                                                generate the letter
   (Scheduled -> submits                                                    6 Weekly reconciliation
    itself on the date)                                                       finds it on the
                                                                              statement -> Paid
```

![The status tracker at the top of a request page, showing the stages from Draft to Paid](images/user-manual/s06-status-tracker.png)

*Figure 6. The status tracker at the top of a request page, showing the stages from Draft to Paid.*

### 7.2 Which steps are approvals and which are real payments

| Step | Type | Does money leave the bank? |
|---|---|---|
| Create, submit, schedule | Preparation inside the system | No |
| Verify | **Internal approval** | No |
| Authenticate | **Internal approval** (final). The system balance goes down. | **No.** The system only records that the payment is approved and expected. |
| Paying at the bank, writing the cheque, paying cash | **Actual payment**, done by people **outside** the application | **Yes** |
| Recording cheque number / bank reference | Record keeping | No (it records a payment already made) |
| Generating a bank transfer letter | Producing a document for the bank | **No.** It is not proof of payment. |
| Weekly reconciliation and lock | Confirmation from the bank statement | No (it confirms money already left) |

### 7.3 What can stop a request
- **Return for correction** (Finance Manager or Owner): back to Draft, reserved money released, the creator fixes it and submits again.
- **Reject** (Owner only): final; reserved money released.
- **Cancel** (creator, before authentication): final; reserved money released.
- **Not enough money:** a request cannot be submitted if the account's Available balance is too small.
- **Problems with payment details:** if the payee's bank account was corrected or deactivated, the request is held until someone deals with it (section 12.9).

### 7.4 A full example
1. Meron (Accountant, ASKU) creates a request to pay Hawassa Packaging ETB 46,000.00 by transfer from ASKU Awash current, attaches the invoice PDF and clicks **Save and submit (reserve funds)**. Status: **Reserved**. ASKU Awash's Reserved figure goes up by ETB 46,000.00.
2. Dawit (Finance Manager, ASKU) opens **Approvals**, sees it under **Waiting for verification**, checks it and clicks **Verify**. Status: **Verified**.
3. Kebede (Owner, ASKU) sees it under **Waiting for authentication** and clicks **Authenticate**. Status: **Authenticated**. Current and Reserved both go down by ETB 46,000.00. Available does not change.
4. Meron generates the bank transfer letter, which the authorized signatories sign and take to the bank. She records the bank reference on the request.
5. At the end of the week Meron reconciles ASKU Awash and matches the payment to the statement. Dawit (or another Finance Manager who did not work on it) locks the week. Status: **Paid**.

---

## 8. Companies (System Administrators)

**Who can do this:** System Administrators only.
**Where:** **Directory > Companies** (or **Administration**, tab **Companies**).

![The Companies tab with the list of companies and their status badges](images/user-manual/s07-companies.png)

*Figure 7. The Companies tab with the list of companies and their status badges.*

### 8.1 Adding a company
**What you need:** a code (capital letters, digits or underscore, 2 to 20 characters, for example `ASKU`), the company name, its TIN (6 to 20 letters, digits or hyphens; must be unique) and a phone number.

1. Open **Companies** and click **Add a company**.
2. Fill in **Code (capitals)**, **Company name**, **TIN number** and **Phone**.
3. Save.

The code can never be changed afterwards. The new company has the status **Setup required**.

### 8.2 Setting up and activating a company
A company cannot create payment requests until it is **activated**. To be activated it needs:
- at least one active account or wallet of its own, and
- three different people who can create, verify and authenticate requests (an Accountant, a Finance Manager and an Owner).

1. Register an account for the company (section 11.2, done by an Owner of the company or an administrator).
2. Add the people and give them roles (section 9).
3. Open the company (**Details**). The **Status** section lists anything **Still missing**.
4. When the list is empty, it says "Its setup is complete." Click **Activate** and confirm.

### 8.3 Editing company details
Open the company and change **Company name**, **TIN number** or **Phone**, then click **Save**. Saving never changes the company's status.

### 8.4 Logo
In the company panel, under **Logo**, upload a logo (**Upload logo** / **Replace logo**). It appears on payment vouchers. **Remove logo** makes vouchers show the company code instead. The history is kept.

### 8.5 Letter settings
Under **Bank transfer letters** in the company panel:
- **Abbreviation (2 to 12 capital letters or digits)**: used in letter numbers, for example `ASKU-PMS-001/2019`. It is locked once the company has issued its first letter.
- **Letterhead** and **footer** images: printed on every letter the company issues. **Remove** affects only letters issued from then on.

Without an abbreviation, the company cannot issue letters.

### 8.6 Deactivating and reactivating a company
- **Deactivate** marks the company inactive. Its history stays readable. It cannot create or submit requests, and its scheduled requests are held. This is refused while the company has requests waiting for approval, authenticated payments not yet paid, or a reconciliation in progress on an account it owns.
- **Reactivate** checks the setup again first. Scheduled requests then continue.
- An active company keeps its setup. A change that would break it (closing its last account, removing a required person, switching off a needed role) is refused with the reason. Put the replacement in place first.

---

## 9. People, roles and permissions (System Administrators)

**Who can do this:** System Administrators only.
**Where:** **Administration**, tab **People and access** and tab **Roles and permissions**.

![The People and access tab, showing people with their company roles and status badges (Active, Temporary password, Locked)](images/user-manual/s08-people.png)

*Figure 8. The People and access tab, showing people with their company roles and status badges (Active, Temporary password, Locked).*

### 9.1 Adding a person
1. Open **Administration > People and access** and click **Add a person**.
2. Type the **Full name** and **Work email**.
3. Click **Create with a temporary password**.

A **temporary password is shown once**. Write it down and give it to the person privately. They must change it at first sign-in. Then give them access (9.2).

### 9.2 Giving access to a company
1. In the list, click **Open** next to the person.
2. Under **Company access**, choose the company in **Add to company** and click **Add to company**.
3. Choose the person's roles in that company and click **Save roles**.

**Limits:** an Accountant can be in only one company. A role with a company limit is refused if the person already holds it in that many companies. The message explains why.

*Example:* Giving Meron (Accountant, ASKU) the Accountant role in BEES is refused. Giving Dawit (Finance Manager) several companies is allowed.

### 9.3 Removing access to a company
Under **Company access**, click to remove the company and confirm (**Remove access**). The person loses the company and everything in it. Their past actions stay on record. If the company depends on this person (section 8.2), the change is refused until a replacement is in place.

### 9.4 Group reporting
Under **Group reporting**, choose the company in **Allow reporting for** and click **Allow read-only reporting**. Remove it the same way.

### 9.5 Changing name or email
Under **Name and email**, change **Full name** or **Email address (used to sign in)** and click **Save name and email**.

### 9.6 Sign-in help
Under **Sign-in and status**:

| Button | When to use it | What happens |
|---|---|---|
| **Reset password** | The person forgot their password | Their current password stops working. You get a temporary one to give them privately. |
| **Unlock** | The person is locked after 5 wrong tries | They can try again at once. |
| **Reset two-step** | Lost or new phone | Their current phone stops working and two-step sign-in is off for them until they set it up again. |

### 9.7 Deactivating and reactivating a person
Use **Deactivate** when someone leaves or must be stopped at once. Type the reason in **Why**.

- The person is signed out everywhere and cannot sign in.
- The confirmation lists every active company that depends on them. **Those companies are deactivated in the same step.** Add a replacement to each company and reactivate it (section 8.6).
- Requests, balances and history stay. Payments already reserved, verified or authenticated can still be finished by others.
- **Reactivate** lets them sign in again with the access they had. It does not reactivate any company.

If you only suspect someone knows their password, a password reset and two-step reset is enough.

You cannot deactivate yourself or remove your own administrator rights.

### 9.8 Administrator rights
On the person's page, **Make admin** gives full access to everything. **Remove admin** takes it away; the person keeps any company access. Keep more than two administrators, and let only one make such changes at a time.

### 9.9 Roles and permissions
**Where:** **Administration > Roles and permissions**.

![The Roles and permissions tab, with the permissions of the Finance Manager role open](images/user-manual/s09-roles.png)

*Figure 9. The Roles and permissions tab, with the permissions of the Finance Manager role open.*

- The list shows each role, how many people have it, its **Company limit** and number of permissions. Built-in roles are marked **Built in**.
- **Add a role:** click **Add a role**, give a **Code (capitals)**, **Name**, **Description** and **Most companies per person (empty = no limit)**. Then choose its permissions.
- **Change a role:** open it to change name, description or company limit (**Save role**), or its permissions (**Save permissions**). The change applies at once to everyone with the role.
- Permissions a role can never hold are greyed out: user and company administration for any role; verification, authentication and rejection, direct reversal and recording of returned funds, and approving reversal or returned-funds requests for Accountants; authentication for Finance Managers.
- Reversal and returned-funds requests have their own permissions: **payment_credit:request** (asking; Accountants) and **payment_credit:approve** (deciding; Finance Managers and Owners). Approving also needs the permission the credit itself needs (**payment_request:reverse** or **payment_request:record_return**) in the paying company.

---

## 10. Vendors: suppliers, individuals and one-time payees

**Where:** **Directory > Vendors**. It has two tabs: **Suppliers** and **Individuals**.

There are three kinds of payee:

| Kind | Use it for | Where it is kept |
|---|---|---|
| **Supplier** | A business you buy from. One list for the whole group. | Suppliers tab |
| **Individual** | A person you pay, for example a driver, consultant or employee. Belongs to one company. | Individuals tab |
| **One-time payee** | Someone you will pay only once. Nothing is registered. | Only on the request |

### 10.1 Suppliers
**Who can do this:** add and correct: Accountants, Finance Managers, administrators. View: also Owners.

![The Suppliers list with the Add a supplier panel open](images/user-manual/s10-suppliers.png)

*Figure 10. The Suppliers list with the Add a supplier panel open.*

**Adding a supplier**
1. Click **Add a supplier**.
2. Type the **Legal name**. **TIN (optional)** and **Phone (optional)** can be added.
3. Choose the company that uses it in **Use for company**.
4. Click **Add supplier**.

You see: "Supplier added. Cash and cheque requests can be made now. For transfers and Telebirr, add payment details."

**Linking a supplier to another of your companies:** open the supplier (**Details**), go to **Your companies that use this supplier**, choose the company in **Use for company** and click **Link**.

**Correcting name, TIN or phone:** in the supplier panel, change the fields and click **Save**. Name, TIN and status cannot change while the supplier has requests in progress. The phone can.

**Common mistakes:** entering a supplier that already exists (search first; the TIN must be unique across the group).

### 10.2 Supplier bank accounts
A supplier can have several bank accounts.

**Adding a bank account**
1. Open the supplier (**Details**). Under **Bank accounts**, click **Add a bank account**.
2. Choose the **Bank** from the list. The bank must have an Amharic name (see 10.5).
3. Type the **Branch, in English (optional)** and **Branch, in Amharic (optional)**. Leave both empty for the Head Office.
4. Type the **Account holder**: the name on the account, as the bank has it.
5. Type the **Full account number**.
6. Click **Add bank account**.

It can be used at once. The Finance Managers of every company that uses this supplier are told. Lists show only the last 4 digits; click the eye button to see the full number (every view is recorded).

**Correcting a bank account:** click **Correct this account**, change the details (leave the number empty to keep it) and click **Save correction**. A correction is a new version of the same account. Requests that name the earlier version are held until they are reviewed (section 12.9).

**Deactivating:** click **Deactivate**, give a reason and confirm. No new payment can use it. Requests that already name it are not cancelled, but cannot go on to payment until other active details are chosen. Who: anyone who can manage suppliers, or a Finance Manager.

**Reactivating:** click **Reactivate** and say why it can be used again. Who: a Finance Manager, but not the person who entered the current version.

![A supplier's Bank accounts section, showing one active and one inactive account with the Correct, Deactivate and Reactivate actions](images/user-manual/s11-supplier-bank-accounts.png)

*Figure 11. A supplier's Bank accounts section, showing one active and one inactive account with the Correct, Deactivate and Reactivate actions.*

### 10.3 Telebirr details
In the supplier or person panel, under **Payment details** (or **Bank and Telebirr details**), choose the **Kind** (Telebirr short code or Telebirr mobile number), fill in the field and click **Save payment details**. They become the current details at once. The section also lists every earlier version.

Note: a Telebirr mobile number can only be paid from a Telebirr wallet, never from a bank account.

### 10.4 Individuals
**Who can do this:** add and correct: Accountants and Finance Managers of the person's company. View: also Owners.

**Adding a person**
1. Open the **Individuals** tab and click **Add a person** (also available on the New payment request page).
2. Choose the **Company**, type the **Full name**, **Phone (optional)** and **ID number**.
3. Choose **Usually paid by** (Cash, Cheque, Transfer or Telebirr).
4. Click **Add person**.

Cash and cheque can be used straight away. Transfer and Telebirr need payment details: add a bank account (as in 10.2) or Telebirr details (10.3).

The ID number is encrypted. Lists show it masked. A person's phone and ID number must be unique within the company.

**Correcting a person:** in the panel, under **Correct name, phone, ID number or status**, change the fields and click **Save**. These cannot change while the person has requests in progress.

### 10.5 Bank names in Amharic
Letters print the bank's name in Amharic. On the Suppliers page, **Bank names in Amharic** lets Accountants and administrators type the Amharic name of each bank and **Save**. Every change is recorded.

### 10.6 How changes affect requests
- A change of payment details counts **at once**.
- Requests that already name the earlier details are **not** changed. They wait until someone chooses the new details or confirms the earlier ones (section 12.9).
- A payment that was already recorded or ticked as sent keeps its destination, even after a mistake.

---

## 11. Company bank accounts and shared access

**Where:** **Cash & treasury > Accounts**.
**Who can see it:** everyone whose role can see accounts, and group reporting.

![The Accounts page with the totals and the account list, one shared account marked "Shared"](images/user-manual/s12-accounts.png)

*Figure 12. The Accounts page with the totals and the account list, one shared account marked "Shared".*

### 11.1 Reading the Accounts page
At the top: totals of **Current balance**, **Reserved** and **Available** for the active accounts you can see (a shared account counts once).

The list shows each account's **Kind**, **Legal owner**, **Your access**, the three figures and **Last updated**. A red **Shortfall** label means the account's balance is lower than what is reserved (11.7).

**Your access** can be:

| Shown as | Meaning |
|---|---|
| **All payments** | Your company owns the account. You see every payment on it. |
| **Ticks all payments** | Your company may enter the balance of a shared account. You see every payment's number, company, method and amount (so you can tick it), but not who other companies pay. |
| **Your company's payments** | You see the balance and your own company's payments only. |

### 11.2 Registering an account
**Who can do this:** Owners (for their own companies) and administrators.

1. Click **Register an account**.
2. Choose the company in **Owned by**.
3. Choose the **Type**: Bank account, Telebirr wallet or Cash.
4. Type an **Account name** (for example "ASKU Awash current").
5. For a bank account: type the **Bank** and **Full account number**. For a wallet: the **Telebirr phone**, the **Telebirr short code**, or both.
6. Type the **Minimum buffer** (an amount that must always stay in the account; can be 0).
7. Click **Register**.

Next, an Accountant records the opening balance in **Weekly treasury** (section 17.2).

### 11.3 The account panel
Click **Details** on an account. You see the account number (masked; eye button for the full number), branch, the figures, the minimum buffer, your access, the companies that use it, the **Balance log** and the **Status**.

### 11.4 Sharing an account with another company
**Who can do this:** the Owners of the company that owns the account, and administrators.

1. Open the account (**Details**). Go to **Settings**.
2. Choose the company in **Give access to**.
3. Tick **May also enter the balance** if that company's Accountants should also record balances.
4. Click **Grant access**.

The other company can now pay from the account. **To withdraw access**, click **Withdraw** next to the company and confirm. This is refused while that company's requests hold funds on the account.

*Example:* BEES CBE current is owned by BEES. It is shared with ASKU (can pay from it) and with Berbero (can pay from it and enter its balance).

Each payment belongs to the company that requested it. Owning or sharing an account does not make a company responsible for another company's payment.

### 11.5 Account settings
Under **Settings** (account owner's managers):
- **Correct the full account number** (or enter it). Tick "The number no longer ends in …" if the last four digits change.
- **Minimum buffer to keep**: click **Save buffer**.
- **Flag an implied deposit above**: the limit used to flag unusually large deposits in balance checks (ETB 500,000 unless changed). Click **Save limit**.
- **Branch** (in English and Amharic): also editable by the owner company's Accountants. Click **Save branch**.

### 11.6 Deactivating and reactivating an account
**Deactivate account:** choose a reason (the bank or provider suspended it; the company stopped using it; permanently closed; other with an explanation) and confirm. It takes effect at once:
- No new request, reservation, approval, scheduled submission or balance check can use it.
- Nothing already on it is cancelled or released. The panel lists what needs attention: requests holding reserved funds (return or cancel them to release funds), authenticated payments not yet sent (do not send them from this account), scheduled requests (they must be scheduled again later).

**Reactivate account:** tick that the bank has restored the account and confirm. Nothing waiting on it moves forward automatically.

The **Status history** shows every deactivation and reactivation.

### 11.7 Shortfall
If a balance is entered that is lower than the reserved amount, the account is in **shortfall**. It is shown in red, the Finance Managers of every company using it are emailed, and **no new or larger reservations** are accepted until it is cleared. Requests already holding funds can still be verified, authenticated (if covered), returned, reduced or cancelled.

---

## 12. Creating payment requests

**Who can do this:** Accountants (of the paying company) and administrators.
**Where:** **Payments > Payment requests > New request**, or **New payment request** on the dashboard.

![The New payment request form, with the parts numbered: 1 Who is paid, 2 How it is paid, 3 Amount and tax, 4 Or schedule it, 5 the three save buttons](images/user-manual/s13-new-request.png)

*Figure 13. The New payment request form, with the parts numbered: 1 Who is paid, 2 How it is paid, 3 Amount and tax, 4 Or schedule it, 5 the three save buttons.*

### 12.1 What you need before you start
- The payee is registered (supplier or individual), or you have their details for a one-time payment.
- For a transfer or Telebirr payment, the payee has the right payment details (bank account or Telebirr).
- An account your company can pay from, with enough Available balance.
- The invoice details and, ideally, the invoice file (PDF, PNG or JPEG, up to 10 MB).

### 12.2 Step 1: Who is paid
1. If you work for several companies, choose the **Company** that makes the payment. The request belongs to this company.
2. Choose **Registered supplier or person**, then type the payee's name in **Payee** and pick it. Or choose **One-time payee (not registered)** (see 12.6).

### 12.3 Step 2: How it is paid
1. Choose the **Payment method**: Transfer, Cheque, Cash or Telebirr.
2. For Transfer or Telebirr, choose **Pays to**: the payee's bank account or Telebirr details. **A bank account is never chosen for you**, even if the payee has only one. You must choose it before submitting.
3. Choose **Pay from**: only accounts that fit the method are listed (bank accounts for transfer and cheque, wallets for Telebirr, cash accounts for cash).
4. Optional: **Invoice reference**, **Invoice date**, **Invoice file**, and **Notes**.
5. Choose the **Priority**: LOW, NORMAL, HIGH or URGENT.

### 12.4 Step 3: Amount and tax
1. Choose **How you enter the amount**: the amount before VAT, or the total including VAT.
2. Type the amount.
3. Choose the **VAT rate** (the default is selected).
4. Tick **Apply withholding tax** only if it applies. It is only possible when the amount before VAT is at least the threshold set by the administrator. It is never applied automatically.
5. Check the calculation shown: Amount before VAT, VAT, Total, Withholding tax and **Net payment (reserved and paid)**. The net payment is what is reserved and paid.
6. **Installments:** with one installment, set the **Due date 1**; its amount is the net payment. To split the payment, click **Add installment** and enter a due date and amount for each. They must add up to the net payment.

Below the amounts you see **To reserve** and **Available on this account**. A red message warns you if the amount is more than what is available, or if the account is in shortfall. You can still save a draft.

*Example:* Amount before VAT ETB 40,000.00, VAT 15% = ETB 6,000.00, total ETB 46,000.00, no withholding. Net payment ETB 46,000.00. Two installments: ETB 23,000.00 due 10 December and ETB 23,000.00 due 10 January.

### 12.5 Step 4: Save, submit or schedule
Choose one button:

| Button | What happens |
|---|---|
| **Save and submit (reserve funds)** | The amount is reserved on the account and the request goes to the Finance Managers. Status **Reserved**. If it cannot be submitted (for example not enough money, or no destination chosen), it is saved as a **Draft** and the message says why. |
| **Save and schedule** | It will be submitted automatically on the **Scheduled date** (section 15.2). Status **Scheduled**. Nothing is reserved yet. |
| **Save as draft** | Saved for later. Only you can see it. Status **Draft**. |

**What comes next:** after submitting, a Finance Manager verifies the request (section 13). You are notified if it is returned.

**Common mistakes**
- Forgetting to choose **Pays to** for a transfer. The request is saved as a draft: "Choose the bank account it goes to: none is chosen automatically".
- Installments that do not add up to the net payment.
- Choosing a Telebirr mobile number with a bank account (not possible).
- Using the same supplier invoice twice. The system refuses an invoice that is already in another open request.
- Uploading a file that is not a real PDF, PNG or JPEG.

### 12.6 One-time payees
Use this for someone you pay only once.
1. In step 1 choose **One-time payee (not registered)**.
2. Type the **Payee name** and choose **The payee is** (its class).
3. Fill in where it goes, depending on the method: **Telebirr short code**, **Telebirr mobile number**, or **Bank** and **Full account number** (with optional branch). A phone number is optional.

No supplier or person record is created. The Verifier checks the details before the request can be authenticated. A bank transfer needs the bank and account number before it is submitted.

To pay the same person regularly, register them as an individual instead (**Add a person** at the top of the form).

### 12.7 Finding and reading requests
**Where:** **Payments > Payment requests**. You see the requests of the companies you can see (and your own drafts). Use the search box (number, payee or invoice) and the filters **Status**, **Method**, **Debit account**, **Created from** and **Created to**. The total of the listed requests is shown. Badges such as **Held** or **Payment details changed** need attention. The list shows up to the latest 500; narrow the filters to see older ones.

![The Payment requests list with the filter bar](images/user-manual/s14-request-list.png)

*Figure 14. The Payment requests list with the filter bar.*

Click a request number to open it. The request page shows:
- The **status tracker** and any warnings, most serious first.
- **What you can do**: only the actions you are allowed to take now.
- **Details**: payee, where it pays to, debit account, method, priority, invoice, notes.
- **Amount and tax**, **Installments**, **Bank transfer letters** (for transfers), **Documents** and **History**.
- **Print**, **Export PDF** and **Export Excel**: the payment voucher.

![A request page, with the status tracker, the "What you can do" panel and the History numbered](images/user-manual/s15-request-detail.png)

*Figure 15. A request page, with the status tracker, the "What you can do" panel and the History numbered.*

### 12.8 Editing, submitting and cancelling your request
**Who can do this:** the creator of the request.

- **Edit request** (Draft or Scheduled): change the details and click **Save changes**, **Save and submit (reserve funds)** or **Save and schedule**. For a scheduled request, **Save changes (stays scheduled)** keeps it scheduled.
- **Submit and reserve funds** (Draft): the confirmation shows **To reserve** and **Available on the account**.
- **Cancel my request** (Draft, Scheduled, Reserved or Verified): give a reason. This is final. Any reserved money is released.
- After authentication a request can no longer be cancelled.
- After submission, nothing can be edited except through the review (return or adjust).
- There is no "delete". To get rid of a draft, cancel it.

**A returned request** comes back as a Draft. The reason is shown at the top of the request and on your dashboard under **Returned to you**. Edit it and submit it again.

### 12.9 When the payment details change
If the payee's bank account or Telebirr details change after the request was made, the request shows a red warning:

- **Outdated:** the details were corrected. The request cannot move forward with the old details.
- **Deactivated:** the payee's account was deactivated.

What can be done:

| Who | Action | Result |
|---|---|---|
| Accountant (who can edit requests of the company) | **Change where it goes**: choose the payee's current details and give a reason | Reserved or Verified: the request goes back to verification; funds stay reserved. Scheduled: stays scheduled. Authenticated: the debit stays, the payment is held until someone else verifies the new details and an Owner authorizes them. |
| Finance Manager (not the creator) | **Confirm the earlier details** (only for corrected details) | Counts as their verification of the payment to those details; an Owner authorizes next. |
| Finance Manager | **Verify the new details** (after a change on an authenticated request) | Then an Owner uses **Authorize the details**. The payment can be sent only after that. |
| Accountant | **Correct the payee's details** (one-time payees only, give a reason) | Same effect as changing the destination. |

If the payment was already recorded or ticked as sent, the destination can no longer be changed, even after a mistake. It needs a correction by Finance.

### 12.10 Payment vouchers
On every request page: **Print** opens the voucher for printing, **Export PDF** and **Export Excel** download it. A Telebirr wallet payment uses the voucher instead of a bank transfer letter.

---

## 13. Reviewing: verifying and authenticating

**Where:** **Payments > Approvals**.

![The Approvals page of a Finance Manager (Dawit), with "Waiting for verification" and the Review panel open](images/user-manual/s16-approvals.png)

*Figure 16. The Approvals page of a Finance Manager (Dawit), with "Waiting for verification" and the Review panel open.*

### 13.1 Your queue
The page shows one section for each approval step you may do:
- **Waiting for verification** (Finance Manager): requests with status Reserved.
- **Waiting for authentication** (Owner): requests with status Verified.

You never see your own requests, and never a request you already handled at the other step. You can search and filter by how long it has waited (**Today**, **1 to 3 days**, **Over 3 days**).

Watch for badges: **One-time** (unregistered payee), **No document** (no invoice attached), **Payment details** (the details changed or were deactivated).

### 13.2 Reviewing a request
Click **Review**. The panel shows the amount, payee, method, **Pays to**, debit account, first due date, who entered it (and who verified it), and the document. Open the document and check it. Click **Open the full request** to see the history or to adjust it.

**What to check**
- Is the payee right, and does **Pays to** match the payee's real account?
- Does the amount match the invoice? Is VAT and withholding right?
- Is the debit account sensible?
- Are the due dates right?
- Is there a warning that the supplier's payment details changed recently? If so, check with the supplier before approving.

### 13.3 Verifying (Finance Manager)
Click **Verify** and confirm. The request moves to an Owner. The funds stay reserved and no money moves. The Owners are notified.

### 13.4 Authenticating (Owner)
Click **Authenticate**. The confirmation shows the amount and the effect on the account (**Balance before / after**, **Reserved before / after**). Confirm.

![The Authenticate confirmation box of an Owner (Kebede), showing the amount and the balance and reservation before and after](images/user-manual/s25-authenticate-confirm.png)

*Figure 25. The Authenticate confirmation box of an Owner (Kebede), showing the amount and the balance and reservation before and after.*

- The account's system balance goes down by the amount and the reservation is released.
- Status: **Authenticated**. The request can no longer be cancelled.
- It stays Authenticated until the weekly reconciliation finds it on the bank statement.
- **This is the final approval, not the payment itself.** The payment is then made at the bank by your staff (section 14).

### 13.5 Return for correction
Both Finance Managers and Owners can click **Return for correction**. Type **What needs correcting**. The request goes back to its creator as a Draft and the reserved money is released.

### 13.6 Reject
Finance Managers can reject a request waiting for verification, and Owners a request waiting for authentication. Click **Reject** and type **Why it is rejected**. This is final: the request cannot be corrected and submitted again (use **Return for correction** for that). The reserved money is released at once. The creator is told, by email and in Notifications, with your reason; when an Owner rejects, the Finance Manager who verified it is told in Notifications too. The rejection is in the request's History and the audit trail. The same separation of duties applies as for verifying and authenticating: you cannot reject your own request, or one you already handled at the other stage.

### 13.7 Adjusting during review
On the request page, a reviewer can click **Adjust this request** to correct: **Priority**, **Invoice reference**, **Notes**, the amount and **VAT rate** or withholding, and each **Installment**. A **Reason (required)** is needed. Click **Save adjustment**.

- Changing an amount, the VAT rate or withholding **sends the request back to verification**, and the reservation is resized. If the account cannot cover a larger amount, the whole change is refused.
- Changing only a due date keeps the approvals and the reservation.
- Every change is recorded with your reason.

### 13.8 Common mistakes
- Approving without opening the document.
- Not reading a "payment details changed" warning.
- Trying to act on a page that is out of date (someone else acted first). The system refuses stale actions; reload the page and look again.

---

## 14. After authentication: paying and recording

### 14.1 Making the payment
After authentication, your company's authorized staff make the payment **outside the application**:
- **Transfer:** a bank transfer letter is generated (section 16), signed and stamped, and taken to the bank, or the transfer is made by your usual bank process.
- **Cheque:** the cheque is written and signed.
- **Cash:** the cash is paid out.
- **Telebirr:** the payment is made from the wallet.

### 14.2 Recording the cheque number or bank reference
**Who can do this:** Accountants of the paying company.

1. Open the authenticated request.
2. Under **What you can do**, type the **Cheque number (optional)** (cheques only) and/or **Bank reference (optional)**.
3. Click **Save payment details**.

You see "Payment details saved." Once saved, where this payment goes can no longer be changed, even if the record is corrected or removed. Recording these details does **not** mark the request as Paid.

### 14.3 Becoming Paid
A request becomes **Paid** only when the weekly reconciliation matches it to the bank statement and a Finance Manager locks the week (section 17.5). Paid is final. The creator is notified.

---

## 15. Installments, scheduled requests and recurring payments

### 15.1 Installments
A request can be split into installments, each with a due date and amount (section 12.4). The whole net payment is reserved when the request is submitted, and the whole amount is approved and taken off the system balance at authentication. Each installment of a bank transfer gets its own letter (section 16).

The **Weekly treasury** page lists installments **Falling due** in the next 30 days or overdue. A daily reminder is sent for requests that are past their due date and still waiting for approval.

### 15.2 Scheduled requests
**Who can do this:** Accountants.

Choose **Save and schedule** with a **Scheduled date**. The date must be after today and on or before the first installment's due date.

- On that date the request is submitted automatically and the amount is reserved then, not before.
- If it cannot be submitted on the day (for example the account cannot cover it or the company is inactive), it stays **Scheduled**, it is tried again automatically, and you are told once. You can change it or cancel it.
- To change a scheduled request, use **Edit request** and **Save changes (stays scheduled)**.

### 15.3 Recurring payments
**Who can do this:** add and change: Accountants. View: Finance Managers and Owners.
**Where:** **Payments > Recurring payments**.

A recurring payment is a pattern, for example "Office rent, every month". On each date, the system creates a **Draft** request for a person to check and submit. **Nothing is submitted, scheduled, reserved or paid automatically, and no email is sent.**

![The Recurring payments list with the Add a recurring payment panel](images/user-manual/s17-recurring.png)

*Figure 17. The Recurring payments list with the Add a recurring payment panel.*

**Adding a recurring payment**
1. Click **Add a recurring payment**.
2. Type a **Name** (for example "Office rent").
3. Choose **Company and payee**, and **Pay from (debit account)**.
4. Choose the **Payment method** and **Pays to** (for transfer and Telebirr).
5. For a payment to a bank account, choose the **Bank account**. It is never chosen for you.
6. Type the **Amount (ETB)**. Tick **This is an estimate** if the amount changes each time (for example electricity); then each Draft must be confirmed before it can be submitted.
7. Choose **How often** (every week, month, three months or year), **Next Draft on**, an optional **End date**, and **Due this many days after each Draft** (0 to 90).
8. Choose the **Priority**, add **Notes** if needed, and click **Add recurring payment**.

**What happens next:** on each date a Draft appears in your name. Open it, check it, and submit it. If it is an estimate, check the amount, correct it if needed, then click **Confirm the amount**.

**Status:** **Active**, **Inactive**, **Ended** or **Needs attention**. "Needs attention" means a Draft could not be made properly; the panel says why (for example the chosen bank account is inactive, so the Draft was created without a destination and you must choose one on it).

**Changing or stopping:** open **Details**, change the fields and click **Save changes**, or click **Turn off** (no more Drafts) / **Turn on** (Drafts start again from the next date, which must be today or later).

---

## 16. Bank transfer letters

A bank transfer letter is the official letter, in Amharic, that asks your bank to transfer money from your account to the payee. PMS prepares it, numbers it and stores it as a PDF.

> **A letter is not proof of payment.** Generating or downloading it does not record the payment as sent, executed or paid. The transfer itself happens at the bank, outside this application.

### 16.1 What must be in place
These are prepared once by the people responsible:

| Item | Who | Where |
|---|---|---|
| Company abbreviation, letterhead and footer | System Administrator | Administration > Companies (section 8.5) |
| At least one letter template for the issuing company | Finance Managers, administrators | Settings > Letter templates |
| The standard wording (month names, date line, amounts in words) | Finance Managers, administrators | Letter templates > Standard wording |
| The Amharic name of the source bank and of the payee's bank | Accountants, administrators | Vendors > Suppliers > Bank names in Amharic |
| The **full account number** of the source account (not only its last 4 digits) | Owners of the company that owns the account, administrators | Accounts > Details > Settings (section 11.5) |
| The source account's **branch name in Amharic** | Owners or Accountants of the company that owns the account | Accounts > Details > Branch (section 11.5) |
| The payee's bank account with its **full account number** | Accountants, Finance Managers | Vendors > the payee > Bank accounts (section 10.2) |

The letter is **issued by the company that owns the source account**, with its abbreviation, letterhead and footer.

### 16.2 Letter templates
**Who can do this:** Finance Managers (for their companies) and System Administrators.
**Where:** **Settings > Letter templates**.

![The Letter templates page, with the template list, "Company letter settings" and "Standard wording"](images/user-manual/s18-letter-templates.png)

*Figure 18. The Letter templates page, with the template list, "Company letter settings" and "Standard wording".*

The page lists each company's templates, with **Preview**, **Edit** and **Delete**. It also shows each company's letter settings (abbreviation, letterhead, footer) and whether the standard wording is set.

**Creating a template**
1. Click **New template**.
2. Choose the **Company**. Optionally choose **Start from a Finance sample letter**, then click **Fill the form**.
3. Under **About the template**, type the **Name** and an optional **Description**.
4. Under **Letter text**, fill in each field: **Number label**, **Addressee prefix**, **City line**, **Opening sentence**, **Beneficiary sentence (bank account)**, **Telebirr short-code sentence**, **Closing sentence**, **Regards**, and optional **Copy to** lines.
   Words in braces, such as `{amount}` or `{beneficiary}`, are filled in automatically. The hints under each field say which ones are required.
5. Click **Create template**.

Templates are **not approved separately**: a saved template can be used for letters at once.

**Editing:** click **Edit**, change and save. Each save is recorded as a new revision. **Preview** opens a sample PDF with a watermark and no number. **Delete** hides the template from new letters; letters already made with it keep their PDF and history.

### 16.3 Standard wording
**Where:** **Letter templates > Edit standard wording (all companies)**.

This holds the Amharic month names, the date line and the words used to write amounts, including the words for large numbers (**Large numbers (scales)**). It is shared by every company. Each save makes a new version; letters already issued keep the wording they were made with. Type an optional note in **What changed** and click **Save standard wording for all companies**. The **History** lists every version.

Without a saved standard wording, no letter can be generated. A letter for an amount larger than the configured scales allow is refused until the next scale word is added.

### 16.4 Previewing and generating a letter
**Who can generate:** an Accountant of the paying company, whose company has access to the source account. **Who can read and download:** people with access to the source account who either belong to the paying company or to the company that owns the account.

**When a letter can be made:** the request is a **Transfer**, it pays to a **bank account** or a **Telebirr short code**, it is **Authenticated** or **Paid**, it is not held, its payment details are current (or confirmed), and it is paid from an active **bank** account (wallet payments use the voucher).

1. Open the request. In **Bank transfer letters**, each installment shows "no letter yet" with **Preview**, or the letter number with **Download** and **Details**.
2. Click **Preview**. The page shows the letter exactly as it will print, marked **DRAFT — NOT ISSUED**.
3. If the issuing company has several templates, choose one and click **Use this template** (required).
4. Check the letter. **Preview PDF (draft)** downloads the draft PDF.
5. If something blocks the letter, a message says **Cannot be generated:** and why.
6. Click **Generate the letter**.

![The Bank transfer letter page for PR-000010 (Meron): 1 the template and wording in use, 2 the reminder that a letter is not proof of payment, 3 the Generate the letter button. The preview carries the DRAFT — NOT ISSUED watermark and no number yet](images/user-manual/s19-letter-preview.png)

*Figure 19. The Bank transfer letter page for PR-000010 (Meron): 1 the template and wording in use, 2 the reminder that a letter is not proof of payment, 3 the Generate the letter button. The preview carries the DRAFT — NOT ISSUED watermark and no number yet.*

**What happens:** the next number of the issuing company is given, for example `ASKU-PMS-014/2019` (the year is the Ethiopian year), and the PDF is stored. This cannot be undone. Print it, have it signed and stamped, and take it to the bank.

**Regenerating:** if a letter must be replaced, open the letter page, type why in the reason field and click **Regenerate the letter**. The earlier letter and its number are kept, marked **superseded**. Only one letter per installment is **in force** at a time.

**Common mistakes**
- Generating a letter before the payment is authenticated (not possible; the page says why).
- Thinking a generated letter means the bank has paid.
- A later installment's letter can be generated before its due date. Generate it when you are ready to pay that installment.

---

## 17. Weekly treasury: balances and reconciliation

**Where:** **Cash & treasury > Weekly treasury**.
**Who can see it:** Accountants, Finance Managers, Owners and administrators.

Each account runs in weeks, **Monday to Sunday, Addis Ababa time**.

![The Weekly treasury page, with the summary tiles, "Accounts this week" and "Falling due"](images/user-manual/s20-weekly-treasury.png)

*Figure 20. The Weekly treasury page, with the summary tiles, "Accounts this week" and "Falling due".*

### 17.1 The Weekly treasury page
- Tiles: **Accounts with no opening**, **Outstanding payments you can see** (authenticated, not yet Paid), **Reserved**, and **Accounts in shortfall**.
- **Accounts this week**: each account's opening, last figure, system balance, reserved, available, outstanding payments (with those over 14 days) and week status (**Open**, **Being reconciled**, **Locked**).
- **Falling due**: installments of requests that hold funds, due within 30 days or overdue.
- The **Week overview** tab shows a chosen week for all accounts, grouped by owner company: opening, payments, implied deposits, current balance and reconciliation status.

Click an account name to open its week.

### 17.2 Recording the opening balance (every Monday)
**Who can do this:** Accountants of companies allowed to enter the account's balance.

1. Open the account from **Weekly treasury**.
2. Under **Opening balance for this week**, type the amount the bank shows (the amount in the wallet, or the cash counted).
3. Tick the payments listed that the bank has already processed (payments carried over from last week appear here).
4. Check the figures shown, then click **Record opening balance**.

Balance checks are refused until the week has its opening. If it is missing, Accountants get a reminder.

### 17.3 Balance checks (during the week)
1. Open the account. Under **Balance check**, type the figure the bank shows now.
2. The list shows authenticated payments not yet ticked. Tick each one the bank **has already processed**. Transfers and Telebirr start ticked; cheques start unticked; cash is never listed.
3. Read the figures: **Figure entered**, **Not yet processed**, **New system balance**, **Previous system balance** and **Implied deposit**.
4. Click **Save balance check**.

**How the figures work**
- New system balance = bank figure − payments not yet processed.
- Implied deposit = new system balance − previous system balance. This is money that came in (or left) that the system did not know about.

*Example.* The bank shows ETB 480,000.00. One cheque of ETB 20,000.00 is authenticated but not yet cashed (unticked). New system balance = ETB 460,000.00. The previous system balance was ETB 410,000.00, so the implied deposit is ETB 50,000.00.

**Flags on the balance log:** a negative implied deposit ("Money left that the system does not know about"), a deposit above the account's limit ("Large deposit"), and a balance that changed between weeks.

**Undo a tick:** under **Ticked as processed, not yet on a statement**, click **Undo tick** and give a reason.

![ASKU Awash current's week page (Meron): the Balance check form with the bank figure typed in, 2 the payments ticked as processed, and 3 the new system balance. The implied deposit is flagged as a **Large deposit**](images/user-manual/s21-balance-check.png)

*Figure 21. ASKU Awash current's week page (Meron): the Balance check form with the bank figure typed in, 2 the payments ticked as processed, and 3 the new system balance. The implied deposit is flagged as a **Large deposit**.*

### 17.4 Preparing the reconciliation (end of the week)
**Who can do this:** Accountants of the company that **owns** the account.

1. On the account's page, under **Weeks**, type the **Statement closing balance** and **Statement deposits** for the week and click **Start reconciliation**. You see "Statement figures saved." and the week shows as **being reconciled**.
2. Click the week in the **Weeks** list to open the reconciliation page. For each payment on the statement, enter the **Statement date** and **Reference** and click **Match**. Matched payments move to **On the statement**.
3. Under **Bank charges and other items**, add anything else on the statement: choose **Bank charge** or **Other item**, type the amount, **Reason**, date and reference, and click **Add line**. Tick **A balance check already picked this up** if an earlier balance check already included it.
4. Watch the two figures at the top:
   - **Balance difference** must be **zero** before you can send the week.
   - **Deposit difference** can stay if you explain it.
5. Click **Send for review**. For each payment not on the statement, type why it is carrying over. Explain any deposit difference. Confirm.

To fix the statement figures while preparing, use **Correct the statement figures**. To undo a match or line, click **Remove** and give a reason (the removal stays on record).

![The reconciliation page while it is being prepared: 1 Balance difference, 2 Deposit difference, 3 Outstanding payments (with Match), 4 payments On the statement. **Send for review** stays greyed out until the balance difference is zero](images/user-manual/s22-reconciliation.png)

*Figure 22. The reconciliation page while it is being prepared: 1 Balance difference, 2 Deposit difference, 3 Outstanding payments (with Match), 4 payments On the statement. **Send for review** stays greyed out until the balance difference is zero.*

### 17.5 Reviewing and locking (Finance Manager)
**Who can do this:** a Finance Manager of the company that owns the account, who did not work on this reconciliation.

1. Open the week (from the notification, or **Weekly treasury**).
2. Check the matched payments, carried payments, other items and the explanations.
3. Click **Lock this week**. The confirmation shows how many payments become **Paid**, how many carry into next week, the adjusting items and the balance difference. Confirm.
   Or click **Return to the Accountant** with **What needs changing**. Carry-over reasons are then cleared and must be given again.

**After locking:**
- Matched payments become **Paid** (final).
- The week can never change. A correction becomes a line in next week.
- Unmatched payments stay outstanding, carry into next week, and are flagged after 14 days.
- Weeks of one account lock in order.

---

## 18. Reports

**Who can see it:** Accountants, Finance Managers, Owners, administrators and group reporting.
**Where:** **Insights > Reports**.

![The Reports page with the report tabs and the Waiting for payment report](images/user-manual/s23-reports.png)

*Figure 23. The Reports page with the report tabs and the Waiting for payment report.*

| Tab | What it shows |
|---|---|
| **Waiting for payment** | Installments of open requests, grouped as Not yet due, 1-30, 31-60 and over 60 days overdue; totals by company and payee |
| **Payments** | Requests authenticated in a date range, with method, status (Authenticated, Paid or Debit reversed), verifier and authenticator; the original amount, any reversed amount, the returned funds so far and the net payment, with **Partly returned** or **Fully returned** marked; totals. A payment with returned funds stays Paid |
| **VAT and withholding** | The tax breakdown recorded on each payment, with totals and by company |
| **Outstanding by age** | Authenticated payments not yet Paid: under 7 days, 7 to 13, 14 to 30, over 30 |
| **Reconciliation and deposits** | Each week's status and, for the owner company, statement deposits, implied deposits and the difference |
| **Cash and commitments** | Each account's current, reserved and available figures, and what is due in 30 days for your companies |
| **Audit trail** | Who did what and when (section 20) |

**Filters:** many reports have **From**, **To**, a search box, and for payments **Method**, **Status** and **Reversals and returns** (debit reversed, partly returned, fully returned, any funds returned, or nothing came back). Click **Apply filters**. The payments download has the same filters and adds the reversed, returned and net amounts as its last columns.

**Downloads:** use the download button on each report to get a CSV file (opens in Excel). The audit trail download goes further back than the 200 entries shown on screen.

All reports follow the same visibility rules as the rest of the application. With group reporting, payees, approvers and audit details are shown as "Not shown".

---

## 19. Notifications

You are told about things that need your attention in three ways:
- **The bell** at the top right of every page. A red number shows how many are unread, and the bell says how many need your action. Click the bell to see your latest notifications, grouped into **Today**, **Yesterday** and **Earlier**, with those that need your action first. Each shows an icon and colour for its kind of event, the company, the payment reference, who did it and how long ago; a dot marks an unread one. Click one to open the request or page it is about: this marks it as read, and it stays in the list. The **×** beside it clears it. **Mark all as read** clears the count; **Clear all read** moves every read one to *Archived*; **View all notifications** opens the Notifications page.
- **Notifications** in the menu: four totals at the top (**Inbox**, **Unread**, **Action required** and **Archived**), each also a view you can open, and the same groups as the bell, 25 to a page.
  - **Inbox**: every notification you have not cleared. **Unread**: those you have not opened. **Action required**: those about something that still waits for you, for example a request to verify or a reversal request to decide; they are highlighted and come first. **Archived**: those you cleared, newest cleared first; **Restore** puts one back in the inbox.
  - **Search** for a payment reference, a person, a payee, an account or a reason, and filter by **Company**, **Event** (for example *Reversals and returned funds*), **From** and **To** date. **Clear filters** shows everything again.
  - Each one shows badges: **Unread**; **Needs your action**; and the payment's outcome when it matters: **Rejected**, **Debit reversed**, **Partly returned** or **Fully returned**. Its title and **Open** go to the request (and mark it read); **Approvals** goes straight to the approval queue; **Mark read** marks it read without opening it; **Clear** moves it to *Archived*. **Mark all as read** and **Clear all read** act on all of yours at once.
  - Clearing a notification never clears the work: a request waiting for you stays in **Approvals** until it is dealt with, whether its notification is read, cleared or not.
  - The bell, the number beside **Notifications** in the menu and this page stay in step. New notifications appear on their own, within about 30 seconds and when you come back to the window, without reloading: your view, filters, search, what you have typed and where you have scrolled stay as they are. Checking for and showing new notifications does not keep you signed in, so an idle screen is still signed out after 30 minutes.
- **Email**, if your administrator has set up the mail server (section 21.2).

You only ever see your own notifications, and only about companies and payments you can still see: if you lose access to a company, its notifications are hidden from you. You are never notified about something you did yourself. Notifications are prepared by the system's background service a few moments after the action, once each. Every notification can be sent by email. Only the ones marked "Bell" in the table below also appear in the bell and in Notifications; the email recipients of each event are unchanged.

![The notification bell of a Finance Manager (Dawit) open, with unread notifications about requests waiting for verification](images/user-manual/s24-notifications.png)

*Figure 24. The notification bell of a Finance Manager (Dawit) open, with unread notifications about requests waiting for verification.*

| Notification | Usually goes to | Bell |
|---|---|:-:|
| A request is waiting for verification, or changed and needs verification again | Finance Managers | Yes |
| A request is waiting for authorization | Owners; in the app, also its creator (it was verified) | Yes |
| A request was returned for correction | The creator | Yes |
| A request was rejected (at verification or authentication) | The creator; in the app, also whoever verified it | Yes |
| A request was authenticated | Accountants of the company and the creator; in the app, also whoever verified it | Yes |
| A request was adjusted or cancelled | The creator; in the app, also whoever verified or authenticated it | Yes |
| A request is paid | The creator; in the app, also whoever verified or authenticated it | Yes |
| A debit was reversed, or returned funds were recorded | The creator, verifier and authenticator, and the Accountant whose request was approved | Yes |
| An Accountant asks for a debit reversal or returned funds | Finance Managers and Owners who may decide it (not the requester), while it waits | Yes |
| A reversal or returned-funds request was rejected | The Accountant who asked | Yes |
| A request has overdue payments (daily) | Those involved | Yes |
| A scheduled request was not submitted on its date | Creator, Verifiers, Finance Managers | Yes |
| An account is in shortfall | Finance Managers of every company using it | Yes |
| The opening balance for the week has not been entered | Accountants | Yes |
| A reconciliation is waiting for review, or was returned | Finance Managers / the Accountant | Yes |
| New supplier or person payment details are waiting | Finance Managers | Yes |
| A due date was changed | Those involved | Email only |
| A reconciliation was locked | Those involved | Yes |
| A supplier's payment details were added, changed, deactivated or reactivated; a person's bank account was deactivated | Finance Managers of the companies concerned, creators of open requests | Email only |
| Account access granted or withdrawn; an account deactivated or reactivated | The companies concerned | Email only |
| A company was deactivated together with a person it depends on | Those concerned | Email only |
| Your account is locked; your password was changed | You | Email only |

Recurring payments do not send any notification when Drafts are created.

---

## 20. Audit history

Every important action is recorded with who did it, when, and why. These records cannot be changed or deleted.

| Where | What it shows | Who can see it |
|---|---|---|
| **History** on each request | Every step (submitted, verified, authenticated, returned, rejected, cancelled, adjusted) with the person, role, time and reason, and every changed field with old and new value | Anyone who can see the request (members of the company) |
| **Balance log** on each account | Every opening, balance check, payment, cancellation and reconciliation adjustment | Depends on your access to the account |
| **Status history** on accounts and payee bank accounts | Every deactivation and reactivation, with reason | Those who can see the account or payee |
| **Reports > Audit trail** | All recorded events, filterable by date and action; CSV download | Report users; details hidden for group reporting |
| **Administration > Activity** | Recent administration changes and recent sign-in activity | System Administrators |
| Letter pages | Every letter generated for an installment, by whom and when, and superseded letters | Those who can read the letter |
| Standard wording **History** | Every version, who saved it and when | Letter template users |

Viewing a full account number or a person's full ID number is also recorded.

---

## 21. Other administration settings

**Who can do this:** System Administrators only.

### 21.1 Tax
**Where:** **Administration > Tax**.
- **VAT rates:** **Add a VAT rate** (name and percentage), **Change**, **Make default**, deactivate or reactivate. Rates are never deleted. Each request keeps the rate it recorded.
- **Withholding tax:** set the **Withholding percentage** and the **Threshold: lowest amount before VAT (ETB)**, then **Save withholding settings**. Until a threshold is set, withholding cannot be chosen on requests.

### 21.2 Email
**Where:** **Administration > Email**. Enter the mail server details (host, port, secure connection, user name, password, sender name and address) and click **Save email settings**. Use **Send a test email** to check it. The password is never shown again.

### 21.3 System
**Where:** **Administration > System**. Shows system settings (read only) and the **Notifications** monitor: each notification's status, recipients and attempts, with **Send again** for one that failed.

---

## 22. Troubleshooting

| Problem or message | Why it happens | What to do |
|---|---|---|
| A menu item is missing | Your role does not include it | Ask your System Administrator if you need it. |
| "Your role cannot see …" and you are sent back to the dashboard | You opened a page your role does not allow | As above. |
| "Not found" when opening a request link | The request belongs to a company you are not a member of, or it is someone else's draft | Check the company; drafts are private to their creator. |
| "You can only create requests for a company where you are an Accountant." | You are not an Accountant | Only Accountants create requests. |
| "The total is more than the available balance…" | The account does not have enough Available money | Save a draft. Ask for the balance to be updated, use another account, or wait for other requests to finish. |
| "This account is in shortfall…" | The recorded balance is below the reserved amount | Resolve or cancel pending requests, or enter a correct balance. |
| "Choose the bank account it goes to: none is chosen automatically" | No **Pays to** chosen for a transfer | Edit the draft and choose the payee's bank account. |
| "This payee has no active bank account…" | The payee has no active bank account | Add one under Vendors, or choose another method. |
| "The installments add up to … they must add up to the net payment" | Installment amounts do not match | Correct the installment amounts. |
| "The amount is an estimate…" | A recurring Draft with an estimated amount | Check it, edit if needed, click **Confirm the amount**. |
| A request has a red "Payment details" warning | The payee's details were corrected or deactivated | See section 12.9. |
| You do not see a request in Approvals | It is your own, you handled it at the other step, or it is not at your step | Another person must act. |
| "You worked on this reconciliation, so someone else must lock it." | Separation of duties | Ask another Finance Manager of the owning company. |
| "Send for review" is greyed out | The balance difference is not zero | Match payments or add a line that explains the difference. |
| Balance check refused | The week has no opening balance yet | Record the opening balance first. |
| "Cannot be generated: …" on a letter | A requirement is missing (template, wording, abbreviation, status, account type) | Read the reason; ask the responsible person (section 16.1). |
| "No letter can be prepared: The source account's full number is not recorded, or your company has no active access to that account…" | The account shows only its last 4 digits, or your company's access to it was withdrawn | An Owner of the account's company enters the full number (section 11.5), or the access is granted again (section 11.4). |
| "No letter can be prepared: The source account has no Amharic branch name. Record it on the account first." | The account's branch is not recorded in Amharic | Enter it under Accounts > Details > **Branch** (section 11.5). |
| Adding a payee's bank account is refused because the bank has no Amharic name | Every bank used for payments needs its Amharic name | Fill it in under **Bank names in Amharic** (section 10.5). |
| Name, TIN or status of a supplier/person cannot be saved | They have requests in progress | Wait until the requests are finished. |
| Withdrawing account access is refused | The other company's requests hold funds on it | Finish or cancel those requests first. |
| "Too many attempts. Try again in a few minutes." | 5 wrong passwords | Wait 15 minutes or ask an administrator to unlock. |
| Two-step code refused | Phone clock is wrong, or the code expired | Set phone time to automatic; type the newest code. |
| You were signed out | 30 minutes without activity, or 8 hours passed | Sign in again. |
| An action is refused because the page is out of date | Someone else changed the item first | Reload the page, check, and try again. |

If a problem is not listed, write down who you were signed in as, the page, what you did, what you expected and what happened, and send it to your System Administrator.

---

## 23. Frequently asked questions

**Does authenticating a request send the money?**
No. Authentication is the final internal approval. It takes the amount off the account's system balance. Your staff then make the payment at the bank. It becomes Paid only after the weekly reconciliation.

**Does generating a bank transfer letter mean the bank has paid?**
No. The letter is a document for the bank. It is not proof of payment.

**Why is "Available" lower than "Current"?**
Available = Current − Reserved − minimum buffer. Money reserved for waiting requests and the buffer cannot be used.

**Can I approve my own request?**
No. The creator, verifier and authenticator must be three different people.

**Can a Finance Manager reject a request?**
Yes, while it waits for verification. An Owner can reject it while it waits for authentication. Rejection is final; to have it corrected instead, use Return for correction.

**Can I delete a draft?**
No. Cancel it instead (Cancel is final and recorded).

**Can I undo an authentication?**
If the transfer never went out, open the authenticated payment and choose **Reverse debit**. Type the full amount to confirm it and explain why the transfer was never sent. The full debit is credited back and the request closes as **Debit reversed** (an amber badge). An active statement match or processed tick must be resolved in treasury before reversal.

Finance Managers and Owners of the paying company can reverse, including the Owner who authenticated the payment: that is allowed and recorded as a self-reversal. Accountants cannot. A system administrator can only through a Finance Manager or Owner role in that company. The reversal appears in the payment's History, in the audit report and its export (in full to the company's Finance Managers and Owners; a shared account's balances only to the account's own company), and the request's creator, verifier and authenticator are notified. A refused attempt is recorded in the security activity that administrators see.

If the payment was reconciled and money later came back, open the paid payment and choose **Record returned funds**. Enter the amount received, receipt date, bank reference and reason. Tick **already included** only when the recorded balance already includes that return: it is recorded but the balance does not move again. Each partial return needs its own reference, and the returns together can never exceed the payment. The original payment stays Paid, with each return listed under **Payment credits**, together with the amount returned so far and the net payment. Recording a return needs its own permission, which Finance Managers and Owners hold (the Owner who authenticated the payment included); Accountants cannot, and a system administrator only through such a role in the paying company. Refused attempts are recorded in the security activity.

**As an Accountant**, you cannot reverse or record a return yourself, but you can ask: open the payment and choose **Request debit reversal** (authenticated, unsent) or **Request returned funds** (paid). Fill in the same details and a reason, then **Send for approval**. Nothing moves yet. The request shows under **Reversal and returned-funds requests** on the payment, and the company's Finance Managers and Owners are told and find it under **Approvals**. One of them, never you (even if you also hold their role), approves it, and the reversal or return is then made with every check done again at that moment, or rejects it with a reason, and you are told. Only one request can wait on a payment at a time. If the payment changed in the meantime (for example it was matched in reconciliation, or other returns leave too little), the approval is refused and the request can be rejected. Who asked, who decided, when, the amounts, the reasons and the resulting balance entry are in the payment's History and the audit trail. Finance Managers and Owners keep reversing and recording returns directly, as above.

**Why can't I see who another company is paying on a shared account?**
For privacy, other companies only see the balance and their own payments (or, if they enter the balance, every payment without the payee).

**A supplier gave us a new bank account. What happens to requests already made?**
They keep the old details and are held. An Accountant changes them to the new details (and they are verified again), or a Finance Manager confirms the old ones (section 12.9).

**Does a recurring payment pay automatically?**
No. It creates a Draft on each date. A person checks and submits it.

**Who enters bank balances?**
Accountants of companies allowed to enter the account's balance. Owners and Finance Managers do not.

**I work for two companies. Why do I see only one company's requests?**
Check the company list at the top of the page. Choose **All my companies** to see everything.

**Are numbers like account numbers safe?**
Full account numbers and ID numbers are encrypted. Lists show only the last 4 digits. Each time someone views a full number, it is recorded.

---

## 24. What is not available yet

The following are **not** part of the application today. Do not look for them.

| Function | Status |
|---|---|
| **Recovering money paid in error** (asking a payee to pay money back) | Not handled by the application; Finance arranges it outside. When the money comes back, record it on the paid payment with **Record returned funds**. A transfer that never went out is undone with **Reverse debit**. Both are described under "Can I undo an authentication?" in section 23. |
| Connection to banks, automatic import of statements or automatic reconciliation | Not implemented. Balances and statements are typed in. |
| Sending money from the application | Not part of the system by design. |
| Deleting a draft request | Not available. Use Cancel. |
| Executing payments installment by installment | Not implemented. The whole request is approved and taken off the system balance at once; letters are made per installment. |
| Emergency letters (special number series) | Not implemented. See the separate paper procedure (`EMERGENCY-PAPER-PROCEDURE.md`). |
| Batch letters (several letters at once) | Not available. |
| Correcting a company's letter abbreviation after its first letter | Not available. |
| Single sign-on (Microsoft or Google) | Not available. |
| Notifications other than in-app and email (for example SMS) | Not available. |
| Malware scanning of uploaded files | Not available. Files are checked for type and size only. |
| Currencies other than ETB | Not available. |
| The **Component gallery** page | For administrators and designers only; not part of normal work. |

---

## 25. Glossary

| Word | Meaning |
|---|---|
| **Account** | A bank account, Telebirr wallet or cash box that money is paid from. |
| **Adjust** | A correction a reviewer makes to a request during review, with a reason. |
| **Audit trail** | The permanent record of who did what and when. |
| **Authenticate** | The Owner's final approval of a request. Also called **authorize**. The amount is taken off the system balance. It does not send money. |
| **Available** | Current minus Reserved minus the minimum buffer: what is free to use. |
| **Balance check** | A figure from the bank, entered during the week, to keep the system balance correct. |
| **Balance difference** | In a reconciliation, the gap between the statement and the system. Must be zero to send the week. |
| **Carry over** | A payment not yet on the statement, moved to next week with a reason. |
| **Current balance** | The account's system balance. |
| **Debit account** | The account a payment is made from ("Pay from"). |
| **Deposit difference** | In a reconciliation, the gap between statement deposits and implied deposits. Can stay if explained. |
| **Destination** | Where the money goes ("Pays to"): a bank account, Telebirr short code or mobile number. |
| **Draft** | A request still being prepared; private to its creator. |
| **Group reporting** | Read-only access to a company's figures, without payees or approvers. |
| **Implied deposit** | Money the system concludes came in, from the change in the bank figure. |
| **Installment** | One part of a request's payment, with its own due date and amount. |
| **Legal owner** | The company that owns an account. It reconciles the account and issues its letters. |
| **Letter template** | The wording and layout a company uses for its bank transfer letters. |
| **Lock** | The Finance Manager's final step in a reconciliation. Matched payments become Paid. |
| **Minimum buffer** | An amount that must always stay in an account. |
| **Net payment** | The amount actually reserved and paid: total including VAT minus withholding. |
| **One-time payee** | A payee entered only on the request, without registering them. |
| **Opening balance** | The bank figure recorded at the start of each week (Monday). |
| **Paid** | Final status: the payment was found on the bank statement and the week was locked. |
| **Reconciliation** | Comparing the system with the bank statement at the end of each week. |
| **Reserved** | Money set aside for requests waiting for approval. |
| **Return for correction** | Sending a request back to its creator as a draft. |
| **Scheduled** | A request that will submit itself on a chosen date. |
| **Separation of duties** | The rule that creator, verifier and authenticator are three different people. |
| **Shared account** | An account used by more than one company, with one balance. |
| **Shortfall** | When an account's balance is below its reserved amount. New reservations are blocked. |
| **Standard wording** | The month names, date line and number words shared by all letters. |
| **Superseded** | A letter replaced by a newer one. It is kept, but no longer in force. |
| **System balance** | The balance the system holds for an account: the bank figure less payments not yet processed. |
| **Telebirr short code** | A merchant code used to pay a business through Telebirr. |
| **Tick** | Marking an authenticated payment as already processed by the bank, during a balance check. |
| **TIN** | Tax Identification Number. |
| **Two-step verification** | Signing in with your password plus a code from your phone. |
| **Verify** | The Finance Manager's check of a request. The first approval. |
| **Voucher** | The printable record of a payment request (Print, Export PDF, Export Excel). |
| **Withholding tax** | Tax held back from the payment, when it applies. Recorded for reporting. |

---

## Appendix A: Demo people for training

These people exist only in **training and test copies** loaded with demo data. Never use demo data on the live system. In a test copy, every demo person's password is `demo-password-2026`.

| Person | Email | Company and role |
|---|---|---|
| Meron | meron@abig.test | ASKU, Accountant |
| Lidya | lidya@abig.test | ASKU, Accountant |
| Dawit | dawit@abig.test | ASKU, Finance Manager |
| Kebede | kebede@abig.test | ASKU, Owner |
| Yared | yared@abig.test | ASKU, Accountant + Finance Manager + Owner (to practise separation of duties) |
| Nardos / Fikru / Hana / Tigist | nardos@ / fikru@ / hana@ / tigist@abig.test | Berbero: Accountant / Finance Manager / Owner / Accountant |
| Samuel | samuel@abig.test | BEES, Accountant |
| Abebe | abebe@abig.test | BEES, Owner + Finance Manager |
| Bereket | bereket@abig.test | Daily Mart, Accountant |
| Selam | selam@abig.test | Group reporting (read only) for ASKU and BEES |
| System admin | admin@abig.test | System Administrator |

**Suggested training exercise:** follow the example in section 7.4 with Meron, Dawit and Kebede, each in a separate private browser window.

---

## Appendix B: Points to confirm

These points were checked in the application but should be confirmed by the business before this manual is final:

1. **Installment limit.** Earlier documents say "up to four installments". No such limit was found in the current application. Confirm the intended rule.
2. **Role names.** The screens use "Authenticate" for the Owner's final approval, and some messages say "authorize". This manual treats them as the same. Confirm the term your teams should use.
3. **Changed role permissions.** Section 6 describes the roles as installed. If your administrators have changed role permissions, update section 6.
4. **Notifications.** Bell notifications are produced by the background service. Confirm that it runs on the live system, and that email is set up if people should also receive emails.
5. **Live-system settings.** The session length (8 hours, 30 minutes idle), the lockout (5 tries, 15 minutes) and the large-deposit limit (ETB 500,000) are the installed defaults. Confirm them for the live system.
