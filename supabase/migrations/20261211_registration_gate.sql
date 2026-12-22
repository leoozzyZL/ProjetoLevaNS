begin;
-- Only on the dedicated prelaunch project. No changes to existing accounts.
create function leva_private.require_registration_open()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select from leva_private.registration where accepting for share) then
    raise exception 'registration paused' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function leva_private.require_registration_open() from public, anon, authenticated;
create trigger natal_registration_gate before insert on auth.users
for each row execute function leva_private.require_registration_open();
commit;
