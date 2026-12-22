-- Disposable PostgreSQL only. Two passengers, three drivers.
create function public.fixture_id(n int) returns uuid language sql immutable as $$
 select ('ac000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function public.fixture_as(n int) returns void language plpgsql as $$
begin
 perform set_config('request.jwt.claim.sub',public.fixture_id(n)::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('session_id',public.fixture_id(n))::text,true);
end $$;
update leva_private.registration set accepting=true;
insert into auth.users(id,email_confirmed_at) select fixture_id(i),now() from generate_series(1,5) i;
update leva_private.registration set accepting=false;
insert into auth.sessions(id,user_id) select fixture_id(i),fixture_id(i) from generate_series(1,5) i;
insert into leva_private.ride_members(account,kind,valid_until)
select fixture_id(i),case when i<=2 then 'passenger' else 'driver' end,now()+interval '1 day' from generate_series(1,5) i;
insert into leva_private.ride_quotes(id,passenger,origin,destination,meters,seconds,fare_cents,fee_cents,commission_cents,tariff_version,issued_at,expires_at)
select fixture_id(i),fixture_id(case when i=12 then 2 else 1 end),'Origem teste','Destino teste',1234,456,1234,100,45,'fixture',now()-interval '1 hour',
case when i=14 then now()-interval '1 minute' else now()+interval '1 hour' end from generate_series(11,15) i;

insert into leva_private.driver_candidates(account) select fixture_id(i) from generate_series(3,5) i;
insert into leva_private.driver_reviews(account,status,reviewer,decided)
 select fixture_id(i),'advance',fixture_id(1),now() from generate_series(3,5) i;
insert into leva_private.driver_checks(account,verification_id,identity_ok,licence_ok,vehicle_ok,expires_at)
 select fixture_id(i),gen_random_uuid(),true,true,true,now()+interval '1 day' from generate_series(3,5) i;
