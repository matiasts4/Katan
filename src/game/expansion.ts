import { nextInt, shuffleWithSeed } from "./coordinates";
import {
  ALL_RESOURCES,
  BUILD_COSTS,
  BUILD_LIMITS,
  type BoardState,
  type DevCardInstance,
  type DevCardType,
  type EdgeNode,
  type GameAction,
  type GameMode,
  GameRuleError,
  type GameState,
  type PlayerState,
  type PortNode,
  type Resource,
  type ResourceHand,
  cloneHand,
  totalResources,
} from "./types";

const DEV_CARD_COUNTS: Record<GameMode, Record<DevCardType, number>> = {
  classic: {
    knight: 14,
    road_building: 2,
    year_of_plenty: 2,
    monopoly: 2,
    victory_point: 5,
  },
  quick: {
    knight: 5,
    road_building: 2,
    year_of_plenty: 2,
    monopoly: 1,
    victory_point: 2,
  },
};

const DEV_CARD_TYPE_ORDER: readonly DevCardType[] = [
  "knight",
  "road_building",
  "year_of_plenty",
  "monopoly",
  "victory_point",
];

const LONGEST_ROAD_MIN = 5;
const LARGEST_ARMY_MIN = 3;

function isValidResource(value: unknown): value is Resource {
  return (
    typeof value === "string" &&
    (ALL_RESOURCES as readonly string[]).includes(value)
  );
}

function assertPlayingPhase(state: GameState): void {
  if (state.phase !== "playing") {
    throw new GameRuleError(
      "INVALID_PHASE",
      `Action is only allowed during "playing" phase (current: "${state.phase}").`,
    );
  }
}

function assertActivePlayer(
  state: GameState,
  playerId: string,
): { player: PlayerState; playerIndex: number } {
  const player = state.players[state.currentPlayerIndex];
  if (!player || player.id !== playerId) {
    throw new GameRuleError(
      "NOT_ACTIVE_PLAYER",
      `Player "${playerId}" is not the active player.`,
    );
  }
  return { player, playerIndex: state.currentPlayerIndex };
}

function deductCost(
  hand: ResourceHand,
  cost: Partial<ResourceHand>,
): ResourceHand {
  const next = cloneHand(hand);
  for (const resource of ALL_RESOURCES) {
    const needed = cost[resource] ?? 0;
    if (next[resource] < needed) {
      throw new GameRuleError(
        "INSUFFICIENT_RESOURCES",
        `Insufficient ${resource}: need ${needed}, have ${next[resource]}.`,
      );
    }
    next[resource] -= needed;
  }
  return next;
}

function replacePlayerAt(
  players: readonly PlayerState[],
  index: number,
  updated: PlayerState,
): PlayerState[] {
  return players.map((player, i) => (i === index ? updated : player));
}

function stealOneResource(
  state: GameState,
  thiefIndex: number,
  victimIndex: number,
  stolenResource?: Resource,
): { players: PlayerState[]; rngState: number } {
  const thief = state.players[thiefIndex];
  const victim = state.players[victimIndex];
  if (!thief || !victim || thiefIndex === victimIndex) {
    throw new GameRuleError(
      "INVALID_STEAL_VICTIM",
      "Invalid thief or victim player.",
    );
  }

  let chosen: Resource;
  let nextRngState = state.rngState;

  if (stolenResource !== undefined) {
    if (!isValidResource(stolenResource)) {
      throw new GameRuleError(
        "INVALID_RESOURCE",
        `Invalid resource "${String(stolenResource)}".`,
      );
    }
    if (victim.resources[stolenResource] <= 0) {
      throw new GameRuleError(
        "VICTIM_LACKS_RESOURCE",
        `Victim "${victim.id}" does not hold any ${stolenResource}.`,
      );
    }
    chosen = stolenResource;
  } else {
    const cards: Resource[] = [];
    for (const resource of ALL_RESOURCES) {
      const count = victim.resources[resource];
      for (let i = 0; i < count; i += 1) {
        cards.push(resource);
      }
    }
    if (cards.length === 0) {
      throw new GameRuleError(
        "VICTIM_HAS_NO_CARDS",
        `Victim "${victim.id}" has no resources to steal.`,
      );
    }
    const draw = nextInt(state.rngState, 0, cards.length - 1);
    chosen = cards[draw.value];
    nextRngState = draw.nextState;
  }

  const nextVictimHand = cloneHand(victim.resources);
  nextVictimHand[chosen] -= 1;

  const nextThiefHand = cloneHand(thief.resources);
  nextThiefHand[chosen] += 1;

  const nextPlayers = state.players.map((player, index) => {
    if (index === victimIndex) {
      return { ...player, resources: nextVictimHand };
    }
    if (index === thiefIndex) {
      return { ...player, resources: nextThiefHand };
    }
    return player;
  });

  return { players: nextPlayers, rngState: nextRngState };
}

