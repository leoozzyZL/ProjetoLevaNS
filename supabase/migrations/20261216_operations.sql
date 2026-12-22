begin;
create table leva_private.action_log (
 id uuid primary key default gen_random_uuid(),
 logged_at timestamptz not null default clock_timestamp(),
 actor uuid,
 db_login name not null default session_user,
 area text not null,
 subject uuid,
 event text not null
);
create index action_log_time on leva_private.action_log(logged_at desc);
create index action_log_actor on leva_private.action_log(actor,logged_at desc);
create table leva_private.action_limits (
 account uuid references auth.users(id) on delete cascade,
 scope text,
 started timestamptz not null,
 hits integer not null check(hits>0),
 primary key(account,scope)
);
alter table leva_private.action_log enable row level security;
alter table leva_private.action_limits enable row level security;
revoke all on leva_private.action_log,leva_private.action_limits from public,anon,authenticated,service_role;

create function leva_private.protect_log() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'immutable audit'; end $$;
create trigger protect_log before update or delete or truncate on leva_private.action_log
for each statement execute function leva_private.protect_log();

-- Serialize per actor and operation. Reject the entire write at the limit.
create function leva_private.count_action(uid uuid, bucket text, cap integer)
returns void language plpgsql set search_path='' as $$
begin
 insert into leva_private.action_limits as l(account,scope,started,hits)
 values(uid,bucket,clock_timestamp(),1)
 on conflict(account,scope) do update set
 started=case when l.started<=excluded.started-interval '1 minute' then excluded.started else l.started end,
 hits=case when l.started<=excluded.started-interval '1 minute' then 1 else l.hits+1 end
 where l.hits<cap or l.started<=excluded.started-interval '1 minute';
 if not found then
  raise log 'leva_limit scope=%',bucket;
  raise exception 'action limit reached' using errcode='PT429';
 end if;
end $$;

-- Only closed sets of values and internal references, never row snapshots.
create function leva_private.audit_action() returns trigger language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); ref uuid; label text:=tg_op;
begin
 case tg_table_name
 when 'registration','ride_gate','payment_gate' then
  if tg_op<>'DELETE' then label:=case when new.accepting then 'opened' else 'paused' end; end if;
 when 'reviewers' then
  ref:=coalesce(new.account,old.account);
  if tg_op='UPDATE' then label:=case when new.factor is null then 'unlinked' else 'linked' end; end if;
 when 'driver_reviews' then
  ref:=coalesce(new.id,old.id);
  if tg_op<>'DELETE' then
   label:=new.status;
   if uid is not null and label in ('advance','decline') then
    perform leva_private.count_action(uid,'decision',30);
   end if;
  end if;
 when 'ride_members' then
  ref:=coalesce(new.account,old.account);
  if tg_op<>'DELETE' then
   label:=tg_op||'.'||new.kind||case when new.suspended then '.suspended' else '.enabled' end;
  end if;
 when 'natal_waitlist' then
  ref:=coalesce(new.account,old.account);
  if tg_op='INSERT' and uid is not null then perform leva_private.count_action(uid,'join',3); end if;
 when 'ride_events' then
  -- Replayed operation IDs return their saved receipt without inserting.
  if uid is not null and new.action in ('request','decline') then
   perform leva_private.count_action(uid,new.action,case when new.action='request' then 5 else 30 end);
  end if;
  if new.outcome<>'invalid_pin' then return null; end if;
  ref:=new.ride;
  label:='invalid_pin';
 when 'charge_intents' then ref:=new.ride; label:='reserved';
 when 'payment_ledger' then ref:=new.ride; label:=new.kind;
 else raise exception 'unsupported audit source';
 end case;
 insert into leva_private.action_log(actor,area,subject,event) values(uid,tg_table_name,ref,label);
 return null;
