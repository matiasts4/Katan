<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="public/brand/katan-lockup-light.svg" />
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/katan-lockup-dark.svg" />
    <img src="public/brand/katan-lockup-dark.svg" alt="Katan — Hex Strategy on Solana" width="420" />
  </picture>
</p>

# Katan

A hexagonal resource-strategy game on Solana Devnet with trustless SOL match escrow, on-chain trade seals, automatic winner payout, an ElevenLabs voice-negotiating AI rival, and Supabase Realtime multiplayer.

---

## Planning Documentation

| Document | Purpose |
| --- | --- |
| [odd/tasks/katan.md](odd/tasks/katan.md) | ODD feature specifications (`S1`–`S8`), layered tasks (`T1`–`T10`), 3-phase execution matrix, and decision log |
| [docs/architecture-and-playbook.md](docs/architecture-and-playbook.md) | Hexagonal architecture, Anchor smart contract spec (`285B` / `126B` PDAs), coordinate model, voice/realtime contracts, and UI wireframes |
| [docs/parallel-3-phase-plan.md](docs/parallel-3-phase-plan.md) | 3-phase parallel workflow (`Dev A \|\| Dev B`), disjoint file ownership, frozen TypeScript/API seams, and merge order |
| [public/brand/README.md](public/brand/README.md) | Modular SVG brand kit, layer map, CSS tokens, and composable React component (`KatanLogo.tsx`) |

---

## 3-Phase Parallel Workflow

1. **Phase 1 — Planning Push & Contract Freeze (`Dev A`):** Clean initial baseline on `main` (`README.md`, `.gitignore`, `odd/`, `docs/`) so both developers lock interfaces and Devnet wallets before branching.
2. **Phase 2 — Parallel Build (`Dev A || Dev B`):**
   - **Dev A (`feat/katan-solana-ui`):** `programs/katan/src/lib.rs` on Solana Playground (`beta.solpg.io`), `src/idl/katan.json`, `src/lib/solana.ts` (`@coral-xyz/anchor: "0.29.0"` + `new BN`), Lobby, interactive SVG Hex Board, and Trade/Victory modals.
   - **Dev B (`feat/katan-engine-voice`):** Pure axial `(q, r)` game engine (`src/game/`) + `vitest` suite, tactical AI rival, ElevenLabs `/api/bot-voice`, and Supabase Realtime (`room:<code_6>`).
3. **Phase 3 — Integration, Live E2E & Submission:** Merge `Dev B -> main`, wire thin `src/app/page.tsx` seam & merge `Dev A -> main`, deploy to Vercel, test Devnet E2E in incognito, finalize diagram/README, and submit `< 3:00` video on Dev3pack.

---

## Deployment & Submission Links (Populated in Phase 2–3)

| Artifact | Value / Link |
| --- | --- |
| **Live Web App (Vercel)** | `TBD (Phase 3)` |
| **Solana Devnet Program ID** | `TBD (Phase 2 — beta.solpg.io)` |
| **Solana Explorer (Devnet)** | `TBD` |
| **Architecture Diagram (Excalidraw)** | `TBD (Phase 3)` |
| **Demo Video (< 3 min)** | `TBD (Phase 3)` |
