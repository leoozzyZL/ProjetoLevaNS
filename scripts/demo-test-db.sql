-- Disposable database only, after scripts/test-db.sql.
alter table auth.users add column email text, add column raw_user_meta_data jsonb;
grant usage on schema auth to anon, authenticated;
create publication supabase_realtime;
