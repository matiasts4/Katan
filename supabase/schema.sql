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

-- Ledger of settled escrows already counted in the leaderboard. The primary
-- key is the only de-duplication source: room status and match_pda on rooms
-- are mutable through /api/rooms, so they cannot guard the ranking.
create table if not exists public.ranked_matches (
  match_pda text primary key,
  room_code text not null,
  winner_wallet text not null,
  pot_lamports bigint not null default 0 check (pot_lamports >= 0),
  recorded_at timestamptz not null default now()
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

-- ranked_matches has RLS and no policies: only the service role can use it.
alter table public.ranked_matches enable row level security;

drop policy if exists "katan_rooms_read" on public.rooms;
create policy "katan_rooms_read" on public.rooms
  for select to anon, authenticated using (true);

-- Column-level read: anon can see room metadata but not state_json (hands and
-- hidden development cards). Realtime Postgres Changes only includes the
-- columns the subscriber may select; clients fetch state via /api/rooms.
-- Per-recipient filtering is still pending: /api/rooms?code= and Broadcast
-- deliver the full state to anyone with the room code.
revoke select on public.rooms from anon, authenticated;
grant select (code, match_pda, host_wallet, mode, max_players, stake_lamports, status, created_at, updated_at)
  on public.rooms to anon, authenticated;

drop policy if exists "katan_match_events_read" on public.match_events;
create policy "katan_match_events_read" on public.match_events
  for select to anon, authenticated using (true);

drop policy if exists "katan_leaderboard_read" on public.leaderboard;
create policy "katan_leaderboard_read" on public.leaderboard
  for select to anon, authenticated using (true);

-- Claim a settled escrow and update the leaderboard in ONE transaction.
-- Returns {"recorded": true} the first time a match_pda is seen, otherwise
-- {"recorded": false, "room_code": <room that ranked it>}. Increments are
-- done in SQL, so concurrent results never lose an update.
create or replace function public.katan_record_ranked_match(
  p_match_pda text,
  p_room_code text,
  p_winner text,
  p_participants text[],
  p_pot bigint
)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_owner text;
begin
  insert into public.ranked_matches (match_pda, room_code, winner_wallet, pot_lamports)
  values (p_match_pda, p_room_code, p_winner, greatest(p_pot, 0))
  on conflict (match_pda) do nothing;

  if not found then
    select room_code into v_owner from public.ranked_matches where match_pda = p_match_pda;
    return jsonb_build_object('recorded', false, 'room_code', v_owner);
  end if;

  insert into public.leaderboard (wallet_address, wins, matches_played, total_sol_won_lamports)
  select
    w,
    case when w = p_winner then 1 else 0 end,
    1,
    case when w = p_winner then greatest(p_pot, 0) else 0 end
  from (
    select distinct trim(x) as w
    from unnest(coalesce(p_participants, '{}'::text[]) || p_winner) as x
    where trim(x) <> ''
  ) wallets
  on conflict (wallet_address) do update set
    wins = public.leaderboard.wins + excluded.wins,
    matches_played = public.leaderboard.matches_played + 1,
    total_sol_won_lamports = public.leaderboard.total_sol_won_lamports + excluded.total_sol_won_lamports;

  return jsonb_build_object('recorded', true, 'room_code', p_room_code);
end;
$$;

revoke all on function public.katan_record_ranked_match(text, text, text, text[], bigint)
  from public, anon, authenticated;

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
