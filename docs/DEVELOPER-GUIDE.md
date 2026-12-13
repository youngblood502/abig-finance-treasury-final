# Developer Guide

**Payment Management System (PMS), ABIG deployment**  
Version: December 2026 · Audience: developers who change, extend or review the code

How the application is built, where things are, and the rules to follow when changing it. To get a working copy first, follow
`DEVELOPMENT-SETUP.md`.

---

## Contents

1. What the system does
2. Technology
3. Architecture
4. The central rule: the database protects the money
5. Repository layout
6. How a request flows through the code
7. Data access and row-level security
8. Sign-in, sessions and permissions
9. The payment workflow
10. Notifications and the worker
11. Files, PDFs and exports
12. Database migrations
13. Testing
14. Conventions
15. Security notes
16. Common tasks, step by step
17. Releasing a change
18. Further reading

---

## 1. What the system does

Payment approval and corporate treasury for a group of companies:

- **Bank accounts** (bank, Telebirr wallet, cash) with live balances, shared between companies when needed.
- **Payment requests** to suppliers or individuals. Submitting a request **reserves** the money on its debit account, so it can never be
  committed twice.
- A strict **three-step approval**: Accountant creates and submits → Finance Manager verifies → Owner authenticates (which debits the account).
  The three must be different people.
- **Weekly treasury**: opening balances, balance checks, reconciliation; a payment becomes `PAID` only when reconciled.
- **Bank transfer letters** (Amharic, Ethiopian calendar), payment vouchers (PDF/Excel), reports and CSV exports.
- **Notifications** by email and in-app; scheduled and recurring payments.
- **Administration**: companies, people, roles and permissions, email settings.

The business rules are described in `README.md`; the user's view is in `docs/USER-MANUAL.md`.

---

## 2. Technology

| Layer | Choice |
|---|---|
| Language | TypeScript (strict) |
| Web framework | Next.js 16 (App Router, React Server Components, Server Actions; builds with Turbopack), React 19 |
| Styling | Tailwind CSS 4, shadcn/ui-style components on Radix UI, lucide icons |
| Database | PostgreSQL 18, accessed with `pg` (plain SQL); **no ORM at run time** |
| Schema description | `prisma/schema.prisma`: documentation checked by a test; never used to generate or apply migrations |
| Documents | `pdfkit` (vouchers, transfer letters), `exceljs` (voucher workbooks), `qrcode` |
| Email | `nodemailer` |
| Tests | Vitest, on a disposable PostgreSQL server; headless Chrome for browser tests |
| Deployment | Docker (multi-stage `Dockerfile`), Docker Compose, Caddy for HTTPS |

---

## 3. Architecture

```
  Browser
     │ HTTPS
     ▼
┌──────────┐      ┌────────────────────────────┐       ┌───────────────────────────────┐
│  Caddy   │─────▶│  Next.js app (container)   │──────▶│  PostgreSQL 18                │
│  proxy   │      │  pages, server actions,    │ abig_ │  tables + row-level security  │
└──────────┘      │  API routes                │ app   │  wf_* workflow functions      │
                  │                            │──────▶│  triggers, audit, outbox      │
                  └────────────────────────────┘ abig_ │                               │
                                                  auth └───────────────▲───────────────┘
                  ┌────────────────────────────┐                       │ abig_worker
                  │  Worker (container)        │───────────────────────┘
                  │  email outbox, schedules,  │──────▶ SMTP server
                  │  housekeeping              │
                  └────────────────────────────┘
```

Four database logins, each with only what it needs:

| Login | Used by | Can do |
|---|---|---|
| `postgres` / owner | `ops/migrate.mjs`, backups | Everything. Never used by the running application |
| `abig_app` | the website (`DATABASE_URL`) | Business data, **subject to row-level security** (`NOBYPASSRLS`, not the table owner) |
| `abig_auth` | sign-in (`AUTH_DATABASE_URL`) | Users' credentials, sessions, sign-in log |
| `abig_worker` | the worker (`WORKER_DATABASE_URL`) | Only the outbox and housekeeping functions |

The worker never receives `APP_ENCRYPTION_KEY`; the website never connects as the owner.

---

## 4. The central rule: the database protects the money

Every rule that matters for money or access is enforced **in PostgreSQL**:

