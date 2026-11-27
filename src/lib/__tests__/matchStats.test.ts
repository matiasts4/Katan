import { describe, expect, it } from "vitest";
import { createInitialState } from "@/game/rules";
import { MoveLogEntry } from "@/game/types";
import {
  computeDiceHistogram,
  computeHexHarvestBadges,
  computePlayerStandings,
} from "../matchStats";

describe("matchStats", () => {
  it("computes dice histogram bins 2..12 with expected probabilities and 7s summary", () => {
    const empty = computeDiceHistogram([]);
    expect(empty.totalRolls).toBe(0);
    expect(empty.bins).toHaveLength(11);
    expect(empty.sevensCount).toBe(0);
    expect(empty.mostRolledTotal).toBeNull();

    const log: MoveLogEntry[] = [
      { seq: 1, turnNumber: 1, playerId: "p1", type: "ROLL_DICE", summary: "", payload: { dice: [3, 4], total: 7 } },
      { seq: 2, turnNumber: 2, playerId: "bot-1", type: "ROLL_DICE", summary: "", payload: { dice: [4, 3], total: 7 } },
      { seq: 3, turnNumber: 3, playerId: "p1", type: "ROLL_DICE", summary: "", payload: { dice: [3, 3], total: 6 } },
      { seq: 4, turnNumber: 3, playerId: "p1", type: "BUILD_ROAD", summary: "", payload: {} },
      { seq: 5, turnNumber: 4, playerId: "bot-1", type: "ROLL_DICE", summary: "", payload: { dice: [1, 1], total: 2 } },
    ];

    const hist = computeDiceHistogram(log);
    expect(hist.totalRolls).toBe(4);
    expect(hist.sevensCount).toBe(2);
    expect(hist.mostRolledTotal).toBe(7);

    const bin7 = hist.bins.find((b) => b.total === 7)!;
    expect(bin7.count).toBe(2);
    expect(bin7.expected).toBeCloseTo((4 * 6) / 36, 2);

    const bin2 = hist.bins.find((b) => b.total === 2)!;
    expect(bin2.count).toBe(1);
    expect(bin2.expected).toBeCloseTo((4 * 1) / 36, 2);
  });

  it("ranks player standings with itemized victory point breakdowns", () => {
    const base = createInitialState("classic", [
      { id: "p1", name: "Tú", color: "#C82828", isBot: false },
      { id: "bot-1", name: "Rival IA", color: "#1E56B0", isBot: true },
    ]);

    base.longestRoadHolderId = "p1";
    base.largestArmyHolderId = "bot-1";
    base.players[0] = {
      ...base.players[0],
      settlementsBuilt: 2,
      citiesBuilt: 1,
      victoryPoints: 6,
      totalVictoryPoints: 7,
      devCards: [{ id: "vp1", type: "victory_point", boughtTurn: 1, played: false }],
    };
    base.players[1] = {
      ...base.players[1],
      settlementsBuilt: 3,
      citiesBuilt: 2,
      victoryPoints: 9,
      totalVictoryPoints: 9,
    };

    const standings = computePlayerStandings(base);
    expect(standings.map((s) => s.playerId)).toEqual(["bot-1", "p1"]);
    expect(standings[0]).toMatchObject({
      settlementsVp: 3,
      citiesVp: 4,
      largestArmyVp: 2,
      longestRoadVp: 0,
      vpCardsCount: 0,
      totalVp: 9,
    });
    expect(standings[1]).toMatchObject({
      settlementsVp: 2,
      citiesVp: 2,
      longestRoadVp: 2,
      largestArmyVp: 0,
      vpCardsCount: 1,
      totalVp: 7,
    });
  });

  it("computes per-hex harvest badges for matching rolled numbers excluding the robber hex", () => {
    const state = createInitialState("quick", [
      { id: "p1", name: "Tú", color: "#C82828", isBot: false },
      { id: "bot-1", name: "Rival IA", color: "#1E56B0", isBot: true },
    ]);

    const numberedHex = Object.values(state.board.hexes).find(
      (h) => h.numberToken !== null && h.id !== state.board.robberHexId
    )!;
    const roll = numberedHex.numberToken!;
    const v1 = numberedHex.vertexIds[0];
    const v2 = numberedHex.vertexIds[2];
    state.board.vertices[v1].building = { type: "settlement", playerId: "p1" };
    state.board.vertices[v2].building = { type: "city", playerId: "bot-1" };
    state.lastDice = [Math.min(6, Math.max(1, roll - 1)), roll - Math.min(6, Math.max(1, roll - 1))];

    const harvest = computeHexHarvestBadges(state);
    expect(harvest[numberedHex.id]).toBeDefined();
    expect(harvest[numberedHex.id]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ playerId: "p1", amount: 1 }),
        expect.objectContaining({ playerId: "bot-1", amount: 2 }),
      ])
    );

    // Moving robber onto the hex suppresses production badges on that hex
    state.board.robberHexId = numberedHex.id;
    const robbedHarvest = computeHexHarvestBadges(state);
    expect(robbedHarvest[numberedHex.id]).toBeUndefined();
  });
});
