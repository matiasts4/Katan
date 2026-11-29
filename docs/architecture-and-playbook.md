# Katan — Architecture, Hex Engine Spec & Self-Built Playbook

This document is the technical blueprint and build runbook for **Katan** (a hexagonal resource-strategy game with Solana Devnet escrow, on-chain trade seals, ElevenLabs voice rival negotiation, and Supabase Realtime multiplayer). It uses a **$0 100% self-built stack** (`beta.solpg.io` + local Next.js App Router on `node v26.13.0`) with zero external no-code dependencies.

---

## 1. Hexagonal Architecture & Disjoint Ownership Layout

```mermaid
flowchart LR
    UI["Interactive SVG Board & HUD (Next.js App Router)"]
    Engine["Pure Hex Game Engine (src/game/ - Zero IO)"]
    Bot["AI Rival + ElevenLabs Voice (/api/bot-voice)"]
    RT["Supabase Realtime (2-4 Players + History)"]
    Phantom["Phantom Wallet (Solana Devnet)"]
    Anchor["Solana Devnet Anchor (MatchEscrow + TradeOffer)"]

    UI -->|"Dispatch Actions"| Engine
    Engine -->|"Deterministic State & final_board_hash"| UI
    UI -->|"Bot Turn / Trade Request"| Bot
    UI <-->|"Sync Turns & P2P Trades"| RT
    UI -->|"Create, Join, Seal Trade, Finish Match"| Phantom
    Phantom -->|"Escrow SOL & Settle Winner Pot"| Anchor
```

### Clean File Ownership Tree (Zero Merge Collisions)

```text
Katan/                                 # Clean Git root (matiasts4/Katan)
├── programs/
│   └── katan/
│       └── src/
│           └── lib.rs                 # Dev A: Single-file Anchor contract for beta.solpg.io
├── src/
│   ├── idl/
│   │   └── katan.json                 # Dev A: Exported IDL from Solana Playground
│   ├── lib/
│   │   ├── solana.ts                  # Dev A: Anchor 0.29.0 client + BN wrappers + PDA helpers
│   │   └── supabase.ts                # Dev B: Realtime channel + room persistence helpers
│   ├── game/                          # Dev B: Pure TypeScript engine + vitest tests
│   │   ├── types.ts                   # Frozen Seam: Board, Hex, Vertex, Edge, Player, Action types
│   │   ├── coordinates.ts             # Axial (q, r) generator for radius 1 (7-hex) & radius 2 (19-hex)
│   │   ├── rules.ts                   # Setup snake draft, build costs, distance rule, production, bank/ports
│   │   ├── expansion.ts               # Robber (roll 7), Dev Cards, DFS Longest Road, Largest Army
│   │   ├── hash.ts                    # Deterministic SHA-256 final_board_hash serializer
│   │   ├── bot.ts                     # Heuristic AI rival + trade evaluator
│   │   └── __tests__/                 # Pure unit tests (vitest)
│   ├── app/
│   │   ├── layout.tsx                 # Dev A: Phantom Devnet WalletProvider + theme
│   │   ├── page.tsx                   # Phase 3 Seam: Lobby -> Board -> Settlement shell
│   │   └── api/
│   │       ├── bot-voice/route.ts     # Dev B: ElevenLabs TTS Spanish negotiation + commentary
│   │       └── rooms/route.ts         # Dev B: Match lobby & leaderboard CRUD
│   └── components/
│       ├── lobby/                     # Dev A: Mode selector (7-Hex vs 19-Hex), 1vBot / Multiplayer
│       ├── board/                     # Dev A: Interactive SVG HexBoard, vertices, edges, robber, ports
│       └── modals/                    # Dev A: Trade Modal (with Solana seal), Dev Cards, Victory Settlement
├── docs/
├── odd/
├── package.json                       # "@coral-xyz/anchor": "0.29.0" exact + "bn.js" + "vitest"
└── README.md                          # AI-judge-ready README + Excalidraw architecture diagram
```

---

## 2. Anchor Smart Contract Spec (`programs/katan/src/lib.rs`)

### Strict Solana Playground Constraints
- Single `src/lib.rs` file with `declare_id!("11111111111111111111111111111111");`.
- Do **NOT** use `init_if_needed`, `Token-2022`, or Anchor `emit!` events.
- Declare explicit `SPACE` constants (`8` discriminator bytes + exact field sizes).
- Integer math only; use `Clock::get()?.unix_timestamp` for timestamps.