- **Row-level security** (about 60 tables) decides which rows a person can see or change, from `app_user_id()`.
- **Workflow functions** (`wf_submit`, `wf_verify`, `wf_authorize`, `wf_return`, `wf_reject`, `wf_cancel`, `wf_adjust`, …) perform each state
  change under locks: reservation against the available balance, separation of duties, version checks, audit.
- **Constraints, generated columns and triggers**: `available_balance = current - reserved - min_buffer` is a generated column; history is
  append-only; an invoice cannot be in two active requests; an Accountant can never receive approval permissions.

The TypeScript layer decides what the **screens offer** (so people are not shown buttons that would fail) and translates database errors
into clear messages. It must never be the only place a rule lives. When you add a rule, add it to the database first, then to the screens.

Consequence for developers: a forged form, a new API, a script or a future mobile app cannot bypass the rules, because they all go
through the same database functions.

---

## 5. Repository layout

```
├── src/
│   ├── app/                      Next.js routes (one folder per URL) and server actions
│   │   ├── actions.ts            server actions: requests, accounts, suppliers, treasury, …
│   │   ├── admin-actions.ts      server actions: administration
│   │   ├── auth-actions.ts       sign-in, sign-out, password, two-step verification
│   │   ├── letter-actions.ts     bank transfer letters
│   │   ├── api/health            GET /api/health (load balancers, Docker health check)
│   │   ├── api/attachments/[id]  authorized file download
│   │   ├── requests/ approvals/ accounts/ treasury/ suppliers/ payees/ recurring/
│   │   ├── letters/ reports/ companies/ admin/ account/ login/ gallery/
│   │   └── layout.tsx, error.tsx, not-found.tsx, globals.css, theme.css
│   ├── components/
│   │   ├── ui/                   generic building blocks (button, data-table, field, badge, dialog, …)
│   │   ├── layout/               app shell, sidebar, header, company switcher, notification bell
│   │   └── accounts/ admin/ dashboard/ payees/ requests/ treasury/   feature components
│   ├── lib/                      server-side logic, one module per area (see below)
│   └── worker/                   background worker: outbox.ts (loop and schedules), mail.ts (delivery)
├── prisma/
│   ├── migrations/<timestamp>_<name>/migration.sql    the database, built in order
│   ├── schema.prisma             description of the resulting schema (checked by a test)
│   ├── seed.sql                  roles, permissions, reference data
│   └── demo.sql                  demo companies, people, requests (development only)
├── ops/                          scripts: migrate, install-server, setup-dev, backup, restore-drill, test-db, …
├── tests/                        Vitest suites (about 90 files) and helpers
├── docs/                         manuals, runbooks, design notes, review reports
├── Dockerfile, docker-compose.yml, Caddyfile        production packaging
└── next.config.ts, tsconfig.json, vitest.config.ts, vitest.e2e.config.ts
```

Key modules in `src/lib/`:

| Module | Responsibility |
|---|---|
| `db.ts` | Connection pool; `withUser(userId, fn)`: one transaction with the user set for row-level security |
| `session.ts` | Who is signed in (`currentUserId`, `requireMe`), the `Me` object with memberships and permissions |
| `auth.ts` | Sign-in, lockout, sessions, password changes, two-step verification (uses `abig_auth`) |
| `crypto.ts` | Password hashing (scrypt), TOTP, temporary passwords, encryption helpers, blind indexes |
| `rbac.ts` | Which module/route each permission opens (`MODULES`, `can`, `assertCan`, `navFor`) |
| `workflow.ts` | Calls the `wf_*` functions; approval stages |
| `requests.ts`, `treasury.ts`, `reconciliation.ts`, `payees.ts`, `bank-accounts.ts`, `destinations.ts` | Queries and commands per area |
| `errors.ts` | `WorkflowError`; `translate()` turns database errors into safe messages, masks the rest |
| `format.ts`, `amount.ts`, `tax.ts` | Money (ETB, two decimals, BigInt cents), dates in Africa/Addis_Ababa |
| `ethiopian.ts` | Ethiopian calendar and amounts in Amharic words for letters |
| `voucher*.ts`, `transfer-letter*.ts` | Voucher data, PDF and Excel; transfer letters |
| `attachments.ts`, `storage.ts` | Uploads: type checks, content-addressed private storage |
| `notifications.ts`, `notification-text.ts`, `mail-settings.ts` | In-app bell, email wording, SMTP settings |
| `csv.ts` | CSV export with protection against spreadsheet formula injection |
| `branding.ts` | Application and organization name from `BRAND_*` variables |

---

