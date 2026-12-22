#!/usr/bin/env bash
# Local only. No network destination, secrets in arguments, or automatic pruning.
set -euo pipefail
umask 077
[[ ${1:-} == --local-encrypted && $# == 1 ]] || { echo 'Backup desligado. Consulte RECUPERACAO.md.' >&2; exit 2; }
: "${BACKUP_DIR:?Defina uma pasta privada fora do projeto}"
: "${BACKUP_RECIPIENT:?Informe a impressão digital completa da chave pública}"
: "${PGSERVICE:?Configure o serviço PostgreSQL da lista de lançamento}"
[[ $BACKUP_RECIPIENT =~ ^[A-Fa-f0-9]{40}$ ]] || { echo 'Identificador de chave inválido.' >&2; exit 2; }
out=$(realpath -e -- "$BACKUP_DIR")
root=$(realpath "$(dirname "$0")/..")
[[ $out != "$root" && $out != "$root/"* && -d $out && -O $out && $(stat -c %a "$out") == 700 ]] || { echo 'Use uma pasta própria com modo 700 fora do projeto.' >&2; exit 2; }
gpg --batch --list-keys "$BACKUP_RECIPIENT" >/dev/null
[[ $(psql -X -w -At -v ON_ERROR_STOP=1 -c "select public.natal_launch_status() in ('paused','open') and to_regclass('public.leva_profiles') is null") == t ]] || { echo 'Origem recusada.' >&2; exit 1; }
partial=$(mktemp "$out/.leva-XXXXXXXX")
trap 'rm -f -- "$partial"' EXIT
# Content only. Restore Auth and schema separately; never copy live tokens or MFA secrets.
pg_dump --no-password --format=custom --data-only --strict-names \
  --table=leva_private.natal_waitlist --table=leva_private.driver_candidates \
  --table=leva_private.driver_reviews --table=leva_private.ride_members \
  --table=leva_private.ride_quotes --table=leva_private.rides --table=leva_private.ride_events \
  --table=leva_private.ride_bills --table=leva_private.charge_intents \
  --table=leva_private.payment_ledger --table=leva_private.payment_receipts --table=leva_private.action_log |
  gpg --batch --no-auto-key-locate --trust-model always --encrypt --recipient "$BACKUP_RECIPIENT" > "$partial"
[[ -s $partial ]]
file="$out/levanos-$(date -u +%Y%m%dT%H%M%SZ)-${partial##*-}.dump.gpg"
ln -- "$partial" "$file"
printf '%s\n' "$file"
