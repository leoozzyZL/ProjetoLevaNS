begin;
-- A trusted verifier records a decision after evidence checks. No raw documents.
create table leva_private.driver_checks (
 account uuid primary key references leva_private.ride_members(account) on delete cascade,
 verification_id uuid not null unique,
 identity_ok boolean not null,
 licence_ok boolean not null,
 vehicle_ok boolean not null,
 verified_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null check(expires_at>verified_at),
 revoked_at timestamptz
);
create table leva_private.location_grants (
 ride uuid primary key references leva_private.rides(id) on delete cascade,
 sharing uuid not null default gen_random_uuid(),
 started timestamptz not null default clock_timestamp()
);
alter table leva_private.location_grants enable row level security;
revoke all on leva_private.location_grants from public,anon,authenticated,service_role;
create table leva_private.trip_position (
 ride uuid primary key references leva_private.rides(id) on delete cascade,
 lat double precision not null check(lat between -90 and 90),
 lng double precision not null check(lng between -180 and 180),
 accuracy_m double precision not null check(accuracy_m between 0 and 200),
 sampled_at timestamptz not null,
 received_at timestamptz not null
);
alter table leva_private.driver_checks enable row level security;
alter table leva_private.trip_position enable row level security;
revoke all on leva_private.driver_checks,leva_private.trip_position from public,anon,authenticated,service_role;

create function leva_private.driver_verified(uid uuid) returns boolean
language sql stable set search_path='' as $$
 select exists(select from leva_private.driver_checks c
  join leva_private.ride_members m using(account)
  join leva_private.driver_reviews d using(account)
  where c.account=uid and d.status='advance' and m.kind='driver'
    and not m.suspended and m.valid_until>statement_timestamp()
    and c.identity_ok and c.licence_ok and c.vehicle_ok and c.revoked_at is null
    and c.verified_at<=statement_timestamp() and c.expires_at>statement_timestamp())
$$;
create function leva_private.audit_driver_check() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op<>'INSERT' then
  delete from leva_private.trip_position where ride in (select id from leva_private.rides where driver=old.account);
  delete from leva_private.location_grants where ride in (select id from leva_private.rides where driver=old.account);
 end if;
 insert into leva_private.action_log(actor,area,subject,event)
 values(auth.uid(),'driver_checks',coalesce(new.account,old.account),
 case when tg_op='DELETE' then 'removed' when new.revoked_at is not null then 'revoked'
 when new.identity_ok and new.licence_ok and new.vehicle_ok then 'passed' else 'incomplete' end);
 return null;
end $$;
create trigger check_history after insert or update or delete on leva_private.driver_checks
 for each row execute function leva_private.audit_driver_check();

-- Enforce transitions independently of the caller. Preserve cancel/finish and old receipts.
create function leva_private.require_driver_check() returns trigger language plpgsql set search_path='' as $$
begin
 if new.phase in ('accepted','arrived','underway') then
  perform 1 from leva_private.driver_checks where account=new.driver for share;
  if not found or not leva_private.driver_verified(new.driver) then
   raise exception 'driver verification required' using errcode='42501';
  end if;
 elsif new.phase in ('completed','cancelled') then
  delete from leva_private.trip_position where ride=new.id;
  delete from leva_private.location_grants where ride=new.id;
 end if;
 return new;
end $$;
create trigger require_driver_check before update of phase,driver on leva_private.rides
 for each row execute function leva_private.require_driver_check();

alter function leva_private.natal_driver_offers() rename to available_offers;
create function leva_private.natal_driver_offers() returns jsonb
language sql stable security definer set search_path='' as $$
 select case when leva_private.driver_verified(leva_private.ride_identity())
 then leva_private.available_offers() else '[]'::jsonb end
$$;
create or replace function public.natal_driver_offers() returns jsonb
language sql stable security invoker set search_path=''
return leva_private.natal_driver_offers();

