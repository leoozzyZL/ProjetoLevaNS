-- Keep the account display name consistent with connected trips. Never change roles.
begin;
create or replace function public.leva_join() returns void language plpgsql security definer set search_path='' as $$
declare meta jsonb; account_role text;
begin
 if auth.uid() is null then raise exception 'Entre na sua conta.'; end if;
 select raw_user_meta_data into meta from auth.users where id=auth.uid();
 account_role := case meta->>'role' when 'Passageiro' then 'passenger' when 'Motorista' then 'driver' when 'Parceiro local' then 'partner' when 'Universidade' then 'institution' end;
 if account_role is null then raise exception 'Defina seu perfil na conta antes de continuar.'; end if;
 -- Synchronize the display name only. User-editable metadata cannot change the stored role.
 insert into public.leva_profiles(id,role,name) values(auth.uid(),account_role,left(coalesce(nullif(trim(meta->>'full_name'),''),'Participante'),80)) on conflict(id) do update set name=excluded.name where leva_profiles.name is distinct from excluded.name;
end $$;

create function public.leva_sync_auth_name() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update public.leva_profiles
 set name=left(coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'),''),'Participante'),80)
 where id=new.id
 and name is distinct from left(coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'),''),'Participante'),80);
 return new;
end $$;
revoke all on function public.leva_sync_auth_name() from public,anon,authenticated;
create trigger leva_auth_name_updated
 after update of raw_user_meta_data on auth.users
 for each row
 when ((old.raw_user_meta_data->>'full_name') is distinct from (new.raw_user_meta_data->>'full_name'))
 execute function public.leva_sync_auth_name();
-- Repair previously enrolled accounts without modifying any Auth metadata.
update public.leva_profiles p
 set name=left(coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'),''),'Participante'),80)
 from auth.users u
 where p.id=u.id
 and p.name is distinct from left(coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'),''),'Participante'),80);
commit;
