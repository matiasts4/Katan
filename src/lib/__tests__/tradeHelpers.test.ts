import { describe, expect, it } from "vitest";
import { createEmptyHand } from "@/game/types";
import {
  evaluateOfferBalance,
  getOneCardAwayNeeds,
  pickDefaultTradePair,
} from "../tradeHelpers";

const BASE_RATES = {
  wood: 4 as const,
  brick: 4 as const,
  wheat: 4 as const,
  sheep: 4 as const,
  ore: 4 as const,
};

describe("tradeHelpers", () => {
  it("picks a bank-ready give resource and zero-count want resource without self-collision", () => {
    const hand = {
      ...createEmptyHand(),
      wheat: 4,
      wood: 1,
    };

    const pair = pickDefaultTradePair(hand, BASE_RATES);
    expect(pair.give).toBe("wheat");
    expect(pair.want).toBe("brick");
    expect(pair.give).not.toBe(pair.want);
  });

  it("picks distinct fallback resources even when holding an empty hand", () => {
    const pair = pickDefaultTradePair(createEmptyHand(), BASE_RATES);
    expect(pair.give).not.toBe(pair.want);
  });

  it("detects builds unlocked by exactly one missing resource card", () => {
    const hand = {
      ...createEmptyHand(),
      brick: 1,
      wheat: 2,
      ore: 2,
    };

    const needs = getOneCardAwayNeeds(hand);
    expect(needs).toContainEqual({
      buildKind: "road",
      buildLabel: "Camino",
      missingResource: "wood",
    });
    expect(needs).toContainEqual({
      buildKind: "city",
      buildLabel: "Ciudad",
      missingResource: "ore",
    });
    expect(needs.some((n) => n.buildKind === "settlement")).toBe(false);

    // Full road resources should NOT appear as 1-card-away
    const readyRoadHand = { ...createEmptyHand(), wood: 1, brick: 1 };
    expect(
      getOneCardAwayNeeds(readyRoadHand).some((n) => n.buildKind === "road")
    ).toBe(false);
  });

  it("classifies generous, fair, and demanding P2P offers", () => {
    expect(evaluateOfferBalance(2, 1).tone).toBe("generous");
    expect(evaluateOfferBalance(1, 1).tone).toBe("fair");
    expect(evaluateOfferBalance(1, 2).tone).toBe("demanding");
  });
});