/**
 * Builds and deterministically shuffles the development card deck for a game mode.
 */
export function createDevCardDeck(
  mode: GameMode,
  rngState: number,
): { deck: DevCardType[]; rngState: number } {
  const counts = DEV_CARD_COUNTS[mode];
  const cards: DevCardType[] = [];
  for (const cardType of DEV_CARD_TYPE_ORDER) {
    const count = counts[cardType];
    for (let i = 0; i < count; i += 1) {
      cards.push(cardType);
    }
  }
  const { items, nextState } = shuffleWithSeed(cards, rngState);
  return { deck: items, rngState: nextState };
}

/**
 * Returns the best maritime trade ratio (2:1, 3:1, or 4:1) for a player giving `giveResource`.
 */
export function getPlayerTradeRate(
  state: GameState,
  playerId: string,
  giveResource: Resource,
): 2 | 3 | 4 {
  const portsById = new Map<string, PortNode>();
  for (const port of state.board.ports) {
    portsById.set(port.id, port);
  }

  let bestRate: 2 | 3 | 4 = 4;
  for (const vertex of Object.values(state.board.vertices)) {
    if (vertex.building?.playerId !== playerId || vertex.portId === null) {
      continue;
    }
    const port = portsById.get(vertex.portId);
    if (!port) {
      continue;
    }
    if (port.resource === giveResource) {
      return 2;
    }
    if (port.resource === "any") {
      bestRate = 3;
    }
  }

  return bestRate;
}

/**
 * Starts the robber resolution sequence after a 7 is rolled, queuing discards for hands > 7.
 */
export function initiateRobberPhase(state: GameState): GameState {
  const pendingDiscards: Record<string, number> = {};
  for (const player of state.players) {
    const total = totalResources(player.resources);
    if (total > 7) {
      pendingDiscards[player.id] = Math.floor(total / 2);
    }
  }

  const hasPending = Object.keys(pendingDiscards).length > 0;
  return {
    ...state,
    subPhase: hasPending ? "discard" : "move_robber",
    pendingDiscards,
    stealCandidates: [],
  };
}

/**
 * Validates and applies a player's robber discard selection, advancing to `move_robber` once done.
 */
