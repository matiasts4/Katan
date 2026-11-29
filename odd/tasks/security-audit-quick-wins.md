# Security Audit Quick Wins — ODD Feature Document

Objective: Close the demo-blocking findings from `docs/AUDITORIA_SEGURIDAD.md` that can be fixed in the web app without redeploying the Devnet programs: Supabase exposure, bot-voice abuse, unverifiable leaderboard results, payout to the signer, and basic hardening.
Branch & Delivery: `fix/security-audit-quick-wins` (from `main` @ `f8454b0`), local work-unit commits only; push/PR is a human decision. Strategy: `ask-on-risk`. Forecast: ~450 authored changed lines across 4 work units.
Test Runner: `npm test` (Vitest), `npm run typecheck`, `npm run build`. Test-first for S2, S3, S4 and the S5 API rules; S1 SQL and S5 script/README/headers are checked by readback and build.
Out of scope (needs program redeploy or protocol redesign, tracked in the audit): K-01, K-02, K-03, K-04, M-01, M-02, C-01, C-02, full wallet-signature auth for `/api/rooms` (A-01 beyond `finish`), per-recipient state filtering (M-03 beyond the room list).

## Specs

- **S1 — Supabase least privilege (audit S-01)**:
  - `supabase/schema.sql` enables Row Level Security on `public.rooms`, `public.match_events`, and `public.leaderboard`.
  - The `anon` role gets `select` only (needed for lobby reads and Realtime Postgres Changes); no `insert`/`update`/`delete` policy exists for `anon`. Policies are idempotent (safe to re-run).
  - `getSupabaseAdminClient()` uses only `SUPABASE_SERVICE_ROLE_KEY`; it never falls back to `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Without the service key the server uses the in-memory store.

- **S2 — `/api/bot-voice` abuse limits (audit A-02, A-03 partial)**:
  - Per-client rate limit: at most 20 requests per 60 s per client IP (`x-forwarded-for` first hop, else `x-real-ip`, else `"unknown"`); the 21st returns HTTP `429` with `{ error }` and a `Retry-After` header. In-memory, per server instance (documented limitation).
  - Player names from the client `gameState` are sanitized before any transcript is built: only letters, digits, spaces and `.,-_'` are kept, whitespace collapsed, truncated to 24 characters; an empty result becomes `"Jugador"`.
  - The transcript sent to ElevenLabs is capped at 280 characters.
  - The client-supplied `voiceId` is ignored; the voice comes only from `ELEVENLABS_VOICE_ID` or the default.
  - `gameState` with more than 4 players or a board with more than 19 hexes is rejected with HTTP `400`.

- **S3 — Leaderboard only from verified on-chain results (audit A-01 partial)**:
  - `PATCH /api/rooms` `operation: "finish"` ignores client-supplied `winnerWallet`, `participantWallets`, and `potLamports` for the leaderboard.
  - If the room has no `match_pda`: the room is marked `finished` and the event is recorded, but the leaderboard is not updated; the response includes `"leaderboardSkipped": "no_onchain_match"`.
  - If the room has a `match_pda`, the server reads the `MatchEscrow` account from the configured RPC and requires: account owned by the configured `katan` program, valid `MatchEscrow` data, `status == 2` (Finished), and `host == room.host_wallet`. Otherwise it responds `409` with `{ error }` and changes nothing.
  - A `match_pda` already used by another `finished` room is rejected with `409` (no double counting).
  - On-chain matches with `player_count < 2` (solo vs bot) finish the room without touching the leaderboard: `"leaderboardSkipped": "solo_match"`.
  - Otherwise the leaderboard records `winner` from the account, participants = `players[0..player_count]`, pot = `stake_lamports * player_count`.

- **S4 — No payout fallback to the signer (audit V-01)**:
  - A pure resolver decides the `finish_match` recipient: a human winner with a wallet → that wallet (`kind: "winner"`); a bot winner in a match with exactly one human → the signer as a stake refund (`kind: "refund"`), the only recipient the program accepts in solo matches; any other case (human winner without wallet, bot winner with 2+ humans) → `kind: "blocked"` with a Spanish reason, and no transaction is sent.
  - `VictoryModal` uses the resolver for both the on-chain call and the room finish; the button reads "Recuperar apuesta" for a refund and is disabled with the reason when blocked.

