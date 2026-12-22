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
reset role;
do $$declare r text; due bigint;
begin
 foreach r in array array['anon','authenticated','service_role'] loop
  assert not has_table_privilege(r,'leva_private.launch_budgets','update');
  assert not has_function_privilege(r,'leva_private.launch_alerts()','execute');
 end loop;
 due:=(leva_private.launch_alerts()->>'review_30d')::bigint;
 insert into leva_private.action_log(area,event,logged_at)
 values ('fixture','old',now()-interval '720 hours'),('fixture','recent',now()-interval '719 hours');
 assert (leva_private.launch_alerts()->>'review_30d')::bigint=due+1;
 assert exists(select from leva_private.action_log where event='old');
end $$;
-- Both accounts are already enrolled. Exit must stay available during overload.
update leva_private.launch_budgets set started=now(),hits=0,max_hits=1 where scope='join';
set local role authenticated;
do $$begin
 perform fixture_as(1);
 assert not natal_waitlist('leave');
 assert natal_waitlist('join');
 assert natal_waitlist('join');
 perform fixture_as(2);
 assert not natal_waitlist('leave');
 begin
  perform natal_waitlist('join');
  raise exception 'global limit missing';
 exception when sqlstate 'PT429' then assert sqlerrm='shared action limit reached'; end;
 assert not natal_waitlist('status');
end $$;
reset role;
do $$begin
 assert leva_private.launch_alerts()->>'limits_65m'='1';
 assert (select hits from leva_private.action_limits where account=fixture_id(2) and scope='join')=1;
 assert (select hits from leva_private.launch_budgets where scope='request')=0;
end $$;
update leva_private.launch_budgets set started=now()-interval '2 minutes' where scope='join';
set local role authenticated;
do $$begin assert natal_waitlist('join'); end $$;
rollback;
