# Katan — 3-Phase Parallel Development Plan (`Dev A || Dev B`)

This playbook organizes collaboration on **Katan** (`https://github.com/matiasts4/Katan.git`) into **three strict phases** so you (**Dev A**) push the complete planning baseline cleanly first, then build **in parallel** with your teammate (**Dev B**) across disjoint directories and Git branches without merge conflicts, and finally merge cleanly for live Devnet E2E verification and Dev3pack submission.

---

## Phase 1 — Planning First Push & Contract Freeze (`Dev A` Solo)

Completed with the initial push of `.gitignore`, `README.md`, `odd/tasks/katan.md`, `docs/architecture-and-playbook.md`, and this `docs/parallel-3-phase-plan.md` to `main`.

### Teammate Onboarding & Pre-Branch Setup (Both `Dev A` & `Dev B`)
1. **Dev B clones `main`**:
   ```bash
   git clone https://github.com/matiasts4/Katan.git
   cd Katan
   ```
2. **Freeze Seam Contracts**: Both developers review Section 2 below (`src/game/types.ts`, `src/lib/solana.ts`, `POST /api/bot-voice`, and Supabase `room:<code_6>` events) before creating feature branches.
3. **Separate Devnet Wallets & Early Faucet Claims**:
   - Create dedicated **Devnet Phantom accounts** (`Settings -> Developer Settings -> Testnet Mode -> Solana Devnet`); never use personal Mainnet wallets.
   - Claim Devnet SOL early at `faucet.solana.com` (logged in with GitHub): **5 SOL** for Dev A's Solana Playground wallet + **1 SOL** per teammate Phantom account.
