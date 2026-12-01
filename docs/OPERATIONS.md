# Operations guide

## What you need
The Payment Management System (PMS) runs on PostgreSQL 18 everywhere: production, development and tests. `pg_dump` and `pg_restore` must be version 18 too.
One Linux server (2 CPU, 4 GB is plenty for this load), a domain name pointing at it, an email account for notifications (SMTP), and Docker with the compose plugin. The database, website, worker and HTTPS proxy all run from `docker-compose.yml`.

## First deployment
1. `cp .env.production.example .env.production` and fill in every value. Generate passwords with `openssl rand -base64 24` and the encryption key with `openssl rand -base64 32`. **Store the encryption key in your password vault**: without it, nobody's two-step verification can be read and everyone must be reset.
2. `docker compose --env-file .env.production up -d --build`. This builds the images, creates the database, applies every migration, gives the three application roles their passwords, and starts the site behind automatic HTTPS.
3. Create the first administrator (the command prints a temporary password once):
   `docker compose --env-file .env.production run --rm migrate node ops/bootstrap-admin.mjs you@yourcompany.com "Your Name"`
4. Open https://your-domain, sign in and choose a new password. Two-step verification is optional; administrators are encouraged to turn it on.
5. In Administration: add the companies, add people, give roles. Then, as the right people, enter suppliers, bank accounts and the first bank balances. Do not load demo data in production.

## Upgrading
**A server still on PostgreSQL 16.** PostgreSQL cannot open an older data folder, and the Compose volume now mounts at a different path, so changing the image alone will not work. Take a backup with `ops/backup.sh`, stop the stack, create a new empty volume, start the `db` service on version 18, restore the dump as described under Backups, then start the rest.
`git pull` (or unzip the new version), then `docker compose --env-file .env.production up -d --build`. Migrations run automatically and only once each. The runner stops, changing nothing, if an already-applied migration file was edited. **Take a backup before every upgrade.**

## Go-live: requests authenticated during testing
Agreed decision: these become Paid at go-live. No migration does this, so it never happens by itself. After a backup, run it once as the owner role, naming the person responsible:
`psql "$MIGRATION_DATABASE_URL" -c "SELECT mark_authenticated_paid_at_go_live('<user id>', 'Test data, marked Paid at go-live')"`
It moves no money (they were debited when authenticated), it is written to the audit trail, and the status is final. Run it only once real payments have not started: afterwards every authenticated request is treated as paid.

**Not for the ABIG-PMS clean-start baseline.** ABIG-PMS production starts on a fresh, dedicated database with no historical payment requests, installments, executions or legacy obligations (`payments-letters/01-business-requirements.md` §6a, §15; M3), so this step has nothing to act on there. A request already authenticated or paid would be a legacy obligation and stops go-live.

## Choosing a company

Someone with more than one company picks one, or "All my companies", at the top of the page. Lists, totals, reports and exports follow the choice. It only narrows what they see: the choice is checked on every request against their own companies, and row-level security still decides what is visible. An account shared with the chosen company is shown whole, because it has one balance.

## Shared accounts and privacy

A shared account has one balance, and each payment on it belongs to one company. Finance staff of the company that owns the account see everything, because they reconcile it. Others who may enter its balance see a payment's number, company, method and amount, so they can tick it, but not who it pays. Everyone else sees the balance and their own company's payments; other companies' payments are left out of the log. Group reporting on the owner company does not widen this. The balance itself cannot be hidden from those who share it, so anyone who sees it at two moments can work out the net change.

## The weekly cycle

Run the go-live step above before the first Monday opening. From then on each account runs in weeks, Monday to Sunday, in Addis Ababa time.

