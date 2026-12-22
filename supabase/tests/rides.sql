-- Concatenate after BEGIN and scripts/ride-fixture.sql.
create function pg_temp.expect_error(cmd text, reason text) returns void language plpgsql as $$
begin
 execute cmd;
 raise exception 'expected error: %',reason;
exception when others then if sqlerrm<>reason then raise; end if;
end $$;
set local role anon;
do $$begin assert not has_function_privilege(current_user,'public.natal_trip(text,uuid,uuid,text)','execute'); end$$;
set local role authenticated;
select fixture_as(1);
select pg_temp.expect_error('select natal_trip(''request'',fixture_id(11),fixture_id(101))','operations paused');
reset role;
update leva_private.ride_gate set accepting=true;
set local role authenticated;
select pg_temp.expect_error('select natal_trip(''request'',fixture_id(12),fixture_id(101))','quote unavailable');
select pg_temp.expect_error('select natal_trip(''request'',fixture_id(14),fixture_id(101))','quote unavailable');
do $$declare response jsonb; begin
 response:=natal_trip('request',fixture_id(11),fixture_id(101));
 assert response->>'outcome'='requested';
 assert response=natal_trip('request',fixture_id(11),fixture_id(101));
 assert response=natal_trip('request',fixture_id(11),fixture_id(102));
 assert (natal_current_trip()->>'total_cents')::int=1334;
 perform set_config('fixture.ride',response->>'ride',true);
