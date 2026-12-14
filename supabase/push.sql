-- Push notifications + Google connection. Run once in Supabase: SQL Editor → New query → paste → Run.
-- Nothing to fill in: the cron password and push keys are made inside your database.

create table if not exists public.push_subs (
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  endpoint text primary key,
  sub jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
drop policy if exists "Own subscriptions" on public.push_subs;
create policy "Own subscriptions" on public.push_subs
  for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
grant select, insert, update, delete on public.push_subs to authenticated;

-- Which notifications were already sent (only the server function reads this)
create table if not exists public.push_log (
  owner uuid not null references auth.users on delete cascade,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (owner, key)
);
alter table public.push_log enable row level security;

-- Long-lived Google keys (only the server functions read this)
create table if not exists public.google_tokens (
  owner uuid not null references auth.users on delete cascade,
  kind text not null,               -- 'yt' or 'drive'
  refresh_token text not null,
  last jsonb,                       -- last stats snapshot for the evening summary
  updated_at timestamptz not null default now(),
  primary key (owner, kind)
);
alter table public.google_tokens enable row level security;

-- Private settings for the server functions (cron password, push keys). Nobody can read this from the app.
create extension if not exists pgcrypto;
create table if not exists public.app_config (key text primary key, value text not null);
alter table public.app_config enable row level security;
insert into public.app_config (key, value) values ('cron_secret', encode(extensions.gen_random_bytes(24), 'hex'))
  on conflict (key) do nothing;

-- Newer Supabase projects don't auto-grant tables to the server role
grant all on public.push_subs, public.push_log, public.google_tokens, public.app_config, public.videos to service_role;

-- Run the notify function every 5 minutes
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule('shorts-notify') where exists (select 1 from cron.job where jobname = 'shorts-notify');
select cron.schedule('shorts-notify', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://vxvuvodxcxjlescxhfgq.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select value from public.app_config where key = 'cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
$$);
