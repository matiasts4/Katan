# Katan — Feature & ODD Logbook

Objective: Build **Katan**, a hexagonal resource-strategy game on Solana Devnet featuring trustless SOL match escrow, on-chain trade commitments, automatic prize payout, an ElevenLabs voice-negotiating AI rival, and Supabase Realtime multiplayer.
Branch & Delivery: `main` (`https://github.com/matiasts4/Katan.git`, 100% self-built Next.js App Router + Anchor via Solana Playground, deployed to Vercel) | Strategy: `ask-on-risk` (layered feature slices <= ~400 authored lines per task; full roadmap ordered so the Core Playable Slice ships first).
Test Runner: Pure TypeScript game engine unit tests (`vitest` / `npm test`) + Solana Playground Anchor Devnet deploy check + Next.js build (`npm run build`) + Phantom Devnet E2E smoke check.

## Specs

- **S1 — Original Assets & Hackathon Compliance**:
  - Use 100% original UI artwork, SVG tile patterns, and resource iconography — never copy copyrighted third-party board art in public repositories or submissions.
  - Deliver all mandatory Dev3pack artifacts: (1) custom Rust/Anchor program deployed to Solana Devnet with verified Program ID, (2) public open-source GitHub repository with an AI-judge-ready `README.md` (architecture diagram screenshot e.g. Excalidraw, exact file paths for every partner integration, setup/test steps, and prior-work disclosure), (3) live deployed web app on Vercel (`*.vercel.app`) — no landing-only pages, and (4) public `< 3:00` (`<= 2:45` target) live demo video, plus logo, banner, and screenshots.
  - Exclude any external reference guide folders (`metodo-hackathon-chiledao/`), secrets (`.env*`), or keypair `.json` files via `.gitignore`.
  - Ensure a judge can open the live Vercel URL and complete a solo 5-VP `1vBot` match in under 60 seconds using a dedicated Devnet Phantom wallet account with free test SOL.

- **S2 — On-Chain Escrow, Trade Seal & Winner Payout (Rust, Anchor, Devnet)**:
  - Author single-file `programs/katan/src/lib.rs` strictly compatible with Solana Playground (`beta.solpg.io`): `declare_id!("11111111111111111111111111111111")`, no `init_if_needed`, no Token-2022, no Anchor `emit!` events, integer-only math, and explicit byte `SPACE` constants.
  - `MatchEscrow` PDA (`[b"match", host.key().as_ref(), &match_id.to_le_bytes()]`, `SPACE = 285` bytes): `host: Pubkey`, `match_id: u64`, `mode: u8` (`0 = Quick 7-Hex / 5 VP`, `1 = Classic 19-Hex / 10 VP`), `max_players: u8` (`1..=4`), `player_count: u8`, `players: [Pubkey; 4]`, `stake_lamports: u64`, `pot_lamports: u64`, `status: u8` (`0=Open, 1=Active, 2=Finished, 3=Cancelled`), `winner: Pubkey`, `final_board_hash: [u8; 32]`, `trade_count: u64`, `created_at: i64`, `finished_at: i64`, `bump: u8`.
  - `TradeOffer` PDA (`[b"trade", match_account.key().as_ref(), &match_account.trade_count.to_le_bytes()]`, `SPACE = 126` bytes): `match_account: Pubkey`, `proposer: Pubkey`, `counterparty: Pubkey`, `trade_id: u64`, `give_resource: u8`, `give_amount: u8`, `want_resource: u8`, `want_amount: u8`, `status: u8` (`0=Open, 1=Accepted, 2=Cancelled`), `created_at: i64`, `bump: u8`.
  - 6 instructions: `create_match`, `join_match`, `create_trade`, `accept_trade`, `finish_match`, `cancel_match`.
  - Rent-safe SOL accounting: only `pot_lamports` moves on `finish_match` (transferred directly from `match_account` PDA to `winner`) or `cancel_match` (refunded to `host` only while `player_count == 1`), preserving rent-exempt minimum lamports.
  - Custom `ErrorCode` enum: `Unauthorized`, `InvalidMode`, `InvalidMaxPlayers`, `InvalidStake`, `MatchNotOpen`, `MatchNotActive`, `MatchFull`, `AlreadyJoined`, `InvalidWinner`, `InvalidResource`, `InvalidAmount`, `TradeNotOpen`.
  - `[Assumption]`: Game turns, dice rolls, and board mutations run off-chain for responsive UX (avoiding 40+ wallet popups per match), while Solana anchors match stakes, immutable P2P trade agreements (`TradeOffer`), final board cryptographic proof (`final_board_hash`), and trustless pot settlement (`finish_match`).

