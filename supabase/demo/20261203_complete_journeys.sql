begin;
alter table public.leva_rides add column cancelled_by uuid references public.leva_profiles, add column cancel_reason text;
create table public.leva_ratings(ride_id uuid references public.leva_rides,author_id uuid references public.leva_profiles,stars int not null check(stars between 1 and 5),comment text not null default '' check(length(comment)<=300),created_at timestamptz default now(),primary key(ride_id,author_id));
create table public.leva_benefits(id uuid primary key default gen_random_uuid(),partner_id uuid not null references public.leva_profiles,business text not null check(length(business) between 1 and 100),title text not null check(length(title) between 1 and 100),category text not null check(length(category) between 1 and 60),benefit text not null check(length(benefit) between 1 and 200),conditions text not null check(length(conditions) between 1 and 300),audience text not null check(audience in ('all','driver','passenger')),discount numeric not null check(discount>0 and discount<=100),expires date not null,active boolean not null default true,created_at timestamptz default now());
create table public.leva_coupons(id uuid primary key default gen_random_uuid(),offer_id uuid not null references public.leva_benefits,owner_id uuid not null references public.leva_profiles,partner_id uuid not null references public.leva_profiles,code text not null unique default upper(replace(gen_random_uuid()::text,'-','')),title text not null,business text not null,conditions text not null,discount numeric not null,expires date not null,used_at timestamptz,amount numeric,saving numeric,created_at timestamptz default now(),unique(offer_id,owner_id));
create table public.leva_tickets(id uuid primary key default gen_random_uuid(),owner_id uuid not null references public.leva_profiles,ride_id uuid references public.leva_rides,subject text not null check(length(subject) between 1 and 80),description text not null check(length(description) between 1 and 500),resolved boolean not null default false,created_at timestamptz default now());
create table public.leva_favorites(owner_id uuid references public.leva_profiles,offer_id uuid references public.leva_benefits,primary key(owner_id,offer_id));
create table public.leva_requests(owner_id uuid references public.leva_profiles,request_id uuid,action text not null,payload jsonb not null,result uuid,created_at timestamptz default now(),primary key(owner_id,request_id));
alter table public.leva_ratings enable row level security;
alter table public.leva_benefits enable row level security;
alter table public.leva_coupons enable row level security;
alter table public.leva_tickets enable row level security;
alter table public.leva_favorites enable row level security;
alter table public.leva_requests enable row level security;
revoke all on public.leva_ratings,public.leva_benefits,public.leva_coupons,public.leva_tickets,public.leva_favorites,public.leva_requests from public,anon,authenticated;
grant select on public.leva_ratings,public.leva_benefits,public.leva_coupons,public.leva_tickets,public.leva_favorites to authenticated;
create policy ratings_own on public.leva_ratings for select to authenticated using(author_id=auth.uid());
create policy benefits_visible on public.leva_benefits for select to authenticated using(partner_id=auth.uid() or (active and expires>=(now() at time zone 'America/Fortaleza')::date and exists(select 1 from public.leva_profiles p where p.id=auth.uid() and p.role in ('driver','passenger') and (audience='all' or audience=p.role))));
create policy coupons_own on public.leva_coupons for select to authenticated using(owner_id=auth.uid() or partner_id=auth.uid());
create policy tickets_own on public.leva_tickets for select to authenticated using(owner_id=auth.uid());
create policy favorites_own on public.leva_favorites for select to authenticated using(owner_id=auth.uid());

