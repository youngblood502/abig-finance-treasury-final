# The backup runner: ops/backup.sh and ops/restore-drill.sh with the PostgreSQL 18 client tools, run by the `backup` service of docker-compose.yml.
# Same PostgreSQL release as the database image, so pg_dump and pg_restore always match the server. Pinned by version and digest; update with docker-compose.yml.
FROM postgres:18.7-alpine3.24@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71
RUN apk add --no-cache bash gnupg openssl coreutils tar
WORKDIR /app
COPY ops/backup.sh ops/restore-drill.sh ops/backup-run.sh ops/*.sql ./ops/
ENTRYPOINT ["bash", "/app/ops/backup-run.sh"]