- **Opening.** The Accountant enters each account's figure on Monday. Payments carried over are listed for ticking. Balance checks are refused until the week has its opening.
- **Balance checks.** System balance = bank figure minus the authenticated payments not ticked as processed. Implied deposit = new system balance minus the previous one. Transfers and Telebirr are ticked by default, cheques are not, and cash is never listed. A negative implied deposit, one above the account's threshold (ETB 500,000 unless changed under Manage this account), and a balance that changed between weeks are flagged on the log.
- **Reconciliation.** The Accountant of the company that owns the account enters the statement's closing balance and deposits, matches payments, and adds charges and other items. For a cash account the count replaces the statement. Tick "a balance check already picked this up" on an item that an earlier check has already taken into the balance.
- **Two figures must be settled before it can be sent.** Balance difference = closing balance minus unmatched payments minus the system balance at the end of the week, minus the items that adjust the balance: it must be zero. Deposit difference = statement deposits minus implied deposits, plus the items a check already picked up: zero, or explained in writing. Every unmatched payment needs a reason to carry over.
- **Review and lock.** A Finance Manager of the owner company reviews, then locks or returns it. Nobody who worked on it can lock it. Matched payments become Paid at the lock, not at the match, because Paid is final and the review must be able to change the answer. Items that adjust the balance are posted at the lock, unless a bank figure entered in a later week already includes them.
- **After a lock.** The week never changes; a correction is a line in the next week. Anything that happens after the lock belongs to the next week, even if the calendar week has not ended. Weeks of one account lock in order. Unmatched payments stay outstanding and are flagged once 14 days have passed since authentication.

## Encryption key
People's ID numbers are encrypted with `APP_ENCRYPTION_KEY`, and duplicates are found with a hash built from the same key. Set the key before the first person is entered. Keep a copy somewhere safe, apart from the backups: without it, encrypted ID numbers cannot be read, and changing it makes existing ones unreadable and stops duplicates being found.

The SMTP password a system administrator saves under Administration > Email is encrypted with a separate key, `MAIL_ENCRYPTION_KEY` (32 random bytes, base64, different from `APP_ENCRYPTION_KEY`). The website and the worker both get it; the worker never gets `APP_ENCRYPTION_KEY`. Without it, production refuses to save an SMTP password. While no email settings are saved there, the worker keeps using `SMTP_URL` and `MAIL_FROM`. If `MAIL_ENCRYPTION_KEY` changes, enter the SMTP password again on that screen; nothing else is affected.

## Backups (do this before go-live)
`ops/backup.sh` writes a database dump, a copy of the uploaded files, a manifest of what both hold, and checksums, and removes copies older than 30 days. Run it from cron every night, as the owner of the backup folder:
`0 2 * * * MIGRATION_DATABASE_URL=... BACKUP_DIR=/var/backups/abig STORAGE_DIR=/path/to/storage BACKUP_MANIFEST_KEY_FILE=/etc/abig/manifest.key /path/to/ops/backup.sh`
It ends with an error if any part is missing: watch its exit code, and read its warnings (a missing uploaded file, an integrity check above zero). Set `BACKUP_GPG_RECIPIENT` to encrypt the dump and the files, and **copy the backup folder off the server** (a second location). A backup that lives only on the same disk is not a backup. Keep the manifest key and the encryption key apart from the backups.
**Restore drill, monthly:** `ADMIN_DATABASE_URL=... BACKUP_DIR=... ops/restore-drill.sh`, with `BACKUP_MANIFEST_KEY_FILE`, and `SETUP_GAPS_APPROVED` with its `SETUP_GAPS_APPROVED_SHA256` if companies have known gaps. It verifies the backup, restores it into a scratch database and folder, compares every table's contents, every safeguard, sequence and uploaded file with the manifest, and runs the integrity checks. Exit 0 is PASSED; any other code is FAILED, with the reason (the codes are listed at the top of the script). A company setup gap is accepted only if it is exactly on the list the system owner approved (`RECOVERY.md` section 7): a backup never approves anything by itself. Do it once now, and after any change to the backup process.
After a real restore, `node ops/verify-files.mjs` compares the uploaded files with the database.
**Migrating and recovering:** `RECOVERY.md`. Migrations are forward-only; going back means restoring a verified backup into a new database.
To restore for real: create an empty database, `pg_restore --no-owner --dbname=... file.dump`, run `node ops/migrate.mjs --baseline` only if the dump has no `schema_migrations` table, unpack the files archive into the storage folder, then start the services.

