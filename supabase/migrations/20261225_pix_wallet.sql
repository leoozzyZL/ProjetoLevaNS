begin;
-- Dedicated simulation. No access to commercial payment tables or banking credentials.
create table leva_private.pix_wallets(
 id uuid primary key default gen_random_uuid(),
 account uuid unique references auth.users(id) on delete set null deferrable initially deferred,
 active boolean not null default true
);
create table leva_private.pix_splits(
 ride uuid primary key references public.pix_trips,
 wallet uuid not null references leva_private.pix_wallets,
 commission integer not null check(commission>=0),
 unique(ride,wallet)
);
create index pix_wallet_rides on leva_private.pix_splits(wallet);
create table leva_private.pix_entries(
 wallet uuid references leva_private.pix_wallets not null,
 ride uuid,
 kind text not null check(kind in ('credit','reversal','payout')),
 cents bigint not null,
 request_id uuid,
 posted_at timestamptz not null default clock_timestamp(),
 foreign key(ride,wallet) references leva_private.pix_splits(ride,wallet),
 unique(ride,kind),
 unique(wallet,request_id),
 check(case when kind='payout' then ride is null and request_id is not null and cents<0
 else ride is not null and request_id is null and
   ((kind='credit' and cents>=0) or (kind='reversal' and cents<=0)) end)
);
create index pix_wallet_history on leva_private.pix_entries(wallet,posted_at desc);
do $$ declare t text; begin
 foreach t in array array['pix_wallets','pix_splits','pix_entries'] loop
  execute format('alter table leva_private.%I enable row level security',t);
  execute format('revoke all on leva_private.%I from public,anon,authenticated,service_role',t);
  if t<>'pix_wallets' then
   execute format('create trigger immutable before update or delete on leva_private.%I for each row execute function leva_private.freeze_payment()',t);
  end if;
 end loop;
end $$;

-- Copy the split only from a completed, explicitly sandboxed bill.
create or replace function leva_private.pix_test_bill() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.pix_trips(ride,account,customer,label,fare,fee)
 select new.ride,new.passenger,p.customer,q.origin||' → '||q.destination,new.fare,new.fee
 from leva_private.rides r join leva_private.ride_quotes q on q.id=r.quote
 join public.pix_sandbox p on p.account=new.passenger
 where r.id=new.ride and r.phase='completed' and q.tariff_version='sandbox-v1';
 if found then
   insert into leva_private.pix_splits(ride,wallet,commission)
   select new.ride,id,new.commission from leva_private.pix_wallets
   where account=new.driver and account<>new.passenger;
 end if;
 return new;
end $$;

-- Serialize phase changes with withdrawals. Replayed webhooks cannot double post.
create function leva_private.pix_post() returns trigger
language plpgsql security definer set search_path='' as $$
declare split leva_private.pix_splits; net integer;
begin
 select * into split from leva_private.pix_splits where ride=new.ride;
 if not found then return new; end if;
 perform 1 from leva_private.pix_wallets where id=split.wallet for update;
 net:=new.fare-split.commission;
 if new.phase='received' then
  if old.phase not in ('pending','issuing','cancelling') then raise exception 'unexpected receipt'; end if;
  insert into leva_private.pix_entries(wallet,ride,kind,cents) values(split.wallet,new.ride,'credit',net);
 elsif new.phase='refunded' then
  if old.phase not in ('received','refunding') then raise exception 'unexpected reversal'; end if;
  insert into leva_private.pix_entries(wallet,ride,kind,cents)
  select wallet,ride,'reversal',-cents from leva_private.pix_entries where ride=new.ride and kind='credit';
  if not found then raise exception 'credit required'; end if;
 end if;
 return new;
end $$;
create trigger pix_post after update of phase on public.pix_trips for each row
 when (old.phase is distinct from new.phase) execute function leva_private.pix_post();
revoke all on function leva_private.pix_post() from public,anon,authenticated,service_role;

create function leva_private.natal_pix_wallet(request_id uuid,expected bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=leva_private.ride_identity(); w uuid; net bigint; held bigint; paid bigint;
 previous bigint; outcome text='status'; history jsonb;
begin
 select id into w from leva_private.pix_wallets where account=actor and active for update;
 if not found then return null; end if;
 select coalesce(sum(cents),0),coalesce(-sum(cents) filter(where kind='payout'),0)
 into net,paid from leva_private.pix_entries where wallet=w;
 select coalesce(sum(t.fare-s.commission),0) into held from leva_private.pix_splits s
 join public.pix_trips t using(ride) where s.wallet=w and t.phase='refunding';
 if request_id is not null then
  select -e.cents into previous from leva_private.pix_entries e
    where e.wallet=w and e.request_id=$1;
  if found then
   if previous is distinct from expected then raise exception 'request mismatch'; end if;
   outcome:='replayed';
  elsif expected is null or expected<=0 or expected<>net-held then outcome:='changed';
  else
   insert into leva_private.pix_entries(wallet,kind,cents,request_id) values(w,'payout',-expected,$1);
   net:=net-expected; paid:=paid+expected; outcome:='posted';
  end if;
 end if;
 select coalesce(jsonb_agg(item order by stamp desc),'[]'::jsonb) into history from (
   select e.posted_at stamp,jsonb_build_object('kind',e.kind,'cents',e.cents,'at',e.posted_at,
     'fare',t.fare,'commission',s.commission,'fee',t.fee) item
   from leva_private.pix_entries e left join leva_private.pix_splits s on s.ride=e.ride
   left join public.pix_trips t on t.ride=e.ride
   where e.wallet=w order by e.posted_at desc limit 40
 ) recent;
 return jsonb_build_object('available',greatest(net-held,0),'held',held,
   'adjustment',greatest(-net,0),'paid',paid,'outcome',outcome,'history',history);
end $$;
create function public.natal_pix_wallet(request_id uuid default null,expected bigint default null)
returns jsonb language sql security invoker set search_path=''
return leva_private.natal_pix_wallet($1,$2);
revoke all on function public.natal_pix_wallet(uuid,bigint),leva_private.natal_pix_wallet(uuid,bigint)
 from public,anon,authenticated,service_role;
grant execute on function public.natal_pix_wallet(uuid,bigint),leva_private.natal_pix_wallet(uuid,bigint) to authenticated;
-- An admin-issued, expiring invitation is the only exception to closed signup.
alter table leva_private.pix_invitation add column driver boolean not null default false;
alter table leva_private.pix_wallets add column by_invitation boolean not null default false;
create constraint trigger pix_driver_invited after insert on leva_private.pix_wallets
 deferrable initially deferred for each row when(new.by_invitation)
 execute function leva_private.require_pix_invite();
create or replace function leva_private.require_registration_open()
returns trigger language plpgsql security definer set search_path = '' as $$
declare as_driver boolean;
begin
  if to_jsonb(new)->>'email' is not null then
    delete from leva_private.pix_invitation
      where expires>now() and recipient=lower(to_jsonb(new)->>'email') returning driver into as_driver;
    if found then
      if as_driver then
        insert into leva_private.pix_wallets(account,by_invitation) values(new.id,true);
      else
        update public.pix_sandbox set account=new.id where account is null and phase='ready';
        if not found then raise exception 'sandbox unavailable'; end if;
      end if;
      return new;
    end if;
  end if;
  if not exists (select from leva_private.registration where accepting for share) then
    raise exception 'registration paused' using errcode = 'P0001';
  end if;
  return new;
end $$;
notify pgrst,'reload schema';
commit;
