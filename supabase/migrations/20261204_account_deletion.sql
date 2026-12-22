-- Auth account deletion retains an inaccessible, anonymized history identity.
begin;
alter table public.leva_profiles add column deleted_at timestamptz;
alter table public.leva_profiles drop constraint leva_profiles_id_fkey;
create function public.leva_account_active() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u where u.id=auth.uid()) and not exists(select 1 from public.leva_profiles p where p.id=auth.uid() and p.deleted_at is not null)
$$;
revoke all on function public.leva_account_active() from public,anon;
grant execute on function public.leva_account_active() to authenticated;
-- Restrictive policies also reject still-unexpired JWTs after deletion.
do $$declare t text;begin
 foreach t in array array['leva_profiles','leva_rides','leva_offers','leva_messages','leva_withdrawals','leva_ratings','leva_benefits','leva_coupons','leva_tickets','leva_favorites'] loop
 execute format('create policy account_must_exist on public.%I as restrictive for all to authenticated using (public.leva_account_active()) with check (public.leva_account_active())',t);
 end loop;
end$$;
-- Security-definer RPCs bypass RLS, so guard their entry explicitly too.
do $$declare f record;definition text;begin
 for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('leva_join','leva_snapshot','leva_command','leva_command_core') loop
 definition:=pg_get_functiondef(f.oid);
 definition:=regexp_replace(definition,'\mbegin\M',E'begin\n if not public.leva_account_active() then raise exception ''Conta excluída ou sessão inválida. Entre novamente.''; end if;','i');
 execute definition;
 end loop;
end$$;
create function public.leva_on_auth_delete() returns trigger language plpgsql security definer set search_path='' as $$
begin
 -- Lock the same profile as commands to serialize deletion with trip mutations.
 perform 1 from public.leva_profiles where id=old.id for update;
 update public.leva_profiles set name='Conta excluída',deleted_at=now(),online=false,selfie=false,verified=false,documents='Pendente',destination='Qualquer destino' where id=old.id;
 update public.leva_rides set status='Cancelada',cancelled_by=old.id,cancel_reason='Conta de um participante excluída',updated_at=now() where (passenger_id=old.id or driver_id=old.id) and status in ('Solicitada','Aceita','Em andamento');
 update public.leva_offers set status='Encerrada' where driver_id=old.id or ride_id in(select id from public.leva_rides where status='Cancelada' and (passenger_id=old.id or driver_id=old.id));
 update public.leva_messages set body='Mensagem removida após exclusão da conta.' where sender_id=old.id;
 update public.leva_ratings set comment='' where author_id=old.id;
 delete from public.leva_tickets where owner_id=old.id;
 delete from public.leva_favorites where owner_id=old.id;
 delete from public.leva_requests where owner_id=old.id;
 update public.leva_benefits set active=false,business='Negócio removido',title='Oferta encerrada',benefit='Oferta encerrada',conditions='Conta do parceiro excluída' where partner_id=old.id;
 update public.leva_coupons set business='Negócio removido',title='Oferta encerrada',conditions='Conta do parceiro excluída',expires=least(expires,(now() at time zone 'America/Fortaleza')::date-1) where partner_id=old.id;
 return old;
end$$;
revoke all on function public.leva_on_auth_delete() from public,anon,authenticated;
create trigger leva_auth_deleted before delete on auth.users for each row execute function public.leva_on_auth_delete();
commit;
