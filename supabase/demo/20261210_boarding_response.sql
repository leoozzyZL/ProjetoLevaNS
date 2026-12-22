begin;
-- Preserve successful UUID responses on the wire. Invalid PINs must reach
-- older clients as errors without undoing the failed-attempt counter.
alter function public.leva_command(text,uuid,jsonb) rename to leva_command_checked;
revoke all on function public.leva_command_checked(text,uuid,jsonb) from public,anon,authenticated;

create function public.leva_command(p_action text,p_id uuid default null,p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result_id uuid;
begin
  result_id := public.leva_command_checked(p_action,p_id,p_data);
  if p_action='start' and result_id is null then
    perform set_config('response.status','409',true);
    return jsonb_build_object('code','P0001','message','PIN incorreto. Confira no embarque. Após 5 erros, aguarde 5 minutos.');
  end if;
  return to_jsonb(result_id);
end $$;
revoke all on function public.leva_command(text,uuid,jsonb) from public,anon;
grant execute on function public.leva_command(text,uuid,jsonb) to authenticated;

-- Cancellations caused by account deletion do not go through leva_command.
create function public.leva_clear_boarding_pin() returns trigger language plpgsql security definer set search_path='' as $$
begin
  delete from public.leva_secrets where ride_id=new.id;
  return new;
end $$;
revoke all on function public.leva_clear_boarding_pin() from public,anon,authenticated;
create trigger leva_clear_pin after update of status on public.leva_rides for each row
when (new.status in ('Cancelada','Em andamento','Concluída') and new.status is distinct from old.status)
execute function public.leva_clear_boarding_pin();
notify pgrst, 'reload schema';
commit;
