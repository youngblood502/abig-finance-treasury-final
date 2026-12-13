# Production Guide: Installing, Running and Updating

**Payment Management System (PMS), ABIG deployment**  
Version: December 2026 · Audience: the system administrator or IT person who runs the server

This guide covers everything needed to put the application on a production server, keep it running, back it up, manage its database, and
install updates safely.
Developers setting up a laptop should read `DEVELOPMENT-SETUP.md` instead; how the code works is in `DEVELOPER-GUIDE.md`.

---

## Contents

1. What gets installed
2. Server requirements
3. First installation
4. Running without a domain (internal address)
5. After installation: checks and first sign-in
6. Day-to-day management
7. Backups and restore
8. Updating to a new version
9. Moving to a real domain later
10. Troubleshooting
11. Security checklist
12. Reference: settings in `.env.production`
13. Database management

---

## 1. What gets installed

The application runs as five Docker containers on one server, started by Docker Compose from `docker-compose.yml`:

| Container | What it does | Reachable from the network? |
|---|---|---|
| `proxy` (Caddy) | HTTPS: holds the certificate, redirects HTTP to HTTPS, forwards requests to the app | **Yes**: ports 80 and 443. The only public part |
| `app` (Next.js) | The website | No (only through the proxy) |
| `worker` | Background jobs: emails, overdue reminders, scheduled and recurring requests, in-app notifications, clean-up | No |
| `db` (PostgreSQL 18) | The database | No (no port published) |
| `migrate` | Runs once at start-up: applies database changes, then exits | No |

Data lives in three Docker volumes. They survive restarts, rebuilds and updates:

| Volume | Contents | Losing it means |
|---|---|---|
| `abig_dbdata` | The database | Losing every record: **back it up** |
| `abig_storage` | Uploaded invoices, company logos, letterheads, letter PDFs | Losing every attached file: **back it up** |
| `abig_caddydata` | HTTPS certificates (and, in internal mode, the root certificate PCs trust) | A new certificate is issued; in internal mode every PC must trust a new root |

The application's rules that protect money (reservations, approvals, separation of duties, who sees what) are enforced **inside the database**,
so they hold whatever happens in the web layer.

---

## 2. Server requirements

| Item | Minimum | Notes |
|---|---|---|
| Operating system | Ubuntu Server 22.04 LTS or newer | Other Linux distributions work if Docker runs there |
| CPU / memory | 2 CPU, 4 GB RAM | 4 GB+ recommended; the image build is the heaviest moment |
| Disk | 20 GB free | Plus room for backups and growth of uploaded files |
| Software | Docker Engine with the Compose plugin, `git`, `curl`, `openssl` | The installer offers to install what is missing |
| Network | Ports 80 and 443 reachable by the users | For a public domain, also reachable from the internet (certificate issuance) |
| Time | Correct clock (NTP) | Sessions, one-time codes and audit times depend on it |

Install Docker on Ubuntu:

```bash
sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2 docker-buildx git
sudo usermod -aG docker $USER          # use docker without sudo; log out and in again afterwards
sudo systemctl enable --now docker     # start now and at every boot
docker version && docker compose version
```

---

## 3. First installation

### 3.1 Get the code

Choose a permanent folder. `/opt/abig-finance` is a good choice; any folder works, but do not move or delete it while the application runs.

```bash
sudo mkdir -p /opt/abig-finance && sudo chown $USER: /opt/abig-finance
git clone https://github.com/youngblood502/abig-finance-treasury-final.git /opt/abig-finance
cd /opt/abig-finance
```

Every command in the rest of this guide is run **inside this folder**.

### 3.2 Option A: the guided installer (recommended)

```bash
sudo bash ops/install-server.sh
```

It asks a few questions first, then does everything:

