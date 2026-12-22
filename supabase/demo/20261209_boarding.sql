-- Apply only to the academic database after 20261204_account_deletion.
begin;
alter table public.leva_secrets add column failures int not null default 0,
  add column locked_until timestamptz;
-- A PIN is needed only while the passenger waits to board.
delete from public.leva_secrets s using public.leva_rides r
where r.id=s.ride_id and r.status not in ('Solicitada','Aceita');
update public.leva_requests set payload=payload #- '{data,pin}' where action='start';

alter function public.leva_command(text,uuid,jsonb) rename to leva_command_internal;
revoke all on function public.leva_command_internal(text,uuid,jsonb) from public,anon,authenticated;
create function public.leva_command(p_action text,p_id uuid default null,p_data jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  caller uuid := auth.uid();
  token uuid;
  prior public.leva_requests;
  secret public.leva_secrets;
  result_id uuid;
  clean jsonb;
begin
  if p_action is distinct from 'start' then
    result_id:=public.leva_command_internal(p_action,p_id,p_data);
    if p_action='cancel' then delete from public.leva_secrets where ride_id=result_id; end if;
    return result_id;
  end if;
  if not public.leva_account_active() then raise exception 'Sessão inválida.'; end if;
  perform 1 from public.leva_profiles where id=caller and role='driver' for update;
  if not found then raise exception 'Apenas o motorista pode iniciar.'; end if;
  token:=nullif(p_data->>'request_id','')::uuid;
  clean:=jsonb_build_object('id',p_id,'data',jsonb_build_object('request_id',token));
  if token is not null then
    select * into prior from public.leva_requests where owner_id=caller and request_id=token;
    if found then
      if prior.action<>'start' or prior.payload is distinct from clean then
        raise exception 'Identificador já usado em outra ação.';
      end if;
      return prior.result;
    end if;
  end if;
  perform 1 from public.leva_rides where id=p_id and driver_id=caller
    and status='Aceita' and pickup=100 for update;
  if not found then raise exception 'Confirme a chegada ao embarque antes de iniciar.'; end if;
  select * into secret from public.leva_secrets where ride_id=p_id for update;
  if not found then raise exception 'PIN indisponível. Cancele e solicite outra viagem.'; end if;
  if secret.locked_until>clock_timestamp() then
    raise exception 'PIN bloqueado temporariamente. Tente novamente em % segundos.',
      greatest(1,ceil(extract(epoch from secret.locked_until-clock_timestamp())));
  end if;
  if (p_data->>'pin') is distinct from secret.pin then
    update public.leva_secrets set failures=(failures+1)%5,
      locked_until=case when failures>=4 then clock_timestamp()+interval '5 minutes' end
      where ride_id=p_id;
    -- Raising an exception here would roll back the failed-attempt counter.
    result_id:=null;
  else
    result_id:=public.leva_command_core('start',p_id,jsonb_build_object('pin',secret.pin));
    delete from public.leva_secrets where ride_id=p_id;
  end if;
  if token is not null then
    insert into public.leva_requests(owner_id,request_id,action,payload,result)
      values(caller,token,'start',clean,result_id);
  end if;
  return result_id;
end $$;
revoke all on function public.leva_command(text,uuid,jsonb) from public,anon;
grant execute on function public.leva_command(text,uuid,jsonb) to authenticated;
commit;
