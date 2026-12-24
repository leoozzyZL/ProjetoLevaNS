begin;
-- Only the role is shared. Account identifiers and PINs stay off the Realtime feed.
create table public.pix_chat (
 ride uuid not null references leva_private.pix_journeys(id) on delete cascade,
 seq smallint not null check(seq between 1 and 200),
 sender text not null check(sender in ('passenger','driver')),
 nonce uuid not null,
 body text not null check(char_length(body) between 1 and 400),
 sent_at timestamptz not null default clock_timestamp(),
 primary key(ride,seq),
 unique(ride,sender,nonce)
);
alter table public.pix_chat enable row level security;
revoke all on public.pix_chat from public,anon,authenticated,service_role;
grant select on public.pix_chat to authenticated;

create function leva_private.pix_chat_role(target uuid) returns text
language sql stable security definer set search_path='' as $$
 with viewer as materialized (select leva_private.ride_identity() as uid)
 select case
  when j.passenger=v.uid and exists(select from public.pix_sandbox s where s.account=v.uid)
    then 'passenger'
  when w.account=v.uid and w.active then 'driver'
 end from leva_private.pix_journeys j join leva_private.pix_wallets w on w.id=j.wallet
 cross join viewer v where j.id=target
$$;
revoke all on function leva_private.pix_chat_role(uuid) from public,anon,authenticated,service_role;
grant execute on function leva_private.pix_chat_role(uuid) to authenticated;
create policy participants_read on public.pix_chat for select to authenticated
 using (leva_private.pix_chat_role(ride) is not null);

-- Serialize with phase changes. Replaying a successful request returns the original row.
create function leva_private.natal_pix_chat(target uuid, token uuid, content text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 viewer uuid:=leva_private.ride_identity();
 actor text;
 state text;
 msg public.pix_chat;
 cleaned text:=btrim(regexp_replace(content,'[[:space:]]+',' ','g'));
 n int;
begin
 if target is null and token is null and content is null then
  return (select coalesce(jsonb_agg(to_jsonb(h) order by h.created_at desc),'[]'::jsonb) from (
    select j.id,j.origin,j.destination,j.created_at,leva_private.pix_chat_role(j.id) as role
    from leva_private.pix_journeys j join leva_private.pix_wallets w on w.id=j.wallet
    where (j.passenger=viewer or w.account=viewer) and j.phase in ('completed','cancelled')
      and leva_private.pix_chat_role(j.id) is not null
      and exists(select from public.pix_chat m where m.ride=j.id)
    order by j.created_at desc limit 20
  ) h);
 end if;
 actor:=leva_private.pix_chat_role(target);
 if actor is null then raise exception 'chat unavailable' using errcode='42501'; end if;
 select phase into state from leva_private.pix_journeys where id=target for update;
 if token is null or cleaned is null or char_length(cleaned) not between 1 and 400
    or char_length(regexp_replace(cleaned,'[^0-9]','','g'))>=6 then
   raise exception 'invalid chat text' using errcode='22023';
 end if;
 select * into msg from public.pix_chat where ride=target and sender=actor and nonce=token;
 if found then
   if msg.body<>cleaned then raise exception 'conflicting message'; end if;
   return to_jsonb(msg);
 end if;
 if state not in ('accepted','arrived','underway') then raise exception 'chat closed'; end if;
 select count(*) into n from public.pix_chat where ride=target;
 if n>=200 then raise exception 'chat full'; end if;
 if (select count(*) from public.pix_chat where ride=target and sender=actor
      and sent_at>clock_timestamp()-interval '1 minute')>=15 then
   raise exception 'message limit' using errcode='PT429';
 end if;
 insert into public.pix_chat(ride,seq,sender,nonce,body)
 values (target,n+1,actor,token,cleaned) returning * into msg;
 return to_jsonb(msg);
end $$;
create function public.natal_pix_chat(target uuid default null,token uuid default null,content text default null)
returns jsonb language sql security invoker set search_path=''
return leva_private.natal_pix_chat($1,$2,$3);
revoke all on function public.natal_pix_chat(uuid,uuid,text),leva_private.natal_pix_chat(uuid,uuid,text)
 from public,anon,authenticated,service_role;
grant execute on function public.natal_pix_chat(uuid,uuid,text),leva_private.natal_pix_chat(uuid,uuid,text)
 to authenticated;
do $$begin
 if exists(select from pg_publication where pubname='supabase_realtime' and not puballtables) then
  alter publication supabase_realtime add table public.pix_chat;
 end if;
end $$;
commit;
