import { describe, expect, it } from "vitest";
import { BUILD_LIMITS, PlayerState, createEmptyHand } from "@/game/types";
import { countBuildableOptions, evaluateBuildOptions } from "../buildAvailability";

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    id: "p1",
    name: "Colono",
    color: "#C82828",
    isBot: false,
    resources: createEmptyHand(),
    devCards: [],
    knightsPlayed: 0,
    victoryPoints: 2,
    totalVictoryPoints: 2,
    settlementsBuilt: 2,
    citiesBuilt: 0,
    roadsBuilt: 2,
    longestRoadLength: 2,
    ...overrides,
  };
}

describe("buildAvailability", () => {
  it("blocks all options with rival_turn when it is not the human player turn", () => {
    const statuses = evaluateBuildOptions({
      player: makePlayer({
        resources: { wood: 3, brick: 3, wheat: 3, sheep: 3, ore: 3 },
      }),
      isHumanTurn: false,
      canMainAct: false,
      turnPhase: "main",
      devDeckCount: 12,
      validRoadSpots: 4,
      validSettlementSpots: 3,
      validCitySpots: 2,
    });

    expect(countBuildableOptions(statuses)).toBe(0);
    expect(statuses.road.reason).toBe("rival_turn");
    expect(statuses.settlement.reason).toBe("rival_turn");
    expect(statuses.city.reason).toBe("rival_turn");
    expect(statuses.dev_card.reason).toBe("rival_turn");
  });

  it("blocks options with roll_first (Tira dados) before rolling dice", () => {
    const statuses = evaluateBuildOptions({
      player: makePlayer({
        resources: { wood: 2, brick: 2, wheat: 2, sheep: 2, ore: 3 },
      }),
      isHumanTurn: true,
      canMainAct: false,
      turnPhase: "roll",
      devDeckCount: 12,
      validRoadSpots: 3,
      validSettlementSpots: 2,
      validCitySpots: 2,
    });

    expect(countBuildableOptions(statuses)).toBe(0);
    expect(statuses.road.reason).toBe("roll_first");
    expect(statuses.road.reasonLabel).toBe("Tira dados");
  });

  it("marks settlement and city unavailable when no legal board spots exist despite full resources", () => {
    const statuses = evaluateBuildOptions({
      player: makePlayer({
        resources: { wood: 3, brick: 3, wheat: 3, sheep: 3, ore: 3 },
      }),
      isHumanTurn: true,
      canMainAct: true,
      turnPhase: "main",
      devDeckCount: 10,
      validRoadSpots: 4,
      validSettlementSpots: 0,
      validCitySpots: 0,
    });

    expect(statuses.road.canBuild).toBe(true);
    expect(statuses.dev_card.canBuild).toBe(true);
    expect(statuses.settlement.canBuild).toBe(false);
    expect(statuses.settlement.reason).toBe("no_valid_spot");
    expect(statuses.settlement.reasonLabel).toBe("Sin espacio");
    expect(statuses.city.canBuild).toBe(false);
    expect(statuses.city.reason).toBe("no_valid_spot");
    expect(statuses.city.reasonLabel).toBe("Sin poblado");
    expect(countBuildableOptions(statuses)).toBe(2);
  });

  it("blocks depleted piece stock or empty dev card deck with no_stock", () => {
    const statuses = evaluateBuildOptions({
      player: makePlayer({
        roadsBuilt: BUILD_LIMITS.road,
        resources: { wood: 2, brick: 2, wheat: 2, sheep: 2, ore: 3 },
      }),
      isHumanTurn: true,
      canMainAct: true,
      turnPhase: "main",
      devDeckCount: 0,
      validRoadSpots: 3,
      validSettlementSpots: 2,
      validCitySpots: 2,
    });

    expect(statuses.road.canBuild).toBe(false);
    expect(statuses.road.reason).toBe("no_stock");
    expect(statuses.dev_card.canBuild).toBe(false);
    expect(statuses.dev_card.reason).toBe("no_stock");
    expect(statuses.settlement.canBuild).toBe(true);
    expect(statuses.city.canBuild).toBe(true);
  });

  it("lights up only options covered by current resources", () => {
    const statuses = evaluateBuildOptions({
      player: makePlayer({
        resources: { wood: 1, brick: 1, wheat: 0, sheep: 0, ore: 0 },
      }),
      isHumanTurn: true,
      canMainAct: true,
      turnPhase: "main",
      devDeckCount: 10,
      validRoadSpots: 3,
      validSettlementSpots: 2,
      validCitySpots: 2,
    });

    expect(countBuildableOptions(statuses)).toBe(1);
    expect(statuses.road.canBuild).toBe(true);
    expect(statuses.settlement.reason).toBe("missing_resources");
    expect(statuses.city.reason).toBe("missing_resources");
    expect(statuses.dev_card.reason).toBe("missing_resources");
  });
});
