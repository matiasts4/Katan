import { describe, expect, it } from "vitest";
import {
  applyAction,
  calculatePlayerVictoryPoints,
  canAfford,
  createInitialState,
  getValidPlacements,
} from "../rules";
import { getPlayerTradeRate } from "../expansion";
import {
  ALL_RESOURCES,
  BUILD_COSTS,
  BUILD_LIMITS,
  GameRuleError,
  type GameAction,
  type GameMode,
  type GameState,
  type PlayerConfig,
  type Resource,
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

function findEdgeBetween(
  state: GameState,
  vA: string,
  vB: string,
): string {
  const edge = Object.values(state.board.edges).find(
    (e) =>
      (e.vertexIds[0] === vA && e.vertexIds[1] === vB) ||
      (e.vertexIds[0] === vB && e.vertexIds[1] === vA),
  );
  if (!edge) {
    throw new Error(`No edge found between ${vA} and ${vB}`);
  }
  return edge.id;
}

function completeSnakeSetup(initial: GameState): {
  state: GameState;
  actorOrder: string[];
} {
  let state = initial;
  const actorOrder: string[] = [];

  while (state.phase === "setup") {
    const active = state.players[state.currentPlayerIndex];
    const placements = getValidPlacements(state, active.id);
    if (state.setupStep?.expecting === "settlement") {
      actorOrder.push(active.id);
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

  return { state, actorOrder };
}

function givePlayerResources(
  state: GameState,
  playerId: string,
  delta: Partial<ResourceHand>,
): GameState {
  return {
    ...state,
    players: state.players.map((p) => {
      if (p.id !== playerId) return p;
      const next = { ...p.resources };
      for (const r of ALL_RESOURCES) {
        next[r] += delta[r] ?? 0;
      }
      return { ...p, resources: next };
    }),
  };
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

function safeNonSevenRoll(state: GameState): GameState {
  const active = state.players[state.currentPlayerIndex];
  return applyAction(state, {
    type: "ROLL_DICE",
    playerId: active.id,
    dice: [1, 1],
  });
}

function pickRoadTowardSettlement(
  state: GameState,
  playerId: string,
  avoidLongestRoad = false,
): string {
  const edges = getValidPlacements(state, playerId).edges;
  if (edges.length === 0) {
    throw new Error(`No valid road edges for "${playerId}".`);
  }

  const candidates = avoidLongestRoad
    ? edges.filter(
        (edgeId) =>
          applyAction(state, { type: "BUILD_ROAD", playerId, edgeId })
            .longestRoadHolderId === null,
      )
    : edges;
  const pool = candidates.length > 0 ? candidates : edges;

  for (const edgeId of pool) {
    const next = applyAction(state, { type: "BUILD_ROAD", playerId, edgeId });
    if (getValidPlacements(next, playerId).vertices.length > 0) {
      return edgeId;
    }
  }

  const targetVertices = new Set(
    Object.values(state.board.vertices)
      .filter(
        (v) =>
          v.building === null &&
          v.adjacentVertexIds.every(
            (adjId) => state.board.vertices[adjId].building === null,
          ),
      )
      .map((v) => v.id),
  );

  let bestEdge = pool[0];
  let bestDist = Infinity;

  for (const edgeId of pool) {
    const edge = state.board.edges[edgeId];
    const queue: Array<{ id: string; dist: number }> = [];
    const seen = new Set<string>();
    for (const vId of edge.vertexIds) {
      if (state.board.vertices[vId].building === null) {
        queue.push({ id: vId, dist: 0 });
        seen.add(vId);
      }
    }
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (targetVertices.has(cur.id)) {
        if (cur.dist < bestDist) {
          bestDist = cur.dist;
          bestEdge = edgeId;
        }
        break;
      }
      for (const adjEdgeId of state.board.vertices[cur.id].adjacentEdgeIds) {
        const adjEdge = state.board.edges[adjEdgeId];
        if (adjEdge.roadOwnerId !== null && adjEdge.roadOwnerId !== playerId) {
          continue;
        }
        const nextV =
          adjEdge.vertexIds[0] === cur.id
            ? adjEdge.vertexIds[1]
            : adjEdge.vertexIds[0];
        if (!seen.has(nextV) && state.board.vertices[nextV].building === null) {
          seen.add(nextV);
          queue.push({ id: nextV, dist: cur.dist + 1 });
        }
      }
    }
  }

  return bestEdge;
}

describe("rules engine", () => {
  describe("createInitialState validation", () => {
    it.each([1, 2, 3, 4])(
      "creates a valid setup state for %i player(s)",
      (playerCount) => {
        const quickState = createInitialState("quick", makePlayers(playerCount), {
          seed: 42,
        });
        expect(quickState.mode).toBe("quick");
        expect(quickState.victoryTarget).toBe(5);
        expect(quickState.phase).toBe("setup");
        expect(quickState.setupStep).toEqual({
          round: 1,
          expecting: "settlement",
          lastSettlementVertexId: null,
        });
        expect(quickState.turnNumber).toBe(0);
        expect(quickState.currentPlayerIndex).toBe(0);
        expect(quickState.players).toHaveLength(playerCount);
        expect(quickState.moveLog).toEqual([]);

        const classicState = createInitialState(
          "classic",
          makePlayers(playerCount),
          { seed: 42 },
        );
        expect(classicState.mode).toBe("classic");
        expect(classicState.victoryTarget).toBe(10);
      },
    );

    it("throws GameRuleError on invalid player counts and invalid inputs", () => {
      expectRuleError(
        () => createInitialState("quick", []),
        "INVALID_PLAYER_COUNT",
      );
      expectRuleError(
        () => createInitialState("quick", makePlayers(5)),
        "INVALID_PLAYER_COUNT",
      );
      expectRuleError(
        () =>
          createInitialState("quick", [
            { id: "p1", name: "A", color: "#111" },
            { id: "p1", name: "B", color: "#222" },
          ]),
        "DUPLICATE_PLAYER_ID",
      );
      expectRuleError(
        () =>
          createInitialState("quick", [{ id: "  ", name: "A", color: "#111" }]),
        "INVALID_PLAYER_ID",
      );
      expectRuleError(
        () =>
          createInitialState("invalid" as GameMode, makePlayers(2)),
        "INVALID_GAME_MODE",
      );
      expectRuleError(
        () => createInitialState("quick", makePlayers(2), { seed: Number.NaN }),
        "INVALID_SEED",
      );
    });
  });

  describe("snake draft setup & initial resources", () => {
    it("follows 2-player snake draft (P1, P2, P2, P1) and transitions to playing", () => {
      const initial = createInitialState("quick", makePlayers(2), { seed: 42 });
      const { state, actorOrder } = completeSnakeSetup(initial);

      expect(actorOrder).toEqual(["p1", "p2", "p2", "p1"]);
      expect(state.phase).toBe("playing");
      expect(state.setupStep).toBeNull();
      expect(state.turnPhase).toBe("roll");
      expect(state.subPhase).toBe("none");
      expect(state.turnNumber).toBe(1);
      expect(state.currentPlayerIndex).toBe(0);
      expect(state.players.every((p) => p.settlementsBuilt === 2)).toBe(true);
      expect(state.players.every((p) => p.roadsBuilt === 2)).toBe(true);
    });

    it("follows 4-player snake draft (P1..P4, P4..P1)", () => {
      const initial = createInitialState("classic", makePlayers(4), { seed: 42 });
      const { state, actorOrder } = completeSnakeSetup(initial);

      expect(actorOrder).toEqual([
        "p1",
        "p2",
        "p3",
        "p4",
        "p4",
        "p3",
        "p2",
        "p1",
      ]);
      expect(state.phase).toBe("playing");
      expect(state.turnPhase).toBe("roll");
      expect(state.turnNumber).toBe(1);
      expect(state.currentPlayerIndex).toBe(0);
    });

    it("grants adjacent non-desert resources on round-2 settlement only", () => {
      let state = createInitialState("classic", makePlayers(2), { seed: 42 });

      // Round 1: P1 settlement + road -> must yield 0 resources
      const p1FirstV = getValidPlacements(state, "p1").vertices[0];
      state = applyAction(state, {
        type: "BUILD_SETTLEMENT",
        playerId: "p1",
        vertexId: p1FirstV,
      });
      expect(state.players[0].resources).toEqual(makeHand());
      state = applyAction(state, {
        type: "BUILD_ROAD",
        playerId: "p1",
        edgeId: getValidPlacements(state, "p1").edges[0],
      });

      // Round 1: P2 settlement + road -> must yield 0 resources
      state = applyAction(state, {
        type: "BUILD_SETTLEMENT",
        playerId: "p2",
        vertexId: getValidPlacements(state, "p2").vertices[0],
      });
      expect(state.players[1].resources).toEqual(makeHand());
      state = applyAction(state, {
        type: "BUILD_ROAD",
        playerId: "p2",
        edgeId: getValidPlacements(state, "p2").edges[0],
      });

      // Round 2: P2 chooses an interior vertex adjacent to non-desert hexes
      const p2Valid = getValidPlacements(state, "p2").vertices;
      const interiorV =
        p2Valid.find((vid) => {
          const hexes = state.board.vertices[vid].adjacentHexIds;
          return (
            hexes.length === 3 &&
            hexes.some((hid) => state.board.hexes[hid].terrain !== "desert")
          );
        }) ?? p2Valid[0];

      const expectedHand = makeHand();
      for (const hid of state.board.vertices[interiorV].adjacentHexIds) {
        const terrain = state.board.hexes[hid].terrain;
        if (terrain !== "desert") {
          expectedHand[terrain] += 1;
        }
      }

      state = applyAction(state, {
        type: "BUILD_SETTLEMENT",
        playerId: "p2",
        vertexId: interiorV,
      });
      expect(state.players[1].resources).toEqual(expectedHand);
    });

    it("enforces setup step ordering and active setup player", () => {
      const state = createInitialState("quick", makePlayers(2), { seed: 42 });
      const firstEdge = Object.keys(state.board.edges)[0];
      const firstVertex = getValidPlacements(state, "p1").vertices[0];

      expectRuleError(
        () =>
          applyAction(state, {
            type: "BUILD_ROAD",
            playerId: "p1",
            edgeId: firstEdge,
          }),
        "INVALID_SETUP_STEP",
      );
      expectRuleError(
        () =>
          applyAction(state, {
            type: "BUILD_SETTLEMENT",
            playerId: "p2",
            vertexId: firstVertex,
          }),
        "NOT_ACTIVE_PLAYER",
      );

      const afterSettlement = applyAction(state, {
        type: "BUILD_SETTLEMENT",
        playerId: "p1",
        vertexId: firstVertex,
      });
      expectRuleError(
        () =>
          applyAction(afterSettlement, {
            type: "BUILD_SETTLEMENT",
            playerId: "p1",
            vertexId: getValidPlacements(afterSettlement, "p1").vertices[0] ?? firstVertex,
          }),
        "INVALID_SETUP_STEP",
      );
    });
  });

  describe("distance rule, road adjacency, and opponent settlement blocking", () => {
    it("prevents placing a settlement on an occupied or adjacent vertex", () => {
      let state = createInitialState("classic", makePlayers(2), { seed: 42 });
      const v0 = getValidPlacements(state, "p1").vertices[0];
      state = applyAction(state, {
        type: "BUILD_SETTLEMENT",
        playerId: "p1",
        vertexId: v0,
      });
      state = applyAction(state, {
        type: "BUILD_ROAD",
        playerId: "p1",
        edgeId: getValidPlacements(state, "p1").edges[0],
      });

      const p2Valid = getValidPlacements(state, "p2").vertices;
      expect(p2Valid).not.toContain(v0);
      for (const adjId of state.board.vertices[v0].adjacentVertexIds) {
        expect(p2Valid).not.toContain(adjId);
        expectRuleError(
          () =>
            applyAction(state, {
              type: "BUILD_SETTLEMENT",
              playerId: "p2",
              vertexId: adjId,
            }),
          "INVALID_PLACEMENT",
        );
      }

      expectRuleError(
        () =>
          applyAction(state, {
            type: "BUILD_SETTLEMENT",
            playerId: "p2",
            vertexId: v0,
          }),
        "INVALID_PLACEMENT",
      );
    });

    it("enforces road connectivity and blocks extending a road through an opponent settlement", () => {
      let state = createInitialState("classic", makePlayers(2), { seed: 42 });

      // Pick an interior vertex vBlock with 3 neighbors: m1, wOut, p2Mid
      const centerHex = state.board.hexes["h:0:0"];
      const vBlock = centerHex.vertexIds[0];
      const neighbors = state.board.vertices[vBlock].adjacentVertexIds;
      expect(neighbors).toHaveLength(3);
      const [m1, wOut, p2Mid] = neighbors;

      const s1 = state.board.vertices[m1].adjacentVertexIds.find(
        (id) => id !== vBlock,
      )!;
      const p2Start = state.board.vertices[p2Mid].adjacentVertexIds.find(
        (id) => id !== vBlock && id !== s1,
      )!;

      // Setup round 1: P1 at s1 -> road (s1, m1); P2 at p2Start -> road (p2Start, p2Mid)
      state = applyAction(state, {
        type: "BUILD_SETTLEMENT",
        playerId: "p1",
        vertexId: s1,
      });
      state = applyAction(state, {
        type: "BUILD_ROAD",
        playerId: "p1",
        edgeId: findEdgeBetween(state, s1, m1),
      });
      state = applyAction(state, {
        type: "BUILD_SETTLEMENT",
        playerId: "p2",
        vertexId: p2Start,
      });
      state = applyAction(state, {
        type: "BUILD_ROAD",
        playerId: "p2",
        edgeId: findEdgeBetween(state, p2Start, p2Mid),
      });

      // Setup round 2: place far from vBlock neighborhood
      const forbidden = new Set([
        vBlock,
        m1,
        wOut,
        p2Mid,
        s1,
        p2Start,
        ...state.board.vertices[vBlock].adjacentVertexIds,
      ]);
      const p2Far = getValidPlacements(state, "p2").vertices.find(
        (id) => !forbidden.has(id),
      )!;
      state = applyAction(state, {
        type: "BUILD_SETTLEMENT",
        playerId: "p2",
        vertexId: p2Far,
      });
      state = applyAction(state, {
        type: "BUILD_ROAD",
        playerId: "p2",
        edgeId: getValidPlacements(state, "p2").edges[0],
      });

      const p1Far = getValidPlacements(state, "p1").vertices.find(
        (id) => !forbidden.has(id),
      )!;
      state = applyAction(state, {
        type: "BUILD_SETTLEMENT",
        playerId: "p1",
        vertexId: p1Far,
      });
      state = applyAction(state, {
        type: "BUILD_ROAD",
        playerId: "p1",
        edgeId: getValidPlacements(state, "p1").edges[0],
      });

      // Turn 1 (P1): roll non-7, test disconnected road rejected, build (m1, vBlock)
      state = safeNonSevenRoll(state);
      state = givePlayerResources(state, "p1", { wood: 3, brick: 3 });

      const edgeBlockToOut = findEdgeBetween(state, vBlock, wOut);
      // Disconnected edge (vBlock, wOut) cannot be built before reaching vBlock
      expectRuleError(
        () =>
          applyAction(state, {
            type: "BUILD_ROAD",
            playerId: "p1",
            edgeId: edgeBlockToOut,
          }),
        "INVALID_PLACEMENT",
      );

      // P1 extends road to vBlock; before opponent settles vBlock, (vBlock, wOut) is valid
      state = applyAction(state, {
        type: "BUILD_ROAD",
        playerId: "p1",
        edgeId: findEdgeBetween(state, m1, vBlock),
      });
      expect(getValidPlacements(state, "p1").edges).toContain(edgeBlockToOut);

      // P2 turn: builds road (p2Mid, vBlock) and settlement on vBlock
      state = applyAction(state, { type: "END_TURN", playerId: "p1" });
      state = safeNonSevenRoll(state);
      state = givePlayerResources(state, "p2", {
        wood: 2,
        brick: 2,
        wheat: 1,
        sheep: 1,
      });
      state = applyAction(state, {
        type: "BUILD_ROAD",
        playerId: "p2",
        edgeId: findEdgeBetween(state, p2Mid, vBlock),
      });
      state = applyAction(state, {
        type: "BUILD_SETTLEMENT",
        playerId: "p2",
        vertexId: vBlock,
      });

      // Back to P1: opponent settlement at vBlock blocks P1 from extending through vBlock
      state = applyAction(state, { type: "END_TURN", playerId: "p2" });
      state = safeNonSevenRoll(state);

      expect(getValidPlacements(state, "p1").edges).not.toContain(edgeBlockToOut);
      expectRuleError(
        () =>
          applyAction(state, {
            type: "BUILD_ROAD",
            playerId: "p1",
            edgeId: edgeBlockToOut,
          }),
        "INVALID_PLACEMENT",
      );
    });
  });

  describe("2d6 dice production", () => {
    it("produces 1 per settlement, 2 per city, and 0 when robber occupies the hex", () => {
      const { state: base } = completeSnakeSetup(
        createInitialState("classic", makePlayers(2), { seed: 42 }),
      );

      // Find two distinct non-desert hexes with different tokens where we can place settlements cleanly
      const producingHexes = Object.values(base.board.hexes).filter(
        (h) => h.terrain !== "desert" && h.numberToken !== null && h.id !== base.board.robberHexId,
      );
      const targetHex = producingHexes[0];
      const resource = targetHex.terrain as Resource;
      const token = targetHex.numberToken!;
      const dicePair: [number, number] =
        token <= 7 ? [1, token - 1] : [6, token - 6];

      // Clear existing board buildings and place controlled P1 settlement + P2 city on targetHex
      let controlled: GameState = structuredClone(base);
      for (const v of Object.values(controlled.board.vertices)) {
        v.building = null;
      }
      const vSettlement = targetHex.vertexIds[0];
      const vCity = targetHex.vertexIds[2];
      controlled.board.vertices[vSettlement].building = {
        type: "settlement",
        playerId: "p1",
      };
      controlled.board.vertices[vCity].building = {
        type: "city",
        playerId: "p2",
      };
      controlled = setPlayerResources(controlled, "p1", {});
      controlled = setPlayerResources(controlled, "p2", {});

      const rolled = applyAction(controlled, {
        type: "ROLL_DICE",
        playerId: "p1",
        dice: dicePair,
      });

      expect(rolled.players[0].resources[resource]).toBe(1);
      expect(rolled.players[1].resources[resource]).toBe(2);

      // Now move robber onto targetHex and roll the same number on next turn -> yields 0
      const withRobber: GameState = {
        ...rolled,
        turnPhase: "roll",
        currentPlayerIndex: 1,
        turnNumber: 2,
        board: {
          ...rolled.board,
          robberHexId: targetHex.id,
        },
      };
      const blockedRoll = applyAction(withRobber, {
        type: "ROLL_DICE",
        playerId: "p2",
        dice: dicePair,
      });

      expect(blockedRoll.players[0].resources[resource]).toBe(1);
      expect(blockedRoll.players[1].resources[resource]).toBe(2);
    });

    it("supports deterministic RNG rolls and validates dice bounds & turnPhase", () => {
      const { state } = completeSnakeSetup(
        createInitialState("quick", makePlayers(2), { seed: 42 }),
      );

      expectRuleError(
        () =>
          applyAction(state, {
            type: "ROLL_DICE",
            playerId: "p1",
            dice: [0, 6],
          }),
        "INVALID_DICE",
      );
      expectRuleError(
        () =>
          applyAction(state, {
            type: "ROLL_DICE",
            playerId: "p1",
            dice: [2, 7],
          }),
        "INVALID_DICE",
      );

      const r1 = applyAction(state, { type: "ROLL_DICE", playerId: "p1" });
      const r2 = applyAction(state, { type: "ROLL_DICE", playerId: "p1" });
      expect(r1.lastDice).toEqual(r2.lastDice);
      expect(r1.lastDice![0]).toBeGreaterThanOrEqual(1);
      expect(r1.lastDice![0]).toBeLessThanOrEqual(6);
      expect(r1.lastDice![1]).toBeGreaterThanOrEqual(1);
      expect(r1.lastDice![1]).toBeLessThanOrEqual(6);

      if (r1.subPhase === "none") {
        expectRuleError(
          () =>
            applyAction(r1, {
              type: "ROLL_DICE",
              playerId: "p1",
              dice: [2, 3],
            }),
          "INVALID_TURN_PHASE",
        );
      }
    });
  });

  describe("build costs, piece supply limits, and city upgrades", () => {
    it("deducts exact build costs and rejects insufficient resources", () => {
      const { state: setupDone } = completeSnakeSetup(
        createInitialState("classic", makePlayers(2), { seed: 42 }),
      );
      let state = safeNonSevenRoll(setupDone);
      state = setPlayerResources(state, "p1", {});

      const valid = getValidPlacements(state, "p1");
      expectRuleError(
        () =>
          applyAction(state, {
            type: "BUILD_ROAD",
            playerId: "p1",
            edgeId: valid.edges[0],
          }),
        "INSUFFICIENT_RESOURCES",
      );
      expectRuleError(
        () =>
          applyAction(state, {
            type: "BUILD_CITY",
            playerId: "p1",
            vertexId: valid.cityVertices[0],
          }),
        "INSUFFICIENT_RESOURCES",
      );

      expect(canAfford(makeHand(BUILD_COSTS.road), BUILD_COSTS.road)).toBe(true);
      state = setPlayerResources(state, "p1", { wood: 2, brick: 2 });
      state = applyAction(state, {
        type: "BUILD_ROAD",
        playerId: "p1",
        edgeId: valid.edges[0],
      });
      expect(state.players[0].resources).toEqual(makeHand({ wood: 1, brick: 1 }));
    });

    it("returns settlement to supply on city upgrade, upgrades VP 1 -> 2, and enforces BUILD_LIMITS", () => {
      const { state: setupDone } = completeSnakeSetup(
        createInitialState("classic", makePlayers(2), { seed: 42 }),
      );
      let state = safeNonSevenRoll(setupDone);
      state = setPlayerResources(state, "p1", {
        wood: 30,
        brick: 30,
        wheat: 30,
        sheep: 20,
        ore: 30,
      });

      // Build roads & settlements up to BUILD_LIMITS.settlement (5)
      while (state.players[0].settlementsBuilt < BUILD_LIMITS.settlement) {
        const placements = getValidPlacements(state, "p1");
        if (placements.vertices.length > 0) {
          state = applyAction(state, {
            type: "BUILD_SETTLEMENT",
            playerId: "p1",
            vertexId: placements.vertices[0],
          });
        } else {
          state = applyAction(state, {
            type: "BUILD_ROAD",
            playerId: "p1",
            edgeId: pickRoadTowardSettlement(state, "p1"),
          });
        }
      }

      expect(state.players[0].settlementsBuilt).toBe(5);
      expect(getValidPlacements(state, "p1").vertices).toEqual([]);

      // Ensure there is still a distance-valid connected vertex to prove PIECE_LIMIT_REACHED
      const anyEmptyVertex = Object.values(state.board.vertices).find(
        (v) =>
          v.building === null &&
          v.adjacentVertexIds.every((id) => state.board.vertices[id].building === null),
      )!;
      expectRuleError(
        () =>
          applyAction(state, {
            type: "BUILD_SETTLEMENT",
            playerId: "p1",
            vertexId: anyEmptyVertex.id,
          }),
        "PIECE_LIMIT_REACHED",
      );

      // Upgrade 1 settlement to city -> settlementsBuilt drops 5 -> 4, citiesBuilt 0 -> 1, VP increases by 1
      const vpBeforeCity = state.players[0].victoryPoints;
      const cityTarget = getValidPlacements(state, "p1").cityVertices[0];
      state = applyAction(state, {
        type: "BUILD_CITY",
        playerId: "p1",
        vertexId: cityTarget,
      });

      expect(state.board.vertices[cityTarget].building).toEqual({
        type: "city",
        playerId: "p1",
      });
      expect(state.players[0].settlementsBuilt).toBe(4);
      expect(state.players[0].citiesBuilt).toBe(1);
      expect(state.players[0].victoryPoints).toBe(vpBeforeCity + 1);
      expect(state.players[0].totalVictoryPoints).toBe(vpBeforeCity + 1);

      // Because settlement returned to supply, P1 can build back to 5 settlements
      while (getValidPlacements(state, "p1").vertices.length === 0) {
        state = applyAction(state, {
          type: "BUILD_ROAD",
          playerId: "p1",
          edgeId: pickRoadTowardSettlement(state, "p1"),
        });
      }
      state = applyAction(state, {
        type: "BUILD_SETTLEMENT",
        playerId: "p1",
        vertexId: getValidPlacements(state, "p1").vertices[0],
      });
      expect(state.players[0].settlementsBuilt).toBe(5);

      // Test city limit (4) on a clean state where player owns 5 settlements (so <10 VP at 4 cities)
      let cityLimitState = safeNonSevenRoll(
        completeSnakeSetup(
          createInitialState("classic", makePlayers(2), { seed: 99 }),
        ).state,
      );
      cityLimitState = setPlayerResources(cityLimitState, "p1", {
        wood: 20,
        brick: 20,
        wheat: 20,
        sheep: 20,
        ore: 20,
      });
      while (cityLimitState.players[0].settlementsBuilt < 5) {
        const pl = getValidPlacements(cityLimitState, "p1");
        if (pl.vertices.length > 0) {
          cityLimitState = applyAction(cityLimitState, {
            type: "BUILD_SETTLEMENT",
            playerId: "p1",
            vertexId: pl.vertices[0],
          });
        } else {
          cityLimitState = applyAction(cityLimitState, {
            type: "BUILD_ROAD",
            playerId: "p1",
            edgeId: pickRoadTowardSettlement(cityLimitState, "p1", true),
          });
        }
      }
      for (let i = 0; i < BUILD_LIMITS.city; i += 1) {
        const vId = getValidPlacements(cityLimitState, "p1").cityVertices[0];
        cityLimitState = applyAction(cityLimitState, {
          type: "BUILD_CITY",
          playerId: "p1",
          vertexId: vId,
        });
      }
      expect(cityLimitState.players[0].citiesBuilt).toBe(4);
      expect(cityLimitState.players[0].settlementsBuilt).toBe(1);
      expect(getValidPlacements(cityLimitState, "p1").cityVertices).toEqual([]);
      const remainingSettlementVertex = Object.values(
        cityLimitState.board.vertices,
      ).find(
        (v) =>
          v.building?.type === "settlement" && v.building.playerId === "p1",
      )!.id;
      expectRuleError(
        () =>
          applyAction(cityLimitState, {
            type: "BUILD_CITY",
            playerId: "p1",
            vertexId: remainingSettlementVertex,
          }),
        "PIECE_LIMIT_REACHED",
      );

      // Test road limit (15)
      let roadLimitState = safeNonSevenRoll(
        completeSnakeSetup(
          createInitialState("classic", makePlayers(2), { seed: 42 }),
        ).state,
      );
      roadLimitState = setPlayerResources(roadLimitState, "p1", {
        wood: 30,
        brick: 30,
      });
      while (roadLimitState.players[0].roadsBuilt < BUILD_LIMITS.road) {
        const nextEdge = getValidPlacements(roadLimitState, "p1").edges[0];
        roadLimitState = applyAction(roadLimitState, {
          type: "BUILD_ROAD",
          playerId: "p1",
          edgeId: nextEdge,
        });
      }
      expect(roadLimitState.players[0].roadsBuilt).toBe(15);
      expect(getValidPlacements(roadLimitState, "p1").edges).toEqual([]);
      const unusedEdge = Object.values(roadLimitState.board.edges).find(
        (e) => e.roadOwnerId === null,
      )!.id;
      expectRuleError(
        () =>
          applyAction(roadLimitState, {
            type: "BUILD_ROAD",
            playerId: "p1",
            edgeId: unusedEdge,
          }),
        "PIECE_LIMIT_REACHED",
      );
    });
  });

  describe("bank trade (4:1 default, 3:1 any port, 2:1 specialized port)", () => {
    it("applies 4:1 default, 3:1 generic port, and 2:1 specialized port rates", () => {
      const { state: base } = completeSnakeSetup(
        createInitialState("classic", makePlayers(2), { seed: 42 }),
      );
      let noPortState: GameState = structuredClone(safeNonSevenRoll(base));
      for (const v of Object.values(noPortState.board.vertices)) {
        if (v.portId !== null && v.building?.playerId === "p1") {
          v.building = null;
        }
      }
      noPortState = setPlayerResources(noPortState, "p1", { wood: 8 });
      expect(getPlayerTradeRate(noPortState, "p1", "wood")).toBe(4);

      expectRuleError(
        () =>
          applyAction(noPortState, {
            type: "BANK_TRADE",
            playerId: "p1",
            giveResource: "wood",
            giveAmount: 3,
            receiveResource: "ore",
          }),
        "INVALID_TRADE_RATE",
      );

      noPortState = applyAction(noPortState, {
        type: "BANK_TRADE",
        playerId: "p1",
        giveResource: "wood",
        giveAmount: 8,
        receiveResource: "ore",
        receiveAmount: 2,
      });
      expect(noPortState.players[0].resources).toEqual(
        makeHand({ wood: 0, ore: 2 }),
      );

      // Grant generic 3:1 port to P1
      const anyPort = noPortState.board.ports.find((p) => p.resource === "any")!;
      let genericPortState: GameState = structuredClone(noPortState);
      genericPortState.board.vertices[anyPort.vertexIds[0]].building = {
        type: "settlement",
        playerId: "p1",
      };
      genericPortState = setPlayerResources(genericPortState, "p1", {
        sheep: 3,
      });
      expect(getPlayerTradeRate(genericPortState, "p1", "sheep")).toBe(3);

      genericPortState = applyAction(genericPortState, {
        type: "BANK_TRADE",
        playerId: "p1",
        giveResource: "sheep",
        giveAmount: 3,
        receiveResource: "brick",
      });
      expect(genericPortState.players[0].resources).toEqual(
        makeHand({ sheep: 0, brick: 1 }),
      );

      // Grant specialized 2:1 wood port to P1 (best rate overrides 3:1 for wood, keeps 3:1 for brick)
      const woodPort = genericPortState.board.ports.find(
        (p) => p.resource === "wood",
      )!;
      let specPortState: GameState = structuredClone(genericPortState);
      specPortState.board.vertices[woodPort.vertexIds[0]].building = {
        type: "settlement",
        playerId: "p1",
      };
      specPortState = setPlayerResources(specPortState, "p1", {
        wood: 2,
        brick: 3,
      });
      expect(getPlayerTradeRate(specPortState, "p1", "wood")).toBe(2);
      expect(getPlayerTradeRate(specPortState, "p1", "brick")).toBe(3);

      specPortState = applyAction(specPortState, {
        type: "BANK_TRADE",
        playerId: "p1",
        giveResource: "wood",
        giveAmount: 2,
        receiveResource: "wheat",
      });
      expect(specPortState.players[0].resources).toEqual(
        makeHand({ wood: 0, brick: 3, wheat: 1 }),
      );

      expectRuleError(
        () =>
          applyAction(specPortState, {
            type: "BANK_TRADE",
            playerId: "p1",
            giveResource: "brick",
            giveAmount: 3,
            receiveResource: "brick",
          }),
        "INVALID_TRADE_RESOURCES",
      );
    });
  });

  describe("P2P trade lifecycle", () => {
    it("handles PROPOSE_TRADE and ACCEPT_TRADE with solanaTradePda and txSignature", () => {
      const { state: base } = completeSnakeSetup(
        createInitialState("quick", makePlayers(3), { seed: 42 }),
      );
      let state = safeNonSevenRoll(base);
      state = setPlayerResources(state, "p1", { wood: 2, brick: 1 });
      state = setPlayerResources(state, "p2", { ore: 2 });

      state = applyAction(state, {
        type: "PROPOSE_TRADE",
        playerId: "p1",
        targetPlayerId: "p2",
        give: { wood: 2 },
        receive: { ore: 1 },
        solanaTradePda: "TradePda111",
      });

      expect(state.tradeProposedThisTurn).toBe(true);
      expect(state.activeTradeOffer).toMatchObject({
        proposerId: "p1",
        targetPlayerId: "p2",
        give: { wood: 2 },
        receive: { ore: 1 },
        status: "open",
        solanaTradePda: "TradePda111",
      });

      // Cannot open another trade while one is open
      expectRuleError(
        () =>
          applyAction(state, {
            type: "PROPOSE_TRADE",
            playerId: "p1",
            targetPlayerId: null,
            give: { brick: 1 },
            receive: { wheat: 1 },
          }),
        "TRADE_ALREADY_OPEN",
      );

      // Self-accept rejected
      expectRuleError(
        () =>
          applyAction(state, {
            type: "ACCEPT_TRADE",
            playerId: "p1",
          }),
        "INVALID_TRADE_RESPONDER",
      );

      // Non-target P3 rejected
      expectRuleError(
        () =>
          applyAction(state, {
            type: "ACCEPT_TRADE",
            playerId: "p3",
          }),
        "INVALID_TRADE_RESPONDER",
      );

      // P2 accepts with Solana tx signature
      state = applyAction(state, {
        type: "ACCEPT_TRADE",
        playerId: "p2",
        tradeId: state.activeTradeOffer!.id,
        solanaTradePda: "TradePda111",
        txSignature: "TxSigAccept999",
      });

      expect(state.activeTradeOffer?.status).toBe("accepted");
      expect(state.activeTradeOffer?.solanaTradePda).toBe("TradePda111");
      expect(state.activeTradeOffer?.txSignature).toBe("TxSigAccept999");
      expect(state.players[0].resources).toEqual(makeHand({ brick: 1, ore: 1 }));
      expect(state.players[1].resources).toEqual(makeHand({ wood: 2, ore: 1 }));
    });

    it("handles REJECT_TRADE, CANCEL_TRADE, and trade error conditions", () => {
      const { state: base } = completeSnakeSetup(
        createInitialState("quick", makePlayers(2), { seed: 42 }),
      );
      let state = safeNonSevenRoll(base);
      state = setPlayerResources(state, "p1", { wood: 1 });
      state = setPlayerResources(state, "p2", { sheep: 0 });

      expectRuleError(
        () =>
          applyAction(state, {
            type: "PROPOSE_TRADE",
            playerId: "p1",
            targetPlayerId: "p1",
            give: { wood: 1 },
            receive: { sheep: 1 },
          }),
        "SELF_TRADE_PROPOSAL",
      );
      expectRuleError(
        () =>
          applyAction(state, {
            type: "PROPOSE_TRADE",
            playerId: "p1",
            targetPlayerId: "p2",
            give: { wood: 5 },
            receive: { sheep: 1 },
          }),
        "INSUFFICIENT_RESOURCES",
      );

      state = applyAction(state, {
        type: "PROPOSE_TRADE",
        playerId: "p1",
        targetPlayerId: null,
        give: { wood: 1 },
        receive: { sheep: 1 },
      });

      // Counterparty lacks requested resource
      expectRuleError(
        () =>
          applyAction(state, {
            type: "ACCEPT_TRADE",
            playerId: "p2",
          }),
        "INSUFFICIENT_RESOURCES",
      );

      // Reject trade
      const rejected = applyAction(state, {
        type: "REJECT_TRADE",
        playerId: "p2",
      });
      expect(rejected.activeTradeOffer?.status).toBe("rejected");
      expect(rejected.players[0].resources).toEqual(makeHand({ wood: 1 }));

      // Cancel trade (only proposer allowed)
      expectRuleError(
        () =>
          applyAction(state, {
            type: "CANCEL_TRADE",
            playerId: "p2",
          }),
        "NOT_TRADE_PROPOSER",
      );
      const cancelled = applyAction(state, {
        type: "CANCEL_TRADE",
        playerId: "p1",
      });
      expect(cancelled.activeTradeOffer?.status).toBe("cancelled");

      // END_TURN clears activeTradeOffer and advances turn
      const nextTurn = applyAction(cancelled, {
        type: "END_TURN",
        playerId: "p1",
      });
      expect(nextTurn.activeTradeOffer).toBeNull();
      expect(nextTurn.currentPlayerIndex).toBe(1);
      expect(nextTurn.turnNumber).toBe(2);
      expect(nextTurn.turnPhase).toBe("roll");
    });
  });

  describe("win conditions and post-finish rejection", () => {
    it("finishes Quick mode at 5 VP and rejects subsequent moves", () => {
      const { state: base } = completeSnakeSetup(
        createInitialState("quick", makePlayers(2), { seed: 42 }),
      );
      let state = safeNonSevenRoll(base);
      state = setPlayerResources(state, "p1", {
        wood: 10,
        brick: 10,
        wheat: 10,
        sheep: 10,
        ore: 10,
      });

      // Build 2 roads + 1 settlement (3 VP), upgrade 2 settlements to cities (5 VP)
      while (getValidPlacements(state, "p1").vertices.length === 0) {
        state = applyAction(state, {
          type: "BUILD_ROAD",
          playerId: "p1",
          edgeId: getValidPlacements(state, "p1").edges[0],
        });
      }
      state = applyAction(state, {
        type: "BUILD_SETTLEMENT",
        playerId: "p1",
        vertexId: getValidPlacements(state, "p1").vertices[0],
      });
      expect(state.players[0].totalVictoryPoints).toBe(3);
      expect(state.phase).toBe("playing");

      state = applyAction(state, {
        type: "BUILD_CITY",
        playerId: "p1",
        vertexId: getValidPlacements(state, "p1").cityVertices[0],
      });
      expect(state.players[0].totalVictoryPoints).toBe(4);
      expect(state.phase).toBe("playing");

      state = applyAction(state, {
        type: "BUILD_CITY",
        playerId: "p1",
        vertexId: getValidPlacements(state, "p1").cityVertices[0],
      });
      expect(state.players[0].totalVictoryPoints).toBe(5);
      expect(state.phase).toBe("finished");
      expect(state.winnerId).toBe("p1");

      expectRuleError(
        () => applyAction(state, { type: "END_TURN", playerId: "p1" }),
        "MATCH_FINISHED",
      );
    });

    it("finishes Classic mode at 10 VP (not at 9 VP) and rejects subsequent moves", () => {
      // Place P1's two setup settlements on opposite ends of the Classic board so each branch stays < 5 roads
      let state = createInitialState("classic", makePlayers(2), { seed: 42 });
      const r1P1 = getValidPlacements(state, "p1").vertices[0];
      state = applyAction(state, { type: "BUILD_SETTLEMENT", playerId: "p1", vertexId: r1P1 });
      state = applyAction(state, {
        type: "BUILD_ROAD",
        playerId: "p1",
        edgeId: getValidPlacements(state, "p1").edges[0],
      });
      const r1P2 = getValidPlacements(state, "p2").vertices;
      state = applyAction(state, {
        type: "BUILD_SETTLEMENT",
        playerId: "p2",
        vertexId: r1P2[Math.floor(r1P2.length / 2)],
      });
      state = applyAction(state, {
        type: "BUILD_ROAD",
        playerId: "p2",
        edgeId: getValidPlacements(state, "p2").edges[0],
      });
      const r2P2 = getValidPlacements(state, "p2").vertices;
      state = applyAction(state, {
        type: "BUILD_SETTLEMENT",
        playerId: "p2",
        vertexId: r2P2[Math.floor(r2P2.length / 2)],
      });
      state = applyAction(state, {
        type: "BUILD_ROAD",
        playerId: "p2",
        edgeId: getValidPlacements(state, "p2").edges[0],
      });
      const r2P1 = getValidPlacements(state, "p1").vertices;
      state = applyAction(state, {
        type: "BUILD_SETTLEMENT",
        playerId: "p1",
        vertexId: r2P1[r2P1.length - 1],
      });
      state = applyAction(state, {
        type: "BUILD_ROAD",
        playerId: "p1",
        edgeId: getValidPlacements(state, "p1").edges[0],
      });

      state = safeNonSevenRoll(state);
      state = setPlayerResources(state, "p1", {
        wood: 20,
        brick: 20,
        wheat: 20,
        sheep: 20,
        ore: 20,
      });

      // Build 2 more settlements (4 total) -> upgrade 3 to cities (1 settlement + 3 cities = 7 VP)
      while (state.players[0].settlementsBuilt < 4) {
        const pl = getValidPlacements(state, "p1");
        if (pl.vertices.length > 0) {
          state = applyAction(state, {
            type: "BUILD_SETTLEMENT",
            playerId: "p1",
            vertexId: pl.vertices[0],
          });
        } else {
          state = applyAction(state, {
            type: "BUILD_ROAD",
            playerId: "p1",
            edgeId: pickRoadTowardSettlement(state, "p1", true),
          });
        }
      }
      for (let i = 0; i < 3; i += 1) {
        state = applyAction(state, {
          type: "BUILD_CITY",
          playerId: "p1",
          vertexId: getValidPlacements(state, "p1").cityVertices[0],
        });
      }

      // Build 2 more settlements while avoiding Longest Road -> 3 settlements + 3 cities = 9 VP
      while (state.phase === "playing" && state.players[0].settlementsBuilt < 3) {
        const pl = getValidPlacements(state, "p1");
        if (pl.vertices.length > 0) {
          state = applyAction(state, {
            type: "BUILD_SETTLEMENT",
            playerId: "p1",
            vertexId: pl.vertices[0],
          });
        } else {
          state = applyAction(state, {
            type: "BUILD_ROAD",
            playerId: "p1",
            edgeId: pickRoadTowardSettlement(state, "p1", true),
          });
        }
      }

      expect(state.longestRoadHolderId).toBeNull();
      expect(calculatePlayerVictoryPoints(state, "p1").totalVp).toBe(9);
      expect(state.phase).toBe("playing");
      expect(state.winnerId).toBeNull();

      // Upgrade 4th city -> 2 settlements + 4 cities = 10 VP -> match finishes!
      state = applyAction(state, {
        type: "BUILD_CITY",
        playerId: "p1",
        vertexId: getValidPlacements(state, "p1").cityVertices[0],
      });

      expect(state.phase).toBe("finished");
      expect(state.winnerId).toBe("p1");
      expect(state.players[0].totalVictoryPoints).toBe(10);

      expectRuleError(
        () => applyAction(state, { type: "ROLL_DICE", playerId: "p2" }),
        "MATCH_FINISHED",
      );
    });
  });

  describe("deep immutability & illegal action handling", () => {
    it("never mutates input GameState on valid or failing applyAction calls", () => {
      const s0 = createInitialState("quick", makePlayers(2), { seed: 42 });
      const snap0 = structuredClone(s0);

      const s1 = applyAction(s0, {
        type: "BUILD_SETTLEMENT",
        playerId: "p1",
        vertexId: getValidPlacements(s0, "p1").vertices[0],
      });
      expect(s0).toEqual(snap0);

      const snap1 = structuredClone(s1);
      expectRuleError(
        () =>
          applyAction(s1, {
            type: "BUILD_SETTLEMENT",
            playerId: "p2",
            vertexId: getValidPlacements(s1, "p1").edges[0],
          }),
        "NOT_ACTIVE_PLAYER",
      );
      expect(s1).toEqual(snap1);

      const { state: playing } = completeSnakeSetup(s0);
      const snapPlaying = structuredClone(playing);

      const actionsToTest: GameAction[] = [
        { type: "ROLL_DICE", playerId: "unknown" },
        { type: "END_TURN", playerId: "p1" },
        { type: "ROLL_DICE", playerId: "p2", dice: [2, 3] },
      ];
      for (const badAction of actionsToTest) {
        expect(() => applyAction(playing, badAction)).toThrow(GameRuleError);
        expect(playing).toEqual(snapPlaying);
      }

      const rolled = safeNonSevenRoll(playing);
      expect(playing).toEqual(snapPlaying);
      const snapRolled = structuredClone(rolled);
      const ended = applyAction(rolled, { type: "END_TURN", playerId: "p1" });
      expect(rolled).toEqual(snapRolled);
      expect(ended.turnNumber).toBe(2);
    });
  });
});
