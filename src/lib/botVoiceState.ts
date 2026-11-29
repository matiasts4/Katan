/**
 * Rebuilds the `gameState` sent to POST /api/bot-voice from validated parts
 * (security review N-03 / N-09, audit A-03).
 *
 * Everything the bot reads can end up spoken by ElevenLabs or drive the
 * longest-road search, so nothing is taken from the client as-is: the board
 * topology is regenerated from `mode` + `seed`, numbers must be bounded
 * integers, ids must be plain identifiers, and names are sanitized.
 */
import { generateBoard } from "@/game/coordinates";
import {
  ALL_RESOURCES,
  type DevCardInstance,
  type DevCardType,
  type GameMode,
  type GamePhase,
  type GameState,
  type PlayerState,
  type ResourceHand,
  type SetupStep,
  type SubPhase,
  type TradeProposal,
  type TurnPhase,
} from "@/game/types";
import { sanitizePlayerName } from "@/lib/botVoiceGuards";

export type NormalizeBotVoiceStateResult =
  | { ok: true; state: GameState }
  | { ok: false; error: string };

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const DEV_CARD_TYPES: readonly DevCardType[] = [
  "knight",
  "road_building",
  "year_of_plenty",
  "monopoly",
  "victory_point",
];
const PHASES: readonly GamePhase[] = ["setup", "playing", "finished"];
const TURN_PHASES: readonly TurnPhase[] = ["roll", "main"];
const SUB_PHASES: readonly SubPhase[] = [
  "none",
  "discard",
  "move_robber",
  "steal_resource",
  "road_building",
];
const TRADE_STATUSES: readonly TradeProposal["status"][] = [
  "open",
  "accepted",
  "rejected",
  "cancelled",
];

class InvalidState extends Error {}

type Obj = Record<string, unknown>;

