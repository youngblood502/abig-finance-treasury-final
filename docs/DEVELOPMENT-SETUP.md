# Development Setup Guide

**Payment Management System (PMS), ABIG deployment**  
Version: December 2026 · Audience: developers working on the code (Windows, Linux or macOS)

This guide gets the application running on a developer's computer with demo data, and sets up the automated tests.
For the production server see `PRODUCTION-INSTALL-AND-UPDATE.md`; for how the code is organized see `DEVELOPER-GUIDE.md`.

---

## Contents

1. What you need
2. Quick setup (one command)
3. Manual setup
4. Running the application
5. Demo people and signing in
6. The background worker and email
7. Automated tests
8. Building like production
9. Everyday commands
10. Troubleshooting

---

## 1. What you need

| Tool | Version | Notes |
|---|---|---|
| Node.js | 20.6 or newer (22 recommended) | <https://nodejs.org> or `nvm install 22` |
| PostgreSQL | **18** exactly | The database rules are written and tested for 18. Windows: the EDB installer. Ubuntu: `sudo apt-get install postgresql-18`. macOS: Postgres.app or Homebrew |
| Git | any | |
| Editor | VS Code recommended | With the Tailwind CSS IntelliSense extension |
| Chrome or Edge | any recent | Only for the browser tests (`npm run test:e2e`) |
| Docker | optional | Only to try the production images locally |

You also need the password of the local PostgreSQL superuser (`postgres`).

---

## 2. Quick setup (one command)

```bash
git clone https://github.com/youngblood502/abig-finance-treasury-final.git
cd abig-finance-treasury-final
node ops/setup-dev.mjs
```

The script:

1. installs the npm packages if needed;
2. asks for the `postgres` password and creates `.env` (an existing `.env` is never overwritten);
3. creates the database `abig` and applies every migration;
4. on an empty database, offers to load the **demo data** (companies, people, suppliers, accounts, requests) with the password
   `demo-password-2026` for every demo person, or to create a first administrator instead.

It is safe to run again. Without questions:

```bash
POSTGRES_PASSWORD=yourpassword node ops/setup-dev.mjs --yes      # also reads DB_HOST, DB_PORT, DB_NAME; loads the demo data
```

Then start the app (section 4).

---

## 3. Manual setup

Use this if you want to see each step, or if the quick setup does not fit your machine.

**1. Install packages**

```bash
npm install
```

**2. Create the database**

```bash
psql -U postgres -h localhost -c "CREATE DATABASE abig"
```

**3. Create `.env`**

```bash
cp .env.example .env
```

Edit `.env` and replace `CHANGE_ME` with your `postgres` password. The other values work as they are for development:

| Variable | Meaning |
|---|---|
| `MIGRATION_DATABASE_URL` | Owner connection, used only by migrations and setup scripts |
| `DATABASE_URL` | The website's login `abig_app` (row-level security applies) |
| `AUTH_DATABASE_URL` | The sign-in login `abig_auth` (users, sessions) |
| `WORKER_DATABASE_URL` | The worker's login `abig_worker` (outbox and housekeeping only) |
| `APP_DB_PASSWORD`, `AUTH_DB_PASSWORD`, `WORKER_DB_PASSWORD` | Passwords the migration gives those three logins (16+ characters) |
| `STORAGE_DIR` | Where uploaded files go (`./.storage`) |
| `APP_URL` | Base address used in emails (`http://localhost:3000`) |
| `DEV_USER_ID` | Development only: signs you in automatically as a demo person. Remove it to use the real sign-in screen |
| `BRAND_*` | Optional renaming of the application |

**4. Build the database and load demo data**

The `ops/*.mjs` scripts do not read `.env` on their own; pass it with Node's `--env-file`:

```bash
node --env-file=.env ops/migrate.mjs                       # all tables, rules and the three logins
psql "postgresql://postgres:<password>@localhost:5432/abig" -f prisma/seed.sql     # roles, permissions, reference data
psql "postgresql://postgres:<password>@localhost:5432/abig" -f prisma/demo.sql     # demo companies, people, requests
node --env-file=.env ops/demo-passwords.mjs                # every demo person gets demo-password-2026
```

(On macOS/Linux, `npm run migrate`, `npm run db:seed`, `npm run db:demo` and `npm run demo:passwords` do the same if the variables are
exported in your shell.)

---

## 4. Running the application

```bash
npm run dev
```

Open <http://localhost:3000>. Pages recompile when you save a file.

In development:
- a yellow bar at the top lets you **switch to another demo person** ("Acting as") without signing out;
- with `DEV_USER_ID` set in `.env` you are signed in automatically; remove that line (or set `DEV_AUTO=off`) to test the real sign-in screen;
- `/gallery` shows every UI component.

None of these shortcuts exist in a production build (`NODE_ENV=production`).

---

## 5. Demo people and signing in

All demo people have the password **demo-password-2026**.

| Person | Email | Company and role |
|---|---|---|
| Meron | meron@abig.test | ASKU, accountant |
| Lidya | lidya@abig.test | ASKU, accountant |
| Dawit | dawit@abig.test | ASKU, finance manager |
| Kebede | kebede@abig.test | ASKU, owner |
| Yared | yared@abig.test | ASKU, accountant + finance manager + owner (tests separation of duties) |
| Nardos / Fikru / Hana / Tigist | nardos@ / fikru@ / hana@ / tigist@abig.test | Berbero: accountant / finance manager / owner / accountant |
| Samuel | samuel@abig.test | BEES, accountant |
| Abebe | abebe@abig.test | BEES, owner + finance manager |
| Bereket | bereket@abig.test | Daily Mart, accountant |
| Selam | selam@abig.test | Group reporting (read-only) for ASKU and BEES |
| System admin | admin@abig.test | Administration and full access |

