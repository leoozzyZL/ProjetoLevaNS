begin;
-- Activation is deliberately independent of the pre-registration switch.
create table leva_private.ride_gate (
 singleton boolean primary key default true check(singleton),
 accepting boolean not null default false
);
insert into leva_private.ride_gate default values;

-- Only the operator can enroll an account. No public signup or reviewer grants this role.
create table leva_private.ride_members (
 account uuid primary key references auth.users(id) on delete cascade,
 kind text not null check(kind in ('passenger','driver')),
 valid_until timestamptz not null,
 suspended boolean not null default false,
 unique(account,kind)
);
-- Server-issued quotes. No client-provided addresses, price, fees, commission or distance.
create table leva_private.ride_quotes (
 id uuid primary key default gen_random_uuid(),
 passenger uuid not null,
 kind text generated always as ('passenger'::text) stored,
 origin text not null check(length(trim(origin)) between 1 and 300),
 destination text not null check(length(trim(destination)) between 1 and 300),
 meters integer not null check(meters>0),
 seconds integer not null check(seconds>0),
 fare_cents integer not null check(fare_cents>0),
 fee_cents integer not null check(fee_cents>=0),
 commission_cents integer not null check(commission_cents between 0 and fare_cents),
 tariff_version text not null check(length(trim(tariff_version)) between 1 and 80),
 issued_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null check(expires_at>issued_at),
 unique(id,passenger),
 foreign key(passenger,kind) references leva_private.ride_members(account,kind)
);
create index quote_owner on leva_private.ride_quotes(passenger,issued_at desc);
create table leva_private.rides (
 id uuid primary key default gen_random_uuid(),
 quote uuid not null unique,
 passenger uuid not null,
 driver uuid,
 driver_kind text generated always as ('driver'::text) stored,
 phase text not null check(phase in ('requested','accepted','arrived','underway','completed','cancelled')),
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 foreign key(quote,passenger) references leva_private.ride_quotes(id,passenger),
 foreign key(driver,driver_kind) references leva_private.ride_members(account,kind),
 check(driver is distinct from passenger),
 check(phase='cancelled' or ((phase='requested')=(driver is null)))
);
-- Final invariants also cover concurrent writes with different request IDs.
create unique index passenger_one_active on leva_private.rides(passenger)
 where phase not in ('completed','cancelled');
create unique index driver_one_active on leva_private.rides(driver)
 where driver is not null and phase not in ('completed','cancelled');
create index rides_passenger_history on leva_private.rides(passenger,created_at desc);
create index rides_driver_history on leva_private.rides(driver,created_at desc);
create table leva_private.ride_offers (
 ride uuid references leva_private.rides,
 driver uuid,
 kind text generated always as ('driver'::text) stored,
 expires_at timestamptz not null,
 declined_at timestamptz,
 primary key(ride,driver),
 foreign key(driver,kind) references leva_private.ride_members(account,kind)
);
create index driver_pending_offers on leva_private.ride_offers(driver,expires_at) where declined_at is null;
create table leva_private.ride_events (
 actor uuid not null references leva_private.ride_members(account),
 request_id uuid not null,
 action text not null,
 target uuid not null,
 ride uuid not null references leva_private.rides,
 outcome text not null,
 recorded_at timestamptz not null default clock_timestamp(),
 primary key(actor,request_id)
);
create index ride_timeline on leva_private.ride_events(ride,recorded_at);
create table leva_private.ride_boarding (
 ride uuid primary key references leva_private.rides,
 pin text not null check(pin ~ '^[0-9]{6}$'),
 failures integer not null default 0 check(failures between 0 and 5),
 locked_until timestamptz
);
do $$declare t text;begin
 foreach t in array array['ride_gate','ride_members','ride_quotes','rides','ride_offers','ride_events','ride_boarding'] loop
  execute format('alter table leva_private.%I enable row level security',t);
  execute format('revoke all on leva_private.%I from public,anon,authenticated',t);
 end loop;
end $$;

create function leva_private.freeze_quote() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'immutable quote';end $$;
create trigger quote_immutable before update on leva_private.ride_quotes
for each row execute function leva_private.freeze_quote();
revoke all on function leva_private.freeze_quote() from public,anon,authenticated;