- **S3 — Pure TypeScript Hex Board & Strategy Engine (`src/game/`)**:
  - Implement an axial `(q, r)` hexagonal graph engine decoupled from React and Solana, supporting **Quick Mode** (radius `1`: 7 hexes, 24 vertices, 30 edges, 5 VP target) and **Classic Mode** (radius `2`: 19 hexes, 54 vertices, 72 edges, 10 VP target).
  - Support 5 resources (`Wood`, `Brick`, `Wheat`, `Sheep`, `Ore`), desert tile, 2d6 dice roll resource production, snake-draft initial setup, vertex distance rule (`>= 2` edge hops between settlements), road adjacency, settlement (`1 VP`) -> city (`2 VP`) upgrades, 4:1 bank trade, and deterministic SHA-256 `final_board_hash` over the serialized board and move log.

- **S4 — Full Strategy Rules Layer (Robber, Ports, Bonuses & Dev Cards)**:
  - Rolling `7` enforces discard of half the hand (rounded down) for players holding `> 7` cards, moves the Robber to block tile production, and steals 1 random resource from an adjacent player.
  - Support coastal `3:1` generic ports and `2:1` resource-specific ports.
  - Track dynamic `Longest Road` (`>= 5` contiguous simple-path edges broken by opponent settlements, `+2 VP`) and `Largest Army` (`>= 3` Knights played, `+2 VP`).
  - Implement Development Card deck (`Knight`, `Road Building`, `Year of Plenty`, `Monopoly`, `Victory Point`) with one-per-turn play limit (same turn bought cannot be played, except hidden Victory Point reveal).

- **S5 — Interactive SVG Hex Board & Game HUD**:
  - Render a responsive SVG hexagonal board showing terrain tiles, number tokens (`2–12` with pip dots and highlighted `6`/`8`), Robber piece, clickable valid vertices (settlements/cities) and edges (roads), port badges, and player color ownership.
  - Provide resource hand dock, build action bar (with exact costs), Dice & Turn control, Trade Modal (supporting instant bank/port trades or `"Sellar Trueque en Solana"` via `TradeOffer` PDAs), and Match Escrow header displaying live pot balance and clickable Devnet Solana Explorer links.
  - Interface language: clear, neutral Spanish (Chile).

- **S6 — AI Rival & ElevenLabs Voice Negotiator (`/api/bot-voice`)**:
  - Implement a tactical AI opponent (`src/game/bot.ts`) usable in Solo `1vBot` mode or to fill empty seats, capable of snake-draft placement, turn build heuristics, robber placement, and evaluating/proposing resource trades.
  - Implement `POST /api/bot-voice` calling ElevenLabs TTS (`audio/mpeg`) so the AI rival speaks brief, reactive Spanish lines when rolling, blocking with the robber, or proposing trades (gracefully falling back to written transcript + browser Web Speech API if ElevenLabs key/credits are unavailable).

- **S7 — Live 2–4 Player Multiplayer & Match Lobby (Supabase Realtime)**:
  - Implement room creation and joining via 6-character code synced with the Devnet `MatchEscrow` PDA (`join_match`).
  - Broadcast dice rolls, placements, robber moves, P2P trade offers, and end-of-match settlements over Supabase Realtime (`room:<code_6>`) with persisted event replay and leaderboard stats in Supabase tables (`rooms`, `match_events`, `leaderboard`).
  - `[Assumption]`: Solo `1vBot` mode runs 100% locally in the browser + Devnet Anchor without requiring Supabase Realtime; multiplayer seamlessly extends the same state reducer.

