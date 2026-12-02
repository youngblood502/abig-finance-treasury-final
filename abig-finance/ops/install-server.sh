#!/usr/bin/env bash
# Guided FIRST installation of the Payment Management System (PMS) on one Ubuntu server, with Docker Compose (docker-compose.yml). Safe to run again until the site is up.
#
#   cd <application folder>   (the root of a clone of the app repository, or abig-finance/ in the parent working repository)
#   sudo bash ops/install-server.sh
#
# It asks its questions first, then checks the server, creates .env.production with new random secrets (or uses the one that is there), builds the
# images, starts the database, applies the migrations, creates the first system administrator, starts the website, worker and HTTPS proxy, and checks
# that the site answers.
#
# Without questions (all answers from the environment):
#   sudo APP_DOMAIN=finance.example.com ADMIN_EMAIL=you@company.com ADMIN_NAME="Your Name" [SMTP_URL=...] [MAIL_FROM=...] bash ops/install-server.sh --yes
#
# It never loads demo data and never prints a secret except the administrator's temporary password (once). It changes nothing on a running
# installation, and refuses to apply new migrations to a database that already has people: that is an update, which needs a verified backup first
# (docs/PRODUCTION-INSTALL-AND-UPDATE.md §8).
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_FILE=.env.production
YES=0
for a in "$@"; do case "$a" in --yes) YES=1 ;; -h|--help) sed -n '2,17p' "$0"; exit 0 ;; *) echo "Unknown option: $a (use --yes or --help)" >&2; exit 2 ;; esac; done

