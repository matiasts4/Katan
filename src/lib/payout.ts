import type { GameState } from "@/game/types";

/**
 * Who receives the pot when the host calls `finish_match` (security audit V-01).
 *
 * The program only pays wallets that joined the escrow, so a bot can never be
 * paid. Falling back to the signer used to send the whole pot to the host
 * whenever the winner had no wallet; now that case is blocked explicitly.
 */
export type PayoutDecision =
  | { kind: "winner"; wallet: string }
  | { kind: "refund"; wallet: string }
  | { kind: "blocked"; reason: string };

export function resolvePayoutRecipient(
  state: Pick<GameState, "players" | "winnerId">,
  signerWallet: string | null,
): PayoutDecision {
  const winner = state.players.find((p) => p.id === state.winnerId);
  if (!winner) {
    return { kind: "blocked", reason: "La partida todavía no tiene ganador." };
  }

  if (!winner.isBot) {
    const wallet = winner.walletAddress?.trim();
    return wallet
      ? { kind: "winner", wallet }
      : {
          kind: "blocked",
          reason:
            "El ganador no tiene una wallet asociada; no se puede liquidar el pozo.",
        };
  }

  // A bot won. In a solo match the escrow only holds the human's stake, so the
  // only valid recipient is that human: settle as a refund, never as a win.
  const humans = state.players.filter((p) => !p.isBot);
  if (humans.length !== 1) {
    return {
      kind: "blocked",
      reason:
        "Ganó el bot en una partida con varios jugadores; el contrato no permite pagarle a un bot.",
    };
  }

  const humanWallet = humans[0].walletAddress?.trim();
  if (!signerWallet || (humanWallet && humanWallet !== signerWallet)) {
    return {
      kind: "blocked",
      reason: "Conecta la wallet del jugador que apostó para recuperar la apuesta.",
    };
  }
  return { kind: "refund", wallet: signerWallet };
}