- **S8 — 100% Self-Built Free Workflow**:
  - Local workstation uses `node v26.13.0`, `npm 11.20.0`, and `git` (no local Rust/Anchor toolchain).
  - Compile and deploy `programs/katan/src/lib.rs` via **Solana Playground (`beta.solpg.io`)**, export `idl.json`, pin `"@coral-xyz/anchor": "0.29.0"` exact in `package.json`, wrap all `u64`/`i64` Anchor arguments in `new BN(...)`, and deploy the Next.js App Router app to Vercel from a clean **Public** GitHub repo.

## Tasks

- `T1` (`S1, S8`, `inline`, `done`, Phase 1 — Planning Push & Setup): Pushed clean Katan-only planning baseline (`628a7de`) to `https://github.com/matiasts4/Katan.git` (`main`), scaffolded Next.js `14.2.35` + React `18.3.1` + TypeScript + Tailwind + Vitest + `@coral-xyz/anchor` (`0.29.0` exact) + `bn.js` + frozen `src/game/types.ts`, verified `npm run typecheck` and `npm run build` pass. *(Manual step remaining for teammates: create dedicated Devnet Phantom wallets, claim SOL on `faucet.solana.com`, and gather API keys.)*
- `T2` (`S2, S8`, `inline`, `in_progress`, Phase 2 Dev A — On-Chain Core): Authored `programs/katan/src/lib.rs`, `src/idl/katan.json`, `src/lib/solana.ts` (`@coral-xyz/anchor` `0.29.0` + `BN` wrappers + PDA helpers + Spanish error banners), and `src/lib/__tests__/solana.test.ts` (`4/4` unit tests passing, `typecheck` clean). *(Remaining step: compile & deploy `lib.rs` on `beta.solpg.io` and update `NEXT_PUBLIC_PROGRAM_ID`.)*
- `T3` (`S3`, `inline`, `done`, Phase 2 Dev B — Engine Core): Merged Dev B's `origin/feat/katan-engine-voice` (`597fdfd`), delivering axial hex coordinate graph (`coordinates.ts`), core turn rules & setup snake draft (`rules.ts`), and SHA-256 `final_board_hash` (`hash.ts`) with all unit tests passing.
- `T4` (`S5`, `inline`, `done`, Phase 2 Dev A — UI Core): Built `SolanaWalletProvider.tsx`, `MatchLobby.tsx`, `HexBoard.tsx`, `TradeModal.tsx`, and `VictoryModal.tsx`, now wired directly to Dev B's real `@/game` pure engine (temporary `demoMockEngine.ts` retired).
- `T5` (`S6`, `inline`, `done`, Phase 2 Dev B — AI Rival Core): Merged Dev B's tactical AI rival (`src/game/bot.ts`, `evaluateBotAction`, `evaluateTradeOffer`) and `POST /api/bot-voice` (ElevenLabs Spanish TTS + graceful Web Speech fallback).
- `T6` (`S4`, `inline`, `done`, Phase 2 Dev B — Full Strategy Rules): Merged Dev B's `src/game/expansion.ts` (Robber discard/move/steal, `2:1`/`3:1` ports, full 5-type Development Cards deck, DFS Longest Road, Largest Army) and wired all UI controls and Dev Card / Discard / Steal panels in `src/app/page.tsx`.
- `T7` (`S7`, `inline`, `in_progress`, Phase 2 Dev B — Live Multiplayer): Merged Dev B's `supabase/schema.sql`, `src/lib/supabase.ts`, and `/api/rooms` route (`api-and-realtime.test.ts` passing); live E2E room flow pending Phase 3 (`T9`).
- `T8` (`S5, S6`, `inline`, `done`, Phase 2 Dev A — UI Expansion & Polish): Redesigned Katan UI with `shadcn/ui` primitives, warm artisan walnut/parchment tabletop palette, Three.js interactive 3D hex board (`Board3DScene` + procedural textures + 3D wooden pieces + camera presets + 2D tactical toggle), tactile resource card hand, and `Dialog`/`Tabs`/`Tooltip` modals (`11/11` Vitest tests, `tsc --noEmit` 0 errors, `next build` clean static prerender, independent `katan-verifier` PASS).
- `T9` (`S1, S2`, `inline`, `pending`, Phase 3 Together — Integration & QA): Merge `Dev B -> main`, wire `src/app/page.tsx` seam & merge `Dev A -> main`, run full `vitest` suite + `npm run build` + live Vercel E2E smoke check (Solo `1vBot` 5-VP quick match payout AND 2-player multiplayer room join + on-chain `TradeOffer` + pot settlement), audit zero leaked keypairs.
- `T10` (`S1`, `inline`, `pending`, Phase 3 Together — Submission): Create Excalidraw architecture diagram, original `Katan` logo & banner, AI-judge-ready `README.md` with exact partner file paths, record `<= 2:45` live demo video, and submit on Dev3pack.

