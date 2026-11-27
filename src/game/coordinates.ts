import {
  HEX_SIZE,
  type AxialCoord,
  type BoardState,
  type EdgeNode,
  type GameMode,
  type HexTile,
  type PortNode,
  type PortResource,
  type TerrainType,
  type VertexNode,
} from "./types";

const PORT_BADGE_OFFSET = 26;
const VERTEX_DEDUP_EPSILON = 2.0;

const AXIAL_DIRECTIONS: readonly AxialCoord[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

const QUICK_RING_TERRAINS: readonly TerrainType[] = [
  "wood",
  "brick",
  "wheat",
  "sheep",
  "ore",
  "wheat",
];

const QUICK_RING_TOKENS: readonly number[] = [4, 5, 6, 8, 9, 10];

const CLASSIC_TERRAINS: readonly TerrainType[] = [
  "desert",
  "wood",
  "wood",
  "wood",
  "wood",
  "brick",
  "brick",
  "brick",
  "wheat",
  "wheat",
  "wheat",
  "wheat",
  "sheep",
  "sheep",
  "sheep",
  "sheep",
  "ore",
  "ore",
  "ore",
];

const CLASSIC_TOKENS: readonly number[] = [
  2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12,
];

const QUICK_PORT_INDICES: readonly number[] = [0, 3, 6, 9, 12, 15];
const QUICK_PORT_RESOURCES: readonly PortResource[] = [
  "any",
  "wood",
  "brick",
  "wheat",
  "sheep",
  "ore",
];

const CLASSIC_PORT_INDICES: readonly number[] = [
  0, 3, 7, 10, 13, 17, 20, 23, 27,
];
const CLASSIC_PORT_RESOURCES: readonly PortResource[] = [
  "any",
  "wood",
  "any",
  "brick",
  "any",
  "wheat",
  "any",
  "sheep",
  "ore",
];

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normInt(n: number): number {
  const r = Math.round(n);
  return r === 0 ? 0 : r;
}

function normZero(n: number): number {
  return n === 0 ? 0 : n;
}

function roundTo2(n: number): number {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r;
}

function dedupeAndSortIds(ids: readonly string[]): string[] {
  return Array.from(new Set(ids)).sort(compareIds);
}

function isHighPipToken(token: number | null | undefined): boolean {
  return token === 6 || token === 8;
}

/**
 * Advances a deterministic Mulberry32 PRNG state and returns a float in [0, 1).
 */
export function nextRandom(rngState: number): {
  value: number;
  nextState: number;
} {
  let t = ((rngState >>> 0) + 0x6d2b79f5) >>> 0;
  const nextState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextState };
}

/**
 * Generates a deterministic integer in [min, maxInclusive] using Mulberry32.
 */
export function nextInt(
  rngState: number,
  min: number,
  maxInclusive: number,
): { value: number; nextState: number } {
  if (
    !Number.isInteger(min) ||
    !Number.isInteger(maxInclusive) ||
    maxInclusive < min
  ) {
    throw new RangeError(
      `Invalid integer bounds for nextInt: [${min}, ${maxInclusive}]`,
    );
  }
  const { value: rand, nextState } = nextRandom(rngState);
  const span = maxInclusive - min + 1;
  const raw = min + Math.floor(rand * span);
  return {
    value: raw > maxInclusive ? maxInclusive : raw,
    nextState,
  };
}

/**
 * Returns a deterministically Fisher-Yates shuffled copy of `items` using `nextInt`.
 */
