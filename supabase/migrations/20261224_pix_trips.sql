begin;
-- Isolated Sandbox projections. One checkout per completed test ride.
create table public.pix_trips(
 ride uuid primary key,
 reference uuid not null unique default gen_random_uuid(),
 account uuid references auth.users on delete set null,
 customer text not null check(customer ~ '^cus_[a-zA-Z0-9_-]+$'),
 label text not null,
 fare integer not null check(fare>0),
 fee integer not null check(fee>=0),
 total integer generated always as (fare+fee) stored check(total between 500 and 100000),
 payment text unique check(payment ~ '^pay_[a-zA-Z0-9_-]+$'),
 phase text not null default 'ready' check(phase in ('ready','issuing','pending','cancelling','cancelled','received','refunding','refunded')),
 created_at timestamptz not null default clock_timestamp(),
 received_at timestamptz,
 closed_at timestamptz,
 check((phase in ('ready','issuing'))=(payment is null)),
 check((phase in ('received','refunding','refunded'))=(received_at is not null)),
 check((phase in ('cancelled','refunded'))=(closed_at is not null))
);
alter table public.pix_trips enable row level security;
revoke all on public.pix_trips from public,anon,authenticated,service_role;
grant select,update(phase,payment,received_at,closed_at) on public.pix_trips to service_role;
create index pix_by_passenger on public.pix_trips(account,created_at desc);

-- Test quotes only. Never import a commercial charge or open payment_gate.
create function leva_private.pix_test_bill() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.pix_trips(ride,account,customer,label,fare,fee)
 select new.ride,new.passenger,p.customer,q.origin||' → '||q.destination,new.fare,new.fee
 from leva_private.rides r join leva_private.ride_quotes q on q.id=r.quote
 join public.pix_sandbox p on p.account=new.passenger
 where r.id=new.ride and r.phase='completed' and q.tariff_version='sandbox-v1';
 return new;
end $$;
revoke all on function leva_private.pix_test_bill() from public,anon,authenticated,service_role;
create trigger pix_test_bill after insert on leva_private.ride_bills
 for each row execute function leva_private.pix_test_bill();

-- The first checkout predates itemized fares. Keep its receipt read-only.
insert into public.pix_trips(ride,reference,account,customer,label,fare,fee,payment,phase,received_at)
select reference,reference,account,customer,'Teste inicial · Natal',1334,0,payment,phase,received_at
from public.pix_sandbox where phase='received';
commit;
