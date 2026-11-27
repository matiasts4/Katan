import { describe, expect, it } from "vitest";
import {
  boardHashToHex,
  boardHashToNumberArray,
  canonicalSerializeState,
  computeBoardHash,
} from "../hash";
import { applyAction, createInitialState, getValidPlacements } from "../rules";
import type { GameState, PlayerConfig } from "../types";

function makePlayers(): PlayerConfig[] {
  return [
    { id: "p1", name: "Jugador 1", color: "#ef4444" },
    { id: "p2", name: "Jugador 2", color: "#3b82f6" },
  ];
}

function createSamplePlayingState(): GameState {
  let state = createInitialState("quick", makePlayers(), { seed: 42 });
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

describe("board hashing & canonical serialization", () => {
  it("computes a deterministic 32-byte Uint8Array SHA-256 hash", async () => {
    const stateA = createSamplePlayingState();
    const stateB = createSamplePlayingState();

    const hash1 = await computeBoardHash(stateA);
    const hash2 = await computeBoardHash(stateA);
    const hash3 = await computeBoardHash(stateB);

    expect(hash1).toBeInstanceOf(Uint8Array);
    expect(hash1.byteLength).toBe(32);
    expect(hash1.length).toBe(32);
    expect(Array.from(hash1)).toEqual(Array.from(hash2));
    expect(Array.from(hash1)).toEqual(Array.from(hash3));
  });

  it("canonicalizes player, moveLog, vertex, edge, and resource ordering", async () => {
    const stateA = createSamplePlayingState();
    const stateB: GameState = {
      ...stateA,
      players: [...stateA.players].reverse().map((p) => ({
        ...p,
        resources: {
          ore: p.resources.ore,
          sheep: p.resources.sheep,
          wheat: p.resources.wheat,
          brick: p.resources.brick,
          wood: p.resources.wood,
        },
      })),
      moveLog: [...stateA.moveLog].reverse(),
      board: {
        ...stateA.board,
        vertices: Object.fromEntries(
          Object.entries(stateA.board.vertices).reverse(),
        ),
        edges: Object.fromEntries(
          Object.entries(stateA.board.edges).reverse(),
        ),
      },
    };

    expect(canonicalSerializeState(stateA)).toBe(canonicalSerializeState(stateB));
    const hashA = await computeBoardHash(stateA);
    const hashB = await computeBoardHash(stateB);
    expect(boardHashToHex(hashA)).toBe(boardHashToHex(hashB));
  });

  it("is sensitive to changes in buildings, robber position, resources, winner, and moveLog", async () => {
    const base = createSamplePlayingState();
    const baseHex = boardHashToHex(await computeBoardHash(base));

    // 1) Buildings changed (upgrade an existing settlement to a city)
    const builtVertexId = Object.keys(base.board.vertices).find(
      (id) => base.board.vertices[id].building !== null,
    )!;
    const withUpgradedBuilding: GameState = structuredClone(base);
    withUpgradedBuilding.board.vertices[builtVertexId].building = {
      type: "city",
      playerId: base.board.vertices[builtVertexId].building!.playerId,
    };
    const buildingHex = boardHashToHex(
      await computeBoardHash(withUpgradedBuilding),
    );
    expect(buildingHex).not.toBe(baseHex);

    // 2) Robber position changed
    const otherHexId = Object.keys(base.board.hexes).find(
      (id) => id !== base.board.robberHexId,
    )!;
    const withMovedRobber: GameState = {
      ...base,
      board: {
        ...base.board,
        robberHexId: otherHexId,
      },
    };
    const robberHex = boardHashToHex(await computeBoardHash(withMovedRobber));
    expect(robberHex).not.toBe(baseHex);

    // 3) Resources changed
    const withChangedResources: GameState = {
      ...base,
      players: base.players.map((p, idx) =>
        idx === 0
          ? {
              ...p,
              resources: {
                ...p.resources,
                ore: p.resources.ore + 1,
              },
            }
          : p,
      ),
    };
    const resourcesHex = boardHashToHex(
      await computeBoardHash(withChangedResources),
    );
    expect(resourcesHex).not.toBe(baseHex);

    // 4) Winner changed
    const withWinner: GameState = {
      ...base,
      phase: "finished",
      winnerId: "p1",
    };
    const winnerHex = boardHashToHex(await computeBoardHash(withWinner));
    expect(winnerHex).not.toBe(baseHex);

    // 5) moveLog changed
    const withExtraMoveLog: GameState = {
      ...base,
      moveLog: [
        ...base.moveLog,
        {
          seq: base.moveLog.length + 1,
          turnNumber: base.turnNumber,
          playerId: "p1",
          type: "END_TURN",
          summary: "Jugador 1 terminó su turno.",
        },
      ],
    };
    const moveLogHex = boardHashToHex(await computeBoardHash(withExtraMoveLog));
    expect(moveLogHex).not.toBe(baseHex);

    // Ensure every mutation yielded a distinct hash
    const uniqueHashes = new Set([
      baseHex,
      buildingHex,
      robberHex,
      resourcesHex,
      winnerHex,
      moveLogHex,
    ]);
    expect(uniqueHashes.size).toBe(6);
  });

  it("formats 64-char lowercase hex via boardHashToHex and 32-byte [0..255] array via boardHashToNumberArray", async () => {
    const state = createSamplePlayingState();
    const hash = await computeBoardHash(state);

    const hex = boardHashToHex(hash);
    expect(hex).toMatch(/^[0-9a-f]{64}$/);
    expect(hex).toHaveLength(64);

    const nums = boardHashToNumberArray(hash);
    expect(Array.isArray(nums)).toBe(true);
    expect(nums).toHaveLength(32);
    for (let i = 0; i < 32; i += 1) {
      expect(Number.isInteger(nums[i])).toBe(true);
      expect(nums[i]).toBeGreaterThanOrEqual(0);
      expect(nums[i]).toBeLessThanOrEqual(255);
      expect(nums[i]).toBe(hash[i]);
    }

    // Verify zero-padding on edge byte values
    const sample = new Uint8Array([0, 1, 15, 16, 255]);
    expect(boardHashToHex(sample)).toBe("00010f10ff");
    expect(boardHashToNumberArray(sample)).toEqual([0, 1, 15, 16, 255]);
  });
});
