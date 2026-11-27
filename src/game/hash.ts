import { ALL_RESOURCES, type GameState, type Resource } from "./types";

interface CanonicalBuilding {
  vertexId: string;
  type: "settlement" | "city";
  playerId: string;
}

interface CanonicalRoad {
  edgeId: string;
  roadOwnerId: string;
}

interface CanonicalPlayer {
  id: string;
  walletAddress: string | null;
  victoryPoints: number;
  totalVictoryPoints: number;
  settlementsBuilt: number;
  citiesBuilt: number;
  roadsBuilt: number;
  knightsPlayed: number;
  resources: Record<Resource, number>;
}

interface CanonicalMoveLogEntry {
  seq: number;
  turnNumber: number;
  playerId: string;
  type: GameState["moveLog"][number]["type"];
  summary: string;
}

interface CanonicalBoardSnapshot {
  buildings: CanonicalBuilding[];
  largestArmyHolderId: string | null;
  longestRoadHolderId: string | null;
  mode: GameState["mode"];
  moveLog: CanonicalMoveLogEntry[];
  phase: GameState["phase"];
  players: CanonicalPlayer[];
  roads: CanonicalRoad[];
  robberHexId: string;
  seed: number;
  turnNumber: number;
  victoryTarget: number;
  winnerId: string | null;
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function serializeResources(
  hand: GameState["players"][number]["resources"],
): Record<Resource, number> {
  const ordered = {} as Record<Resource, number>;
  for (const resource of ALL_RESOURCES) {
    ordered[resource] = hand[resource] ?? 0;
  }
  return ordered;
}

/**
 * Produces a deterministic, canonical JSON string representation of the authoritative game state.
 */
export function canonicalSerializeState(state: GameState): string {
  const buildings: CanonicalBuilding[] = Object.values(state.board.vertices)
    .filter((vertex) => vertex.building !== null)
    .map((vertex) => ({
      vertexId: vertex.id,
      type: vertex.building!.type,
      playerId: vertex.building!.playerId,
    }))
    .sort((a, b) => compareIds(a.vertexId, b.vertexId));

  const roads: CanonicalRoad[] = Object.values(state.board.edges)
    .filter((edge) => edge.roadOwnerId !== null)
    .map((edge) => ({
      edgeId: edge.id,
      roadOwnerId: edge.roadOwnerId!,
    }))
    .sort((a, b) => compareIds(a.edgeId, b.edgeId));

  const players: CanonicalPlayer[] = state.players
    .slice()
    .sort((a, b) => compareIds(a.id, b.id))
    .map((player) => ({
      id: player.id,
      walletAddress: player.walletAddress ?? null,
      victoryPoints: player.victoryPoints,
      totalVictoryPoints: player.totalVictoryPoints,
      settlementsBuilt: player.settlementsBuilt,
      citiesBuilt: player.citiesBuilt,
      roadsBuilt: player.roadsBuilt,
      knightsPlayed: player.knightsPlayed,
      resources: serializeResources(player.resources),
    }));

  const moveLog: CanonicalMoveLogEntry[] = state.moveLog
    .slice()
    .sort((a, b) => a.seq - b.seq || a.turnNumber - b.turnNumber)
    .map((entry) => ({
      seq: entry.seq,
      turnNumber: entry.turnNumber,
      playerId: entry.playerId,
      type: entry.type,
      summary: entry.summary,
    }));

  const canonical: CanonicalBoardSnapshot = {
    buildings,
    largestArmyHolderId: state.largestArmyHolderId ?? null,
    longestRoadHolderId: state.longestRoadHolderId ?? null,
    mode: state.mode,
    moveLog,
    phase: state.phase,
    players,
    roads,
    robberHexId: state.board.robberHexId,
    seed: state.seed,
    turnNumber: state.turnNumber,
    victoryTarget: state.victoryTarget,
    winnerId: state.winnerId ?? null,
  };

  return JSON.stringify(canonical);
}

/**
 * Computes the 32-byte SHA-256 digest of the canonically serialized GameState using Web Crypto.
 */
export async function computeBoardHash(state: GameState): Promise<Uint8Array> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error(
      "Web Crypto API (globalThis.crypto.subtle) is unavailable to compute board hash.",
    );
  }

  const encoded = new TextEncoder().encode(canonicalSerializeState(state));
  const buffer = new ArrayBuffer(encoded.byteLength);
  new Uint8Array(buffer).set(encoded);

  const digest = await subtle.digest("SHA-256", buffer);
  return new Uint8Array(digest);
}

/**
 * Formats a 32-byte board hash as a 64-character lowercase hexadecimal string.
 */
export function boardHashToHex(hash: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < hash.length; i += 1) {
    hex += hash[i].toString(16).padStart(2, "0");
  }
  return hex;
}

/**
 * Converts a Uint8Array board hash into a plain array of byte integers (0-255).
 */
export function boardHashToNumberArray(hash: Uint8Array): number[] {
  return Array.from(hash);
}