export function handleDiscardResources(
  state: GameState,
  action: Extract<GameAction, { type: "DISCARD_RESOURCES" }>,
): GameState {
  assertPlayingPhase(state);
  if (state.subPhase !== "discard") {
    throw new GameRuleError(
      "INVALID_SUBPHASE",
      `Cannot discard resources during subPhase "${state.subPhase}".`,
    );
  }

  const requiredDiscard = state.pendingDiscards[action.playerId];
  if (!requiredDiscard || requiredDiscard <= 0) {
    throw new GameRuleError(
      "NO_DISCARD_PENDING",
      `Player "${action.playerId}" does not have a pending discard.`,
    );
  }

  const playerIndex = state.players.findIndex((p) => p.id === action.playerId);
  if (playerIndex === -1) {
    throw new GameRuleError(
      "PLAYER_NOT_FOUND",
      `Player "${action.playerId}" not found.`,
    );
  }
  const player = state.players[playerIndex];

  for (const key of Object.keys(action.resources)) {
    if (!isValidResource(key)) {
      throw new GameRuleError(
        "INVALID_RESOURCE",
        `Invalid resource key "${key}" in discard payload.`,
      );
    }
  }

  const nextHand = cloneHand(player.resources);
  let submittedTotal = 0;

  for (const resource of ALL_RESOURCES) {
    const rawCount = action.resources[resource];
    if (
      rawCount !== undefined &&
      (typeof rawCount !== "number" || !Number.isInteger(rawCount) || rawCount < 0)
    ) {
      throw new GameRuleError(
        "INVALID_DISCARD_AMOUNT",
        `Discard count for ${resource} must be a non-negative integer.`,
      );
    }
    const count = rawCount ?? 0;
    if (nextHand[resource] < count) {
      throw new GameRuleError(
        "INSUFFICIENT_RESOURCES",
        `Player "${action.playerId}" cannot discard ${count} ${resource} (owns ${nextHand[resource]}).`,
      );
    }
    nextHand[resource] -= count;
    submittedTotal += count;
  }

  if (submittedTotal !== requiredDiscard) {
    throw new GameRuleError(
      "INVALID_DISCARD_TOTAL",
      `Player "${action.playerId}" must discard exactly ${requiredDiscard} cards (submitted ${submittedTotal}).`,
    );
  }

  const nextPlayers = replacePlayerAt(state.players, playerIndex, {
    ...player,
    resources: nextHand,
  });

  const nextPending: Record<string, number> = {};
  for (const [id, count] of Object.entries(state.pendingDiscards)) {
    if (id !== action.playerId) {
      nextPending[id] = count;
    }
  }

  const nextSubPhase =
    Object.keys(nextPending).length === 0 ? "move_robber" : "discard";

  return {
    ...state,
    players: nextPlayers,
    pendingDiscards: nextPending,
    subPhase: nextSubPhase,
  };
}

/**
 * Returns sorted unique opponent player IDs with buildings on `hexId` who hold at least 1 card.
 */
export function getEligibleRobberVictims(
  state: GameState,
  hexId: string,
  activePlayerId: string,
): string[] {
  const hex = state.board.hexes[hexId];
  if (!hex) {
    return [];
  }

  const resourceTotalByPlayer = new Map<string, number>();
  for (const player of state.players) {
    resourceTotalByPlayer.set(player.id, totalResources(player.resources));
  }

  const eligible = new Set<string>();
  for (const vertexId of hex.vertexIds) {
    const ownerId = state.board.vertices[vertexId]?.building?.playerId;
    if (!ownerId || ownerId === activePlayerId) {
      continue;
    }
    if ((resourceTotalByPlayer.get(ownerId) ?? 0) > 0) {
      eligible.add(ownerId);
    }
  }

  return Array.from(eligible).sort();
}

/**
 * Moves the robber to a new hex and either resolves theft immediately or enters `steal_resource`.
 */
export function handleMoveRobber(
  state: GameState,
  action: Extract<GameAction, { type: "MOVE_ROBBER" }>,
): GameState {
  assertPlayingPhase(state);
  if (state.subPhase !== "move_robber") {
    throw new GameRuleError(
      "INVALID_SUBPHASE",
      `Cannot move robber during subPhase "${state.subPhase}".`,
    );
  }
  const { playerIndex: activeIndex } = assertActivePlayer(
    state,
    action.playerId,
  );

  if (!Object.prototype.hasOwnProperty.call(state.board.hexes, action.hexId)) {
    throw new GameRuleError(
      "INVALID_HEX",
      `Target hex "${action.hexId}" does not exist on the board.`,
    );
  }
  if (action.hexId === state.board.robberHexId) {
    throw new GameRuleError(
      "SAME_ROBBER_HEX",
      `Robber must move to a different hex than "${state.board.robberHexId}".`,
    );
  }

  const nextBoard: BoardState = {
    ...state.board,
    robberHexId: action.hexId,
  };

  const victims = getEligibleRobberVictims(state, action.hexId, action.playerId);

  if (victims.length === 0) {
    return {
      ...state,
      board: nextBoard,
      subPhase: "none",
      stealCandidates: [],
    };
  }

  if (action.victimId !== undefined && action.victimId !== null) {
    if (!victims.includes(action.victimId)) {
      throw new GameRuleError(
        "INVALID_STEAL_VICTIM",
        `Player "${action.victimId}" is not an eligible robber victim on hex "${action.hexId}".`,
      );
    }
    const victimIndex = state.players.findIndex(
      (p) => p.id === action.victimId,
    );
    const stolen = stealOneResource(
      state,
      activeIndex,
      victimIndex,
      action.stolenResource,
    );
    return {
      ...state,
      board: nextBoard,
      players: stolen.players,
      rngState: stolen.rngState,
      subPhase: "none",
      stealCandidates: [],
    };
  }

  return {
    ...state,
    board: nextBoard,
    subPhase: "steal_resource",
    stealCandidates: victims,
  };
}