- **S5 — Hardening (audit H-01, A-04, X-01, M-03 partial, README)**:
  - `next.config.mjs` sends `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and `Content-Security-Policy: frame-ancestors 'none'; object-src 'none'; base-uri 'self'` on every route.
  - `/api/rooms` 500 responses return a generic message; details are logged server-side only.
  - `stateJson` larger than 256 KB (serialized) is rejected with HTTP `413`.
  - `GET /api/rooms` list responses omit `state_json` (single-room `?code=` reads are unchanged).
  - `contratos/scripts/importar-phantom.mjs` really hides the typed key (raw mode whenever stdin is a TTY) and resolves the home directory with `os.homedir()`.
  - `README.md` describes the real trust model (host-settled escrow, host-authoritative game state) instead of claiming trustless settlement.

## Tasks

- `T1` (`S1`, `inline`, `done`, Unit 1 — Supabase least privilege): Enabled RLS with idempotent select-only policies for `anon`/`authenticated` on the 3 tables (`supabase/schema.sql`); `getSupabaseAdminClient()` now requires the service role key (`src/lib/supabase.ts`). RED→GREEN: `src/lib/__tests__/supabaseAdmin.test.ts`; `npm test` 114/114. SQL checked by readback (not executed against a Supabase project).
- `T2` (`S2`, `inline`, `done`, Unit 2 — bot-voice limits): Added `src/lib/botVoiceGuards.ts` (sliding-window limiter 20/60 s per IP, `getClientIp`, `sanitizePlayerName`, `capTranscript`, `exceedsGameStateLimits`) and wired it into `src/app/api/bot-voice/route.ts`; client `voiceId` is now ignored (existing test updated to the server default voice). RED→GREEN: `src/lib/__tests__/botVoiceGuards.test.ts` + 3 route tests in `api-and-realtime.test.ts`; `npm test` 121/121, `typecheck` clean.
- `T3` (`S3, S4`, `inline`, `done`, Unit 3 — verified results & payout): Added `src/lib/matchVerification.ts` (`loadMatchEscrow` via RPC + owner check, `decodeMatchEscrowAccount` with the Anchor coder, `checkFinishedEscrow`) and rewrote `finish` in `src/app/api/rooms/route.ts` to rank only verified PvP escrows (409 on unverifiable, unfinished, foreign-host, or reused PDAs; `leaderboardSkipped` for demo/solo). Added `src/lib/payout.ts` (`resolvePayoutRecipient`) and wired it into `VictoryModal` (refund label, blocked reason, honest ranking message); `finishRoomMatch` now forwards `leaderboardSkipped`. Existing ranking test now seeds on-chain escrows (GAME04 became a 2-player match because solo matches no longer rank). RED→GREEN: `matchVerification.test.ts`, `payout.test.ts`, 5 route tests; `npm test` 135/135, `typecheck` clean. Not exercised against live Devnet RPC.
- `T4` (`S5`, `inline`, `done`, Unit 4 — hardening): Security headers in `next.config.mjs` (observed on `next start` via `curl -I`); `/api/rooms` 500s are generic and logged server-side, `stateJson` > 256 KB → 413, listings drop `state_json` (`src/app/api/rooms/route.ts`); `importar-phantom.mjs` enables raw mode on any TTY and uses `os.homedir()` (`node --check` OK; hidden input not exercised interactively); README trust model + RLS/service-key note. RED→GREEN: 3 tests in `api-and-realtime.test.ts`; `npm test` 138/138, `typecheck` clean, `npm run build` OK.

## Log

- **L1 (2026-11-28 — Verbatim request)**:
  > aplica los arreglos de la auditria en una rama nueva, siguiene openspec o odd como sea que fucnione esta nueva skill
  - Scope chosen from the audit's "Para la demo" list plus the low-cost hardening items; program-level fixes stay out because they require redeploying the Devnet programs the team marked as frozen.
  - Engram mirror (`odd/security-audit-quick-wins/tasks`): pending — this session has no Engram MCP tools and the `engram` binary is not on disk yet; this file is the authoritative copy.

- **L2 (2026-11-28 — Close)**:
  - Work-unit commits: `a2f1c13` (T1), `d3120c0` (T2), `3d442f5` (T3), `92db9b6` (T4). Final checks: `npm test` 19 files / 138 tests passed, `npm run typecheck` clean, `npm run build` OK, security headers observed with `curl -I` against `next start`.
  - Running count: ~1,190 authored changed lines (17 files, mostly tests) vs. the ~450 forecast; T3 grew with the route tests and the rewritten ranking fixture. Under `ask-on-risk`, the chain strategy (`stacked-to-main` or `feature-branch-chain`) is asked only when publishing; nothing is pushed.
  - Not verified: RLS SQL against a real Supabase project, `loadMatchEscrow` against live Devnet RPC, and the hidden-input fix in an interactive terminal.
  - Behavior changes for the team: solo-vs-bot and local-demo matches no longer rank; the client `voiceId` is ignored; `GET /api/rooms` listings no longer include `state_json`; the server needs `SUPABASE_SERVICE_ROLE_KEY` to persist.
