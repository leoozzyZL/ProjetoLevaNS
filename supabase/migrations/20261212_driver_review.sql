begin;
-- This module qualifies interest only. It never grants permission to drive.
create table leva_private.driver_candidates(
  account uuid primary key references auth.users on delete cascade
);
create table leva_private.reviewers(
  account uuid primary key references auth.users on delete cascade,
  factor uuid unique references auth.mfa_factors(id) on delete set null
);
create table leva_private.driver_reviews(
  id uuid primary key default gen_random_uuid(),
  account uuid not null unique references leva_private.driver_candidates on delete cascade,
  submitted timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending','advance','decline')),
  decided timestamptz,
  reviewer uuid,
  constraint independent_review check(reviewer is distinct from account),
  constraint decision_consistency check (
    (status='pending' and reviewer is null and decided is null) or
    (status<>'pending' and reviewer is not null and decided is not null))
);
create index pending_reviews on leva_private.driver_reviews(submitted,id) where status='pending';
alter table leva_private.driver_candidates enable row level security;
alter table leva_private.reviewers enable row level security;
alter table leva_private.driver_reviews enable row level security;
revoke all on leva_private.driver_candidates,leva_private.reviewers,leva_private.driver_reviews from public,anon,authenticated;

-- Capture an expressed interest once. Later changes to user_metadata grant nothing.
create function leva_private.record_driver_interest() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.raw_user_meta_data->>'role'='Motorista' then
    insert into leva_private.driver_candidates(account) values(new.id);
  end if;
  return new;
end $$;
revoke all on function leva_private.record_driver_interest() from public,anon,authenticated;
create trigger natal_driver_interest after insert on auth.users
for each row execute function leva_private.record_driver_interest();

create function public.natal_review(action text default 'status', application uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  caller uuid := auth.uid();
  current_session uuid := (auth.jwt()->>'session_id')::uuid;
  reviewer leva_private.reviewers;
  request leva_private.driver_reviews;
  queue jsonb;
begin
  if caller is null or not exists (
    select 1 from auth.users u join auth.sessions s on s.user_id=u.id
    where u.id=caller and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=now())
    and s.id=current_session and (s.not_after is null or s.not_after>now())
  ) then raise exception 'inactive account' using errcode='42501'; end if;

  select * into reviewer from leva_private.reviewers where account=caller for share;
  if found then
    if action is null or action not in ('status','advance','decline') then
      raise exception 'invalid action' using errcode='22023';
    end if;
    -- Invitation alone permits factor setup only. The owner must bind it separately.
    if reviewer.factor is null then
      if action='status' then return '{"mode":"setup"}'; end if;
      raise exception 'factor not linked' using errcode='42501';
    end if;
    if (auth.jwt()->>'aal') is distinct from 'aal2' or not exists (
      select 1 from auth.sessions s join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
      where s.id=current_session and s.user_id=caller and s.aal='aal2'
      and f.id=reviewer.factor and f.status='verified' and f.factor_type='totp'
    ) then
      if action='status' then return jsonb_build_object('mode','challenge','factor',reviewer.factor); end if;
      raise exception 'second factor required' using errcode='42501';
    end if;
    if action<>'status' then
      update leva_private.driver_reviews set status=action,reviewer=caller,decided=now()
      where id=application and account<>caller and status='pending'
        and exists (select 1 from auth.users u where u.id=account and u.deleted_at is null
          and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now()));
      if not found then raise exception 'request no longer available' using errcode='P0001'; end if;
    end if;
    select coalesce(jsonb_agg(q order by q.submitted,q.id),'[]'::jsonb) into queue from (
      select r.id,r.submitted,left(u.raw_user_meta_data->>'full_name',100) as name
      from leva_private.driver_reviews r join auth.users u on u.id=r.account
      where r.account<>caller and r.status='pending' and u.deleted_at is null
        and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
      order by r.submitted,r.id limit 30
    ) q;
    return jsonb_build_object('mode','review','items',queue);
  end if;

  if action is null or action not in ('status','submit') or application is not null then
    raise exception 'access denied' using errcode='42501';
  end if;
  if not exists(select 1 from leva_private.driver_candidates where account=caller) then
    if action='status' then return '{"mode":"none"}'; end if;
    raise exception 'driver registration required' using errcode='42501';
  end if;
  if action='submit' then
    if not exists(select from leva_private.registration where accepting for share) then
      raise exception 'registration paused' using errcode='P0001';
    end if;
    insert into leva_private.driver_reviews(account) values(caller) on conflict(account) do nothing;
  end if;
  select * into request from leva_private.driver_reviews where account=caller;
  return jsonb_build_object('mode','driver','status',coalesce(request.status,'new'));
end $$;
revoke all on function public.natal_review(text,uuid) from public,anon;
grant execute on function public.natal_review(text,uuid) to authenticated;
commit;
