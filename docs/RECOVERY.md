# Migration and recovery procedure

Migrations are **forward-only**. No migration has a "down" script, and none may be added that removes data: an activation record, an audit entry or a
financial record cannot be recreated once dropped. Going back means **restoring a verified backup into a new database**. Nothing here is reversible in place.

Finance decision 5A, 24 November 2026. The whole procedure is rehearsed by `tests/recovery-rehearsal.test.ts`, only on the disposable test server
(`127.0.0.1:55432`, `abig_test_*`). It has not been rehearsed on production data.

## 1. Before: the backup

1. Choose a quiet time. Stop the website and the worker, so nothing is written during the backup, the migration and the checks.
2. Run `ops/backup.sh` (database dump, uploaded files, manifest, checksums), and read its warnings. Copy the result to a second place.
3. **Prove it.** A backup that has not been restored is not verified:
   - run `ops/restore-drill.sh`: it verifies checksums, manifest and signature, restores both parts, and compares every table, safeguard, sequence and file with the manifest;
   - note the row counts of `payment_requests`, `bank_balance_history`, `reconciliation_lines` and `audit_events`.
4. Run `npm run check:integrity` on the live database and keep the output. Every later check is compared with it.
5. Keep the version of the application that is running now. The old application and the new schema do not fit together (section 4).

Do not go on without a verified backup.

## 2. Migrate and verify

1. `node ops/migrate.mjs --status`: the pending list must be exactly what the release names. For this release:
   `20261123000000_company_activation`, `20261124000000_company_activation_corrections`, `20261124000100_company_repair_and_person_deactivation`, `20261124000200_person_deactivation_hardening`, and for Phase 2 `20261125000000_destination_structure`, `20261125000100_destination_routes`, `20261125000200_current_destinations`,
   `20261125000300_identifier_visibility`, `20261125000400_one_time_destinations`. Before any of them `ops/migrate.mjs` asks the release gate (DM13, `docs/payments-letters/07-finance-decision-register.md`): while payment details that were never verified or were rejected would become current, it applies nothing, and the earlier application goes on as it was. The third of these replaces the old control on payment details by the new one in a single transaction: there is no moment with neither.
2. `node ops/migrate.mjs`. Each migration and its line in `schema_migrations` are one transaction: it is applied whole, or not at all.
   Phase 1's migrations are separate transactions, so the ones before a failed one stay applied. The five destination migrations are **one** transaction: if one fails, none of the five is applied (`Nothing of these 5 migrations was applied`), and the database is as it was after Phase 1's.
   `MIGRATION_LOCK_TIMEOUT` (default `30s`) limits how long a migration waits for a table; when it runs out the migration applies nothing. Keep the website and worker stopped.
3. `--status` again: nothing pending.
4. `npm run check:integrity`, compared with section 1. Expected differences after this release: the new company checks appear. **"active company without …"**
   lists companies that were active before the rule of 24 November 2026 and never had the full setup. They stay active (Finance decision); repair them by
   adding the account or the people. Any other new violation is a failure. The restore drill accepts such a
   company only if it is on the approved list (section 7).
5. Company statuses are what they were; `activated_at` equals `created_at` for every company that existed; one `COMPANY_ACTIVATION_BACKFILLED` audit entry each.
6. Start the new application and worker. Sign in as an administrator; open Administration, Companies.

## 3. If a migration fails

The runner prints `FAILED` and the reason, and exits. That migration changed nothing.

1. Do not edit a migration that is applied anywhere, and do not edit `schema_migrations`. The runner refuses an applied migration whose text changed.
2. Keep the website and worker stopped. Save the output.
3. Find the cause. The pre-checks name it ("… already there; stopping before anything is changed", "… has not been applied").
4. Decide (section 4).

## 4. Decision points

| Situation | Decision |
|---|---|
| The cause is outside the migration and understood (a stray table, a lock, a full disk) | Remove the cause and run the migrator again. It goes on from the one that failed |
| The migration itself is wrong | A new corrective migration, tested on the disposable server. Meanwhile keep the site stopped, or restore |
| Applied, verified, but a fault shows before anyone has worked in the new version | Restore the verified backup (section 5) and start the previous application |
| A fault shows **after** people have worked in the new version | Prefer a corrective migration. Restoring loses everything recorded since the backup: payments, balance checks, approvals, activations. That loss is Finance's and the system owner's decision, in writing, after listing what would be lost |
| Only the application is faulty | Put a corrected application in place. Do **not** start the previous one on the new schema: editing a company calls a database function that no longer exists (it fails safely), and it has no Activate button |

Who decides: the named system owner, with Finance when any record would be lost.

