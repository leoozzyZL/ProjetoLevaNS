begin;
create table leva_private.payment_gate (
 singleton boolean primary key default true check(singleton),
 accepting boolean not null default false
);
insert into leva_private.payment_gate default values;

-- Freeze the split in integer BRL cents in the same transaction as completion.
create table leva_private.ride_bills (
 ride uuid primary key references leva_private.rides,
 passenger uuid not null,
 driver uuid not null,
 fare bigint not null check(fare>0),
 fee bigint not null check(fee>=0),
 commission bigint not null check(commission between 0 and fare),
 total bigint generated always as (fare+fee) stored,
 driver_net bigint generated always as (fare-commission) stored,
 platform_net bigint generated always as (fee+commission) stored,
 billed_at timestamptz not null default clock_timestamp()
);
create index bills_passenger on leva_private.ride_bills(passenger,billed_at desc);
create index bills_driver on leva_private.ride_bills(driver,billed_at desc);

create function leva_private.bill_completion() returns trigger language plpgsql set search_path='' as $$
begin
 if old.phase <> 'underway' then raise exception 'invalid completion'; end if;
 insert into leva_private.ride_bills(ride,passenger,driver,fare,fee,commission)
 select new.id,new.passenger,new.driver,q.fare_cents,q.fee_cents,q.commission_cents
 from leva_private.ride_quotes q where q.id=new.quote and q.passenger=new.passenger;
 if not found then raise exception 'missing quote'; end if;
 return new;
end $$;
create trigger bill_completion after update of phase on leva_private.rides
 for each row when (new.phase='completed' and old.phase is distinct from new.phase)
 execute function leva_private.bill_completion();

create table leva_private.charge_intents (
 ride uuid primary key references leva_private.ride_bills,
 token uuid not null default gen_random_uuid() unique,
 provider text not null check(provider ~ '^[a-z0-9_-]{1,64}$'),
 reserved_at timestamptz not null default clock_timestamp()
);
-- One positive posting, at most one exact reversal. Never overwrite a payment.
create table leva_private.payment_ledger (
 ride uuid references leva_private.charge_intents,
 kind text check(kind in ('capture','refund')),
 provider text not null,
 external_id text not null check(length(trim(external_id)) between 1 and 255),
 amount bigint not null,
 driver_delta bigint not null,
 platform_delta bigint not null,
 recorded_at timestamptz not null default clock_timestamp(),
 primary key(ride,kind),
 unique(provider,external_id,kind),
 check(amount=driver_delta+platform_delta),
 check((kind='capture' and amount>0 and driver_delta>=0 and platform_delta>=0)
    or (kind='refund' and amount<0 and driver_delta<=0 and platform_delta<=0))
);
create table leva_private.payment_receipts (
 provider text,
 event_id text check(length(trim(event_id)) between 1 and 255),
 ride uuid not null,
 kind text not null,
 received_at timestamptz not null default clock_timestamp(),
 primary key(provider,event_id),
 foreign key(ride,kind) references leva_private.payment_ledger
);
create index receipts_by_ride on leva_private.payment_receipts(ride,kind);
create function leva_private.freeze_payment() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'immutable financial record'; end $$;
do $$declare t text; begin
 foreach t in array array['payment_gate','ride_bills','charge_intents','payment_ledger','payment_receipts'] loop
  execute format('alter table leva_private.%I enable row level security',t);
  execute format('revoke all on leva_private.%I from public,anon,authenticated,service_role',t);
  if t <> 'payment_gate' then
   execute format('create trigger immutable before update or delete on leva_private.%I for each row execute function leva_private.freeze_payment()',t);
  end if;
 end loop;
end $$;