end $$;
do $$declare t text;
begin
 foreach t in array array['registration','ride_gate','payment_gate','reviewers','driver_reviews','ride_members','natal_waitlist'] loop
  execute format('create trigger audit_change after insert or update or delete on leva_private.%I
    for each row execute function leva_private.audit_action()',t);
 end loop;
 foreach t in array array['ride_events','charge_intents','payment_ledger'] loop
  execute format('create trigger audit_change after insert on leva_private.%I
    for each row execute function leva_private.audit_action()',t);
 end loop;
end $$;

-- An exception rolls back table writes. Emit a fixed tag and SQLSTATE in the
-- database logs instead, then preserve the error and the original API contract.
alter function leva_private.natal_trip(text,uuid,uuid,text) rename to execute_trip;
alter function leva_private.natal_waitlist(text) rename to execute_waitlist;
alter function leva_private.natal_review(text,uuid) rename to execute_review;
create function leva_private.natal_trip(action_name text,target_id uuid,operation_id uuid,boarding_code text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 return leva_private.execute_trip($1,$2,$3,$4);
exception when others then
 raise log 'leva_failure rpc=trip code=%',sqlstate;
 raise;
end $$;
create function leva_private.natal_waitlist(action text default 'status')
returns boolean language plpgsql security definer set search_path='' as $$
begin
 return leva_private.execute_waitlist($1);
exception when others then
 raise log 'leva_failure rpc=waitlist code=%',sqlstate;
 raise;
end $$;
create function leva_private.natal_review(action text default 'status',application uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 return leva_private.execute_review($1,$2);
exception when others then
 raise log 'leva_failure rpc=review code=%',sqlstate;
 raise;
end $$;
-- Rebind parsed SQL bodies to the monitored functions.
create or replace function public.natal_trip(action_name text,target_id uuid,operation_id uuid,boarding_code text default null)
returns jsonb language sql security invoker set search_path=''
return leva_private.natal_trip($1,$2,$3,$4);
create or replace function public.natal_waitlist(action text default 'status') returns boolean
language sql security invoker set search_path=''
return leva_private.natal_waitlist($1);
create or replace function public.natal_review(action text default 'status',application uuid default null) returns jsonb
language sql security invoker set search_path=''
return leva_private.natal_review($1,$2);

-- Operator-only snapshot. No account identifiers or transaction details.
create function leva_private.operation_health() returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
  'gate_anomaly',(select count(*) from leva_private.registration where not accepting)<>1
    or (select count(*) from leva_private.ride_gate where not accepting)<>1
    or (select count(*) from leva_private.payment_gate where not accepting)<>1,
  'pin_failures_15m',(select count(*) from leva_private.action_log where event='invalid_pin' and logged_at>=now()-interval '15 minutes'),
  'locked_trips',(select count(*) from leva_private.ride_boarding where locked_until>now()),
  'unanswered_10m',(select count(*) from leva_private.rides where phase='requested' and created_at<now()-interval '10 minutes'),
  'unconfirmed_15m',(select count(*) from leva_private.charge_intents i where reserved_at<now()-interval '15 minutes'
    and not exists(select from leva_private.payment_ledger l where l.ride=i.ride and l.kind='capture')),
  'missing_bills',(select count(*) from leva_private.rides r where r.phase='completed'
    and not exists(select from leva_private.ride_bills b where b.ride=r.id))
 )
$$;
revoke all on function leva_private.protect_log(),leva_private.count_action(uuid,text,integer),
 leva_private.audit_action(),leva_private.operation_health(),
 leva_private.execute_trip(text,uuid,uuid,text),leva_private.execute_waitlist(text),leva_private.execute_review(text,uuid),
 leva_private.natal_trip(text,uuid,uuid,text),leva_private.natal_waitlist(text),leva_private.natal_review(text,uuid)
 from public,anon,authenticated,service_role;
grant execute on function leva_private.natal_trip(text,uuid,uuid,text),leva_private.natal_waitlist(text),
 leva_private.natal_review(text,uuid) to authenticated;
commit;
