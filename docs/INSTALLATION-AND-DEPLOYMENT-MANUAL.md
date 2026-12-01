# Payment Management System (PMS): Installation and Deployment Manual

The Payment Management System (PMS) is configured for ABIG in this deployment. Another organization changes the name and logo without editing the source ([§6.5](#65-branding-application-name-organization-logo)).

Prepared 30 November 2026 from the working tree of branch `treasury-phase1` (HEAD `2de9bca`, with uncommitted UI work on top that does not touch the files described here).
Every command and value in this manual was checked against the files in the repository. Where the repository does not define something, this manual says so instead of guessing.

> **Status.** PMS has **not** been deployed to production, and the project's own documents say it is not production-ready until the open items in
> [`DEPLOYMENT-RUNBOOK.md`](DEPLOYMENT-RUNBOOK.md) §7 and [`OPERATIONS.md`](OPERATIONS.md) "Before you call it live" are closed. The README states that the
> Docker files have not been verified end to end. Treat this manual as the procedure to follow and verify, not as proof that it has been done.

**How to read the commands**

| Mark | Meaning |
|---|---|
| **[repo]** | The command or value comes from a file in this repository (named next to it). |
| **[generic]** | A standard operating-system, Docker or PostgreSQL command that the repository does not contain. It is included because the step needs it; check it against the official documentation for your versions. |
| **[gap]** | Something the repository does not define or that does not fit together. Listed again in [§20](#20-known-gaps-and-unresolved-issues). |

**Where the application folder is.** All paths and commands in this manual are relative to the **application folder**, the folder that holds
`package.json`, `docker-compose.yml`, `Dockerfile` and `ops/`. Run every command from there. Where it is depends on what you cloned:

| What you cloned | Application folder | Notes |
|---|---|---|
| **The app repository** (GitHub, `treasury-phase1`): the application is at the repository root | the clone itself. Clone it into a folder named `abig-finance` (`git clone <url> /opt/abig-finance`) | Docker Compose names the project and its volumes after this folder (`abig-finance_dbdata`, `abig-finance_storage`), as written throughout this manual. Another folder name works, but then use that name in the volume names. |
| **The parent working repository** (`abig-finance-treasury/`): the application is in a subfolder | `abig-finance-treasury/abig-finance/` | Its root only holds a `package.json` that forwards `npm` commands into `abig-finance/`, plus project notes. The app repository is made from this subfolder with `git subtree split`. |

The commands below use the app repository's layout (`/opt/abig-finance`). In the parent working repository, `cd` into its `abig-finance/` folder
instead; everything after that is the same. The file list in §21 shows paths as they are in the parent working repository.

---

## Quick start

Two scripts do the installation for you: one for a **production server**, one for a **developer's PC**. Never use one in the other's place.
Each asks its questions at the start, checks every step, and stops with a plain explanation (and nothing half-changed) when something is wrong. Both can be run again: they keep what is already there.
The rest of this manual explains what they do, how to do each step by hand, and everything that comes after installation.

### Production server (Ubuntu Server LTS)

**Before you start** (details in [§1](#1-system-requirements-and-prerequisites) and [§11.1](#111-prepare-the-server-generic)):

- an Ubuntu Server LTS machine (22.04 or later), 2 CPU and 4 GB of memory, with `sudo` rights and internet access;
- a DNS name (for example `finance.example.com`) whose A/AAAA record points at the server;
- ports 80 and 443 open to the internet in the hosting provider's firewall, and nothing else on the server using them;
- the first administrator's email address and name, and optionally your mail server's `smtps://` address.

**Install:**

```bash
git clone <your repository URL> /opt/abig-finance      # the app repository (app at its root); or unpack a release there
cd /opt/abig-finance                                    # the application folder (parent working repository: its abig-finance/ folder)
sudo bash ops/install-server.sh
```

It asks for the web address, the administrator's email and name, and the optional mail server. Then, without further questions except two pauses:

1. checks the server and offers to install Docker and the Compose plugin (Ubuntu packages `docker.io`, `docker-compose-v2`) if they are missing, and makes Docker start at boot;
2. creates `.env.production` with new random passwords (hex, safe in connection URLs) and keys, readable only by its owner, and **pauses until you have saved a copy in your password vault**;
3. builds the images (several minutes), starts the database and applies the migrations;
4. creates the first administrator and shows the temporary password **once** (second pause);
5. starts the website, the worker and the HTTPS proxy, and checks that `https://<your domain>/api/health` answers.

Then open `https://<your domain>`, sign in and choose a new password ([§9](#9-initial-administrator-setup)).
**Before go-live**, set up backups ([§16](#16-backups)) and work through the security checklist ([§19](#19-production-security-checklist)); the installer does neither.

Running it again is safe:

| Situation | What it does |
|---|---|
| A previous run stopped half-way | Uses the `.env.production` it created and continues; finished steps are only checked. |
| PMS is already running | Shows the status and changes nothing. |
| New code was pulled and the database has people | Refuses: that is an update, which needs a backup first ([§15](#15-updating-the-application-safely)). |
| `.env.production` was lost but the database still exists | Refuses: new passwords would not open the old database. Put the vault copy back. |

It never loads demo data and never prints a secret other than the temporary password. Without questions (for automation): `sudo APP_DOMAIN=finance.example.com ADMIN_EMAIL=you@company.com ADMIN_NAME="Your Name" bash ops/install-server.sh --yes` (add `SMTP_URL=...` and `MAIL_FROM=...` if wanted). Note that the temporary password is then written to wherever the output goes.

### Developer PC (Windows, Linux or macOS)

**Before you start:** Node.js 22 (20.6 at least), PostgreSQL 18 installed and running on the same PC, and the password of its `postgres` user.

```powershell
cd abig-finance          # the application folder: your clone of the app repository, or abig-finance\ inside the parent working repository
node ops/setup-dev.mjs
npm run dev
```

The setup installs the packages, creates `.env` (or keeps the one you have), creates the database, applies the migrations and, on an empty database, loads the demo data (every demo person's password: `demo-password-2026`) or, if you decline, creates a first administrator. Then `npm run dev` serves http://localhost:3000.

It refuses a PostgreSQL server on another machine, the automated tests' server (port 55432) and `NODE_ENV=production`, never loads demo data into a database that already has people, and warns before changing the passwords of the `abig_*` roles that another ABIG database on the same PostgreSQL server also uses. It reads `.env` itself and needs no `psql`, so the Windows and `.env` problems in [§3.4](#34-load-env-into-your-shell-before-running-the-ops-scripts-gap) do not affect it.

> **How far the scripts are tested.** `ops/setup-dev.mjs` was run end to end (new `.env`, migrations, demo data, two repeat runs, every refusal) against a disposable PostgreSQL 18 server on Windows.
> `ops/install-server.sh` was checked for syntax and run through every branch with a simulated `docker` command; it has **not yet run on a real Ubuntu server with Docker**. Do the first real run on a test server.

---

## Table of contents

1. [System requirements and prerequisites](#1-system-requirements-and-prerequisites)
2. [Required software and dependencies](#2-required-software-and-dependencies)
3. [Repository setup and installation (development)](#3-repository-setup-and-installation-development)
4. [Docker-based installation and deployment](#4-docker-based-installation-and-deployment)
5. [Docker Compose configuration and services](#5-docker-compose-configuration-and-services)
6. [Environment variables](#6-environment-variables)
7. [PostgreSQL database setup](#7-postgresql-database-setup)
8. [Database initialization and migrations](#8-database-initialization-and-migrations)
9. [Initial administrator setup](#9-initial-administrator-setup)
10. [Production configuration](#10-production-configuration)
11. [Ubuntu Server deployment](#11-ubuntu-server-deployment)
12. [Reverse proxy and HTTPS](#12-reverse-proxy-and-https)
13. [File storage and permissions](#13-file-storage-and-permissions)
14. [Starting, stopping and restarting services](#14-starting-stopping-and-restarting-services)
15. [Updating the application safely](#15-updating-the-application-safely)
16. [Backups](#16-backups)
17. [Restoration](#17-restoration)
18. [Troubleshooting](#18-troubleshooting)
19. [Production security checklist](#19-production-security-checklist)
20. [Known gaps and unresolved issues](#20-known-gaps-and-unresolved-issues)
21. [Files inspected](#21-files-inspected)

---

## 1. System requirements and prerequisites

### Development vs. production at a glance

| | Development (a developer's PC) | Production (one Linux server) |
|---|---|---|
| How it runs | `npm run dev` (Next.js dev server) and optionally `npm run worker` | `docker compose` with five services: `db`, `migrate`, `app`, `worker`, `proxy` |
| Database | PostgreSQL 18 installed locally, database `abig` | PostgreSQL 18 in the `db` container, database `abig`, never exposed to the network |
| Configuration file | `.env` (copied from `.env.example`) | `.env.production` (copied from `.env.production.example`), passed with `--env-file` |
| `NODE_ENV` | not `production` | `production` (set in the `Dockerfile`) |
| Sign-in | can be skipped with `DEV_USER_ID` | real sign-in; two-step verification optional, as everywhere (required at sign-in for whoever turned it on) |
| Encryption keys | optional (fixed development keys stand in) | **required**; the app refuses to start the relevant features without them |
| HTTPS | none (`http://localhost:3000`) | automatic, by Caddy |
| Demo data | `npm run db:seed`, `npm run db:demo` allowed | **never**; the tools image does not even contain the seed |

### Production server

From [`OPERATIONS.md`](OPERATIONS.md) "What you need" and [`DEPLOYMENT-RUNBOOK.md`](DEPLOYMENT-RUNBOOK.md) §0:

- **One Linux server**, Ubuntu Server LTS 22.04 or later for `ops/install-server.sh` (any Linux with Docker works for the manual procedure). "2 CPU, 4 GB is plenty for this load" (about 15 companies; no load test has been done). Building the website image needs about 2 GB of memory; the installer warns below that (add swap on smaller machines).
- **Disk.** The repository gives no size **[gap]**. The images take a few GB (the installer warns below 5 GB free); add the database, uploaded documents (attachments up to 10 MB each, logos up to 1 MB, letterheads, letter PDFs) and at least 30 days of local backups.
- **A DNS name** (for example `finance.example.com`) whose A/AAAA record points at the server.
- **Ports 80 and 443** reachable from the internet (Caddy needs both to obtain and renew the certificate).
- **Outbound SMTP** to your mail provider, for notifications.
- **Docker with the Compose plugin** (`docker compose`, not the old `docker-compose`). The installer can install Ubuntu's packages for you.
- **For the full backup tooling only:** PostgreSQL 18 client tools on the host (`psql`, `pg_dump`, `pg_restore`; "pg_dump and pg_restore must be version 18 too") and `bash` 4+, `openssl`, `gpg`, `tar`, `sha256sum` for `ops/backup.sh` and `ops/restore-drill.sh`. Installation itself does not need them; see §16.2 for how they reach the database.
- **A password vault** for `APP_ENCRYPTION_KEY`, `MAIL_ENCRYPTION_KEY`, the four database passwords, the backup manifest key and the GPG private key (kept off the server).
- **A second location** for backup copies.

### Development machine

From [`TEST-GUIDE.md`](TEST-GUIDE.md):

- **Node.js 20.6+** (the `Dockerfile` uses Node 22; the worker is built for `node20`; 20.6 is the first version with `node --env-file`, which `ops/setup-dev.mjs` and this manual use). Node 22 is recommended so development matches production.
- **PostgreSQL 18** ("the only supported version"). On Windows, the test scripts expect it in `C:\Program Files\PostgreSQL\18\bin` (override with `PG_BIN`).
- Git, and a POSIX shell (Git Bash) for the `ops/*.sh` scripts.

---

## 2. Required software and dependencies

### Runtime components

| Component | Version in the repository | Where it is defined |
|---|---|---|
| Node.js | `node:22-alpine` (production images) | `Dockerfile` |
| PostgreSQL | `postgres:18-alpine` | `docker-compose.yml` |
| Caddy (HTTPS reverse proxy) | `caddy:2-alpine` | `docker-compose.yml`, `Caddyfile` |
| Next.js | `^15.2.0` | `package.json` |
| React | `^19.0.0` | `package.json` |
| `pg` (PostgreSQL driver) | `^8.13.0` | `package.json` |
| `nodemailer` (email) | `^10.1.1` | `package.json` |
| `pdfkit`, `exceljs`, `qrcode` | letters, exports, QR codes | `package.json` |
| `@fontsource/noto-serif-ethiopic` | font embedded in bank transfer letters | `package.json`, `next.config.ts` |

> The image tags `node:22-alpine`, `postgres:18-alpine` and `caddy:2-alpine` are **floating**: a rebuild can pull a newer patch release. The runbook lists pinning them as an open Medium item. **[gap]**

### Important: Prisma is not used to run the database

`prisma` is a dev dependency, but `prisma/schema.prisma` is **documentation only**. Its header says: *"Never run `prisma db push`, `migrate dev` or `migrate deploy`."* The database is built by the SQL files in `prisma/migrations/`, applied by `ops/migrate.mjs`. The application talks to PostgreSQL with plain SQL through `src/lib/db.ts`.

### Install the Node packages

```bash
cd abig-finance   # the application folder (see "Where the application folder is" at the top)
npm ci          # [repo] exact versions from package-lock.json (preferred; used by the Dockerfile and the runbook)
# or
npm install     # [repo] what README.md and TEST-GUIDE.md say; may update package-lock.json
```

In the parent working repository only, `npm run install:app` **[repo]** from its root runs `npm --prefix abig-finance install`. The app repository has no such wrapper: run `npm ci` in the clone.

**Expected result:** a `node_modules/` folder and no errors. Warnings about optional packages are normal.

---

## 3. Repository setup and installation (development)

This section is for a developer's machine. **Do not use it for production** (see §4).

### 3.1 Get the code

```bash
git clone <your repository URL> abig-finance     # [generic] the app repository (app at its root); the repository URL is not recorded in the repository
cd abig-finance                                  # parent working repository instead: cd abig-finance-treasury/abig-finance
```

**Recommended:** run `node ops/setup-dev.mjs` **[repo]** now ([Quick start](#developer-pc-windows-linux-or-macos)); it does §3.2–§3.5 for you, then `npm run dev`. The steps below are the same work by hand, for when you want to control each one.

| `ops/setup-dev.mjs` says | What to do |
|---|---|
| `no PostgreSQL server answers on …` | Install or start PostgreSQL 18, check the port. |
| `the postgres password is wrong` / `still says CHANGE_ME` | Correct `MIGRATION_DATABASE_URL` in `.env`, or delete `.env` and run it again to be asked. |
| `this PostgreSQL server already has the roles abig_app, …` | Another ABIG database on the same server uses those roles. Answer **n**, copy that database's `.env`, change only the database name in its four URLs, run again. Answer **y** only if the other database's `.env` may stop working. |
| `DEV_USER_ID in .env names a demo person, who is not in this database` | Comment out `DEV_USER_ID` in `.env`, or use a database with the demo data. |
| `npm ci failed` (Windows `EPERM`) | Stop `npm run dev` and anything that holds `node_modules`, run again. |

Manual route:

```bash
npm ci
```

### 3.2 Create the database

Create an empty PostgreSQL 18 database named `abig`, owned by the `postgres` superuser (the "owner role" that runs migrations):

```bash
createdb -U postgres abig        # [generic] or create it in pgAdmin
```

### 3.3 Create `.env`

```bash
cp .env.example .env             # [repo] .env.example: "Local development. Copy to .env."
```

Edit `.env`:

- Replace `CHANGE_ME` in `MIGRATION_DATABASE_URL` with your local `postgres` password.
- Optionally change the three role passwords. They must be **at least 16 characters**, and each password must be the same in its `*_DB_PASSWORD` line and in its URL:
  - `APP_DB_PASSWORD` ↔ `DATABASE_URL` (user `abig_app`)
  - `AUTH_DB_PASSWORD` ↔ `AUTH_DATABASE_URL` (user `abig_auth`)
  - `WORKER_DB_PASSWORD` ↔ `WORKER_DATABASE_URL` (user `abig_worker`)
- Keep `DEV_USER_ID` to skip signing in, or delete it to use the real sign-in screen.

`.env` is git-ignored. Never commit it.

### 3.4 Load `.env` into your shell before running the `ops` scripts **[gap]**

(`ops/setup-dev.mjs` handles this itself; this subsection is only for the manual route.) `next dev` and `next build` read `.env` by themselves. **The other scripts in `ops/` do not**: `ops/migrate.mjs`, `ops/bootstrap-admin.mjs`, `ops/demo-passwords.mjs` and `ops/verify-files.mjs` read only `process.env`, and nothing in `ops/` loads `.env`. `README.md` and `TEST-GUIDE.md` say to run `npm run migrate` after creating `.env`, which only works if the variables are already in the shell. Either:

```bash
# [generic] Git Bash / Linux: export every line of .env into this shell
set -a; . ./.env; set +a
npm run migrate
```

or, with Node 20.6+:

```bash
node --env-file=.env ops/migrate.mjs     # [generic] Node's built-in --env-file option
```

The `npm` scripts `db:seed`, `db:demo` and `check:integrity` call `psql "$MIGRATION_DATABASE_URL" ...`. That `$VAR` syntax is expanded by a POSIX shell; on Windows, `npm` runs scripts with `cmd.exe` by default, which does not expand it. **[gap]** On Windows, run them from Git Bash after exporting `.env` and call `psql` directly, for example `psql "$MIGRATION_DATABASE_URL" -f prisma/seed.sql`.

### 3.5 Build the database, load demo data, run

```bash
npm run migrate          # [repo] node ops/migrate.mjs: applies every migration and gives the three roles their passwords
npm run db:seed          # [repo] DEVELOPMENT ONLY: demo companies and people (prisma/seed.sql)
npm run db:demo          # [repo] DEVELOPMENT ONLY: demo requests (prisma/demo.sql)
npm run demo:passwords   # [repo] DEVELOPMENT ONLY: every @abig.test user gets "demo-password-2026"; refuses to run when NODE_ENV=production
npm run dev              # [repo] next dev on http://localhost:3000
```

In a second terminal, to send notifications (printed to the console when no SMTP is configured):

```bash
npm run build:worker     # [repo] bundles src/worker/outbox.ts into dist/worker.js
npm run worker           # [repo] node dist/worker.js (needs WORKER_DATABASE_URL and APP_URL in the shell)
node --env-file=.env dist/worker.js   # the same, reading .env itself (works in any shell, including Windows)
```

**Expected results**

- `npm run migrate` prints one `applying <name> ... done` per migration (the five `20261125…` destination migrations print `ready` and then `committed: 5 migrations together`), then `login enabled for abig_app`, `abig_auth`, `abig_worker`, and finally `Database is up to date.`
- `npm run dev` prints a local URL; http://localhost:3000 opens the dashboard (or the sign-in page if `DEV_USER_ID` was removed).
- http://localhost:3000/api/health returns `{"status":"ok"}`.

The demo people and what to test are listed in [`TEST-GUIDE.md`](TEST-GUIDE.md).

### 3.6 Automated tests (development only)

Tests never use `.env`; they run on their own disposable PostgreSQL 18 server on `127.0.0.1:55432`:

```bash
npm run testdb:init     # [repo] once: creates the test server and writes .env.test
npm run testdb:start    # [repo] before testing
npm test                # [repo] vitest run
npm run testdb:stop     # [repo] when done
```

Details: [`TEST-GUIDE.md`](TEST-GUIDE.md) "Automated tests".

### 3.7 Building on a developer's machine

`npm run build` with a `.env` present **copies `.env` into `.next/standalone`** ([`OPERATIONS.md`](OPERATIONS.md) "Building on a developer's machine"). Never copy that folder to a server. For local checks use:

```bash
npm run build:isolated  # [repo] builds without any value of .env and leaves no copy of it
```

Production images are built only by the `Dockerfile`, whose build context excludes every `.env*` file (`.dockerignore`).

---

## 4. Docker-based installation and deployment

Production runs entirely from `docker-compose.yml` on one server.

### 4.1 What the `Dockerfile` builds

One `Dockerfile`, four stages, two final images **[repo]**:

| Stage | Base | What it does |
|---|---|---|
| `deps` | `node:22-alpine` | `npm ci --ignore-scripts` |
| `build` | `deps` | copies the source, `npm run build` (Next.js standalone build + `dist/worker.js`), then removes dev dependencies |
| `app` | `node:22-alpine` | the website. Runs as user `abig`, `NODE_ENV=production`, port `3000`, creates `/data/storage` owned by `abig`, health check `wget http://127.0.0.1:3000/api/health`, starts `node server.js` |
| `tools` | `node:22-alpine` | the worker and the migration runner. Contains `node_modules`, `dist/`, `ops/`, `prisma/migrations/`, `package.json`. Runs as `abig`; default command `node dist/worker.js` |

Notes:

- The `tools` image does **not** contain `prisma/seed.sql` or `prisma/demo.sql`, so demo data cannot be loaded from it.
- The `tools` image has **no `psql`**. SQL checks (`ops/verify-integrity.sql`, `ops/destination-preflight.sql`, …) must be run from the host (see §16.2).
- `.dockerignore` excludes `node_modules`, `.next`, `dist`, `.env*`, `.storage`, `tests`, `*.zip`.

### 4.2 Short version (first deployment)

`ops/install-server.sh` does exactly these steps, with checks between them ([Quick start](#production-server-ubuntu-server-lts)). By hand, from [`DEPLOYMENT-RUNBOOK.md`](DEPLOYMENT-RUNBOOK.md) §3 **[repo]**, in `abig-finance/` on the server:

```bash
cp .env.production.example .env.production          # then fill it in (§6.1: use openssl rand -hex 24 for the passwords)
chmod 600 .env.production
docker compose --env-file .env.production build
docker compose --env-file .env.production up -d db   # wait until "docker compose ... ps" shows db healthy
docker compose --env-file .env.production run --rm migrate
docker compose --env-file .env.production run --rm migrate node ops/migrate.mjs --status
docker compose --env-file .env.production run --rm migrate node ops/bootstrap-admin.mjs you@company.com "Your Name"
docker compose --env-file .env.production up -d app worker proxy
curl -fsS https://<APP_DOMAIN>/api/health
```

The full, explained procedure for an Ubuntu server is in [§11](#11-ubuntu-server-deployment).

> **Always pass `--env-file .env.production`.** Compose substitutes `${POSTGRES_PASSWORD}`, `${APP_DOMAIN}` and the others from that file. Without it, Compose looks for a file named `.env` in the same folder; if there is none, the variables are empty and the services start with blank passwords and keys.

`OPERATIONS.md` also shows a one-command start, `docker compose --env-file .env.production up -d --build`, which builds, creates the database, migrates and starts everything. It works for a first deployment, but the step-by-step version above lets you check each stage and create the administrator before the site is reachable.

---

## 5. Docker Compose configuration and services

`docker-compose.yml` **[repo]** defines five services and three named volumes.

| Service | Image / build | Restart | Starts after | Purpose |
|---|---|---|---|---|
| `db` | `postgres:18-alpine` | `unless-stopped` | — | PostgreSQL. Database `abig`, superuser `postgres` with `POSTGRES_PASSWORD`. Health check `pg_isready -U postgres -d abig` every 5 s. **No port published**: only other services reach it. |
| `migrate` | build target `tools` | `"no"` | `db` healthy | Runs `node ops/migrate.mjs` once and exits. Applies pending migrations and sets the passwords of `abig_app`, `abig_auth`, `abig_worker`. Also used to run `ops/bootstrap-admin.mjs`. |
| `app` | build target `app` | `unless-stopped` | `migrate` completed successfully | The website on port 3000 (internal only). |
| `worker` | build target `tools` | `unless-stopped` | `migrate` completed successfully | Background jobs: email delivery, overdue reminders, scheduled and recurring requests, in-app notifications, session and outbox clean-up. |
| `proxy` | `caddy:2-alpine` | `unless-stopped` | `app` | The only public service. Publishes `80:80` and `443:443`, obtains the HTTPS certificate, forwards to `app:3000`. |

| Volume | Mounted at | Holds |
|---|---|---|
| `dbdata` | `/var/lib/postgresql` in `db` | The database files. From PostgreSQL 18 the image keeps its data in a versioned folder under this path. |
| `storage` | `/data/storage` in `app` | Uploaded attachments, company logos, letterhead images, generated letter PDFs. |
| `caddydata` | `/data` in `proxy` | Caddy's certificates and keys. |

Compose prefixes volume names with the project name, which by default is the folder name, so they are usually `abig-finance_dbdata`, `abig-finance_storage` and `abig-finance_caddydata`. Check with `docker volume ls` **[generic]**.

### Environment each service receives

| Service | Variables (from `docker-compose.yml`) |
|---|---|
| `db` | `POSTGRES_PASSWORD`, `POSTGRES_DB=abig` |
| `migrate` | `MIGRATION_DATABASE_URL=postgresql://postgres:${POSTGRES_PASSWORD}@db:5432/abig`, `APP_DB_PASSWORD`, `AUTH_DB_PASSWORD`, `WORKER_DB_PASSWORD` |
| `app` | `DATABASE_URL` (user `abig_app`), `AUTH_DATABASE_URL` (user `abig_auth`), `APP_ENCRYPTION_KEY`, `MAIL_ENCRYPTION_KEY`, `SMTP_URL`, `MAIL_FROM`, `STORAGE_DIR=/data/storage`, the optional `BRAND_*` variables (§6.5) (+ `NODE_ENV=production`, `PORT=3000`, `HOSTNAME=0.0.0.0` from the Dockerfile) |
| `worker` | `WORKER_DATABASE_URL` (user `abig_worker`), `APP_URL=https://${APP_DOMAIN}`, `MAIL_ENCRYPTION_KEY`, `SMTP_URL`, `MAIL_FROM`, the optional `BRAND_*` name variables (+ `NODE_ENV=production`) |
| `proxy` | `APP_DOMAIN` |

The worker deliberately never receives `APP_ENCRYPTION_KEY`, and the app never receives the `postgres` superuser password.

Because the passwords are inserted into connection URLs, **avoid characters that have a meaning in a URL** (`@ : / ? # %`) in `POSTGRES_PASSWORD` and the three role passwords. `openssl rand -base64 24` can produce `/` and `+`; `/` breaks the URL. **[gap]** The repository recommends `openssl rand -base64 24` without mentioning this; regenerate any value that contains `/`, or use `openssl rand -hex 24` **[generic]** (48 hex characters, URL-safe, longer than the 16-character minimum).

---

## 6. Environment variables

### 6.1 Production: `.env.production`

Copied from `.env.production.example` **[repo]**. Every variable below is read by `docker-compose.yml`.

| Variable | Required | Used by | What it is / how to generate |
|---|---|---|---|
| `APP_DOMAIN` | **yes** | `proxy` (site address and certificate), `worker` (`APP_URL=https://${APP_DOMAIN}` for links in emails) | The public host name, e.g. `finance.example.com`. No `https://`, no path. |
| `POSTGRES_PASSWORD` | **yes** | `db`, `migrate` | Password of the `postgres` superuser (the owner role). `openssl rand -hex 24` (see the URL-character warning in §5). **Applied only when the database volume is first created**: changing it later in the file does not change the database, and the `migrate` service then cannot sign in. |
| `APP_DB_PASSWORD` | **yes** | `migrate` (sets it), `app` (`DATABASE_URL`) | Login password of `abig_app`, the website's role (no RLS bypass). At least 16 characters. |
| `AUTH_DB_PASSWORD` | **yes** | `migrate`, `app` (`AUTH_DATABASE_URL`) | Login password of `abig_auth`, the role that alone can read password hashes, two-step secrets and sessions. At least 16 characters. |
| `WORKER_DB_PASSWORD` | **yes** | `migrate`, `worker` | Login password of `abig_worker`, which can only call the outbox and housekeeping functions. At least 16 characters. |
| `APP_ENCRYPTION_KEY` | **yes** | `app` | 32 random bytes, base64: `openssl rand -base64 32`. Encrypts two-step secrets, people's ID numbers and full bank account numbers, and builds the duplicate-detection hash. **Losing or changing it** makes those unreadable and locks everyone's two-step setup. Set it before the first person is entered; keep a copy in the vault, apart from the backups. In production, a missing or wrong-length key is fatal (`src/lib/crypto.ts`). |
| `MAIL_ENCRYPTION_KEY` | **yes** | `app`, `worker` | A **different** 32 random bytes, base64. Encrypts the SMTP password saved under Administration > Email. Without it production refuses to save an SMTP password. If lost or changed, only that SMTP password has to be entered again. |
| `SMTP_URL` | optional | `app`, `worker` | Mail server, e.g. `smtps://user:password@smtp.example.com:465`. Used only while nothing is saved under Administration > Email. Without any mail settings, emails are printed to the worker's log instead of sent (`src/worker/mail.ts`). |
| `MAIL_FROM` | optional | `app`, `worker` | Sender, e.g. `ABIG PMS <no-reply@example.com>`. Default when unset: the branding's short label, `ABIG PMS <no-reply@localhost>` (`src/lib/mail-settings.ts`, §6.5). |

`ops/install-server.sh` generates all of them. By hand:

```bash
openssl rand -hex 24      # run four times: POSTGRES_PASSWORD, APP_DB_PASSWORD, AUTH_DB_PASSWORD, WORKER_DB_PASSWORD
openssl rand -base64 32   # APP_ENCRYPTION_KEY
openssl rand -base64 32   # MAIL_ENCRYPTION_KEY (a different value)
chmod 600 .env.production
```

The keys follow [`DEPLOYMENT-RUNBOOK.md`](DEPLOYMENT-RUNBOOK.md) §2 **[repo]**. For the passwords the runbook and `.env.production.example` say `openssl rand -base64 24`, which can produce `/` and break the connection URL (§5); `-hex 24` gives 48 URL-safe characters and is what the installer uses.
If `SMTP_URL` or `MAIL_FROM` contains `$`, `#` or spaces, put the value in single quotes (`SMTP_URL='smtps://…'`) so Compose takes it literally; the installer writes both that way.

Verify a key is the right length **[generic]**: `echo -n '<key>' | base64 -d | wc -c` must print `32`.

### 6.2 Variables set in `docker-compose.yml` or the `Dockerfile` (not in `.env.production`)

| Variable | Value | Effect |
|---|---|---|
| `NODE_ENV` | `production` (Dockerfile, both images) | Turns off the development sign-in shortcut (`abig_dev_user` cookie, `DEV_USER_ID`), uses the `__Host-abig_session` cookie, adds security headers (CSP, HSTS, …), makes missing encryption keys fatal. |
| `STORAGE_DIR` | `/data/storage` (`app`) | Where uploaded files are written. Default when unset: `./.storage`. |
| `PORT`, `HOSTNAME` | `3000`, `0.0.0.0` (Dockerfile) | Where the Next.js standalone server listens inside the container. |
| `NEXT_TELEMETRY_DISABLED` | `1` (Dockerfile) | Turns off Next.js telemetry. |

### 6.3 Variables used only by scripts

| Variable | Used by | Meaning |
|---|---|---|
| `MIGRATION_DATABASE_URL` | `ops/migrate.mjs`, `ops/bootstrap-admin.mjs`, `ops/backup.sh`, `ops/verify-files.mjs`, `npm run db:seed / db:demo / check:integrity` | Connection as the owner role (`postgres`). |
| `MIGRATION_LOCK_TIMEOUT` | `ops/migrate.mjs` | How long a migration waits for a locked table before giving up and applying nothing. Format `30s`, `500ms`, `2min`. Default `30s`. Not passed to the `migrate` container by `docker-compose.yml`, so the default always applies there. |
| `BACKUP_DIR`, `STORAGE_DIR`, `BACKUP_GPG_RECIPIENT`, `BACKUP_KEEP_DAYS`, `BACKUP_MANIFEST_KEY_FILE` | `ops/backup.sh` | See §16. |
| `ADMIN_DATABASE_URL`, `SETUP_GAPS_APPROVED`, `SETUP_GAPS_APPROVED_SHA256`, `DRILL_DB_PREFIX` | `ops/restore-drill.sh` | See §16.4. |

### 6.4 Development: `.env`

From `.env.example` **[repo]**:

| Variable | Example value | Meaning |
|---|---|---|
| `MIGRATION_DATABASE_URL` | `postgresql://postgres:CHANGE_ME@localhost:5432/abig` | Owner role, for migrations and seed. |
| `DATABASE_URL` | `postgresql://abig_app:app_pw_change_me_1@localhost:5432/abig` | Website role. |
| `AUTH_DATABASE_URL` | `postgresql://abig_auth:auth_pw_change_me_1@localhost:5432/abig` | Credentials role. |
| `WORKER_DATABASE_URL` | `postgresql://abig_worker:worker_pw_change_me_1@localhost:5432/abig` | Worker role. |
| `APP_DB_PASSWORD`, `AUTH_DB_PASSWORD`, `WORKER_DB_PASSWORD` | must match the URLs above | Set on the roles by `npm run migrate`. 16+ characters. |
| `STORAGE_DIR` | `./.storage` | Upload folder. |
| `APP_URL` | `http://localhost:3000` | Links in emails (worker). |
| `DEV_USER_ID` | `a0000000-0000-4000-8000-000000000002` | **Development only.** Signs you in as that seed user. Ignored when `NODE_ENV=production`. |
| `DEV_AUTO` | not in the example | Set to `off` to disable the `DEV_USER_ID` shortcut without deleting it (`src/lib/session.ts`). |

`APP_ENCRYPTION_KEY` and `MAIL_ENCRYPTION_KEY` may be left out in development: fixed development keys stand in.

Other env files present in the folder: `.env.test` / `.env.test.example` (tests only, written by `npm run testdb:init`) and `.env.preview` (written by `npm run preview:setup`). **None of them may be copied to a server.**

### 6.5 Branding (application name, organization, logo)

The application's name and the organization that runs it come from one place, `src/lib/branding.ts`, which reads these optional variables. Nothing
is stored in the database, and branding is **not** a company: the companies under Administration (legal names, the abbreviations in letter numbers,
the logos on letters and vouchers) are separate records and are not affected by it.

| Variable | Default (this deployment) | Where it shows |
|---|---|---|
| `BRAND_APP_NAME` | `Payment Management System` | Sign-in screen, sidebar, loading screen, browser title, emails |
| `BRAND_SHORT_NAME` | `PMS` | Phone header, email subjects, sender name default, authenticator app entry, PDF author |
| `BRAND_ORG_NAME` | `ABIG` | Logo text, browser title |
| `BRAND_ORG_ABBREVIATION` | `ABIG` while `BRAND_ORG_NAME` is unset; none otherwise | Used in place of the organization name where space is short |
| `BRAND_LOGO_FILE` | unset: `public/abig-logo.png` while `BRAND_ORG_NAME` is unset; no logo otherwise | Sign-in screen, sidebar, loading screen |

Blank values fall back to the defaults. A deployment that sets its own `BRAND_ORG_NAME` never shows ABIG's abbreviation or logo by accident: without
`BRAND_LOGO_FILE` the screens show the name only.

**To brand the system for another organization** (no source file is edited):

1. Put the logo (PNG, JPEG, WebP or SVG, at most 1 MB, drawn for a light background) on the server, e.g. `/opt/branding/logo.png`.
2. In `docker-compose.yml`, mount it read-only into the `app` service: under `app:` add `volumes: [storage:/data/storage, /opt/branding:/data/branding:ro]`.
3. Add to `.env.production` (single quotes if a value contains spaces or `$`):
   ```
   BRAND_APP_NAME='Payment Management System'
   BRAND_SHORT_NAME=PMS
   BRAND_ORG_NAME='Example Holding'
   BRAND_ORG_ABBREVIATION=EXH
   BRAND_LOGO_FILE=/data/branding/logo.png
   ```
4. Optionally set `MAIL_FROM` (e.g. `'EXH PMS <no-reply@example.com>'`) and, under Administration > Email, the sender name. Saved email settings win over the defaults.
5. `docker compose --env-file .env.production up -d` recreates `app` and `worker` with the new values. Check the sign-in page and Administration > System, which shows "Application".

The logo is served at `/branding/logo` from the same site, so the content security policy needs no change. In development, put the same variables
in `.env` (`BRAND_LOGO_FILE` is then a path on your PC). Existing authenticator app entries keep working after a rename: only the secret is checked.

### Two-step verification is optional

Two-step verification (an authenticator app code at sign-in) is **optional in every environment, production included**, and available to everyone under the account menu, **Two-step sign-in**. Nobody is sent to a setup screen. Whoever turns it on must enter a valid code at every sign-in; there is no setting that skips it. It is turned off only by the person (password and current code) or reset by a system administrator (Administration > People). The former `REQUIRE_MFA` variable no longer exists and is ignored if an old `.env.production` still sets it. Recommended: administrators and approvers turn it on.

---

## 7. PostgreSQL database setup

### 7.1 Version

**PostgreSQL 18 only**, in production, development and tests. The Compose volume is mounted at `/var/lib/postgresql` (the PostgreSQL 18 image layout), not `/var/lib/postgresql/data`.

A server that was running PostgreSQL 16 cannot simply switch images: back up with `ops/backup.sh`, stop the stack, create a new empty volume, start `db` on 18, restore the dump (§17), then start the rest ([`OPERATIONS.md`](OPERATIONS.md) "Upgrading").

### 7.2 Database and roles

| Name | Kind | Created by | Purpose |
|---|---|---|---|
| `abig` | database | `POSTGRES_DB` (Compose) / `createdb` (development) | The application database. The name `abig` is fixed in `docker-compose.yml`. |
| `postgres` | superuser | the PostgreSQL image | Owner role. Runs migrations, backups, admin bootstrap. Never used by the website. |
| `abig_app` | login role, `NOBYPASSRLS` | migration `20261012000000_foundation`; password set by `ops/migrate.mjs` | The website. Row-level security applies. |
| `abig_auth` | login role, `NOBYPASSRLS` | migration `20261020000000_production` | Sign-in, sessions, two-step secrets. |
| `abig_worker` | login role, `NOBYPASSRLS` | migration `20261014000000_workflow` | Background worker. |

The roles are created `NOLOGIN` by the migrations; `ops/migrate.mjs` runs `ALTER ROLE … LOGIN PASSWORD …` for each role whose `*_DB_PASSWORD` variable is set (safe to repeat). Roles belong to the PostgreSQL server, not to a database: a dump does not contain them (important for restores, §17).

### 7.3 Network exposure

In Compose the `db` service publishes **no port**. Only `migrate`, `app` and `worker` on the Compose network can reach it at `db:5432`. Keep it that way; see §16.2 for how host-side tools reach it during maintenance.

---

## 8. Database initialization and migrations

### 8.1 How migrations work

`ops/migrate.mjs` **[repo]**:

- applies the folders in `prisma/migrations/` in name order, **once each**, recording each in the table `schema_migrations` (name, SHA-256 checksum, time);
- each migration and its record are **one transaction**: applied whole or not at all;
- the five Phase 2 destination migrations (`20261125000000` … `20261125000400`) are applied together in **one** transaction, behind a release gate (DM13) that refuses to apply anything while unverified or rejected payment details would become current;
- **refuses to run if an applied migration file was edited** (`STOP: <name> was changed after it was applied`);
- has **no down migrations**. Going back means restoring a backup (§17);
- accepts only no option, `--status` or `--baseline`.

| Command | What it does |
|---|---|
| `node ops/migrate.mjs` | Apply what is pending, then set role passwords. |
| `node ops/migrate.mjs --status` | List every migration as `applied` or `pending`. Changes nothing (it does create `schema_migrations` if missing). |
| `node ops/migrate.mjs --baseline` | Mark every migration as applied **without running it**. Only for a restored database that is fully built but has no `schema_migrations` table; refused otherwise. |

### 8.2 First initialization (production)

```bash
docker compose --env-file .env.production up -d db                                      # [repo] start PostgreSQL only
docker compose --env-file .env.production ps                                            # [generic] wait until db shows "healthy"
docker compose --env-file .env.production run --rm migrate                              # [repo] apply every migration
docker compose --env-file .env.production run --rm migrate node ops/migrate.mjs --status # [repo] confirm
```

**Expected result:** the first run ends with `login enabled for abig_app`, `login enabled for abig_auth`, `login enabled for abig_worker` and `Database is up to date.` The `--status` run shows every line as `applied` (57 migrations at the time of writing, the last one `20261129000000_request_bank_accounts`).

If it fails, see §18.3.

### 8.3 What is **not** loaded in production

- `prisma/seed.sql` and `prisma/demo.sql` are development/test data (fake companies and `@abig.test` users). Compose never runs them and the tools image does not contain them. **Never load them in production.**
- Reference data that the application needs (roles `ACCOUNTANT`, `FINANCE_MANAGER`, `OWNER`, the permission list, letter wording) is inserted by the migrations themselves. Nothing else needs to be loaded.

### 8.4 Integrity checks after initialization or migration

```bash
psql "$MIGRATION_DATABASE_URL" -At -F'|' -f ops/verify-integrity.sql    # [repo] same as npm run check:integrity
```

Every printed row with a count above zero needs investigating; all zeros is healthy. This needs `psql` 18 on the host and a route to the database (§16.2). Other read-only SQL checks in `ops/`: `setup-gaps.sql`, `destination-preflight.sql`, `destination-review.sql`, `clean-start-check.sql` (see `OPERATIONS.md` and `RECOVERY.md` for when each is used).

---

## 9. Initial administrator setup

There is no default administrator and no default password. Create the first system administrator once, after the first migration:

```bash
docker compose --env-file .env.production run --rm migrate node ops/bootstrap-admin.mjs you@yourcompany.com "Your Name"   # [repo]
```

`ops/install-server.sh` does this for you (step 6), and `ops/setup-dev.mjs` offers it on an empty development database without demo data. In development by hand:

```bash
node --env-file=.env ops/bootstrap-admin.mjs you@yourcompany.com "Your Name"   # [repo] reads .env itself
npm run bootstrap:admin -- you@yourcompany.com "Your Name"                     # [repo] the same, after exporting .env (§3.4)
```

**What it does:** inserts a user with `is_system_admin = true`, a random temporary password (format `xxxx-xxxx-xxxx-xxxx`) hashed with scrypt, and `must_change_password = true`.

**Expected result:**

```
Administrator created.
  email:    you@yourcompany.com
  password: <temporary password>   (temporary; shown only now)
```

The password is shown **only once**. If the email already exists the script prints `That email already exists.` and changes nothing.

**Then, in a browser:**

1. Open `https://<APP_DOMAIN>` and sign in with the temporary password.
2. Choose a new password (12+ characters).
3. Optional, recommended: set up two-step verification (account menu, **Two-step sign-in**).
4. In Administration: add the companies, add people, give roles. Then, as the right people, enter suppliers, bank accounts and the first balances ([`OPERATIONS.md`](OPERATIONS.md) "First deployment" 4–5).
5. For bank transfer letters: set each issuing company's abbreviation under `/letters`; Finance Managers upload letterheads and prepare drafts ([`TRANSFER-LETTERS.md`](TRANSFER-LETTERS.md)).
6. If you do not use `SMTP_URL`, configure the mail server under Administration > Email and send a test email.

**Keep at least three system administrators** and let only one at a time change administrator rights. Two administrators removing each other's rights at the same moment could leave none ([`OPERATIONS.md`](OPERATIONS.md) "Before you call it live" 6).

---

## 10. Production configuration

Checklist from [`DEPLOYMENT-RUNBOOK.md`](DEPLOYMENT-RUNBOOK.md) §2 and §7, with how to verify each item.

| Item | How to check |
|---|---|
| `APP_DOMAIN` is the real name and DNS points at the server | `dig +short <APP_DOMAIN>` **[generic]** returns the server's address |
| Every secret is new, long, random, stored in the vault, and not reused from development or tests | review `.env.production` against the vault |
| `.env.production` is mode 600 (owned by root when the installer ran with `sudo`, then run the `docker compose` commands with `sudo` too) | `ls -l .env.production` shows `-rw-------` |
| `APP_ENCRYPTION_KEY` and `MAIL_ENCRYPTION_KEY` are 32 bytes base64 and different | §6.1 |
| Branding shows the intended name and logo (default: ABIG, Payment Management System) | sign-in page; Administration > System, "Application" (§6.5) |
| `NODE_ENV=production` in both images | set in the `Dockerfile` |
| No seed, demo users or demo passwords | `SELECT count(*) FROM users WHERE email LIKE '%@abig.test'` **[generic]** returns 0 |
| `.env`, `.env.preview`, `.env.test` are not on the server | `ls -a` in the application folder (`/opt/abig-finance`) |
| The database port is not published | `docker compose --env-file .env.production ps` shows ports only for `proxy` |
| Mail works | Administration > Email > test email |
| Health endpoint answers | `curl -fsS https://<APP_DOMAIN>/api/health` → `{"status":"ok"}` |

### What production mode changes (from the code)

- Security headers on every response (`next.config.ts`): `Content-Security-Policy`, `Strict-Transport-Security: max-age=63072000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `Permissions-Policy`, `Cache-Control: private, no-store`.
- Session cookie `__Host-abig_session` (requires HTTPS).
- Sessions last 8 hours and end after 30 idle minutes; 5 wrong passwords lock an account for 15 minutes (`src/lib/auth.ts`).
- Uploads: server actions accept up to 12 MB (`next.config.ts`), Caddy accepts request bodies up to 15 MB (`Caddyfile`), attachments are limited to 10 MB and must really be PDF, PNG or JPEG (`src/lib/attachments.ts`), logos to 1 MB.

---

## 11. Ubuntu Server deployment

The application is not tied to a Linux distribution; `ops/install-server.sh` is written for Ubuntu Server LTS. The steps below combine the repository's procedure with standard Ubuntu steps, clearly marked.

### 11.1 Prepare the server [generic]

1. Install a supported Ubuntu Server LTS release and apply updates:
   ```bash
   sudo apt update && sudo apt upgrade -y
   ```
2. Create a non-root user for deployment, allow SSH **with keys only**, and disable password login (OPERATIONS.md: "restrict SSH to keys").
3. Firewall: allow only SSH, HTTP and HTTPS.
   ```bash
   sudo ufw allow OpenSSH
   sudo ufw allow 80/tcp
   sudo ufw allow 443/tcp
   sudo ufw enable
   ```
   Note: ports published by Docker bypass `ufw` rules. That is acceptable here because only the `proxy` publishes ports (80 and 443), but it means the hosting provider's firewall is what decides whether 80 and 443 are reachable: open them there too, as OPERATIONS.md recommends.
4. **Docker and the Compose plugin.** The installer offers to install Ubuntu's `docker.io` and `docker-compose-v2` packages. If you prefer Docker's own packages, install them first from https://docs.docker.com/engine/install/ubuntu/ and the installer uses them. Membership of the `docker` group is equivalent to root; using `sudo` is simpler.
5. Make sure nothing else listens on ports 80 and 443 (for example a default Apache or nginx): `sudo ss -ltnp | grep -E ':(80|443) '` **[generic]** must print nothing.
6. Point the DNS name at the server and wait until `dig +short <APP_DOMAIN>` returns the server's public address. (The installer works without it, but HTTPS starts only once it is right.)
7. Optional, only for the full backup tooling of §16: the **PostgreSQL 18 client tools** from the PostgreSQL project's APT repository (https://www.postgresql.org/download/linux/ubuntu/; Ubuntu's own archive may carry another major version), and `gnupg`. Check with `psql --version` and `pg_dump --version` (must say 18.x).

### 11.2 Put the application on the server

```bash
git clone <your repository URL> /opt/abig-finance      # [generic] the app repository; /opt is an example. Keep the folder name: it names the volumes
cd /opt/abig-finance
git checkout <release branch or tag>                              # [generic] the repository does not define release tags [gap]
```

`OPERATIONS.md` also allows unzipping a release instead of `git pull`.

### 11.3 Install with the script (recommended)

```bash
sudo bash ops/install-server.sh       # [repo] see the Quick start for what it asks and does
```

What it does, and the matching manual step:

| Installer step | Manual equivalent | Stops when |
|---|---|---|
| 1 Checking the server | §11.1 step 4 | not Linux, Docker unreachable, packages refused or failing to install |
| 2 Configuration | §11.4 (configure) | a required value is missing, a key is not 32 bytes or both keys are equal, a password is shorter than 16 characters or contains a URL character, `.env.production` is missing while a database volume exists |
| 3 Building the images | `docker compose … build` | the build fails (`Killed` = too little memory) |
| 4 Starting the database | `up -d db`, wait for healthy | the database does not answer within 2 minutes |
| 5 Migrations | `run --rm migrate` | the database already has people and migrations are pending (an update, §15), or a migration fails |
| 6 First system administrator | `bootstrap-admin.mjs` | only creates one when no active administrator exists |
| 7 Website, worker, HTTPS | `up -d app worker proxy`, health checks | the website is not healthy within 3 minutes. DNS or certificate problems are warnings only: Caddy keeps retrying by itself |

Its messages name the log to read (`docker compose --env-file .env.production logs <service>`). After a fix, run it again; it continues where it stopped.

### 11.4 Install by hand (alternative)

Configure:

```bash
cp .env.production.example .env.production       # [repo]
nano .env.production                              # [generic] fill in every value (§6.1)
chmod 600 .env.production                         # [repo]
```

Store `APP_ENCRYPTION_KEY`, `MAIL_ENCRYPTION_KEY` and the four passwords in the password vault **now**.

Build, migrate, create the administrator, start:

```bash
docker compose --env-file .env.production build                       # [repo] builds the app and tools images (several minutes)
docker compose --env-file .env.production up -d db                    # [repo] starts PostgreSQL
docker compose --env-file .env.production ps                          # [generic] wait for db "healthy"
docker compose --env-file .env.production run --rm migrate            # [repo] "Database is up to date."
docker compose --env-file .env.production run --rm migrate node ops/migrate.mjs --status
docker compose --env-file .env.production run --rm migrate node ops/bootstrap-admin.mjs you@company.com "Your Name"
docker compose --env-file .env.production up -d app worker proxy      # [repo] starts the site behind HTTPS
```

### 11.5 Verify

```bash
docker compose --env-file .env.production ps                    # [generic] db, app, worker, proxy "running"; app "healthy" after about 30 s
curl -fsS https://<APP_DOMAIN>/api/health                       # [repo] {"status":"ok"}
docker compose --env-file .env.production logs worker --tail 20 # [generic] a JSON line with "msg":"worker started"
docker compose --env-file .env.production logs proxy --tail 50  # [generic] no certificate errors
```

Then sign in as the administrator (§9).

### 11.6 Schedule backups

See §16.3. Set the nightly cron job and do one restore drill **before** go-live.

### 11.7 Make the stack start after a reboot

`db`, `app`, `worker` and `proxy` have `restart: unless-stopped`, so they come back when the Docker service starts, as long as they were running before the reboot. Docker itself must start at boot: the installer enables it; by hand **[generic]**: `sudo systemctl enable docker`. No separate systemd unit for the stack is needed. Check once with a planned reboot and `docker compose --env-file .env.production ps`.

---

## 12. Reverse proxy and HTTPS

### 12.1 Caddy (included)

`Caddyfile` **[repo]**:

```
{$APP_DOMAIN} {
	encode zstd gzip
	request_body { max_size 15MB }
	reverse_proxy app:3000 {
		header_up X-Forwarded-For {remote_host}
	}
}
```

- **Automatic HTTPS.** Caddy obtains and renews a certificate for `APP_DOMAIN` itself. This needs the DNS record in place and ports 80 and 443 reachable from the internet. Certificates are kept in the `caddydata` volume; do not delete it (repeated new requests can hit the certificate authority's rate limits).
- **Compression** with zstd or gzip.
- **Upload limit** of 15 MB per request.
- **`X-Forwarded-For`** is set to the real client address. The app uses it for the sign-in log, and trusts it. **Never publish the app container directly**: anyone could then fake their address in the log.
- HSTS and the other security headers come from the application (§10), not from Caddy.

Verify **[generic]**:

```bash
curl -sI https://<APP_DOMAIN>/api/health     # HTTP/2 200 and a strict-transport-security header
curl -sI http://<APP_DOMAIN>/                # a redirect to https://
```

### 12.2 Other reverse proxies

The repository provides **no** configuration for nginx, Apache, Traefik or a cloud load balancer. **[gap]** If you must use one instead of Caddy, it has to: terminate HTTPS, forward to the `app` container's port 3000 on a private network, **overwrite** (not append to) `X-Forwarded-For` with the client address, allow request bodies of at least 12 MB, and keep the app container unreachable from anywhere else. This would also need changes to `docker-compose.yml`, which are outside this manual.

---

## 13. File storage and permissions

### 13.1 What is stored

`src/lib/storage.ts` writes files to the folder `STORAGE_DIR` (`/data/storage` in the `app` container, backed by the `storage` volume). Each file is named by a random 64-character hexadecimal key; the database records the key, size and SHA-256 of:

- request attachments (`attachments`),
- company logos (`company_logos`),
- generated bank transfer letter PDFs (`transfer_letters`),
- letterhead images (`letter_assets`).

Files are **never served by a public URL**: every download goes through an authorized route (`src/app/api/attachments`, and the letter and logo routes). The storage comment mentions swapping in S3-compatible storage for production, but **only the local-disk driver exists**. **[gap]**

### 13.2 Permissions

- The `app` image creates `/data/storage` owned by the unprivileged user `abig` and runs as `abig`. Files are readable only through the app.
- `ops/backup.sh` runs with `umask 077`, so backup files are readable only by the user who runs it.
- Keep `.env.production` at mode 600, and the manifest key file (`BACKUP_MANIFEST_KEY_FILE`) readable only by the backup user.

### 13.3 Where the volume is on the host

```bash
docker volume inspect abig-finance_storage --format '{{ .Mountpoint }}'    # [generic] usually /var/lib/docker/volumes/abig-finance_storage/_data
```

Reading that folder requires root. `ops/backup.sh` needs it as `STORAGE_DIR` (§16.3). The `abig` user's numeric UID in the container is assigned at image build time (`adduser -S`) and is not fixed in the repository **[gap]**; check it with `docker compose --env-file .env.production exec app id` **[generic]** if you ever need to restore files with the right owner (§17.4).

### 13.4 Checking files against the database

```bash
MIGRATION_DATABASE_URL=... STORAGE_DIR=<storage folder> node ops/verify-files.mjs     # [repo]
```

Read-only. Exit 0: every file the database names is present with the recorded size and checksum. Exit 1: missing or different files are listed by record id. Run it after any restore.

---

## 14. Starting, stopping and restarting services

Run all commands in the application folder (`/opt/abig-finance` in §11.2) with the env file. **[generic]** Docker Compose commands, service names from `docker-compose.yml`. If `.env.production` belongs to root (the installer ran with `sudo`), put `sudo` in front of each command.

| Task | Command |
|---|---|
| Start everything | `docker compose --env-file .env.production up -d` |
| Start one service | `docker compose --env-file .env.production up -d app` |
| Status | `docker compose --env-file .env.production ps` |
| Stop the website and worker (maintenance, before migrations or backups) | `docker compose --env-file .env.production stop app worker` **[repo]** |
| Stop everything (containers kept) | `docker compose --env-file .env.production stop` |
| Restart a service | `docker compose --env-file .env.production restart app` |
| Remove containers (volumes kept) | `docker compose --env-file .env.production down` |
| Logs | `docker compose --env-file .env.production logs app worker proxy` **[repo]**; add `-f` to follow, `--tail 100` to limit |

> **Never run `docker compose down -v`.** `-v` deletes the named volumes: the database, every uploaded file and the certificates.

Notes:

- `up -d` also runs `migrate` first (because `app` and `worker` wait for it to complete successfully). On an already migrated database it prints `Database is up to date.` and exits.
- After changing `.env.production`, recreate the affected containers with `docker compose --env-file .env.production up -d` (a plain `restart` keeps the old environment).
- **Health:** the `app` container has a health check (`/api/health`, every 30 s). The **worker has none** **[gap]**: watch its JSON log for `"msg":"tick failed"` and the `notification_outbox` table for rows with `dead_at` set.

---

## 15. Updating the application safely

From [`OPERATIONS.md`](OPERATIONS.md) "Upgrading" and "Releasing", [`DEPLOYMENT-RUNBOOK.md`](DEPLOYMENT-RUNBOOK.md) §4 and [`RECOVERY.md`](RECOVERY.md).

Migrations are **forward-only**. The previous version of the application must not run on the new schema, and the new one must not run on the old. Plan a short downtime.

### 15.1 Before the window

1. Read the release notes: which migrations are pending, and any release-specific pre-checks (for example `ops/destination-preflight.sql` for Phase 2: no `STOP` row may remain).
2. On the live database, read-only: run `ops/verify-integrity.sql` (§8.4) and **keep the output**; every later check is compared with it.
3. Build and test the release candidate on an isolated machine ([`DEPLOYMENT-RUNBOOK.md`](DEPLOYMENT-RUNBOOK.md) §1): `npm ci`, `npm test`, `npx tsc --noEmit -p .`, `npm run build:isolated`, `npm run test:e2e`.

### 15.2 The update

```bash
cd /opt/abig-finance                                                         # the application folder, wherever you installed it
# 0. if you also keep the container copy of §16.2, take it now (it reads the files through the running app)
docker compose --env-file .env.production stop app worker                    # [repo] 1. stop writers
# 2. back up and PROVE the backup (§16.3 and §16.4). Do not go on without it.
git pull                                                                     # [repo] 3. get the new version (or unzip it)
docker compose --env-file .env.production build                              # [repo] 4. build the new images
docker compose --env-file .env.production run --rm migrate node ops/migrate.mjs --status   # [repo] 5. pending list must be exactly what the release names
docker compose --env-file .env.production run --rm migrate                   # [repo] 6. apply; "Database is up to date."
docker compose --env-file .env.production run --rm migrate node ops/migrate.mjs --status   # [repo] 7. nothing pending
# 8. integrity check (§8.4), compare with the output kept in 15.1
docker compose --env-file .env.production up -d app worker                   # [repo] 9. start the new version
curl -fsS https://<APP_DOMAIN>/api/health                                    # [repo] 10. {"status":"ok"}
```

Then sign in and open Administration, Companies, one request page and `/letters`.

> Do **not** use `docker compose up -d --build` as the update step while the old containers are running: it migrates while the old app may still answer requests ([`OPERATIONS.md`](OPERATIONS.md): "use `docker compose stop app worker` first").
> Do not use `ops/install-server.sh` for updates either: on a database with people and pending migrations it refuses, on purpose.

### 15.3 If something fails

- A failed migration changes nothing of itself (one transaction each; the Phase 2 group is all or nothing). Keep the site stopped, read the message, remove the cause, run `migrate` again. Never edit an applied migration or the `schema_migrations` table ([`RECOVERY.md`](RECOVERY.md) §3–§4).
- There is no down-migration. Going back means restoring the verified backup into a **new** database (§17) and starting the previous application version.
- A defect found after go-live is fixed forward with a new migration.

---

## 16. Backups

### 16.1 What a backup contains

`ops/backup.sh` **[repo]** writes into `BACKUP_DIR`, per run (stamp `YYYYMMDDTHHMMSSZ`, UTC):

| File | Content |
|---|---|
| `abig-db-<stamp>.dump` (or `.dump.gpg`) | `pg_dump --format=custom --no-owner`, taken from one consistent snapshot |
| `abig-files-<stamp>.tar.gz` (or `.tar.gz.gpg`) | The whole `STORAGE_DIR` |
| `abig-manifest-<stamp>.txt` | Row counts and checksums of every table, safeguards, sequences, every file with size and SHA-256, integrity check results |
| `abig-manifest-<stamp>.txt.sig` | HMAC-SHA256 signature of the manifest (only with `BACKUP_MANIFEST_KEY_FILE`) |
| `SHA256SUMS-<stamp>` | Checksums of all of the above |

It deletes `abig-*` and `SHA256SUMS-*` files older than `BACKUP_KEEP_DAYS` (default 30) and ends with an error if any step fails. It needs `bash` 4, `psql` and `pg_dump` 18, `tar`, `sha256sum`, and `openssl` (signature) / `gpg` (encryption) when used.

| Variable | Required | Meaning |
|---|---|---|
| `MIGRATION_DATABASE_URL` | yes | Owner-role connection to the live database |
| `BACKUP_DIR` | yes | Where backups are written, e.g. `/var/backups/abig` |
| `STORAGE_DIR` | strongly recommended | The uploaded-files folder (§13.3). Without it the archive is skipped (`archive|none`) |
| `BACKUP_GPG_RECIPIENT` | recommended | GPG key id: encrypts the dump and the files archive |
| `BACKUP_MANIFEST_KEY_FILE` | recommended | A file with a secret, kept apart from the backups, that signs the manifest |
| `BACKUP_KEEP_DAYS` | optional | Retention, default 30 |

**Not in a backup:** `.env.production`, `APP_ENCRYPTION_KEY`, `MAIL_ENCRYPTION_KEY`, the manifest key, the GPG private key, the Caddy certificates. Keep the keys in the vault: **a database backup without `APP_ENCRYPTION_KEY` cannot decrypt ID numbers, account numbers or two-step secrets.**

### 16.2 Reaching the database from the host **[gap]**

`ops/backup.sh`, `ops/restore-drill.sh`, `ops/verify-files.mjs` and the SQL checks run on the host and need a `MIGRATION_DATABASE_URL` that reaches PostgreSQL. In the Compose deployment the `db` service publishes **no port**, and the `tools` image has no `psql`. The repository does not say how the host-side tools reach the database. Options, none of them tested here:

- **A local-only port, for maintenance.** An operator-created `docker-compose.override.yml` (not part of the repository) that publishes the database on the loopback interface only:
  ```yaml
  # [generic] NOT in the repository. Loopback only: never "5432:5432".
  services:
    db:
      ports: ["127.0.0.1:5432:5432"]
  ```
  Compose reads `docker-compose.override.yml` automatically. Then `MIGRATION_DATABASE_URL=postgresql://postgres:<POSTGRES_PASSWORD>@127.0.0.1:5432/abig`. This keeps the database off the network while letting the host's PostgreSQL 18 tools connect. It does change the deployed configuration, so it needs the system owner's decision.
- **A copy through the containers, with nothing installed on the host** (no manifest, no signature, no automatic check, so **not** the verified backup that §15 and §19 ask for; use it as a stop-gap, or as the extra copy before an update):
  ```bash
  # [generic] not tested here. Run in the application folder; the files go to /var/backups/abig, readable by root only.
  sudo install -d -m 700 /var/backups/abig
  S=$(date -u +%Y%m%dT%H%M%SZ)
  sudo docker compose --env-file .env.production exec -T db pg_dump -U postgres --format=custom --no-owner abig | sudo tee /var/backups/abig/abig-db-$S.dump >/dev/null
  sudo docker compose --env-file .env.production exec -T app tar -C /data/storage -czf - . | sudo tee /var/backups/abig/abig-files-$S.tar.gz >/dev/null
  sudo docker compose --env-file .env.production exec -T db pg_restore --list < /var/backups/abig/abig-db-$S.dump > /dev/null && echo "dump readable"
  ```
  `pg_dump` runs inside the `db` container (always version 18) and the files are read inside the `app` container, so `db` and `app` must be running. For a copy in which nothing changes meanwhile (before an update), do it with nobody signed in and the worker stopped (`… stop worker` first, `… up -d worker` afterwards). The dump is one consistent snapshot by itself; the files archive is taken a moment later.

Decide and document the method before go-live.

### 16.3 Nightly backup

From [`OPERATIONS.md`](OPERATIONS.md) "Backups" **[repo]**, as the owner of the backup folder (root if `STORAGE_DIR` is the Docker volume folder):

```bash
sudo mkdir -p /var/backups/abig /etc/abig                       # [generic]
openssl rand -base64 32 | sudo tee /etc/abig/manifest.key >/dev/null && sudo chmod 600 /etc/abig/manifest.key   # [generic] keep a copy in the vault
```

Cron line (`sudo crontab -e`):

```cron
0 2 * * * MIGRATION_DATABASE_URL=... BACKUP_DIR=/var/backups/abig STORAGE_DIR=/var/lib/docker/volumes/abig-finance_storage/_data BACKUP_GPG_RECIPIENT=<key id> BACKUP_MANIFEST_KEY_FILE=/etc/abig/manifest.key /opt/abig-finance/ops/backup.sh
```

Adjust the paths to your installation and the volume mount point (§13.3).

**Expected result:** `Backup written: <stamp>` followed by the list of files. Watch the exit code and the warnings:

- `WARNING: N uploaded file(s) that records name are missing or different.`
- `WARNING: N integrity check(s) are above zero. The backup is complete, but look into them now.`
- `Note: N company setup gap(s) in the database.` (see [`RECOVERY.md`](RECOVERY.md) §7)

**Copy `BACKUP_DIR` to a second location** every day. A backup that lives only on the same disk is not a backup. The repository does not include the off-server copy job. **[gap]**

### 16.4 Restore drill (monthly, and before go-live)

```bash
ADMIN_DATABASE_URL=postgresql://postgres:<pw>@<host>:5432/postgres \
BACKUP_DIR=/var/backups/abig \
BACKUP_MANIFEST_KEY_FILE=/etc/abig/manifest.key \
  ops/restore-drill.sh                                          # [repo]
```

- If the newest backup is encrypted, decrypt the `.dump.gpg` and `.tar.gz.gpg` into `BACKUP_DIR` first (on a machine that has the private key) **[generic]**: `gpg -o abig-db-<stamp>.dump -d abig-db-<stamp>.dump.gpg`.
- The drill verifies checksums, manifest and signature, restores into a scratch database `abig_restore_drill_…` and a scratch folder, compares every table, safeguard, sequence and file with the manifest, runs the integrity checks, and drops the scratch database.
- The server must already have the roles `abig_app`, `abig_auth`, `abig_worker` (run the migrator once on an empty database of that server first).
- If companies have approved setup gaps, add `SETUP_GAPS_APPROVED=<file>` and `SETUP_GAPS_APPROVED_SHA256=<checksum>` ([`RECOVERY.md`](RECOVERY.md) §7).

**Exit codes:** `0` passed · `2` not called correctly · `3` backup cannot be verified · `4` does not restore · `5` restored data differs · `6` an integrity check is above zero · `7` setup gaps or missing files are not exactly those approved.

---

## 17. Restoration

From [`RECOVERY.md`](RECOVERY.md) §5–§6 and [`OPERATIONS.md`](OPERATIONS.md). **Restoring loses everything recorded since the backup** (payments, balance checks, approvals, activations). When records would be lost, the decision belongs to the named system owner with Finance, in writing.

### 17.1 Principles

- Stop the website and the worker first.
- **Never restore over the current database.** Keep it (rename it); it is the only record of what happened since the backup.
- Unpack files into a **new** folder and keep the old one.
- Roles are not in the dump: on a new server, run the migrator once on an empty database first so the three roles exist.

### 17.2 Verify the backup again

```bash
cd /var/backups/abig
sha256sum -c SHA256SUMS-<stamp>        # [generic] every listed file present must say OK
```

Decrypt the dump and files archive if they are encrypted (§16.4).

### 17.3 Restore the database (Compose)

The database name `abig` is fixed in `docker-compose.yml`, so the repository's instruction to "point Compose at" a new database means renaming databases. **[gap]** The steps below follow [`RECOVERY.md`](RECOVERY.md) with standard PostgreSQL commands **[generic]**; rehearse them before you need them.

```bash
docker compose --env-file .env.production stop app worker                                         # [repo]
docker compose --env-file .env.production exec db createdb -U postgres abig_restored
docker compose --env-file .env.production exec -T db pg_restore -U postgres --no-owner --exit-on-error --dbname=abig_restored < abig-db-<stamp>.dump
```

Check before switching: row counts of `payment_requests`, `bank_balance_history`, `reconciliation_lines`, `audit_events` match the numbers noted at backup time, and the integrity checks match (§8.4, run against `abig_restored`).

Then keep the current database under another name and put the restored one in its place (no session may be connected to either):

```bash
docker compose --env-file .env.production exec db psql -U postgres -d postgres \
  -c "ALTER DATABASE abig RENAME TO abig_before_restore_<date>" \
  -c "ALTER DATABASE abig_restored RENAME TO abig"
```

If the dump has **no** `schema_migrations` table (an old dump), run `node ops/migrate.mjs --baseline` against it; otherwise do not ([`OPERATIONS.md`](OPERATIONS.md)). Then:

```bash
docker compose --env-file .env.production run --rm migrate node ops/migrate.mjs --status    # [repo] shows what the restored version has
```

Decide whether to migrate forward again (only together with the matching application version).

### 17.4 Restore the uploaded files

The repository does not give a Compose-specific procedure for replacing the `storage` volume's contents. **[gap]** The intent ([`RECOVERY.md`](RECOVERY.md) §5) is: keep the current files, unpack the backup archive into an empty folder, and make that the storage folder. With the app stopped, one way **[generic]**:

```bash
VOL=$(docker volume inspect abig-finance_storage --format '{{ .Mountpoint }}')
sudo tar -C "$VOL" -czf /var/backups/abig/storage-before-restore-<date>.tar.gz .    # keep the current files
sudo find "$VOL" -mindepth 1 -delete                                                 # empty the volume (after the copy above is verified)
sudo tar -C "$VOL" -xzf /var/backups/abig/abig-files-<stamp>.tar.gz                  # unpack the backup
sudo chown -R <abig uid>:<abig gid> "$VOL"                                           # owner as reported by: docker compose ... exec app id
```

Alternative for the unpack step that needs no UID: unpack inside a one-off `app` container, which runs as `abig` and so creates the files with the right owner **[generic]**, not tested here:

```bash
docker compose --env-file .env.production run --rm --no-deps -T app tar -C /data/storage -xzf - < /var/backups/abig/abig-files-<stamp>.tar.gz
```

### 17.5 After the restore, before anyone signs in

1. `node ops/verify-files.mjs` with `MIGRATION_DATABASE_URL` and `STORAGE_DIR` (§13.4).
2. Integrity checks equal the output kept at backup time.
3. Company statuses, activation history and financial records are those of the backup. Compare every account with the bank; anything paid after the backup must be entered again.
4. `docker compose --env-file .env.production up -d app worker`, health check, sign in as an administrator.
5. Record who decided, when, which backup, and what was lost.

---

## 18. Troubleshooting

### 18.0 Installer messages (`ops/install-server.sh`)

Every stop begins with `INSTALL STOPPED:`. Fix the cause and run the installer again; it continues where it stopped.

| Message | Fix |
|---|---|
| `this installer is for a Linux server` | On a developer PC use `node ops/setup-dev.mjs`. |
| `no terminal to ask questions in` | Run it in an SSH terminal, or pass every answer in the environment with `--yes` (see `--help`). |
| `cannot talk to Docker` | Run it with `sudo`; check `sudo systemctl status docker`. |
| `the Docker Compose plugin is missing` | `sudo apt-get install docker-compose-v2` (Ubuntu's Docker) or `docker-compose-plugin` (Docker's own packages). |
| `.env.production is missing, but this server already has a PMS database` | Put the vault copy of `.env.production` back. Only if the database is truly disposable (never in production) may its volume be removed by hand. |
| `… is not 32 bytes, base64` / `must be different` / `contains a character that breaks the database connection URL` | Correct that value in `.env.production` (§6.1). Never change `APP_ENCRYPTION_KEY` on a database with data. |
| `the build failed` … `Killed` | Too little memory: add swap (about 2 GB), run again. |
| `password authentication failed for user "postgres"` | `POSTGRES_PASSWORD` differs from the one the database volume was created with; restore the original file. |
| `this database already has N people and M new migration(s)` | That is an update: follow §15. |
| `the website did not become healthy` | `docker compose --env-file .env.production logs app`; usually a configuration value. |
| Warning `https://… does not answer yet` | DNS or ports 80/443 (provider firewall); Caddy retries by itself, nothing to re-run. |

### 18.1 Configuration

| Symptom | Likely cause | Fix |
|---|---|---|
| `WARN The "POSTGRES_PASSWORD" variable is not set. Defaulting to a blank string.` | `--env-file .env.production` was not passed | Repeat the command with `--env-file .env.production` |
| `db` never becomes healthy; log says the superuser password is not specified | `POSTGRES_PASSWORD` empty | Fill it in; if the volume was already initialised with another password, the old one stays in force (the image applies `POSTGRES_PASSWORD` only on first start) |
| `password authentication failed for user "abig_app"` (or `abig_auth`, `abig_worker`) | The role password in the database differs from `.env.production` | Run `docker compose --env-file .env.production run --rm migrate` again; it re-applies the passwords |
| `APP_DB_PASSWORD must be at least 16 characters.` | Short password | Use a longer value (§6.1) |
| Connection errors such as `invalid URL` or wrong host | A password contains `/`, `@`, `:` or `#` | Regenerate it without those characters (§5) |
| `APP_ENCRYPTION_KEY is required in production` / `must be 32 bytes, base64 encoded` | Key missing or wrong length | `openssl rand -base64 32`; verify with §6.1. Never change the key on a database that already has data |
| Administration > Email: "MAIL_ENCRYPTION_KEY is not set on this server…" | Key missing in the `app` container | Set it in `.env.production` and recreate `app` and `worker` |
| `.env` values used in a production build | `npm run build` on a machine with `.env` | Build only with the Dockerfile; use `npm run build:isolated` for local checks |

### 18.2 HTTPS and network

| Symptom | Likely cause | Fix |
|---|---|---|
| Browser certificate error; Caddy log shows ACME/challenge failures | DNS does not point at the server, or ports 80/443 are blocked | Fix DNS; open 80 and 443 in `ufw` and the provider firewall; `docker compose ... restart proxy` |
| `502 Bad Gateway` from Caddy | `app` not running or still starting | `docker compose ... ps`, `docker compose ... logs app` |
| `413` on upload | Body above 15 MB (Caddy) or 12 MB (server actions) | Attachments must be ≤ 10 MB anyway |
| Sign-in loops back to the login page | Site opened over plain HTTP; the `__Host-` cookie needs HTTPS | Always use `https://<APP_DOMAIN>` |

### 18.3 Migrations

| Message | Meaning | Fix |
|---|---|---|
| `Set MIGRATION_DATABASE_URL (the owner role).` | Variable not in the environment | In development export `.env` (§3.4); in Compose it is set for the `migrate` service |
| `STOP: <name> was changed after it was applied.` | A migration file differs from what was applied | Restore the original file from Git. Never edit an applied migration; add a new one |
| `STOP: N version(s) of payment details were never verified or were rejected…` / `Nothing was applied.` | Phase 2 release gate (DM13) | Verify or replace those details **in the earlier application**, then run again ([`OPERATIONS.md`](OPERATIONS.md) "Releasing Phase 2") |
| `canceling statement due to lock timeout` | The app or worker holds a table | Stop `app` and `worker`, run again |
| `FAILED` and a SQL error | That migration changed nothing | Keep the site stopped, follow [`RECOVERY.md`](RECOVERY.md) §3–§4 |
| `Unknown option` | Only none, `--status`, `--baseline` are accepted | Fix the command |
| `app`/`worker` do not start, `migrate` exited with code 1 | They wait for `migrate` to succeed | `docker compose ... logs migrate` |

### 18.4 Development machine

| Symptom | Fix |
|---|---|
| `npm run migrate` says `Set MIGRATION_DATABASE_URL` although `.env` exists | The ops scripts do not read `.env`; export it (§3.4), use `node --env-file=.env ops/migrate.mjs`, or simply run `node ops/setup-dev.mjs` |
| `npm run db:seed` fails on Windows with a connection error mentioning `$MIGRATION_DATABASE_URL` | `cmd.exe` does not expand `$VAR`; run `psql` from Git Bash (§3.4) |
| `next build` on Windows stops with `kill EPERM` | A `.next` folder left by the dev server; stop `npm run dev` and use `npm run build:isolated` |
| Tests refuse to run | They only run on the test server: `npm run testdb:start`, see [`TEST-GUIDE.md`](TEST-GUIDE.md) |

### 18.5 Running system

| Symptom | Fix |
|---|---|
| `/api/health` returns `{"status":"unavailable"}` (503) | The app cannot reach the database: `docker compose ... ps db`, `logs db` |
| Emails not arriving | Worker log: `"msg":"tick failed"`; check Administration > Email and send a test; rows in `notification_outbox` with `dead_at` set gave up after 8 attempts |
| Emails appear in the worker log instead of being sent | No SMTP settings at all; set `SMTP_URL`/`MAIL_FROM` or configure Administration > Email |
| Backup ends with `BACKUP FAILED: …` | Read the reason; typical: database not reachable from the host (§16.2), `STORAGE_DIR is not a folder`, `pg_dump` not version 18 |
| Restore drill `DRILL FAILED (4): the server has no role …` | Run the migrator once on an empty database of that server first |

Logs: `docker compose --env-file .env.production logs app worker proxy`. There is no external error reporting.

---

## 19. Production security checklist

Tick every item before go-live. Sources: [`OPERATIONS.md`](OPERATIONS.md) "Security notes" and "Before you call it live", [`DEPLOYMENT-RUNBOOK.md`](DEPLOYMENT-RUNBOOK.md) §2 and §7.

**Secrets**
- [ ] All four database passwords and both encryption keys are new, random, unique to production, and in the password vault.
- [ ] `APP_ENCRYPTION_KEY` and `MAIL_ENCRYPTION_KEY` are different, 32 bytes each, and stored apart from the backups.
- [ ] `.env.production` is mode 600; no `.env`, `.env.test` or `.env.preview` on the server; nothing secret committed to Git.
- [ ] The backup manifest key and the GPG private key are kept off the server.

**Network**
- [ ] Only ports 80 and 443 (proxy) and SSH are reachable; the database and the app container are not published.
- [ ] SSH with keys only, password login disabled; the provider's firewall is used.
- [ ] HTTPS works, HTTP redirects to HTTPS, HSTS header present.

**Application**
- [ ] `NODE_ENV=production` (unchanged from the repository's files).
- [ ] No demo data and no `@abig.test` users; `ops/demo-passwords.mjs` never run.
- [ ] The first administrator changed the temporary password. Two-step verification is optional; administrators are encouraged to turn it on.
- [ ] At least three system administrators exist.
- [ ] Mail sending tested.

**Database**
- [ ] The app connects as `abig_app` (no RLS bypass), sign-in as `abig_auth`, the worker as `abig_worker`; the `postgres` password is only in `.env.production` and the `migrate` service.
- [ ] Integrity checks are all zero (or only approved gaps).

**Backups and recovery**
- [ ] Nightly `ops/backup.sh` by cron, encrypted (`BACKUP_GPG_RECIPIENT`) and signed (`BACKUP_MANIFEST_KEY_FILE`); its exit code is monitored.
- [ ] Backups copied to a second location daily.
- [ ] One successful restore drill (`ops/restore-drill.sh` exit 0) before go-live; then monthly.
- [ ] The method for host tools to reach the database is decided (§16.2).

**Operations**
- [ ] An uptime monitor on `https://<APP_DOMAIN>/api/health`.
- [ ] Someone watches the worker log (`tick failed`) and `notification_outbox.dead_at` (the worker has no health check).
- [ ] The server is kept patched; Docker images are rebuilt for security updates.
- [ ] Image tags pinned (open item in the runbook).
- [ ] A named system owner for users, backups, upgrades and integrity checks.

**Outside the software** ([`OPERATIONS.md`](OPERATIONS.md) "Before you call it live")
- [ ] Treasury and Finance signed off the policy defaults in writing.
- [ ] Independent security review or penetration test of the deployed site; Legal decision on retention.
- [ ] Pilot with low-risk data in two companies for a few weeks.
- [ ] Letter wording and templates approved as described in [`TRANSFER-LETTERS.md`](TRANSFER-LETTERS.md).

---

## 20. Known gaps and unresolved issues

Found while preparing this manual. None was changed in the existing files; each needs a decision or a fix by the project.
The installer scripts in the [Quick start](#quick-start) work around gaps 2, 3 and 4 (they load `.env` themselves, need no POSIX shell for development, and generate URL-safe hex passwords) and most of 11 (Ubuntu steps, Docker at boot). §16.2 now gives a stop-gap for 1 and §17.4 a way around 13; both are untested. The others are still open.

| # | Gap | Where | Effect |
|---|---|---|---|
| 1 | The `db` service publishes no port and the `tools` image has no `psql`, but `ops/backup.sh`, `ops/restore-drill.sh`, `ops/verify-files.mjs` and the SQL checks run on the host and need to reach the database. No method is defined. | `docker-compose.yml`, `Dockerfile`, `OPERATIONS.md`, `DEPLOYMENT-RUNBOOK.md` §4.6 | Nightly backups cannot run as documented until a method is chosen (§16.2). |
| 2 | The `ops/*.mjs` scripts do not load `.env`, while `README.md` and `TEST-GUIDE.md` imply `npm run migrate` works after creating `.env`. | `ops/migrate.mjs`, `ops/bootstrap-admin.mjs`, `TEST-GUIDE.md` | Development setup fails with "Set MIGRATION_DATABASE_URL" unless the variables are exported. |
| 3 | `db:seed`, `db:demo`, `check:integrity` use `$MIGRATION_DATABASE_URL`, which `cmd.exe` does not expand. | `package.json` | These scripts fail on Windows unless run from a POSIX shell. |
| 4 | `openssl rand -base64 24` can produce `/` or `+`; passwords are inserted unencoded into connection URLs. | `.env.production.example`, `docker-compose.yml` | A generated password containing `/` breaks the connection. |
| 5 | The database name `abig` and the `storage` volume are fixed in `docker-compose.yml`; restoring "into a new database and folder" has no Compose-level procedure. | `docker-compose.yml`, `RECOVERY.md` §5 | The restore in §17.3–§17.4 uses renaming and manual volume steps that have not been rehearsed. |
| 6 | No location for the off-server backup copy and no job that makes it. | `OPERATIONS.md` | Must be set up by the operator. |
| 7 | Floating image tags `node:22-alpine`, `postgres:18-alpine`, `caddy:2-alpine`. | `Dockerfile`, `docker-compose.yml` | Rebuilds are not reproducible. Already an open Medium item in the runbook. |
| 8 | The worker has no health check. | `docker-compose.yml` | Failures are only visible in its log. Open item in the runbook. |
| 9 | The Docker files have not been verified end to end (README "Not verified"). | `README.md` | This manual's Compose procedure is the documented one, not a tested one. |
| 10 | Storage has only a local-disk driver, although a comment mentions S3 for production. | `src/lib/storage.ts` | Uploaded files live on the server's disk and must be backed up with `ops/backup.sh`. |
| 11 | No release tags, no recorded repository URL, no disk-size recommendation. (Ubuntu steps: `ops/install-server.sh`; restart at boot: Docker's own service.) | — | The operator chooses the version to deploy and the disk size. |
| 17 | `ops/install-server.sh` has not yet run on a real Ubuntu server with Docker (only syntax checks and a simulated `docker`). | `ops/install-server.sh` | Do its first real run on a test server. |
| 12 | No configuration for reverse proxies other than Caddy. | `Caddyfile` | Using another proxy requires changes not covered here. |
| 13 | The UID/GID of the `abig` user in the images is not fixed. | `Dockerfile` | Restored files must be given the owner reported by the running container. |
| 14 | `MIGRATION_LOCK_TIMEOUT` is not passed to the `migrate` container. | `docker-compose.yml` | The 30 s default always applies in Compose. |
| 15 | `README.md` says account numbers are stored as last four digits only; the code and later documents encrypt full account numbers with `APP_ENCRYPTION_KEY`. | `README.md`, `src/lib/account-numbers.ts` | Documentation inconsistency; makes `APP_ENCRYPTION_KEY` even more critical. |
| 16 | The task asked for `docs/` at the repository root; the root has no `docs/` folder and all operational documents live in `abig-finance/docs/`. | — | This manual was placed in `abig-finance/docs/` next to the documents it references. |

---

## 21. Files inspected

| File | Used for |
|---|---|
| `abig-finance/Dockerfile` | Images, users, health check, build stages |
| `abig-finance/docker-compose.yml` | Services, volumes, environment, dependencies |
| `abig-finance/.dockerignore` | What the build context excludes |
| `abig-finance/Caddyfile` | Reverse proxy, HTTPS, upload limit |
| `abig-finance/.env.example`, `.env.production.example`, `.env.test.example` | Environment variables (the real `.env`, `.env.preview` and `.env.test` were not read) |
| `abig-finance/package.json`, root `package.json` | Scripts, dependencies |
| `abig-finance/next.config.ts` | Standalone output, headers, body size |
| `abig-finance/.gitignore`, root `.gitignore` | What is kept out of Git |
| `abig-finance/ops/migrate.mjs` | Migration runner behaviour and messages |
| `abig-finance/ops/bootstrap-admin.mjs`, `ops/hash.mjs` | First administrator |
| `abig-finance/ops/demo-passwords.mjs` | Development-only guard |
| `abig-finance/ops/backup.sh`, `ops/restore-drill.sh`, `ops/verify-files.mjs` | Backup, drill and file check |
| `abig-finance/ops/build-isolated.mjs` | Local build without `.env` |
| `abig-finance/ops/install-server.sh`, `ops/setup-dev.mjs` | The Quick start installers (added with this manual) |
| `abig-finance/prisma/schema.prisma` (header), `prisma/seed.sql` (header), `prisma/migrations/` (list and role creation) | Database setup |
| `abig-finance/src/lib/session.ts`, `auth.ts`, `db.ts`, `crypto.ts`, `storage.ts`, `attachments.ts`, `logo-url.ts`, `mail-settings.ts`, `admin.ts` | Runtime use of environment variables, limits |
| `abig-finance/src/worker/outbox.ts`, `src/worker/mail.ts` | Worker jobs and mail fallback |
| `abig-finance/src/app/api/health/route.ts` | Health endpoint |
| `abig-finance/README.md`, `docs/OPERATIONS.md`, `docs/RECOVERY.md`, `docs/DEPLOYMENT-RUNBOOK.md`, `docs/TEST-GUIDE.md` | Existing procedures this manual consolidates |
