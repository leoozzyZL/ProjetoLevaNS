#!/usr/bin/env bash
# Only on a disposable CI cluster, with the one seeded test record.
set -euo pipefail
umask 077
[[ ${CI:-} == true && $PGHOST == localhost ]] || exit 2
work=$(mktemp -d)
export GNUPGHOME="$work/gnupg" BACKUP_DIR="$work/export" PGSERVICEFILE="$work/service"
mkdir -m 700 "$GNUPGHOME" "$BACKUP_DIR"
trap 'gpgconf --kill gpg-agent || true; rm -rf -- "$work"' EXIT
printf '[fixture]\ndbname=postgres\nhost=localhost\n' > "$PGSERVICEFILE"
gpg --batch --pinentry-mode loopback --passphrase '' --quick-generate-key 'Temporary fixture <qa@example.invalid>' rsa2048 encr 1d
BACKUP_RECIPIENT=$(gpg --batch --with-colons --list-keys | awk -F: '$1=="fpr" {print $10;exit}')
export BACKUP_RECIPIENT
file=$(PGSERVICE=fixture bash scripts/backup-launch.sh --local-encrypted)
test "$(find "$BACKUP_DIR" -type f | wc -l)" -eq 1
# Recover just the app data in an isolated restored schema with matching dummy identities.
psql -v ON_ERROR_STOP=1 -d restore_check -c 'delete from leva_private.ride_events; delete from leva_private.rides; delete from leva_private.ride_quotes; delete from leva_private.ride_members; delete from leva_private.natal_waitlist'
# Only reset the synthetic audit copy inside the isolated CI database.
psql -v ON_ERROR_STOP=1 -d restore_check -c 'begin; alter table leva_private.action_log disable trigger protect_log; truncate leva_private.action_log; alter table leva_private.action_log enable trigger protect_log; commit;'
gpg --batch --decrypt "$file" | pg_restore --exit-on-error --single-transaction --data-only -d restore_check
psql -v ON_ERROR_STOP=1 -d restore_check -c "do \$\$begin assert (select count(*) from leva_private.natal_waitlist)=1;end\$\$;"
