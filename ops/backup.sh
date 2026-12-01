#!/usr/bin/env bash
# Daily backup: database dump, uploaded files, and a manifest of what both hold, with checksums and retention.
#   MIGRATION_DATABASE_URL=... BACKUP_DIR=/var/backups/abig STORAGE_DIR=/var/lib/abig/storage ./ops/backup.sh
# Optional: BACKUP_GPG_RECIPIENT=key-id encrypts the dump and the files; BACKUP_KEEP_DAYS (default 30);
#           BACKUP_MANIFEST_KEY_FILE=file with a secret kept apart from the backups: signs the manifest, so that a changed one is noticed.
# Any step that fails ends the run with an error: a backup without its manifest is not a verifiable backup. Needs bash 4, psql and pg_dump 18.
set -euo pipefail
: "${MIGRATION_DATABASE_URL:?set MIGRATION_DATABASE_URL}" "${BACKUP_DIR:?set BACKUP_DIR}"
HERE=$(cd "$(dirname "$0")" && pwd)
native() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }   # how psql wants a path (Windows only)
fail() { echo "BACKUP FAILED: $*" >&2; exit 1; }
STAMP=$(date -u +%Y%m%dT%H%M%SZ); mkdir -p "$BACKUP_DIR"; umask 077
DB="$BACKUP_DIR/abig-db-$STAMP.dump"; FILES="$BACKUP_DIR/abig-files-$STAMP.tar.gz"; MANIFEST="$BACKUP_DIR/abig-manifest-$STAMP.txt"
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT

# 1. The dump and the facts about it come from one snapshot: what is written meanwhile is in neither.
coproc PSQL { psql -X -qAt -v ON_ERROR_STOP=1 "$MIGRATION_DATABASE_URL" 2>"$WORK/psql.err"; }
PSQL_PID_SAVED=$PSQL_PID; OUT=${PSQL[0]}; IN=${PSQL[1]}
say() { printf '%s\n' "$1" >&"$IN" || fail "the database connection ended: $(cat "$WORK/psql.err")"; }
say "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;"
# Sequences are outside snapshots: read first, so that the dump can only be equal or ahead.
say "\\o '$(native "$WORK/sequences")'"
say "SELECT 'sequence', schemaname || '.' || sequencename, coalesce(last_value, 0) FROM pg_sequences WHERE schemaname = 'public' ORDER BY 2;"
say "\\o"
say "SELECT pg_export_snapshot();"
IFS= read -r -t 60 SNAPSHOT <&"$OUT" || fail "no snapshot: $(cat "$WORK/psql.err")"; SNAPSHOT=${SNAPSHOT%$'\r'}
[ -n "$SNAPSHOT" ] || fail "no snapshot: $(cat "$WORK/psql.err")"
pg_dump --format=custom --no-owner --snapshot="$SNAPSHOT" --file="$DB" "$MIGRATION_DATABASE_URL" || fail "pg_dump"
say "\\o '$(native "$WORK/facts")'"
say "\\i '$(native "$HERE/backup-manifest.sql")'"
say "\\o"
say "COMMIT;"
say "\\q"
wait "$PSQL_PID_SAVED" || fail "the manifest could not be read from the database: $(cat "$WORK/psql.err")"
tr -d '\r' < "$WORK/sequences" > "$WORK/seq"
[ -s "$WORK/facts" ] || fail "the manifest is empty"

# 2. The uploaded files, and what the archive really holds (read back from it).
: > "$WORK/files"
if [ -n "${STORAGE_DIR:-}" ]; then
  [ -d "$STORAGE_DIR" ] || fail "STORAGE_DIR is not a folder: $STORAGE_DIR"
  tar -C "$STORAGE_DIR" -czf "$FILES" . || fail "the files archive"
  mkdir "$WORK/unpacked"; tar -C "$WORK/unpacked" -xzf "$FILES" || fail "the files archive cannot be read back"
  ( cd "$WORK/unpacked" && find . -type f -print0 | LC_ALL=C sort -z | while IFS= read -r -d '' f; do printf 'file|%s|%s|%s\n' "${f#./}" "$(wc -c < "$f" | tr -d ' ')" "$(sha256sum < "$f" | cut -d' ' -f1)"; done ) > "$WORK/files"
