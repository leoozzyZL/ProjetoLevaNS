-- Leva Nós: connected academic demonstration. No charges, live GPS or real checks.
begin;
do $$ begin
 if to_regclass('leva_private.natal_waitlist') is not null then
   raise exception 'Use bancos separados para a demonstração e a lista pública.';
 end if;
end $$;
create table public.leva_profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 role text not null check(role in ('passenger','driver','partner','institution')),
 name text not null, verified boolean not null default false,
 documents text not null default 'Pendente' check(documents in ('Pendente','Em análise','Aprovado')),
 selfie boolean not null default false, online boolean not null default false,
 destination text not null default 'Qualquer destino' check(destination in ('Qualquer destino','Tirol','Lagoa Nova','Praias urbanas')),
 last_seen timestamptz not null default now()
);
create table public.leva_rides (
 id uuid primary key default gen_random_uuid(), passenger_id uuid not null references public.leva_profiles,
 driver_id uuid references public.leva_profiles,
 origin text not null, destination text not null, zone text not null,
 km numeric not null, minutes integer not null, category text not null, women boolean not null default false,
 payment text not null, cash numeric not null default 0,
 fare numeric not null, fee numeric not null default 1, commission numeric not null default 0,
 total numeric not null, net numeric not null,
 status text not null default 'Solicitada' check(status in ('Solicitada','Aceita','Em andamento','Concluída','Cancelada')),
 pickup integer not null default 0 check(pickup between 0 and 100), progress integer not null default 0 check(progress between 0 and 100),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(passenger_id is distinct from driver_id)
);
create unique index leva_one_passenger_trip on public.leva_rides(passenger_id) where status in ('Solicitada','Aceita','Em andamento');
create unique index leva_one_driver_trip on public.leva_rides(driver_id) where status in ('Aceita','Em andamento');
create index leva_rides_history on public.leva_rides(passenger_id,created_at desc);
create index leva_driver_history on public.leva_rides(driver_id,created_at desc);
create table public.leva_secrets (ride_id uuid primary key references public.leva_rides on delete cascade, pin text not null);
create table public.leva_offers (
 ride_id uuid not null references public.leva_rides on delete cascade, driver_id uuid not null references public.leva_profiles,
 status text not null default 'Pendente' check(status in ('Pendente','Recusada','Aceita','Encerrada')),
 primary key(ride_id,driver_id)
);
create index leva_offers_driver on public.leva_offers(driver_id,status);
create table public.leva_messages (
 id uuid primary key default gen_random_uuid(), ride_id uuid not null references public.leva_rides on delete cascade,
 sender_id uuid not null references public.leva_profiles, body text not null check(length(body) between 1 and 300), created_at timestamptz not null default now()
);
create index leva_messages_ride on public.leva_messages(ride_id,created_at);
create table public.leva_withdrawals (
 id uuid primary key default gen_random_uuid(), driver_id uuid not null references public.leva_profiles,
 amount numeric not null check(amount>0), created_at timestamptz not null default now()
);
alter table public.leva_profiles enable row level security;
alter table public.leva_rides enable row level security;
alter table public.leva_secrets enable row level security;
alter table public.leva_offers enable row level security;
alter table public.leva_messages enable row level security;
alter table public.leva_withdrawals enable row level security;
-- Writes only through validated commands. No client can set prices, ownership or status directly.
revoke all on public.leva_profiles,public.leva_rides,public.leva_secrets,public.leva_offers,public.leva_messages,public.leva_withdrawals from anon,authenticated;
grant select on public.leva_profiles,public.leva_rides,public.leva_offers,public.leva_messages,public.leva_withdrawals to authenticated;
create policy leva_own_profile on public.leva_profiles for select to authenticated using(id=(select auth.uid()));
create policy leva_own_rides on public.leva_rides for select to authenticated using(passenger_id=(select auth.uid()) or driver_id=(select auth.uid()));
create policy leva_own_offers on public.leva_offers for select to authenticated using(driver_id=(select auth.uid()));
create policy leva_own_messages on public.leva_messages for select to authenticated using(exists(select 1 from public.leva_rides r where r.id=ride_id and ((select auth.uid())=r.passenger_id or (select auth.uid())=r.driver_id)));
create policy leva_own_withdrawals on public.leva_withdrawals for select to authenticated using(driver_id=(select auth.uid()));