say()  { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
ok()   { printf '    ok: %s\n' "$*"; }
warn() { printf '    WARNING: %s\n' "$*"; }
die()  { printf '\n\033[1mINSTALL STOPPED:\033[0m %s\n' "$*" >&2; exit 1; }
yesno() { # yesno "question" default(y|n)
  [ "$YES" = 1 ] && { [ "$2" = y ]; return; }
  local ans; read -r -p "    $1 [$( [ "$2" = y ] && echo Y/n || echo y/N )] " ans || ans=; ans=${ans:-$2}; [[ "$ans" =~ ^[Yy] ]]
}
ask() { # ask VAR "question" [default]: keeps a value already in the environment
  local var=$1 q=$2 def=${3:-} ans
  [ -n "${!var:-}" ] && return
  if [ "$YES" = 1 ]; then [ -n "$def" ] || die "$var is required with --yes."; printf -v "$var" '%s' "$def"; return; fi
  read -r -p "    $q${def:+ [$def]}: " ans || ans=; printf -v "$var" '%s' "${ans:-$def}"
}
dc() { docker compose --env-file "$ENV_FILE" "$@"; }
# One value of .env.production, without surrounding single quotes or a Windows line ending. Empty when it is not there.
envval() { { grep -E "^$1=" "$ENV_FILE" || true; } | tail -1 | cut -d= -f2- | tr -d '\r' | sed -e "s/^'//" -e "s/'$//"; }
health() { local id; id=$(dc ps -q "$1" 2>/dev/null || true); [ -n "$id" ] && docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || echo missing; }
asroot() { if [ "$(id -u)" = 0 ]; then "$@"; elif command -v sudo >/dev/null; then sudo "$@"; else die "this step needs root: run the installer with sudo."; fi; }
sql() { dc exec -T db psql -X -U postgres -d abig -tAc "$1" | tr -d '[:space:]'; }
SUDO=; [ "$(id -u)" = 0 ] && [ -n "${SUDO_USER:-}" ] && SUDO="sudo "   # how the printed commands must be run (the env file is readable by its owner only)

[ "$YES" = 1 ] || [ -t 0 ] || die "no terminal to ask questions in. Run it in a terminal, or answer from the environment with --yes (see --help)."

# ---------------------------------------------------------------- 1. The server
say "1/7 Checking the server"
[ "$(uname -s)" = Linux ] || die "this installer is for a Linux server. On a developer PC use: node ops/setup-dev.mjs"
[ -f docker-compose.yml ] && [ -f Dockerfile ] && [ -f Caddyfile ] && [ -d prisma/migrations ] || die "run it from the application folder (the root of a clone of the app repository, or abig-finance/ in the parent working repository): the folder with docker-compose.yml, Dockerfile, Caddyfile and prisma/migrations."
[ -r /etc/os-release ] && . /etc/os-release && { [ "${ID:-}" = ubuntu ] && ok "${PRETTY_NAME:-Ubuntu}" || warn "this is ${PRETTY_NAME:-not Ubuntu}; the installer is written for Ubuntu Server LTS but only needs Docker."; }

missing=()
command -v docker  >/dev/null || missing+=(docker.io docker-compose-v2)
command -v docker  >/dev/null && ! docker compose version >/dev/null 2>&1 && dpkg -s docker.io >/dev/null 2>&1 && missing+=(docker-compose-v2)
command -v openssl >/dev/null || missing+=(openssl)
command -v curl    >/dev/null || missing+=(curl)
if [ "${#missing[@]}" -gt 0 ]; then
  command -v apt-get >/dev/null || die "missing: ${missing[*]}. Install them, then run this again."
  echo "    Missing: ${missing[*]}"
  yesno "Install them now with apt (Ubuntu packages)?" y || die "install ${missing[*]} (Docker: https://docs.docker.com/engine/install/ubuntu/), then run this again."
  asroot apt-get update -q || die "apt-get update failed; read the messages above."
  asroot apt-get install -y -q "${missing[@]}" || die "installing ${missing[*]} failed; read the messages above."
fi
docker compose version >/dev/null 2>&1 || die "the Docker Compose plugin is missing ('docker compose'). With Ubuntu's docker.io: sudo apt-get install docker-compose-v2; with Docker's own packages: sudo apt-get install docker-compose-plugin"
if command -v systemctl >/dev/null; then
  systemctl is-enabled docker >/dev/null 2>&1 || asroot systemctl enable docker >/dev/null 2>&1 || true   # so the site comes back after a reboot
  systemctl is-active  docker >/dev/null 2>&1 || asroot systemctl start  docker >/dev/null 2>&1 || true
fi
docker info >/dev/null 2>&1 || die "cannot talk to Docker. Run the installer with sudo (or as a member of the 'docker' group), and check: sudo systemctl status docker"
ok "$(docker --version | cut -d, -f1), Compose $(docker compose version --short 2>/dev/null || echo v2)"

# Building the website needs memory and disk: warnings only.
mem=$(awk '/^(MemTotal|SwapTotal):/{s+=$2} END{print int(s/1024)}' /proc/meminfo 2>/dev/null || echo 0)
[ "$mem" -ge 1800 ] || warn "only ${mem} MB of memory and swap. Building the website needs about 2 GB; add swap if the build stops with 'Killed'."
disk=$(df -Pm "$(docker info -f '{{.DockerRootDir}}' 2>/dev/null || echo /)" 2>/dev/null | awk 'NR==2{print $4}' || echo 0)
[ "${disk:-0}" -ge 5000 ] || warn "only ${disk:-?} MB free for Docker. The images need about 3 GB, plus room for the database and uploaded files."

if [ -f "$ENV_FILE" ] && [ "$(health app)" = healthy ]; then
  ok "PMS is already installed and running here: nothing was changed."
  dc ps
  echo
  echo "    To update it, follow docs/PRODUCTION-INSTALL-AND-UPDATE.md §8 (a verified backup comes first)."
  exit 0
fi

# ---------------------------------------------------------------- 2. Configuration
say "2/7 Configuration ($ENV_FILE)"
if [ -f "$ENV_FILE" ]; then
  ok "using the existing $ENV_FILE (nothing in it is changed)"
else
  # The database volume keeps the passwords it was created with: new ones in a new file would no longer open it.
  project=${COMPOSE_PROJECT_NAME:-$(basename "$PWD" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9_-')}
  if [ -n "$(docker volume ls -q --filter "label=com.docker.compose.project=$project" --filter label=com.docker.compose.volume=dbdata)" ]; then
    die "$ENV_FILE is missing, but this server already has a PMS database (volume ${project}_dbdata). New passwords would not open it.
    Put the original $ENV_FILE back from your password vault, then run this again. (The database is left untouched.)"
  fi
  ask APP_DOMAIN "Web address of the site, without https:// (e.g. finance.yourcompany.com, or the server's IP address if there is no domain yet)"
  APP_DOMAIN=${APP_DOMAIN#https://}; APP_DOMAIN=${APP_DOMAIN#http://}; APP_DOMAIN=${APP_DOMAIN%%/*}; APP_DOMAIN=$(printf '%s' "$APP_DOMAIN" | tr '[:upper:]' '[:lower:]')
  [[ "$APP_DOMAIN" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || die "'$APP_DOMAIN' is not a host name like finance.example.com."
  # An IP address or a name without a public DNS entry cannot get a Let's Encrypt certificate: Caddy issues its own (TLS_MODE=internal).
  if [ -z "${TLS_MODE:-}" ]; then if [[ "$APP_DOMAIN" =~ ^[0-9.]+$ ]]; then TLS_MODE=internal; else TLS_MODE=public; fi; fi
  ask ADMIN_EMAIL "First administrator's email address"
  [[ "$ADMIN_EMAIL" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] || die "'$ADMIN_EMAIL' is not an email address."
  ask ADMIN_NAME "First administrator's full name"
  [ -n "$ADMIN_NAME" ] || die "a name is required."
  if [ -z "${SMTP_URL:-}" ] && [ "$YES" = 0 ]; then
    echo "    Mail server for notifications, e.g. smtps://user:password@smtp.example.com:465"
    echo "    (optional: press Enter to skip; an administrator can set it later under Administration > Email)"
    read -r -p "    SMTP_URL: " SMTP_URL || SMTP_URL=
  fi
  SMTP_URL=${SMTP_URL:-}
  [ -z "$SMTP_URL" ] || [[ "$SMTP_URL" =~ ^smtps?:// ]] || die "SMTP_URL must start with smtp:// or smtps://."
  ask MAIL_FROM "Sender of notification emails" "${BRAND_ORG_ABBREVIATION:-${BRAND_ORG_NAME:-ABIG}} ${BRAND_SHORT_NAME:-PMS} <no-reply@$APP_DOMAIN>"
  [[ "$SMTP_URL$MAIL_FROM" != *"'"* ]] || die "SMTP_URL and MAIL_FROM must not contain a single quote."
  # Passwords in hex: they go into connection URLs, where / + @ : would break them. Keys: 32 random bytes, base64, as the application requires.
  # Single quotes keep Compose from reading $ or # in the mail values.
  umask 077
  tmp=$(mktemp "$ENV_FILE.XXXXXX")
  {
    echo "# Created by ops/install-server.sh on $(date -u +%Y-%m-%dT%H:%MZ). Never commit this file. Keep a copy in your password vault."
    echo "APP_DOMAIN=$APP_DOMAIN"
    echo "TLS_MODE=$TLS_MODE"
    echo
    echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
    echo "APP_DB_PASSWORD=$(openssl rand -hex 24)"
    echo "AUTH_DB_PASSWORD=$(openssl rand -hex 24)"
    echo "WORKER_DB_PASSWORD=$(openssl rand -hex 24)"
    echo "# LOSING THIS LOCKS EVERYONE'S TWO-STEP SETUP AND MAKES ID AND ACCOUNT NUMBERS UNREADABLE."
    echo "APP_ENCRYPTION_KEY=$(openssl rand -base64 32)"
    echo "MAIL_ENCRYPTION_KEY=$(openssl rand -base64 32)"
    echo
    echo "SMTP_URL='$SMTP_URL'"
    echo "MAIL_FROM='$MAIL_FROM'"
  } > "$tmp"
  chmod 600 "$tmp" && mv "$tmp" "$ENV_FILE"
  umask 022
  ok "created $ENV_FILE with new random passwords and keys (readable by $(id -un) only)"
  echo
  echo "    >>> Save a copy of $(pwd)/$ENV_FILE in your password vault NOW. <<<"
  echo "    APP_ENCRYPTION_KEY cannot be recovered; without it encrypted data and two-step setups are lost."
  [ "$YES" = 1 ] || read -r -p "    Press Enter when it is saved... " _ || true
fi

empty=()
for v in APP_DOMAIN POSTGRES_PASSWORD APP_DB_PASSWORD AUTH_DB_PASSWORD WORKER_DB_PASSWORD APP_ENCRYPTION_KEY MAIL_ENCRYPTION_KEY; do [ -n "$(envval "$v")" ] || empty+=("$v"); done
[ "${#empty[@]}" -eq 0 ] || die "$ENV_FILE has no value for: ${empty[*]}. Fill them in (manual §6.1) and run this again."
for v in APP_ENCRYPTION_KEY MAIL_ENCRYPTION_KEY; do
  [ "$(printf '%s' "$(envval "$v")" | base64 -d 2>/dev/null | wc -c)" -eq 32 ] || die "$v in $ENV_FILE is not 32 bytes, base64 encoded (openssl rand -base64 32)."
done
[ "$(envval APP_ENCRYPTION_KEY)" != "$(envval MAIL_ENCRYPTION_KEY)" ] || die "APP_ENCRYPTION_KEY and MAIL_ENCRYPTION_KEY must be different."
for v in APP_DB_PASSWORD AUTH_DB_PASSWORD WORKER_DB_PASSWORD; do [ "$(envval "$v" | wc -c)" -gt 16 ] || die "$v must be at least 16 characters."; done
for v in POSTGRES_PASSWORD APP_DB_PASSWORD AUTH_DB_PASSWORD WORKER_DB_PASSWORD; do [[ "$(envval "$v")" != *[/@:?#%\$\'\"[:space:]]* ]] || die "$v contains a character that breaks the database connection URL (/ @ : ? # % \$ quotes or spaces). Use: openssl rand -hex 24"; done
[ "$(stat -c %a "$ENV_FILE")" = 600 ] || { chmod 600 "$ENV_FILE" && ok "$ENV_FILE made readable by its owner only"; }
DOMAIN=$(envval APP_DOMAIN)
ok "every required value is set"

# DNS and ports: warnings only, the site can still be started and checked locally.
if getent ahosts "$DOMAIN" >/dev/null 2>&1; then ok "$DOMAIN resolves to $(getent ahosts "$DOMAIN" | awk 'NR==1{print $1}') (it must be this server's public address)"
else warn "$DOMAIN does not resolve yet. HTTPS will only work once its DNS record points at this server."; fi
if command -v ss >/dev/null && ss -Hltn 2>/dev/null | awk '{print $4}' | grep -Eq '[:.](80|443)$' && [ -z "$(dc ps -q proxy 2>/dev/null || true)" ]; then
  warn "something on this server already listens on port 80 or 443 (e.g. Apache or nginx). Stop and disable it, or the HTTPS proxy cannot start."
fi

# ---------------------------------------------------------------- 3. Images
say "3/7 Building the application images (several minutes the first time)"
dc build || die "the build failed; read the messages above. 'Killed' means too little memory: add swap and run this again."
ok "images built"

# ---------------------------------------------------------------- 4. Database
say "4/7 Starting the database"
dc up -d db || die "the database container did not start. Look at: ${SUDO}docker compose --env-file $ENV_FILE logs db"
# Healthy can be reported while the image is still initialising a new database on its socket only; wait until it answers on the network too.
for i in $(seq 1 60); do
  [ "$(health db)" = healthy ] && dc exec -T db pg_isready -q -h 127.0.0.1 -U postgres -d abig 2>/dev/null && break; sleep 2
done
[ "$(health db)" = healthy ] || die "the database did not become ready. Look at: ${SUDO}docker compose --env-file $ENV_FILE logs db"
ok "PostgreSQL is ready (not reachable from outside this server)"

# ---------------------------------------------------------------- 5. Migrations
say "5/7 Building the database tables (migrations)"
people=0
[ "$(sql "SELECT to_regclass('public.users') IS NOT NULL")" = t ] && people=$(sql "SELECT count(*) FROM users WHERE email NOT LIKE '%@abig.invalid'")   # not the migrations' own system user
status=$(dc run --rm -T migrate node ops/migrate.mjs --status) || die "could not read the migration status. If it says 'password authentication failed for user \"postgres\"', POSTGRES_PASSWORD in $ENV_FILE is not the one this database was created with: put the original file back."
pending=$(printf '%s\n' "$status" | grep -c '^pending' || true)
if [ "$pending" -gt 0 ] && [ "${people:-0}" -gt 0 ]; then
  die "this database already has ${people} people and ${pending} new migration(s). That is an update, not an installation:
    follow docs/PRODUCTION-INSTALL-AND-UPDATE.md §8 (backup first). Nothing was changed."
fi
dc run --rm -T migrate || die "the migrations stopped; nothing of the failed one was applied. See the messages above and the manual §18.3."
ok "database is up to date ($(printf '%s\n' "$status" | grep -c '^\(applied\|pending\)') migrations)"

# ---------------------------------------------------------------- 6. First administrator
say "6/7 First system administrator"
admins=$(sql "SELECT count(*) FROM users WHERE is_system_admin AND is_active") || die "could not read the users table."
if [ "${admins:-0}" -gt 0 ]; then
  ok "an administrator already exists; none created"
else
  ask ADMIN_EMAIL "Administrator's email address"
  [[ "$ADMIN_EMAIL" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] || die "'$ADMIN_EMAIL' is not an email address."
  ask ADMIN_NAME "Administrator's full name"
  [ -n "$ADMIN_NAME" ] || die "a name is required."
  echo
  dc run --rm -T migrate node ops/bootstrap-admin.mjs "$ADMIN_EMAIL" "$ADMIN_NAME" || die "the administrator could not be created; see the message above."
  echo
  echo "    >>> Write down the temporary password above: it is shown only once. <<<"
  [ "$YES" = 1 ] || read -r -p "    Press Enter to continue... " _ || true
fi

# ---------------------------------------------------------------- 7. Website, worker, HTTPS
say "7/7 Starting the website, the background worker and the HTTPS proxy"
dc up -d app worker proxy || die "the services did not start. Look at: ${SUDO}docker compose --env-file $ENV_FILE logs"
for i in $(seq 1 60); do [ "$(health app)" = healthy ] && break; sleep 3; done
[ "$(health app)" = healthy ] || die "the website did not become healthy. Look at: ${SUDO}docker compose --env-file $ENV_FILE logs app"
ok "website is running"
if [ "$(health worker)" = running ]; then ok "worker is running"; else warn "the worker is not running. Look at: ${SUDO}docker compose --env-file $ENV_FILE logs worker"; fi
[ "$(health proxy)" = running ] || warn "the HTTPS proxy is not running (port 80 or 443 taken?). Look at: ${SUDO}docker compose --env-file $ENV_FILE logs proxy"

echo "    Waiting for the HTTPS certificate and checking https://$DOMAIN/api/health ..."
public=0
for i in $(seq 1 40); do if curl -fsS --max-time 5 "https://$DOMAIN/api/health" 2>/dev/null | grep -q '"ok"'; then public=1; break; fi; sleep 3; done
if [ "$public" = 1 ]; then ok "https://$DOMAIN answers {\"status\":\"ok\"}"
else
  warn "https://$DOMAIN does not answer yet. The site runs; usually DNS does not point here yet or ports 80/443 are closed."
  warn "Check the DNS record, the hosting provider's firewall (ports 80 and 443 open to everyone), and: ${SUDO}docker compose --env-file $ENV_FILE logs proxy"
  warn "Caddy keeps retrying the certificate by itself; nothing needs to be run again once DNS and ports are right."
fi

cat <<EOF

=====================================================================
 PMS is installed.

 Open:      https://$DOMAIN
 Sign in with the administrator's email and temporary password and choose a new password. Two-step verification is optional
 (account menu, Two-step sign-in); administrators are encouraged to turn it on.

 Still to do (guide: docs/PRODUCTION-INSTALL-AND-UPDATE.md):
  - Keep $ENV_FILE in your password vault.
  - Administration: companies, people, roles. Mail: Administration > Email > send a test.
  - Backups before go-live: §7. Security checklist: §11.

 Everyday commands (run in $(pwd)):
  status    ${SUDO}docker compose --env-file $ENV_FILE ps
  logs      ${SUDO}docker compose --env-file $ENV_FILE logs -f app worker proxy
  restart   ${SUDO}docker compose --env-file $ENV_FILE restart app worker
  NEVER     docker compose down -v   (deletes the database and every uploaded file)
=====================================================================
EOF
