-- Runs before and after restore in disposable PostgreSQL.
do $$
declare f record; actor text; expected boolean;
begin
 assert (select count(*) from pg_proc where pronamespace='public'::regnamespace
   and proname like 'natal\_%')=12;
 foreach actor in array array['anon','authenticated','service_role'] loop
  assert not has_schema_privilege(actor,'leva_private','usage');
  assert not has_schema_privilege(actor,'leva_private','create');
  for f in select oid,proname,prosecdef,pronamespace from pg_proc
   where pronamespace in ('public'::regnamespace,'leva_private'::regnamespace)
  loop
   if f.pronamespace='public'::regnamespace then
    assert not f.prosecdef, 'privileged public entry: '||f.proname;
    if f.proname not like 'natal\_%' then continue; end if;
   end if;
   expected:= (actor='authenticated' and f.proname in
       ('natal_launch_status','natal_review','natal_waitlist','natal_trip',
        'natal_current_trip','natal_driver_offers','natal_statement','natal_tracking','natal_pix_wallet','natal_pix_journey','natal_pix_tracking','natal_pix_chat','pix_chat_role'))
       or (actor='anon' and f.proname='natal_launch_status');
   assert has_function_privilege(actor,f.oid,'execute')=expected,actor||' '||f.proname;
  end loop;
 end loop;
end $$;
begin;
set local role authenticated;
do $$begin
 perform leva_private.natal_launch_status();
 raise exception 'direct private access';
exception when insufficient_privilege then null;
end $$;
rollback;
