begin;
-- One isolated test checkout. No access to the ride ledger or commercial gates.
create table public.pix_sandbox (
  singleton boolean primary key default true check (singleton),
  reference uuid not null unique default gen_random_uuid(),
  customer text not null check(customer ~ '^cus_[a-zA-Z0-9_-]+$'),
  account uuid references auth.users(id) on delete set null deferrable initially deferred,
  phase text not null default 'ready' check(phase in ('ready','issuing','pending','received')),
  payment text unique check(payment ~ '^pay_[a-zA-Z0-9_-]+$'),
  received_at timestamptz,
  check ((phase in ('ready','issuing')) = (payment is null)),
  check ((phase='received') = (received_at is not null))
);
alter table public.pix_sandbox enable row level security;
revoke all on public.pix_sandbox from public,anon,authenticated,service_role;
grant select,update(phase,payment,received_at) on public.pix_sandbox to service_role;

create table leva_private.pix_invitation(
 singleton boolean primary key default true check(singleton),
 recipient text not null,
 expires timestamptz not null
);
alter table leva_private.pix_invitation enable row level security;
revoke all on leva_private.pix_invitation from public,anon,authenticated,service_role;

create or replace function leva_private.require_registration_open()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if to_jsonb(new)->>'email' is not null then
    delete from leva_private.pix_invitation
      where expires>now() and recipient=lower(to_jsonb(new)->>'email');
    if found then
      update public.pix_sandbox set account=new.id where account is null and phase='ready';
      if not found then raise exception 'sandbox unavailable'; end if;
      return new;
    end if;
  end if;
  if not exists (select from leva_private.registration where accepting for share) then
    raise exception 'registration paused' using errcode = 'P0001';
  end if;
  return new;
end $$;
-- Auth sets invited_at after inserting the user, within the same transaction.
-- Reject ordinary signups at commit, rolling back the reservation as well.
create function leva_private.require_pix_invite()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.account is not null and not exists(
    select from auth.users u where u.id=new.account and to_jsonb(u)->>'invited_at' is not null
  ) then raise exception 'registration paused'; end if;
  return null;
end $$;
revoke all on function leva_private.require_pix_invite() from public,anon,authenticated,service_role;
create constraint trigger pix_invited after update of account on public.pix_sandbox
deferrable initially deferred for each row execute function leva_private.require_pix_invite();
commit;
