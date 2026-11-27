import { describe, expect, it } from "vitest";
import {
  computePlayerLongestRoad,
  recalculateBonuses,
} from "../expansion";
import { applyAction, createInitialState, getValidPlacements } from "../rules";
import {
  ALL_RESOURCES,
  BUILD_LIMITS,
  GameRuleError,
  type DevCardType,
  type GameState,
  type PlayerConfig,
  type ResourceHand,
} from "../types";

function makePlayers(count: number): PlayerConfig[] {
  const colors = ["#ef4444", "#3b82f6", "#22c55e", "#eab308"];
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Jugador ${i + 1}`,
    color: colors[i % colors.length],
  }));
}

function makeHand(overrides: Partial<ResourceHand> = {}): ResourceHand {
  return {
    wood: overrides.wood ?? 0,
    brick: overrides.brick ?? 0,
    wheat: overrides.wheat ?? 0,
    sheep: overrides.sheep ?? 0,
    ore: overrides.ore ?? 0,
  };
}

function expectRuleError(fn: () => unknown, expectedCode: string): GameRuleError {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(GameRuleError);
    expect((err as GameRuleError).code).toBe(expectedCode);
    return err as GameRuleError;
  }
  throw new Error(`Expected GameRuleError("${expectedCode}") but no error was thrown.`);
}

function setupPlayingState(
  mode: "quick" | "classic" = "classic",
  playerCount = 3,
  seed = 42,
): GameState {
  let state = createInitialState(mode, makePlayers(playerCount), { seed });
  while (state.phase === "setup") {
    const active = state.players[state.currentPlayerIndex];
    const placements = getValidPlacements(state, active.id);
    if (state.setupStep?.expecting === "settlement") {
      state = applyAction(state, {
        type: "BUILD_SETTLEMENT",
        playerId: active.id,
        vertexId: placements.vertices[0],
      });
    } else {
      state = applyAction(state, {
        type: "BUILD_ROAD",
        playerId: active.id,
        edgeId: placements.edges[0],
      });
    }
  }
  return state;
}

function setPlayerResources(
  state: GameState,
  playerId: string,
  hand: Partial<ResourceHand>,
): GameState {
  return {
    ...state,
    players: state.players.map((p) =>
      p.id === playerId ? { ...p, resources: makeHand(hand) } : p,
    ),
  };
}

function clearBoardPieces(state: GameState): GameState {
  const next: GameState = structuredClone(state);
  for (const v of Object.values(next.board.vertices)) {
    v.building = null;
  }
  for (const e of Object.values(next.board.edges)) {
    e.roadOwnerId = null;
  }
  next.players = next.players.map((p) => ({
    ...p,
    settlementsBuilt: 0,
    citiesBuilt: 0,
    roadsBuilt: 0,
    knightsPlayed: 0,
    victoryPoints: 0,
    totalVictoryPoints: 0,
    longestRoadLength: 0,
  }));
  next.longestRoadHolderId = null;
  next.longestRoadLength = 0;
  next.largestArmyHolderId = null;
  next.largestArmyCount = 0;
  return next;
}

function findEdgeBetween(state: GameState, vA: string, vB: string): string {
  const edge = Object.values(state.board.edges).find(
    (e) =>
      (e.vertexIds[0] === vA && e.vertexIds[1] === vB) ||
      (e.vertexIds[0] === vB && e.vertexIds[1] === vA),
  );
  if (!edge) {
    throw new Error(`Missing edge between ${vA} and ${vB}`);
  }
  return edge.id;
}

/**
 * Finds a simple vertex chain of length `vertexCount` (thus `vertexCount - 1` edges)
 * starting on the classic board without repeating any vertex.
 */
function findSimpleVertexChain(
  state: GameState,
  vertexCount: number,
  forbiddenVertices: ReadonlySet<string> = new Set(),
): string[] {
  const visited = new Set<string>(forbiddenVertices);

  function dfs(current: string, path: string[]): string[] | null {
    if (path.length === vertexCount) {
      return path;
    }
    for (const nextId of state.board.vertices[current].adjacentVertexIds) {
      if (visited.has(nextId)) continue;
      visited.add(nextId);
      const found = dfs(nextId, [...path, nextId]);
      if (found) return found;
      visited.delete(nextId);
    }
    return null;
  }

  for (const startId of Object.keys(state.board.vertices).sort()) {
    if (visited.has(startId)) continue;
    visited.add(startId);
    const found = dfs(startId, [startId]);
    if (found) return found;
    visited.delete(startId);
  }
  throw new Error(`Could not find simple vertex chain of length ${vertexCount}`);
}

describe("expansion rules", () => {
  describe("roll 7 robber & discard flow", () => {
    it("skips discard phase when all players hold <= 7 cards", () => {
      let state = setupPlayingState("classic", 3);
      state = setPlayerResources(state, "p1", { wood: 4, brick: 3 }); // 7 cards
      state = setPlayerResources(state, "p2", { sheep: 2, ore: 2 }); // 4 cards
      state = setPlayerResources(state, "p3", {}); // 0 cards

      const rolled = applyAction(state, {
        type: "ROLL_DICE",
        playerId: "p1",
        dice: [3, 4],
      });

      expect(rolled.subPhase).toBe("move_robber");
      expect(rolled.pendingDiscards).toEqual({});
    });

    it("queues discards of floor(total / 2) for players with > 7 cards and transitions to move_robber", () => {
      let state = setupPlayingState("classic", 3);
      state = setPlayerResources(state, "p1", { wood: 5, brick: 3 }); // 8 -> discard 4
      state = setPlayerResources(state, "p2", { wheat: 4, ore: 3 }); // 7 -> no discard
      state = setPlayerResources(state, "p3", { sheep: 6, wood: 3 }); // 9 -> discard 4

      const rolled = applyAction(state, {
        type: "ROLL_DICE",
        playerId: "p1",
        dice: [2, 5],
      });

      expect(rolled.subPhase).toBe("discard");
      expect(rolled.pendingDiscards).toEqual({ p1: 4, p3: 4 });

      // Cannot move robber or end turn while discards are pending
      const nonRobberHex = Object.keys(rolled.board.hexes).find(
        (id) => id !== rolled.board.robberHexId,
      )!;
      expectRuleError(
        () =>
          applyAction(rolled, {
            type: "MOVE_ROBBER",
            playerId: "p1",
            hexId: nonRobberHex,
          }),
        "INVALID_SUBPHASE",
      );

      // Player with <= 7 cards cannot discard
      expectRuleError(
        () =>
          applyAction(rolled, {
            type: "DISCARD_RESOURCES",
            playerId: "p2",
            resources: { wheat: 1 },
          }),
        "NO_DISCARD_PENDING",
      );

      // Validation errors on discard payload
      expectRuleError(
        () =>
          applyAction(rolled, {
            type: "DISCARD_RESOURCES",
            playerId: "p1",
            resources: { wood: 3 },
          }),
        "INVALID_DISCARD_TOTAL",
      );
      expectRuleError(
        () =>
          applyAction(rolled, {
            type: "DISCARD_RESOURCES",
            playerId: "p1",
            resources: { wood: 2, ore: 2 },
          }),
        "INSUFFICIENT_RESOURCES",
      );
      expectRuleError(
        () =>
          applyAction(rolled, {
            type: "DISCARD_RESOURCES",
            playerId: "p1",
            resources: { wood: -1, brick: 5 },
          }),
        "INVALID_DISCARD_AMOUNT",
      );
      expectRuleError(
        () =>
          applyAction(rolled, {
            type: "DISCARD_RESOURCES",
            playerId: "p1",
            resources: { gold: 4 } as unknown as Partial<ResourceHand>,
          }),
        "INVALID_RESOURCE",
      );

      // P3 (not turn owner!) discards first -> stays in "discard"
      const afterP3 = applyAction(rolled, {
        type: "DISCARD_RESOURCES",
        playerId: "p3",
        resources: { sheep: 3, wood: 1 },
      });
      expect(afterP3.subPhase).toBe("discard");
      expect(afterP3.pendingDiscards).toEqual({ p1: 4 });
      expect(afterP3.players[2].resources).toEqual(
        makeHand({ sheep: 3, wood: 2 }),
      );

      // P1 completes final discard -> transitions to "move_robber"
      const afterP1 = applyAction(afterP3, {
        type: "DISCARD_RESOURCES",
        playerId: "p1",
        resources: { wood: 3, brick: 1 },
      });
      expect(afterP1.subPhase).toBe("move_robber");
      expect(afterP1.pendingDiscards).toEqual({});
      expect(afterP1.players[0].resources).toEqual(
        makeHand({ wood: 2, brick: 2 }),
      );
    });
  });

  describe("MOVE_ROBBER & STEAL_RESOURCE", () => {
    it("prevents staying on the same hex and handles 0 victims cleanly", () => {
      let state = clearBoardPieces(setupPlayingState("classic", 3));
      state = setPlayerResources(state, "p1", {});
      state = setPlayerResources(state, "p2", {});
      state = setPlayerResources(state, "p3", {});
      state = applyAction(state, {
        type: "ROLL_DICE",
        playerId: "p1",
        dice: [3, 4],
      });
      expect(state.subPhase).toBe("move_robber");

      expectRuleError(
        () =>
          applyAction(state, {
            type: "MOVE_ROBBER",
            playerId: "p1",
            hexId: state.board.robberHexId,
          }),
        "SAME_ROBBER_HEX",
      );
      expectRuleError(
        () =>
          applyAction(state, {
            type: "MOVE_ROBBER",
            playerId: "p1",
            hexId: "h:99:99",
          }),
        "INVALID_HEX",
      );

      const targetHex = Object.keys(state.board.hexes).find(
        (id) => id !== state.board.robberHexId,
      )!;
      // Place P2 settlement on targetHex with 0 cards -> still 0 eligible victims!
      const vP2 = state.board.hexes[targetHex].vertexIds[0];
      state.board.vertices[vP2].building = { type: "settlement", playerId: "p2" };

      const moved = applyAction(state, {
        type: "MOVE_ROBBER",
        playerId: "p1",
        hexId: targetHex,
      });
      expect(moved.board.robberHexId).toBe(targetHex);
      expect(moved.subPhase).toBe("none");
      expect(moved.stealCandidates).toEqual([]);
    });

    it("supports both inline victimId steal and 2-step MOVE_ROBBER -> STEAL_RESOURCE", () => {
      let state = clearBoardPieces(setupPlayingState("classic", 3));
      const targetHexId = Object.keys(state.board.hexes).find(
        (id) => id !== state.board.robberHexId,
      )!;
      const targetHex = state.board.hexes[targetHexId];
      // Place P1, P2, and P3 settlements on targetHex; give cards to P2 and P3
      state.board.vertices[targetHex.vertexIds[0]].building = {
        type: "settlement",
        playerId: "p1",
      };
      state.board.vertices[targetHex.vertexIds[2]].building = {
        type: "settlement",
        playerId: "p2",
      };
      state.board.vertices[targetHex.vertexIds[4]].building = {
        type: "settlement",
        playerId: "p3",
      };

      state = setPlayerResources(state, "p1", { wood: 1 });
      state = setPlayerResources(state, "p2", { ore: 2 });
      state = setPlayerResources(state, "p3", { wheat: 3 });

      const rolled = applyAction(state, {
        type: "ROLL_DICE",
        playerId: "p1",
        dice: [4, 3],
      });

      // 1) Inline steal (with explicit victimId and deterministic random draw)
      expectRuleError(
        () =>
          applyAction(rolled, {
            type: "MOVE_ROBBER",
            playerId: "p1",
            hexId: targetHexId,
            victimId: "p1",
          }),
        "INVALID_STEAL_VICTIM",
      );

      const inlineStolen = applyAction(rolled, {
        type: "MOVE_ROBBER",
        playerId: "p1",
        hexId: targetHexId,
        victimId: "p2",
      });
      expect(inlineStolen.subPhase).toBe("none");
      expect(inlineStolen.stealCandidates).toEqual([]);
      expect(inlineStolen.players[0].resources).toEqual(
        makeHand({ wood: 1, ore: 1 }),
      );
      expect(inlineStolen.players[1].resources).toEqual(makeHand({ ore: 1 }));

      // 2) Two-step steal: MOVE_ROBBER -> steal_resource -> STEAL_RESOURCE
      const twoStepMove = applyAction(rolled, {
        type: "MOVE_ROBBER",
        playerId: "p1",
        hexId: targetHexId,
      });
      expect(twoStepMove.subPhase).toBe("steal_resource");
      expect(twoStepMove.stealCandidates).toEqual(["p2", "p3"]);

      expectRuleError(
        () =>
          applyAction(twoStepMove, {
            type: "STEAL_RESOURCE",
            playerId: "p1",
            victimId: "p1",
          }),
        "INVALID_STEAL_VICTIM",
      );

      const twoStepStolen = applyAction(twoStepMove, {
        type: "STEAL_RESOURCE",
        playerId: "p1",
        victimId: "p3",
        stolenResource: "wheat",
      });
      expect(twoStepStolen.subPhase).toBe("none");
      expect(twoStepStolen.stealCandidates).toEqual([]);
      expect(twoStepStolen.players[0].resources).toEqual(
        makeHand({ wood: 1, wheat: 1 }),
      );
      expect(twoStepStolen.players[2].resources).toEqual(
        makeHand({ wheat: 2 }),
      );
    });
  });

  describe("development cards & turn restrictions", () => {
    it("enforces same-turn buy-and-play restriction, max 1 dev card per turn, and empty deck", () => {
      let state = setupPlayingState("quick", 2);
      state = {
        ...state,
        devCardDeck: ["year_of_plenty", "knight"],
      };
      state = applyAction(state, {
        type: "ROLL_DICE",
        playerId: "p1",
        dice: [1, 2],
      });
      state = setPlayerResources(state, "p1", {
        wheat: 5,
        sheep: 5,
        ore: 5,
      });

      // Buy year_of_plenty on turn 1
      state = applyAction(state, { type: "BUY_DEV_CARD", playerId: "p1" });
      expect(state.players[0].devCards).toHaveLength(1);
      expect(state.players[0].devCards[0].boughtTurn).toBe(1);

      // Same-turn play rejected
      expectRuleError(
        () =>
          applyAction(state, {
            type: "PLAY_DEV_CARD",
            playerId: "p1",
            cardType: "year_of_plenty",
            resources: ["wood", "brick"],
          }),
        "CARD_BOUGHT_THIS_TURN",
      );

      // Buy knight on turn 1 too, then pass through P2's turn to turn 3 (P1's next turn)
      state = applyAction(state, { type: "BUY_DEV_CARD", playerId: "p1" });
      expectRuleError(
        () => applyAction(state, { type: "BUY_DEV_CARD", playerId: "p1" }),
        "DEV_DECK_EMPTY",
      );

      state = applyAction(state, { type: "END_TURN", playerId: "p1" });
      state = applyAction(state, {
        type: "ROLL_DICE",
        playerId: "p2",
        dice: [1, 2],
      });
      state = applyAction(state, { type: "END_TURN", playerId: "p2" });

      // Turn 3 (P1): pre-roll non-knight dev card rejected; knight pre-roll allowed
      expect(state.turnNumber).toBe(3);
      expect(state.turnPhase).toBe("roll");
      expectRuleError(
        () =>
          applyAction(state, {
            type: "PLAY_DEV_CARD",
            playerId: "p1",
            cardType: "year_of_plenty",
            resources: ["wood", "brick"],
          }),
        "INVALID_TURN_PHASE",
      );

      // Play knight pre-roll -> moves robber while staying in turnPhase "roll", then roll dice
      state = applyAction(state, {
        type: "PLAY_DEV_CARD",
        playerId: "p1",
        cardType: "knight",
      });
      expect(state.devCardPlayedThisTurn).toBe(true);
      expect(state.players[0].knightsPlayed).toBe(1);
      expect(state.subPhase).toBe("move_robber");
      expect(state.turnPhase).toBe("roll");

      const otherHex = Object.keys(state.board.hexes).find(
        (id) => id !== state.board.robberHexId,
      )!;
      state = applyAction(state, {
        type: "MOVE_ROBBER",
        playerId: "p1",
        hexId: otherHex,
      });
      expect(state.subPhase).toBe("none");
      expect(state.turnPhase).toBe("roll");

      // Roll dice and attempt second dev card in same turn -> DEV_CARD_ALREADY_PLAYED
      state = applyAction(state, {
        type: "ROLL_DICE",
        playerId: "p1",
        dice: [1, 2],
      });
      expect(state.turnPhase).toBe("main");
      expectRuleError(
        () =>
          applyAction(state, {
            type: "PLAY_DEV_CARD",
            playerId: "p1",
            cardType: "year_of_plenty",
            resources: ["wood", "brick"],
          }),
        "DEV_CARD_ALREADY_PLAYED",
      );
    });

    it("plays knight in main phase, year_of_plenty, monopoly, road_building, and handles passive victory_point", () => {
      const base = setupPlayingState("classic", 3);
      let state: GameState = {
        ...base,
        turnNumber: 4,
        turnPhase: "main",
        devCardDeck: ["victory_point", "victory_point"] as DevCardType[],
      };

      // Inject 1 earlier-turn card of each playable type for P1, plus 1 boughtTurn===4 duplicate for precedence check
      state = {
        ...state,
        players: state.players.map((p, idx) => {
          if (idx === 0) {
            return {
              ...p,
              resources: makeHand({ wheat: 2, sheep: 2, ore: 2 }),
              devCards: [
                { id: "c-knight", type: "knight", boughtTurn: 1, played: false },
                { id: "c-yop", type: "year_of_plenty", boughtTurn: 1, played: false },
                { id: "c-mono", type: "monopoly", boughtTurn: 1, played: false },
                { id: "c-rb", type: "road_building", boughtTurn: 1, played: false },
                { id: "c-vp-old", type: "victory_point", boughtTurn: 1, played: false },
              ],
            };
          }
          if (idx === 1) {
            return { ...p, resources: makeHand({ ore: 3, wood: 2 }) };
          }
          return { ...p, resources: makeHand({ ore: 4, sheep: 1 }) };
        }),
      };

      // 1) victory_point: hidden from public victoryPoints, included in totalVictoryPoints, cannot be played
      state = applyAction(state, { type: "BUY_DEV_CARD", playerId: "p1" });
      expect(state.players[0].victoryPoints).toBe(2); // only 2 setup settlements
      expect(state.players[0].totalVictoryPoints).toBe(4); // 2 settlements + 2 VP cards
      expectRuleError(
        () =>
          applyAction(state, {
            type: "PLAY_DEV_CARD",
            playerId: "p1",
            cardType: "victory_point",
          }),
        "VP_CARD_PASSIVE",
      );

      // 2) year_of_plenty: adds 2 chosen resources
      expectRuleError(
        () =>
          applyAction(state, {
            type: "PLAY_DEV_CARD",
            playerId: "p1",
            cardType: "year_of_plenty",
            resources: ["wood"] as unknown as ["wood", "wood"],
          }),
        "INVALID_YEAR_OF_PLENTY_RESOURCES",
      );
      const wheatBefore = state.players[0].resources.wheat;
      const brickBefore = state.players[0].resources.brick;
      state = applyAction(state, {
        type: "PLAY_DEV_CARD",
        playerId: "p1",
        cardType: "year_of_plenty",
        resources: ["wheat", "brick"],
      });
      expect(state.players[0].resources.wheat).toBe(wheatBefore + 1);
      expect(state.players[0].resources.brick).toBe(brickBefore + 1);

      // Reset turn flag for next card test via END_TURN cycle
      const resetForP1Main = (s: GameState): GameState => ({
        ...s,
        currentPlayerIndex: 0,
        turnNumber: s.turnNumber + 1,
        turnPhase: "main",
        subPhase: "none",
        devCardPlayedThisTurn: false,
      });

      // 3) monopoly: steals ALL ore from P2 (3) and P3 (4)
      state = resetForP1Main(state);
      const oreBefore = state.players[0].resources.ore;
      expectRuleError(
        () =>
          applyAction(state, {
            type: "PLAY_DEV_CARD",
            playerId: "p1",
            cardType: "monopoly",
            resource: "invalid" as unknown as "ore",
          }),
        "INVALID_MONOPOLY_RESOURCE",
      );
      state = applyAction(state, {
        type: "PLAY_DEV_CARD",
        playerId: "p1",
        cardType: "monopoly",
        resource: "ore",
      });
      expect(state.players[0].resources.ore).toBe(oreBefore + 7);
      expect(state.players[1].resources).toEqual(makeHand({ wood: 2 }));
      expect(state.players[2].resources).toEqual(makeHand({ sheep: 1 }));

      // 4) road_building: places 2 free roads without deducting wood/brick
      state = resetForP1Main(state);
      state = setPlayerResources(state, "p1", {});
      const roadsBefore = state.players[0].roadsBuilt;
      state = applyAction(state, {
        type: "PLAY_DEV_CARD",
        playerId: "p1",
        cardType: "road_building",
      });
      expect(state.subPhase).toBe("road_building");
      expect(state.freeRoadsRemaining).toBe(2);

      state = applyAction(state, {
        type: "BUILD_ROAD",
        playerId: "p1",
        edgeId: getValidPlacements(state, "p1").edges[0],
      });
      expect(state.subPhase).toBe("road_building");
      expect(state.freeRoadsRemaining).toBe(1);

      state = applyAction(state, {
        type: "BUILD_ROAD",
        playerId: "p1",
        edgeId: getValidPlacements(state, "p1").edges[0],
      });
      expect(state.subPhase).toBe("none");
      expect(state.freeRoadsRemaining).toBe(0);
      expect(state.players[0].roadsBuilt).toBe(roadsBefore + 2);
      expect(state.players[0].resources).toEqual(makeHand());

      // 5) knight in main phase
      state = resetForP1Main(state);
      state = applyAction(state, {
        type: "PLAY_DEV_CARD",
        playerId: "p1",
        cardType: "knight",
      });
      expect(state.players[0].knightsPlayed).toBe(1);
      expect(state.subPhase).toBe("move_robber");

      // Road building edge case: only 1 road left in supply before BUILD_LIMITS.road
      const oneRoadLeftState: GameState = {
        ...resetForP1Main(state),
        players: state.players.map((p, idx) =>
          idx === 0
            ? {
                ...p,
                roadsBuilt: BUILD_LIMITS.road - 1,
                devCards: [
                  { id: "rb-cap", type: "road_building", boughtTurn: 1, played: false },
                ],
              }
            : p,
        ),
      };
      const capPlayed = applyAction(oneRoadLeftState, {
        type: "PLAY_DEV_CARD",
        playerId: "p1",
        cardType: "road_building",
      });
      expect(capPlayed.freeRoadsRemaining).toBe(1);
      const afterCapRoad = applyAction(capPlayed, {
        type: "BUILD_ROAD",
        playerId: "p1",
        edgeId: getValidPlacements(capPlayed, "p1").edges[0],
      });
      expect(afterCapRoad.subPhase).toBe("none");
      expect(afterCapRoad.freeRoadsRemaining).toBe(0);
      expect(afterCapRoad.players[0].roadsBuilt).toBe(BUILD_LIMITS.road);
    });
  });

  describe("DFS Longest Road", () => {
    it("requires minimum 5, handles branches without summing forks, and traverses cycles without reusing edges", () => {
      const base = clearBoardPieces(setupPlayingState("classic", 2));

      // 1) Linear 4-edge chain (< 5) -> length 4, no holder
      const chain6 = findSimpleVertexChain(base, 7); // 7 vertices = 6 edges
      const shortState: GameState = structuredClone(base);
      for (let i = 0; i < 4; i += 1) {
        shortState.board.edges[
          findEdgeBetween(shortState, chain6[i], chain6[i + 1])
        ].roadOwnerId = "p1";
      }
      expect(computePlayerLongestRoad(shortState.board, "p1")).toBe(4);
      const afterShort = recalculateBonuses(shortState);
      expect(afterShort.longestRoadHolderId).toBeNull();
      expect(afterShort.players[0].victoryPoints).toBe(0);

      // Extend to 5 -> grants Longest Road (+2 VP)
      shortState.board.edges[
        findEdgeBetween(shortState, chain6[4], chain6[5])
      ].roadOwnerId = "p1";
      expect(computePlayerLongestRoad(shortState.board, "p1")).toBe(5);
      const after5 = recalculateBonuses(shortState);
      expect(after5.longestRoadHolderId).toBe("p1");
      expect(after5.longestRoadLength).toBe(5);
      expect(after5.players[0].victoryPoints).toBe(2);

      // 2) Y-branch of 5 total edges where longest simple path is 4
      const branchState: GameState = structuredClone(base);
      const center = branchState.board.hexes["h:0:0"].vertexIds[0];
      const [armA, armB, armC] = branchState.board.vertices[center].adjacentVertexIds;
      const armA2 = branchState.board.vertices[armA].adjacentVertexIds.find(
        (id) => id !== center,
      )!;
      const armB2 = branchState.board.vertices[armB].adjacentVertexIds.find(
        (id) => id !== center,
      )!;
      const branchEdges = [
        findEdgeBetween(branchState, center, armA),
        findEdgeBetween(branchState, armA, armA2),
        findEdgeBetween(branchState, center, armB),
        findEdgeBetween(branchState, armB, armB2),
        findEdgeBetween(branchState, center, armC),
      ];
      for (const edgeId of branchEdges) {
        branchState.board.edges[edgeId].roadOwnerId = "p1";
      }
      expect(computePlayerLongestRoad(branchState.board, "p1")).toBe(4);
      expect(recalculateBonuses(branchState).longestRoadHolderId).toBeNull();

      // 3) Cycle of 6 edges around h:0:0 -> length 6; +1 tail -> length 7
      const cycleState: GameState = structuredClone(base);
      const centerHex = cycleState.board.hexes["h:0:0"];
      for (const edgeId of centerHex.edgeIds) {
        cycleState.board.edges[edgeId].roadOwnerId = "p1";
      }
      expect(computePlayerLongestRoad(cycleState.board, "p1")).toBe(6);

      const cornerV = centerHex.vertexIds[0];
      const outwardEdgeId = cycleState.board.vertices[cornerV].adjacentEdgeIds.find(
        (id) => !centerHex.edgeIds.includes(id),
      )!;
      cycleState.board.edges[outwardEdgeId].roadOwnerId = "p1";
      expect(computePlayerLongestRoad(cycleState.board, "p1")).toBe(7);
    });

    it("keeps Longest Road on ties and transfers only on strictly greater >", () => {
      const base = clearBoardPieces(setupPlayingState("classic", 2));
      const p1Chain = findSimpleVertexChain(base, 6); // 5 edges
      const p2Chain = findSimpleVertexChain(base, 7, new Set(p1Chain)); // 6 edges

      const state: GameState = structuredClone(base);
      for (let i = 0; i < 5; i += 1) {
        state.board.edges[
          findEdgeBetween(state, p1Chain[i], p1Chain[i + 1])
        ].roadOwnerId = "p1";
      }
      let next = recalculateBonuses(state);
      expect(next.longestRoadHolderId).toBe("p1");
      expect(next.longestRoadLength).toBe(5);
      expect(next.players[0].victoryPoints).toBe(2);

      // P2 reaches 5 -> tie -> P1 retains
      for (let i = 0; i < 5; i += 1) {
        next.board.edges[
          findEdgeBetween(next, p2Chain[i], p2Chain[i + 1])
        ].roadOwnerId = "p2";
      }
      next = recalculateBonuses(next);
      expect(next.longestRoadHolderId).toBe("p1");
      expect(next.players[0].victoryPoints).toBe(2);
      expect(next.players[1].victoryPoints).toBe(0);

      // P2 reaches 6 -> 6 > 5 -> P2 takes Longest Road
      next.board.edges[
        findEdgeBetween(next, p2Chain[5], p2Chain[6])
      ].roadOwnerId = "p2";
      next = recalculateBonuses(next);
      expect(next.longestRoadHolderId).toBe("p2");
      expect(next.longestRoadLength).toBe(6);
      expect(next.players[0].victoryPoints).toBe(0);
      expect(next.players[1].victoryPoints).toBe(2);
    });

    it("splits Longest Road when an opponent builds a settlement on a middle vertex (both via applyAction and tie/recalculation)", () => {
      // Part A: Live applyAction split
      let live = createInitialState("classic", makePlayers(2), { seed: 42 });
      const centerHex = live.board.hexes["h:0:0"];
      const v0 = centerHex.vertexIds[0];
      const v1 = centerHex.vertexIds[1];
      const v2 = centerHex.vertexIds[2];
      const v3 = centerHex.vertexIds[3];
      const v4 = centerHex.vertexIds[4];
      const v5 = centerHex.vertexIds[5];
      // 5-edge chain v0-v1-v2-v3-v4-v5, split at v3 (leaving 3 + 2)
      const v3Out = live.board.vertices[v3].adjacentVertexIds.find(
        (id) => id !== v2 && id !== v4,
      )!;
      const p2Start = live.board.vertices[v3Out].adjacentVertexIds.find(
        (id) => id !== v3 && id !== v0 && !live.board.vertices[v0].adjacentVertexIds.includes(id),
      )!;

      // Setup round 1: P1 at v0 -> (v0, v1); P2 at p2Start -> (p2Start, v3Out)
      live = applyAction(live, {
        type: "BUILD_SETTLEMENT",
        playerId: "p1",
        vertexId: v0,
      });
      live = applyAction(live, {
        type: "BUILD_ROAD",
        playerId: "p1",
        edgeId: findEdgeBetween(live, v0, v1),
      });
      live = applyAction(live, {
        type: "BUILD_SETTLEMENT",
        playerId: "p2",
        vertexId: p2Start,
      });
      live = applyAction(live, {
        type: "BUILD_ROAD",
        playerId: "p2",
        edgeId: findEdgeBetween(live, p2Start, v3Out),
      });

      // Setup round 2: place far from v0..v5 and v3Out
      const forbidden = new Set([
        v0, v1, v2, v3, v4, v5, v3Out, p2Start,
        ...live.board.vertices[v3].adjacentVertexIds,
      ]);
      const p2Far = getValidPlacements(live, "p2").vertices.find(
        (id) => !forbidden.has(id),
      )!;
      live = applyAction(live, {
        type: "BUILD_SETTLEMENT",
        playerId: "p2",
        vertexId: p2Far,
      });
      live = applyAction(live, {
        type: "BUILD_ROAD",
        playerId: "p2",
        edgeId: getValidPlacements(live, "p2").edges[0],
      });
      const p1Far = getValidPlacements(live, "p1").vertices.find(
        (id) => !forbidden.has(id),
      )!;
      live = applyAction(live, {
        type: "BUILD_SETTLEMENT",
        playerId: "p1",
        vertexId: p1Far,
      });
      live = applyAction(live, {
        type: "BUILD_ROAD",
        playerId: "p1",
        edgeId: getValidPlacements(live, "p1").edges[0],
      });

      // P1 extends along v1-v2-v3-v4-v5 (total 5 contiguous roads) -> earns Longest Road
      live = applyAction(live, { type: "ROLL_DICE", playerId: "p1", dice: [1, 2] });
      live = setPlayerResources(live, "p1", { wood: 10, brick: 10 });
      for (const [a, b] of [
        [v1, v2],
        [v2, v3],
        [v3, v4],
        [v4, v5],
      ] as const) {
        live = applyAction(live, {
          type: "BUILD_ROAD",
          playerId: "p1",
          edgeId: findEdgeBetween(live, a, b),
        });
      }
      expect(live.longestRoadHolderId).toBe("p1");
      expect(live.longestRoadLength).toBe(5);
      expect(live.players[0].victoryPoints).toBe(4); // 2 settlements + 2 Longest Road

      // P2 builds road (v3Out, v3) and settles v3 -> splits P1's road into 3 and 2!
      live = applyAction(live, { type: "END_TURN", playerId: "p1" });
      live = applyAction(live, { type: "ROLL_DICE", playerId: "p2", dice: [1, 2] });
      live = setPlayerResources(live, "p2", {
        wood: 2,
        brick: 2,
        wheat: 1,
        sheep: 1,
      });
      live = applyAction(live, {
        type: "BUILD_ROAD",
        playerId: "p2",
        edgeId: findEdgeBetween(live, v3Out, v3),
      });
      live = applyAction(live, {
        type: "BUILD_SETTLEMENT",
        playerId: "p2",
        vertexId: v3,
      });

      expect(computePlayerLongestRoad(live.board, "p1")).toBe(3);
      expect(live.longestRoadHolderId).toBeNull();
      expect(live.longestRoadLength).toBe(0);
      expect(live.players[0].victoryPoints).toBe(2);

      // Part B: Split causes transfer to sole leader >= 5, OR clears to null when 2 opponents tie >= 5
      const threePlayerBase = clearBoardPieces(setupPlayingState("classic", 3));
      const c1 = findSimpleVertexChain(threePlayerBase, 7); // 6 edges for P1
      const c2 = findSimpleVertexChain(threePlayerBase, 6, new Set(c1)); // 5 edges for P2
      const c3 = findSimpleVertexChain(
        threePlayerBase,
        6,
        new Set([...c1, ...c2]),
      ); // 5 edges for P3

      const splitTransfer: GameState = structuredClone(threePlayerBase);
      for (let i = 0; i < 6; i += 1) {
        splitTransfer.board.edges[
          findEdgeBetween(splitTransfer, c1[i], c1[i + 1])
        ].roadOwnerId = "p1";
      }
      for (let i = 0; i < 5; i += 1) {
        splitTransfer.board.edges[
          findEdgeBetween(splitTransfer, c2[i], c2[i + 1])
        ].roadOwnerId = "p2";
      }
      let res = recalculateBonuses(splitTransfer);
      expect(res.longestRoadHolderId).toBe("p1");

      // Split P1 at middle vertex c1[3] -> P1 drops to 3, P2 becomes sole leader at 5
      res.board.vertices[c1[3]].building = { type: "settlement", playerId: "p2" };
      res = recalculateBonuses(res);
      expect(computePlayerLongestRoad(res.board, "p1")).toBe(3);
      expect(res.longestRoadHolderId).toBe("p2");
      expect(res.players[0].victoryPoints).toBe(0);
      expect(res.players[1].victoryPoints).toBe(2);

      // Now add 5-edge road for P3 and split P2 at c2[2] -> wait, test tied non-holders when P1 loses:
      const tiedAfterLoss: GameState = structuredClone(threePlayerBase);
      for (let i = 0; i < 6; i += 1) {
        tiedAfterLoss.board.edges[
          findEdgeBetween(tiedAfterLoss, c1[i], c1[i + 1])
        ].roadOwnerId = "p1";
      }
      for (let i = 0; i < 5; i += 1) {
        tiedAfterLoss.board.edges[
          findEdgeBetween(tiedAfterLoss, c2[i], c2[i + 1])
        ].roadOwnerId = "p2";
        tiedAfterLoss.board.edges[
          findEdgeBetween(tiedAfterLoss, c3[i], c3[i + 1])
        ].roadOwnerId = "p3";
      }
      let held = recalculateBonuses(tiedAfterLoss);
      expect(held.longestRoadHolderId).toBe("p1");

      held.board.vertices[c1[3]].building = { type: "settlement", playerId: "p2" };
      held = recalculateBonuses(held);
      // P2 and P3 are tied at 5, neither held the bonus previously -> holder becomes null
      expect(held.longestRoadHolderId).toBeNull();
      expect(held.longestRoadLength).toBe(5);
    });
  });

  describe("Largest Army", () => {
    it("requires minimum 3 Knights, retains on tie, and transfers only on strictly greater >", () => {
      let state = setupPlayingState("classic", 2);
      state = {
        ...state,
        players: state.players.map((p) => ({
          ...p,
          devCards: [
            { id: `${p.id}-k1`, type: "knight", boughtTurn: 0, played: false },
            { id: `${p.id}-k2`, type: "knight", boughtTurn: 0, played: false },
            { id: `${p.id}-k3`, type: "knight", boughtTurn: 0, played: false },
            { id: `${p.id}-k4`, type: "knight", boughtTurn: 0, played: false },
          ],
        })),
      };

      const playKnightAndMove = (s: GameState, playerId: string): GameState => {
        const afterPlay = applyAction(s, {
          type: "PLAY_DEV_CARD",
          playerId,
          cardType: "knight",
        });
        const nextHex = Object.keys(afterPlay.board.hexes).find(
          (id) => id !== afterPlay.board.robberHexId,
        )!;
        const afterMove = applyAction(afterPlay, {
          type: "MOVE_ROBBER",
          playerId,
          hexId: nextHex,
        });
        if (afterMove.subPhase === "steal_resource") {
          return applyAction(afterMove, {
            type: "STEAL_RESOURCE",
            playerId,
            victimId: afterMove.stealCandidates[0],
          });
        }
        return afterMove;
      };

      const stepTurn = (s: GameState, activeId: string): GameState => {
        let next = applyAction(s, {
          type: "ROLL_DICE",
          playerId: activeId,
          dice: [1, 2],
        });
        next = applyAction(next, { type: "END_TURN", playerId: activeId });
        return next;
      };

      // Turn 1: P1 plays Knight #1 -> 1 knight (no Largest Army)
      state = playKnightAndMove(state, "p1");
      expect(state.players[0].knightsPlayed).toBe(1);
      expect(state.largestArmyHolderId).toBeNull();
      state = stepTurn(state, "p1");

      // Turn 2: P2 plays Knight #1
      state = playKnightAndMove(state, "p2");
      state = stepTurn(state, "p2");

      // Turn 3: P1 plays Knight #2 -> still < 3
      state = playKnightAndMove(state, "p1");
      expect(state.players[0].knightsPlayed).toBe(2);
      expect(state.largestArmyHolderId).toBeNull();
      expect(state.players[0].victoryPoints).toBe(2);
      state = stepTurn(state, "p1");

      // Turn 4: P2 plays Knight #2
      state = playKnightAndMove(state, "p2");
      state = stepTurn(state, "p2");

      // Turn 5: P1 plays Knight #3 -> earns Largest Army (+2 VP)
      state = playKnightAndMove(state, "p1");
      expect(state.players[0].knightsPlayed).toBe(3);
      expect(state.largestArmyHolderId).toBe("p1");
      expect(state.largestArmyCount).toBe(3);
      expect(state.players[0].victoryPoints).toBe(4);
      state = stepTurn(state, "p1");

      // Turn 6: P2 plays Knight #3 -> tie (3 vs 3) -> P1 retains
      state = playKnightAndMove(state, "p2");
      expect(state.players[1].knightsPlayed).toBe(3);
      expect(state.largestArmyHolderId).toBe("p1");
      expect(state.players[0].victoryPoints).toBe(4);
      expect(state.players[1].victoryPoints).toBe(2);
      state = stepTurn(state, "p2");

      // Turn 7: P1 skips, Turn 8: P2 plays Knight #4 -> 4 > 3 -> transfers to P2
      state = stepTurn(state, "p1");
      state = playKnightAndMove(state, "p2");
      expect(state.players[1].knightsPlayed).toBe(4);
      expect(state.largestArmyHolderId).toBe("p2");
      expect(state.largestArmyCount).toBe(4);
      expect(state.players[0].victoryPoints).toBe(2);
      expect(state.players[1].victoryPoints).toBe(4);
    });
  });

  describe("VP dev card winning check", () => {
    it("wins immediately on BUY_DEV_CARD when drawing a victory_point card hits victoryTarget", () => {
      let state = setupPlayingState("quick", 2);
      // Give P1 2 cities (4 VP) + resources for dev card, and put victory_point on top of deck
      state = applyAction(state, {
        type: "ROLL_DICE",
        playerId: "p1",
        dice: [1, 2],
      });
      state = setPlayerResources(state, "p1", {
        wheat: 5,
        sheep: 1,
        ore: 7,
      });
      state = applyAction(state, {
        type: "BUILD_CITY",
        playerId: "p1",
        vertexId: getValidPlacements(state, "p1").cityVertices[0],
      });
      state = applyAction(state, {
        type: "BUILD_CITY",
        playerId: "p1",
        vertexId: getValidPlacements(state, "p1").cityVertices[0],
      });
      expect(state.players[0].totalVictoryPoints).toBe(4);
      expect(state.phase).toBe("playing");

      state = {
        ...state,
        devCardDeck: ["victory_point"],
      };
      state = applyAction(state, { type: "BUY_DEV_CARD", playerId: "p1" });
      expect(state.players[0].victoryPoints).toBe(4);
      expect(state.players[0].totalVictoryPoints).toBe(5);
      expect(state.phase).toBe("finished");
      expect(state.winnerId).toBe("p1");
    });
  });
});