-- Return only the caller's decision, never identifiers or third-party evidence.
create or replace function leva_private.natal_review(action text default 'status',application uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; uid uuid;
begin
 result:=leva_private.execute_review(action,application);
 if result->>'mode'='driver' and result->>'status'='advance' then
  uid:=leva_private.ride_identity();
  result:=result||jsonb_build_object('verification',case
   when leva_private.driver_verified(uid) then 'valid'
   when exists(select from leva_private.driver_checks where account=uid and revoked_at is not null) then 'revoked'
   when exists(select from leva_private.driver_checks where account=uid and expires_at<=now()) then 'expired'
   else 'pending' end);
 end if;
 return result;
exception when others then
 raise log 'leva_failure rpc=review code=%',sqlstate;
 raise;
end $$;

-- Status is always scoped to the caller. Updates target an explicit ride to
-- prevent a delayed position from reaching a subsequent passenger.
create function leva_private.natal_tracking(command text, trip_id uuid, latitude double precision,
 longitude double precision, accuracy double precision, sampled timestamptz, share_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=leva_private.ride_identity(); r leva_private.rides;
 p leva_private.trip_position; ts timestamptz; enabled boolean;
begin
 if command='status' then
  select * into r from leva_private.rides
   where uid in (driver,passenger) and phase in ('accepted','arrived','underway')
   and (trip_id is null or id=trip_id);
  if not found then return null; end if;
 elsif command in ('start','publish','stop') then
  select * into r from leva_private.rides where id=trip_id and driver=uid
   and phase in ('accepted','arrived','underway') for update;
  if not found then raise exception 'trip unavailable' using errcode='42501'; end if;
  if command='stop' then
   delete from leva_private.location_grants where ride=r.id and sharing=share_id;
   if found then delete from leva_private.trip_position where ride=r.id; end if;
   return null;
  end if;
 else raise exception 'invalid command' using errcode='22023'; end if;
 enabled:=leva_private.driver_verified(r.driver);
 ts:=clock_timestamp();
 if command='start' then
  if not enabled then raise exception 'driver verification required' using errcode='42501'; end if;
  delete from leva_private.trip_position where ride=r.id;
  insert into leva_private.location_grants(ride) values(r.id)
    on conflict(ride) do update set sharing=gen_random_uuid(),started=ts returning sharing into share_id;
  return jsonb_build_object('sharing',share_id);
 end if;
 if command='publish' then
  if not exists(select from leva_private.location_grants where ride=r.id and sharing=share_id)
  then raise exception 'sharing stopped' using errcode='42501'; end if;
  if not enabled then raise exception 'driver verification required' using errcode='42501'; end if;
  if sampled is null or sampled<ts-interval '20 seconds' or sampled>ts+interval '5 seconds'
     or latitude is null or longitude is null or accuracy is null
     or not (latitude between -90 and 90 and longitude between -180 and 180 and accuracy between 0 and 200)
  then raise exception 'invalid position' using errcode='22023'; end if;
  insert into leva_private.trip_position as pos values(r.id,latitude,longitude,accuracy,sampled,ts)
   on conflict(ride) do update set lat=excluded.lat,lng=excluded.lng,
    accuracy_m=excluded.accuracy_m,sampled_at=sampled,received_at=ts
   where pos.sampled_at<sampled and pos.received_at<=ts-interval '3 seconds';
 end if;
 if enabled then
  select * into p from leva_private.trip_position where ride=r.id and sampled_at>ts-interval '30 seconds';
 end if;
 return jsonb_build_object('ride',r.id,'driver',uid=r.driver,'enabled',enabled,'phase',r.phase,
  'point',case when p.ride is not null then jsonb_build_object('lat',p.lat,'lng',p.lng,
  'accuracy',p.accuracy_m,'sampled',p.sampled_at) end);
end $$;
create function public.natal_tracking(command text default 'status', trip_id uuid default null,
 latitude double precision default null, longitude double precision default null,
 accuracy double precision default null, sampled timestamptz default null, share_id uuid default null)
returns jsonb language sql security invoker set search_path=''
return leva_private.natal_tracking($1,$2,$3,$4,$5,$6,$7);
revoke all on function leva_private.driver_verified(uuid),leva_private.audit_driver_check(),
 leva_private.require_driver_check(),leva_private.available_offers(),leva_private.natal_driver_offers(),
 leva_private.natal_tracking(text,uuid,double precision,double precision,double precision,timestamptz,uuid),
 public.natal_tracking(text,uuid,double precision,double precision,double precision,timestamptz,uuid)
 from public,anon,authenticated,service_role;
grant execute on function leva_private.natal_driver_offers(),
 leva_private.natal_tracking(text,uuid,double precision,double precision,double precision,timestamptz,uuid),
 public.natal_tracking(text,uuid,double precision,double precision,double precision,timestamptz,uuid)
 to authenticated;
notify pgrst,'reload schema';
commit;
