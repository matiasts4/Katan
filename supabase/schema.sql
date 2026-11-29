-- Katan Supabase Postgres Schema & Realtime Setup
-- Idempotent DDL safe to re-run in Supabase SQL Editor or Postgres migrations.

create table if not exists public.rooms (
  code text primary key,
  match_pda text,
  host_wallet text not null,
  mode text not null check (mode in ('quick', 'classic')),
  max_players smallint not null check (max_players between 1 and 4),
  stake_lamports bigint not null default 0 check (stake_lamports >= 0),
  status text not null check (status in ('open', 'active', 'finished', 'cancelled')) default 'open',
  state_json jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.match_events (
  id bigserial primary key,
  room_code text not null references public.rooms(code) on delete cascade,
  actor_wallet text not null,
  event_type text not null,
  payload_json jsonb not null default '{}'::jsonb,
  tx_signature text,
  created_at timestamptz not null default now()
);

create table if not exists public.leaderboard (
  wallet_address text primary key,
  wins integer not null default 0 check (wins >= 0),
  matches_played integer not null default 0 check (matches_played >= 0),
  total_sol_won_lamports bigint not null default 0 check (total_sol_won_lamports >= 0),
  updated_at timestamptz not null default now()
);

-- Query performance indexes
create index if not exists idx_rooms_status
  on public.rooms (status, updated_at desc);

create index if not exists idx_match_events_room_code
  on public.match_events (room_code, created_at asc, id asc);

create index if not exists idx_leaderboard_wins
  on public.leaderboard (wins desc, total_sol_won_lamports desc);

-- Automatically bump updated_at on row modifications
create or replace function public.katan_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_rooms_updated_at on public.rooms;
create trigger trg_rooms_updated_at
  before update on public.rooms
  for each row
  execute function public.katan_set_updated_at();

drop trigger if exists trg_leaderboard_updated_at on public.leaderboard;
create trigger trg_leaderboard_updated_at
  before update on public.leaderboard
  for each row
  execute function public.katan_set_updated_at();

-- Row Level Security: the public anon key ships in the browser bundle, so anon
-- may only read. Every write goes through /api/rooms with the service role key,
-- which bypasses RLS. There are intentionally no insert/update/delete policies.
alter table public.rooms enable row level security;
alter table public.match_events enable row level security;
alter table public.leaderboard enable row level security;

drop policy if exists "katan_rooms_read" on public.rooms;
create policy "katan_rooms_read" on public.rooms
  for select to anon, authenticated using (true);

drop policy if exists "katan_match_events_read" on public.match_events;
create policy "katan_match_events_read" on public.match_events
  for select to anon, authenticated using (true);

drop policy if exists "katan_leaderboard_read" on public.leaderboard;
create policy "katan_leaderboard_read" on public.leaderboard
  for select to anon, authenticated using (true);

-- Supabase Realtime notes:
-- 1. Live turn actions use ephemeral Broadcast channels named `room:<CODE>`
--    (event: `game_action`), which require no database row writes per move.
-- 2. Adding `rooms` and `match_events` to `supabase_realtime` below also
--    enables optional Postgres Changes subscriptions for lobby/status updates.
-- 3. Server API routes (`/api/rooms`) require `SUPABASE_SERVICE_ROLE_KEY`;
--    without it they use an in-memory store and never write with the anon key.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'rooms'
    ) then
      alter publication supabase_realtime add table public.rooms;
    end if;

    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'match_events'
    ) then
      alter publication supabase_realtime add table public.match_events;
    end if;
  end if;
end
$$;