/**
 * Completes stealing 1 resource from an eligible victim during `steal_resource`.
 */
export function handleStealResource(
  state: GameState,
  action: Extract<GameAction, { type: "STEAL_RESOURCE" }>,
): GameState {
  assertPlayingPhase(state);
  if (state.subPhase !== "steal_resource") {
    throw new GameRuleError(
      "INVALID_SUBPHASE",
      `Cannot steal resource during subPhase "${state.subPhase}".`,
    );
  }
  const { playerIndex: activeIndex } = assertActivePlayer(
    state,
    action.playerId,
  );

  if (!state.stealCandidates.includes(action.victimId)) {
    throw new GameRuleError(
      "INVALID_STEAL_VICTIM",
      `Player "${action.victimId}" is not in stealCandidates.`,
    );
  }

  const victimIndex = state.players.findIndex((p) => p.id === action.victimId);
  if (victimIndex === -1) {
    throw new GameRuleError(
      "PLAYER_NOT_FOUND",
      `Victim "${action.victimId}" not found.`,
    );
  }

  const stolen = stealOneResource(
    state,
    activeIndex,
    victimIndex,
    action.stolenResource,
  );

  return {
    ...state,
    players: stolen.players,
    rngState: stolen.rngState,
    subPhase: "none",
    stealCandidates: [],
  };
}

/**
 * Purchases the top development card from the deck during the active player's main phase.
 */
export function handleBuyDevCard(
  state: GameState,
  action: Extract<GameAction, { type: "BUY_DEV_CARD" }>,
): GameState {
  assertPlayingPhase(state);
  if (state.turnPhase !== "main") {
    throw new GameRuleError(
      "INVALID_TURN_PHASE",
      `Cannot buy development card during turnPhase "${state.turnPhase}".`,
    );
  }
  if (state.subPhase !== "none") {
    throw new GameRuleError(
      "INVALID_SUBPHASE",
      `Cannot buy development card during subPhase "${state.subPhase}".`,
    );
  }
  const { player, playerIndex } = assertActivePlayer(state, action.playerId);

  if (state.devCardDeck.length === 0) {
    throw new GameRuleError(
      "DEV_DECK_EMPTY",
      "No development cards remain in the deck.",
    );
  }

  const nextHand = deductCost(player.resources, BUILD_COSTS.dev_card);
  const [drawnType, ...remainingDeck] = state.devCardDeck;

  const newCard: DevCardInstance = {
    id: `dev-${state.turnNumber}-${state.moveLog.length + 1}`,
    type: drawnType,
    boughtTurn: state.turnNumber,
    played: false,
  };

  const nextPlayer: PlayerState = {
    ...player,
    resources: nextHand,
    devCards: [...player.devCards, newCard],
    totalVictoryPoints:
      player.totalVictoryPoints + (drawnType === "victory_point" ? 1 : 0),
  };

  return {
    ...state,
    players: replacePlayerAt(state.players, playerIndex, nextPlayer),
    devCardDeck: remainingDeck,
  };
}

/**
 * Returns true if `playerId` has at least one empty edge connected to their building or unblocked road network.
 */