create function public.leva_join() returns void language plpgsql security definer set search_path='' as $$
declare meta jsonb; account_role text;
begin
 if auth.uid() is null then raise exception 'Entre na sua conta.'; end if;
 select raw_user_meta_data into meta from auth.users where id=auth.uid();
 account_role := case meta->>'role' when 'Passageiro' then 'passenger' when 'Motorista' then 'driver' when 'Parceiro local' then 'partner' when 'Universidade' then 'institution' end;
 if account_role is null then raise exception 'Defina seu perfil na conta antes de continuar.'; end if;
 -- Synchronize the display name only. User-editable metadata cannot change the stored role.
 insert into public.leva_profiles(id,role,name) values(auth.uid(),account_role,left(coalesce(nullif(trim(meta->>'full_name'),''),'Participante'),80)) on conflict(id) do update set name=excluded.name where leva_profiles.name is distinct from excluded.name;
end $$;

create function public.leva_distribute() returns void language sql security definer set search_path='' as $$
 insert into public.leva_offers(ride_id,driver_id)
 select r.id,p.id from public.leva_rides r cross join public.leva_profiles p
 where r.status='Solicitada' and p.role='driver' and p.online and p.selfie and p.documents='Aprovado' and p.last_seen>now()-interval '90 seconds'
 and (p.destination='Qualquer destino' or p.destination=r.zone)
 and not exists(select 1 from public.leva_rides a where a.driver_id=p.id and a.status in ('Aceita','Em andamento'))
 -- No claim of verified gender or vehicle capacity: connected mode currently offers Essencial only.
 on conflict(ride_id,driver_id) do nothing;
$$;
revoke all on function public.leva_distribute() from public,anon,authenticated;

create function public.leva_snapshot() returns jsonb language plpgsql security definer set search_path='' as $$
declare me public.leva_profiles; result jsonb;
begin
 select * into me from public.leva_profiles where id=auth.uid();
 if me.id is null then raise exception 'Entre novamente para carregar seu painel.'; end if;
 select jsonb_build_object(
 'profile',to_jsonb(me),
 'rides',coalesce((select jsonb_agg(to_jsonb(r)||jsonb_build_object('passenger_name',p.name,'driver_name',d.name,'pin',case when r.passenger_id=auth.uid() then sec.pin else null end) order by r.created_at desc)
 from (select * from public.leva_rides where passenger_id=auth.uid() or driver_id=auth.uid() order by created_at desc limit 100) r
 join public.leva_profiles p on p.id=r.passenger_id left join public.leva_profiles d on d.id=r.driver_id left join public.leva_secrets sec on sec.ride_id=r.id),'[]'::jsonb),
 'offers',coalesce((select jsonb_agg(to_jsonb(r)-'passenger_id'||jsonb_build_object('passenger_name','Passageiro cadastrado') order by r.created_at)
 from public.leva_offers o join public.leva_rides r on r.id=o.ride_id
 where me.role='driver' and me.online and o.driver_id=auth.uid() and o.status='Pendente' and r.status='Solicitada'
 and (me.destination='Qualquer destino' or me.destination=r.zone)
 and not exists(select 1 from public.leva_rides a where a.driver_id=auth.uid() and a.status in ('Aceita','Em andamento'))),'[]'::jsonb),
 'messages',coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at) from (select m.* from public.leva_messages m join public.leva_rides r on r.id=m.ride_id where r.passenger_id=auth.uid() or r.driver_id=auth.uid() order by m.created_at desc limit 200) m),'[]'::jsonb),
 'finance',jsonb_build_object('count',(select count(*) from public.leva_rides where driver_id=auth.uid() and status='Concluída'),'net',(select coalesce(sum(net),0) from public.leva_rides where driver_id=auth.uid() and status='Concluída'),'cash',(select coalesce(sum(total),0) from public.leva_rides where driver_id=auth.uid() and status='Concluída' and payment='Dinheiro'),'withdrawn',(select coalesce(sum(amount),0) from public.leva_withdrawals where driver_id=auth.uid())),
 'withdrawals',coalesce((select jsonb_agg(to_jsonb(w) order by created_at desc) from public.leva_withdrawals w where w.driver_id=auth.uid()),'[]'::jsonb)
 ) into result;
 return result;
end $$;