### PDAs & Exact Byte Space Calculations

1. **`MatchEscrow`** — seeds `[b"match", host.key().as_ref(), &match_id.to_le_bytes()]`
   - `host: Pubkey` (32)
   - `match_id: u64` (8)
   - `mode: u8` (1) — `0 = Quick 7-Hex (5 VP)`, `1 = Classic 19-Hex (10 VP)`
   - `max_players: u8` (1) — `1..=4`
   - `player_count: u8` (1)
   - `players: [Pubkey; 4]` (128)
   - `stake_lamports: u64` (8)
   - `pot_lamports: u64` (8)
   - `status: u8` (1) — `0=Open, 1=Active, 2=Finished, 3=Cancelled`
   - `winner: Pubkey` (32)
   - `final_board_hash: [u8; 32]` (32)
   - `trade_count: u64` (8)
   - `created_at: i64` (8)
   - `finished_at: i64` (8)
   - `bump: u8` (1)
   - **Total `MatchEscrow::SPACE`:** `8 + 32 + 8 + 1 + 1 + 1 + 128 + 8 + 8 + 1 + 32 + 32 + 8 + 8 + 8 + 1 = 285` bytes

2. **`TradeOffer`** — seeds `[b"trade", match_account.key().as_ref(), &match_account.trade_count.to_le_bytes()]`
   - `match_account: Pubkey` (32)
   - `proposer: Pubkey` (32)
   - `counterparty: Pubkey` (32)
   - `trade_id: u64` (8)
   - `give_resource: u8` (1) — `0=Wood, 1=Brick, 2=Wheat, 3=Sheep, 4=Ore`
   - `give_amount: u8` (1)
   - `want_resource: u8` (1)
   - `want_amount: u8` (1)
   - `status: u8` (1) — `0=Open, 1=Accepted, 2=Cancelled`
   - `created_at: i64` (8)
   - `bump: u8` (1)
   - **Total `TradeOffer::SPACE`:** `8 + 32 + 32 + 32 + 8 + 1 + 1 + 1 + 1 + 1 + 8 + 1 = 126` bytes

### 6 Instructions & Rent-Safe Settlement
1. `create_match(match_id: u64, mode: u8, max_players: u8, stake_lamports: u64)`:
   - Validates `mode <= 1` (`InvalidMode`), `1 <= max_players && max_players <= 4` (`InvalidMaxPlayers`), `stake_lamports > 0` (`InvalidStake`).
   - Transfers `stake_lamports` from `host` to `match_account` via `system_program::transfer` CPI.
   - Initializes `players[0] = host.key()`, `player_count = 1`, `pot_lamports = stake_lamports`. If `max_players == 1` (`1vBot` solo mode), sets `status = 1` (`Active`) immediately; otherwise `status = 0` (`Open`).
2. `join_match()`:
   - Validates `status == 0` (`MatchNotOpen`), `player_count < max_players` (`MatchFull`), and `player` not already in `players[0..player_count]` (`AlreadyJoined`).
   - Transfers `stake_lamports` from `player` to `match_account` via CPI, appends `player` to `players`, increments `player_count` and `pot_lamports`. When `player_count == max_players` (or host explicitly starts with >=2 players), transitions `status = 1` (`Active`).
3. `create_trade(give_resource: u8, give_amount: u8, want_resource: u8, want_amount: u8)`:
   - Requires `status == 1` (`MatchNotActive`), `proposer` in `players`, resources `<= 4` (`InvalidResource`), amounts `> 0` (`InvalidAmount`).
   - Initializes `TradeOffer` PDA (`status = 0` Open) and increments `match_account.trade_count`.
4. `accept_trade()`:
   - Requires `match_account.status == 1` (`MatchNotActive`), `trade_offer.status == 0` (`TradeNotOpen`), `counterparty` in `players` (and `!= proposer`).
   - Sets `trade_offer.counterparty = counterparty.key()` and `trade_offer.status = 1` (`Accepted`).
5. `finish_match(winner: Pubkey, final_board_hash: [u8; 32])`:
   - Requires `status == 1` (`MatchNotActive`), `signer == match_account.host` (`Unauthorized`), and `winner` present in `players[0..player_count]` (`InvalidWinner`).
   - Transfers `pot_lamports` directly from `match_account` lamports to the `winner` account (`**match_info.try_borrow_mut_lamports()? -= payout; **winner_info.try_borrow_mut_lamports()? += payout;`), sets `pot_lamports = 0`, `status = 2` (`Finished`), `winner`, `final_board_hash`, and `finished_at`.
