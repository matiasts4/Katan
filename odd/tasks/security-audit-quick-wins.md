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

- **S6 — Ranking integrity (review N-01, N-02, N-05, N-06, N-13; supersedes the S3 de-dup rule)**:
  - A `ranked_matches` ledger keyed by `match_pda` (RLS on, no policies) is the only de-dup source. One SQL function, `katan_record_ranked_match`, inserts the PDA and updates the leaderboard in one transaction (`on conflict do nothing`; atomic increments). The in-memory store checks and claims the PDA with no `await` in between.
  - `finish` ranks first, then marks the room `finished`. If the PDA is already ranked by the same room the call is an idempotent success; if by another room, the room is finished with `"leaderboardSkipped": "already_recorded"` and nothing is counted again.
  - RPC failures (`rpc_error`, `program_not_configured`) answer `503`; every non-success carries a machine `code`. `winnerWallet` is optional and never used as `actor_wallet` when a verified winner exists.
  - `matchPda` can only be set at creation: `join`/`sync` with `matchPda` → `400`. `sync` cannot set `status: "finished"` (`400`). `join`/`sync`/`cancel` on a `finished`/`cancelled` room → `409`.
  - `POST` with the code of a `finished`/`cancelled` room replaces it (and its events) so demo codes like `KATAN1` can be reused; open/active rooms still conflict.
  - The client retries `finish` up to 3 times with backoff on `503` or `not_finished`; `VictoryModal` shows the error and a "Reintentar registro" button instead of failing silently.

- **S7 — Bot-voice input is rebuilt, not trusted (review N-03, N-09, N-15 for bot-voice; audit A-03)**:
  - Request bodies over 512 KB → `413`.
  - The server rebuilds the board with `generateBoard(mode, seed)` and copies from the client only per-id `building` (`settlement`/`city` + known player id), `roadOwnerId` (known player id), and a known `robberHexId`. Unknown ids are dropped, so the longest-road DFS only ever sees the canonical 30/72-edge graph.
  - `victoryTarget` is derived from `mode` (5/10). `turnNumber`, `seed`, `currentPlayerIndex`, every player counter and resource count must be integers within fixed ranges, player ids must match `^[A-Za-z0-9_-]{1,64}$`, else `400`. A trade proposal's `proposerId` must be a player id and its amounts integers 0–19.

- **S8 — Abuse and exposure limits (review N-04, N-10, N-11, N-14, N-15)**:
  - Client IP comes from `x-vercel-forwarded-for`, then `x-real-ip`, then the first `x-forwarded-for` hop; keys are truncated to 64 chars. On top of 20/min per client, a global cap of 120/min per instance protects credits even with spoofed IPs. The limiter map is capped at 5,000 keys (oldest evicted).
  - `/api/rooms` rejects request bodies over 512 KB (`413`) and caps `sync` `payload`/`action` at 16 KB, `eventType` at 64 chars and wallet strings at 64 chars (`400`).
  - The `anon` role can no longer read `rooms.state_json` (column-level grant); the client's Postgres Changes handler re-fetches the room through `/api/rooms?code=` instead of reading `state_json` from the change payload. Per-recipient filtering of hidden cards remains **not mitigated** (documented).
  - The host assigns the guest wallet once; later `player_joined` events never overwrite it, and when the match has an escrow only a wallet present in the on-chain `players` is accepted.
  - The server warns once when `NEXT_PUBLIC_SUPABASE_URL` is set without `SUPABASE_SERVICE_ROLE_KEY`.

- **S9 — Honest docs and demo UX (review N-07, N-08, N-12, N-16, N-17)**:
  - README judge guide: option A (1vBot) no longer promises a leaderboard update; ranking is demonstrated with option B plus escrow. The trust model states the ranking reflects on-chain settlements of 2+ wallet matches and is not Sybil-resistant. The lobby empty-state text and `docs/architecture-and-playbook.md` stop calling settlement "trustless" or promising ranking for every match.
  - Closing a room without escrow never depends on a payout recipient: the "Registrar partida" button always works for a finished game; on-chain settlement stays blocked with its reason when `payout.kind === "blocked"`.
  - The bot only requests ElevenLabs voice for highlighted events (robber, victory, trade, city/settlement/dev card); routine actions use the written quote only.
  - `importar-phantom.mjs` pauses stdin after reading the key.

## Tasks

