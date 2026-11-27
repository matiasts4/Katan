export type GameMode = "quick" | "classic";

export type Resource = "wood" | "brick" | "wheat" | "sheep" | "ore";

export type Terrain = Resource | "desert";

export const RESOURCES: readonly Resource[] = [
  "wood",
  "brick",
  "wheat",
  "sheep",
  "ore",
] as const;

export const RESOURCE_INDEX: Record<Resource, 0 | 1 | 2 | 3 | 4> = {
  wood: 0,
  brick: 1,
  wheat: 2,
  sheep: 3,
  ore: 4,
};

export const RESOURCE_LABELS_ES: Record<Resource, string> = {
  wood: "Madera",
  brick: "Ladrillo",
  wheat: "Trigo",
  sheep: "Oveja",
  ore: "Mineral",
};

export const TERRAIN_LABELS_ES: Record<Terrain, string> = {
  ...RESOURCE_LABELS_ES,
  desert: "Desierto",
};

export const BUILD_COSTS: Record<
  "road" | "settlement" | "city" | "devCard",
  Partial<Record<Resource, number>>
> = {
  road: { wood: 1, brick: 1 },
  settlement: { wood: 1, brick: 1, wheat: 1, sheep: 1 },
  city: { wheat: 2, ore: 3 },
  devCard: { wheat: 1, sheep: 1, ore: 1 },
};

export interface HexTile {
  id: string;
  q: number;
  r: number;
  cx: number;
  cy: number;
  terrain: Terrain;
  numberToken: number | null;
  hasRobber: boolean;
}

export interface Vertex {
  id: string;
  x: number;
  y: number;
  adjacentHexIds: string[];
  adjacentVertexIds: string[];
  adjacentEdgeIds: string[];
  ownerId: string | null;
  building: "settlement" | "city" | null;
  port: "3:1" | Resource | null;
}

export interface Edge {
  id: string;
  vA: string;
  vB: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  ownerId: string | null;
}

export interface PlayerConfig {
  id: string;
  name: string;
  wallet: string | null;
  color: string;
  isBot: boolean;
}

export interface PlayerState {
  id: string;
  name: string;
  wallet: string | null;
  color: string;
  isBot: boolean;
  resources: Record<Resource, number>;
  victoryPoints: number;
  settlementsBuilt: number;
  citiesBuilt: number;
  roadsBuilt: number;
  knightsPlayed: number;
}

export interface TradeProposal {
  id: string;
  proposerId: string;
  giveResource: Resource;
  giveAmount: number;
  wantResource: Resource;
  wantAmount: number;
  status: "open" | "accepted" | "rejected";
  onChainTradePda?: string;
}

export type GamePhase = "setup" | "roll" | "main" | "robber" | "finished";

export type GameAction =
  | { type: "ROLL_DICE"; playerId: string; dice?: [number, number] }
  | { type: "BUILD_SETTLEMENT"; playerId: string; vertexId: string }
  | { type: "BUILD_ROAD"; playerId: string; edgeId: string }
  | { type: "UPGRADE_CITY"; playerId: string; vertexId: string }
  | {
      type: "BANK_TRADE";
      playerId: string;
      giveResource: Resource;
      wantResource: Resource;
    }
  | {
      type: "PROPOSE_TRADE";
      playerId: string;
      giveResource: Resource;
      giveAmount: number;
      wantResource: Resource;
      wantAmount: number;
      onChainTradePda?: string;
    }
  | {
      type: "ACCEPT_TRADE";
      playerId: string;
      tradeId: string;
      onChainTradePda?: string;
    }
  | { type: "MOVE_ROBBER"; playerId: string; hexId: string; victimId?: string }
  | { type: "END_TURN"; playerId: string };

export interface GameLogEntry {
  id: string;
  turn: number;
  actorName: string;
  message: string;
  txSignature?: string;
}

export interface GameState {
  mode: GameMode;
  targetVp: 5 | 10;
  turn: number;
  phase: GamePhase;
  currentPlayerIndex: number;
  lastDice: [number, number] | null;
  hexes: HexTile[];
  vertices: Record<string, Vertex>;
  edges: Record<string, Edge>;
  players: PlayerState[];
  winnerId: string | null;
  longestRoadOwnerId: string | null;
  largestArmyOwnerId: string | null;
  pendingTrade: TradeProposal | null;
  log: GameLogEntry[];
  matchPda?: string;
  stakeLamports?: number;
}

export interface BotVoiceRequest {
  gameState: GameState;
  eventType: "turn" | "trade_proposal" | "robber" | "victory";
  proposedTrade?: TradeProposal;
}

export interface BotVoiceResponse {
  audioBase64: string | null;
  mimeType: "audio/mpeg";
  transcript: string;
  botAction: GameAction | null;
}

/** Frozen seam interface that Dev B's pure engine implements and Dev A's UI consumes. */
export interface HexGameEngine {
  createInitialState: (
    mode: GameMode,
    players: PlayerConfig[],
    options?: { matchPda?: string; stakeLamports?: number }
  ) => GameState;
  applyAction: (state: GameState, action: GameAction) => GameState;
  getValidPlacements: (
    state: GameState,
    playerId: string
  ) => { vertices: string[]; edges: string[] };
  computeBoardHash: (state: GameState) => Promise<Uint8Array>;
}
