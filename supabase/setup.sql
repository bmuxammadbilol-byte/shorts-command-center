-- Run this once in Supabase: SQL Editor → New query → paste → Run.

create table if not exists public.videos (
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,                    -- slot id, e.g. d01-1 (day 01, Short 1)
  data jsonb not null,                 -- the whole video plan
  updated_at timestamptz not null default now(),
  primary key (owner, id)
);

alter table public.videos enable row level security;

drop policy if exists "Own videos only" on public.videos;
create policy "Own videos only" on public.videos
  for all to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid());

grant select, insert, update, delete on public.videos to authenticated;

-- Live sync between phone and computer
alter publication supabase_realtime add table public.videos;