## 5. Restore

1. Stop the website and worker.
2. **Keep the migrated database.** Rename it or leave it; never restore over it. It is the only record of what happened since the backup.
3. Check the dump against its checksum again.
4. Create a new, empty database. `pg_restore --no-owner --exit-on-error --dbname=… file.dump`. The three roles (`abig_app`, `abig_auth`, `abig_worker`) belong to
   the server, not the dump: on a new server create them first by running the migrator once on an empty database.
5. Unpack the files archive into a new storage folder, and keep the old one.

## 6. After a restore

Before anyone signs in:

1. Row counts equal those noted in section 1.
2. `npm run check:integrity` equals the output kept in section 1.
3. `node ops/verify-files.mjs` (with `MIGRATION_DATABASE_URL` and `STORAGE_DIR`): every file the database names is there with its recorded size and checksum. Files
   uploaded after the backup are missing, as their records are. Files missing before the backup are still missing: compare with its result then.
4. `node ops/migrate.mjs --status` shows what the restored version has. Decide whether to migrate forward again.
5. **Activation history:** each company's status, `activated_at`, `activated_by`, `activation_version` and its `COMPANY_…` audit entries are those of the backup.
6. **Financial records:** balances, reservations, balance log, approvals and reconciliation weeks are those of the backup. Compare every account with the bank:
   anything paid after the backup is missing here and must be entered again, from the kept database and the bank statement.
7. History is append-only: an `UPDATE` or `DELETE` on `audit_events` or `approval_events` is refused.
8. Point the application at the restored database, start it, and record who decided, when, which backup, and what was lost.

## 7. The approved list of known gaps

A company that was active before the activation rule without the full setup stays active (Finance decision CA7). The drill has to tell such a gap from one that appeared since,
or that a restore caused. Counting is not enough: one gap can go and another come, and a backup would record both without complaint. So each gap is named by company
and kind, and only a list the system owner approved counts.

1. `psql "$MIGRATION_DATABASE_URL" -qAt -F'|' -f ops/setup-gaps.sql` prints them: `gap|ACCOUNT|company id`, also `INPUTTER`, `VERIFIER`, `AUTHORIZER`, `THREE_PEOPLE`.
2. The system owner, with Finance, checks each line against what is known, and keeps the file with the date and their name in `#` comments. An uploaded file known to be lost
   can be added as `badfile|attachment|record id` (the manifest of the backup names it).
3. Its SHA-256 goes to a place apart from the file and from the backups, such as the password vault.
4. The drill is given both. One gap more, one less, another company, a changed list or no list: it fails. When a company has been repaired, take it off the list and approve the list again.

**What the manifest proves and what it does not.** It is taken in the same database snapshot as the dump and proves that what comes back is what was there. It does not say that what was there
is right: that is the integrity checks' and the approved list's work. Checksums find accidents; someone who can write the backup folder can recompute them, and only the signature
(`BACKUP_MANIFEST_KEY_FILE`, kept elsewhere) finds that.

## What the rehearsal does

| Step | Checked |
|---|---|
| Backup and proof | A custom-format dump is restored into a second database; every table's rows and every function, trigger, constraint, policy and grant match |
| Migrate | The real `ops/migrate.mjs`: pending list, applied once, second run does nothing; every other table unchanged; integrity checks |
| Release gate | Pending, then rejected, details above verified ones: nothing is applied, the status shows all nine pending, every row and safeguard is as before; after verified ones replaced them it goes on |
| Later failure | A stray function makes the third Phase 2 migration fail: the earlier ones stay, all of the old control is still there and none of the new one, the rest is not tried; after removing the cause it goes on |
| Failure | A stray table makes the second migration fail: exit 1, nothing of it remains, the first stays applied, the others are not tried; after removing the cause it goes on and the result is identical |
| Restore | The checksum, then the dump into a new database: rows and safeguards equal the pre-migration database, history append-only, and it migrates forward again |
| Later backup | After an activation, a deactivation and a reactivation: statuses, versions, audit history, balances and working safeguards come back |

| Uploaded files | The real `ops/backup.sh`: checksums proved, archive unpacked into a new folder, every file equal, compared with the restored database; a changed and a lost file are found |
| Backup and drill | `tests/backup-restore.test.ts`, with the real scripts: every way a backup may be missing, incomplete, malformed, changed or unsigned; a restored copy that differs, also with equal counts; an unsound database; gaps that are not exactly those approved. Nothing is left behind |

Not covered by the rehearsal: production volumes, encryption of backups (`BACKUP_GPG_RECIPIENT`), a different server, object storage other than a folder, and the time it takes.
