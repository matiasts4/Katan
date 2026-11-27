import { describe, expect, it } from "vitest";
import {
  applyAction,
  computeBoardHash,
  createInitialState,
  getBotNextAction,
  getValidPlacements,
} from "@/components/board/demoMockEngine";
import { PlayerConfig } from "@/game/types";

const SOLO_PLAYERS: PlayerConfig[] = [
  {
    id: "p1",
    name: "Tú",
    wallet: "11111111111111111111111111111111",
    color: "#F59E0B",
    isBot: false,
  },
  {
    id: "bot-1",
    name: "Jarvis Bot",
    wallet: null,
    color: "#38BDF8",
    isBot: true,
  },
];

describe("Katan Demo Hex Engine Adapter", () => {
  it("generates exact 7-hex/24-vertex/30-edge quick board and 19-hex/54-vertex/72-edge classic board", () => {
    const quick = createInitialState("quick", SOLO_PLAYERS);
    expect(quick.hexes).toHaveLength(7);
    expect(Object.keys(quick.vertices)).toHaveLength(24);
    expect(Object.keys(quick.edges)).toHaveLength(30);
    expect(quick.targetVp).toBe(5);

    const classic = createInitialState("classic", SOLO_PLAYERS);
    expect(classic.hexes).toHaveLength(19);
    expect(Object.keys(classic.vertices)).toHaveLength(54);
    expect(Object.keys(classic.edges)).toHaveLength(72);
    expect(classic.targetVp).toBe(10);
  });

  it("completes snake-draft setup and transitions to roll phase", () => {
    let state = createInitialState("quick", SOLO_PLAYERS);
    expect(state.phase).toBe("setup");

    // 2 players -> 4 settlements + 4 adjacent roads in snake order [0, 1, 1, 0]
    for (let step = 0; step < 4; step++) {
      const current = state.players[state.currentPlayerIndex];
      const validSettlements = getValidPlacements(state, current.id);
      expect(validSettlements.vertices.length).toBeGreaterThan(0);
      state = applyAction(state, {
        type: "BUILD_SETTLEMENT",
        playerId: current.id,
        vertexId: validSettlements.vertices[0],
      });

      const validRoads = getValidPlacements(state, current.id);
      expect(validRoads.edges.length).toBeGreaterThan(0);
      state = applyAction(state, {
        type: "BUILD_ROAD",
        playerId: current.id,
        edgeId: validRoads.edges[0],
      });
    }

    expect(state.phase).toBe("roll");
    expect(state.players[0].victoryPoints).toBe(2);
    expect(state.players[1].victoryPoints).toBe(2);

    // Deterministic dice roll produces valid main or robber phase
    state = applyAction(state, { type: "ROLL_DICE", playerId: "p1", dice: [3, 3] });
    expect(state.phase).toBe("main");
    expect(state.lastDice).toEqual([3, 3]);
  });

  it("produces deterministic 32-byte SHA-256 final_board_hash and valid bot decisions", async () => {
    const state = createInitialState("quick", SOLO_PLAYERS);
    const botAction = getBotNextAction(state);
    expect(botAction).not.toBeNull();

    const hashA = await computeBoardHash(state);
    const hashB = await computeBoardHash(state);
    expect(hashA).toBeInstanceOf(Uint8Array);
    expect(hashA).toHaveLength(32);
    expect(Array.from(hashA)).toEqual(Array.from(hashB));
  });
});
