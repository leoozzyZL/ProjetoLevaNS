begin;
-- Isolated rehearsal. Never enroll test users in commercial rides or enable either gate.
create table leva_private.pix_journeys (
 id uuid primary key default gen_random_uuid(), request_id uuid unique not null,
 passenger uuid references auth.users on delete set null,
 wallet uuid not null references leva_private.pix_wallets,
 route text not null,
 origin text not null, destination text not null,
 meters integer not null check(meters>0), minutes integer not null check(minutes>0),
 fare integer not null check(fare>=500), fee integer not null check(fee>=0),
 commission integer not null check(commission between 0 and fare),
 phase text not null check(phase in ('requested','accepted','arrived','underway','completed','declined','cancelled','expired')),
 pin text, failures int not null default 0 check(failures between 0 and 5),
 created_at timestamptz not null default clock_timestamp(),
 expires timestamptz not null default clock_timestamp()+interval '10 minutes',
 check ((phase='arrived')=(pin is not null))
);
alter table leva_private.pix_journeys enable row level security;
revoke all on leva_private.pix_journeys from public,anon,authenticated,service_role;
create unique index pix_active_passenger on leva_private.pix_journeys(passenger)
 where phase in ('requested','accepted','arrived','underway');
create unique index pix_active_wallet on leva_private.pix_journeys(wallet)
 where phase in ('requested','accepted','arrived','underway');
create index pix_latest_passenger on leva_private.pix_journeys(passenger,created_at desc);
create index pix_latest_wallet on leva_private.pix_journeys(wallet,created_at desc);

create function leva_private.natal_pix_journey(cmd text, target uuid, route_code text, boarding text)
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
    where a.active and a.account<>uid and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=now())
    and not exists(select from leva_private.pix_journeys r where r.wallet=a.id and r.phase in ('requested','accepted','arrived','underway'))
    order by a.id limit 1 for share of a;
   if w is null then raise exception 'no driver'; end if;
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
  'routes',case when rider then routes end,'outcome',outcome,'payment',payment_phase,
  'trip',case when j.id is not null then jsonb_build_object('id',j.id,'phase',j.phase,
    'origin',j.origin,'destination',j.destination,'meters',j.meters,'minutes',j.minutes,
    'fare',j.fare,'fee',j.fee,'commission',case when not rider then j.commission end,
    'pin',case when rider then j.pin end,'locked',j.failures>=5) end);
end $$;
create function public.natal_pix_journey(cmd text default 'status',target uuid default null,route_code text default null,boarding text default null)
returns jsonb language sql security invoker set search_path=''
return leva_private.natal_pix_journey($1,$2,$3,$4);
revoke all on function public.natal_pix_journey(text,uuid,text,text),leva_private.natal_pix_journey(text,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.natal_pix_journey(text,uuid,text,text),leva_private.natal_pix_journey(text,uuid,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
