
reset role;
delete from auth.users where id='a3000000-0000-4000-8000-000000000001';
select pg_temp.check_true(not exists(select 1 from auth.users where id='a3000000-0000-4000-8000-000000000001'),'fictitious Auth identity deleted');
select pg_temp.check_true((select deleted_at is not null and name='Conta excluída' from public.leva_profiles where id='a3000000-0000-4000-8000-000000000001'),'history identity anonymized');
select pg_temp.check_true(exists(select 1 from public.leva_rides where passenger_id='a3000000-0000-4000-8000-000000000001' and status='Concluída'),'shared trips retained');
set local role authenticated;
select set_config('request.jwt.claim.sub','a3000000-0000-4000-8000-000000000001',true);
select pg_temp.check_true(not public.leva_account_active(),'deleted account rejected');
select pg_temp.check_true((select count(*)=0 from public.leva_rides),'old token cannot read trips');
do $$begin begin perform public.leva_snapshot();raise exception 'FAIL: deleted account snapshot';exception when others then if sqlerrm like 'FAIL:%' then raise;end if;end;end$$;
do $$begin begin perform public.leva_command('verify');raise exception 'FAIL: deleted account command';exception when others then if sqlerrm like 'FAIL:%' then raise;end if;end;end$$;
select set_config('request.jwt.claim.sub','a3000000-0000-4000-8000-000000000004',true);
select pg_temp.check_true(public.leva_account_active(),'other account remains active');
select pg_temp.check_true((public.leva_snapshot()->'finance'->>'count')::int=2,'driver history and earnings preserved');
reset role;
delete from auth.users where id in ('a3000000-0000-4000-8000-000000000004','a3000000-0000-4000-8000-000000000006');
select pg_temp.check_true(not exists(select 1 from auth.users where id in ('a3000000-0000-4000-8000-000000000004','a3000000-0000-4000-8000-000000000006')),'driver and partner deletion supported');
