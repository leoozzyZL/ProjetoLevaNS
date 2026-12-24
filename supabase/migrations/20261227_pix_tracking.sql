begin;
-- Availability is a short-lived declaration, never a commercial driver approval.
alter table leva_private.pix_wallets
 add column pickup_zone text check(pickup_zone in ('campus','praia')),
 add column available_until timestamptz;
create table leva_private.pix_position (
 ride uuid primary key references leva_private.pix_journeys on delete cascade,
 sharing uuid not null default gen_random_uuid(),
 started timestamptz not null default clock_timestamp(),
 lat double precision, lng double precision, accuracy_m double precision,
 sampled_at timestamptz, received_at timestamptz
);
alter table leva_private.pix_position enable row level security;
revoke all on table leva_private.pix_position from public,anon,authenticated,service_role;
create function leva_private.end_pix_tracking() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 delete from leva_private.pix_position where ride=new.id;
 return new;
end $$;
revoke all on function leva_private.end_pix_tracking() from public,anon,authenticated,service_role;
create trigger pix_tracking_end after update on leva_private.pix_journeys for each row
 when (new.phase not in ('accepted','arrived','underway') or new.passenger is null)
 execute function leva_private.end_pix_tracking();

create function leva_private.natal_pix_tracking(command text,trip_id uuid,latitude double precision,
 longitude double precision,accuracy double precision,sampled timestamptz,share_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=leva_private.ride_identity(); is_driver boolean; pos leva_private.pix_position;
 ts timestamptz;
begin
 select w.account=actor into is_driver
 from leva_private.pix_journeys j join leva_private.pix_wallets w on w.id=j.wallet
 join public.pix_sandbox p on p.account=j.passenger
 join auth.users u on u.id=w.account
 where j.id=trip_id and j.phase in ('accepted','arrived','underway')
 and w.active and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 and actor in (j.passenger,w.account) for update of j;
 if not found then
  if command='status' then return null; end if;
  raise exception 'trip unavailable' using errcode='42501';
 end if;
 if command is null or command not in ('status','start','publish','stop') then raise exception 'invalid command'; end if;
 if not is_driver and command<>'status' then raise exception 'driver only' using errcode='42501'; end if;
 ts:=clock_timestamp();
 if command='start' then
  delete from leva_private.pix_position where ride=trip_id;
  insert into leva_private.pix_position(ride) values(trip_id) returning * into pos;
  return jsonb_build_object('sharing',pos.sharing);
 elsif command='stop' then
  delete from leva_private.pix_position where ride=trip_id and sharing=share_id;
  return null;
 elsif command='publish' then
  if sampled is null or sampled<ts-interval '20 seconds' or sampled>ts+interval '5 seconds'
    or latitude is null or longitude is null or accuracy is null
    or not (latitude between -90 and 90 and longitude between -180 and 180 and accuracy between 0 and 200)
   then raise exception 'invalid position'; end if;
  update leva_private.pix_position set lat=latitude,lng=longitude,accuracy_m=accuracy,
    sampled_at=sampled,received_at=ts
  where ride=trip_id and sharing=share_id and started>ts-interval '2 hours'
   and (sampled_at is null or (sampled_at<sampled and received_at<=ts-interval '3 seconds'));
  if not found then raise exception 'inactive or stale location'; end if;
 end if;
 select * into pos from leva_private.pix_position where ride=trip_id and sampled_at>ts-interval '30 seconds';
 return jsonb_build_object('ride',trip_id,'enabled',true,'driver',is_driver,
  'point',case when pos.ride is not null then jsonb_build_object('lat',pos.lat,'lng',pos.lng,
   'accuracy',pos.accuracy_m,'sampled',pos.sampled_at) end);
end $$;
create function public.natal_pix_tracking(command text,trip_id uuid,latitude double precision default null,
 longitude double precision default null,accuracy double precision default null,sampled timestamptz default null,
 share_id uuid default null) returns jsonb language sql security invoker set search_path=''
return leva_private.natal_pix_tracking($1,$2,$3,$4,$5,$6,$7);
revoke all on function public.natal_pix_tracking(text,uuid,double precision,double precision,double precision,timestamptz,uuid),
 leva_private.natal_pix_tracking(text,uuid,double precision,double precision,double precision,timestamptz,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.natal_pix_tracking(text,uuid,double precision,double precision,double precision,timestamptz,uuid),
 leva_private.natal_pix_tracking(text,uuid,double precision,double precision,double precision,timestamptz,uuid)
 to authenticated;

create or replace function leva_private.natal_pix_journey(cmd text, target uuid, route_code text, boarding text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=leva_private.ride_identity();
 j leva_private.pix_journeys;
 w uuid; client text; rider boolean; routes jsonb; choice jsonb;
 fare_value int; outcome text; payment_phase text;
begin
 select customer into client from public.pix_sandbox where account=uid;
 rider:=found;
 if not rider then
  select id into w from leva_private.pix_wallets where account=uid and active;
  if not found then return null; end if;
 end if;
 if cmd in ('online','offline') then
  if rider then raise exception 'driver only'; end if;
  if cmd='online' and (route_code is null or route_code not in ('campus','praia')) then raise exception 'unknown zone'; end if;
  perform 1 from leva_private.pix_wallets where id=w and active for update;
  if not found then raise exception 'inactive wallet'; end if;
  if exists(select from leva_private.pix_journeys where wallet=w and
   (phase in ('accepted','arrived','underway') or (phase='requested' and expires>clock_timestamp())))
   then raise exception 'active trip'; end if;
  update leva_private.pix_wallets set pickup_zone=case when cmd='online' then route_code end,
   available_until=case when cmd='online' then clock_timestamp()+interval '15 minutes' end where id=w;
  cmd:='status';
 end if;
 if cmd is null or cmd not in ('status','request','accept','decline','cancel','arrive','start','finish')
    or (cmd<>'status' and target is null) then raise exception 'invalid command'; end if;

 -- Illustrative distances in Natal, R$ 2/km plus R$ 1, commission on fare only.
 select jsonb_agg(jsonb_build_object('code',code,'origin',a,'destination',b,'meters',m,
  'minutes',mins,'fare',m/5,'fee',100) order by code) into routes from (values
  ('campus','UFRN, Lagoa Nova','Midway Mall, Tirol',5100,8),
  ('praia','Midway Mall, Tirol','Praia dos Artistas, Natal',6000,15)
 ) as v(code,a,b,m,mins);

 if cmd='request' then
  if not rider then raise exception 'passenger only'; end if;
  perform 1 from public.pix_sandbox where account=uid for update;
  if not found then raise exception 'account changed'; end if;
  select value into choice from jsonb_array_elements(routes) where value->>'code'=route_code;
  if choice is null then raise exception 'unknown route'; end if;
  if exists(select from leva_private.pix_journeys where request_id=target) then
   if not exists(select from leva_private.pix_journeys where request_id=target and passenger=uid and route=route_code)
    then raise exception 'conflicting request'; end if;
  else
   perform leva_private.count_action(uid,'request',6);
   if exists(select from leva_private.pix_journeys r join public.pix_trips t on t.ride=r.id
     where r.passenger=uid and t.phase in ('ready','issuing','pending','cancelling'))
     then raise exception 'checkout pending'; end if;
   update leva_private.pix_journeys set phase='expired' where passenger=uid and phase='requested' and expires<=clock_timestamp();
   select a.id into w from leva_private.pix_wallets a join auth.users u on u.id=a.account
    where a.active and a.available_until>clock_timestamp() and a.account<>uid and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=now())
    and not exists(select from leva_private.pix_journeys r where r.wallet=a.id and r.phase in ('requested','accepted','arrived','underway'))
    order by (a.pickup_zone=route_code) desc,a.available_until,a.id limit 1 for update of a skip locked;
   if w is null then raise exception 'no driver'; end if;
   update leva_private.pix_wallets set available_until=null,pickup_zone=null where id=w;
   fare_value:=(choice->>'fare')::int;
   insert into leva_private.pix_journeys(request_id,passenger,wallet,route,origin,destination,meters,minutes,fare,fee,commission,phase)
    values(target,uid,w,route_code,choice->>'origin',choice->>'destination',(choice->>'meters')::int,
     (choice->>'minutes')::int,fare_value,100,round(fare_value*0.03),'requested') returning id into target;
   outcome:='requested';
  end if;
 elsif cmd<>'status' then
  select * into j from leva_private.pix_journeys where id=target and
    ((rider and passenger=uid) or (not rider and wallet=w)) for update;
  if not found then raise exception 'unavailable'; end if;
  if j.phase='requested' and j.expires<=clock_timestamp() then outcome:='expired';
  elsif cmd='cancel' and j.phase in ('requested','accepted','arrived') then outcome:='cancelled';
  elsif rider then raise exception 'driver only';
  elsif cmd='decline' and j.phase='requested' then outcome:='declined';
  elsif cmd='accept' and j.phase='requested' then outcome:='accepted';
  elsif cmd='arrive' and j.phase='accepted' then
   j.pin:=lpad(((('x'||left(gen_random_uuid()::text,8))::bit(32)::bigint)%1000000)::text,6,'0');
   outcome:='arrived';
  elsif cmd='start' and j.phase='arrived' then
   if j.failures>=5 then raise exception 'pin locked'; end if;
   if boarding is distinct from j.pin then
    j.failures:=j.failures+1;
    outcome:='invalid_pin';
   else outcome:='underway'; end if;
  elsif cmd='finish' and j.phase='underway' then
   insert into public.pix_trips(ride,account,customer,label,fare,fee)
    select j.id,j.passenger,p.customer,j.origin||' → '||j.destination,j.fare,j.fee
    from public.pix_sandbox p where p.account=j.passenger;
   if not found then raise exception 'missing checkout'; end if;
   insert into leva_private.pix_splits(ride,wallet,commission) values(j.id,j.wallet,j.commission);
   outcome:='completed';
  else raise exception 'invalid transition'; end if;
  update leva_private.pix_journeys set phase=case when outcome='invalid_pin' then phase else outcome end,
   pin=case when outcome in ('arrived','invalid_pin') then j.pin end,failures=j.failures where id=j.id;
 end if;
 if outcome is not null then
  insert into leva_private.action_log(actor,area,subject,event) values(uid,'sandbox_ride',target,outcome);
 end if;
 select * into j from leva_private.pix_journeys where
  (rider and passenger=uid) or (not rider and wallet=w) order by created_at desc limit 1;
 if j.phase='requested' and j.expires<=clock_timestamp() then j.phase:='expired'; end if;
 if j.phase='completed' then select phase into payment_phase from public.pix_trips where ride=j.id; end if;
 return jsonb_build_object('role',case when rider then 'passenger' else 'driver' end,
  'zone',case when not rider then (select pickup_zone from leva_private.pix_wallets where id=w and available_until>clock_timestamp()) end,
  'until',case when not rider then (select available_until from leva_private.pix_wallets where id=w and available_until>clock_timestamp()) end,
  'routes',case when rider then routes end,'outcome',outcome,'payment',payment_phase,
  'trip',case when j.id is not null then jsonb_build_object('id',j.id,'phase',j.phase,
    'origin',j.origin,'destination',j.destination,'meters',j.meters,'minutes',j.minutes,
    'fare',j.fare,'fee',j.fee,'commission',case when not rider then j.commission end,
    'pin',case when rider then j.pin end,'locked',j.failures>=5) end);
end $$;
notify pgrst,'reload schema';
commit;
