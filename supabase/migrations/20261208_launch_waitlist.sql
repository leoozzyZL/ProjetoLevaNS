begin;
do $$ begin
 if to_regclass('public.leva_profiles') is not null then
   raise exception 'Use bancos separados para a demonstração e a lista pública.';
 end if;
end $$;
-- No public table, no client supplied user id or approval flags.
create schema if not exists leva_private;
revoke all on schema leva_private from public, anon, authenticated;
create table leva_private.registration (
  singleton boolean primary key default true check(singleton),
  accepting boolean not null default false
);
insert into leva_private.registration default values;
alter table leva_private.registration enable row level security;
revoke all on leva_private.registration from public, anon, authenticated;
create table leva_private.natal_waitlist (
  account uuid primary key references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  notice_version text not null default 'natal-v1'
);
alter table leva_private.natal_waitlist enable row level security;
revoke all on leva_private.natal_waitlist from public, anon, authenticated;

create function public.natal_waitlist(action text default 'status')
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null or not exists (
    select 1 from auth.users u where u.id = caller and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
  ) then
    raise exception 'confirmed account required' using errcode = '42501';
  end if;
  case action
    when 'join' then
      if not exists (select from leva_private.registration where accepting for share) then
        raise exception 'registration paused' using errcode = 'P0001';
      end if;
      insert into leva_private.natal_waitlist(account) values (caller) on conflict do nothing;
    when 'leave' then
      delete from leva_private.natal_waitlist where account = caller;
    when 'status' then null;
    else raise exception 'invalid action' using errcode = '22023';
  end case;
  return exists (select from leva_private.natal_waitlist where account = caller);
end;
$$;
revoke all on function public.natal_waitlist(text) from public, anon, authenticated;
grant execute on function public.natal_waitlist(text) to authenticated;
-- Minimal public readiness signal for builds. Never return subscriber data.
create function public.natal_launch_status() returns text
language sql stable security definer set search_path='' as $$
  select case
    when to_regclass('public.leva_profiles') is not null then 'invalid'
    when accepting then 'open' else 'paused' end
  from leva_private.registration where singleton
$$;
revoke all on function public.natal_launch_status() from public;
grant execute on function public.natal_launch_status() to anon, authenticated;
commit;
