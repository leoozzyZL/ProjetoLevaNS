-- CI only. All fixtures are rolled back.
begin;
update leva_private.registration set accepting=true;
insert into auth.users(id,email_confirmed_at,raw_user_meta_data)
select ('00000000-0000-4000-8000-00000000000'||i)::uuid,now(),
  jsonb_build_object('role',case when i=3 then 'Passageiro' else 'Motorista' end,'full_name','Teste')
from generate_series(1,3) i;
insert into auth.sessions(id,user_id,aal) select id,id,'aal1' from auth.users;
set local role anon;
do $$begin perform public.natal_review(); raise exception 'anon'; exception when insufficient_privilege then null; end$$;
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000001';
set local request.jwt.claims='{"session_id":"00000000-0000-4000-8000-000000000001","aal":"aal1"}';
do $$begin
  assert public.natal_review()->>'status'='new';
  assert public.natal_review('submit')->>'status'='pending';
  assert public.natal_review('submit')->>'status'='pending';
  begin perform public.natal_review('advance'); raise exception 'self approval'; exception when insufficient_privilege then null; end;
  begin perform * from leva_private.reviewers; raise exception 'staff exposed'; exception when insufficient_privilege then null; end;
end$$;
reset role;
update auth.users set raw_user_meta_data='{"role":"Motorista","admin":true}' where id='00000000-0000-4000-8000-000000000003';
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000003';
set local request.jwt.claims='{"session_id":"00000000-0000-4000-8000-000000000003","aal":"aal1"}';
do $$begin
 assert public.natal_review()->>'mode'='none';
 perform public.natal_review('submit'); raise exception 'role escalated';
exception when insufficient_privilege then null; end$$;
reset role;
insert into leva_private.reviewers(account) select account from leva_private.driver_candidates;
insert into auth.mfa_factors select account,account,'verified','totp' from leva_private.reviewers;
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
set local request.jwt.claims='{"session_id":"00000000-0000-4000-8000-000000000002","aal":"aal1"}';
do $$begin assert public.natal_review()='{"mode":"setup"}'::jsonb; end$$;
reset role;
update leva_private.reviewers set factor=account;
set local role authenticated;
do $$begin
 assert public.natal_review()->>'mode'='challenge';
 perform public.natal_review('advance'); raise exception 'MFA bypass';
exception when insufficient_privilege then null; end$$;
reset role;
update auth.sessions set aal='aal2',factor_id=user_id;
set local role authenticated;
set local request.jwt.claims='{"session_id":"00000000-0000-4000-8000-000000000002","aal":"aal2"}';
do $$declare req uuid; begin
 assert jsonb_array_length(public.natal_review()->'items')=1;
 req:=(public.natal_review()#>>'{items,0,id}')::uuid;
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
 perform set_config('request.jwt.claims','{"session_id":"00000000-0000-4000-8000-000000000001","aal":"aal2"}',true);
 assert public.natal_review()->'items'='[]'::jsonb;
 begin perform public.natal_review('advance',req);raise exception 'self';exception when raise_exception then if sqlerrm<>'request no longer available' then raise;end if;end;
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
 perform set_config('request.jwt.claims','{"session_id":"00000000-0000-4000-8000-000000000002","aal":"aal2"}',true);
 assert public.natal_review('advance',req)->'items'='[]'::jsonb;
 begin perform public.natal_review('decline',req);raise exception 'duplicate';exception when raise_exception then if sqlerrm<>'request no longer available' then raise;end if;end;
end$$;
reset role;
do $$begin assert (select count(*) from leva_private.driver_reviews where status='advance' and reviewer<>account and decided is not null)=1; end$$;
delete from auth.sessions;
set local role authenticated;
do $$begin perform public.natal_review();raise exception 'expired';exception when insufficient_privilege then null;end$$;
rollback;