export function shuffleWithSeed<T>(
  items: readonly T[],
  rngState: number,
): { items: T[]; nextState: number } {
  const result = items.slice();
  let state = rngState >>> 0;
  for (let i = result.length - 1; i > 0; i -= 1) {
    const step = nextInt(state, 0, i);
    state = step.nextState;
    const j = step.value;
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return { items: result, nextState: state };
}

/**
 * Returns the 6 axial neighbors of a pointy-top hex coordinate `(q, r)`.
 */
export function getAxialNeighbors(q: number, r: number): AxialCoord[] {
  return AXIAL_DIRECTIONS.map((dir) => ({
    q: normZero(q + dir.q),
    r: normZero(r + dir.r),
  }));
}

/**
 * Returns true if two hex tiles share an edge (axial distance === 1).
 */
export function areHexesAdjacent(a: HexTile, b: HexTile): boolean {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  const ds = -(dq + dr);
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(ds)) === 1;
}

function generateAxialCoords(radius: 1 | 2): AxialCoord[] {
  const coords: AxialCoord[] = [];
  for (let r = -radius; r <= radius; r += 1) {
    for (let q = -radius; q <= radius; q += 1) {
      if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= radius) {
        coords.push({ q: normZero(q), r: normZero(r) });
      }
    }
  }
  coords.sort((a, b) => a.r - b.r || a.q - b.q);
  return coords;
}

function countHighPipConflicts(
  hexIds: readonly string[],
  tokens: ReadonlyMap<string, number>,
  neighborsByHexId: ReadonlyMap<string, readonly string[]>,
): number {
  let conflicts = 0;
  for (const hexId of hexIds) {
    if (!isHighPipToken(tokens.get(hexId))) continue;
    const neighbors = neighborsByHexId.get(hexId) ?? [];
    for (const neighborId of neighbors) {
      if (hexId < neighborId && isHighPipToken(tokens.get(neighborId))) {
        conflicts += 1;
      }
    }
  }
  return conflicts;
}

function findIndependentSet(
  candidates: readonly string[],
  startIdx: number,
  needed: number,
  chosen: string[],
  neighborsByHexId: ReadonlyMap<string, readonly string[]>,
): string[] | null {
  if (chosen.length === needed) {
    return chosen.slice();
  }
  if (candidates.length - startIdx < needed - chosen.length) {
    return null;
  }
  for (let i = startIdx; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const neighbors = neighborsByHexId.get(candidate) ?? [];
    const hasAdjacentChosen = chosen.some((id) => neighbors.includes(id));
    if (!hasAdjacentChosen) {
      chosen.push(candidate);
      const solved = findIndependentSet(
        candidates,
        i + 1,
        needed,
        chosen,
        neighborsByHexId,
      );
      if (solved !== null) {
        return solved;
      }
      chosen.pop();
    }
  }
  return null;
}