end$$;
select pg_temp.expect_error('select natal_trip(''request'',fixture_id(13),fixture_id(101))','conflicting operation id');
select pg_temp.expect_error('select natal_trip(''request'',fixture_id(13),fixture_id(103))','already active');
select fixture_as(2);
do $$begin assert natal_current_trip() is null;end$$;
select pg_temp.expect_error('select natal_trip(''cancel'',current_setting(''fixture.ride'')::uuid,fixture_id(104))','trip unavailable');
reset role;
insert into leva_private.ride_offers(ride,driver,expires_at)
select current_setting('fixture.ride')::uuid,fixture_id(i),now()+interval '1 hour' from generate_series(3,4)i;
set local role authenticated;
do $$declare r uuid:=current_setting('fixture.ride')::uuid; begin
 perform fixture_as(5);
 assert natal_driver_offers()='[]'::jsonb;
 perform pg_temp.expect_error('select natal_trip(''accept'',current_setting(''fixture.ride'')::uuid,fixture_id(105))','trip unavailable');
 perform fixture_as(3);
 assert (natal_driver_offers()#>>'{0,net_cents}')::int=1189;
 assert natal_trip('decline',r,fixture_id(106))->>'outcome'='declined';
 assert natal_driver_offers()='[]'::jsonb;
 perform pg_temp.expect_error('select natal_trip(''accept'',current_setting(''fixture.ride'')::uuid,fixture_id(107))','offer unavailable');
 perform fixture_as(4);
 assert natal_trip('accept',r,fixture_id(108))->>'outcome'='accepted';
 assert natal_trip('accept',r,fixture_id(108))->>'outcome'='accepted';
 perform pg_temp.expect_error('select natal_trip(''finish'',current_setting(''fixture.ride'')::uuid,fixture_id(109))','invalid transition');
 assert natal_trip('arrive',r,fixture_id(110))->>'outcome'='arrived';
 assert natal_current_trip()->>'pin' is null;
 for i in 1..5 loop
  assert natal_trip('start',r,fixture_id(110+i),'invalid')->>'outcome'='invalid_pin';
 end loop;
 perform pg_temp.expect_error('select natal_trip(''start'',current_setting(''fixture.ride'')::uuid,fixture_id(116))','temporarily locked');
end$$;
reset role;
do $$begin
 assert (leva_private.operation_health()->>'pin_failures_15m')::int>=5;
 assert (leva_private.operation_health()->>'locked_trips')::int=1;
end $$;
update leva_private.ride_boarding set locked_until=now()-interval '1 minute';
update leva_private.ride_gate set accepting=false;
set local role authenticated;
do $$declare r uuid:=current_setting('fixture.ride')::uuid; code text; begin
 perform fixture_as(1);
 code:=natal_current_trip()->>'pin';
 assert length(code)=6;
 perform fixture_as(4);
 assert natal_trip('start',r,fixture_id(117),code)->>'outcome'='underway';
 perform pg_temp.expect_error('select natal_trip(''cancel'',current_setting(''fixture.ride'')::uuid,fixture_id(118))','invalid transition');
 assert natal_trip('finish',r,fixture_id(119))->>'outcome'='completed';
 assert natal_trip('finish',r,fixture_id(119))->>'outcome'='completed';
 assert natal_current_trip() is null;
end$$;
reset role;
update leva_private.ride_gate set accepting=true;
do $$begin
 assert (select count(*) from leva_private.rides)=1;
 assert (select count(*) from leva_private.ride_events where action='finish')=1;
 assert not exists(select from leva_private.ride_boarding);
end$$;
set local role authenticated;
select fixture_as(1);
do $$declare r uuid; begin
 assert natal_trip('request',fixture_id(11),fixture_id(120))->>'outcome'='completed';
 r:=(natal_trip('request',fixture_id(13),fixture_id(121))->>'ride')::uuid;
 assert natal_trip('cancel',r,fixture_id(122))->>'outcome'='cancelled';
 assert natal_trip('request',fixture_id(13),fixture_id(123))->>'outcome'='cancelled';
end$$;
-- Reuse the completed trip, repeated finish and cancellation above.
reset role;
do $$declare r uuid; res jsonb; k uuid; who text;
begin
 assert (select count(*) from leva_private.ride_bills)=1;
 select ride into strict r from leva_private.ride_bills;
 foreach who in array array['anon','authenticated','service_role'] loop
  assert not has_function_privilege(who,'leva_private.reserve_charge(uuid,text)','execute');
  assert not has_function_privilege(who,'leva_private.record_payment(uuid,text,text,text,text,bigint,text)','execute');
  assert not has_table_privilege(who,'leva_private.payment_ledger','insert');
 end loop;
 assert not has_function_privilege('anon','public.natal_statement()','execute');
 perform pg_temp.expect_error(format('select leva_private.reserve_charge(%L,''test'')',r),'charges paused');
 update leva_private.payment_gate set accepting=true;
 perform pg_temp.expect_error('select leva_private.reserve_charge(id,''test'') from leva_private.rides where phase=''cancelled''','ride not billable');
 res:=leva_private.reserve_charge(r,'test');
 k:=(res->>'key')::uuid;
 assert res->>'dispatch'='true' and res->>'amount_cents'='1334';
 assert leva_private.reserve_charge(r,'test')=res||'{"dispatch":false}'::jsonb;
 perform pg_temp.expect_error(format('select leva_private.reserve_charge(%L,''other'')',r),'provider conflict');
 update leva_private.payment_gate set accepting=false;
 perform pg_temp.expect_error(format('select leva_private.record_payment(%L,''test'',''a'',''x'',''refund'',1334,''BRL'')',k),'capture required');
 perform pg_temp.expect_error(format('select leva_private.record_payment(%L,''test'',''a'',''x'',''capture'',1335,''BRL'')',k),'invalid payment');
 perform pg_temp.expect_error(format('select leva_private.record_payment(%L,''test'',''a'',''x'',''capture'',1334,''USD'')',k),'invalid payment');
 assert not exists(select from leva_private.payment_ledger);
 assert leva_private.record_payment(k,'test','a','x','capture',1334,'BRL');
 assert not leva_private.record_payment(k,'test','a','x','capture',1334,'BRL');
 assert not leva_private.record_payment(k,'test','b','x','capture',1334,'BRL');
 perform pg_temp.expect_error(format('select leva_private.record_payment(%L,''test'',''c'',''y'',''capture'',1334,''BRL'')',k),'charge conflict');
 perform pg_temp.expect_error(format('select leva_private.record_payment(%L,''test'',''a'',''x'',''refund'',1334,''BRL'')',k),'event conflict');
 assert (select count(*) from leva_private.payment_ledger)=1;
 assert (select platform_delta from leva_private.payment_ledger)=145;
 perform pg_temp.expect_error('delete from leva_private.payment_ledger','immutable financial record');
end $$;
set local role authenticated;
do $$declare item jsonb;begin
 perform fixture_as(1);
 item:=public.natal_statement()->0;
 assert item->>'total_cents'='1334' and item->>'status'='paid' and not item?'commission_cents';
 perform fixture_as(2);
 assert public.natal_statement()='[]'::jsonb;
 perform fixture_as(4);
 item:=public.natal_statement()->0;
 assert item->>'confirmed_cents'='1189' and not item?'fee_cents';
end $$;
reset role;
do $$declare k uuid;begin
 select token into strict k from leva_private.charge_intents;
 assert leva_private.record_payment(k,'test','c','x','refund',1334,'BRL');
 assert not leva_private.record_payment(k,'test','d','x','refund',1334,'BRL');
 assert not leva_private.record_payment(k,'test','e','x','capture',1334,'BRL');
 assert (select sum(amount)=0 and sum(driver_delta)=0 and sum(platform_delta)=0 from leva_private.payment_ledger);
 assert public.natal_statement()->0->>'status'='refunded';
 assert public.natal_statement()->0->>'confirmed_cents'='0';
end $$;
rollback;
