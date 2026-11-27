export type GameMode = "quick" | "classic";

export type Resource = "wood" | "brick" | "wheat" | "sheep" | "ore";

export const ALL_RESOURCES: readonly Resource[] = [
  "wood",
  "brick",
  "wheat",
  "sheep",
  "ore",
] as const;

export type TerrainType = Resource | "desert";

export type DevCardType =
  | "knight"
  | "road_building"
  | "year_of_plenty"
  | "monopoly"
  | "victory_point";

export type PortResource = Resource | "any";

export const RESOURCE_TO_ANCHOR_INDEX: Record<Resource, 0 | 1 | 2 | 3 | 4> = {
  wood: 0,
  brick: 1,
  wheat: 2,
  sheep: 3,
  ore: 4,
};

export const ANCHOR_INDEX_TO_RESOURCE: Record<0 | 1 | 2 | 3 | 4, Resource> = {
  0: "wood",
  1: "brick",
  2: "wheat",
  3: "sheep",
  4: "ore",
};

export const VICTORY_TARGET: Record<GameMode, number> = {
  quick: 5,
  classic: 10,
};

export const HEX_SIZE = 60;

export const BUILD_LIMITS = {
  settlement: 5,
  city: 4,
  road: 15,
} as const;

export type ResourceHand = Record<Resource, number>;

export const BUILD_COSTS: Record<
  "road" | "settlement" | "city" | "dev_card",
  Partial<ResourceHand>
> = {
  road: { wood: 1, brick: 1 },
  settlement: { wood: 1, brick: 1, wheat: 1, sheep: 1 },
  city: { wheat: 2, ore: 3 },
  dev_card: { wheat: 1, sheep: 1, ore: 1 },
};

export const PIP_COUNT: Record<number, number> = {
  2: 1,
  3: 2,
  4: 3,
  5: 4,
  6: 5,
  8: 5,
  9: 4,
  10: 3,
  11: 2,
  12: 1,
};

export interface AxialCoord {
  q: number;
  r: number;
}

export interface HexTile {
  id: string;
  q: number;
  r: number;
  cx: number;
  cy: number;
  terrain: TerrainType;
  numberToken: number | null;
  vertexIds: string[];
  edgeIds: string[];
}

export interface VertexBuilding {
  type: "settlement" | "city";
  playerId: string;
}

export interface VertexNode {
  id: string;
  x: number;
  y: number;
  adjacentVertexIds: string[];
  adjacentEdgeIds: string[];
  adjacentHexIds: string[];
  portId: string | null;
  building: VertexBuilding | null;
}

export interface EdgeNode {
  id: string;
  vertexIds: [string, string];
  adjacentHexIds: string[];
  portId: string | null;
  roadOwnerId: string | null;
}

export interface PortNode {
  id: string;
  edgeId: string;
  vertexIds: [string, string];
  resource: PortResource;
  ratio: 2 | 3;
  x: number;
  y: number;
  angle: number;
}

export interface BoardState {
  mode: GameMode;
  radius: 1 | 2;
  hexSize: number;
  hexes: Record<string, HexTile>;
  vertices: Record<string, VertexNode>;
  edges: Record<string, EdgeNode>;
  ports: PortNode[];
  robberHexId: string;
}

export interface DevCardInstance {
  id: string;
  type: DevCardType;
  boughtTurn: number;
  played: boolean;
}

export interface PlayerConfig {
  id: string;
  name: string;
  color: string;
  isBot?: boolean;
  walletAddress?: string;
}

export interface PlayerState extends PlayerConfig {
  resources: ResourceHand;
  devCards: DevCardInstance[];
  knightsPlayed: number;
  settlementsBuilt: number;
  citiesBuilt: number;
  roadsBuilt: number;
  /** Publicly visible victory points (excludes unrevealed VP dev cards). */
  victoryPoints: number;
  /** Total victory points (public VP + hidden VP dev cards). */
  totalVictoryPoints: number;
  longestRoadLength: number;
}

export interface TradeProposal {
  id: string;
  proposerId: string;
  targetPlayerId: string | null;
  give: Partial<ResourceHand>;
  receive: Partial<ResourceHand>;
  status: "open" | "accepted" | "rejected" | "cancelled";
  solanaTradePda?: string;
  txSignature?: string;
  createdTurn: number;
}

export interface MoveLogEntry {
  seq: number;
  turnNumber: number;
  playerId: string;
  type: GameAction["type"];
  summary: string;
  payload?: Record<string, unknown>;
}

export interface SetupStep {
  round: 1 | 2;
  expecting: "settlement" | "road";
  lastSettlementVertexId: string | null;
}