-- Only dispatch after commit. Ambiguous responses require reconciliation.
create function leva_private.reserve_charge(trip uuid, gateway text) returns jsonb
language plpgsql set search_path='' as $$
declare bill leva_private.ride_bills; intent leva_private.charge_intents; send boolean;
begin
 perform 1 from leva_private.payment_gate where accepting for share;
 if not found then raise exception 'charges paused'; end if;
 select * into bill from leva_private.ride_bills where ride=trip for update;
 if not found then raise exception 'ride not billable'; end if;
 insert into leva_private.charge_intents(ride,provider) values(trip,gateway)
 on conflict(ride) do nothing returning * into intent;
 send:=found;
 if not send then
  select * into strict intent from leva_private.charge_intents where ride=trip;
  if intent.provider<>gateway then raise exception 'provider conflict'; end if;
 end if;
 return jsonb_build_object('dispatch',send,'key',intent.token,'amount_cents',bill.total,'currency','BRL');
end $$;

-- Future trusted adapter must authenticate the merchant and verify the signed event first.
-- Refunds reference the original charge. Keep receiving confirmations during a pause.
create function leva_private.record_payment(request_key uuid,gateway text,event_key text,
 charge_id text,event_kind text,cents bigint,currency text) returns boolean
language plpgsql set search_path='' as $$
declare bill leva_private.ride_bills; signum integer; posted boolean;
begin
 select b.* into bill from leva_private.charge_intents i join leva_private.ride_bills b using(ride)
 where i.token=request_key and i.provider=gateway for update of b;
 if not found then raise exception 'unknown charge'; end if;
 if currency is distinct from 'BRL' or cents is distinct from bill.total
    or event_kind is null or event_kind not in ('capture','refund') then
  raise exception 'invalid payment';
 end if;
 if event_kind='refund' and not exists(select from leva_private.payment_ledger
    where ride=bill.ride and kind='capture' and provider=gateway and external_id=charge_id)
 then raise exception 'capture required'; end if;
 signum:=case when event_kind='capture' then 1 else -1 end;
 insert into leva_private.payment_ledger(ride,kind,provider,external_id,amount,driver_delta,platform_delta)
 values(bill.ride,event_kind,gateway,charge_id,signum*bill.total,signum*bill.driver_net,signum*bill.platform_net)
 on conflict(ride,kind) do nothing;
 posted:=found;
 if not posted and not exists(select from leva_private.payment_ledger
    where ride=bill.ride and kind=event_kind and external_id=charge_id and provider=gateway)
 then raise exception 'charge conflict'; end if;
 insert into leva_private.payment_receipts(provider,event_id,ride,kind)
 values(gateway,event_key,bill.ride,event_kind) on conflict do nothing;
 if not found and not exists(select from leva_private.payment_receipts
    where provider=gateway and event_id=event_key and ride=bill.ride and kind=event_kind)
 then raise exception 'event conflict'; end if;
 return posted;
end $$;
revoke all on function leva_private.bill_completion(),leva_private.freeze_payment(),
 leva_private.reserve_charge(uuid,text),leva_private.record_payment(uuid,text,text,text,text,bigint,text)
 from public,anon,authenticated,service_role;

create function public.natal_statement() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=leva_private.ride_identity();
begin
 return (select coalesce(jsonb_agg(item order by billed_at desc,ride),'[]'::jsonb) from (
  select b.ride,b.billed_at,jsonb_build_object('ride',b.ride,'billed_at',b.billed_at,'currency','BRL',
   'status',case when r.ride is not null then 'refunded' when c.ride is not null then 'paid'
                 when i.ride is not null then 'pending_confirmation' else 'unpaid' end,
   'fare_cents',b.fare) ||
   case when b.passenger=actor then jsonb_build_object('fee_cents',b.fee,'total_cents',b.total)
   else jsonb_build_object('commission_cents',b.commission,'expected_cents',b.driver_net,
     'confirmed_cents',coalesce(c.driver_delta,0)+coalesce(r.driver_delta,0)) end as item
  from leva_private.ride_bills b left join leva_private.charge_intents i using(ride)
  left join leva_private.payment_ledger c on c.ride=b.ride and c.kind='capture'
  left join leva_private.payment_ledger r on r.ride=b.ride and r.kind='refund'
  where actor in (b.passenger,b.driver) order by b.billed_at desc,b.ride limit 50
 ) history);
end $$;
revoke all on function public.natal_statement() from public,anon,service_role;
grant execute on function public.natal_statement() to authenticated;
commit;