create function public.leva_command(p_action text,p_id uuid default null,p_data jsonb default '{}'::jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare me public.leva_profiles; r public.leva_rides; route jsonb; amount numeric; fare numeric; cash numeric; method text; new_id uuid;
begin
 if auth.uid() is null then raise exception 'Entre na sua conta.'; end if;
 -- Per-account serialization also prevents simultaneous withdrawals or shifts.
 select * into me from public.leva_profiles where id=auth.uid() for update;
 if me.id is null then raise exception 'Reabra seu painel para iniciar a conexão.'; end if;
 if me.role not in ('passenger','driver') then raise exception 'Seu perfil não possui controles de viagem.'; end if;
 if p_action='ping' then
  update public.leva_profiles set last_seen=now() where id=me.id;
  perform public.leva_distribute(); return null;
 end if;
 if p_action='verify' and me.role='passenger' then update public.leva_profiles set verified=true where id=me.id; return null; end if;
 if p_action in ('documents','approve','selfie','online','offline','filter') then
  if me.role<>'driver' then raise exception 'Somente motoristas gerenciam o turno.'; end if;
  if p_action='documents' then
   if exists(select 1 from public.leva_rides where driver_id=me.id and status in ('Aceita','Em andamento')) then raise exception 'Finalize a corrida antes de reiniciar a preparação.'; end if;
   update public.leva_profiles set documents='Em análise',selfie=false,online=false where id=me.id;
  elsif p_action='approve' then
   if me.documents<>'Em análise' then raise exception 'Envie os documentos fictícios primeiro.'; end if;
   update public.leva_profiles set documents='Aprovado' where id=me.id;
  elsif p_action='selfie' then
   if me.documents<>'Aprovado' then raise exception 'Conclua a análise fictícia primeiro.'; end if;
   update public.leva_profiles set selfie=true where id=me.id;
  elsif p_action='online' then
   if me.documents<>'Aprovado' or not me.selfie then raise exception 'Conclua a preparação e a selfie fictícia.'; end if;
   update public.leva_profiles set online=true,last_seen=now() where id=me.id; perform public.leva_distribute();
  elsif p_action='offline' then
   if exists(select 1 from public.leva_rides where driver_id=me.id and status in ('Aceita','Em andamento')) then raise exception 'Finalize ou cancele sua corrida antes de encerrar o turno.'; end if;
   update public.leva_profiles set online=false,selfie=false where id=me.id;
  else
   if coalesce(p_data->>'destination','') not in ('Qualquer destino','Tirol','Lagoa Nova','Praias urbanas') then raise exception 'Escolha uma região disponível.'; end if;
   update public.leva_profiles set destination=p_data->>'destination',last_seen=now() where id=me.id; perform public.leva_distribute();
  end if;
  return null;
 end if;
 if p_action='request' then
  if me.role<>'passenger' or not me.verified then raise exception 'Valide sua identidade fictícia como passageiro.'; end if;
  if exists(select 1 from public.leva_rides where passenger_id=me.id and status in ('Solicitada','Aceita','Em andamento')) then raise exception 'Você já tem uma viagem em aberto.'; end if;
  route := case p_data->>'route'
   when '0' then '{"origin":"UFRN, Lagoa Nova, Natal/RN","destination":"Midway Mall, Tirol, Natal/RN","zone":"Tirol","km":5.1,"minutes":13}'::jsonb
   when '1' then '{"origin":"Praça Cívica, Petrópolis, Natal/RN","destination":"Praia do Meio, Natal/RN","zone":"Praias urbanas","km":2,"minutes":7}'::jsonb
   when '2' then '{"origin":"Via Direta, Lagoa Nova, Natal/RN","destination":"Arena das Dunas, Lagoa Nova, Natal/RN","zone":"Lagoa Nova","km":3.1,"minutes":9}'::jsonb end;
  if route is null then raise exception 'Escolha um trajeto de exemplo em Natal.'; end if;
  method:=p_data->>'payment';
  if method is null or method not in ('Pix','Cartão de crédito','Cartão de débito','Carteira demo','Dinheiro') then raise exception 'Escolha uma forma de pagamento fictício.'; end if;
  fare:=round((route->>'km')::numeric*2,2); cash:=coalesce((p_data->>'cash')::numeric,0);
  if cash<0 or cash='NaN'::numeric or cash>10000 or (method='Dinheiro' and cash<>0 and cash<fare+1) then raise exception 'Informe troco igual ou maior que o total, ou zero para valor exato.'; end if;
  insert into public.leva_rides(passenger_id,origin,destination,zone,km,minutes,category,payment,cash,fare,total,net)
   values(me.id,route->>'origin',route->>'destination',route->>'zone',(route->>'km')::numeric,(route->>'minutes')::int,'Essencial',method,case when method='Dinheiro' then cash else 0 end,fare,fare+1,fare) returning id into new_id;
  insert into public.leva_secrets values(new_id,(1000+floor(random()*9000))::int::text);
  perform public.leva_distribute(); return new_id;
 end if;
 if p_action='withdraw' then
  if me.role<>'driver' then raise exception 'Somente motoristas consultam repasses.'; end if;
  select coalesce(sum(net-case when payment='Dinheiro' then total else 0 end),0)-(select coalesce(sum(w.amount),0) from public.leva_withdrawals w where w.driver_id=me.id) into amount from public.leva_rides where driver_id=me.id and status='Concluída';
  if amount<=0 then raise exception 'Nenhum saldo positivo para repasse fictício.'; end if;
  insert into public.leva_withdrawals(driver_id,amount) values(me.id,amount); return null;
 end if;
 select * into r from public.leva_rides where id=p_id for update;
 if r.id is null then raise exception 'Viagem não encontrada.'; end if;
 if p_action in ('accept','decline') then
  if me.role<>'driver' or not me.online or not me.selfie or me.documents<>'Aprovado' then raise exception 'Fique disponível como motorista após a preparação.'; end if;
  if r.status<>'Solicitada' or (me.destination<>'Qualquer destino' and me.destination<>r.zone) or not exists(select 1 from public.leva_offers where ride_id=r.id and driver_id=me.id and status='Pendente') then raise exception 'Este pedido não está mais disponível para você.'; end if;
  if p_action='decline' then update public.leva_offers set status='Recusada' where ride_id=r.id and driver_id=me.id; return r.id; end if;
  if exists(select 1 from public.leva_rides where driver_id=me.id and status in ('Aceita','Em andamento')) then raise exception 'Você já possui uma corrida em aberto.'; end if;
  update public.leva_rides set driver_id=me.id,status='Aceita',updated_at=now() where id=r.id;
  update public.leva_offers set status=case when driver_id=me.id then 'Aceita' else 'Encerrada' end where ride_id=r.id and status='Pendente';
  return r.id;
 end if;
 if me.id is distinct from r.passenger_id and me.id is distinct from r.driver_id then raise exception 'Esta viagem não pertence à sua conta.'; end if;
 if p_action='message' then
  if r.status not in ('Aceita','Em andamento') then raise exception 'O chat fica disponível após o aceite e durante a viagem.'; end if;
  if length(trim(coalesce(p_data->>'text',''))) not between 1 and 300 then raise exception 'Escreva uma mensagem de até 300 caracteres.'; end if;
  insert into public.leva_messages(ride_id,sender_id,body) values(r.id,me.id,trim(p_data->>'text')); return r.id;
 end if;
 if p_action='cancel' then
  if r.status not in ('Solicitada','Aceita','Em andamento') then raise exception 'A viagem já foi encerrada.'; end if;
  update public.leva_rides set status='Cancelada',updated_at=now() where id=r.id;
  update public.leva_offers set status='Encerrada' where ride_id=r.id and status='Pendente';
  perform public.leva_distribute(); return r.id;
 end if;
 if me.role<>'driver' or r.driver_id is distinct from me.id then raise exception 'Somente o motorista desta viagem controla estas etapas.'; end if;
 if p_action='move' then
  if r.status='Aceita' then update public.leva_rides set pickup=least(100,pickup+50),updated_at=now() where id=r.id;
  elsif r.status='Em andamento' then update public.leva_rides set progress=least(100,progress+25),updated_at=now() where id=r.id;
  else raise exception 'A corrida não está em uma etapa de deslocamento.'; end if;
 elsif p_action='start' then
  if r.status<>'Aceita' or r.pickup<100 then raise exception 'Simule a chegada ao embarque antes de iniciar.'; end if;
  if coalesce(p_data->>'pin','')<>(select pin from public.leva_secrets where ride_id=r.id) then raise exception 'PIN incorreto. Peça os quatro números ao passageiro.'; end if;
  update public.leva_rides set status='Em andamento',updated_at=now() where id=r.id;
 elsif p_action='finish' then
  if r.status<>'Em andamento' or r.progress<100 then raise exception 'Complete o percurso fictício antes de concluir.'; end if;
  update public.leva_rides set status='Concluída',updated_at=now() where id=r.id; perform public.leva_distribute();
 else raise exception 'Ação não disponível para seu perfil.';
 end if;
 return r.id;
end $$;
revoke all on function public.leva_join(),public.leva_snapshot(),public.leva_command(text,uuid,jsonb) from public,anon;
grant execute on function public.leva_join(),public.leva_snapshot(),public.leva_command(text,uuid,jsonb) to authenticated;
alter publication supabase_realtime add table public.leva_profiles,public.leva_rides,public.leva_offers,public.leva_messages,public.leva_withdrawals;
commit;
