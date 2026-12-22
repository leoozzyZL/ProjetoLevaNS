-- Append after BEGIN and scripts/ride-fixture.sql in disposable PostgreSQL only.
do $$declare r text;begin
 foreach r in array array['anon','authenticated','service_role'] loop
  assert not has_table_privilege(r,'leva_private.action_log','select');
  assert not has_table_privilege(r,'leva_private.action_limits','update');
  assert not has_function_privilege(r,'leva_private.operation_health()','execute');
 end loop;
 assert leva_private.operation_health()->>'gate_anomaly'='false';
 begin
  delete from leva_private.action_log;
  raise exception 'audit erased';
 exception when others then if sqlerrm<>'immutable audit' then raise; end if; end;
end $$;
update leva_private.registration set accepting=true;
set local role authenticated;
select fixture_as(1);
do $$begin
 for i in 1..3 loop
  assert natal_waitlist('join');
  assert natal_waitlist('join');
  assert not natal_waitlist('leave');
 end loop;
 begin
  perform natal_waitlist('join');
  raise exception 'missing limit';
 exception when sqlstate 'PT429' then null; end;
 assert not natal_waitlist('status');
 perform fixture_as(2);
 assert natal_waitlist('join');
end $$;
reset role;
do $$begin
 assert (select count(*) from leva_private.action_log where area='natal_waitlist' and actor=fixture_id(1))=6;
 assert (select hits from leva_private.action_limits where account=fixture_id(1) and scope='join')=3;
 assert leva_private.operation_health()->>'gate_anomaly'='true';
end $$;
update leva_private.action_limits set started=now()-interval '2 minutes' where account=fixture_id(1);
set local role authenticated;
select fixture_as(1);
do $$begin assert natal_waitlist('join'); end $$;
rollback;
