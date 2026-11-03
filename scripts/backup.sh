#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${MEDIA_BACKUP_RECIPIENT:?Set an age encryption recipient}"
directory="${1:?Choose a backup directory}"
mkdir -p "$directory"
directory="$(realpath "$directory")"
temporary="$(mktemp -d "$directory/.foxytail-backup.XXXXXXXX")"
cleanup() {
    if [[ -d "$temporary" ]]; then
        rm -f -- "$temporary/database.dump.age" "$temporary/identity.tar.age" "$temporary/checksums.txt"
        rmdir -- "$temporary"
    fi
}
trap cleanup EXIT
docker compose exec -T db pg_dump -U postgres -d foxytail --format=custom | age -r "$MEDIA_BACKUP_RECIPIENT" -o "$temporary/database.dump.age"
tar -cf - secrets .env | age -r "$MEDIA_BACKUP_RECIPIENT" -o "$temporary/identity.tar.age"
(cd "$temporary"; sha256sum database.dump.age identity.tar.age > checksums.txt)
snapshot="$directory/backup-$(date -u +%Y%m%dT%H%M%SZ)-$(openssl rand -hex 8)"
test ! -e "$snapshot"
mv -T -- "$temporary" "$snapshot"
printf '%s\n' "$snapshot"
