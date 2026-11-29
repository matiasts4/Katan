<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="public/brand/katan-lockup-light.svg" />
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/katan-lockup-dark.svg" />
    <img src="public/brand/katan-lockup-dark.svg" alt="Katan — Hex Strategy on Solana" width="420" />
  </picture>
</p>

# Katan

**A 3D hexagonal resource-strategy game on Solana Devnet where resource cards live as fixed-supply SPL tokens inside players' Phantom wallets, match stakes are held in a Rust/Anchor escrow and settled on-chain with a SHA-256 board hash, an ElevenLabs AI rival negotiates trades in voice, and 2–4 players sync live over Supabase Realtime.**

---

## Hackathon Focus & Target Tracks

- **Primary Track:** **Best App Overall on Solana** & **Chile Local Track** (`Dev3pack Build Station (Santiago)`) — *Consumer / Entertainment Finance*
- **Partner Tracks Integrated:**
  - **Solana / Anchor (Dual Devnet Programs):** Custom SOL escrow & settlement (`katan`) + real SPL resource economy (`catan_game`).
  - **ElevenLabs:** Live Spanish voice AI rival (`eleven_multilingual_v2`) reacting to turns, trades, robber steals, and victory via `POST /api/bot-voice`.
  - **Supabase:** Room persistence (`rooms`), audit trail (`match_events`), Devnet winners ranking (`leaderboard`), and dual Realtime channels (`Broadcast` + `Postgres Changes`).

---

## Deployed Solana Devnet Contracts & Live Links