## 6. How a request flows through the code

**Reading a page** (for example `/requests/[id]`):

1. `src/app/requests/[id]/page.tsx` is a Server Component. It calls `requireMe()` (signs the person in or redirects) and checks the
   module with `rbac.ts`.
2. It loads data through a `src/lib/*` function, which runs SQL inside `withUser(me.id, tx => …)`. Row-level security filters the rows:
   a request of another company simply is not found.
3. It renders with components from `src/components/`. Nothing secret is sent to the browser unless the page decides to show it.

**Changing something** (for example "Verify"):

1. A `<form action={verifyRequest}>` posts to a server action in `src/app/actions.ts`.
2. The action is wrapped: `act(back, okMessage, guard([permission], uid => …))`.
   - `guard` checks the permission early (`assertCan`) for a clear message;
   - the body calls `runWorkflow(uid, id, "verify", { version })` → `SELECT wf_verify($1,$2)`;
   - the database re-checks everything (permission, separation of duties, state, version, balance) under a lock;
   - errors go through `translate()` / `message()`;
   - `act` revalidates the pages and returns to `back` with a success or error flash message.
3. In the same database transaction, the function writes the audit row and a `notification_outbox` event. The worker sends the email
   later (section 10).

Every action carries the **version** of the record the person saw; a stale version is refused, so two people acting at once cannot
overwrite each other.

---

## 7. Data access and row-level security

```ts
import { withUser } from "@/lib/db";

const rows = await withUser(userId, (tx) =>
  tx.q<{ id: string; amount: string }>("SELECT id, amount FROM payment_requests WHERE company_id = $1", [companyId]));
```

- `withUser` opens a transaction, sets `app.user_id` (transaction-local, so it cannot leak between pooled connections) and the time zone
  `Africa/Addis_Ababa`, runs your function, and commits or rolls back.
- Policies call `app_user_id()`, `app_is_admin()` and helpers such as the company-membership functions. Write queries **as if the person
  could see everything**: the database removes what they may not see.
- Always use parameters (`$1`, `$2`); never build SQL from user input.
- `DATE` columns are returned as text (`YYYY-MM-DD`) on purpose, so no time zone can move a day.
- Money is `numeric` in the database and handled as strings or BigInt cents in TypeScript; never as floating-point numbers in calculations.

---

## 8. Sign-in, sessions and permissions

- **Sign-in** (`auth.ts`): email and password (scrypt), optional TOTP two-step verification. 5 wrong attempts lock the account for
  15 minutes. Sessions last 8 hours and end after 30 idle minutes; the session token is random and stored only as a hash.
- **Cookie**: `__Host-abig_session` in production (`Secure`, `HttpOnly`, `SameSite=Lax`), so HTTPS is mandatory.
- **Development shortcuts** (`session.ts`): `DEV_USER_ID` and the "Acting as" cookie work only when `NODE_ENV` is not `production`.
- **Permissions** come from the database: user → company membership → roles → permissions (`payment_request:verify`,
  `bank_account:view`, …). `Me.memberships[].permissions` holds them per company.
- **Screens**: `rbac.ts` `MODULES` maps each top-level path to the permission that opens it and the message shown when it does not.
  Use `can(me, perm, companyId)` to show or hide buttons and `assertCan(me, perm)` at the start of actions.
- **Roles** (editable in Administration, within limits the database enforces): Accountant (one company, never approves), Finance Manager
  (verifies), Owner (authenticates), Administrator (everything including user administration; separation of duties still applies).

To replace the sign-in with single sign-on later, `src/lib/session.ts` is the one place that decides who is signed in.

---

## 9. The payment workflow

```
DRAFT ──submit──▶ RESERVED ──verify──▶ VERIFIED ──authorize──▶ AUTHENTICATED ──reconciled──▶ PAID
  ▲                  │                     │
  └────return────────┴──────return─────────┘   reject (Finance Manager at RESERVED, Owner at VERIFIED) ──▶ REJECTED     cancel ──▶ CANCELLED
```