function resolveHighPipTokens(
  nonDesertHexIds: readonly string[],
  shuffledTokens: readonly number[],
  neighborsByHexId: ReadonlyMap<string, readonly string[]>,
  rngState: number,
): Map<string, number> {
  const tokenMap = new Map<string, number>();
  for (let i = 0; i < nonDesertHexIds.length; i += 1) {
    tokenMap.set(nonDesertHexIds[i], shuffledTokens[i]);
  }

  // Phase 1: deterministically apply conflict-reducing swaps.
  for (let iter = 0; iter < 200; iter += 1) {
    const currentConflicts = countHighPipConflicts(
      nonDesertHexIds,
      tokenMap,
      neighborsByHexId,
    );
    if (currentConflicts === 0) {
      return tokenMap;
    }

    const conflictingHighHexes = nonDesertHexIds.filter((hexId) => {
      if (!isHighPipToken(tokenMap.get(hexId))) return false;
      const neighbors = neighborsByHexId.get(hexId) ?? [];
      return neighbors.some((nb) => isHighPipToken(tokenMap.get(nb)));
    });
    const nonHighHexes = nonDesertHexIds.filter(
      (hexId) => !isHighPipToken(tokenMap.get(hexId)),
    );

    let bestPair: [string, string] | null = null;
    let bestConflicts = currentConflicts;

    for (const u of conflictingHighHexes) {
      const tokenU = tokenMap.get(u)!;
      for (const w of nonHighHexes) {
        const tokenW = tokenMap.get(w)!;
        tokenMap.set(u, tokenW);
        tokenMap.set(w, tokenU);
        const nextConflicts = countHighPipConflicts(
          nonDesertHexIds,
          tokenMap,
          neighborsByHexId,
        );
        tokenMap.set(u, tokenU);
        tokenMap.set(w, tokenW);

        if (nextConflicts < bestConflicts) {
          bestConflicts = nextConflicts;
          bestPair = [u, w];
          if (bestConflicts === 0) break;
        }
      }
      if (bestConflicts === 0) break;
    }

    if (bestPair === null) {
      break;
    }

    const [u, w] = bestPair;
    const tokenU = tokenMap.get(u)!;
    tokenMap.set(u, tokenMap.get(w)!);
    tokenMap.set(w, tokenU);
  }

  if (countHighPipConflicts(nonDesertHexIds, tokenMap, neighborsByHexId) === 0) {
    return tokenMap;
  }

  // Phase 2: guaranteed independent-set fallback for local-minimum shuffles.
  const highTokens: number[] = [];
  const otherTokens: number[] = [];
  for (const hexId of nonDesertHexIds) {
    const token = tokenMap.get(hexId)!;
    if (isHighPipToken(token)) {
      highTokens.push(token);
    } else {
      otherTokens.push(token);
    }
  }

  const offset =
    nonDesertHexIds.length > 0 ? (rngState >>> 0) % nonDesertHexIds.length : 0;
  const rotatedCandidates = [
    ...nonDesertHexIds.slice(offset),
    ...nonDesertHexIds.slice(0, offset),
  ];

  const chosenHighHexes = findIndependentSet(
    rotatedCandidates,
    0,
    highTokens.length,
    [],
    neighborsByHexId,
  );

  if (chosenHighHexes === null) {
    throw new Error("Unable to place 6 and 8 tokens without adjacency.");
  }

  const chosenSet = new Set(chosenHighHexes);
  const resolved = new Map<string, number>();
  for (let i = 0; i < chosenHighHexes.length; i += 1) {
    resolved.set(chosenHighHexes[i], highTokens[i]);
  }
  let otherIdx = 0;
  for (const hexId of nonDesertHexIds) {
    if (!chosenSet.has(hexId)) {
      resolved.set(hexId, otherTokens[otherIdx]);
      otherIdx += 1;
    }
  }

  return resolved;
}

/**
 * Generates a deterministic pointy-top hex board for `"quick"` (radius 1) or `"classic"` (radius 2).
 */