export function hasValidRoadPlacementForPlayer(
  board: BoardState,
  playerId: string,
): boolean {
  const unblockedRoadVertices = new Set<string>();
  for (const edge of Object.values(board.edges)) {
    if (edge.roadOwnerId !== playerId) {
      continue;
    }
    for (const vertexId of edge.vertexIds) {
      const vertex = board.vertices[vertexId];
      if (
        vertex &&
        (vertex.building === null || vertex.building.playerId === playerId)
      ) {
        unblockedRoadVertices.add(vertexId);
      }
    }
  }

  for (const edge of Object.values(board.edges)) {
    if (edge.roadOwnerId !== null) {
      continue;
    }
    for (const vertexId of edge.vertexIds) {
      const vertex = board.vertices[vertexId];
      if (!vertex) {
        continue;
      }
      if (vertex.building?.playerId === playerId) {
        return true;
      }
      // Opponent buildings block extending a road through that vertex.
      if (vertex.building === null && unblockedRoadVertices.has(vertexId)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Validates and executes playing a non-VP development card owned by the active player.
 */
export function handlePlayDevCard(
  state: GameState,
  action: Extract<GameAction, { type: "PLAY_DEV_CARD" }>,
): GameState {
  assertPlayingPhase(state);
  if (state.subPhase !== "none") {
    throw new GameRuleError(
      "INVALID_SUBPHASE",
      `Cannot play development card during subPhase "${state.subPhase}".`,
    );
  }
  const { player, playerIndex } = assertActivePlayer(state, action.playerId);

  if (state.devCardPlayedThisTurn) {
    throw new GameRuleError(
      "DEV_CARD_ALREADY_PLAYED",
      "Only one development card may be played per turn.",
    );
  }
  if (action.cardType === "victory_point") {
    throw new GameRuleError(
      "VP_CARD_PASSIVE",
      "Victory point cards are passive and cannot be played.",
    );
  }

  const candidates = player.devCards.filter(
    (card) =>
      !card.played &&
      card.type === action.cardType &&
      (action.cardId ? card.id === action.cardId : true),
  );
  if (candidates.length === 0) {
    throw new GameRuleError(
      "CARD_NOT_FOUND",
      `No unplayed "${action.cardType}" card found for player "${player.id}".`,
    );
  }

  // When cardId is omitted, prefer an instance bought on an earlier turn if one exists.
  const targetCard =
    (action.cardId
      ? candidates[0]
      : candidates.find((card) => card.boughtTurn < state.turnNumber)) ??
    candidates[0];

  if (targetCard.boughtTurn >= state.turnNumber) {
    throw new GameRuleError(
      "CARD_BOUGHT_THIS_TURN",
      "A development card cannot be played on the same turn it was bought.",
    );
  }

  if (targetCard.type === "knight") {
    if (state.turnPhase !== "roll" && state.turnPhase !== "main") {
      throw new GameRuleError(
        "INVALID_TURN_PHASE",
        `Cannot play knight during turnPhase "${state.turnPhase}".`,
      );
    }
  } else if (state.turnPhase !== "main") {
    throw new GameRuleError(
      "INVALID_TURN_PHASE",
      `Cannot play "${targetCard.type}" during turnPhase "${state.turnPhase}".`,
    );
  }

  const nextDevCards = player.devCards.map((card) =>
    card.id === targetCard.id ? { ...card, played: true } : card,
  );

  switch (targetCard.type) {
    case "knight": {
      const nextPlayer: PlayerState = {
        ...player,
        devCards: nextDevCards,
        knightsPlayed: player.knightsPlayed + 1,
      };
      return {
        ...state,
        players: replacePlayerAt(state.players, playerIndex, nextPlayer),
        devCardPlayedThisTurn: true,
        subPhase: "move_robber",
      };
    }

    case "road_building": {
      const remaining = Math.max(
        0,
        Math.min(2, BUILD_LIMITS.road - player.roadsBuilt),
      );
      const canPlace =
        remaining > 0 && hasValidRoadPlacementForPlayer(state.board, player.id);

      const nextPlayer: PlayerState = {
        ...player,
        devCards: nextDevCards,
      };
      return {
        ...state,
        players: replacePlayerAt(state.players, playerIndex, nextPlayer),
        devCardPlayedThisTurn: true,
        freeRoadsRemaining: canPlace ? remaining : 0,
        subPhase: canPlace ? "road_building" : "none",
      };
    }

    case "year_of_plenty": {
      if (
        !Array.isArray(action.resources) ||
        action.resources.length !== 2 ||
        !isValidResource(action.resources[0]) ||
        !isValidResource(action.resources[1])
      ) {
        throw new GameRuleError(
          "INVALID_YEAR_OF_PLENTY_RESOURCES",
          "Year of Plenty requires a tuple of 2 valid resources.",
        );
      }
      const nextHand = cloneHand(player.resources);
      nextHand[action.resources[0]] += 1;
      nextHand[action.resources[1]] += 1;

      const nextPlayer: PlayerState = {
        ...player,
        devCards: nextDevCards,
        resources: nextHand,
      };
      return {
        ...state,
        players: replacePlayerAt(state.players, playerIndex, nextPlayer),
        devCardPlayedThisTurn: true,
      };
    }

    case "monopoly": {
      const targetResource = action.resource;
      if (!isValidResource(targetResource)) {
        throw new GameRuleError(
          "INVALID_MONOPOLY_RESOURCE",
          "Monopoly requires a valid resource.",
        );
      }

      let stolenTotal = 0;
      const nextPlayers = state.players.map((p, index) => {
        if (index === playerIndex) {
          return p;
        }
        const held = p.resources[targetResource];
        if (held <= 0) {
          return p;
        }
        stolenTotal += held;
        const clearedHand = cloneHand(p.resources);
        clearedHand[targetResource] = 0;
        return { ...p, resources: clearedHand };
      });

      const nextActiveHand = cloneHand(player.resources);
      nextActiveHand[targetResource] += stolenTotal;
      nextPlayers[playerIndex] = {
        ...player,
        devCards: nextDevCards,
        resources: nextActiveHand,
      };

      return {
        ...state,
        players: nextPlayers,
        devCardPlayedThisTurn: true,
      };
    }

    case "victory_point":
      throw new GameRuleError(
        "VP_CARD_PASSIVE",
        "Victory point cards are passive and cannot be played.",
      );
  }
}

/**
 * Computes the exact longest continuous simple edge path of roads owned by `playerId`.
 */
export function computePlayerLongestRoad(
  board: BoardState,
  playerId: string,
): number {
  const playerEdgesByVertex = new Map<string, EdgeNode[]>();

  for (const edge of Object.values(board.edges)) {
    if (edge.roadOwnerId !== playerId) {
      continue;
    }
    for (const vertexId of edge.vertexIds) {
      const list = playerEdgesByVertex.get(vertexId);
      if (list) {
        list.push(edge);
      } else {
        playerEdgesByVertex.set(vertexId, [edge]);
      }
    }
  }

  if (playerEdgesByVertex.size === 0) {
    return 0;
  }

  const visitedEdges = new Set<string>();

  function dfs(currentVertexId: string, isStart: boolean): number {
    const vertex = board.vertices[currentVertexId];
    if (!vertex) {
      return 0;
    }
    // Opponent buildings may terminate a path (length +1), never pass through them.
    if (
      !isStart &&
      vertex.building !== null &&
      vertex.building.playerId !== playerId
    ) {
      return 0;
    }

    const incident = playerEdgesByVertex.get(currentVertexId);
    if (!incident) {
      return 0;
    }

    let best = 0;
    for (const edge of incident) {
      if (visitedEdges.has(edge.id)) {
        continue;
      }
      const nextVertexId =
        edge.vertexIds[0] === currentVertexId
          ? edge.vertexIds[1]
          : edge.vertexIds[0];
      visitedEdges.add(edge.id);
      const length = 1 + dfs(nextVertexId, false);
      visitedEdges.delete(edge.id);
      if (length > best) {
        best = length;
      }
    }
    return best;
  }

  let longest = 0;
  for (const startVertexId of playerEdgesByVertex.keys()) {
    const length = dfs(startVertexId, true);
    if (length > longest) {
      longest = length;
    }
  }

  return longest;
}

/**
 * Recomputes per-player road lengths and updates Longest Road and Largest Army holders and VP deltas.
 */
export function recalculateBonuses(state: GameState): GameState {
  const lengthById = new Map<string, number>();
  let maxRoadLen = 0;
  let maxKnights = 0;

  for (const player of state.players) {
    const roadLen = computePlayerLongestRoad(state.board, player.id);
    lengthById.set(player.id, roadLen);
    if (roadLen > maxRoadLen) {
      maxRoadLen = roadLen;
    }
    if (player.knightsPlayed > maxKnights) {
      maxKnights = player.knightsPlayed;
    }
  }

  let nextRoadHolderId: string | null = null;
  let nextRoadLength = 0;
  if (maxRoadLen >= LONGEST_ROAD_MIN) {
    const prevHolder = state.longestRoadHolderId;
    const prevHolderLen = prevHolder ? (lengthById.get(prevHolder) ?? 0) : 0;
    const roadLeaders = state.players.filter(
      (p) => (lengthById.get(p.id) ?? 0) === maxRoadLen,
    );

    if (
      prevHolder !== null &&
      prevHolderLen >= LONGEST_ROAD_MIN &&
      prevHolderLen === maxRoadLen
    ) {
      nextRoadHolderId = prevHolder;
      nextRoadLength = prevHolderLen;
    } else if (roadLeaders.length === 1) {
      nextRoadHolderId = roadLeaders[0].id;
      nextRoadLength = maxRoadLen;
    } else {
      nextRoadHolderId = null;
      nextRoadLength = maxRoadLen;
    }
  }

  let nextArmyHolderId: string | null = null;
  let nextArmyCount = 0;
  if (maxKnights >= LARGEST_ARMY_MIN) {
    const prevArmyHolder = state.largestArmyHolderId;
    const prevArmyHolderPlayer = prevArmyHolder
      ? state.players.find((p) => p.id === prevArmyHolder)
      : undefined;
    const prevHolderKnights = prevArmyHolderPlayer?.knightsPlayed ?? 0;
    const armyLeaders = state.players.filter(
      (p) => p.knightsPlayed === maxKnights,
    );

    if (
      prevArmyHolder !== null &&
      prevHolderKnights >= LARGEST_ARMY_MIN &&
      prevHolderKnights === maxKnights
    ) {
      nextArmyHolderId = prevArmyHolder;
      nextArmyCount = prevHolderKnights;
    } else if (armyLeaders.length === 1) {
      nextArmyHolderId = armyLeaders[0].id;
      nextArmyCount = maxKnights;
    } else {
      nextArmyHolderId = null;
      nextArmyCount = maxKnights;
    }
  }

  const nextPlayers = state.players.map((player) => {
    const prevRoadBonus = state.longestRoadHolderId === player.id ? 2 : 0;
    const nextRoadBonus = nextRoadHolderId === player.id ? 2 : 0;
    const prevArmyBonus = state.largestArmyHolderId === player.id ? 2 : 0;
    const nextArmyBonus = nextArmyHolderId === player.id ? 2 : 0;
    const vpDelta =
      nextRoadBonus - prevRoadBonus + (nextArmyBonus - prevArmyBonus);

    return {
      ...player,
      longestRoadLength: lengthById.get(player.id) ?? 0,
      victoryPoints: Math.max(0, player.victoryPoints + vpDelta),
      totalVictoryPoints: Math.max(0, player.totalVictoryPoints + vpDelta),
    };
  });

  return {
    ...state,
    players: nextPlayers,
    longestRoadHolderId: nextRoadHolderId,
    longestRoadLength: nextRoadLength,
    largestArmyHolderId: nextArmyHolderId,
    largestArmyCount: nextArmyCount,
  };
}
