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
rollback;