- `T1` (`S1`, `inline`, `done`, Unit 1 — Supabase least privilege): Enabled RLS with idempotent select-only policies for `anon`/`authenticated` on the 3 tables (`supabase/schema.sql`); `getSupabaseAdminClient()` now requires the service role key (`src/lib/supabase.ts`). RED→GREEN: `src/lib/__tests__/supabaseAdmin.test.ts`; `npm test` 114/114. SQL checked by readback (not executed against a Supabase project).
- `T2` (`S2`, `inline`, `done`, Unit 2 — bot-voice limits): Added `src/lib/botVoiceGuards.ts` (sliding-window limiter 20/60 s per IP, `getClientIp`, `sanitizePlayerName`, `capTranscript`, `exceedsGameStateLimits`) and wired it into `src/app/api/bot-voice/route.ts`; client `voiceId` is now ignored (existing test updated to the server default voice). RED→GREEN: `src/lib/__tests__/botVoiceGuards.test.ts` + 3 route tests in `api-and-realtime.test.ts`; `npm test` 121/121, `typecheck` clean.
- `T3` (`S3, S4`, `inline`, `done`, Unit 3 — verified results & payout): Added `src/lib/matchVerification.ts` (`loadMatchEscrow` via RPC + owner check, `decodeMatchEscrowAccount` with the Anchor coder, `checkFinishedEscrow`) and rewrote `finish` in `src/app/api/rooms/route.ts` to rank only verified PvP escrows (409 on unverifiable, unfinished, foreign-host, or reused PDAs; `leaderboardSkipped` for demo/solo). Added `src/lib/payout.ts` (`resolvePayoutRecipient`) and wired it into `VictoryModal` (refund label, blocked reason, honest ranking message); `finishRoomMatch` now forwards `leaderboardSkipped`. Existing ranking test now seeds on-chain escrows (GAME04 became a 2-player match because solo matches no longer rank). RED→GREEN: `matchVerification.test.ts`, `payout.test.ts`, 5 route tests; `npm test` 135/135, `typecheck` clean. Not exercised against live Devnet RPC.
- `T4` (`S5`, `inline`, `done`, Unit 4 — hardening): Security headers in `next.config.mjs` (observed on `next start` via `curl -I`); `/api/rooms` 500s are generic and logged server-side, `stateJson` > 256 KB → 413, listings drop `state_json` (`src/app/api/rooms/route.ts`); `importar-phantom.mjs` enables raw mode on any TTY and uses `os.homedir()` (`node --check` OK; hidden input not exercised interactively); README trust model + RLS/service-key note. RED→GREEN: 3 tests in `api-and-realtime.test.ts`; `npm test` 138/138, `typecheck` clean, `npm run build` OK.