## Checks you can run any time
- **Company status.** Administration, Companies. A new company is *setup required* until it has an account or wallet of its own and three different people who can create, verify and authenticate; then it is activated. Saving its details never changes its status. An active company keeps that setup: a change that would break it (closing its last account, ending a required person's access, switching off their role) is refused with the reason. Put the replacement in place first, or deactivate the company. While a company is deactivated it submits nothing and its scheduled requests are held: they stay Scheduled, the creator, the Verifiers and the Finance Managers are told once, and they go on after it is reactivated. People and roles can be added and corrected meanwhile, which does not reactivate it; reactivation is its own button and needs the full setup (`payments-letters/07` P20).
- **A person must be stopped at once:** Administration, People, Deactivate, with the reason. The dialog names every active company that depends on them. They are signed out everywhere, and those companies are deactivated with them in one step; requests, balances and history stay as they are, and payments already reserved, verified or authenticated can still be finished. Then add a replacement to each company and reactivate it. Reactivating the person reactivates no company. If only their password may be known to someone else, a password and two-step reset is enough and deactivates nothing (`payments-letters/07` P21).
- `npm run check:integrity` (or `psql -f ops/verify-integrity.sql`): every row it prints with a violation count above zero needs investigating. All zeros is healthy. "active company without …" lists companies that were active before the rule of 24 November 2026 and do not meet it yet: add the missing account or people. "active company whose setup will lapse" means a membership has an end date: remove it or add a replacement before that day. "company setup safeguard missing or switched off" means the database no longer protects this and needs attention now.
- `https://your-domain/api/health` answers `{"status":"ok"}`; point an uptime monitor at it.
- Administration shows recent sign-in activity; Reports, Audit trail shows who did what.
- Worker log lines are JSON; watch for `tick failed` (mail or database trouble). Notifications are retried with increasing delays and given up after 8 attempts; look in `notification_outbox` for rows with `dead_at` set.

## Releasing this version (ABIG-PMS Phase 1)
Prerequisites, in this order. Each is a release condition; none has been done on production.
1. `npm test`, the type-check, the build and `npm run test:e2e` pass on the release's code, on the isolated server.
2. Look at the live database before anything else, read-only: `npm run check:integrity`, `psql -qAt -F'|' -f ops/setup-gaps.sql`, and `SELECT count(*) FROM audit_events WHERE action = 'USER_DEACTIVATED' AND company_id IS NOT NULL` (it must be 0, or the last migration stops). A company that is active and has gaps stays active; have the list approved.
3. **Announce a short downtime and stop the website and the worker.** The previous version must not run on the new schema, and the new one must not run on the old.
4. Back up, and prove the backup (`RECOVERY.md` section 1).
5. `node ops/migrate.mjs --status` (exactly **nine** pending when Phase 1 and Phase 2 are released together: `20261123000000`, `20261124000000`, `20261124000100`, `20261124000200`, and `20261125000000` to `20261125000400`), `node ops/migrate.mjs`, `--status` again.
6. `npm run check:integrity`, compared with step 2.
7. Start the new website and worker together. Check sign-in, Administration, Companies, and one person's page.
8. If anything fails: `RECOVERY.md`. There is no way back but a restore; the previous version on the new schema fails safely (it cannot edit or activate a company or deactivate a person, and changes nothing) but is not usable.
With `docker compose up -d --build` the migrations run while the old containers may still answer: use `docker compose stop app worker` first.

## Releasing Phase 2 (destinations)
Released together with Phase 1, in the steps above. In addition, with the same downtime; the previous version must not run on the new schema (it cannot verify details, save a recurring payment or enter a one-time payee, and changes nothing when it tries).
1. **Days before, with the earlier application running:** `psql "$MIGRATION_DATABASE_URL" -qAt -F'|' -f ops/destination-preflight.sql` (read-only). Every **STOP** row stops the release: a supplier's or person's payment details that were never verified or were rejected and would become current; a submitted request whose destination cannot be read; or a bank transfer to a Telebirr mobile number. Verify the details, or enter others and have those verified, and correct the requests, **in the earlier application**. Repeat until there is none. "will wait" rows do not stop the release: those requests wait until someone chooses the current details or the earlier ones are confirmed.
2. **The gate (DM13).** `node ops/migrate.mjs` asks the same question before it applies anything, Phase 1's migrations included. While there is a STOP row it lists them, applies nothing and ends with an error: start the earlier application again and go back to 1. Never change a status in the database to get past it. The first and third destination migrations ask again, with the tables locked, and the database refuses current details that were never verified or were rejected (a constraint).
   The five destination migrations are applied **in one transaction**: it prints `ready` after each and `committed: 5 migrations together` at the end, or `Nothing of these 5 migrations was applied`. A migration waits at most `MIGRATION_LOCK_TIMEOUT` (default `30s`) for a table that the application is using, then gives up and applies nothing: stop the website and the worker first. The runner refuses any option other than `--status` and `--baseline`, and `--baseline` only marks migrations on a database without a record that is already built to the last migration (a restore).
3. After migrating, **before the website and the worker are started**: `npm run check:integrity` ("current payment details that were never verified or were rejected" must be 0) and `psql "$MIGRATION_DATABASE_URL" -qAt -F'|' -f ops/destination-review.sql`, which lists what waits for a person: requests without a destination or with details no longer current, one-time payees without a class, missing Amharic names and branches. Its "current details that were ..." lists must be empty.
4. Tell everybody before: an Accountant's change of details counts at once; a payment that was ever recorded or ticked as sent keeps its destination, even after a mistake; the Verifier and the Authorizer of each request are the check; whoever entered or chose a destination cannot verify or authorize that payment; the full numbers of suppliers are visible to every member of any company.
5. Check: a request to a short code, a changed destination on a reserved request, a held payment's voucher (it says NOT PAYABLE), and one person's page.

**Phase 2 is not production-ready** either: everything below and in register `07` section 9 applies to it too.

## Building on a developer's machine
`npm run build` on a machine with an `.env` file makes Next.js load it, and **copies it into `.next/standalone`**. Never copy that folder anywhere; releases are built by the Dockerfile, whose build context excludes every `.env*` file. For tests and checks use `npm run build:isolated`: it starts from an empty `.next` (on Windows, one left by the development server makes the build stop with `kill EPERM`), applies no value of `.env`, pins every database variable to an address nothing answers, and leaves no copy of `.env` behind.

## Security notes
- Sign-in: passwords of 12+ characters (hashed with scrypt), lock for 15 minutes after 5 wrong tries, 8-hour sessions that end after 30 idle minutes, optional two-step verification in every environment (once a person turns it on, every sign-in needs a code), temporary passwords that must be changed. Sessions are random values stored only as hashes.
- Credentials sit behind their own database role; the website's role cannot read password hashes, two-step secrets or sessions. Company data is separated by row-level security in the database, so a bug in a screen cannot show one company another's records.
- History tables (approvals, adjustments, payments, ledger, audit, sign-in events) cannot be changed or deleted, even by the owner role without deliberately disabling safeguards.
- Expose only the proxy (ports 80 and 443). The app trusts the proxy's X-Forwarded-For header for the sign-in log; never publish the app container directly.
- Keep the server patched, restrict SSH to keys, and use the provider's firewall.

## Before you call it live (things software cannot do for you)
1. Treasury and Finance sign off the policy defaults listed in the README, in writing.
2. An independent security review or penetration test of the deployed site, and a decision on retention of invoices and audit records (Legal).
3. A tested backup copy stored somewhere other than the server, and one successful restore drill.
4. A pilot with real but low-risk data in two companies, reconciling balances and payments with the bank for a few weeks, before moving the group over.
5. A named person who owns the system: users, backups, upgrades, and reading the integrity check.
6. A decision on protecting the last system administrator. Open: two administrators who take away each other's rights, or one who does while being deactivated by the other, at the same moment could leave none (`PHASE1-CLOSURE-REPORT.md`, R5). Until it is decided and built, keep more than two administrators, and let one of them make such changes at a time.

**ABIG-PMS Phase 1 is not production-ready** until these, the release prerequisites above and the conditions of register `07` section 9 are met.

## Known limits
Bank balances and statements are entered by hand; there is no bank connection or automatic reconciliation. Account numbers are stored as last four digits only. Uploads are checked for type and size but not scanned for malware. Notifications are email only. The app has been tested with data volumes of a demo, not a load test; for ~15 companies it is expected to be comfortable but measure during the pilot.