### 3-Phase Parallel Execution Matrix (`Dev A || Dev B`)

Full Git branching, `.gitignore` hygiene, frozen seam contracts, and merge order live in `docs/parallel-3-phase-plan.md`:

| Phase | Mode | Owners & Tasks | Deliverable Gate |
| --- | --- | --- | --- |
| **Phase 1 — First Push** | Solo (`Dev A`) | Push clean `README.md`, `.gitignore`, `odd/`, `docs/` to `matiasts4/Katan` `main`, initialize Next.js skeleton + Devnet wallets/faucet SOL (`T1`) | Public `main` baseline frozen for both devs |
| **Phase 2 — Parallel Build** | `Dev A \|\| Dev B` | **Dev A (`feat/katan-solana-ui`):** `T2`, `T4`, `T8` (`lib.rs`, `beta.solpg.io`, `idl.json`, `solana.ts`, SVG `HexBoard` & modals) \|\| **Dev B (`feat/katan-engine-voice`):** `T3`, `T5`, `T6`, `T7` (Pure `src/game/` + `vitest`, AI bot + ElevenLabs `/api/bot-voice`, Supabase Realtime) | Zero folder collisions; contracts & APIs verified independently |
| **Phase 3 — Integration** | Together (`main`) | Merge `Dev B -> main`, wire `src/app/page.tsx` seam & merge `Dev A -> main`, deploy Vercel, E2E `1vBot` & 2P Devnet check (`T9`), Excalidraw + README + `<= 2:45` video (`T10`) | Live Vercel + Devnet Program ID + `< 3:00` video submitted |

## Log

- **L1 (2026-11-27 — Verbatim Idea Proposal)**:
  > otra idea que quizas tenemos para la hackaton es hacer un catan pero tendriamos que aterrizar eso

- **L2 (2026-11-27 — Verbatim ODD Authorization)**:
  > consideremos ne paralelo hacer la del catan, haz los odd respectivo, no consideres tanto el limite de tiempo

- **L3 (2026-11-27 — Verbatim 3-Phase Parallel Workflow Directive)**:
  > divide la planificacion para trabajar en paralelo, ten en consideracion que 3 fases, primero yo hago un primer push con toda la planificacion, luego avanzare en paralelo con mi compañero

- **L4 (2026-11-27 — Verbatim Repo Initialization & Katan-Only Focus)**:
  > en este repo haz el primero push, solamente la planeacion de katan, con respecto al trabajo en paralelo debes considerar que hablaba de dividir la planificacion solamente de katan primero que es el que haremos,
  - Created dedicated clean repository at `https://github.com/matiasts4/Katan.git` containing exclusively **Katan** planning artifacts (`README.md`, `.gitignore`, `odd/tasks/katan.md`, `docs/architecture-and-playbook.md`, `docs/parallel-3-phase-plan.md`).
  - Uses 100% self-built free stack (`beta.solpg.io` Anchor Devnet deploy + local Next.js App Router on verified `node v26.13.0` / `npm 11.20.0`).
  - Engram mirror status: pending (`hackatonsolana` not yet initialized in Engram store; local `odd/tasks/katan.md` holds the authoritative copy).

