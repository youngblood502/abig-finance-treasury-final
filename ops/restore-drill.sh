#!/usr/bin/env bash
# Proves that the newest backup made by ops/backup.sh can be restored, and that what comes back is what was backed up. Changes nothing but a throw-away database.
# Run it monthly and after every change to the backup process.
#   ADMIN_DATABASE_URL=postgresql://postgres:pw@host:5432/postgres BACKUP_DIR=/var/backups/abig ./ops/restore-drill.sh
# Known gaps. A company that was active before the activation rule without the full setup stays active (Finance decision CA7). Such a gap is accepted only if the
# gaps in the backup are EXACTLY those on a list the system owner approved, and the list is the one that was approved:
#   SETUP_GAPS_APPROVED=file             lines gap|CODE|company-id (and badfile|kind|id for a file known to be missing); # starts a comment
#   SETUP_GAPS_APPROVED_SHA256=checksum  of that file, kept apart from it and from the backups
# A gap more, a gap less, another company, a changed list or no list: the drill fails. The backup never approves anything by itself.
# Other: BACKUP_MANIFEST_KEY_FILE (needed if the manifest is signed), DRILL_DB_PREFIX (default abig_restore_drill).
# Exit: 0 passed. 2 not called correctly. 3 the backup cannot be verified (missing, incomplete, changed). 4 it does not restore. 5 what came back is not what was
#       backed up. 6 an integrity check is above zero. 7 company setup gaps or missing files are not exactly those approved.
set -uo pipefail
stop() { local code=$1; shift; echo "DRILL FAILED ($code): $*"; exit "$code"; }
[ -n "${ADMIN_DATABASE_URL:-}" ] && [ -n "${BACKUP_DIR:-}" ] || stop 2 "set ADMIN_DATABASE_URL (the maintenance database, with CREATEDB rights) and BACKUP_DIR"
for t in psql pg_restore sha256sum awk diff tar; do command -v "$t" >/dev/null 2>&1 || stop 2 "$t is not installed"; done
HERE=$(cd "$(dirname "$0")" && pwd); cd "$BACKUP_DIR" 2>/dev/null || stop 2 "cannot open BACKUP_DIR"
native() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
WORK=$(mktemp -d); SCRATCH=""
cleanup() { [ -n "$SCRATCH" ] && psql -X "$ADMIN_DATABASE_URL" -qc "DROP DATABASE IF EXISTS $SCRATCH" >/dev/null 2>&1; rm -rf "$WORK"; }; trap cleanup EXIT