A full walk-through of the workflow with these people (balance, request, verify, authenticate, return, reject, shared accounts, weekly
treasury) is in `docs/TEST-GUIDE.md`.

---

## 6. The background worker and email

The worker sends notification emails and runs scheduled jobs (overdue reminders, scheduled and recurring requests, in-app notifications).
The website works without it; run it when you work on notifications or scheduling:

```bash
npm run build:worker
node --env-file=.env dist/worker.js
```

Without `SMTP_URL`, emails are printed in the worker's window instead of being sent. To test real delivery locally, any SMTP catcher
works (for example MailHog or Mailpit on port 1025: `SMTP_URL=smtp://localhost:1025`).

Rebuild the worker (`npm run build:worker`) after changing `src/worker/`.

---

## 7. Automated tests

The tests run on **their own disposable PostgreSQL 18 server** (port 55432, localhost only), never on your development database. Safety
checks stop the run if anything points elsewhere.

### 7.1 One-time setup

```bash
npm run testdb:init       # creates the test server's data folder and .env.test (generated password)
npm run testdb:start      # starts it and runs the safety checks
```

The programs `initdb` and `pg_ctl` of PostgreSQL 18 are needed. Defaults: `C:\Program Files\PostgreSQL\18\bin` on Windows. On Linux
and macOS set `PG_BIN`, for example:

```bash
export PG_BIN=/usr/lib/postgresql/18/bin          # Ubuntu/Debian
export PG_BIN=/opt/homebrew/opt/postgresql@18/bin # macOS Homebrew
```

**Ubuntu/Debian note:** their PostgreSQL build puts its socket in `/var/run/postgresql`, which a normal user cannot write. If
`testdb:start` fails with *could not create lock file ... Permission denied*, turn the socket off for the test server (tests use TCP only):

```bash
echo "unix_socket_directories = ''" >> ~/.local/share/abig-fms/test-pg/postgresql.conf
npm run testdb:start
```

### 7.2 Running tests

| Command | What it does |
|---|---|
| `npm test` | The whole suite: database rules, workflow, permissions, concurrency, screens, PDFs, email (about 1,500 tests, 4–5 minutes) |
| `npx vitest run tests/requests.test.ts` | One file |
| `npx vitest run -t "separation of duties"` | Tests whose name matches |
| `npx vitest` | Watch mode: reruns on save |
| `npm run test:e2e` | Browser tests against a production build (about 12 minutes; needs Chrome or Edge) |
| `npm run typecheck` | TypeScript check of the whole project |

Each test file builds a fresh scratch database (`abig_test_*`) with every migration, so tests never depend on each other. Files run one at
a time by design.

The letter-preview tests read PDFs with `pdftotext` (poppler-utils: `sudo apt-get install poppler-utils`). Some poppler versions split the
rotated "DRAFT — NOT ISSUED" watermark into pieces, which makes two of those tests fail even though the PDF is correct.

### 7.3 Managing the test server

| Command | |
|---|---|
| `npm run testdb:status` | Is it running, and do all safety checks pass? |
| `npm run testdb:stop` | Stop it when done |
| `npm run testdb:reset` | Delete and recreate it with a new password |

Details: `docs/TEST-GUIDE.md`, "Automated tests".

---

## 8. Building like production

```bash
npm run build:isolated     # the production build, with no access to any database or .env value
npm run start              # serves that build on http://localhost:3000 (needs .env values exported)
```

To try the real production setup (Docker images, HTTPS proxy, worker) on your machine:

```bash
cp .env.production.example .env.production      # fill in secrets; APP_DOMAIN=localhost, TLS_MODE=internal
docker compose --env-file .env.production up -d --build
```

Open <https://localhost> (accept the certificate warning). Remove everything afterwards with
`docker compose --env-file .env.production down -v` (this deletes the local test data).

---

## 9. Everyday commands

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run typecheck` | Type check |
| `npm test` | Test suite (test server must be running) |
| `node --env-file=.env ops/migrate.mjs` | Apply new migrations to your development database |
| `node --env-file=.env ops/migrate.mjs --status` | What is applied |
| `node --env-file=.env ops/bootstrap-admin.mjs you@x.com "Name"` | Create an administrator |
| `npm run build:worker` then `node --env-file=.env dist/worker.js` | Run the worker |
| `npm run preview:setup` / `npm run preview:dev` | App on a throw-away copy on the test server (for demos and AI assistants' previews) |

**Starting over with a clean development database:**

```bash
psql -U postgres -h localhost -c "DROP DATABASE abig" -c "CREATE DATABASE abig"
node ops/setup-dev.mjs
```

---

## 10. Troubleshooting

| Problem | Fix |
|---|---|
| `Set MIGRATION_DATABASE_URL` | The script did not get `.env`: use `node --env-file=.env ops/...` |
| `password authentication failed for user "postgres"` | Wrong password in `.env` / `MIGRATION_DATABASE_URL` |
| `password authentication failed for user "abig_app"` | Run `node --env-file=.env ops/migrate.mjs` again: it sets the three logins' passwords from `.env` |
| You cannot get in, or the app behaves as an unknown person | `DEV_USER_ID` names a demo person who is not in the database (you did not load demo data). Remove the line |
| `STOP: <name> was changed after it was applied` | Applied migration files must never change. Undo your edit and add a new migration instead |
| Windows: build stops with `kill EPERM` | A running `npm run dev` holds `.next`. Stop it, or use `npm run build:isolated` |
| Tests: `TEST_ADMIN_URL` missing | Run `npm run testdb:init` once, then `npm run testdb:start` |
| Tests: `tuple concurrently updated` | Do not run several test processes at once against the test server |
| Port 3000 already in use | `npx next dev -p 3001` |
