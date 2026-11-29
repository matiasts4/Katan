import type { GamePhase } from "@/game/types";

/**
 * Bot moves worth an ElevenLabs line (review N-16). Routine moves keep the
 * written quote only: requesting voice on every action could exhaust the
 * per-client rate limit mid-demo and switch to the browser voice.
 */
const HIGHLIGHTED_ACTIONS = new Set([
  "MOVE_ROBBER",
  "STEAL_RESOURCE",
  "BUILD_CITY",
  "BUILD_SETTLEMENT",
  "BUY_DEV_CARD",
  "PLAY_DEV_CARD",
  "PROPOSE_TRADE",
]);

export function shouldSpeakBotAction(
  actionType: string,
  nextPhase: GamePhase,
): boolean {
  return nextPhase === "finished" || HIGHLIGHTED_ACTIONS.has(actionType);
}