4. **Collect Sponsor Keys**: `ELEVENLABS_API_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
5. **Scaffold Base Next.js Skeleton on `main` (Dev A, optional quick step before branching)**:
   - Run `npx create-next-app@latest` (App Router, TypeScript, Tailwind), install `@coral-xyz/anchor@0.29.0` (pinned **exact**, no `^`), `@solana/web3.js`, `@solana/wallet-adapter-react`, `@solana/wallet-adapter-wallets`, `bn.js`, `vitest`, `@supabase/supabase-js`, and push base `package.json` to `main` so both branches start with identical dependencies.

---

## Phase 2 — Parallel Build (`Dev A || Dev B`, Zero Merge Conflicts)

> **Golden Parallel Rule:** Never edit files inside your teammate's directory during Phase 2. Communicate exclusively through the frozen seam contracts below, mocking your teammate's side locally until Phase 3.

### Branch & Disjoint File Ownership Matrix

| Developer | Branch | Owned Files & Directories | Phase 2 Deliverables |
| --- | --- | --- | --- |
| **Dev A (You) — Solana Contract & Board UI** | `feat/katan-solana-ui` | `programs/katan/src/lib.rs`, `src/idl/katan.json`, `src/lib/solana.ts`, `src/components/lobby/*`, `src/components/board/*`, `src/components/modals/*`, `src/app/layout.tsx` | **2A:** Write `lib.rs`, deploy `MatchEscrow` (285B) + `TradeOffer` (126B) on `beta.solpg.io`, export `idl.json`, build `src/lib/solana.ts` (`Anchor 0.29.0` + `new BN`), Lobby, SVG `HexBoard.tsx`, Resource Dock.<br>**2B:** Build Trade Modal (with `"Sellar Trueque en Solana"`), Dev Cards & Robber UI overlays, Victory Settlement modal (`finish_match`), mobile zoom/pan, and mode switcher (`7 Hex` vs `19 Hex`). |
| **Dev B (Teammate) — Hex Engine, AI Bot, Voice & Realtime** | `feat/katan-engine-voice` | `src/game/types.ts`, `src/game/coordinates.ts`, `src/game/rules.ts`, `src/game/expansion.ts`, `src/game/hash.ts`, `src/game/bot.ts`, `src/game/__tests__/*`, `src/app/api/bot-voice/route.ts`, `src/app/api/rooms/route.ts`, `src/lib/supabase.ts` | **2A:** Build axial `(q, r)` generator (`7-Hex` & `19-Hex`), setup snake draft, production, settlement/road/city rules, 4:1 bank trade, `final_board_hash`, `vitest` unit suite, AI bot + ElevenLabs `POST /api/bot-voice`.<br>**2B:** Add Robber (roll 7), Coastal Ports (`3:1`/`2:1`), Dev Cards deck, DFS `Longest Road`, `Largest Army`, and Supabase Realtime `room:<code_6>` + leaderboard CRUD. |

### Frozen Seam Contracts (Do Not Break Without Joint Agreement)

1. **Pure Game Engine (`src/game/types.ts` -> consumed by `Dev A` UI)**:
   ```ts
   export type GameMode = "quick" | "classic"; // 7-Hex (5 VP) | 19-Hex (10 VP)
   export type Resource = "wood" | "brick" | "wheat" | "sheep" | "ore";

   export function createInitialState(mode: GameMode, players: PlayerConfig[]): GameState;
   export function applyAction(state: GameState, action: GameAction): GameState;
   export function getValidPlacements(state: GameState, playerId: string): {
     vertices: string[];
     edges: string[];
   };
   export function computeBoardHash(state: GameState): Promise<Uint8Array>; // 32 bytes for finish_match
   ```
2. **Solana Anchor Client (`src/lib/solana.ts` -> invoked at `Phase 3` seam)**:
   ```ts
   export async function createMatch(params: {
     mode: 0 | 1; maxPlayers: number; stakeLamports: number;
   }): Promise<{ matchPda: string; signature: string; explorerUrl: string }>;

   export async function joinMatch(matchPda: string): Promise<{ signature: string }>;

   export async function createTrade(params: {
     matchPda: string; giveResource: number; giveAmount: number; wantResource: number; wantAmount: number;
   }): Promise<{ tradePda: string; signature: string }>;

   export async function acceptTrade(matchPda: string, tradePda: string): Promise<{ signature: string }>;

   export async function finishMatch(params: {
     matchPda: string; winnerPubkey: string; finalBoardHash: number[];
   }): Promise<{ signature: string; explorerUrl: string }>;
   ```
3. **ElevenLabs Voice Bot (`POST /api/bot-voice` -> called on bot turn or trade check)**:
   - Request: `{ gameState, eventType: "turn" | "trade_proposal" | "robber" | "victory", proposedTrade? }`
   - Response: `{ audioBase64: string | null, mimeType: "audio/mpeg", transcript: string, botAction: GameAction | null }`
4. **Supabase Realtime (`room:<code_6>`)**:
   - Broadcast event envelope: `{ type: "GAME_ACTION", actorWallet: string, action: GameAction, txSignature?: string }`.

### Phase 2 Internal Milestones
- **Milestone 2A — Core Playable Slice**:
  - `Dev A` has `MatchEscrow` + `TradeOffer` deployed on Devnet via `beta.solpg.io` and renders the interactive 7-Hex SVG board with a mock `GameState`.
  - `Dev B` passes all Core `vitest` unit tests (7-Hex & 19-Hex coordinates, builds, production, 5 VP win) and returns real ElevenLabs audio from `POST /api/bot-voice`.
- **Milestone 2B — Full Strategy + Multiplayer**:
  - `Dev A` completes 19-Hex SVG rendering, Robber modal, Trade Seal modal, and Victory Settlement modal.
  - `Dev B` completes Robber/Ports/Dev Cards/Longest Road tests and Supabase Realtime `room:<code_6>` broadcast sync.

### Optional Non-Coding Support Track (Additional Teammates, Zero Code Conflicts)
If teammates 3–4 support outside `Dev A` and `Dev B`'s branches:
- Draw the **Excalidraw** architecture diagram (`docs/architecture-diagram.png`), original **logo**, and **banner**.
- Draft exact **Partner Track -> File Path** mappings, run incognito Devnet QA scripts, and produce the **`<= 2:45`** live demo video.

---

## Phase 3 — Merge, Seam Integration, Live E2E & Submission (Together on `main`)

1. **Deterministic Merge Order** (keeps conflicts isolated to `src/app/page.tsx`):
   ```bash
   # Step 3.1: Merge Dev B first (engine, tests, bot, voice, realtime)
   git checkout main
   git pull origin main
   git merge --no-ff feat/katan-engine-voice
   npm test && npm run build

   # Step 3.2: Bring main into Dev A, wire src/app/page.tsx seam, verify, then merge
   git checkout feat/katan-solana-ui
   git merge main
   # Connect src/app/page.tsx -> Dev B's engine/APIs + Dev A's SVG board/Solana client
   npm test && npm run build
   git checkout main
   git merge --no-ff feat/katan-solana-ui
   git push origin main
   ```
2. **Vercel Deploy & Live Incognito Devnet E2E Check**:
   - Connect `main` on Vercel (`hobby` free tier), add `.env` variables, and verify both flows in an **incognito browser** with Phantom on Devnet:
     1. **Solo `1vBot` Quick Mode (5 VP)**: Create match (`0.05 SOL`) -> play turns -> hear ElevenLabs AI rival propose trade -> seal `TradeOffer` on Solana -> reach 5 VP -> `finish_match` transfers pot to winner on Solana Explorer (`?cluster=devnet`).
     2. **Multiplayer 2-Player Room**: Create room -> join via 6-char code + `join_match` -> sync turns via Supabase Realtime -> settle pot.
3. **Final Security & Dev3pack Submission Gate**:
   - Verify `git ls-files` has zero `.env*`, zero `*keypair*.json` / `*wallet*.json`, and zero `metodo-hackathon-chiledao/` files.
   - Update `README.md` with Live Vercel URL, Devnet Program ID, Excalidraw architecture image, exact partner file paths, and prior-work disclosure.
   - Upload `<= 2:45` live demo video, attach logo/banner/screenshots, and submit the 5-step Dev3pack form before deadline.
