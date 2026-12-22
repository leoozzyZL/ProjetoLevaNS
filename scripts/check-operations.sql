-- For an authorized operator, on the commercial pre-launch database only.
begin read only;
set local statement_timeout='5s';
do $$
declare health jsonb:=leva_private.operation_health();
begin
 raise notice 'Leva Nós %',health;
 if (health->>'gate_anomaly')::boolean
    or (health->>'pin_failures_15m')::bigint>=5
    or (health->>'locked_trips')::bigint>0
    or (health->>'unanswered_10m')::bigint>0
    or (health->>'unconfirmed_15m')::bigint>0
    or (health->>'missing_bills')::bigint>0 then
  raise exception 'Leva Nós requires operator review';
 end if;
end $$;
commit;
