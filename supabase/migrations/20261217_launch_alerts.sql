begin;
-- One row per operation, independent of account and network address.
create table leva_private.launch_budgets (
 scope text primary key check(scope in ('join','request','decline','decision')),
 max_hits integer not null check(max_hits>0),
 started timestamptz not null default clock_timestamp(),
 hits integer not null default 0 check(hits>=0),
 reached_at timestamptz
);
alter table leva_private.launch_budgets enable row level security;
revoke all on leva_private.launch_budgets from public,anon,authenticated,service_role;
insert into leva_private.launch_budgets(scope,max_hits)
 values ('join',60),('request',120),('decline',240),('decision',90);

-- Run only after the per-account quota accepts a new write. No credit for rolled
-- back operations. Lock one bucket and evaluate its window after acquiring it.
create function leva_private.consume_launch_budget() returns trigger language plpgsql set search_path='' as $$
declare b leva_private.launch_budgets; ts timestamptz;
begin
 select * into strict b from leva_private.launch_budgets where scope=new.scope for update;
 ts:=clock_timestamp();
 if b.started<=ts-interval '60 seconds' then b.started:=ts; b.hits:=0; end if;
 if b.hits>=b.max_hits then
  raise log 'leva_global_limit scope=%',b.scope;
  raise exception 'shared action limit reached' using errcode='PT429';
 end if;
 update leva_private.launch_budgets
 set started=b.started,hits=b.hits+1,
     reached_at=case when b.hits+1=b.max_hits then ts else b.reached_at end
 where scope=b.scope;
 return null;
end $$;
create trigger shared_limit after insert or update of hits on leva_private.action_limits
 for each row execute function leva_private.consume_launch_budget();

-- Aggregate only. No IDs, log text, destinations, amounts or user input.
create function leva_private.launch_alerts() returns jsonb
language sql stable set search_path='' as $$
 with data as (
  select leva_private.operation_health() as health,
   (select count(*) from leva_private.action_log where logged_at<=now()-interval '720 hours') as due,
   (select count(*) from leva_private.launch_budgets where reached_at>=now()-interval '65 minutes') as limits,
   (select count(*) from leva_private.launch_budgets) as configured,
   (select count(*) from leva_private.action_log where event='invalid_pin'
      and logged_at>=now()-interval '65 minutes') as pins
 )
 select jsonb_build_object(
  'health',health,'review_30d',due,'limits_65m',limits,'pin_failures_65m',pins,
  'alert', (health->>'gate_anomaly')::boolean or configured<>4 or limits>0 or pins>=5
    or (health->>'locked_trips')::bigint>0 or (health->>'unanswered_10m')::bigint>0
    or (health->>'unconfirmed_15m')::bigint>0 or (health->>'missing_bills')::bigint>0
 ) from data
$$;
revoke all on function leva_private.consume_launch_budget(),leva_private.launch_alerts()
 from public,anon,authenticated,service_role;
commit;
