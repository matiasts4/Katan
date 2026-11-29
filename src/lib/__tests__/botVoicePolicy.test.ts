import { describe, expect, it } from "vitest";
import { shouldSpeakBotAction } from "@/lib/botVoicePolicy";

describe("shouldSpeakBotAction (S9)", () => {
  it("speaks for highlighted moves and the end of the match", () => {
    for (const type of [
      "MOVE_ROBBER",
      "STEAL_RESOURCE",
      "BUILD_CITY",
      "BUILD_SETTLEMENT",
      "BUY_DEV_CARD",
      "PLAY_DEV_CARD",
      "PROPOSE_TRADE",
    ]) {
      expect(shouldSpeakBotAction(type, "playing")).toBe(true);
    }
    expect(shouldSpeakBotAction("END_TURN", "finished")).toBe(true);
  });

  it("stays silent for routine moves so the ElevenLabs budget lasts the demo", () => {
    for (const type of ["ROLL_DICE", "END_TURN", "BUILD_ROAD", "DISCARD", "BANK_TRADE"]) {
      expect(shouldSpeakBotAction(type, "playing")).toBe(false);
    }
  });
});