create function leva_private.ride_identity() returns uuid language plpgsql stable set search_path='' as $$
declare actor_id uuid:=auth.uid();
begin
 if actor_id is null or not exists(
 select 1 from auth.users u join auth.sessions s on s.user_id=u.id
 where u.id=actor_id and u.email_confirmed_at is not null and u.deleted_at is null
 and (u.banned_until is null or u.banned_until<=now())
 and s.id=(auth.jwt()->>'session_id')::uuid and (s.not_after is null or s.not_after>now())
 ) then raise exception 'inactive session' using errcode='42501';end if;
 return actor_id;
end $$;
revoke all on function leva_private.ride_identity() from public,anon,authenticated;

create function public.natal_trip(action_name text,target_id uuid,operation_id uuid,boarding_code text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor_id uuid:=leva_private.ride_identity();
 member leva_private.ride_members;
 prior leva_private.ride_events;
 trip leva_private.rides;
 boarding leva_private.ride_boarding;
 outcome_name text;
begin
 if operation_id is null or target_id is null or action_name is null or action_name not in
 ('request','accept','decline','arrive','start','finish','cancel') then
  raise exception 'invalid command' using errcode='22023';
 end if;
 -- Serialize retries for one actor before checking their receipt.
 select * into member from leva_private.ride_members where account=actor_id for update;
 if not found then raise exception 'not enrolled' using errcode='42501';end if;
 select * into prior from leva_private.ride_events where actor=actor_id and request_id=operation_id;
 if found then
  if prior.action<>action_name or prior.target<>target_id then
   raise exception 'conflicting operation id' using errcode='22023';
  end if;
  return jsonb_build_object('ride',prior.ride,'outcome',prior.outcome);
 end if;
 if action_name in ('request','accept') and not exists(
  select 1 from leva_private.ride_gate where accepting for share
 ) then raise exception 'operations paused';end if;
 if action_name='request' then
  if member.kind<>'passenger' then raise exception 'passenger only' using errcode='42501';end if;
  select * into trip from leva_private.rides where quote=target_id and passenger=actor_id;
  if not found then
   if member.suspended or member.valid_until<=clock_timestamp() then raise exception 'not eligible' using errcode='42501';end if;
   if not exists(select 1 from leva_private.ride_quotes where id=target_id and passenger=actor_id
    and issued_at<=clock_timestamp() and expires_at>clock_timestamp() for share)
    then raise exception 'quote unavailable';end if;
   if exists(select 1 from leva_private.rides where passenger=actor_id and phase not in ('completed','cancelled'))
    then raise exception 'already active';end if;
   insert into leva_private.rides(quote,passenger,phase) values(target_id,actor_id,'requested') returning * into trip;
  end if;
 else
  -- Lock the offer's trip before deciding which driver wins.
  select * into trip from leva_private.rides r where r.id=target_id and
    (r.passenger=actor_id or r.driver=actor_id or
     (action_name in ('accept','decline') and exists(select from leva_private.ride_offers o where o.ride=r.id and o.driver=actor_id)))
  for update;
  if not found then raise exception 'trip unavailable' using errcode='42501';end if;
  if action_name in ('accept','decline') then
   if member.kind<>'driver' or trip.phase<>'requested' or not exists(
    select from leva_private.ride_offers where ride=target_id and driver=actor_id
    and declined_at is null and expires_at>clock_timestamp() for update
   ) then raise exception 'offer unavailable';end if;
   if action_name='decline' then
    update leva_private.ride_offers set declined_at=clock_timestamp() where ride=target_id and driver=actor_id;
    outcome_name:='declined';
   else
    if member.suspended or member.valid_until<=clock_timestamp() then raise exception 'not eligible' using errcode='42501';end if;
    if not exists(select from leva_private.ride_members m join auth.users u on u.id=m.account
      where m.account=trip.passenger and not m.suspended and m.valid_until>clock_timestamp()
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())) then
      raise exception 'passenger unavailable';end if;
    if exists(select from leva_private.rides where driver=actor_id and phase not in ('completed','cancelled'))
     then raise exception 'already active';end if;
    trip.phase:='accepted';trip.driver:=actor_id;
   end if;
  elsif action_name='cancel' and trip.phase in ('requested','accepted','arrived') then
   trip.phase:='cancelled';
  elsif trip.driver is distinct from actor_id then
   raise exception 'assigned driver only' using errcode='42501';
  elsif action_name='arrive' and trip.phase='accepted' then
   trip.phase:='arrived';
   insert into leva_private.ride_boarding(ride,pin) values(trip.id,
     lpad(((('x'||left(gen_random_uuid()::text,8))::bit(32)::bigint)%1000000)::text,6,'0'));
  elsif action_name='start' and trip.phase='arrived' then
   if member.suspended or member.valid_until<=clock_timestamp() then raise exception 'not eligible' using errcode='42501';end if;
   select * into boarding from leva_private.ride_boarding where ride=trip.id for update;
   if not found then raise exception 'missing boarding code';end if;
   if boarding.locked_until>clock_timestamp() then raise exception 'temporarily locked';end if;
   if boarding_code is distinct from boarding.pin then
    update leva_private.ride_boarding set failures=(failures+1)%5,
      locked_until=case when failures=4 then clock_timestamp()+interval '5 minutes' end where ride=trip.id;
    outcome_name:='invalid_pin';
   else trip.phase:='underway';end if;
  elsif action_name='finish' and trip.phase='underway' then
   trip.phase:='completed';
  else raise exception 'invalid transition';end if;
  if outcome_name is null then
   update leva_private.rides set phase=trip.phase,driver=trip.driver,updated_at=clock_timestamp() where id=trip.id;
   if trip.phase in ('cancelled','underway') then delete from leva_private.ride_boarding where ride=trip.id;end if;
  end if;
 end if;
 outcome_name:=coalesce(outcome_name,trip.phase);
 insert into leva_private.ride_events(actor,request_id,action,target,ride,outcome)
 values(actor_id,operation_id,action_name,target_id,trip.id,outcome_name);
 return jsonb_build_object('ride',trip.id,'outcome',outcome_name);
