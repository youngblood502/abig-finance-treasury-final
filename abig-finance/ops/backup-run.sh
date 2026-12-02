#!/usr/bin/env bash
# Entry point of the `backup` service (ops/backup.Dockerfile): one backup with ops/backup.sh, then, if the backup is not encrypted, the restore drill on it.
#   docker compose --env-file .env.production --profile backup run --rm backup
#
# /run/abig (BACKUP_KEYS_DIR on the host, read-only):
#   manifest.key         required. Signs the manifest; keep a copy in the password vault, apart from the backups.
#   backup-public.asc    optional. A GPG PUBLIC key: when present, the dump and the files archive are encrypted to it. The private key never comes to the server,
#                        so encrypted backups are drilled where that key is (docs/PRODUCTION-INSTALL-AND-UPDATE.md, section 7).
# Writes LAST-RESULT in the backup folder: "ok <stamp> ..." or "FAILED <time> ...", for monitoring.
set -uo pipefail
KEYS=/run/abig; RESULT="$BACKUP_DIR/LAST-RESULT"
failed() { echo "FAILED $(date -u +%Y-%m-%dT%H:%M:%SZ) $*" > "$RESULT"; echo "BACKUP RUN FAILED: $*" >&2; exit 1; }
[ -s "$KEYS/manifest.key" ] || failed "no manifest key at BACKUP_KEYS_DIR/manifest.key"
export BACKUP_MANIFEST_KEY_FILE="$KEYS/manifest.key"

unset BACKUP_GPG_RECIPIENT
if [ -s "$KEYS/backup-public.asc" ]; then
  export GNUPGHOME; GNUPGHOME=$(mktemp -d); chmod 700 "$GNUPGHOME"
  gpg --batch --quiet --import "$KEYS/backup-public.asc" || failed "the GPG public key cannot be imported"
  BACKUP_GPG_RECIPIENT=$(gpg --batch --with-colons --list-keys | awk -F: '$1=="fpr"{print $10; exit}'); export BACKUP_GPG_RECIPIENT
  [ -n "$BACKUP_GPG_RECIPIENT" ] || failed "no key found in backup-public.asc"
fi

OUT=$(bash /app/ops/backup.sh 2>&1); CODE=$?; echo "$OUT"
[ $CODE -eq 0 ] || failed "backup.sh exited $CODE: $(echo "$OUT" | tail -1)"
STAMP=$(echo "$OUT" | sed -n 's/^Backup written: //p')
WARN=$(echo "$OUT" | grep -c '^WARNING' || true)

if [ -n "${BACKUP_GPG_RECIPIENT:-}" ]; then
  echo "ok $STAMP encrypted (drill: run it where the private key is) warnings=$WARN" > "$RESULT"; exit 0
fi
DRILL=$(bash /app/ops/restore-drill.sh 2>&1); CODE=$?; echo "$DRILL"
[ $CODE -eq 0 ] || failed "backup $STAMP written, but the restore drill failed ($CODE): $(echo "$DRILL" | grep 'DRILL FAILED' | tail -1)"
echo "ok $STAMP drill-passed warnings=$WARN" > "$RESULT"
