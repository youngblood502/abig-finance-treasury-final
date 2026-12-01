# Deployment runbook: Payment Management System (PMS), ABIG deployment (Phase 1, Phase 2, bank transfer letters)

Prepared 26 November 2026 from the working tree on branch `treasury-phase1` (HEAD `cdd5147`, uncommitted changes on top). **Not deployed. Not production-ready**
while the Critical and High blockers at the end are open. Every command was written for the one-server Compose deployment of `docker-compose.yml`; `OPERATIONS.md`
and `RECOVERY.md` remain the reference and are not repeated in full here.

Legend: **[verified]** done on the isolated test server or in a local build in this round · **[needs server]** requires the production host or its secrets ·
**[needs approval]** requires a human decision first.

## 0. Prerequisites
- [needs server] One Linux host, Docker with the Compose plugin, a DNS name pointing at it, ports 80 and 443 open, outbound SMTP.
- [needs server] `pg_dump`/`pg_restore`/`psql` 18 on the host (backups), `gpg` with the backup recipient's public key, a second location for backup copies.
- [needs server] A password vault for: `APP_ENCRYPTION_KEY`, `MAIL_ENCRYPTION_KEY`, the four database passwords, `BACKUP_MANIFEST_KEY_FILE` contents, the GPG private key (kept off the server).
- [needs approval] In the application, before the first official letter: one wording version proposed and approved by two different people (Finance Managers or a System Administrator), and each issuing company's template approved by one of its Finance Managers other than the preparer (`TRANSFER-LETTERS.md`). Finance approved the sample letters on 26 November 2026 (as reported).
- [needs approval] Written Treasury and Finance sign-off of the policy defaults (P17, mandatory).
- **Scope (Option A):** workflow, scheduling and bank transfer letters, **no payment execution**; transfers are made at the bank. A letter is not proof of payment and changes no status.
- [needs approval] The production-release conditions of register `07` §9 B.

## 1. Build and test the release candidate (isolated)
```
npm ci
npm test                      # full regression, test server only (.env.test)
npx tsc --noEmit -p .
npm run build:isolated        # build with every database variable pointed at a closed port
npm run test:e2e              # browser tests against a production build
```
[verified] results for this candidate: see the final report of 26 November 2026 (numbers, failures and the known blank-page finding 8).

