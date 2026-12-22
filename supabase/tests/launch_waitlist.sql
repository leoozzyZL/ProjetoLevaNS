-- Run only in a disposable database after the migration.
begin;
do $$ begin
  insert into auth.users(id) values ('00000000-0000-4000-8000-000000000004');
  raise exception 'unexpected signup';
exception when raise_exception then
  if sqlerrm <> 'registration paused' then raise; end if;
end $$;
update leva_private.registration set accepting=true;
insert into auth.users(id,email_confirmed_at) values
 ('00000000-0000-4000-8000-000000000001',now()),
 ('00000000-0000-4000-8000-000000000002',now()),
 ('00000000-0000-4000-8000-000000000003',null);
insert into auth.sessions(id,user_id) select id,id from auth.users;
update leva_private.registration set accepting=false;
set local role anon;
do $$ begin assert public.natal_launch_status() = 'paused'; end $$;
do $$ begin
  perform public.natal_waitlist();
  raise exception 'anonymous access';
exception when insufficient_privilege then null;
end $$;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local request.jwt.claims = '{"session_id":"00000000-0000-4000-8000-000000000001"}';
do $$ begin
  assert not public.natal_waitlist();
  begin
    perform public.natal_waitlist('join');
    raise exception 'paused enrollment';
  exception when raise_exception then
    if sqlerrm <> 'registration paused' then raise; end if;
  end;
end $$;
reset role;
update leva_private.registration set accepting=true;
set local role anon;
do $$ begin assert public.natal_launch_status() = 'open'; end $$;
set local role authenticated;
do $$ begin
  assert public.natal_waitlist('join');
  assert public.natal_waitlist('join');
  begin
    perform * from leva_private.natal_waitlist;
    raise exception 'direct read';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.natal_waitlist('approve');
    raise exception 'invalid command';
  exception when invalid_parameter_value then null;
  end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
set local request.jwt.claims = '{"session_id":"00000000-0000-4000-8000-000000000002"}';
do $$ begin
  assert not public.natal_waitlist();
  assert public.natal_waitlist('join');
end $$;
reset role;
update leva_private.registration set accepting=false;
set local role authenticated;
do $$ begin
  assert public.natal_waitlist();
  assert not public.natal_waitlist('leave');
  assert not public.natal_waitlist('leave');
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
set local request.jwt.claims = '{"session_id":"00000000-0000-4000-8000-000000000003"}';
do $$ begin
  perform public.natal_waitlist('join');
  raise exception 'unconfirmed email';
exception when insufficient_privilege then null;
end $$;
reset role;
do $$ begin
  assert (select count(*) from leva_private.natal_waitlist) = 1;
end $$;
delete from auth.sessions;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local request.jwt.claims = '{"session_id":"00000000-0000-4000-8000-000000000001"}';
do $$ begin
  perform public.natal_waitlist('leave');
  raise exception 'revoked session';
exception when insufficient_privilege then null;
end $$;
reset role;
do $$ begin
  assert (select count(*) from leva_private.natal_waitlist)=1;
  delete from auth.users where id = '00000000-0000-4000-8000-000000000001';
  assert not exists (select from leva_private.natal_waitlist);
end $$;
rollback;
