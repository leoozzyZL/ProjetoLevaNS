begin;
-- Keep the privileged bodies out of the Data API. SQL RETURN resolves private
-- references at definition time so callers need no USAGE on the private schema.
revoke all on schema leva_private from public,anon,authenticated,service_role;
alter function public.natal_launch_status() set schema leva_private;
alter function public.natal_waitlist(text) set schema leva_private;
alter function public.natal_review(text,uuid) set schema leva_private;
alter function public.natal_trip(text,uuid,uuid,text) set schema leva_private;
alter function public.natal_current_trip() set schema leva_private;
alter function public.natal_driver_offers() set schema leva_private;
alter function public.natal_statement() set schema leva_private;

-- Verify the live Auth session even for status and removal.
create or replace function leva_private.natal_waitlist(action text default 'status')
returns boolean language plpgsql security definer set search_path='' as $$
declare caller uuid:=leva_private.ride_identity();
begin
  case action
    when 'join' then
      if not exists (select from leva_private.registration where accepting for share) then
        raise exception 'registration paused' using errcode='P0001';
      end if;
      insert into leva_private.natal_waitlist(account) values (caller) on conflict do nothing;
    when 'leave' then
      delete from leva_private.natal_waitlist where account=caller;
    when 'status' then null;
    else raise exception 'invalid action' using errcode='22023';
  end case;
  return exists(select from leva_private.natal_waitlist where account=caller);
end $$;

create function public.natal_launch_status() returns text
language sql stable security invoker set search_path=''
return leva_private.natal_launch_status();

create function public.natal_waitlist(action text default 'status') returns boolean
language sql security invoker set search_path=''
return leva_private.natal_waitlist($1);

create function public.natal_review(action text default 'status',application uuid default null) returns jsonb
language sql security invoker set search_path=''
return leva_private.natal_review($1,$2);

create function public.natal_trip(action_name text,target_id uuid,operation_id uuid,boarding_code text default null)
returns jsonb language sql security invoker set search_path=''
return leva_private.natal_trip($1,$2,$3,$4);

create function public.natal_current_trip() returns jsonb
language sql stable security invoker set search_path=''
return leva_private.natal_current_trip();

create function public.natal_driver_offers() returns jsonb
language sql stable security invoker set search_path=''
return leva_private.natal_driver_offers();

create function public.natal_statement() returns jsonb
language sql stable security invoker set search_path=''
return leva_private.natal_statement();

do $$declare ns text; sig text;
begin
 foreach ns in array array['public','leva_private'] loop
  foreach sig in array array['natal_launch_status()','natal_waitlist(text)','natal_review(text,uuid)',
    'natal_trip(text,uuid,uuid,text)','natal_current_trip()','natal_driver_offers()','natal_statement()'] loop
   execute format('revoke all on function %I.%s from public,anon,authenticated,service_role',ns,sig);
   execute format('grant execute on function %I.%s to authenticated',ns,sig);
  end loop;
  execute format('grant execute on function %I.natal_launch_status() to anon',ns);
 end loop;
end $$;
notify pgrst, 'reload schema';
commit;