export type GamePhase = "setup" | "playing" | "finished";
export type TurnPhase = "roll" | "main";
export type SubPhase =
  | "none"
  | "discard"
  | "move_robber"
  | "steal_resource"
  | "road_building";

export interface GameState {
  mode: GameMode;
  seed: number;
  victoryTarget: number;
  phase: GamePhase;
  setupStep: SetupStep | null;
  turnPhase: TurnPhase;
  subPhase: SubPhase;
  turnNumber: number;
  currentPlayerIndex: number;
  lastDice: [number, number] | null;
  board: BoardState;
  players: PlayerState[];
  devCardDeck: DevCardType[];
  devCardPlayedThisTurn: boolean;
  tradeProposedThisTurn: boolean;
  freeRoadsRemaining: number;
  pendingDiscards: Record<string, number>;
  stealCandidates: string[];
  activeTradeOffer: TradeProposal | null;
  longestRoadHolderId: string | null;
  longestRoadLength: number;
  largestArmyHolderId: string | null;
  largestArmyCount: number;
  winnerId: string | null;
  moveLog: MoveLogEntry[];
  rngState: number;
}

export type GameAction =
  | {
      type: "ROLL_DICE";
      playerId: string;
      dice?: [number, number];
    }
  | {
      type: "BUILD_SETTLEMENT";
      playerId: string;
      vertexId: string;
    }
  | {
      type: "BUILD_ROAD";
      playerId: string;
      edgeId: string;
    }
  | {
      type: "BUILD_CITY";
      playerId: string;
      vertexId: string;
    }
  | {
      type: "BANK_TRADE";
      playerId: string;
      giveResource: Resource;
      giveAmount: number;
      receiveResource: Resource;
      receiveAmount?: number;
    }
  | {
      type: "PROPOSE_TRADE";
      playerId: string;
      targetPlayerId: string | null;
      give: Partial<ResourceHand>;
      receive: Partial<ResourceHand>;
      solanaTradePda?: string;
      txSignature?: string;
    }
  | {
      type: "ACCEPT_TRADE";
      playerId: string;
      tradeId?: string;
      solanaTradePda?: string;
      txSignature?: string;
    }
  | {
      type: "REJECT_TRADE";
      playerId: string;
      tradeId?: string;
    }
  | {
      type: "CANCEL_TRADE";
      playerId: string;
      tradeId?: string;
    }
  | {
      type: "DISCARD_RESOURCES";
      playerId: string;
      resources: Partial<ResourceHand>;
    }
  | {
      type: "MOVE_ROBBER";
      playerId: string;
      hexId: string;
      victimId?: string | null;
      stolenResource?: Resource;
    }
  | {
      type: "STEAL_RESOURCE";
      playerId: string;
      victimId: string;
      stolenResource?: Resource;
    }
  | {
      type: "BUY_DEV_CARD";
      playerId: string;
    }
  | {
      type: "PLAY_DEV_CARD";
      playerId: string;
      cardId?: string;
      cardType: DevCardType;
      resources?: [Resource, Resource];
      resource?: Resource;
    }
  | {
      type: "END_TURN";
      playerId: string;
    };

export type BotVoiceEventType = "turn" | "trade_proposal" | "robber" | "victory";

export interface TradeEvaluation {
  accept: boolean;
  reason: string;
  counterOffer?: {
    give: Partial<ResourceHand>;
    receive: Partial<ResourceHand>;
  };
  spanishLine: string;
}

export interface BotDecision {
  action: GameAction;
  reasoning: string;
  spanishLine: string;
}

export interface BotVoiceRequest {
  gameState: GameState;
  eventType: BotVoiceEventType;
  proposedTrade?: TradeProposal;
  botPlayerId?: string;
  voiceId?: string;
}

export interface BotVoiceResponse {
  audioBase64: string | null;
  mimeType: "audio/mpeg";
  transcript: string;
  botAction: GameAction | null;
  tradeEvaluation?: TradeEvaluation;
  fallbackUsed: boolean;
}

export interface RealtimeGameEvent {
  type: "GAME_ACTION";
  actorWallet: string;
  action: GameAction;
  txSignature?: string;
  sentAt?: string;
}

export class GameRuleError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "GameRuleError";
  }
}

export function createEmptyHand(): ResourceHand {
  return {
    wood: 0,
    brick: 0,
    wheat: 0,
    sheep: 0,
    ore: 0,
  };
}

export function totalResources(hand: Partial<ResourceHand>): number {
  let sum = 0;
  for (const resource of ALL_RESOURCES) {
    sum += hand[resource] ?? 0;
  }
  return sum;
}

export function cloneHand(hand: ResourceHand): ResourceHand {
  return {
    wood: hand.wood,
    brick: hand.brick,
    wheat: hand.wheat,
    sheep: hand.sheep,
    ore: hand.ore,
  };
}