| Artifact | Address / Link |
| --- | --- |
| **Live Web App (Vercel)** | `https://katan-solana.vercel.app` *(update with final Vercel deployment URL at submission)* |
| **Demo Video (< 3:00)** | `TBD — public YouTube/Loom link` |
| **Escrow Program (`katan`)** | [`8xVmrDmzwLkn6oUbNcXZ2f6BeaBCQgxogTNbF3grUKzF`](https://explorer.solana.com/address/8xVmrDmzwLkn6oUbNcXZ2f6BeaBCQgxogTNbF3grUKzF?cluster=devnet) |
| **SPL Resources Program (`catan_game`)** | [`7auM1HgjALeew8sG7bgq4Gs2jrJHCb8XXBPHaPxjzSnK`](https://explorer.solana.com/address/7auM1HgjALeew8sG7bgq4Gs2jrJHCb8XXBPHaPxjzSnK?cluster=devnet) |
| **On-Chain `Partida` PDA** | [`EeFhdLSyn7pVQQ9Cz8uWWjjJ86viJmvLhy6G7C4GMW6T`](https://explorer.solana.com/address/EeFhdLSyn7pVQQ9Cz8uWWjjJ86viJmvLhy6G7C4GMW6T?cluster=devnet) |

<details>
<summary>Verified Devnet SPL Resource Mints (Fixed Bank Supply: 19 Cards Each)</summary>

| Resource | Mint Seed | Devnet Mint Address |
| --- | --- | --- |
| Wood (`Madera`) | `["mint", "madera"]` | [`HDTsHwbMuCZ2ctYv4ihdQWxd6BkXS1VCEfsfqbSud81g`](https://explorer.solana.com/address/HDTsHwbMuCZ2ctYv4ihdQWxd6BkXS1VCEfsfqbSud81g?cluster=devnet) |
| Brick (`Arcilla`) | `["mint", "arcilla"]` | [`EFAY1eRWMHVPFhc4MdKAX398rv6DA9MctvKnBUzZnAdW`](https://explorer.solana.com/address/EFAY1eRWMHVPFhc4MdKAX398rv6DA9MctvKnBUzZnAdW?cluster=devnet) |
| Sheep (`Lana`) | `["mint", "lana"]` | [`ErYuNfwmjqNU5MBd3dVm53s2zKzWfctBe15HKc6asUDS`](https://explorer.solana.com/address/ErYuNfwmjqNU5MBd3dVm53s2zKzWfctBe15HKc6asUDS?cluster=devnet) |
| Wheat (`Trigo`) | `["mint", "trigo"]` | [`AHqdyhr7cK6nBuCH6kuSdxX7BxRzhVvgcwCJaxZSiBUv`](https://explorer.solana.com/address/AHqdyhr7cK6nBuCH6kuSdxX7BxRzhVvgcwCJaxZSiBUv?cluster=devnet) |
| Ore (`Piedra`) | `["mint", "piedra"]` | [`7ZEWNv4F9wbTzA1RD1YPhyv2jvHsZzkU4BFERDSFLB8t`](https://explorer.solana.com/address/7ZEWNv4F9wbTzA1RD1YPhyv2jvHsZzkU4BFERDSFLB8t?cluster=devnet) |

</details>

---

## System Architecture

![Katan System Architecture](docs/architecture-diagram.svg)

```mermaid
flowchart LR
  UI["Next.js 16 + Three.js 3D Tabletop + Phantom Wallet"] -->|"SOL Escrow, TradeOffer, finish_match"| KATAN["Anchor Program: katan (Devnet)"]
  UI -->|"SPL ATAs: registrar, repartir, construir, 4:1 trade"| CATAN["Anchor Program: catan_game (Devnet)"]
  UI -->|"Pure hex reducer & SHA-256 board hash"| ENGINE["TypeScript Engine (src/game/*)"]
  UI -->|"POST /api/bot-voice"| VOICE["ElevenLabs TTS + AI Bot"]
  UI <-->|"Broadcast room-sync + GET/POST/PATCH /api/rooms"| SUPABASE["Supabase Realtime + Postgres Leaderboard"]
```

### Why Solana (Not a Regular Web2 Database)

Traditional online board games keep prize pools in an operator's centralized database, track resource cards as mutable JSON counters, and require trusting the host at payout time. **Katan uses Solana where a database cannot replace it:**

1. **On-Chain Match Escrow & Recorded Settlement (`contratos/programs/katan/src/lib.rs`):**
   - Players deposit Devnet SOL directly into a deterministic `MatchEscrow` PDA (`["match", host, match_id_le]`, `285` bytes).
   - Player-to-player resource trades can be sealed immutably on-chain as `TradeOffer` PDAs (`["trade", match, trade_count_le]`, `126` bytes).
   - On victory, `finish_match` stamps the deterministic SHA-256 `final_board_hash` onto the PDA and transfers `pot_lamports` atomically to the winner while preserving rent-exempt lamports.
2. **Non-Inflationary SPL Token Resource Economy (`contratos/programs/catan_game/src/lib.rs`):**
   - Each of the 5 resources is a real SPL Token mint owned by the `Partida` PDA (`["partida"]`), minted strictly at `19` cards per resource into deterministic Bank Vault PDAs (`["boveda", recurso]`).
   - Calling `registrar_jugador` initializes all 5 Associated Token Accounts (ATAs) in the player's own Phantom wallet. Building structures (`construir`) and executing `4:1` bank trades (`comerciar_banco`) return tokens straight back to the bank vault for redistribution — zero off-chain token minting or inflation.
3. **Hybrid Playability:** Fast hex rules (dice, setup snake draft, robber, coastal ports, dev cards, longest road / largest army) execute responsively in pure TypeScript (`src/game/`) so turns stay instant while Solana anchors custody, resource ownership, and settlement.

---

### Trust Model (What Is and Is Not Trustless Today)

Be precise about who you trust when you stake Devnet SOL:

- **Custody is on-chain:** stakes sit in the `MatchEscrow` PDA, never in an operator wallet, and only the `katan` program can move them.
- **The result is host-settled:** `finish_match` is signed by the host, who names the winner. The program checks that the winner joined the match, but it does not re-run the game, so other players trust the host's settlement. Game turns run in the host's browser.
- **The ranking reflects on-chain settlements, not games played:** `/api/rooms` reads each finished `MatchEscrow` from Devnet and ranks the winner the program actually paid, once per escrow (an atomic `ranked_matches` ledger blocks replays), in matches with two or more wallets. Local demo and solo-vs-bot matches never rank. It is **not Sybil-resistant**: two wallets controlled by one person can settle a match between themselves, and a dishonest host's settlement is recorded as-is.
- **Known limits:** an escrow that never fills or whose host disappears cannot be refunded yet, and realtime messages are not signed. See [`docs/AUDITORIA_SEGURIDAD.md`](docs/AUDITORIA_SEGURIDAD.md) for the full audit and the planned program changes (multi-party confirmation, timeouts, refunds).

---

## Partner Track Integration Map

| Partner / Track | Exact Integration Behavior | Authoritative Files in Repo |
| --- | --- | --- |
| **Solana / Anchor (`katan`)** | 6 instructions (`create_match`, `join_match`, `create_trade`, `accept_trade`, `finish_match`, `cancel_match`), `MatchEscrow` & `TradeOffer` PDAs, Anchor `0.29.0` client with `BN` & Spanish error translator | [`contratos/programs/katan/src/lib.rs`](contratos/programs/katan/src/lib.rs), [`src/idl/katan.json`](src/idl/katan.json), [`src/lib/solana.ts`](src/lib/solana.ts) |
| **Solana SPL Economy (`catan_game`)** | 5 SPL resource mints × `19` cards, player Phantom ATAs (`registrarJugador`, `repartir`, `construir`, `comerciarBanco`), Anchor `1.2` -> `0.29` IDL converter, on-chain wallet counter bar | [`contratos/programs/catan_game/src/lib.rs`](contratos/programs/catan_game/src/lib.rs), [`contratos/scripts/idl-para-ui.mjs`](contratos/scripts/idl-para-ui.mjs), [`src/idl/catan_game.json`](src/idl/catan_game.json), [`src/lib/catan.ts`](src/lib/catan.ts) |
| **ElevenLabs AI Voice Rival** | Evaluates tactical AI move / trade (`src/game/bot.ts`), generates `audio/mpeg` Spanish dialogue (`eleven_multilingual_v2`) with graceful Web Speech API fallback, auto-greets on match start & shows speaking status | [`src/app/api/bot-voice/route.ts`](src/app/api/bot-voice/route.ts), [`src/game/bot.ts`](src/game/bot.ts), [`src/app/page.tsx`](src/app/page.tsx) |
| **Supabase Realtime & Postgres** | Service-role REST API (`/api/rooms`), idempotent SQL schema (`rooms`, `match_events`, `leaderboard`), ref-counted `room-sync:<CODE>` Broadcast + isolated `room-db:<CODE>:<SEQ>` Postgres Changes, lobby leaderboard & victory rollup | [`supabase/schema.sql`](supabase/schema.sql), [`src/lib/supabase.ts`](src/lib/supabase.ts), [`src/app/api/rooms/route.ts`](src/app/api/rooms/route.ts), [`src/lib/multiplayer.ts`](src/lib/multiplayer.ts), [`src/components/lobby/MatchLobby.tsx`](src/components/lobby/MatchLobby.tsx), [`src/components/modals/VictoryModal.tsx`](src/components/modals/VictoryModal.tsx) |
| **3D Tabletop & Game Engine** | Pure axial `(q, r)` strategy engine (7-Hex Quick 5 VP & 19-Hex Classic 10 VP), Three.js island + 3D dice + build cards + avatar creator | [`src/game/coordinates.ts`](src/game/coordinates.ts), [`src/game/rules.ts`](src/game/rules.ts), [`src/game/expansion.ts`](src/game/expansion.ts), [`src/game/hash.ts`](src/game/hash.ts), [`src/components/board/Board3DScene.tsx`](src/components/board/Board3DScene.tsx), [`src/components/board/HexBoard.tsx`](src/components/board/HexBoard.tsx) |

---

## 60-Second Judge Test Guide (Solana Devnet — Zero Real Funds)

### Option A: Fast 1vBot Evaluation with Devnet Settlement (~60 seconds)

1. Switch **Phantom Wallet** to **Solana Devnet** (`Settings -> Developer Settings -> Testnet Mode -> Solana Devnet`). Ensure the test wallet has ~`0.5` Devnet SOL from [faucet.solana.com](https://faucet.solana.com).
2. Open the live app (or `http://localhost:3000` locally) and click **Select Wallet -> Phantom**.
3. Pick an explorer avatar (or create a custom one), keep **Modo Rápido (7 Hexágonos · Meta: 5 PV)** and **Solo vs Bot IA**.
4. Click **Crear Partida en Solana (0.05 SOL)** and approve the Phantom `createMatch` transaction (or click **Jugar en Modo Demo Local** to inspect gameplay/voice with zero wallet signatures).
5. Place your 2 initial settlements/roads, roll the 3D dice, build/trade with `Capt. Valdés` (listen to ElevenLabs reactions or click **Voz IA -> Probar voz IA**), reach `5 VP`, and click **Liquidar Pozo al Ganador en Solana Devnet** in the Victory modal (`Solana Escrow` tab) to verify the Explorer transaction. If the bot wins, the same button reads **Recuperar apuesta** and refunds your stake. Solo matches do not enter the leaderboard; use option B to see it update.

### Option B: 2-Player Live Multiplayer

1. **Tab 1 (Host):** Select **Multijugador**, enter a 6-character room code (e.g., `KATAN1`), and launch a match (**Crear Partida en Solana** or **Jugar en Modo Demo Local**). Share the 6-character code badge shown at top-left.
2. **Tab 2 (Guest):** Connect a second Devnet Phantom wallet, select **Multijugador**, enter the same 6-character code, and click **Unirse a Sala con Código**. Both boards sync live over Supabase Realtime Broadcast + Postgres Changes with strict per-wallet turn locking.

---

## Local Setup, Environment Variables & Verification

### Prerequisites

- Node.js `>= 22` and npm

### Run Locally

```bash
git clone https://github.com/matiasts4/Katan.git
cd Katan
npm install
cp .env.example .env.local
```

Configure `.env.local` (leave `ELEVENLABS_API_KEY` or `NEXT_PUBLIC_SUPABASE_*` empty if you want built-in Web Speech / in-memory store fallbacks):

```env
NEXT_PUBLIC_PROGRAM_ID=8xVmrDmzwLkn6oUbNcXZ2f6BeaBCQgxogTNbF3grUKzF
NEXT_PUBLIC_KATAN_PROGRAM_ID=8xVmrDmzwLkn6oUbNcXZ2f6BeaBCQgxogTNbF3grUKzF
NEXT_PUBLIC_CATAN_PROGRAM_ID=7auM1HgjALeew8sG7bgq4Gs2jrJHCb8XXBPHaPxjzSnK
NEXT_PUBLIC_SOLANA_RPC_URL=https://api.devnet.solana.com

ELEVENLABS_API_KEY=
ELEVENLABS_VOICE_ID=pNInz6obpgDQGcFmaJgB

NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
```

> Never put a Supabase `sb_secret_...` / `service_role` key in `NEXT_PUBLIC_SUPABASE_ANON_KEY`; browsers only receive the public `anon` / `sb_publishable_...` key while `/api/rooms` uses `SUPABASE_SERVICE_ROLE_KEY` server-side.
>
> `/api/rooms` persists to Supabase **only** with `SUPABASE_SERVICE_ROLE_KEY`; without it, rooms live in an in-memory store per server instance. Run `supabase/schema.sql` again after pulling: it enables Row Level Security so the public anon key can only read.

Start the development server:

```bash
npm run dev
```

### Automated Tests, Typecheck & Build

```bash
npm test       # Vitest unit & contract serialization tests
npm run typecheck
npm run build
```

---

## Prior vs. Hackathon Work Disclosure

- **Before kickoff (Nov 26–27 morning):** Problem framing, architecture specification ([docs/architecture-and-playbook.md](docs/architecture-and-playbook.md)), parallel 3-phase plan ([docs/parallel-3-phase-plan.md](docs/parallel-3-phase-plan.md)), and task breakdown ([odd/tasks/katan.md](odd/tasks/katan.md)).
- **During hackathon (Nov 27–29):** All application source code, pure TypeScript hexagonal game engine and unit tests, both Rust/Anchor smart contracts deployed to Solana Devnet (`katan` and `catan_game`), Three.js 3D tabletop UI & custom card artwork, ElevenLabs TTS integration, Supabase Postgres schema + Realtime multiplayer, and live verification.