| Step | Who | Database function | Effect on money |
|---|---|---|---|
| submit | Accountant (creator) | `wf_submit` | Checks available balance; moves the amount into `reserved` |
| verify | Finance Manager | `wf_verify` | None |
| authorize | Owner | `wf_authorize` | `current` and `reserved` both go down: the account is debited |
| return / reject / cancel | as allowed | `wf_return`, `wf_reject`, `wf_cancel` | Reserved funds released at once; a reason is required |
| adjust | Finance Manager / Owner | `wf_adjust` | Resizes the reservation (refused as a whole if not covered); restarts verification |
| reverse / record return | Finance Manager / Owner (`payment_request:reverse`, `payment_request:record_return`) | `wf_credit_payment` | Credits the debit account (a return may already be in the balance); AUTHENTICATED → REVERSED, PAID stays PAID |
| ask for a reversal or return | Accountant (`payment_credit:request`) | `request_payment_credit` | None: a `payment_credit_requests` row waits as PENDING (one per payment) |
| approve / reject that request | Finance Manager / Owner (`payment_credit:approve`), never the requester | `decide_payment_credit` | Approve runs `wf_credit_payment` as the approver, with every check again; reject needs a reason and moves nothing |

`SCHEDULED` requests are submitted by the worker on their date (`release_scheduled_requests()`); recurring templates create drafts
(`generate_recurring_requests()`).

---

## 10. Notifications and the worker

- Actions write events into `notification_outbox` **in the same transaction** as the change, so a notification exists if and only if
  the change happened.
- The worker (`src/worker/outbox.ts`) loops: `outbox_claim(20)` leases a batch, `outbox_recipients(id)` resolves recipients **at send time**
  (revoked access is respected), `deliver()` sends and records per recipient. Failures are retried with backoff and given up after 8 attempts
  (`dead_at`).
- Periodic jobs in the same process: overdue reminders and missing opening balances (hourly), scheduled requests and recurring drafts
  (every 15 minutes), in-app notifications fan-out (every 30 s), expired sessions purge, outbox retention (6 months).
- Mail settings: those saved in *Administration → Email* (SMTP password encrypted with `MAIL_ENCRYPTION_KEY`) take precedence over
  `SMTP_URL`; without either, mails are printed to the console.
- In production the worker touches `WORKER_HEARTBEAT_FILE` after every successful pass; Docker marks it unhealthy if the file is older than
  5 minutes.
