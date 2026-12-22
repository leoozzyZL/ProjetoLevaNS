-- For an authorized operator, on the commercial pre-launch database only.
begin read only;
set local statement_timeout='5s';
do $$
declare report jsonb:=leva_private.launch_alerts();
begin
 raise notice 'Leva Nós %',report;
 if (report->>'alert')::boolean is distinct from false then
  raise exception 'Leva Nós requires operator review';
 end if;
 if (report->>'review_30d')::bigint>0 then
  raise notice 'Revisar auditoria de 30 dias. Nenhum registro foi apagado.';
 end if;
end $$;
commit;
