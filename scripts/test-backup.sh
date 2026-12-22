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
# Start with the schema and closed gates only. Never disable audit protections.
db=(psql -X -v ON_ERROR_STOP=1 -d recovery_drill)
restore_fixture() {
  gpg --batch --decrypt "$1" >/dev/null || return 1
  gpg --batch --decrypt "$1" | pg_restore --exit-on-error --single-transaction --data-only -d recovery_drill
}
head -c 128 "$file" > "$work/truncated.gpg"
if restore_fixture "$work/truncated.gpg"; then echo "Invalid archive accepted"; exit 1; fi
# Missing driver must abort the entire restore, including the passenger's waitlist entry.
seed_identity() {
  "${db[@]}" -c "begin; update leva_private.registration set accepting=true;
    insert into auth.users(id,email_confirmed_at) values ('00000000-0000-4000-8000-0000000000$1',now());
    update leva_private.registration set accepting=false; commit;"
}
seed_identity 99
if restore_fixture "$file"; then echo "Missing Auth identity accepted"; exit 1; fi
"${db[@]}" -c 'do $$begin
 assert not exists(select from leva_private.natal_waitlist);
 assert not exists(select from leva_private.ride_members);
 assert not exists(select from leva_private.payment_ledger);
 assert not exists(select from leva_private.action_log where area<>$tag$registration$tag$);
end $$;'
seed_identity 98
restore_fixture "$file"
echo "Validated clean restore after corruption and missing identity tests"
