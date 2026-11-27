import { describe, expect, it } from "vitest";
import {
  areHexesAdjacent,
  generateBoard,
  getAxialNeighbors,
  nextInt,
  nextRandom,
  shuffleWithSeed,
} from "../coordinates";
import {
  ALL_RESOURCES,
  HEX_SIZE,
  type BoardState,
  type GameMode,
  type Resource,
  type TerrainType,
} from "../types";

const HIGH_PIP_TEST_SEEDS = [1, 2, 7, 13, 42, 99, 123, 256, 999, 2026] as const;

function countTerrains(board: BoardState): Record<TerrainType, number> {
  const counts: Record<TerrainType, number> = {
    desert: 0,
    wood: 0,
    brick: 0,
    wheat: 0,
    sheep: 0,
    ore: 0,
  };
  for (const hex of Object.values(board.hexes)) {
    counts[hex.terrain] += 1;
  }
  return counts;
}

function getSortedTokens(board: BoardState): number[] {
  return Object.values(board.hexes)
    .map((hex) => hex.numberToken)
    .filter((token): token is number => token !== null)
    .sort((a, b) => a - b);
}

function assertBoardTopologyInvariants(board: BoardState): void {
  const hexes = Object.values(board.hexes);
  const vertices = Object.values(board.vertices);
  const edges = Object.values(board.edges);

  // No "-0" in any ID or negative-zero float coordinates
  for (const hex of hexes) {
    expect(hex.id).not.toContain("-0");
    expect(Object.is(hex.q, -0)).toBe(false);
    expect(Object.is(hex.r, -0)).toBe(false);
    expect(Object.is(hex.cx, -0)).toBe(false);
    expect(Object.is(hex.cy, -0)).toBe(false);

    expect(hex.vertexIds).toHaveLength(6);
    expect(hex.edgeIds).toHaveLength(6);
    expect(new Set(hex.vertexIds).size).toBe(6);
    expect(new Set(hex.edgeIds).size).toBe(6);

    for (const vertexId of hex.vertexIds) {
      expect(board.vertices[vertexId]).toBeDefined();
      expect(board.vertices[vertexId].adjacentHexIds).toContain(hex.id);
    }
    for (const edgeId of hex.edgeIds) {
      expect(board.edges[edgeId]).toBeDefined();
      expect(board.edges[edgeId].adjacentHexIds).toContain(hex.id);
    }
  }

  // Vertex deduplication within epsilon (2.0) and symmetric adjacency
  for (let i = 0; i < vertices.length; i += 1) {
    const vA = vertices[i];
    expect(vA.id).not.toContain("-0");
    expect(Object.is(vA.x, -0)).toBe(false);
    expect(Object.is(vA.y, -0)).toBe(false);
    expect(vA.adjacentVertexIds).not.toContain(vA.id);

    for (let j = i + 1; j < vertices.length; j += 1) {
      const vB = vertices[j];
      const dist = Math.hypot(vA.x - vB.x, vA.y - vB.y);
      expect(dist).toBeGreaterThan(2.0);
    }

    for (const adjVertexId of vA.adjacentVertexIds) {
      const vB = board.vertices[adjVertexId];
      expect(vB).toBeDefined();
      expect(vB.adjacentVertexIds).toContain(vA.id);
    }

    for (const adjEdgeId of vA.adjacentEdgeIds) {
      const edge = board.edges[adjEdgeId];
      expect(edge).toBeDefined();
      expect(edge.vertexIds).toContain(vA.id);
    }

    for (const adjHexId of vA.adjacentHexIds) {
      expect(board.hexes[adjHexId]?.vertexIds).toContain(vA.id);
    }
  }

  // Edge-to-vertex and edge-to-hex symmetry
  for (const edge of edges) {
    expect(edge.id).not.toContain("-0");
    const [vAId, vBId] = edge.vertexIds;
    expect(vAId).not.toBe(vBId);
    const vA = board.vertices[vAId];
    const vB = board.vertices[vBId];
    expect(vA).toBeDefined();
    expect(vB).toBeDefined();
    expect(vA.adjacentEdgeIds).toContain(edge.id);
    expect(vB.adjacentEdgeIds).toContain(edge.id);
    expect(vA.adjacentVertexIds).toContain(vBId);
    expect(vB.adjacentVertexIds).toContain(vAId);

    expect(edge.adjacentHexIds.length).toBeGreaterThanOrEqual(1);
    expect(edge.adjacentHexIds.length).toBeLessThanOrEqual(2);
    for (const adjHexId of edge.adjacentHexIds) {
      expect(board.hexes[adjHexId]?.edgeIds).toContain(edge.id);
    }
  }

  // Port linkages
  for (const port of board.ports) {
    const edge = board.edges[port.edgeId];
    expect(edge).toBeDefined();
    expect(edge.portId).toBe(port.id);
    expect(edge.adjacentHexIds).toHaveLength(1);
    expect(port.vertexIds).toEqual(edge.vertexIds);
    expect(board.vertices[port.vertexIds[0]]?.portId).toBe(port.id);
    expect(board.vertices[port.vertexIds[1]]?.portId).toBe(port.id);
    expect(port.ratio).toBe(port.resource === "any" ? 3 : 2);
  }
}