fi

# 3. The manifest. Its first line names its form, its last line says how many lines come before it.
{
  echo "abig-backup-manifest|2"; echo "stamp|$STAMP"
  echo "dump|$(sha256sum < "$DB" | cut -d' ' -f1)"
  if [ -f "$FILES" ]; then echo "archive|$(sha256sum < "$FILES" | cut -d' ' -f1)"; else echo "archive|none"; fi
  cat "$WORK/seq"
  tr -d '\r' < "$WORK/facts" | awk -F'|' '$1=="section"{c=1; next} c{print "check|" $0; next} {print}'
  cat "$WORK/files"
} > "$WORK/manifest"
# Records whose file is missing or different already now: they need attention, and can only be accepted on the approved list (docs/RECOVERY.md).
awk -F'|' '$1=="file"{f[$2]=$3 "|" $4} $1=="named"{n[$3]=$2; k[$3]=$4; w[$3]=$5 "|" $6} END{for (i in n) if (f[k[i]] != w[i]) print "badfile|" n[i] "|" i}' "$WORK/manifest" | LC_ALL=C sort > "$WORK/bad"
[ "$(head -c 1 "$WORK/files" | wc -c)" -eq 0 ] && [ ! -f "$FILES" ] || cat "$WORK/bad" >> "$WORK/manifest"
grep -q '^table|' "$WORK/manifest" && grep -q '^safeguards|' "$WORK/manifest" && grep -q '^check|' "$WORK/manifest" || fail "the manifest is incomplete"
{ cat "$WORK/manifest"; echo "end|$(wc -l < "$WORK/manifest" | tr -d ' ')"; } > "$MANIFEST"
if [ -n "${BACKUP_MANIFEST_KEY_FILE:-}" ]; then
  [ -s "$BACKUP_MANIFEST_KEY_FILE" ] || fail "BACKUP_MANIFEST_KEY_FILE is empty or missing"
  openssl dgst -sha256 -hmac "$(cat "$BACKUP_MANIFEST_KEY_FILE")" < "$MANIFEST" | sed 's/^.*= *//' > "$MANIFEST.sig"
fi

# 4. Encryption, checksums, retention.
if [ -n "${BACKUP_GPG_RECIPIENT:-}" ]; then
  for f in "$DB" "$FILES"; do if [ -f "$f" ]; then gpg --batch --yes --trust-model always -r "$BACKUP_GPG_RECIPIENT" -o "$f.gpg" -e "$f" || fail "encryption"; rm -f "$f"; fi; done
fi
( cd "$BACKUP_DIR" && sha256sum abig-*-"$STAMP"* > "SHA256SUMS-$STAMP" )
find "$BACKUP_DIR" -type f -name 'abig-*' -mtime +"${BACKUP_KEEP_DAYS:-30}" -delete
find "$BACKUP_DIR" -type f -name 'SHA256SUMS-*' -mtime +"${BACKUP_KEEP_DAYS:-30}" -delete
echo "Backup written: $STAMP"; ls -1 "$BACKUP_DIR" | grep "$STAMP"
G=$(grep -c '^gap|' "$MANIFEST" || true); B=$(grep -c '^badfile|' "$MANIFEST" || true); V=$(awk -F'|' '$1=="check" && $3>0 && $2 !~ /^active company without (an active bank account|a person who can|three different people)/{n++} END{print n+0}' "$MANIFEST")
if [ "$G" -gt 0 ]; then echo "Note: $G company setup gap(s) in the database."; fi
if [ "$B" -gt 0 ]; then echo "WARNING: $B uploaded file(s) that records name are missing or different."; fi
if [ "$V" -gt 0 ]; then echo "WARNING: $V integrity check(s) are above zero. The backup is complete, but look into them now."; fi
