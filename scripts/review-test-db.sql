-- Minimal Auth contract for tests in disposable PostgreSQL only.
alter table auth.users add column raw_user_meta_data jsonb;
create table auth.mfa_factors(id uuid primary key,user_id uuid references auth.users on delete cascade,status text,factor_type text);
create table auth.sessions(id uuid primary key,user_id uuid references auth.users on delete cascade,not_after timestamptz,aal text,factor_id uuid);
create function auth.jwt() returns jsonb language sql stable as $$select current_setting('request.jwt.claims',true)::jsonb$$;