# ---- 1. Is this a whole, unchanged backup? ----
DUMP=$(ls -1 abig-db-*.dump 2>/dev/null | LC_ALL=C sort | tail -1)
[ -n "$DUMP" ] || stop 3 "no unencrypted dump in BACKUP_DIR (decrypt the .gpg file first)"
STAMP=${DUMP#abig-db-}; STAMP=${STAMP%.dump}; MANIFEST="abig-manifest-$STAMP.txt"; SUMS="SHA256SUMS-$STAMP"; ARCHIVE="abig-files-$STAMP.tar.gz"
NEWER=$(ls -1 abig-db-*.dump.gpg 2>/dev/null | LC_ALL=C sort | tail -1); NEWER=${NEWER#abig-db-}; NEWER=${NEWER%.dump.gpg}
if [ -n "$NEWER" ] && [[ "$NEWER" > "$STAMP" ]]; then stop 3 "the newest backup ($NEWER) is still encrypted; decrypt it first"; fi
[ -s "$MANIFEST" ] || stop 3 "the manifest $MANIFEST is missing or empty: without it nothing can be compared"
[ -s "$SUMS" ] || stop 3 "the checksums $SUMS are missing"
awk '{sub(/^\*/, "", $2); print $2}' "$SUMS" | grep -qx "$MANIFEST" || stop 3 "$SUMS does not cover the manifest"
while read -r sum name; do name=${name#\*}; if [ -f "$name" ]; then [ "$(sha256sum < "$name" | cut -d' ' -f1)" = "$sum" ] || stop 3 "$name is not the file that was written (checksum)"; elif [ "$name" != "$DUMP.gpg" ] && [ "$name" != "$ARCHIVE.gpg" ]; then stop 3 "$name is listed in $SUMS and missing"; fi; done < "$SUMS"
tr -d '\r' < "$MANIFEST" > "$WORK/manifest"
[ "$(head -1 "$WORK/manifest")" = "abig-backup-manifest|2" ] || stop 3 "the manifest is not of a known form"
[ "$(tail -1 "$WORK/manifest")" = "end|$(( $(wc -l < "$WORK/manifest") - 1 ))" ] || stop 3 "the manifest is incomplete (its last line does not count the lines before it)"
BAD=$(grep -nvE '^(abig-backup-manifest\|2|stamp\|[0-9TZ]+|dump\|[0-9a-f]{64}|archive\|([0-9a-f]{64}|none)|sequence\|[a-z0-9_.]+\|[0-9]+|table\|[a-z0-9_]+\|[0-9]+\|-?[0-9]+|safeguards\|[0-9a-f]{32}|named\|(attachment|logo|letter|letterhead)\|[0-9a-f-]{36}\|[0-9a-zA-Z._-]+\|[0-9]+\|[0-9a-f]{64}|gap\|[A-Z_]+\|[0-9a-f-]{36}|check\|[^|]+\|[0-9]+|file\|[^|]+\|[0-9]+\|[0-9a-f]{64}|badfile\|(attachment|logo|letter|letterhead)\|[0-9a-f-]{36}|end\|[0-9]+)$' "$WORK/manifest" | head -3)
[ -z "$BAD" ] || stop 3 "the manifest has lines that are not understood: $BAD"
[ "$(grep '^stamp|' "$WORK/manifest")" = "stamp|$STAMP" ] || stop 3 "the manifest belongs to another backup"
for k in table safeguards check dump archive; do grep -q "^$k|" "$WORK/manifest" || stop 3 "the manifest has no $k line"; done
[ "$(sha256sum < "$DUMP" | cut -d' ' -f1)" = "$(grep '^dump|' "$WORK/manifest" | cut -d'|' -f2)" ] || stop 3 "the dump is not the one the manifest describes"
A=$(grep '^archive|' "$WORK/manifest" | cut -d'|' -f2)
if [ "$A" != none ]; then [ -f "$ARCHIVE" ] || stop 3 "the files archive $ARCHIVE is missing (decrypt it first if it is encrypted)"; [ "$(sha256sum < "$ARCHIVE" | cut -d' ' -f1)" = "$A" ] || stop 3 "the files archive is not the one the manifest describes"; fi
if [ -f "$MANIFEST.sig" ] || [ -n "${BACKUP_MANIFEST_KEY_FILE:-}" ]; then
  [ -s "${BACKUP_MANIFEST_KEY_FILE:-/nonexistent}" ] || stop 3 "the manifest is signed; set BACKUP_MANIFEST_KEY_FILE to verify it"
  [ -s "$MANIFEST.sig" ] || stop 3 "a key is given and the manifest is not signed"
  [ "$(openssl dgst -sha256 -hmac "$(cat "$BACKUP_MANIFEST_KEY_FILE")" < "$MANIFEST" | sed 's/^.*= *//')" = "$(tr -d '\r\n' < "$MANIFEST.sig")" ] || stop 3 "the manifest's signature is wrong: it was changed, or the key is another one"
  SIGNED="its signature is right"
else SIGNED="it is not signed"; fi
echo "Backup $STAMP: files, checksums and manifest are whole; $SIGNED."

# ---- 2. Does it restore? ----
psql -X "$ADMIN_DATABASE_URL" -qAtc "SELECT 1" >/dev/null 2>"$WORK/err" || stop 2 "cannot reach the database server: $(cat "$WORK/err")"
MISSING=$(psql -X "$ADMIN_DATABASE_URL" -qAtc "SELECT string_agg(r, ', ') FROM unnest(ARRAY['abig_app','abig_auth','abig_worker']) r WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r)" | tr -d '\r')
[ -z "$MISSING" ] || stop 4 "the server has no role $MISSING: run ops/migrate.mjs once on an empty database of this server first"
SCRATCH="${DRILL_DB_PREFIX:-abig_restore_drill}_$(date -u +%s)_$$"; BASE="${ADMIN_DATABASE_URL%/*}"
psql -X "$ADMIN_DATABASE_URL" -qc "CREATE DATABASE $SCRATCH" 2>"$WORK/err" || { SCRATCH=""; stop 4 "cannot create the scratch database: $(cat "$WORK/err")"; }
echo "Restoring $DUMP into $SCRATCH ..."
pg_restore --no-owner --exit-on-error --dbname="$BASE/$SCRATCH" "$DUMP" 2>"$WORK/err" || stop 4 "pg_restore: $(head -c 2000 "$WORK/err")"

# ---- 3. Is what came back what was backed up? ----
psql -X -qAt "$BASE/$SCRATCH" -f "$(native "$HERE/backup-manifest.sql")" > "$WORK/facts.raw" 2>"$WORK/err" || stop 5 "the restored database cannot be read: $(head -c 2000 "$WORK/err")"
tr -d '\r' < "$WORK/facts.raw" | awk -F'|' '$1=="section"{c=1; next} c{print "check|" $0; next} {print}' > "$WORK/facts"
only() { grep -E "^($1)\|" "$2" | LC_ALL=C sort; }
PROBLEM=0
for k in table safeguards named gap check; do
  only "$k" "$WORK/manifest" > "$WORK/was"; only "$k" "$WORK/facts" > "$WORK/is"
  if ! diff "$WORK/was" "$WORK/is" > "$WORK/diff"; then PROBLEM=1; echo "  DIFFERENT: $k (< in the backup, > restored)"; grep '^[<>]' "$WORK/diff" | head -20 | sed 's/^/    /'; fi
done
psql -X -qAt "$BASE/$SCRATCH" -c "SELECT 'sequence|' || schemaname || '.' || sequencename || '|' || coalesce(last_value, 0) FROM pg_sequences WHERE schemaname = 'public'" | tr -d '\r' > "$WORK/seq"
grep '^sequence|' "$WORK/manifest" | while IFS='|' read -r _ name was; do is=$(awk -F'|' -v n="$name" '$2==n{print $3}' "$WORK/seq"); [ -n "$is" ] && [ "$is" -ge "$was" ] || echo "  DIFFERENT: sequence $name was $was, restored ${is:-missing}"; done > "$WORK/seqbad"; if [ -s "$WORK/seqbad" ]; then PROBLEM=1; cat "$WORK/seqbad"; fi
: > "$WORK/files"
if [ "$A" != none ]; then
  mkdir "$WORK/unpacked"; tar -C "$WORK/unpacked" -xzf "$ARCHIVE" 2>"$WORK/err" || stop 4 "the files archive cannot be unpacked: $(cat "$WORK/err")"
  ( cd "$WORK/unpacked" && find . -type f -print0 | LC_ALL=C sort -z | while IFS= read -r -d '' f; do printf 'file|%s|%s|%s\n' "${f#./}" "$(wc -c < "$f" | tr -d ' ')" "$(sha256sum < "$f" | cut -d' ' -f1)"; done ) > "$WORK/files"
  only file "$WORK/manifest" > "$WORK/was"; only file "$WORK/files" > "$WORK/is"
  if ! diff "$WORK/was" "$WORK/is" > "$WORK/diff"; then PROBLEM=1; echo "  DIFFERENT: uploaded files (< in the backup, > restored)"; grep '^[<>]' "$WORK/diff" | head -20 | sed 's/^/    /'; fi
  cat "$WORK/files" "$WORK/facts" | awk -F'|' '$1=="file"{f[$2]=$3 "|" $4} $1=="named"{n[$3]=$2; k[$3]=$4; w[$3]=$5 "|" $6} END{for (i in n) if (f[k[i]] != w[i]) print "badfile|" n[i] "|" i}' | LC_ALL=C sort > "$WORK/badfiles"
  only badfile "$WORK/manifest" > "$WORK/was"; if ! diff "$WORK/was" "$WORK/badfiles" >/dev/null; then PROBLEM=1; echo "  DIFFERENT: the list of missing or different uploaded files"; fi
else : > "$WORK/badfiles"; fi
[ "$PROBLEM" -eq 0 ] || stop 5 "what was restored is not what was backed up (above)"
T=$(grep -c '^table|' "$WORK/facts"); R=$(awk -F'|' '$1=="table"{n+=$3} END{print n+0}' "$WORK/facts"); F=$(wc -l < "$WORK/files" | tr -d ' ')
echo "Restored: $T tables with $R rows, $F uploaded file(s), and every function, trigger, constraint, policy and privilege, as backed up."

# ---- 4. Is what was backed up sound? ----
# The five setup checks, by their whole names. Nothing else can be a gap.
GAPCHECK='^active company without (an active bank account or wallet of its own|a person who can create requests [(]Inputter[)]|a person who can verify requests [(]Verifier[)]|a person who can authenticate requests [(]Authorizer[)]|three different people for the three steps)$'
awk -F'|' -v gap="$GAPCHECK" '$1=="check"{s="ok"; if ($3 != 0) s = ($2 ~ gap) ? "GAP" : "FAIL"; printf "  %-4s %s (%s)\n", s, $2, $3}' "$WORK/facts" > "$WORK/result"
echo "Integrity checks:"; cat "$WORK/result"
! grep -q '^  FAIL' "$WORK/result" || stop 6 "integrity checks are above zero (FAIL above)"
# The five must be there, and say exactly what the list of gaps says: two ways of counting the same thing.
SUM=$(awk -F'|' -v gap="$GAPCHECK" '$1=="check" && $2 ~ gap{n+=$3; k++} END{print n+0 "/" k+0}' "$WORK/facts"); G=$(grep -c '^gap|' "$WORK/facts" || true)
[ "$SUM" = "$G/5" ] || stop 6 "the five setup checks say $SUM (gaps/checks) and the list has $G gaps: they must agree"
cat <(only gap "$WORK/facts") "$WORK/badfiles" | LC_ALL=C sort > "$WORK/found"
if [ -n "${SETUP_GAPS_APPROVED:-}" ]; then
  [ -s "$SETUP_GAPS_APPROVED" ] || stop 7 "the approved list is missing or empty: $SETUP_GAPS_APPROVED"
  [ -n "${SETUP_GAPS_APPROVED_SHA256:-}" ] || stop 7 "SETUP_GAPS_APPROVED_SHA256 is not set: the list cannot be told from a changed one"
  [ "$(sha256sum < "$SETUP_GAPS_APPROVED" | cut -d' ' -f1)" = "$SETUP_GAPS_APPROVED_SHA256" ] || stop 7 "the approved list is not the one that was approved (checksum)"
  tr -d '\r' < "$SETUP_GAPS_APPROVED" | sed 's/[[:space:]]*#.*$//; /^[[:space:]]*$/d' > "$WORK/list"
  BAD=$(grep -nvE '^(gap\|[A-Z_]+\|[0-9a-f-]{36}|badfile\|(attachment|logo|letter|letterhead)\|[0-9a-f-]{36})$' "$WORK/list" | head -3); [ -z "$BAD" ] || stop 7 "the approved list has lines that are not understood: $BAD"
  LC_ALL=C sort "$WORK/list" > "$WORK/approved"; [ -z "$(uniq -d "$WORK/approved")" ] || stop 7 "the approved list names a gap twice"
else : > "$WORK/approved"; fi
if ! diff "$WORK/approved" "$WORK/found" > "$WORK/diff"; then
  echo "Company setup gaps and missing files (< approved and not found, > found and not approved):"; grep '^[<>]' "$WORK/diff" | sed 's/^/    /'
  if [ -z "${SETUP_GAPS_APPROVED:-}" ]; then stop 7 "there are gaps and no approved list (SETUP_GAPS_APPROVED)"; fi
  stop 7 "the gaps are not exactly those approved. Repair a new one; take a repaired one off the list and have the list approved again"
fi
echo "DRILL PASSED: the backup restores completely and its money checks are clean."
if [ -s "$WORK/found" ]; then echo "$(wc -l < "$WORK/found" | tr -d ' ') known gap(s), exactly as approved. They are no fault of the backup; repair them."; fi
exit 0