- `T5` (`S6`, `inline`, `done`, Unit 5 — ranking integrity): `ranked_matches` + `katan_record_ranked_match()` in `supabase/schema.sql`; `recordRankedMatch` (sync claim in memory, RPC in Supabase) and `deleteClosedRoom` in `src/lib/supabase.ts`; `finish` ranks before closing, is idempotent per room, returns `already_recorded`/`503`+`code`; `join`/`sync` reject `matchPda`, `sync` cannot finish or touch closed rooms, closed codes are reusable (`src/app/api/rooms/route.ts`). Client retries transient failures (`src/lib/multiplayer.ts`) and `VictoryModal` shows the error with "Reintentar registro"; closing a room without escrow no longer depends on the payout recipient (also covers S9's N-08 item). Tests: replay via `sync`, cross-room reuse, 10 concurrent finishes behind a barrier (1 win), 503, closed-code reuse, client retry, and real `loadMatchEscrow` against a stubbed `Connection.getAccountInfo` (owner/not-found/bad address/RPC error/garbage/unconfigured); the ranking fixture now sends wrong client winners/pots. `npm test` 147/147. SQL function not executed against Postgres.
- `T6` (`S7`, `inline`, `done`, Unit 6 — bot-voice state rebuild): `src/lib/botVoiceState.ts` rebuilds the board with `generateBoard(mode, seed)`, copies only valid per-id ownership, derives `victoryTarget`, and requires bounded integers/plain ids everywhere (trade proposals included); `src/app/api/bot-voice/route.ts` uses it and caps bodies at 512 KB. Tests: 6 normalizer cases (honest state gives the same bot action; text in numeric fields; injected and re-pointed edges dropped; unknown owners; trade validation) and 2 route tests (400 with no ElevenLabs call, 413) that fail on the previous route. A route-level timing test was dropped because it also passed on the old code. `npm test` 155/155. `T2` follow-up closed.
- `T7` (`S8`, `inline`, `done`, Unit 7 — abuse/exposure limits): `src/lib/botVoiceGuards.ts` (platform IP headers first, 64-char keys, 120/min global cap, LRU capped at 5,000); `/api/rooms` 512 KB body cap, 16 KB `payload`/`action`, 64-char wallet/label fields; `supabase/schema.sql` column grant without `state_json`, and `subscribeRoomState` re-fetches state (throttled) when the change carries none; `src/lib/guestSeat.ts` + `page.tsx` bind the guest seat once, oldest join first, and only to on-chain escrow players when there is an escrow; one-time warning for a missing service key. Tests: limiter (headers, global cap, map size), guest seat, warning, rooms caps — all observed RED first. `npm test` 164/164. Not verified: Realtime column filtering against a real Supabase project, and the guest flow in a browser.
- `T8` (`S9`, `inline`, `done`, Unit 8 — docs & demo UX): README option A no longer promises a ranking update (refund wording added) and the trust model states the ranking is per-escrow and not Sybil-resistant; lobby empty state and `docs/architecture-and-playbook.md` no longer say "trustless"/always-ranked; `src/lib/botVoicePolicy.ts` limits ElevenLabs to highlighted bot moves (wired in `page.tsx`); `importar-phantom.mjs` pauses stdin. The modal close-room fix landed in T5. Review report `docs/REVISION_ARREGLOS_AUDITORIA.md` committed. Tests: `botVoicePolicy.test.ts` (RED by missing module, then GREEN). `npm test` 166/166, `typecheck` and `build` OK; `npm audit --omit=dev` unchanged (18: 16 moderate, 2 high, no compatible fixes).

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

- **L3 (2026-11-28 — Verbatim request after independent review)**:
  > corrige todo
  - Independent review (`docs/REVISION_ARREGLOS_AUDITORIA.md`, Sonnet, high effort) reproduced unlimited ranking replay via `sync`, concurrent `finish` double counting, and free text reaching TTS through numeric fields; it also found doc/UX regressions. Added S6–S9 and T5–T8; reopened T2 and T3.
  - Still out of scope (need program redeploy or protocol redesign): K-01…K-04, M-01 message signing, M-02, C-01, C-02, Sybil-resistant ranking (N-12, documented instead), and per-recipient hidden-state filtering (N-10, partially mitigated).

- **L4 (2026-11-28 — Close after review fixes)**:
  - Work-unit commits: `cbb51fb` (T5), `cf9dd2c` (T6), `b11c601` (T7), and the T8 commit that holds this entry. Final checks: `npm test` 23 files / 166 tests, `npm run typecheck` clean, `npm run build` OK.
  - Review findings closed in code: N-01, N-02, N-03, N-05, N-06, N-07, N-08, N-09, N-11, N-13, N-14, N-15, N-16, N-17. Mitigated, not closed: N-04 (spoofable IP outside platforms that set headers; global cap bounds spend), N-10 (anon PostgREST/Realtime closed; `?code=` and Broadcast still deliver full state). Documented only: N-12.
  - Running count: ~2,550 authored changed lines outside `docs/` and `odd/` (24 files, most of them tests) against the original ~450 forecast; publishing needs the `ask-on-risk` chain-strategy decision.
  - Not verified: the new SQL (ledger function, column grant) against a real Supabase project, Realtime behavior with the column grant, `loadMatchEscrow` against live Devnet, the guest-seat and modal retry flows in a browser, and the hidden key prompt in an interactive terminal.

- **L5 (2026-11-28 — Verbatim merge directive while syncing with `main` @ `783fefe`)**:
  > si cualquier cosa te quedas con lo que ya esta en main
  - Merged `origin/main` (teammate's ElevenLabs playback rework) into the branch before opening the PR; conflicts in `src/app/page.tsx` and `src/app/api/bot-voice/route.ts` resolved in favor of `main`.
  - The S9 "voice only on highlighted moves" item is now covered by `main`'s `selectBotTurnSpeech` (once per turn + cooldown); `src/lib/botVoicePolicy.ts` and its test were removed as superseded.
  - `main` added `spokenText`: the client sends the exact line to speak (trimmed, capped at 280). Kept exactly as in `main`, so **N-03 is partially reopened**: any caller can make the voice read arbitrary text up to 280 characters, bounded only by the S8 rate limits. Needs a team decision (e.g. server-side line catalog or sanitizing).
  - Default ElevenLabs voice is now `main`'s `JBFqnCBsd6RMkjVDRZzb`; the S2 voice test follows it. `npm test` 169/169, `typecheck` and `build` OK after the merge.