function assertNoAdjacentHighPipTokens(board: BoardState): void {
  const hexList = Object.values(board.hexes);
  const isHigh = (token: number | null): boolean => token === 6 || token === 8;

  for (let i = 0; i < hexList.length; i += 1) {
    for (let j = i + 1; j < hexList.length; j += 1) {
      const hA = hexList[i];
      const hB = hexList[j];
      if (areHexesAdjacent(hA, hB)) {
        expect(isHigh(hA.numberToken) && isHigh(hB.numberToken)).toBe(false);
      }
    }
  }

  for (const edge of Object.values(board.edges)) {
    if (edge.adjacentHexIds.length === 2) {
      const [hAId, hBId] = edge.adjacentHexIds;
      const tA = board.hexes[hAId]?.numberToken ?? null;
      const tB = board.hexes[hBId]?.numberToken ?? null;
      expect(isHigh(tA) && isHigh(tB)).toBe(false);
    }
  }
}

function boardSignature(board: BoardState): string {
  return Object.keys(board.hexes)
    .sort()
    .map((id) => `${id}:${board.hexes[id].terrain}:${board.hexes[id].numberToken}`)
    .join("|");
}

describe("coordinates & board generation", () => {
  describe("quick mode (radius = 1)", () => {
    it("generates 7 hexes, centered desert, 24 vertices, 30 edges, and 6 ports", () => {
      const { board } = generateBoard("quick", 42);

      expect(board.mode).toBe("quick");
      expect(board.radius).toBe(1);
      expect(board.hexSize).toBe(HEX_SIZE);

      expect(Object.keys(board.hexes)).toHaveLength(7);
      expect(Object.keys(board.vertices)).toHaveLength(24);
      expect(Object.keys(board.edges)).toHaveLength(30);
      expect(board.ports).toHaveLength(6);

      const center = board.hexes["h:0:0"];
      expect(center).toBeDefined();
      expect(center.terrain).toBe("desert");
      expect(center.numberToken).toBeNull();
      expect(board.robberHexId).toBe("h:0:0");

      expect(countTerrains(board)).toEqual({
        desert: 1,
        wood: 1,
        brick: 1,
        wheat: 2,
        sheep: 1,
        ore: 1,
      });
      expect(getSortedTokens(board)).toEqual([4, 5, 6, 8, 9, 10]);

      const anyPorts = board.ports.filter((p) => p.resource === "any");
      const specificPorts = board.ports.filter((p) => p.resource !== "any");
      expect(anyPorts).toHaveLength(1);
      expect(anyPorts[0].ratio).toBe(3);
      expect(specificPorts).toHaveLength(5);
      for (const port of specificPorts) {
        expect(port.ratio).toBe(2);
      }
      expect(
        specificPorts.map((p) => p.resource as Resource).sort(),
      ).toEqual([...ALL_RESOURCES].sort());
    });
  });

  describe("classic mode (radius = 2)", () => {
    it("generates 19 hexes, 1 desert with null token, 54 vertices, 72 edges, and 9 ports", () => {
      const { board } = generateBoard("classic", 42);

      expect(board.mode).toBe("classic");
      expect(board.radius).toBe(2);
      expect(board.hexSize).toBe(HEX_SIZE);

      expect(Object.keys(board.hexes)).toHaveLength(19);
      expect(Object.keys(board.vertices)).toHaveLength(54);
      expect(Object.keys(board.edges)).toHaveLength(72);
      expect(board.ports).toHaveLength(9);

      const deserts = Object.values(board.hexes).filter(
        (hex) => hex.terrain === "desert",
      );
      expect(deserts).toHaveLength(1);
      expect(deserts[0].numberToken).toBeNull();
      expect(board.robberHexId).toBe(deserts[0].id);

      expect(countTerrains(board)).toEqual({
        desert: 1,
        wood: 4,
        brick: 3,
        wheat: 4,
        sheep: 4,
        ore: 3,
      });
      expect(getSortedTokens(board)).toEqual([
        2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12,
      ]);

      const anyPorts = board.ports.filter((p) => p.resource === "any");
      const specificPorts = board.ports.filter((p) => p.resource !== "any");
      expect(anyPorts).toHaveLength(4);
      for (const port of anyPorts) {
        expect(port.ratio).toBe(3);
      }
      expect(specificPorts).toHaveLength(5);
      for (const port of specificPorts) {
        expect(port.ratio).toBe(2);
      }
      expect(
        specificPorts.map((p) => p.resource as Resource).sort(),
      ).toEqual([...ALL_RESOURCES].sort());
    });
  });

  describe("board topology invariants", () => {
    it.each<GameMode>(["quick", "classic"])(
      "enforces no -0 IDs, vertex deduplication, 6 corners/edges per hex, and symmetric adjacency in %s mode",
      (mode) => {
        for (const seed of [1, 42, 99]) {
          const { board } = generateBoard(mode, seed);
          assertBoardTopologyInvariants(board);
        }
      },
    );

    it("merges shared hex corners into single vertices (3 adjacent hexes at interior vertices)", () => {
      const { board } = generateBoard("quick", 42);
      const centerHex = board.hexes["h:0:0"];
      for (const vertexId of centerHex.vertexIds) {
        expect(board.vertices[vertexId].adjacentHexIds).toHaveLength(3);
      }
    });
  });

  describe("deterministic seeding & high-pip constraint", () => {
    it.each<GameMode>(["quick", "classic"])(
      "produces identical boards for repeated seeds and varied layouts across seeds 1, 42, 99 in %s mode",
      (mode) => {
        const seeds = [1, 42, 99] as const;
        const signatures = new Set<string>();

        for (const seed of seeds) {
          const runA = generateBoard(mode, seed);
          const runB = generateBoard(mode, seed);
          expect(runA).toEqual(runB);
          signatures.add(boardSignature(runA.board));
        }

        expect(signatures.size).toBe(seeds.length);
      },
    );

    it.each<GameMode>(["quick", "classic"])(
      "never places 6 or 8 tokens on adjacent hexes across many seeds in %s mode",
      (mode) => {
        for (const seed of HIGH_PIP_TEST_SEEDS) {
          const { board } = generateBoard(mode, seed);
          assertNoAdjacentHighPipTokens(board);
        }
      },
    );
  });

  describe("PRNG & axial helpers", () => {
    it("provides deterministic nextRandom, nextInt, and shuffleWithSeed without mutating input", () => {
      const r1 = nextRandom(42);
      const r2 = nextRandom(42);
      expect(r1).toEqual(r2);
      expect(r1.value).toBeGreaterThanOrEqual(0);
      expect(r1.value).toBeLessThan(1);

      let state = 12345;
      for (let i = 0; i < 30; i += 1) {
        const step = nextInt(state, 1, 6);
        expect(Number.isInteger(step.value)).toBe(true);
        expect(step.value).toBeGreaterThanOrEqual(1);
        expect(step.value).toBeLessThanOrEqual(6);
        state = step.nextState;
      }

      expect(() => nextInt(1, 5, 2)).toThrow(RangeError);
      expect(() => nextInt(1, 1.5, 4)).toThrow(RangeError);

      const original = [1, 2, 3, 4, 5, 6, 7, 8];
      const s1 = shuffleWithSeed(original, 99);
      const s2 = shuffleWithSeed(original, 99);
      expect(s1).toEqual(s2);
      expect(original).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      expect([...s1.items].sort((a, b) => a - b)).toEqual(original);
    });

    it("computes axial neighbors without -0 and checks hex adjacency accurately", () => {
      const neighbors = getAxialNeighbors(0, 0);
      expect(neighbors).toHaveLength(6);
      for (const n of neighbors) {
        expect(Object.is(n.q, -0)).toBe(false);
        expect(Object.is(n.r, -0)).toBe(false);
      }

      const { board } = generateBoard("classic", 42);
      const origin = board.hexes["h:0:0"];
      const adj = board.hexes["h:1:0"];
      const nonAdj = board.hexes["h:2:0"];

      expect(areHexesAdjacent(origin, adj)).toBe(true);
      expect(areHexesAdjacent(adj, origin)).toBe(true);
      expect(areHexesAdjacent(origin, origin)).toBe(false);
      expect(areHexesAdjacent(origin, nonAdj)).toBe(false);
    });
  });
});