end $$;
revoke all on function public.natal_trip(text,uuid,uuid,text) from public,anon;
grant execute on function public.natal_trip(text,uuid,uuid,text) to authenticated;

create function public.natal_current_trip() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor_id uuid:=leva_private.ride_identity();
begin
 return (select jsonb_build_object('ride',r.id,'phase',r.phase,'origin',q.origin,'destination',q.destination,
  'meters',q.meters,'seconds',q.seconds,'fare_cents',q.fare_cents,
  'total_cents',q.fare_cents::bigint+q.fee_cents,'fee_cents',q.fee_cents,
  'driver_net_cents',case when r.driver=actor_id then q.fare_cents-q.commission_cents end,
  'pin',case when r.passenger=actor_id and r.phase='arrived' then b.pin end)
  from leva_private.rides r join leva_private.ride_quotes q on r.quote=q.id
  left join leva_private.ride_boarding b on b.ride=r.id
  where actor_id in(r.passenger,r.driver) and r.phase not in ('completed','cancelled'));
end $$;
revoke all on function public.natal_current_trip() from public,anon;
grant execute on function public.natal_current_trip() to authenticated;
-- Only targeted, unexpired offers. No passenger identity or boarding code.
create function public.natal_driver_offers() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor_id uuid:=leva_private.ride_identity();
begin
 return (select coalesce(jsonb_agg(t order by t.expires_at,t.ride),'[]'::jsonb) from (
  select o.ride,o.expires_at,q.origin,q.destination,q.meters,q.seconds,q.fare_cents,
         q.commission_cents,q.fare_cents-q.commission_cents as net_cents
  from leva_private.ride_offers o join leva_private.rides r on r.id=o.ride
  join leva_private.ride_members m on m.account=o.driver join leva_private.ride_quotes q on q.id=r.quote
  where o.driver=actor_id and not m.suspended and m.valid_until>now()
   and o.declined_at is null and o.expires_at>now() and r.phase='requested'
   and exists(select from leva_private.ride_gate where accepting)
   and not exists(select from leva_private.rides where driver=actor_id and phase not in ('completed','cancelled'))
  order by o.expires_at,o.ride limit 20
 ) t);
end $$;
revoke all on function public.natal_driver_offers() from public,anon;
grant execute on function public.natal_driver_offers() to authenticated;
commit;
