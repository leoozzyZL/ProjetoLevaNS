-- Disposable PostgreSQL only, after ride-fixture.sql.
do $$begin
 assert not has_table_privilege('authenticated','leva_private.driver_checks','update');
 assert not has_table_privilege('authenticated','leva_private.trip_position','select');
 assert not has_table_privilege('authenticated','leva_private.location_grants','select');
end $$;
update leva_private.ride_gate set accepting=true;
insert into leva_private.rides(id,quote,passenger,phase) values(fixture_id(70),fixture_id(11),fixture_id(1),'requested');
insert into leva_private.ride_offers values(fixture_id(70),fixture_id(3),default,now()+interval '1 hour',null);
update leva_private.driver_checks set licence_ok=false where account=fixture_id(3);
set local role authenticated;
select fixture_as(3);
do $$begin
 assert natal_review()->>'verification'='pending';
 assert natal_driver_offers()='[]'::jsonb;
 begin
  perform natal_trip('accept',fixture_id(70),fixture_id(71));
  raise exception 'accepted with incomplete check';
 exception when insufficient_privilege then assert sqlerrm='driver verification required'; end;
end $$;
reset role;
update leva_private.driver_checks set licence_ok=true where account=fixture_id(3);
set local role authenticated;
do $$declare ride uuid:=fixture_id(70); token uuid;begin
 assert natal_review()->>'verification'='valid';
 assert natal_trip('accept',ride,fixture_id(71))->>'outcome'='accepted';
 token:=(natal_tracking('start',ride)->>'sharing')::uuid;
 begin
  perform natal_tracking('publish',ride,-5.8,-35.2,8,now()-interval '1 day',token);
  raise exception 'accepted stale position';
 exception when invalid_parameter_value then null; end;
 perform natal_tracking('publish',ride,-5.8,-35.2,8,clock_timestamp(),token);
 perform fixture_as(2);
 assert natal_tracking() is null;
 perform fixture_as(1);
 assert natal_tracking()->>'driver'='false';
 assert natal_tracking()#>>'{point,lat}'='-5.8';
 begin
  perform natal_tracking('start',ride);
  raise exception 'passenger started sharing';
 exception when insufficient_privilege then null; end;
 perform fixture_as(3);
 perform natal_tracking('stop',ride,share_id=>token);
 begin
  perform natal_tracking('publish',ride,-5.8,-35.2,8,clock_timestamp(),token);
  raise exception 'accepted late point';
 exception when insufficient_privilege then assert sqlerrm='sharing stopped'; end;
 token:=(natal_tracking('start',ride)->>'sharing')::uuid;
 perform natal_tracking('publish',ride,-5.8,-35.2,8,clock_timestamp(),token);
 assert natal_trip('arrive',ride,fixture_id(72))->>'outcome'='arrived';
end $$;
reset role;
update leva_private.trip_position set sampled_at=now()-interval '1 minute';
do $$begin assert natal_tracking()->'point'='null'::jsonb;end $$;
update leva_private.driver_checks set revoked_at=clock_timestamp() where account=fixture_id(3);
do $$begin
 assert not exists(select from leva_private.trip_position);
 assert not exists(select from leva_private.location_grants);
 assert natal_tracking()->>'enabled'='false';
 assert natal_review()->>'verification'='revoked';
 begin
  perform natal_trip('start',fixture_id(70),fixture_id(73),(select pin from leva_private.ride_boarding));
  raise exception 'revoked driver started';
 exception when insufficient_privilege then assert sqlerrm='driver verification required'; end;
end $$;
update leva_private.driver_checks set revoked_at=null where account=fixture_id(3);
set local role authenticated;
do $$declare token uuid;begin
 token:=(natal_tracking('start',fixture_id(70))->>'sharing')::uuid;
 perform natal_tracking('publish',fixture_id(70),-5.8,-35.2,8,clock_timestamp(),token);
 perform fixture_as(1);
 perform natal_trip('cancel',fixture_id(70),fixture_id(74));
 assert natal_tracking() is null;
end $$;
reset role;
do $$begin
 assert not exists(select from leva_private.trip_position);
 assert not exists(select from leva_private.location_grants);
end $$;
rollback;