- **L5 (2026-11-27 — Verbatim Tabletop 3D + shadcn/ui Redesign Directive)**:
  > proximos pasos diria que tenemos que mejorar bastante la UI, podemos utilizar componentes de shadcn, mejorar la paleta de colores, mejorar el diseño completametne quizas implementar mejor vista del tablero, cosas 3d en este mismo
  - Decision: Selected Option 1 (`@react-three/fiber` v8 + `@react-three/drei` v9 + `three@0.169.0` for React 18 compatibility + `shadcn/ui` primitives + warm artisan walnut & parchment palette).

- **L6 (2026-11-27 — Verbatim Dev B Merge + 3D Dice + Wide Cards Layout Directive)**:
  > haz pull de lo que hizo el dev B, los dados no se ven, se debe hacer al aanimacion para que caigan en el tablero en cada iteracion y se muestren correctametne segun cada distinto resultado, se puede mejorar el espacio de uso para utilizar mas espacio del ancho tambien no se ven las cartas, deberias considerar eso
  - Merged `origin/feat/katan-engine-voice` (`597fdfd`), replaced temporary mock with Dev B's real strategy/expansion/AI engine, added physics-animated 3D falling dice tray (`AnimatedDice3D`) + board dice overlay, widened desktop stage (`max-w-[1720px]`, `9/3` column ratio), and added always-visible Resource Cards and Development Cards dock.

- **L7 (2026-11-27 — Verbatim Expandable View, Realistic On-Board Dice Pickup/Throw, & Animated Cards Directive)**:
  > otra cosa debe poder expandirse la vista, tambien se debe mejorar el tamaño de los dados, es muy exagerado, deben mejorar la animacion y caer en el tablero, quizas cuando se le de en tirar dados denuevo haga otra animacion donde se recogen quedan en el aire y se tiran neuvametne, las cartas deben animarse realmente
  - Added `Expandir`/`Contraer` panoramic board toggle (`Escape` to exit + quick-action bar), resized dice (`0.24`/`0.27`) landing directly on board hexes with 3-phase pickup → mid-air shake → 3-bounce throw (`raycast={() => null}`), and animated fanned/stacked resource & dev cards (`+N`/`-N` floating deltas, hover lift, 3D deal flip).

- **L8 (2026-11-27 — Verbatim Full-Height Board & Individual Hand-Held Card Fan Directive)**:
  > los recursos deben estar como en mano, es decir ya no dejarlo en unas cards en la zona inferiror si no que expandir el alto de la vista y mostrar los recursos del player individualmente
  - Removed bottom resource/dev card panels completely, expanded `[data-testid="board-stage"]` vertically (`h-[calc(100vh-124px)] min-h-[520px]`), and added `PlayerCardHand` rendering every individual card held by the player in a curved interactive bottom fan with per-card deal animations.

- **L9 (2026-11-27 — Verbatim Hearthsea Full-Viewport Tabletop Inspiration Directive)**:
  > https://hearthsea.com/ mira este proyecto, la idea es mostrar una mejor vista en cuanto a uso de la pantalla, algo como en ese proyecto, para esto tenemos que mejorar todo el aspecto de 3d o 2 d que tenemos https://hearthsea.com/landing/win.mp4?v=eed5290fef analiza detalladamente y dame mejores ideas para
  - User approved full Block 1 + Block 2 redesign: 100vw x 100vh edge-to-edge walnut table, octagonal gold-trimmed frame, coastal hex cliffs & seafoam, glowing production borders & `×N` harvest badges, top player plaques + docked dice pill, slim right vertical action rail (`Construir`/`Voz IA`/`Bitácora` popovers), bottom-left floating camera pill, bottom-center individual fanned card hand, and Hearthsea-style multi-tab Victory modal (`Posiciones`, `Dados` odds chart, `Solana Escrow`, `Admirar la isla`).