1. checks the server and installs Docker if it is missing;
2. asks for the **web address** (a domain such as `finance.company.com`, or the server's IP address if there is no domain yet), the first
   administrator's email and name, and optionally the mail server;
3. creates `.env.production` with new random passwords and keys, readable only by its owner, and **pauses until you have saved a copy in a password vault**;
4. builds the images, starts the database, applies all database migrations;
5. creates the first administrator and prints a **temporary password once**;
6. starts the website, worker and HTTPS proxy and checks that the site answers.

Without questions (all answers from the environment):

```bash
sudo APP_DOMAIN=finance.company.com ADMIN_EMAIL=you@company.com ADMIN_NAME="Your Name" bash ops/install-server.sh --yes
```

If you give an IP address, the installer sets `TLS_MODE=internal` (section 4). The installer is for the **first** installation only; it refuses
to touch a database that already has people in it. For updates, use section 8.

### 3.3 Option B: step by step

**1. Create the settings file.**

```bash
cp .env.production.example .env.production
chmod 600 .env.production
openssl rand -hex 24      # run 4 times: POSTGRES_PASSWORD, APP_DB_PASSWORD, AUTH_DB_PASSWORD, WORKER_DB_PASSWORD
openssl rand -base64 32   # run 2 times: APP_ENCRYPTION_KEY, MAIL_ENCRYPTION_KEY (two different values)
nano .env.production      # paste the values; set APP_DOMAIN and TLS_MODE (section 12)
```

> Use **hex** for the database passwords: they are placed inside connection addresses, where `/ + @ :` break them.
> **Save `.env.production` in a password vault now.** If `APP_ENCRYPTION_KEY` is lost, encrypted ID numbers, account numbers and everyone's
> two-step verification can never be read again, even from a backup.

**2. Build and start.**

```bash
docker compose --env-file .env.production build
docker compose --env-file .env.production up -d --wait
docker compose --env-file .env.production logs migrate | tail -3      # must end with "Database is up to date."
```

**3. Create the first administrator.**

```bash
docker compose --env-file .env.production run --rm migrate node ops/bootstrap-admin.mjs you@company.com "Your Full Name"
```

It prints a temporary password **once**. Sign in with it; the application asks for a new password immediately.

> Never load `prisma/seed.sql` or `prisma/demo.sql` on a production server: they contain demo companies and people.

---

## 4. Running without a domain (internal address)

Without a public domain name the site runs on the server's internal IP address, for example `https://172.16.32.33`. HTTPS is still required:
the sign-in cookie is marked `Secure`, so over plain HTTP nobody can stay signed in.

In `.env.production`:

```ini
APP_DOMAIN=172.16.32.33
TLS_MODE=internal
```

Caddy then issues the certificate from its own private certificate authority and renews it automatically. Browsers show a
"connection not private" warning until each computer trusts Caddy's **root certificate**:

```bash
docker cp abig-proxy-1:/data/caddy/pki/authorities/local/root.crt ABIG-PMS-root-certificate.crt
openssl x509 -in ABIG-PMS-root-certificate.crt -noout -fingerprint -sha256     # note the fingerprint
```

Install it on each computer as a trusted root (it is a public certificate, not a secret; compare the fingerprint before installing):

| System | How |
|---|---|
| Windows (one PC) | Double-click the file → *Install Certificate* → *Local Machine* → *Place all certificates in the following store* → *Trusted Root Certification Authorities* |
| Windows (all PCs) | Group Policy: *Computer Configuration → Policies → Windows Settings → Security Settings → Public Key Policies → Trusted Root Certification Authorities → Import* |
| macOS | Open in Keychain Access → *System* keychain → double-click the certificate → *Trust* → *Always Trust* |
| Firefox | *Settings → Privacy & Security → Certificates → View Certificates → Authorities → Import* (Firefox has its own store) |
| Android / iOS | Copy the file to the device and install it as a CA certificate in the security settings |

Notes:
- The root certificate lives in the `abig_caddydata` volume. If that volume is deleted, Caddy creates a new root and every PC must trust the new one.
  Keep the exported file with your backups.
- Do **not** forward ports 80/443 from the internet to the server in this mode.

---

## 5. After installation: checks and first sign-in

```bash
docker compose --env-file .env.production ps        # db, app, worker, proxy: "healthy" (proxy: "running")
curl -k https://<APP_DOMAIN>/api/health             # {"status":"ok"}
curl -sI http://<APP_DOMAIN>/ | head -1             # 308: HTTP is redirected to HTTPS
```

Then, from a user's PC:

1. Open `https://<APP_DOMAIN>` and sign in as the administrator with the temporary password; choose a new password.
2. Recommended: turn on two-step verification for the administrator (*Account → Security*).
3. *Administration*: create the companies (name, TIN and phone are required), the people, and their roles.
4. *Administration → Email*: enter the mail server so notifications are sent. Until then they wait in a queue; nothing is lost.
5. Set up backups (section 7) **before** entering real data.

---

## 6. Day-to-day management

All commands are run in the application folder. To shorten them, add this alias once:

```bash
echo "alias dc='docker compose --env-file .env.production'" >> ~/.bashrc && source ~/.bashrc
```

| Task | Command |
|---|---|
| Status of every service | `dc ps` |
| Is the site answering? | `curl -k https://<APP_DOMAIN>/api/health` |
| Logs of a service | `dc logs --tail 200 app` (or `worker`, `proxy`, `db`); add `-f` to follow |
| Worker problems | `dc logs worker \| grep "tick failed"` |
| Restart one service | `dc restart app` |
| Stop everything | `dc stop` |
| Start everything | `dc up -d` |
| Disk used by Docker | `docker system df` |
| Add an administrator | `dc run --rm migrate node ops/bootstrap-admin.mjs email "Full Name"` (or in *Administration*) |
| Database console, checks, sizes | section 13 |

What happens on its own:
- **After a reboot** Docker starts and every container comes back (`restart: unless-stopped`).
- **Health checks**: the app is checked every 30 s (`/api/health`); the worker writes a heartbeat after every pass and is marked *unhealthy*
  if it has not done so for 5 minutes (database lost, loop stuck).
- **Logs** rotate at 5 × 20 MB per service, so they cannot fill the disk.
- **Certificates** are renewed by Caddy.

What to watch:
- a service that stays `unhealthy` or keeps restarting in `dc ps`;
- `tick failed` in the worker log (emails and scheduled jobs are not going out);
- free disk space (`df -h`), especially if backups are kept on the same server.

> **Never run `dc down -v`.** The `-v` deletes the volumes, including the database. A plain `dc down` is safe.

---

## 7. Backups and restore

A backup is three things: the **database**, the **uploaded files**, and the **keys** in `.env.production`. The first two are made every night
by the `backup` service; the keys are kept in the password vault (they are deliberately not in the backup).

### 7.1 How it works

The `backup` service in `docker-compose.yml` (profile `backup`, so a normal `up` never starts it) runs inside the Compose network:

1. `ops/backup.sh`: a consistent database dump, an archive of the uploaded files, a **manifest** (row counts and checksums of every table,
   safeguards, sequences, every file with its SHA-256, integrity checks) signed with a secret key, and a checksum list. Backups older than
   `BACKUP_KEEP_DAYS` (30) are deleted.
2. `ops/restore-drill.sh` on that backup: restores it into a scratch database, compares everything with the manifest, runs the money
   integrity checks, drops the scratch database. Live data is not touched.
3. Writes the result to `LAST-RESULT` in the backup folder: `ok <stamp> drill-passed warnings=0`, or `FAILED <time> <reason>`.

The database keeps no published port, nothing runs as root on the host, and the backup files belong to the administrator user.

### 7.2 One-time setup

```bash
mkdir -p ~/abig-backups ~/.config/abig-backup-keys && chmod 700 ~/abig-backups ~/.config/abig-backup-keys
(umask 077; openssl rand -base64 32 > ~/.config/abig-backup-keys/manifest.key)     # copy it to the password vault
```

Add to `.env.production`:

```ini
BACKUP_HOST_DIR=/home/<user>/abig-backups
BACKUP_KEYS_DIR=/home/<user>/.config/abig-backup-keys
BACKUP_UID=1000          # id -u
BACKUP_GID=1000          # id -g
BACKUP_KEEP_DAYS=30
```

Run it once by hand and check the result:

```bash
docker compose --env-file .env.production --profile backup run --rm backup
cat ~/abig-backups/LAST-RESULT          # ok <stamp> drill-passed warnings=0
```

Schedule it every night at 02:00 (`crontab -e` as the administrator user, who is in the `docker` group; no sudo needed):

```cron
0 2 * * * cd /opt/abig-finance && /usr/bin/docker compose --env-file .env.production --profile backup run --rm backup >> /home/<user>/abig-backups/backup.log 2>&1
```

### 7.3 Checking the backups

- `cat ~/abig-backups/LAST-RESULT` must start with `ok` and show last night's date. Check it at least weekly.
- `tail -50 ~/abig-backups/backup.log` shows the details of each run.
- `warnings=` above 0: the backup is complete, but an integrity check or a missing file needs attention (`docs/RECOVERY.md` §7).

### 7.4 Copy the backups off the server

A backup kept only on the same disk is lost with the disk. Copy `~/abig-backups` to another machine or a network share every day, for
example with `rsync` after the backup (another crontab line):

```cron
30 2 * * * rsync -a --delete ~/abig-backups/ backup@backup-host:/srv/abig-backups/
```

Or mount a network share and copy to it. Before backups leave the server, **encrypt them**: put the **public** GPG key of whoever may restore
backups at `~/.config/abig-backup-keys/backup-public.asc`. From the next run the dump and the files archive are encrypted to it
(`LAST-RESULT` then says `encrypted`). The private key must never be on the server; because the server cannot decrypt, the nightly drill is
skipped for encrypted backups, and the drill is then run monthly on the machine that holds the private key (decrypt the newest
`.gpg` files into a folder, then `ADMIN_DATABASE_URL=… BACKUP_DIR=… BACKUP_MANIFEST_KEY_FILE=… ops/restore-drill.sh` against any PostgreSQL 18
server that has run the migrations once).

### 7.5 Backup before an update

Section 8 asks for a verified backup with the app stopped. With `app` and `worker` stopped, run the backup service by hand; continue only if
`LAST-RESULT` says `ok` with the new stamp.

### 7.6 Real restore

A restore goes into a **new** database and a new files folder, never over the live one. Follow `docs/RECOVERY.md` §5–§6 step by step.
The keys from the vault (`.env.production`, `manifest.key`) are needed: without `APP_ENCRYPTION_KEY` the encrypted fields of a restored
database cannot be read.

---

## 8. Updating to a new version

Database changes (migrations) only go **forward**: there is no "undo". An update is therefore a short, planned outage with a **verified
backup first**. Plan 15–30 minutes and tell the users.

### 8.1 Before the update window

1. Read the release notes: which migrations come with it and any special checks.
2. Run the integrity check (section 13.5) and keep its output to compare afterwards.
3. Make sure the last nightly backup succeeded and the latest restore drill passed.

### 8.2 The update

```bash
cd /opt/abig-finance

# 1. Stop the parts that write, so nothing changes during the update
dc stop app worker

# 2. Back up and verify (the backup also runs the restore drill). Do not continue unless LAST-RESULT says ok.
dc --profile backup run --rm backup && cat ~/abig-backups/LAST-RESULT

# 3. Get the new version
git fetch && git log --oneline HEAD..@{u}          # what is new on the branch this folder follows
git pull

# 4. Build the new images
dc build

# 5. See which database changes will be applied (must match the release notes)
dc run --rm migrate node ops/migrate.mjs --status

# 6. Apply them; must end with "Database is up to date."
dc run --rm migrate

# 7. Start the new version
dc up -d

# 8. Check
dc ps
curl -k https://<APP_DOMAIN>/api/health
```

Then sign in and open *Administration*, a company, one payment request and the letters page. Run the integrity check and compare it with
the output kept in 8.1.

Two shortcuts **not** to take:
- `dc up -d --build` as the update step: it migrates the database while the old version may still be serving users.
- `ops/install-server.sh`: it is for first installations and refuses to update a database that has people in it, on purpose.

### 8.3 If something goes wrong

- **A migration fails (step 6):** it changes nothing; each migration runs in a transaction. Keep the site stopped, read the message, fix the
  cause, and run step 6 again. Never edit a migration file or the `schema_migrations` table.
- **The new version misbehaves after the migrations:** there is no down-migration. Either fix forward (a corrected release), or restore the
  backup taken in step 2 into a new database and run the **previous** version of the code on it (`docs/RECOVERY.md`). The previous version
  must never run against the new database.
- **The build fails (step 4):** nothing has changed yet. `git checkout <previous commit>` and `dc up -d` brings back the old version.
- **Going back to the previous version when the update had no migrations** (step 5 listed none): the database is unchanged, so the
  previous code runs on it as it is. Note the current commit first (`git log --oneline -1`), then:

  ```bash
  dc stop app worker
  dc --profile backup run --rm backup && cat ~/abig-backups/LAST-RESULT   # must say ok
  git checkout -B treasury-phase1 <previous commit>
  dc build && dc run --rm migrate      # must say "Database is up to date."
  dc up -d --wait && dc ps
  ```

  The server's branch is now behind GitHub; the next `git pull` brings the newer version back, so remove or fix it on GitHub first if it
  must not return. If the update **did** apply migrations, use the restore route above instead.

### 8.4 Keeping the server itself up to date

- Ubuntu security updates: enable `unattended-upgrades` (installed and on by default on Ubuntu Server; check with
  `cat /etc/apt/apt.conf.d/20auto-upgrades`, both values `"1"`). It installs security updates once a day; the log is
  `/var/log/unattended-upgrades/unattended-upgrades.log`. Docker itself comes from Ubuntu's security channel, so a Docker update restarts the
  containers for a minute or two.
- Kernel and library fixes need a reboot. Let the server reboot itself at a quiet time, after the 02:00 backup, and move the daily run off
  working hours:

  ```bash
  printf 'Unattended-Upgrade::Automatic-Reboot "true";\nUnattended-Upgrade::Automatic-Reboot-Time "03:30";\n' \
    | sudo tee /etc/apt/apt.conf.d/52abig-auto-reboot
  sudo mkdir -p /etc/systemd/system/apt-daily-upgrade.timer.d
  printf '[Timer]\nOnCalendar=\nOnCalendar=*-*-* 03:00\nRandomizedDelaySec=15m\n' \
    | sudo tee /etc/systemd/system/apt-daily-upgrade.timer.d/override.conf
  sudo systemctl daemon-reload && sudo systemctl restart apt-daily-upgrade.timer
  systemctl list-timers apt-daily-upgrade.timer      # next run about 03:00
  ```

  The server reboots only when an update needs it (`/var/run/reboot-required` exists). The application starts by itself after a reboot:
  Docker starts at boot and the db, app, worker and proxy services have `restart: unless-stopped`. Without automatic reboots, check that file now and then and
  reboot by hand (`sudo reboot`) at a quiet time.
- Base images (Node, PostgreSQL, Caddy) are pinned to exact versions in `Dockerfile` and `docker-compose.yml`. They change only through a
  new release of the code, never silently.

---

## 9. Moving to a real domain later

1. Create a DNS record pointing the name (for example `finance.company.com`) at the server's public address.
2. Open ports 80 and 443 to the internet (the certificate authority must reach the server).
3. In `.env.production`: `APP_DOMAIN=finance.company.com` and `TLS_MODE=public`.
4. `dc up -d proxy worker` (the worker uses `APP_DOMAIN` for links in emails).
5. Check `https://finance.company.com/api/health`. The installed root certificate can then be removed from the PCs.

No data changes. Users simply use the new address.

---

## 10. Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| Browser: "connection not private" | Internal mode and the root certificate is not trusted on this PC (section 4) |
| Site does not open at all | `dc ps`: is `proxy` running? `dc logs proxy`. Firewall or ports 80/443 blocked between users and server |
| Sign-in works but you are immediately signed out | The site was opened over `http://`, or a proxy in between strips HTTPS. Always use `https://` |
| "Too many attempts" at sign-in | 5 wrong passwords lock the account for 15 minutes; an administrator can unlock it in *Administration* |
| The only administrator forgot the password or lost the two-step device | Create a second administrator from the server, who then resets the first (section 13.7) |
| `app` unhealthy | `dc logs app`; usually the database is unreachable (`dc ps db`, `dc logs db`) |
| `worker` unhealthy | `dc logs worker`; a database or mail problem. Emails are retried automatically, up to 8 times |
| Emails not arriving | *Administration → Email*: check the settings and use the test button; then `dc logs worker` |
| `migrate` exited with an error | `dc logs migrate`; read the message. Nothing was changed; fix the cause and `dc up -d` again |
| Uploads refused | Files over 15 MB are refused by design |
| Disk full | `docker system prune` removes unused images and build cache (never use `--volumes`); move old backups off the server |

---

## 11. Security checklist

- [ ] `.env.production` is mode 600, saved in a password vault, and never copied into git or email.
- [ ] Every secret was generated new for this server (not reused from development or testing).
- [ ] Only ports 80 and 443 are open to users; the database has no published port (backups run inside the Compose network; a GUI bridge,
      section 13.10, is started only when needed and stopped afterwards).
- [ ] Administrators use two-step verification.
- [ ] Nightly backups run, are encrypted, are copied off the server, and a restore drill has passed.
- [ ] No demo data or demo passwords on the server.
- [ ] Ubuntu receives security updates.
- [ ] Someone checks `dc ps` and the worker log regularly.

---

## 12. Reference: settings in `.env.production`

| Setting | Required | Meaning |
|---|---|---|
| `APP_DOMAIN` | yes | The address users type, without `https://`: a domain or an IP address |
| `TLS_MODE` | no | `public` (default): Let's Encrypt certificate for a real domain. `internal`: Caddy's own certificate (IP address or internal name) |
| `POSTGRES_PASSWORD` | yes | Database superuser password (hex) |
| `APP_DB_PASSWORD` | yes | Password of the website's database login `abig_app` (hex, 16+ characters) |
| `AUTH_DB_PASSWORD` | yes | Password of the sign-in database login `abig_auth` (hex) |
| `WORKER_DB_PASSWORD` | yes | Password of the worker's database login `abig_worker` (hex) |
| `APP_ENCRYPTION_KEY` | yes | 32 random bytes, base64. Encrypts ID numbers, account numbers and two-step secrets. **Never lose or change it** |
| `MAIL_ENCRYPTION_KEY` | yes | 32 random bytes, base64, different from the above. Encrypts the SMTP password saved in *Administration → Email* |
| `SMTP_URL` | no | Mail server, e.g. `smtps://user:password@smtp.company.com:465`. Settings saved in *Administration → Email* take precedence |
| `MAIL_FROM` | no | Sender of notification emails, e.g. `'ABIG PMS <no-reply@company.com>'` |
| `BRAND_APP_NAME`, `BRAND_SHORT_NAME`, `BRAND_ORG_NAME`, `BRAND_ORG_ABBREVIATION` | no | Rename the application for another organization |
| `BRAND_LOGO_FILE` | no | A logo file mounted into the app container |
| `BACKUP_HOST_DIR` | for backups | Folder on the host that receives the backups (section 7) |
| `BACKUP_KEYS_DIR` | for backups | Folder with `manifest.key` (required) and optionally `backup-public.asc` (encryption) |
| `BACKUP_UID`, `BACKUP_GID` | for backups | Owner of the backup files (`id -u`, `id -g` of the administrator user) |
| `BACKUP_KEEP_DAYS` | no | How many days of backups are kept (default 30) |

More detail: `docs/RECOVERY.md` (failed migrations and restores), `docs/EMERGENCY-PAPER-PROCEDURE.md` (working on paper while the system is down), `README.md` (business rules).

---

## 13. Database management

The database is PostgreSQL 18 in the `db` container. Its data is in the `abig_dbdata` volume; it has **no published port**, so it is managed
from the server with the commands below (all run in the application folder, using the `dc` alias of section 6).

### 13.1 What is in it

| Item | Value |
|---|---|
| Database | `abig` |
| Superuser | `postgres` (password `POSTGRES_PASSWORD`); owns every table; used only by migrations, backups and maintenance |
| Website login | `abig_app`: business data, always filtered by row-level security (cannot bypass it) |
| Sign-in login | `abig_auth`: users' credentials, sessions, sign-in events |
| Worker login | `abig_worker`: only the notification outbox and housekeeping functions |
| Migration record | table `schema_migrations` (name, checksum, time applied), owned by `ops/migrate.mjs` |
| Main tables | `companies`, `users`, `company_memberships`, `roles`/`permissions`, `company_bank_accounts`, `payment_requests`, `suppliers`, `person_payees`, `audit_events`, `auth_events`, `sessions`, `notification_outbox`, … (about 56) |
| Time zone | Times are stored as `timestamptz`; the application shows them in Africa/Addis_Ababa |

### 13.2 Rules before touching the database

1. **Change data through the application, not with SQL.** The application calls database functions that check permissions, separation of
   duties, balances and versions, and write the audit trail. The `postgres` superuser bypasses all of that: an `UPDATE` typed by hand can
   unbalance accounts or erase who did what.
2. **Use read-only sessions** for looking (13.3). The only write commands in this guide are the documented procedures (13.7, 13.8).
3. **History is append-only**: audit, balance history and approvals refuse `UPDATE` and `DELETE` by design. Do not try to work around it.
4. **Never edit `schema_migrations`** or a migration file.
5. **Before any unusual operation, take a backup** (section 7.5) and write down what you did.
6. The database holds personal and financial data: do not copy it to laptops, email or test systems.

### 13.3 Opening a SQL console

Read-only (recommended; any write is refused):

```bash
dc exec -e PGOPTIONS='-c default_transaction_read_only=on' db psql -U postgres -d abig
```

Read-write (only for the documented procedures):

```bash
dc exec db psql -U postgres -d abig
```

Inside `psql`: `\dt` lists tables, `\d payment_requests` describes one, `\x` toggles wide/vertical output, `\q` quits.

Run a SQL file from the server (note `-T` and `-f -`):

```bash
dc exec -T db psql -U postgres -d abig -X -At -F'|' -f - < ops/verify-integrity.sql
```

### 13.4 Useful read-only queries

Paste into a read-only console.

```sql
-- Size of the database and the largest tables
SELECT pg_size_pretty(pg_database_size('abig'));
SELECT relname, pg_size_pretty(pg_total_relation_size(relid)) AS size
  FROM pg_statio_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 10;

-- Last migration applied
SELECT name, applied_at FROM schema_migrations ORDER BY name DESC LIMIT 1;

-- People: active, locked out now, active administrators
SELECT count(*) FILTER (WHERE is_active) AS active,
       count(*) FILTER (WHERE locked_until > now()) AS locked,
       count(*) FILTER (WHERE is_system_admin AND is_active) AS admins FROM users;

-- Signed-in sessions right now
SELECT count(*) FROM sessions WHERE expires_at > now();

-- Notifications waiting, and given up after 8 attempts
SELECT count(*) FILTER (WHERE delivered_at IS NULL AND dead_at IS NULL) AS waiting,
       count(*) FILTER (WHERE dead_at IS NOT NULL) AS given_up FROM notification_outbox;
SELECT event_type, attempts, last_error, created_at FROM notification_outbox
 WHERE dead_at IS NOT NULL ORDER BY created_at DESC LIMIT 20;

-- Sign-in activity of the last 7 days (failed sign-ins, lockouts, password changes, ...)
SELECT event, count(*) FROM auth_events WHERE occurred_at > now() - interval '7 days' GROUP BY event ORDER BY 2 DESC;

-- Who is connected to the database
SELECT usename, state, count(*) FROM pg_stat_activity WHERE datname = 'abig' GROUP BY 1, 2;
```

### 13.5 Health and integrity checks

| Check | Command | Expected |
|---|---|---|
| Money and access integrity (93 checks) | `dc exec -T db psql -U postgres -d abig -X -At -F'\|' -f - < ops/verify-integrity.sql` | every line ends in `\|0` |
| Only the problems | the same, followed by `\| awk -F'\|' '$2>0'` | no output |
| Company setup gaps | `dc exec -T db psql -U postgres -d abig -X -At -F'\|' -f - < ops/setup-gaps.sql` | no output, or only the gaps the system owner approved (`docs/RECOVERY.md` §7) |
| Uploaded files match the database | `dc run --rm -v abig_storage:/data/storage:ro -e STORAGE_DIR=/data/storage migrate node ops/verify-files.mjs` | `… 0 not` |
| Migrations | `dc run --rm migrate node ops/migrate.mjs --status` | every migration `applied` |

The nightly backup runs the integrity checks and a full restore test as well (section 7). Any count above zero: do not "fix" it with SQL;
note it, keep the output, and see `docs/RECOVERY.md`.

### 13.6 Migrations (database changes)

- Migrations come with the code in `prisma/migrations/` and are applied only by `ops/migrate.mjs`, through the update procedure (section 8).
- Each is applied once, in a transaction, and recorded with a checksum. A changed file stops the runner (`was changed after it was applied`).
- There is no undo; a bad migration is fixed by a new one, or by restoring a backup.
- `MIGRATION_LOCK_TIMEOUT` (default 30 s): a migration gives up rather than wait for tables in use. Stopping `app` and `worker` first avoids it.

### 13.7 User accounts

Everyday account problems are solved in the application, under *Administration → People*: **reset password** (gives a temporary password),
**unlock** (after 5 wrong attempts), **reset two-step verification** (lost phone), deactivate a person. The database refuses to deactivate or
demote the last active administrator.

If the **only** administrator cannot sign in (forgotten password, lost two-step device), create a second administrator from the server:

```bash
dc run --rm migrate node ops/bootstrap-admin.mjs second-admin@company.com "Full Name"
```

It prints a temporary password once. That administrator signs in and resets the first one in *Administration*. Do not edit the `users`
table by hand: passwords are scrypt hashes and the two-step secrets are encrypted.

### 13.8 Changing the database passwords

These steps follow how the scripts and the PostgreSQL image work; they have not yet been carried out on the ABGSRV33 installation. Take a
backup first and do it in a quiet moment: the app and worker restart.

**The three application logins** (`APP_DB_PASSWORD`, `AUTH_DB_PASSWORD`, `WORKER_DB_PASSWORD`): `ops/migrate.mjs` sets them from
`.env.production` every time it runs.

```bash
openssl rand -hex 24                     # new value; put it in .env.production (and in the vault)
dc run --rm migrate                      # prints "login enabled for abig_app / abig_auth / abig_worker"
dc up -d app worker                      # restarts them with the new password
```

**The superuser** (`POSTGRES_PASSWORD`): the container reads it only when the database is first created, so change it inside the database
first, then in the file:

```bash
dc exec db psql -U postgres -c "ALTER USER postgres PASSWORD '<new hex value>'"
# put the same value in .env.production as POSTGRES_PASSWORD (and in the vault), then:
dc up -d                                  # recreates db/migrate with the new setting; data stays in the volume
```

Test the backup afterwards (section 7.2): it connects with this password.

**Never change `APP_ENCRYPTION_KEY`**: data encrypted with the old key would become unreadable. `MAIL_ENCRYPTION_KEY` may change; the SMTP
password must then be entered again under *Administration → Email*.

### 13.9 Maintenance

- **Vacuum and statistics** are automatic (autovacuum). After restoring a large backup, run `ANALYZE;` once in a read-write console.
- **Growth**: check the size (13.4) monthly. Delivered notifications are removed after 6 months and expired sessions every 15 minutes by the
  worker; audit and money history are kept for good.
- **Disk**: `docker system df -v` shows the size of the `abig_dbdata` and `abig_storage` volumes; keep at least twice the database size free
  for backups and upgrades.
- **Logs**: `dc logs --tail 200 db` (slow start, out of disk, authentication failures).
- **Minor PostgreSQL updates** (18.7 → 18.8): arrive with a code release that changes the pinned image in `docker-compose.yml` and
  `ops/backup.Dockerfile` together; applied by the normal update (section 8). Data needs no conversion.
- **Major PostgreSQL upgrades** (18 → 19): the data format changes. Never just change the tag. It is a planned project: verified backup, a new
  database on the new version, restore into it (`docs/RECOVERY.md`), checks, then switch. Test it on another machine first.

### 13.10 Using a graphical tool (pgAdmin, DBeaver)

Not needed for normal work, and **not tested on this server**. The database has no published port; to reach it from your PC, start a
temporary bridge that listens only on the server's loopback interface, and connect through an SSH tunnel:

```bash
# on the server: a bridge from 127.0.0.1:5433 to the database (removed when stopped)
docker run -d --rm --name abig-db-bridge --network abig_default -p 127.0.0.1:5433:5432 alpine/socat tcp-listen:5432,fork,reuseaddr tcp:db:5432
# on your PC: a tunnel, then point the tool at localhost:5433, database abig
ssh -L 5433:127.0.0.1:5433 administrator@<server>
# when done, on the server:
docker stop abig-db-bridge
```

Connect as `postgres` only when you must, and preferably turn on the tool's read-only mode. Never publish the database port on the network
(`5432:5432`), and stop the bridge as soon as you are done.

---

### Appendix: the ABGSRV33 installation (December 2026)

| | |
|---|---|
| Server | ABGSRV33, Ubuntu 26.04 LTS, 3 CPU, 7.6 GB RAM |
| Address | `https://172.16.32.33` (`TLS_MODE=internal`, no domain yet) |
| Application folder | `/home/administrator/Documents/abig-finance-treasury-final` (git checkout of the GitHub repository, branch `treasury-phase1`; pushing from the server is disabled) |
| Root certificate for PCs | `/home/administrator/Documents/ABIG-PMS-root-certificate.crt`, SHA-256 `88:23:11:22:ED:63:D4:D4:1B:02:89:27:51:8D:72:F5:9F:D6:36:99:82:2B:53:2E:F8:BC:E8:4D:D6:05:93:A2` |
| Backups | Nightly at 02:00 (administrator's crontab) into `/home/administrator/abig-backups`, restore drill after each run, 30 days kept. Manifest key: `/home/administrator/.config/abig-backup-keys/manifest.key` (**copy to the vault**). Off-server copy and encryption: **not yet set up** (section 7.4) |
| Email | Not yet configured (*Administration → Email*) |
| Ubuntu updates | `unattended-upgrades` on; daily run about 03:00, automatic reboot at 03:30 when one is needed (section 8.4) |
| Version running | Next.js 16.4.6, commit `efc80db` on `treasury-phase1` (13 December 2026, PR #15); last migration `20261213000200_notification_search_fields` |

Updates: `git pull` in the application folder needs no GitHub login (the repository is public); then section 8. Changes are pushed to GitHub
from a developer's own computer, never from this server. The Compose project is fixed as `abig`, so the folder could also be moved to
`/opt/abig-finance` (stop the stack first, move, update the crontab path) without losing data.

Update history:

| Date | Change |
|---|---|
| 2 Dec 2026 | First installation (Next.js 15.5.29); nightly backups set up |
| 3 Dec 2026 | Update to Next.js 16.4.6 that also moved the application into an `abig-finance/` subfolder (PR #11). Rolled back to `04894fc` the same morning with the procedure in section 8.3; PR #11 was removed from GitHub. No migrations; backup and restore drill passed at every step |
| 3 Dec 2026 | Update to Next.js 16.4.6 in the normal layout (PR #12, lockfile fix PR #13), commit `eb2135d`. No migrations |
| 3 Dec 2026 | Automatic reboots at 03:30 and the daily update run moved to 03:00 |
| 13 Dec 2026 | Update from `eb2135d` to `efc80db` (release below), with the procedure in section 8. Six migrations; no change to Docker, Compose, dependencies or `.env.production` |

Release history:

**`efc80db`, deployed 13 December 2026** (PR #15, which also brought the `feature/payment-controls-forms-validation` work). The code is
identical to the tested commit `153b2e2` (same file tree).

- Payment reversals and returned funds: a Finance Manager or Owner reverses the debit of an authenticated payment that was never sent, or
  records money returned on a paid one. Accountants cannot do either directly; they ask, and a Finance Manager or Owner other than the
  requester approves or rejects the request (*Approvals → Reversal and returned-funds requests*).
- Rejection at verification: a Finance Manager can reject a request waiting for verification, with a reason, as an Owner can at authentication.
- Notification Center and bell: Inbox, Unread, Action required and Archived; search and filters; grouped by day with what needs action first;
  opening marks a notification read and keeps it; clear, restore, mark all as read, clear all read. Counts and lists refresh on their own
  about every 30 seconds without keeping an idle session signed in. Clearing a notification never removes the work from the approval queue.
- Reports: payments show the original, reversed, returned and net amounts, with a *Came back* filter.
- Inline form validation across the application, and a show/hide control on password fields.

Migrations applied, in order (`ops/migrate.mjs`, one transaction each; none deletes data):

| # | Migration | Change |
|---|---|---|
| 1 | `20261211000000_payment_credit_values` | Enum values `REVERSED` (request status) and `DEBIT_REVERSAL`, `FUNDS_RETURNED` (balance entries) |
| 2 | `20261211000100_payment_credits` | Credit entries in the balance log; reversing a debit and recording returned funds |
| 3 | `20261211000200_payment_reversal_controls` | Permissions `payment_request:reverse` and `payment_request:record_return` (Finance Managers and Owners only) and their controls |
| 4 | `20261213000000_notification_center_credit_requests` | Rejection at verification; credit requests (`payment_credit:request` for Accountants, `payment_credit:approve` for Finance Managers and Owners); the notification centre; company of existing in-app notifications filled in |
| 5 | `20261213000100_notification_inbox` | Archive and restore of notifications (`user_notifications.archived_at`), views, counts, refresh state |
| 6 | `20261213000200_notification_search_fields` | Notification search limited to the fields people can read (a forward correction of 5) |

Going back from this release: the migrations cannot be undone, so the previous code must not run on this database. Fix forward, or restore
the backup taken before the update into a new database and run `eb2135d` on it (section 8.3, `docs/RECOVERY.md`).