- Email wording lives in `src/lib/notification-text.ts` (shared with the in-app bell).
- In-app: `fan_out_notifications` adds a `user_notifications` row per recipient from `in_app_recipients(id)`: the email recipients plus the
  payment's participants for the lifecycle events `in_app_event()` lists, never the person who acted (`payload.actor_id`, which `wf_notify`
  now records). `(event_id, user_id)` is unique. Each row has a `company_id` for the centre's company filter. The bell and the
  Notifications page read through `my_notification_list(view, search, from, to, company, types, limit, offset)`, `my_notification_counts()`
  and `my_unread_notifications()`, which hide rows about a payment the person can no longer see (`app_visible_notification`) and work out
  `actionable` (approval events: the request is in `app_actionable_requests()`; others: `notification_needs_action`), the payment's `flag`
  (`payment_credit_summary`) and the Addis day group (`notification_day_group`) at read time. Views: `INBOX` (not archived), `UNREAD`,
  `ACTION`, `ARCHIVED`; search is an escaped ILIKE over the company name and the payload fields a notification shows as text
  (`notification_search_match`, `20261213000200_notification_search_fields`, which narrowed the first version's search over every payload value).
- Inbox (`20261213000100_notification_inbox`): `user_notifications.archived_at`; an archived row is always read
  (`user_notifications_archived_read_chk`). `archive_notification(id)`, `restore_notification(id)`, `archive_read_notifications()` and
  `mark_notification_read`/`mark_all_notifications_read` change only the caller's own rows; the application role has no direct UPDATE.
  Archiving or reading a notification never changes the request: approval queues come from the request's state, not from notifications.
- Refresh: `/api/notifications/state` returns `my_notification_state()` (unread count and a version hash over the counts and latest
  timestamps), `Cache-Control: private, no-store`. It checks the session with `getSession({ touch: false })`, so polling never moves
  `last_seen_at` and the 30-minute idle sign-out still happens. `components/notifications/notification-store.ts` polls it every 30 s
  while the tab is visible and on focus, shares it between tabs (BroadcastChannel), updates the bell and sidebar counts at once and, for a new
  version, calls `router.refresh()` straight away: the address (view, filters, page), scroll position, typed values and open menus are kept.
  Just before that redraw it sets the short-lived cookie `abig_passive=1` (15 s; removed when the redraw arrives and at the next click or key
  press); `getSession()` then validates without moving `last_seen_at`. The cookie can only shorten a session, never extend it.

---

## 11. Files, PDFs and exports

- **Uploads** (`attachments.ts`): type checked by content, size-limited (Caddy refuses bodies over 15 MB; server actions accept 12 MB),
  stored under `STORAGE_DIR` by SHA-256 key (`storage.ts`). Files are never served from a public URL; downloads go through authorized routes
  such as `/api/attachments/[id]`.
- **Vouchers**: `voucher.ts` assembles the data (including who verified and authorized the destination shown), `voucher-pdf.ts` and
  `voucher-xlsx.ts` render it.
- **Transfer letters**: templates and wording versions are approved in the application; `transfer-letter-pdf.ts` renders them with the
  embedded Noto Serif Ethiopic font (copied into the standalone build by `next.config.ts`). Previews are watermarked and allocate no number.
- **CSV**: always through `csv.ts`, which neutralizes cells starting with `= + - @`.

---

## 12. Database migrations

The database is defined **only** by the SQL files in `prisma/migrations/`, applied in name order by `ops/migrate.mjs`, each in its own
transaction, recorded with a SHA-256 checksum in `schema_migrations`.

**Adding a migration:**

1. Create a folder named with a timestamp later than the last one, and a short name:
   `prisma/migrations/20261210000000_my_change/migration.sql`.
2. Start with a comment block explaining **what and why** (see existing migrations for the style).
3. Write idempotent-where-sensible SQL: tables, columns, constraints, RLS policies, grants to `abig_app` / `abig_worker` / `abig_auth`, functions.
   New tables need `ENABLE ROW LEVEL SECURITY` and policies, and grants for the logins that use them.
4. Update `prisma/schema.prisma` to describe the new tables/columns (`tests/prisma-schema.test.ts` compares it with a migrated database).
5. Update `BUILT` in `ops/migrate.mjs` to a function or object the new last migration creates (used by `--baseline`; a test checks it).
6. Apply it locally: `node --env-file=.env ops/migrate.mjs` (the local loop is in `DEVELOPMENT-SETUP.md` §10.4). Add tests (section 13).

**Rules:**

- **Never edit a migration that has been applied anywhere**; the runner stops (`was changed after it was applied`). Fix forward with a new one.
- There are no down-migrations. Design changes so that the previous release does not need to run against the new schema.
- Long locks block users: `MIGRATION_LOCK_TIMEOUT` (default 30 s) makes a migration give up rather than wait.
- Never run `prisma db push`, `prisma migrate` or generate a Prisma client.

---

## 13. Testing

- `npm test` runs every suite on the disposable test server (`DEVELOPMENT-SETUP.md` §7). Each file creates a scratch database
  `abig_test_<something>`, applies **all** migrations and the seed, and tests against real PostgreSQL. No mocks of the database.
- `tests/helpers.ts` provides the fixed demo IDs (`user.meron`, `ASKU`, `AWASH`, …), scratch database helpers and connections as each login.
- Typical database test: connect as `abig_app`, `set_config('app.user_id', user.dawit)`, call the function, assert the result **and** that
  forbidden variants raise the expected error.
- Concurrency tests open two connections and race them (see `concurrency.test.ts`, `weekly-concurrency.test.ts`).
- Screen tests render Server Components to HTML on the server (`react-dom/server`) and check what each role is offered.
- `npm run test:e2e` drives a production build in headless Chrome (company onboarding, payment destinations).

**What to test for a change:** the happy path; each role that must be refused; separation of duties; stale versions; the effect on
balances (`current`, `reserved`, `available`); the audit row and outbox event; and the screen showing or hiding the action.

Before pushing: `npm run typecheck && npm test`.

---

## 14. Conventions

- **Server first**: pages are Server Components; use `"use client"` only for interactivity (forms with live feedback, menus, charts).
- **Mutations are server actions** in `src/app/*-actions.ts`, wrapped with `act` / `guard`; they end in a redirect or flash message,
  never in returned secrets.
- **Messages are written for finance staff**: plain sentences, no codes. Database rule messages are already safe; other database errors are
  masked by `translate()`.
- **Money**: ETB, two decimals, `format.ts` for display; BigInt cents for arithmetic (`tax.ts`, `amount.ts`).
- **Time**: always shown in Africa/Addis_Ababa (`format.ts`); dates as `YYYY-MM-DD` text.
- **Imports**: `@/` maps to `src/`.
- **UI**: reuse `src/components/ui/*`; check `/gallery` in development. Support dark mode and keyboard focus; tables scroll on phones.
- **Comments** explain *why* and the rule being protected, not what the next line does. Existing files follow this closely.
- **Secrets**: never log them, never put them in URLs, never send them to the browser.

---

## 15. Security notes

- HTTPS only; HSTS, a strict Content Security Policy, `X-Frame-Options: DENY`, `nosniff` and `no-store` caching are set in `next.config.ts`
  for production.
- Encrypted at rest with `APP_ENCRYPTION_KEY` (AES-256-GCM): ID numbers, full account numbers, TOTP secrets. Lookups use blind indexes
  (`crypto.ts`). Full numbers are revealed only through database functions, to permitted roles, and each reveal is logged.
- Passwords: scrypt; 12+ characters; temporary passwords must be changed at first sign-in.
- Separation of duties and version checks are enforced in the `wf_*` functions, not only in the UI.
- Uploads are never executed or served publicly; CSV exports are formula-safe.
- The production build refuses to start without the required keys; development shortcuts are disabled by `NODE_ENV=production`.
- Dependencies: run `npm audit --omit=dev` before each release; production dependencies should report 0 vulnerabilities.

---

## 16. Common tasks, step by step

**Add a new page**
1. Create `src/app/<path>/page.tsx` (Server Component); call `requireMe()`.
2. Add it to `MODULES` in `src/lib/rbac.ts` with the permission that opens it (and `nav: true` to show it in the sidebar).
3. Load data in a `src/lib/<area>.ts` function using `withUser`.
4. Add a `loading.tsx` if the page is slow; add a screen test.

**Add a new action (button)**
1. Database first: a function or constraint that enforces the rule (new migration), with tests.
2. A server action in `src/app/actions.ts`: `act(back, "Done.", guard(["perm:code"], uid => withUser(uid, tx => tx.q("SELECT my_fn($1,$2)", […]))))`.
3. Map new constraint names to messages in `errors.ts` if needed.
4. Show the button only when `can(me, "perm:code", companyId)`.

**Add a permission**
1. Migration: insert into `permissions`, grant it to roles in `role_permissions` as agreed with Finance, and use it in the database
   functions/policies.
2. Use it in `rbac.ts` and the screens. Remember the database refuses some combinations (Accountants and approval permissions).

**Add a notification**
1. In the database function, insert a `notification_outbox` event with an `event_type` and payload.
2. Teach `outbox_recipients` who receives it by email (migration); add it to `in_app_event` (and `in_app_recipients` for extra in-app
   participants) if it should reach the bell and the Notifications page, and to `EVENT_GROUPS` in `src/lib/notifications.ts`.
3. Add the wording in `src/lib/notification-text.ts`. Test with the worker running (`DEVELOPMENT-SETUP.md` §6).

**Add a report or CSV export**
1. Query in `src/lib/reports.ts` (with `withUser`, so row-level security applies).
2. Page under `src/app/reports/`; export route under `src/app/reports/export/[kind]` using `csv.ts`.

---

## 17. Releasing a change

1. Work on a branch; keep commits focused, with messages that say why.
2. `npm run typecheck`, `npm test`, `npm run build:isolated` (and `npm run test:e2e` for changes to onboarding or destinations).
3. `npm audit --omit=dev`: no known vulnerabilities in production dependencies.
4. Open a pull request; describe the change, new migrations, and anything operators must do.
5. Write release notes: the list of new migrations and any pre-checks. Operators follow `PRODUCTION-INSTALL-AND-UPDATE.md` §8.
6. Changes to `Dockerfile`, `docker-compose.yml` or `Caddyfile`: validate with `docker compose config` and a local Compose run
   (`DEVELOPMENT-SETUP.md` §8).

---

## 18. Further reading

| Document | Content |
|---|---|
| `README.md` | Business rules, roles, policy decisions, what was verified |
| `docs/USER-MANUAL.md` | The application from the user's side |
| `docs/TEST-GUIDE.md` | Manual test scenarios with demo people; the test server in detail |
| `docs/payments-letters/` | Business requirements, implementation plan, test plan and Finance's decision register |
| `docs/RECOVERY.md` | Failed migrations, restores |
| `docs/PRODUCTION-INSTALL-AND-UPDATE.md` | Installing, running, backing up and updating the production server; managing its database (§13) |
| `docs/DEVELOPMENT-SETUP.md` | A developer's computer, tests, and working with the development database (§10) |