## 2. Configuration
```
cp .env.production.example .env.production
openssl rand -base64 24   # each of POSTGRES_PASSWORD, APP_DB_PASSWORD, AUTH_DB_PASSWORD, WORKER_DB_PASSWORD
openssl rand -base64 32   # APP_ENCRYPTION_KEY; again, different, for MAIL_ENCRYPTION_KEY
chmod 600 .env.production
```
Checklist:
- [ ] `APP_DOMAIN` is the real name; Caddy obtains the certificate (needs 80/443 reachable). [needs server]
- [ ] Every secret is new, long and random, and is in the vault. None is reused from development or tests. [needs server]
- [ ] Two-step verification is optional for everyone (no `REQUIRE_MFA` setting any more); whoever turned it on must give a code at every sign-in. Branding variables (`BRAND_*`) set if this is not the ABIG deployment (INSTALLATION-AND-DEPLOYMENT-MANUAL.md §6.5).
- [ ] `NODE_ENV=production` in both images (Dockerfile). It switches off the development sign-in shortcut (`abig_dev_user` cookie) and makes missing keys fatal. [verified in the code]
- [ ] No seed, demo users or demo passwords: Compose never runs `prisma/seed.sql`; the tools image does not contain it; `ops/demo-passwords.mjs` refuses to run in production. [verified in the files]
- [ ] `.env`, `.env.preview`, `.env.test` are not copied to the server; `npm run build` deletes `.next/standalone/.env*` (`build:isolated`). [verified by the build script's test]
- [ ] The database port is not published (Compose: not on the host). [verified in the file]

## 3. First deployment (empty database)
```
docker compose --env-file .env.production build
docker compose --env-file .env.production up -d db
docker compose --env-file .env.production run --rm migrate          # applies every migration; prints "Database is up to date."
docker compose --env-file .env.production run --rm migrate node ops/migrate.mjs --status
docker compose --env-file .env.production run --rm migrate node ops/bootstrap-admin.mjs you@company "Your Name"
docker compose --env-file .env.production up -d app worker proxy
curl -fsS https://$APP_DOMAIN/api/health                             # {"status":"ok"}
```
Then, signed in as the administrator: companies, people, roles (OPERATIONS.md "First deployment" 4–5). For letters: set each issuing company's abbreviation
(`/letters`, System Administrator); Finance Managers upload letterheads and prepare drafts; approval waits for §0 approvals.

## 4. Upgrade of an existing database (this release)
1. Announce downtime. `docker compose --env-file .env.production stop app worker`. [needs server]
2. Backup and prove it (`RECOVERY.md` §1):
   `MIGRATION_DATABASE_URL=... BACKUP_DIR=/var/backups/abig STORAGE_DIR=<storage volume path> BACKUP_GPG_RECIPIENT=<key> BACKUP_MANIFEST_KEY_FILE=/etc/abig/manifest.key ops/backup.sh`
   then `ADMIN_DATABASE_URL=... BACKUP_DIR=/var/backups/abig BACKUP_MANIFEST_KEY_FILE=... ops/restore-drill.sh`. [verified on the test server by `tests/backup-restore.test.ts`]
3. Before the window, with the old application running, read-only:
   `psql "$MIGRATION_DATABASE_URL" -qAt -F'|' -f ops/destination-preflight.sql` — no `STOP` row may remain (DM13). [needs server]
4. `docker compose --env-file .env.production run --rm migrate node ops/migrate.mjs --status`: exactly the pending list of this release (Phase 1's four, Phase 2's five, `20261126000000_transfer_letters`, `20261126000100_last_system_admin`).
5. `docker compose --env-file .env.production build && docker compose --env-file .env.production run --rm migrate`.
   Phase 1's migrations apply one by one; the five Phase 2 migrations apply in **one** transaction (`committed: 5 migrations together`); the letters migration and the last-administrator migration apply one by one.
   A lock wait beyond `MIGRATION_LOCK_TIMEOUT` (30s) applies nothing. [verified: `tests/recovery-rehearsal.test.ts`, `tests/destination-defects.test.ts`]
6. `npm run check:integrity` equivalent: `docker compose ... run --rm migrate sh -c 'psql "$MIGRATION_DATABASE_URL" -f ops/verify-integrity.sql'` — every row 0 except approved gaps (RECOVERY.md §7). The tools image has no `psql`: run it from the host. [needs server]
7. `psql ... -f ops/destination-review.sql`; its "current details that were …" lists must be empty.
8. `docker compose --env-file .env.production up -d app worker`; health check; sign in; Administration; one request page; `/letters`.

## 5. Failure, rollback and forward fix
- A failed migration changes nothing of itself; the Phase 2 group is all or nothing. Read the message, fix the data in the **old** application, run again (`RECOVERY.md` §3–§4).
- There is no down-migration. Going back = restore the verified backup into a **new** database and the storage archive into a new folder, then point Compose at them (`RECOVERY.md` §5–§6). The previous application must not run on the new schema.
- A defect found after go-live is fixed forward: a new migration, never an edit of an applied one (the runner refuses edited files).

## 6. Operation
- Health: `GET /api/health` (database reachable). The worker has **no** health check: watch its JSON log for `tick failed` and `notification_outbox.dead_at`.
- Logs: `docker compose logs app worker proxy`. There is no external error reporting.
- Backups nightly by host cron (OPERATIONS.md "Backups"); copy `BACKUP_DIR` off the server; monthly restore drill. Letters and letterhead images are in the storage volume and in the manifest.
- Storage: the `storage` volume holds attachments, logos, letterhead images and letter PDFs, readable only by the `abig` user in the app container; nothing is served without an authorized route.

## 7. Production configuration checklist (sign-off)
| Item | Status |
|---|---|
| Secrets generated, vaulted, file mode 600 | needs server |
| Image tags pinned (`node:22-alpine`, `postgres:18-alpine`, `caddy:2-alpine` are floating) | **open** (Medium) |
| HTTPS via Caddy, HSTS and CSP headers from the app | verified in config; certificate needs server |
| Two-step verification | optional; enforced at sign-in for users who enabled it (tests/optional-mfa.test.ts) |
| Database not exposed; app role without RLS bypass | verified (Compose; integrity checks) |
| Backups encrypted (GPG), signed manifest, 30-day retention | script verified; cron, key and off-server copy need server |
| Restore drill on an isolated database | verified on the test server |
| Worker monitoring | open (no health check) |
| Letter templates approved by Finance | blocked (R3, R1, P15) |
| Previous version stopped before migrating | procedure only |