function isObj(value: unknown): value is Obj {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(message: string): never {
  throw new InvalidState(message);
}

function int(value: unknown, min: number, max: number, field: string): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  ) {
    fail(`${field} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

function bool(value: unknown, field: string, fallback?: boolean): boolean {
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== "boolean") fail(`${field} must be a boolean.`);
  return value;
}

function id(value: unknown, field: string): string {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) {
    fail(`${field} must be a plain identifier.`);
  }
  return value;
}

function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    fail(`${field} has an unsupported value.`);
  }
  return value as T;
}

function playerRef(
  value: unknown,
  ids: Set<string>,
  field: string,
): string | null {
  if (value === null || value === undefined) return null;
  const ref = id(value, field);
  if (!ids.has(ref)) fail(`${field} must reference a player in the match.`);
  return ref;
}

function hand(value: unknown, field: string, partial: boolean): Partial<ResourceHand> {
  if (!isObj(value)) fail(`${field} must be an object.`);
  const result: Partial<ResourceHand> = {};
  for (const key of Object.keys(value)) {
    if (!(ALL_RESOURCES as readonly string[]).includes(key)) {
      fail(`${field} has an unknown resource.`);
    }
  }
  for (const resource of ALL_RESOURCES) {
    if (value[resource] === undefined && partial) continue;
    result[resource] = int(value[resource], 0, 19, `${field}.${resource}`);
  }
  return result;
}

function devCards(value: unknown, field: string): DevCardInstance[] {
  if (!Array.isArray(value) || value.length > 25) {
    fail(`${field} must be an array of at most 25 cards.`);
  }
  return value.map((card, i) => {
    if (!isObj(card)) fail(`${field}[${i}] must be an object.`);
    return {
      id: id(card.id, `${field}[${i}].id`),
      type: oneOf(card.type, DEV_CARD_TYPES, `${field}[${i}].type`),
      boughtTurn: int(card.boughtTurn, 0, 100_000, `${field}[${i}].boughtTurn`),
      played: bool(card.played, `${field}[${i}].played`),
    };
  });
}

function player(value: unknown, index: number): PlayerState {
  const field = `players[${index}]`;
  if (!isObj(value)) fail(`${field} must be an object.`);
  const wallet =
    typeof value.walletAddress === "string" && value.walletAddress.length <= 64
      ? value.walletAddress
      : undefined;
  return {
    id: id(value.id, `${field}.id`),
    name: sanitizePlayerName(value.name),
    color:
      typeof value.color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(value.color)
        ? value.color
        : "#888888",
    isBot: bool(value.isBot, `${field}.isBot`, false),
    ...(wallet ? { walletAddress: wallet } : {}),
    resources: hand(value.resources, `${field}.resources`, false) as ResourceHand,
    devCards: devCards(value.devCards, `${field}.devCards`),
    knightsPlayed: int(value.knightsPlayed, 0, 14, `${field}.knightsPlayed`),
    settlementsBuilt: int(value.settlementsBuilt, 0, 5, `${field}.settlementsBuilt`),
    citiesBuilt: int(value.citiesBuilt, 0, 4, `${field}.citiesBuilt`),
    roadsBuilt: int(value.roadsBuilt, 0, 15, `${field}.roadsBuilt`),
    victoryPoints: int(value.victoryPoints, 0, 30, `${field}.victoryPoints`),
    totalVictoryPoints: int(value.totalVictoryPoints, 0, 30, `${field}.totalVictoryPoints`),
    longestRoadLength: int(value.longestRoadLength, 0, 15, `${field}.longestRoadLength`),
  };
}

export function normalizeTradeProposal(
  value: unknown,
  ids: Set<string>,
  field = "proposedTrade",
): TradeProposal {
  if (!isObj(value)) fail(`${field} must be an object.`);
  const proposerId = playerRef(value.proposerId, ids, `${field}.proposerId`);
  if (!proposerId) fail(`${field}.proposerId is required.`);
  return {
    id: typeof value.id === "string" && ID_PATTERN.test(value.id) ? value.id : "trade",
    proposerId,
    targetPlayerId: playerRef(value.targetPlayerId, ids, `${field}.targetPlayerId`),
    give: hand(value.give, `${field}.give`, true),
    receive: hand(value.receive, `${field}.receive`, true),
    status:
      value.status === undefined
        ? "open"
        : oneOf(value.status, TRADE_STATUSES, `${field}.status`),
    createdTurn:
      value.createdTurn === undefined
        ? 0
        : int(value.createdTurn, 0, 100_000, `${field}.createdTurn`),
  };
}

function setupStep(value: unknown): SetupStep | null {
  if (value === null || value === undefined) return null;
  if (!isObj(value)) fail("setupStep must be an object or null.");
  return {
    round: int(value.round, 1, 2, "setupStep.round") as 1 | 2,
    expecting: oneOf(value.expecting, ["settlement", "road"] as const, "setupStep.expecting"),
    lastSettlementVertexId:
      value.lastSettlementVertexId === null || value.lastSettlementVertexId === undefined
        ? null
        : id(value.lastSettlementVertexId, "setupStep.lastSettlementVertexId"),
  };
}

function build(raw: unknown): GameState {
  if (!isObj(raw)) fail("gameState must be an object.");
  const mode = oneOf<GameMode>(raw.mode, ["quick", "classic"], "mode");
  const seed = int(raw.seed, 0, 0xffffffff, "seed");

  if (!Array.isArray(raw.players) || raw.players.length < 1 || raw.players.length > 4) {
    fail("players must contain between 1 and 4 players.");
  }
  const players = raw.players.map(player);
  const ids = new Set(players.map((p) => p.id));
  if (ids.size !== players.length) fail("player ids must be unique.");

  // Canonical topology from mode + seed; only per-id ownership comes from the client.
  const { board } = generateBoard(mode, seed);
  const clientBoard = isObj(raw.board) ? raw.board : {};
  const clientVertices = isObj(clientBoard.vertices) ? clientBoard.vertices : {};
  const clientEdges = isObj(clientBoard.edges) ? clientBoard.edges : {};

  for (const vertex of Object.values(board.vertices)) {
    const candidate = clientVertices[vertex.id];
    const building = isObj(candidate) ? candidate.building : null;
    vertex.building =
      isObj(building) &&
      (building.type === "settlement" || building.type === "city") &&
      typeof building.playerId === "string" &&
      ids.has(building.playerId)
        ? { type: building.type, playerId: building.playerId }
        : null;
  }
  for (const edge of Object.values(board.edges)) {
    const candidate = clientEdges[edge.id];
    const owner = isObj(candidate) ? candidate.roadOwnerId : null;
    edge.roadOwnerId = typeof owner === "string" && ids.has(owner) ? owner : null;
  }
  if (typeof clientBoard.robberHexId === "string" && board.hexes[clientBoard.robberHexId]) {
    board.robberHexId = clientBoard.robberHexId;
  }

  const pendingDiscards: Record<string, number> = {};
  if (isObj(raw.pendingDiscards)) {
    for (const [key, amount] of Object.entries(raw.pendingDiscards)) {
      const ref = playerRef(key, ids, "pendingDiscards key");
      if (ref) pendingDiscards[ref] = int(amount, 0, 95, `pendingDiscards.${ref}`);
    }
  }

  const lastDice = Array.isArray(raw.lastDice)
    ? ([int(raw.lastDice[0], 1, 6, "lastDice[0]"), int(raw.lastDice[1], 1, 6, "lastDice[1]")] as [number, number])
    : null;

  const devCardDeck = Array.isArray(raw.devCardDeck) && raw.devCardDeck.length <= 25
    ? raw.devCardDeck.map((t, i) => oneOf(t, DEV_CARD_TYPES, `devCardDeck[${i}]`))
    : fail("devCardDeck must be an array of at most 25 cards.");

  const stealCandidates = Array.isArray(raw.stealCandidates)
    ? raw.stealCandidates.map((c, i) => playerRef(c, ids, `stealCandidates[${i}]`) as string)
    : [];

  return {
    mode,
    seed,
    victoryTarget: mode === "quick" ? 5 : 10,
    phase: oneOf(raw.phase, PHASES, "phase"),
    setupStep: setupStep(raw.setupStep),
    turnPhase: oneOf(raw.turnPhase, TURN_PHASES, "turnPhase"),
    subPhase: oneOf(raw.subPhase, SUB_PHASES, "subPhase"),
    turnNumber: int(raw.turnNumber, 0, 100_000, "turnNumber"),
    currentPlayerIndex: int(raw.currentPlayerIndex, 0, players.length - 1, "currentPlayerIndex"),
    lastDice,
    board,
    players,
    devCardDeck,
    devCardPlayedThisTurn: bool(raw.devCardPlayedThisTurn, "devCardPlayedThisTurn", false),
    tradeProposedThisTurn: bool(raw.tradeProposedThisTurn, "tradeProposedThisTurn", false),
    freeRoadsRemaining: int(raw.freeRoadsRemaining ?? 0, 0, 2, "freeRoadsRemaining"),
    pendingDiscards,
    stealCandidates,
    activeTradeOffer:
      raw.activeTradeOffer === null || raw.activeTradeOffer === undefined
        ? null
        : normalizeTradeProposal(raw.activeTradeOffer, ids, "activeTradeOffer"),
    longestRoadHolderId: playerRef(raw.longestRoadHolderId, ids, "longestRoadHolderId"),
    longestRoadLength: int(raw.longestRoadLength ?? 0, 0, 15, "longestRoadLength"),
    largestArmyHolderId: playerRef(raw.largestArmyHolderId, ids, "largestArmyHolderId"),
    largestArmyCount: int(raw.largestArmyCount ?? 0, 0, 14, "largestArmyCount"),
    winnerId: playerRef(raw.winnerId, ids, "winnerId"),
    moveLog: [],
    rngState: int(raw.rngState ?? 1, 0, 0xffffffff, "rngState"),
  };
}

export function normalizeBotVoiceState(raw: unknown): NormalizeBotVoiceStateResult {
  try {
    return { ok: true, state: build(raw) };
  } catch (error) {
    if (error instanceof InvalidState) {
      return { ok: false, error: error.message };
    }
    throw error;
  }
}

/** Validates a trade proposal against the normalized players. */
export function normalizeBotVoiceTrade(
  raw: unknown,
  state: GameState,
): { ok: true; trade: TradeProposal } | { ok: false; error: string } {
  try {
    return {
      ok: true,
      trade: normalizeTradeProposal(raw, new Set(state.players.map((p) => p.id))),
    };
  } catch (error) {
    if (error instanceof InvalidState) return { ok: false, error: error.message };
    throw error;
  }
}