export function generateBoard(
  mode: GameMode,
  seed?: number,
): { board: BoardState; rngState: number } {
  const rawSeed = seed ?? 42;
  let rngState = rawSeed >>> 0 || 1;

  const radius: 1 | 2 = mode === "quick" ? 1 : 2;
  const hexSize = HEX_SIZE;
  const axialCoords = generateAxialCoords(radius);

  const hexes: Record<string, HexTile> = {};
  const vertices: Record<string, VertexNode> = {};
  const vertexList: VertexNode[] = [];
  const edges: Record<string, EdgeNode> = {};

  function getOrCreateVertex(rawX: number, rawY: number): VertexNode {
    let closest: VertexNode | null = null;
    let closestDist = Infinity;

    for (const existing of vertexList) {
      const dist = Math.hypot(existing.x - rawX, existing.y - rawY);
      if (dist <= VERTEX_DEDUP_EPSILON && dist < closestDist) {
        closest = existing;
        closestDist = dist;
      }
    }

    if (closest !== null) {
      return closest;
    }

    const x = normInt(rawX);
    const y = normInt(rawY);
    const id = `v:${x}:${y}`;
    const node: VertexNode = {
      id,
      x,
      y,
      adjacentVertexIds: [],
      adjacentEdgeIds: [],
      adjacentHexIds: [],
      portId: null,
      building: null,
    };
    vertices[id] = node;
    vertexList.push(node);
    return node;
  }

  for (const { q, r } of axialCoords) {
    const hexId = `h:${q}:${r}`;
    const cx = normZero(hexSize * Math.sqrt(3) * (q + r / 2));
    const cy = normZero(hexSize * 1.5 * r);

    const cornerVertexIds: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      const angle = (Math.PI / 180) * (60 * i - 30);
      const rawX = cx + hexSize * Math.cos(angle);
      const rawY = cy + hexSize * Math.sin(angle);
      const vertex = getOrCreateVertex(rawX, rawY);
      vertex.adjacentHexIds.push(hexId);
      cornerVertexIds.push(vertex.id);
    }

    const hexEdgeIds: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      const u = cornerVertexIds[i];
      const v = cornerVertexIds[(i + 1) % 6];
      const [vA, vB]: [string, string] = u < v ? [u, v] : [v, u];
      const edgeId = `e:${vA}|${vB}`;

      let edge = edges[edgeId];
      if (!edge) {
        edge = {
          id: edgeId,
          vertexIds: [vA, vB],
          adjacentHexIds: [],
          portId: null,
          roadOwnerId: null,
        };
        edges[edgeId] = edge;
      }

      edge.adjacentHexIds.push(hexId);
      vertices[vA].adjacentEdgeIds.push(edgeId);
      vertices[vB].adjacentEdgeIds.push(edgeId);
      vertices[vA].adjacentVertexIds.push(vB);
      vertices[vB].adjacentVertexIds.push(vA);

      hexEdgeIds.push(edgeId);
    }

    hexes[hexId] = {
      id: hexId,
      q,
      r,
      cx,
      cy,
      terrain: "desert",
      numberToken: null,
      vertexIds: cornerVertexIds,
      edgeIds: hexEdgeIds,
    };
  }

  // Deduplicate and sort adjacency lists on every vertex and edge.
  for (const vertex of vertexList) {
    vertex.adjacentVertexIds = dedupeAndSortIds(vertex.adjacentVertexIds);
    vertex.adjacentEdgeIds = dedupeAndSortIds(vertex.adjacentEdgeIds);
    vertex.adjacentHexIds = dedupeAndSortIds(vertex.adjacentHexIds);
  }

  for (const edge of Object.values(edges)) {
    edge.adjacentHexIds = dedupeAndSortIds(edge.adjacentHexIds);
  }

  // Build hex-to-hex edge-sharing adjacency map.
  const neighborsByHexId = new Map<string, string[]>();
  for (const hexId of Object.keys(hexes)) {
    neighborsByHexId.set(hexId, []);
  }
  for (const edge of Object.values(edges)) {
    if (edge.adjacentHexIds.length === 2) {
      const [hA, hB] = edge.adjacentHexIds;
      neighborsByHexId.get(hA)!.push(hB);
      neighborsByHexId.get(hB)!.push(hA);
    }
  }
  for (const [hexId, list] of neighborsByHexId.entries()) {
    neighborsByHexId.set(hexId, dedupeAndSortIds(list));
  }

  // Allocate terrains and number tokens.
  const orderedHexIds = axialCoords.map(({ q, r }) => `h:${q}:${r}`);
  let robberHexId = "h:0:0";

  if (mode === "quick") {
    const ringHexIds = orderedHexIds.filter((id) => id !== "h:0:0");
    const shuffledTerrains = shuffleWithSeed(QUICK_RING_TERRAINS, rngState);
    rngState = shuffledTerrains.nextState;

    const shuffledTokens = shuffleWithSeed(QUICK_RING_TOKENS, rngState);
    rngState = shuffledTokens.nextState;

    const resolvedTokens = resolveHighPipTokens(
      ringHexIds,
      shuffledTokens.items,
      neighborsByHexId,
      rngState,
    );

    hexes["h:0:0"].terrain = "desert";
    hexes["h:0:0"].numberToken = null;
    robberHexId = "h:0:0";

    for (let i = 0; i < ringHexIds.length; i += 1) {
      const hexId = ringHexIds[i];
      hexes[hexId].terrain = shuffledTerrains.items[i];
      hexes[hexId].numberToken = resolvedTokens.get(hexId) ?? null;
    }
  } else {
    const shuffledTerrains = shuffleWithSeed(CLASSIC_TERRAINS, rngState);
    rngState = shuffledTerrains.nextState;

    const nonDesertHexIds: string[] = [];
    for (let i = 0; i < orderedHexIds.length; i += 1) {
      const hexId = orderedHexIds[i];
      const terrain = shuffledTerrains.items[i];
      hexes[hexId].terrain = terrain;
      if (terrain === "desert") {
        hexes[hexId].numberToken = null;
        robberHexId = hexId;
      } else {
        nonDesertHexIds.push(hexId);
      }
    }

    const shuffledTokens = shuffleWithSeed(CLASSIC_TOKENS, rngState);
    rngState = shuffledTokens.nextState;

    const resolvedTokens = resolveHighPipTokens(
      nonDesertHexIds,
      shuffledTokens.items,
      neighborsByHexId,
      rngState,
    );

    for (const hexId of nonDesertHexIds) {
      hexes[hexId].numberToken = resolvedTokens.get(hexId) ?? null;
    }
  }

  // Compute coastal ports sorted around board perimeter by atan2(midY, midX).
  const coastalEdges = Object.values(edges)
    .filter((edge) => edge.adjacentHexIds.length === 1)
    .map((edge) => {
      const vA = vertices[edge.vertexIds[0]];
      const vB = vertices[edge.vertexIds[1]];
      const midX = normZero((vA.x + vB.x) / 2);
      const midY = normZero((vA.y + vB.y) / 2);
      return {
        edge,
        midX,
        midY,
        theta: Math.atan2(midY, midX),
      };
    })
    .sort((a, b) => a.theta - b.theta || compareIds(a.edge.id, b.edge.id));

  const portIndices =
    mode === "quick" ? QUICK_PORT_INDICES : CLASSIC_PORT_INDICES;
  const portResources =
    mode === "quick" ? QUICK_PORT_RESOURCES : CLASSIC_PORT_RESOURCES;

  const ports: PortNode[] = portIndices.map((edgeIdx, portIndex) => {
    const selected = coastalEdges[edgeIdx];
    if (!selected) {
      throw new Error(
        `Coastal edge index ${edgeIdx} out of bounds (${coastalEdges.length}).`,
      );
    }

    const { edge, midX, midY } = selected;
    const adjacentHex = hexes[edge.adjacentHexIds[0]];
    const dx = midX - adjacentHex.cx;
    const dy = midY - adjacentHex.cy;
    const length = Math.hypot(dx, dy) || 1;
    const ux = dx / length;
    const uy = dy / length;

    const x = roundTo2(midX + ux * PORT_BADGE_OFFSET);
    const y = roundTo2(midY + uy * PORT_BADGE_OFFSET);
    // Outward angle in degrees pointing perpendicular away from the coastal edge.
    const angle = roundTo2(Math.atan2(uy, ux) * (180 / Math.PI));

    const resource = portResources[portIndex];
    const portId = `port:${portIndex}`;
    const [vAId, vBId] = edge.vertexIds;

    edge.portId = portId;
    vertices[vAId].portId = portId;
    vertices[vBId].portId = portId;

    return {
      id: portId,
      edgeId: edge.id,
      vertexIds: [vAId, vBId],
      resource,
      ratio: resource === "any" ? 3 : 2,
      x,
      y,
      angle,
    };
  });

  const board: BoardState = {
    mode,
    radius,
    hexSize,
    hexes,
    vertices,
    edges,
    ports,
    robberHexId,
  };

  return { board, rngState };
}