6. `cancel_match()`:
   - Requires `host == signer` (`Unauthorized`), `status == 0` (`MatchNotOpen`), and `player_count == 1` (`MatchNotOpen`).
   - Refunds `pot_lamports` back to `host` safely without touching rent-exempt minimum lamports, and sets `status = 3` (`Cancelled`).

### Custom `ErrorCode` Enum
`Unauthorized`, `InvalidMode`, `InvalidMaxPlayers`, `InvalidStake`, `MatchNotOpen`, `MatchNotActive`, `MatchFull`, `AlreadyJoined`, `InvalidWinner`, `InvalidResource`, `InvalidAmount`, `TradeNotOpen`.

### Deployment & Frontend Compatibility Rules
1. Compile & deploy `programs/katan/src/lib.rs` on [beta.solpg.io](https://beta.solpg.io) using 5 Devnet SOL (`faucet.solana.com` via GitHub).
2. Verify Program ID on `explorer.solana.com?cluster=devnet` (`Executable: Yes`) and export `src/idl/katan.json`.
3. In `package.json`, pin `"@coral-xyz/anchor": "0.29.0"` **exact** (no `^`) and wrap every `u64`/`i64` parameter in `new BN(...)`.
4. Use a dedicated Devnet Phantom account (never personal Mainnet keys) and never commit `.json` wallet files.

---

## 3. Pure Hex Board Coordinate Model & Strategy Rules (`src/game/`)

### Axial `(q, r)` Grid & Dual Modes

| Mode | Radius | Hex Tiles | Desert | Vertices | Edges | Victory Target | Recommended Use |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Quick Mode (`mode = 0`)** | `1` | `7` (1 center + 6 ring) | `1` (center) | `24` | `30` | `5 VP` | Hackathon < 3-min judge demo & fast `1vBot` |
| **Classic Mode (`mode = 1`)** | `2` | `19` (1 + 6 + 12 rings) | `1` | `54` | `72` | `10 VP` | Full strategy sessions & 2–4 player matches |

### Canonical Vertex & Edge Keying
- **Hex corners** (pointy-top axial geometry, `hexSize = 60` SVG units): compute each hex center `(cx, cy)` and 6 corner coordinates rounded to integer pixels `(x, y)`.
- **Vertex ID**: canonical rounded pixel key `"v:${x}:${y}"` deduplicated across shared hex corners within tolerance `<= 2px`. Precompute `adjacentVertices` (distance `== hexSize`), `adjacentEdges`, and `adjacentHexes`.
- **Edge ID**: sorted pair of endpoint Vertex IDs `"e:${vA}|${vB}"` (`vA < vB`).
- Because vertices, edges, and hex adjacencies are deterministic maps generated from `radius`, the exact same rules engine validates both 7-Hex and 19-Hex boards cleanly.

### Core & Expansion Mechanics
- **Build Costs**:
  - Road (`0 VP`): `1 Wood + 1 Brick`
  - Settlement (`1 VP`): `1 Wood + 1 Brick + 1 Wheat + 1 Sheep`
  - City upgrade (`2 VP` total): `2 Wheat + 3 Ore`
  - Development Card: `1 Wheat + 1 Sheep + 1 Ore`
- **Core Rules (`T3`)**:
  - Snake setup draft (`P1 -> P2 -> ... -> Pn -> Pn -> ... -> P1`) places 2 free initial settlements + 2 adjacent roads; second settlement grants initial adjacent resources.
  - Distance rule: a vertex is buildable only if empty AND all `adjacentVertices` are empty.
  - Production: 2d6 sum triggers resource yields (`1` per adjacent Settlement, `2` per adjacent City) for all non-robber hexes matching the roll.
- **Full Expansion Rules (`T6`)**:
  - **Robber (`7`)**: Players holding `> 7` cards discard `Math.floor(total / 2)`; active player moves Robber to a new hex and steals 1 random card from one adjacent opponent.
  - **Ports**: Fixed coastal edge pairs grant `3:1` any-resource or `2:1` single-resource bank trades.
  - **Dev Cards**: `14 Knight`, `2 Road Building`, `2 Year of Plenty`, `2 Monopoly`, `5 Victory Point` (or scaled subset in Quick Mode).
  - **Bonuses**: `Longest Road` (DFS longest simple edge path not split by opponent settlements, minimum `5`, `+2 VP`); `Largest Army` (minimum `3` Knights played, `+2 VP`).

---

## 4. Voice Rival (`POST /api/bot-voice`) & Multiplayer (`Supabase Realtime`)

### `POST /api/bot-voice` (ElevenLabs + AI Heuristic)
- Input: `{ gameState, eventType: "turn" | "trade_proposal" | "robber" | "victory", proposedTrade? }`
- Runs `evaluateBotAction(gameState)` in `src/game/bot.ts` to pick the highest-value action (or evaluate a player's trade offer) and drafts a punchy 1-sentence Spanish line (e.g., `"Necesito mineral para mi ciudad: te doy 2 de madera por 1 de mineral en Solana."`).
- Calls ElevenLabs TTS (`ELEVENLABS_API_KEY`) returning `{ audioBase64, mimeType: "audio/mpeg", transcript, botAction }`. Falls back cleanly to `{ audioBase64: null, transcript, botAction }` + browser Web Speech API if ElevenLabs key/credits are absent.

### Supabase Tables & Realtime Channel (`room:<code_6>`)
- **`rooms`**: `code (PK)`, `match_pda`, `host_wallet`, `mode`, `max_players`, `stake_lamports`, `status`, `state_json`, `updated_at`.
- **`match_events`**: `id`, `room_code`, `actor_wallet`, `event_type`, `payload_json`, `tx_signature` (nullable), `created_at`.
- **`leaderboard`**: `wallet_address (PK)`, `wins`, `matches_played`, `total_sol_won_lamports`.
- Channel `room:<code_6>` broadcasts lightweight player actions (`ROLL_DICE`, `BUILD`, `TRADE_PROPOSED`, `TRADE_ACCEPTED`, `MOVE_ROBBER`, `END_TURN`) validated deterministically by each client's pure `src/game/rules.ts` reducer.

---

## 5. UI Views & Dev3pack Rubric Alignment

### 3 Clean Views (Neutral Spanish Strategy Dark Theme)
1. **Lobby & Escrow**: Select `Modo Rápido (7 Hex · 5 PV)` or `Modo Clásico (19 Hex · 10 PV)`, choose `Solo vs Bot IA (con Voz)` or `Multijugador (2–4)`, enter stake (`0.05` / `0.1 SOL` Devnet), click `"Crear Partida en Solana"` (`create_match`) or join by 6-char room code (`join_match`).
2. **Tablero Hexagonal & Rival por Voz**: Centered responsive SVG hex board, resource hand dock, build buttons with live cost indicators, dice roll button, ElevenLabs AI Rival voice banner with replay + transcript, and Trade Modal (`"Banco / Puerto"` or `"Trueque P2P sellado en Solana"`).
3. **Liquidación & Historial**: Triggered upon reaching `5 VP` (Quick) or `10 VP` (Classic); computes `final_board_hash`, signs `finish_match` once, shows the SOL pot transfer on Solana Explorer (`?cluster=devnet`), and updates the leaderboard only for verified multiplayer escrows (solo vs bot settles or refunds without ranking).

### Rubric Summary & `2:35` Demo Storyboard
- **Why Solana**: On-chain SOL match escrow + immutable on-chain trade seals (`TradeOffer`) + host-settled winner payout recorded with `final_board_hash`, without needing 40 signatures per match (see the README trust model for what is not trustless yet).
- **Zero-Friction Testability**: Quick `1vBot` 5-VP mode lets a single judge with 1 Devnet Phantom wallet play, hear the ElevenLabs AI rival negotiate, seal a trade on-chain, win, and see the SOL payout in under 90 seconds.
- **2:35 Demo Storyboard**:
  1. `0:00 – 0:25`: Hook — strategy board games + on-chain Solana escrow without tedious per-turn popups.
  2. `0:25 – 0:55`: Create `Modo Rápido (7 Hex · 5 PV)` match (`0.05 SOL` Devnet) + show `MatchEscrow` PDA on Explorer.
  3. `0:55 – 1:40`: Place settlements/roads on SVG hex board, roll dice, hear ElevenLabs AI rival propose a trade by voice, accept & seal `TradeOffer` on Solana.
  4. `1:40 – 2:15`: Reach 5 VP, trigger `finish_match`, show automatic Devnet SOL payout + `final_board_hash` on Solana Explorer.
  5. `2:15 – 2:35`: Quick showcase of `Modo Clásico (19 Hex)`, Robber/Longest Road engine + Supabase multiplayer lobby + repo/README.