-- Existing trip commands remain the authoritative state machine.
alter function public.leva_command(text,uuid,jsonb) rename to leva_command_core;
revoke all on function public.leva_command_core(text,uuid,jsonb) from public,anon,authenticated;
create function public.leva_command(p_action text,p_id uuid default null,p_data jsonb default '{}'::jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare me public.leva_profiles;r public.leva_rides;o public.leva_benefits;c public.leva_coupons;prior public.leva_requests;token uuid;result_id uuid;value numeric;today date:=(now() at time zone 'America/Fortaleza')::date;
begin
 select * into me from public.leva_profiles where id=auth.uid() for update;
 if me.id is null then raise exception 'Entre na sua conta.';end if;
 token:=nullif(p_data->>'request_id','')::uuid;
 if token is not null then
  select * into prior from public.leva_requests where owner_id=me.id and request_id=token;
  if found then
   if prior.action<>p_action or prior.payload<>jsonb_build_object('id',p_id,'data',p_data) then raise exception 'Identificador já usado em outra ação.';end if;
   return prior.result;
  end if;
 end if;
 if p_action='save_offer' then
  if me.role<>'partner' then raise exception 'Somente parceiros gerenciam ofertas.';end if;
  if nullif(p_data->>'expires','')::date<today then raise exception 'Escolha uma validade a partir de hoje.';end if;
  if p_id is not null then
   select * into o from public.leva_benefits where id=p_id and partner_id=me.id for update;
   if not found then raise exception 'Oferta não pertence ao seu negócio.';end if;
  end if;
  insert into public.leva_benefits(id,partner_id,business,title,category,benefit,conditions,audience,discount,expires)
  values(coalesce(p_id,gen_random_uuid()),me.id,trim(p_data->>'business'),trim(p_data->>'title'),trim(p_data->>'category'),trim(p_data->>'benefit'),trim(p_data->>'conditions'),p_data->>'audience',(p_data->>'discount')::numeric,(p_data->>'expires')::date)
  on conflict(id) do update set business=excluded.business,title=excluded.title,category=excluded.category,benefit=excluded.benefit,conditions=excluded.conditions,audience=excluded.audience,discount=excluded.discount,expires=excluded.expires returning id into result_id;
 elsif p_action='toggle_offer' then
  update public.leva_benefits set active=(p_data->>'active')::boolean where id=p_id and partner_id=me.id and me.role='partner' returning id into result_id;
  if result_id is null then raise exception 'Oferta não pertence ao seu negócio.';end if;
 elsif p_action in ('coupon','favorite') then
  select * into o from public.leva_benefits where id=p_id for update;
  if o.id is null or not o.active or o.expires<today or me.role not in ('driver','passenger') or o.audience not in ('all',me.role) then raise exception 'Oferta indisponível para seu perfil.';end if;
  if p_action='favorite' then
   if (p_data->>'saved')::boolean then insert into public.leva_favorites values(me.id,o.id) on conflict do nothing;else delete from public.leva_favorites where owner_id=me.id and offer_id=o.id;end if;
   result_id:=o.id;
  else
   insert into public.leva_coupons(offer_id,owner_id,partner_id,title,business,conditions,discount,expires) values(o.id,me.id,o.partner_id,o.title,o.business,o.conditions,o.discount,o.expires) on conflict(offer_id,owner_id) do nothing;
   select id into result_id from public.leva_coupons where offer_id=o.id and owner_id=me.id;
  end if;
 elsif p_action='redeem' then
  if me.role<>'partner' then raise exception 'Somente o negócio responsável valida o cupom.';end if;
  select * into c from public.leva_coupons where code=upper(trim(p_data->>'code')) and partner_id=me.id for update;
  if c.id is null then raise exception 'Cupom não encontrado neste negócio.';end if;
  if c.used_at is not null then raise exception 'Este cupom já foi utilizado.';end if;
  if c.expires<today then raise exception 'Cupom expirado.';end if;
  value:=round((p_data->>'amount')::numeric,2);
  if value is null or value<=0 or value>10000 or value='NaN'::numeric then raise exception 'Informe um valor entre R$ 0,01 e R$ 10.000.';end if;
  update public.leva_coupons set used_at=now(),amount=value,saving=round(value*discount/100,2) where id=c.id returning id into result_id;
 elsif p_action='ticket' then
  if p_id is not null and not exists(select 1 from public.leva_rides where id=p_id and me.id in (passenger_id,driver_id)) then raise exception 'Viagem não pertence à sua conta.';end if;
  insert into public.leva_tickets(owner_id,ride_id,subject,description) values(me.id,p_id,trim(p_data->>'subject'),trim(p_data->>'description')) returning id into result_id;
 elsif p_action='resolve_ticket' then
  update public.leva_tickets set resolved=true where id=p_id and owner_id=me.id returning id into result_id;
  if result_id is null then raise exception 'Protocolo não encontrado.';end if;
 elsif p_action='rate' then
  select * into r from public.leva_rides where id=p_id;
  if r.id is null or r.status<>'Concluída' or (me.id is distinct from r.passenger_id and me.id is distinct from r.driver_id) then raise exception 'Avalie somente uma viagem concluída da sua conta.';end if;
  insert into public.leva_ratings(ride_id,author_id,stars,comment) values(r.id,me.id,(p_data->>'stars')::int,trim(coalesce(p_data->>'comment',''))) on conflict do nothing;
  result_id:=r.id;
 else
  if p_action='cancel' and length(trim(coalesce(p_data->>'reason','Cancelamento solicitado pelo participante'))) not between 1 and 200 then raise exception 'Informe um motivo de até 200 caracteres.';end if;
  result_id:=public.leva_command_core(p_action,p_id,p_data);
  if p_action='cancel' then update public.leva_rides set cancelled_by=me.id,cancel_reason=trim(coalesce(p_data->>'reason','Cancelamento solicitado pelo participante')) where id=p_id;end if;
 end if;
 if token is not null then insert into public.leva_requests values(me.id,token,p_action,jsonb_build_object('id',p_id,'data',p_data),result_id,now());end if;
 return result_id;
end $$;
revoke all on function public.leva_command(text,uuid,jsonb) from public,anon;
grant execute on function public.leva_command(text,uuid,jsonb) to authenticated;
create function public.leva_extras_snapshot() returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Entre na sua conta.';end if;
 return jsonb_build_object(
 'benefits',coalesce((select jsonb_agg(to_jsonb(o) order by created_at desc) from public.leva_benefits o),'[]'),
 'coupons',coalesce((select jsonb_agg(to_jsonb(c) order by created_at desc) from public.leva_coupons c),'[]'),
 'tickets',coalesce((select jsonb_agg(to_jsonb(t) order by created_at desc) from public.leva_tickets t),'[]'),
 'ratings',coalesce((select jsonb_agg(to_jsonb(r)) from public.leva_ratings r),'[]'),
 'favorites',coalesce((select jsonb_agg(offer_id) from public.leva_favorites),'[]'));
end $$;
revoke all on function public.leva_extras_snapshot() from public,anon;
grant execute on function public.leva_extras_snapshot() to authenticated;
create function public.leva_trip_messages(p_ride uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.leva_rides where id=p_ride) then raise exception 'Viagem não pertence à sua conta.';end if;
 return coalesce((select jsonb_agg(to_jsonb(m) order by created_at,id) from public.leva_messages m where ride_id=p_ride),'[]');
end $$;
revoke all on function public.leva_trip_messages(uuid) from public,anon;
grant execute on function public.leva_trip_messages(uuid) to authenticated;
commit;
