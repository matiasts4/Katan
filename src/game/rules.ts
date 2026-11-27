import { generateBoard, nextInt } from "./coordinates";
import {
  createDevCardDeck,
  getPlayerTradeRate,
  handleBuyDevCard,
  handleDiscardResources,
  handleMoveRobber,
  handlePlayDevCard,
  handleStealResource,
  hasValidRoadPlacementForPlayer,
  initiateRobberPhase,
  recalculateBonuses,
} from "./expansion";
import {
  ALL_RESOURCES,
  BUILD_COSTS,
  BUILD_LIMITS,
  type BoardState,
  type GameAction,
  type GameMode,
  GameRuleError,
  type GameState,
  type MoveLogEntry,
  type PlayerConfig,
  type PlayerState,
  type Resource,
  type ResourceHand,
  type TradeProposal,
  VICTORY_TARGET,
  type VertexBuilding,
  cloneHand,
  createEmptyHand,
  totalResources,
} from "./types";

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isValidResource(value: unknown): value is Resource {
  return (
    typeof value === "string" &&
    (ALL_RESOURCES as readonly string[]).includes(value)
  );
}

function replacePlayerAt(
  players: readonly PlayerState[],
  index: number,
  updated: PlayerState,
): PlayerState[] {
  return players.map((player, i) => (i === index ? updated : player));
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

function addResources(
  hand: ResourceHand,
  delta: Partial<ResourceHand>,
): ResourceHand {
  const next = cloneHand(hand);
  for (const resource of ALL_RESOURCES) {
    next[resource] += delta[resource] ?? 0;
  }
  return next;
}

function validateAndCloneResourceOffer(
  raw: Partial<ResourceHand>,
  sideName: string,
): Partial<ResourceHand> {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new GameRuleError(
      "INVALID_TRADE_OFFER",
      `Trade "${sideName}" payload must be a resource map.`,
    );
  }
  for (const key of Object.keys(raw)) {
    if (!isValidResource(key)) {
      throw new GameRuleError(
        "INVALID_RESOURCE",
        `Invalid resource key "${key}" in trade "${sideName}" payload.`,
      );
    }
  }

  const cleaned: Partial<ResourceHand> = {};
  for (const resource of ALL_RESOURCES) {
    const amount = raw[resource];
    if (amount === undefined) {
      continue;
    }
    if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 0) {
      throw new GameRuleError(
        "INVALID_TRADE_AMOUNT",
        `Trade "${sideName}" count for ${resource} must be a non-negative integer.`,
      );
    }
    if (amount > 0) {
      cleaned[resource] = amount;
    }
  }

  return cleaned;
}

function setVertexBuilding(
  board: BoardState,
  vertexId: string,
  building: VertexBuilding,
): BoardState {
  const vertex = board.vertices[vertexId];
  if (!vertex) {
    throw new GameRuleError(
      "INVALID_VERTEX",
      `Vertex "${vertexId}" does not exist on the board.`,
    );
  }
  return {
    ...board,
    vertices: {
      ...board.vertices,
      [vertexId]: {
        ...vertex,
        building,
      },
    },
  };
}

function setEdgeRoadOwner(
  board: BoardState,
  edgeId: string,
  playerId: string,
): BoardState {
  const edge = board.edges[edgeId];
  if (!edge) {
    throw new GameRuleError(
      "INVALID_EDGE",
      `Edge "${edgeId}" does not exist on the board.`,
    );
  }
  return {
    ...board,
    edges: {
      ...board.edges,
      [edgeId]: {
        ...edge,
        roadOwnerId: playerId,
      },
    },
  };
}

function getValidSettlementVertices(
  board: BoardState,
  playerId: string,
  requireRoadConnection: boolean,
): string[] {
  const valid: string[] = [];

  for (const vertex of Object.values(board.vertices)) {
    if (vertex.building !== null) {
      continue;
    }
    const satisfiesDistanceRule = vertex.adjacentVertexIds.every(
      (adjId) => board.vertices[adjId]?.building === null,
    );
    if (!satisfiesDistanceRule) {
      continue;
    }
    if (requireRoadConnection) {
      const hasOwnedRoad = vertex.adjacentEdgeIds.some(
        (edgeId) => board.edges[edgeId]?.roadOwnerId === playerId,
      );
      if (!hasOwnedRoad) {
        continue;
      }
    }
    valid.push(vertex.id);
  }

  return valid.sort(compareIds);
}

function getValidRoadEdges(board: BoardState, playerId: string): string[] {
  const valid: string[] = [];

  for (const edge of Object.values(board.edges)) {
    if (edge.roadOwnerId !== null) {
      continue;
    }

    let isConnected = false;
    for (const vertexId of edge.vertexIds) {
      const vertex = board.vertices[vertexId];
      if (!vertex) {
        continue;
      }
      if (vertex.building?.playerId === playerId) {
        isConnected = true;
        break;
      }
      // Opponent buildings block extending a road through that vertex.
      if (vertex.building === null) {
        const touchesOwnedRoad = vertex.adjacentEdgeIds.some(
          (adjEdgeId) => board.edges[adjEdgeId]?.roadOwnerId === playerId,
        );
        if (touchesOwnedRoad) {
          isConnected = true;
          break;
        }
      }
    }

    if (isConnected) {
      valid.push(edge.id);
    }
  }

  return valid.sort(compareIds);
}

function assertPlayingMainNone(state: GameState, actionType: string): void {
  if (state.phase !== "playing") {
    throw new GameRuleError(
      "INVALID_PHASE",
      `Action "${actionType}" is only allowed during "playing" phase.`,
    );
  }
  if (state.turnPhase !== "main") {
    throw new GameRuleError(
      "INVALID_TURN_PHASE",
      `Action "${actionType}" is only allowed during "main" turnPhase (current: "${state.turnPhase}").`,
    );
  }
  if (state.subPhase !== "none") {
    throw new GameRuleError(
      "INVALID_SUBPHASE",
      `Action "${actionType}" is not allowed during subPhase "${state.subPhase}".`,
    );
  }
}

function isTurnOwnershipExempt(action: GameAction): boolean {
  return (
    action.type === "DISCARD_RESOURCES" ||
    action.type === "ACCEPT_TRADE" ||
    action.type === "REJECT_TRADE" ||
    action.type === "CANCEL_TRADE"
  );
}

function applySetupAction(state: GameState, action: GameAction): GameState {
  const setupStep = state.setupStep;
  if (!setupStep) {
    throw new GameRuleError(
      "INVALID_STATE",
      "Setup state is missing setupStep metadata.",
    );
  }

  const playerIndex = state.currentPlayerIndex;
  const player = state.players[playerIndex];
  if (!player || player.id !== action.playerId) {
    throw new GameRuleError(
      "NOT_ACTIVE_PLAYER",
      `Player "${action.playerId}" is not the active setup player.`,
    );
  }

  if (action.type === "BUILD_SETTLEMENT") {
    if (setupStep.expecting !== "settlement") {
      throw new GameRuleError(
        "INVALID_SETUP_STEP",
        "Expected a road placement before placing another settlement.",
      );
    }
    const vertex = state.board.vertices[action.vertexId];
    if (!vertex) {
      throw new GameRuleError(
        "INVALID_VERTEX",
        `Vertex "${action.vertexId}" does not exist on the board.`,
      );
    }
    const validVertices = getValidPlacements(state, action.playerId).vertices;
    if (!validVertices.includes(action.vertexId)) {
      throw new GameRuleError(
        "INVALID_PLACEMENT",
        `Vertex "${action.vertexId}" is not a valid setup settlement location.`,
      );
    }

    const nextBoard = setVertexBuilding(state.board, action.vertexId, {
      type: "settlement",
      playerId: action.playerId,
    });

    const nextHand = cloneHand(player.resources);
    if (setupStep.round === 2) {
      for (const hexId of vertex.adjacentHexIds) {
        const hex = state.board.hexes[hexId];
        if (hex && hex.terrain !== "desert") {
          nextHand[hex.terrain] += 1;
        }
      }
    }

    const nextPlayer: PlayerState = {
      ...player,
      resources: nextHand,
      settlementsBuilt: player.settlementsBuilt + 1,
    };

    return {
      ...state,
      board: nextBoard,
      players: replacePlayerAt(state.players, playerIndex, nextPlayer),
      setupStep: {
        round: setupStep.round,
        expecting: "road",
        lastSettlementVertexId: action.vertexId,
      },
    };
  }

  if (action.type === "BUILD_ROAD") {
    if (setupStep.expecting !== "road") {
      throw new GameRuleError(
        "INVALID_SETUP_STEP",
        "Expected a settlement placement before placing a road.",
      );
    }
    const edge = state.board.edges[action.edgeId];
    if (!edge) {
      throw new GameRuleError(
        "INVALID_EDGE",
        `Edge "${action.edgeId}" does not exist on the board.`,
      );
    }
    const validEdges = getValidPlacements(state, action.playerId).edges;
    if (!validEdges.includes(action.edgeId)) {
      throw new GameRuleError(
        "INVALID_PLACEMENT",
        `Edge "${action.edgeId}" must be empty and connected to your new settlement.`,
      );
    }

    const nextBoard = setEdgeRoadOwner(
      state.board,
      action.edgeId,
      action.playerId,
    );
    const nextPlayer: PlayerState = {
      ...player,
      roadsBuilt: player.roadsBuilt + 1,
    };
    const nextPlayers = replacePlayerAt(state.players, playerIndex, nextPlayer);

    if (setupStep.round === 1) {
      if (playerIndex < state.players.length - 1) {
        return {
          ...state,
          board: nextBoard,
          players: nextPlayers,
          currentPlayerIndex: playerIndex + 1,
          setupStep: {
            round: 1,
            expecting: "settlement",
            lastSettlementVertexId: null,
          },
        };
      }
      return {
        ...state,
        board: nextBoard,
        players: nextPlayers,
        currentPlayerIndex: playerIndex,
        setupStep: {
          round: 2,
          expecting: "settlement",
          lastSettlementVertexId: null,
        },
      };
    }

    if (playerIndex > 0) {
      return {
        ...state,
        board: nextBoard,
        players: nextPlayers,
        currentPlayerIndex: playerIndex - 1,
        setupStep: {
          round: 2,
          expecting: "settlement",
          lastSettlementVertexId: null,
        },
      };
    }

    return {
      ...state,
      board: nextBoard,
      players: nextPlayers,
      phase: "playing",
      setupStep: null,
      turnPhase: "roll",
      subPhase: "none",
      turnNumber: 1,
      currentPlayerIndex: 0,
    };
  }

  throw new GameRuleError(
    "INVALID_PHASE",
    `Action "${action.type}" is not allowed during setup phase.`,
  );
}

function applyRollDice(
  state: GameState,
  action: Extract<GameAction, { type: "ROLL_DICE" }>,
): GameState {
  if (state.turnPhase !== "roll") {
    throw new GameRuleError(
      "INVALID_TURN_PHASE",
      `Cannot roll dice during turnPhase "${state.turnPhase}".`,
    );
  }
  if (state.subPhase !== "none") {
    throw new GameRuleError(
      "INVALID_SUBPHASE",
      `Cannot roll dice during subPhase "${state.subPhase}".`,
    );
  }

  let dice: [number, number];
  let nextRngState = state.rngState;

  if (action.dice !== undefined) {
    if (
      !Array.isArray(action.dice) ||
      action.dice.length !== 2 ||
      !Number.isInteger(action.dice[0]) ||
      !Number.isInteger(action.dice[1]) ||
      action.dice[0] < 1 ||
      action.dice[0] > 6 ||
      action.dice[1] < 1 ||
      action.dice[1] > 6
    ) {
      throw new GameRuleError(
        "INVALID_DICE",
        "Provided dice must be two integers between 1 and 6.",
      );
    }
    dice = [action.dice[0], action.dice[1]];
  } else {
    const first = nextInt(state.rngState, 1, 6);
    const second = nextInt(first.nextState, 1, 6);
    dice = [first.value, second.value];
    nextRngState = second.nextState;
  }

  const rolledState: GameState = {
    ...state,
    lastDice: dice,
    rngState: nextRngState,
    turnPhase: "main",
  };

  const sum = dice[0] + dice[1];
  if (sum === 7) {
    return initiateRobberPhase(rolledState);
  }

  const deltasByPlayer = new Map<string, ResourceHand>();
  for (const hex of Object.values(state.board.hexes)) {
    if (
      hex.numberToken !== sum ||
      hex.id === state.board.robberHexId ||
      hex.terrain === "desert"
    ) {
      continue;
    }
    const resource = hex.terrain;
    for (const vertexId of hex.vertexIds) {
      const building = state.board.vertices[vertexId]?.building;
      if (!building) {
        continue;
      }
      const gain = building.type === "city" ? 2 : 1;
      let delta = deltasByPlayer.get(building.playerId);
      if (!delta) {
        delta = createEmptyHand();
        deltasByPlayer.set(building.playerId, delta);
      }
      delta[resource] += gain;
    }
  }

  if (deltasByPlayer.size === 0) {
    return rolledState;
  }

  const nextPlayers = rolledState.players.map((player) => {
    const delta = deltasByPlayer.get(player.id);
    if (!delta) {
      return player;
    }
    return {
      ...player,
      resources: addResources(player.resources, delta),
    };
  });

  return {
    ...rolledState,
    players: nextPlayers,
  };
}

function applyBuildSettlementPlaying(
  state: GameState,
  action: Extract<GameAction, { type: "BUILD_SETTLEMENT" }>,
): GameState {
  assertPlayingMainNone(state, action.type);

  const playerIndex = state.currentPlayerIndex;
  const player = state.players[playerIndex];
  if (player.settlementsBuilt >= BUILD_LIMITS.settlement) {
    throw new GameRuleError(
      "PIECE_LIMIT_REACHED",
      `Player "${player.id}" has already built all ${BUILD_LIMITS.settlement} settlements.`,
    );
  }
  if (!state.board.vertices[action.vertexId]) {
    throw new GameRuleError(
      "INVALID_VERTEX",
      `Vertex "${action.vertexId}" does not exist on the board.`,
    );
  }
  const validVertices = getValidPlacements(state, action.playerId).vertices;
  if (!validVertices.includes(action.vertexId)) {
    throw new GameRuleError(
      "INVALID_PLACEMENT",
      `Vertex "${action.vertexId}" is not a valid settlement placement.`,
    );
  }
  if (!canAfford(player.resources, BUILD_COSTS.settlement)) {
    throw new GameRuleError(
      "INSUFFICIENT_RESOURCES",
      `Player "${player.id}" cannot afford a settlement.`,
    );
  }

  const nextHand = deductCost(player.resources, BUILD_COSTS.settlement);
  const nextBoard = setVertexBuilding(state.board, action.vertexId, {
    type: "settlement",
    playerId: action.playerId,
  });
  const nextPlayer: PlayerState = {
    ...player,
    resources: nextHand,
    settlementsBuilt: player.settlementsBuilt + 1,
  };

  return {
    ...state,
    board: nextBoard,
    players: replacePlayerAt(state.players, playerIndex, nextPlayer),
  };
}

function applyBuildRoadPlaying(
  state: GameState,
  action: Extract<GameAction, { type: "BUILD_ROAD" }>,
): GameState {
  const playerIndex = state.currentPlayerIndex;
  const player = state.players[playerIndex];

  if (state.subPhase === "road_building") {
    if (state.freeRoadsRemaining <= 0) {
      throw new GameRuleError(
        "NO_FREE_ROADS_REMAINING",
        "No free road placements remain.",
      );
    }
    if (player.roadsBuilt >= BUILD_LIMITS.road) {
      throw new GameRuleError(
        "PIECE_LIMIT_REACHED",
        `Player "${player.id}" has already built all ${BUILD_LIMITS.road} roads.`,
      );
    }
    if (!state.board.edges[action.edgeId]) {
      throw new GameRuleError(
        "INVALID_EDGE",
        `Edge "${action.edgeId}" does not exist on the board.`,
      );
    }
    const validEdges = getValidPlacements(state, action.playerId).edges;
    if (!validEdges.includes(action.edgeId)) {
      throw new GameRuleError(
        "INVALID_PLACEMENT",
        `Edge "${action.edgeId}" is not a valid road placement.`,
      );
    }

    const nextBoard = setEdgeRoadOwner(
      state.board,
      action.edgeId,
      action.playerId,
    );
    const nextPlayer: PlayerState = {
      ...player,
      roadsBuilt: player.roadsBuilt + 1,
    };
    const remaining = state.freeRoadsRemaining - 1;
    const canContinue =
      remaining > 0 &&
      nextPlayer.roadsBuilt < BUILD_LIMITS.road &&
      hasValidRoadPlacementForPlayer(nextBoard, action.playerId);

    return {
      ...state,
      board: nextBoard,
      players: replacePlayerAt(state.players, playerIndex, nextPlayer),
      freeRoadsRemaining: canContinue ? remaining : 0,
      subPhase: canContinue ? "road_building" : "none",
    };
  }

  assertPlayingMainNone(state, action.type);

  if (player.roadsBuilt >= BUILD_LIMITS.road) {
    throw new GameRuleError(
      "PIECE_LIMIT_REACHED",
      `Player "${player.id}" has already built all ${BUILD_LIMITS.road} roads.`,
    );
  }
  if (!state.board.edges[action.edgeId]) {
    throw new GameRuleError(
      "INVALID_EDGE",
      `Edge "${action.edgeId}" does not exist on the board.`,
    );
  }
  const validEdges = getValidPlacements(state, action.playerId).edges;
  if (!validEdges.includes(action.edgeId)) {
    throw new GameRuleError(
      "INVALID_PLACEMENT",
      `Edge "${action.edgeId}" is not a valid road placement.`,
    );
  }
  if (!canAfford(player.resources, BUILD_COSTS.road)) {
    throw new GameRuleError(
      "INSUFFICIENT_RESOURCES",
      `Player "${player.id}" cannot afford a road.`,
    );
  }

  const nextHand = deductCost(player.resources, BUILD_COSTS.road);
  const nextBoard = setEdgeRoadOwner(
    state.board,
    action.edgeId,
    action.playerId,
  );
  const nextPlayer: PlayerState = {
    ...player,
    resources: nextHand,
    roadsBuilt: player.roadsBuilt + 1,
  };

  return {
    ...state,
    board: nextBoard,
    players: replacePlayerAt(state.players, playerIndex, nextPlayer),
  };
}

function applyBuildCityPlaying(
  state: GameState,
  action: Extract<GameAction, { type: "BUILD_CITY" }>,
): GameState {
  assertPlayingMainNone(state, action.type);

  const playerIndex = state.currentPlayerIndex;
  const player = state.players[playerIndex];
  if (player.citiesBuilt >= BUILD_LIMITS.city) {
    throw new GameRuleError(
      "PIECE_LIMIT_REACHED",
      `Player "${player.id}" has already built all ${BUILD_LIMITS.city} cities.`,
    );
  }
  if (!state.board.vertices[action.vertexId]) {
    throw new GameRuleError(
      "INVALID_VERTEX",
      `Vertex "${action.vertexId}" does not exist on the board.`,
    );
  }
  const validCities = getValidPlacements(state, action.playerId).cityVertices;
  if (!validCities.includes(action.vertexId)) {
    throw new GameRuleError(
      "INVALID_PLACEMENT",
      `Vertex "${action.vertexId}" does not have an upgradable settlement owned by "${player.id}".`,
    );
  }
  if (!canAfford(player.resources, BUILD_COSTS.city)) {
    throw new GameRuleError(
      "INSUFFICIENT_RESOURCES",
      `Player "${player.id}" cannot afford a city.`,
    );
  }

  const nextHand = deductCost(player.resources, BUILD_COSTS.city);
  const nextBoard = setVertexBuilding(state.board, action.vertexId, {
    type: "city",
    playerId: action.playerId,
  });
  const nextPlayer: PlayerState = {
    ...player,
    resources: nextHand,
    settlementsBuilt: Math.max(0, player.settlementsBuilt - 1),
    citiesBuilt: player.citiesBuilt + 1,
  };

  return {
    ...state,
    board: nextBoard,
    players: replacePlayerAt(state.players, playerIndex, nextPlayer),
  };
}

function applyBankTrade(
  state: GameState,
  action: Extract<GameAction, { type: "BANK_TRADE" }>,
): GameState {
  assertPlayingMainNone(state, action.type);

  if (
    !isValidResource(action.giveResource) ||
    !isValidResource(action.receiveResource)
  ) {
    throw new GameRuleError(
      "INVALID_RESOURCE",
      "Bank trade requires valid give and receive resources.",
    );
  }
  if (action.giveResource === action.receiveResource) {
    throw new GameRuleError(
      "INVALID_TRADE_RESOURCES",
      "Bank trade giveResource and receiveResource must be different.",
    );
  }

  const receiveAmount = action.receiveAmount ?? 1;
  if (
    typeof receiveAmount !== "number" ||
    !Number.isInteger(receiveAmount) ||
    receiveAmount <= 0
  ) {
    throw new GameRuleError(
      "INVALID_TRADE_AMOUNT",
      "receiveAmount must be a positive integer.",
    );
  }
  if (
    typeof action.giveAmount !== "number" ||
    !Number.isInteger(action.giveAmount) ||
    action.giveAmount <= 0
  ) {
    throw new GameRuleError(
      "INVALID_TRADE_AMOUNT",
      "giveAmount must be a positive integer.",
    );
  }

  const rate = getPlayerTradeRate(state, action.playerId, action.giveResource);
  if (action.giveAmount !== rate * receiveAmount) {
    throw new GameRuleError(
      "INVALID_TRADE_RATE",
      `Expected giveAmount ${rate * receiveAmount} (${rate}:1 rate) for ${receiveAmount} ${action.receiveResource}, received ${action.giveAmount}.`,
    );
  }

  const playerIndex = state.currentPlayerIndex;
  const player = state.players[playerIndex];
  if (player.resources[action.giveResource] < action.giveAmount) {
    throw new GameRuleError(
      "INSUFFICIENT_RESOURCES",
      `Player "${player.id}" needs ${action.giveAmount} ${action.giveResource} for bank trade.`,
    );
  }

  const nextHand = cloneHand(player.resources);
  nextHand[action.giveResource] -= action.giveAmount;
  nextHand[action.receiveResource] += receiveAmount;

  return {
    ...state,
    players: replacePlayerAt(state.players, playerIndex, {
      ...player,
      resources: nextHand,
    }),
  };
}

function applyProposeTrade(
  state: GameState,
  action: Extract<GameAction, { type: "PROPOSE_TRADE" }>,
): GameState {
  assertPlayingMainNone(state, action.type);

  if (state.activeTradeOffer && state.activeTradeOffer.status === "open") {
    throw new GameRuleError(
      "TRADE_ALREADY_OPEN",
      "An open trade offer already exists on this turn.",
    );
  }

  if (action.targetPlayerId === action.playerId) {
    throw new GameRuleError(
      "SELF_TRADE_PROPOSAL",
      "Cannot propose a trade with yourself.",
    );
  }
  if (
    action.targetPlayerId !== null &&
    !state.players.some((player) => player.id === action.targetPlayerId)
  ) {
    throw new GameRuleError(
      "INVALID_TRADE_TARGET",
      `Target player "${action.targetPlayerId}" does not exist in this match.`,
    );
  }

  const cleanGive = validateAndCloneResourceOffer(action.give, "give");
  const cleanReceive = validateAndCloneResourceOffer(action.receive, "receive");

  if (totalResources(cleanGive) <= 0 || totalResources(cleanReceive) <= 0) {
    throw new GameRuleError(
      "INVALID_TRADE_OFFER",
      "Trade offer must both give and receive at least 1 resource.",
    );
  }

  const proposer = state.players[state.currentPlayerIndex];
  if (!canAfford(proposer.resources, cleanGive)) {
    throw new GameRuleError(
      "INSUFFICIENT_RESOURCES",
      `Player "${proposer.id}" does not hold the offered resources.`,
    );
  }

  const offer: TradeProposal = {
    id: `trade-${state.turnNumber}-${state.moveLog.length + 1}`,
    proposerId: action.playerId,
    targetPlayerId: action.targetPlayerId,
    give: cleanGive,
    receive: cleanReceive,
    status: "open",
    ...(action.solanaTradePda !== undefined
      ? { solanaTradePda: action.solanaTradePda }
      : {}),
    ...(action.txSignature !== undefined
      ? { txSignature: action.txSignature }
      : {}),
    createdTurn: state.turnNumber,
  };

  return {
    ...state,
    activeTradeOffer: offer,
    tradeProposedThisTurn: true,
  };
}

function applyTradeResponse(
  state: GameState,
  action: Extract<
    GameAction,
    { type: "ACCEPT_TRADE" | "REJECT_TRADE" | "CANCEL_TRADE" }
  >,
): GameState {
  assertPlayingMainNone(state, action.type);

  const offer = state.activeTradeOffer;
  if (!offer || offer.status !== "open") {
    throw new GameRuleError(
      "NO_OPEN_TRADE",
      "There is no open trade offer to respond to.",
    );
  }
  if (action.tradeId !== undefined && action.tradeId !== offer.id) {
    throw new GameRuleError(
      "TRADE_ID_MISMATCH",
      `Trade ID "${action.tradeId}" does not match active trade "${offer.id}".`,
    );
  }

  if (action.type === "CANCEL_TRADE") {
    if (action.playerId !== offer.proposerId) {
      throw new GameRuleError(
        "NOT_TRADE_PROPOSER",
        `Only proposer "${offer.proposerId}" can cancel trade "${offer.id}".`,
      );
    }
    return {
      ...state,
      activeTradeOffer: {
        ...offer,
        status: "cancelled",
      },
    };
  }

  if (action.playerId === offer.proposerId) {
    throw new GameRuleError(
      "INVALID_TRADE_RESPONDER",
      "Proposer cannot accept or reject their own trade offer.",
    );
  }
  if (
    offer.targetPlayerId !== null &&
    action.playerId !== offer.targetPlayerId
  ) {
    throw new GameRuleError(
      "INVALID_TRADE_RESPONDER",
      `Player "${action.playerId}" is not the target of trade "${offer.id}".`,
    );
  }

  if (action.type === "REJECT_TRADE") {
    return {
      ...state,
      activeTradeOffer: {
        ...offer,
        status: "rejected",
      },
    };
  }

  const proposerIndex = state.players.findIndex(
    (p) => p.id === offer.proposerId,
  );
  const counterpartyIndex = state.players.findIndex(
    (p) => p.id === action.playerId,
  );
  if (proposerIndex === -1 || counterpartyIndex === -1) {
    throw new GameRuleError(
      "UNKNOWN_PLAYER",
      "Trade proposer or counterparty is missing from match state.",
    );
  }

  const proposer = state.players[proposerIndex];
  const counterparty = state.players[counterpartyIndex];

  if (!canAfford(proposer.resources, offer.give)) {
    throw new GameRuleError(
      "INSUFFICIENT_RESOURCES",
      `Proposer "${proposer.id}" no longer holds the offered resources.`,
    );
  }
  if (!canAfford(counterparty.resources, offer.receive)) {
    throw new GameRuleError(
      "INSUFFICIENT_RESOURCES",
      `Counterparty "${counterparty.id}" lacks the requested resources.`,
    );
  }

  const nextProposerHand = addResources(
    deductCost(proposer.resources, offer.give),
    offer.receive,
  );
  const nextCounterpartyHand = addResources(
    deductCost(counterparty.resources, offer.receive),
    offer.give,
  );

  const nextPlayers = state.players.map((player, index) => {
    if (index === proposerIndex) {
      return { ...player, resources: nextProposerHand };
    }
    if (index === counterpartyIndex) {
      return { ...player, resources: nextCounterpartyHand };
    }
    return player;
  });

  return {
    ...state,
    players: nextPlayers,
    activeTradeOffer: {
      ...offer,
      status: "accepted",
      ...(action.solanaTradePda !== undefined
        ? { solanaTradePda: action.solanaTradePda }
        : {}),
      ...(action.txSignature !== undefined
        ? { txSignature: action.txSignature }
        : {}),
    },
  };
}

function applyEndTurn(state: GameState): GameState {
  assertPlayingMainNone(state, "END_TURN");

  return {
    ...state,
    activeTradeOffer: null,
    devCardPlayedThisTurn: false,
    tradeProposedThisTurn: false,
    freeRoadsRemaining: 0,
    lastDice: null,
    currentPlayerIndex: (state.currentPlayerIndex + 1) % state.players.length,
    turnNumber: state.turnNumber + 1,
    turnPhase: "roll",
  };
}

function buildMoveLogEntry(
  prevState: GameState,
  nextState: GameState,
  action: GameAction,
): MoveLogEntry {
  const seq = prevState.moveLog.length + 1;
  const turnNumber = prevState.turnNumber;
  const actor =
    prevState.players.find((p) => p.id === action.playerId)?.name ??
    action.playerId;

  switch (action.type) {
    case "ROLL_DICE": {
      const dice = nextState.lastDice ?? [0, 0];
      const total = dice[0] + dice[1];
      return {
        seq,
        turnNumber,
        playerId: action.playerId,
        type: action.type,
        summary: `${actor} lanzó los dados (${dice[0]} + ${dice[1]} = ${total}).`,
        payload: { dice, total },
      };
    }

    case "BUILD_SETTLEMENT":
      return {
        seq,
        turnNumber,
        playerId: action.playerId,
        type: action.type,
        summary: `${actor} construyó un poblado en ${action.vertexId}.`,
        payload: { vertexId: action.vertexId, phase: prevState.phase },
      };

    case "BUILD_ROAD":
      return {
        seq,
        turnNumber,
        playerId: action.playerId,
        type: action.type,
        summary: `${actor} construyó un camino en ${action.edgeId}.`,
        payload: {
          edgeId: action.edgeId,
          free:
            prevState.phase === "setup" ||
            prevState.subPhase === "road_building",
        },
      };

    case "BUILD_CITY":
      return {
        seq,
        turnNumber,
        playerId: action.playerId,
        type: action.type,
        summary: `${actor} mejoró un poblado a ciudad en ${action.vertexId}.`,
        payload: { vertexId: action.vertexId },
      };

    case "BANK_TRADE": {
      const receiveAmount = action.receiveAmount ?? 1;
      return {
        seq,
        turnNumber,
        playerId: action.playerId,
        type: action.type,
        summary: `${actor} intercambió ${action.giveAmount} ${action.giveResource} por ${receiveAmount} ${action.receiveResource} con el banco.`,
        payload: {
          giveResource: action.giveResource,
          giveAmount: action.giveAmount,
          receiveResource: action.receiveResource,
          receiveAmount,
        },
      };
    }

    case "PROPOSE_TRADE":
      return {
        seq,
        turnNumber,
        playerId: action.playerId,
        type: action.type,
        summary: `${actor} propuso un intercambio.`,
        payload: {
          tradeId: nextState.activeTradeOffer?.id ?? null,
          targetPlayerId: action.targetPlayerId,
        },
      };

    case "ACCEPT_TRADE":
      return {
        seq,
        turnNumber,
        playerId: action.playerId,
        type: action.type,
        summary: `${actor} aceptó el intercambio.`,
        payload: {
          tradeId: nextState.activeTradeOffer?.id ?? action.tradeId ?? null,
        },
      };

    case "REJECT_TRADE":
      return {
        seq,
        turnNumber,
        playerId: action.playerId,
        type: action.type,
        summary: `${actor} rechazó el intercambio.`,
        payload: {
          tradeId: nextState.activeTradeOffer?.id ?? action.tradeId ?? null,
        },
      };

    case "CANCEL_TRADE":
      return {
        seq,
        turnNumber,
        playerId: action.playerId,
        type: action.type,
        summary: `${actor} canceló el intercambio.`,
        payload: {
          tradeId: nextState.activeTradeOffer?.id ?? action.tradeId ?? null,
        },
      };

    case "DISCARD_RESOURCES": {
      const discarded = totalResources(action.resources);
      return {
        seq,
        turnNumber,
        playerId: action.playerId,
        type: action.type,
        summary: `${actor} descartó ${discarded} cartas por el ladrón.`,
        payload: { discarded },
      };
    }

    case "MOVE_ROBBER":
      return {
        seq,
        turnNumber,
        playerId: action.playerId,
        type: action.type,
        summary: `${actor} movió el ladrón a ${action.hexId}.`,
        payload: {
          hexId: action.hexId,
          ...(action.victimId ? { victimId: action.victimId } : {}),
        },
      };

    case "STEAL_RESOURCE": {
      const victimName =
        prevState.players.find((p) => p.id === action.victimId)?.name ??
        action.victimId;
      return {
        seq,
        turnNumber,
        playerId: action.playerId,
        type: action.type,
        summary: `${actor} robó un recurso a ${victimName}.`,
        payload: { victimId: action.victimId },
      };
    }

    case "BUY_DEV_CARD":
      return {
        seq,
        turnNumber,
        playerId: action.playerId,
        type: action.type,
        summary: `${actor} compró una carta de desarrollo.`,
      };

    case "PLAY_DEV_CARD":
      return {
        seq,
        turnNumber,
        playerId: action.playerId,
        type: action.type,
        summary: `${actor} jugó una carta de desarrollo (${action.cardType}).`,
        payload: { cardType: action.cardType },
      };

    case "END_TURN":
      return {
        seq,
        turnNumber,
        playerId: action.playerId,
        type: action.type,
        summary: `${actor} terminó su turno.`,
        payload: {
          nextPlayerId:
            nextState.players[nextState.currentPlayerIndex]?.id ?? null,
        },
      };
  }
}

function finalizeActionState(
  prevState: GameState,
  candidateState: GameState,
  action: GameAction,
): GameState {
  const withBonuses = recalculateBonuses(candidateState);
  const syncedPlayers = withBonuses.players.map((player) => {
    const { publicVp, totalVp } = calculatePlayerVictoryPoints(
      withBonuses,
      player.id,
    );
    return {
      ...player,
      victoryPoints: publicVp,
      totalVictoryPoints: totalVp,
    };
  });

  const withSyncedVp: GameState = {
    ...withBonuses,
    players: syncedPlayers,
  };

  const logEntry = buildMoveLogEntry(prevState, withSyncedVp, action);
  const withLog: GameState = {
    ...withSyncedVp,
    moveLog: [...withSyncedVp.moveLog, logEntry],
  };

  const activePlayer = withLog.players[withLog.currentPlayerIndex];
  const winner =
    (activePlayer && activePlayer.totalVictoryPoints >= withLog.victoryTarget
      ? activePlayer
      : undefined) ??
    withLog.players.find(
      (player) => player.totalVictoryPoints >= withLog.victoryTarget,
    );

  if (!winner) {
    return withLog;
  }

  return {
    ...withLog,
    phase: "finished",
    winnerId: winner.id,
    subPhase: "none",
    pendingDiscards: {},
    stealCandidates: [],
    freeRoadsRemaining: 0,
    activeTradeOffer: null,
  };
}

/**
 * Creates a fresh deterministic initial `GameState` in the `"setup"` phase.
 */
export function createInitialState(
  mode: GameMode,
  players: PlayerConfig[],
  options?: { seed?: number },
): GameState {
  if (mode !== "quick" && mode !== "classic") {
    throw new GameRuleError(
      "INVALID_GAME_MODE",
      `Unsupported game mode "${String(mode)}".`,
    );
  }
  if (!Array.isArray(players) || players.length < 1 || players.length > 4) {
    throw new GameRuleError(
      "INVALID_PLAYER_COUNT",
      `Player count must be between 1 and 4 (received ${Array.isArray(players) ? players.length : 0}).`,
    );
  }

  const seenIds = new Set<string>();
  const playerStates: PlayerState[] = players.map((config) => {
    if (typeof config.id !== "string" || config.id.trim().length === 0) {
      throw new GameRuleError(
        "INVALID_PLAYER_ID",
        "Every player must have a non-empty string id.",
      );
    }
    if (seenIds.has(config.id)) {
      throw new GameRuleError(
        "DUPLICATE_PLAYER_ID",
        `Duplicate player id "${config.id}".`,
      );
    }
    seenIds.add(config.id);

    return {
      id: config.id,
      name: config.name,
      color: config.color,
      ...(config.isBot !== undefined ? { isBot: config.isBot } : {}),
      ...(config.walletAddress !== undefined
        ? { walletAddress: config.walletAddress }
        : {}),
      resources: createEmptyHand(),
      devCards: [],
      knightsPlayed: 0,
      settlementsBuilt: 0,
      citiesBuilt: 0,
      roadsBuilt: 0,
      victoryPoints: 0,
      totalVictoryPoints: 0,
      longestRoadLength: 0,
    };
  });

  const seed = options?.seed ?? 42;
  if (typeof seed !== "number" || !Number.isFinite(seed)) {
    throw new GameRuleError(
      "INVALID_SEED",
      "Seed option must be a finite number.",
    );
  }

  const { board, rngState: boardRngState } = generateBoard(mode, seed);
  const { deck, rngState } = createDevCardDeck(mode, boardRngState);

  return {
    mode,
    seed,
    victoryTarget: VICTORY_TARGET[mode],
    phase: "setup",
    setupStep: {
      round: 1,
      expecting: "settlement",
      lastSettlementVertexId: null,
    },
    turnPhase: "roll",
    subPhase: "none",
    turnNumber: 0,
    currentPlayerIndex: 0,
    lastDice: null,
    board,
    players: playerStates,
    devCardDeck: deck,
    devCardPlayedThisTurn: false,
    tradeProposedThisTurn: false,
    freeRoadsRemaining: 0,
    pendingDiscards: {},
    stealCandidates: [],
    activeTradeOffer: null,
    longestRoadHolderId: null,
    longestRoadLength: 0,
    largestArmyHolderId: null,
    largestArmyCount: 0,
    winnerId: null,
    moveLog: [],
    rngState,
  };
}

/**
 * Returns true if `hand` contains at least every resource amount specified in `cost`.
 */
export function canAfford(
  hand: ResourceHand,
  cost: Partial<ResourceHand>,
): boolean {
  for (const resource of ALL_RESOURCES) {
    const required = cost[resource] ?? 0;
    if (hand[resource] < required) {
      return false;
    }
  }
  return true;
}

/**
 * Calculates a player's public victory points and total victory points (including VP dev cards).
 */
export function calculatePlayerVictoryPoints(
  state: GameState,
  playerId: string,
): { publicVp: number; totalVp: number } {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return { publicVp: 0, totalVp: 0 };
  }

  const publicVp =
    player.settlementsBuilt * 1 +
    player.citiesBuilt * 2 +
    (state.longestRoadHolderId === playerId ? 2 : 0) +
    (state.largestArmyHolderId === playerId ? 2 : 0);

  let vpDevCards = 0;
  for (const card of player.devCards) {
    if (card.type === "victory_point") {
      vpDevCards += 1;
    }
  }

  return {
    publicVp,
    totalVp: publicVp + vpDevCards,
  };
}

/**
 * Returns sorted valid vertex and edge placements for `playerId` respecting board rules and piece limits.
 */
export function getValidPlacements(
  state: GameState,
  playerId: string,
): { vertices: string[]; edges: string[]; cityVertices: string[] } {
  const empty = { vertices: [], edges: [], cityVertices: [] };
  const player = state.players.find((p) => p.id === playerId);
  if (!player || state.phase === "finished") {
    return empty;
  }

  const activePlayer = state.players[state.currentPlayerIndex];

  if (state.phase === "setup") {
    if (!state.setupStep || activePlayer?.id !== playerId) {
      return empty;
    }
    if (state.setupStep.expecting === "settlement") {
      return {
        vertices:
          player.settlementsBuilt < BUILD_LIMITS.settlement
            ? getValidSettlementVertices(state.board, playerId, false)
            : [],
        edges: [],
        cityVertices: [],
      };
    }
    const anchorVertexId = state.setupStep.lastSettlementVertexId;
    if (!anchorVertexId || player.roadsBuilt >= BUILD_LIMITS.road) {
      return empty;
    }
    const anchorVertex = state.board.vertices[anchorVertexId];
    if (!anchorVertex) {
      return empty;
    }
    const edges = anchorVertex.adjacentEdgeIds
      .filter((edgeId) => state.board.edges[edgeId]?.roadOwnerId === null)
      .sort(compareIds);
    return {
      vertices: [],
      edges,
      cityVertices: [],
    };
  }

  if (state.subPhase === "road_building") {
    return {
      vertices: [],
      edges:
        activePlayer?.id === playerId && player.roadsBuilt < BUILD_LIMITS.road
          ? getValidRoadEdges(state.board, playerId)
          : [],
      cityVertices: [],
    };
  }

  if (state.turnPhase !== "main" || state.subPhase !== "none") {
    return empty;
  }

  const vertices =
    player.settlementsBuilt < BUILD_LIMITS.settlement
      ? getValidSettlementVertices(state.board, playerId, true)
      : [];

  const edges =
    player.roadsBuilt < BUILD_LIMITS.road
      ? getValidRoadEdges(state.board, playerId)
      : [];

  const cityVertices =
    player.citiesBuilt < BUILD_LIMITS.city
      ? Object.values(state.board.vertices)
          .filter(
            (vertex) =>
              vertex.building?.type === "settlement" &&
              vertex.building.playerId === playerId,
          )
          .map((vertex) => vertex.id)
          .sort(compareIds)
      : [];

  return { vertices, edges, cityVertices };
}

/**
 * Pure reducer that validates and applies a `GameAction` to `state`, returning a new `GameState`.
 */
export function applyAction(state: GameState, action: GameAction): GameState {
  if (state.phase === "finished") {
    throw new GameRuleError(
      "MATCH_FINISHED",
      "Cannot apply actions after the match has finished.",
    );
  }

  const actorExists = state.players.some((p) => p.id === action.playerId);
  if (!actorExists) {
    throw new GameRuleError(
      "UNKNOWN_PLAYER",
      `Player "${action.playerId}" is not part of this match.`,
    );
  }

  const currentPlayer = state.players[state.currentPlayerIndex];
  if (!currentPlayer) {
    throw new GameRuleError(
      "INVALID_STATE",
      `Invalid currentPlayerIndex ${state.currentPlayerIndex}.`,
    );
  }

  if (state.phase === "setup") {
    if (action.playerId !== currentPlayer.id) {
      throw new GameRuleError(
        "NOT_ACTIVE_PLAYER",
        `Player "${action.playerId}" is not the active setup player.`,
      );
    }
    const nextState = applySetupAction(state, action);
    return finalizeActionState(state, nextState, action);
  }

  if (!isTurnOwnershipExempt(action) && action.playerId !== currentPlayer.id) {
    throw new GameRuleError(
      "NOT_ACTIVE_PLAYER",
      `Player "${action.playerId}" is not the active player.`,
    );
  }

  let nextState: GameState;
  switch (action.type) {
    case "ROLL_DICE":
      nextState = applyRollDice(state, action);
      break;
    case "BUILD_SETTLEMENT":
      nextState = applyBuildSettlementPlaying(state, action);
      break;
    case "BUILD_ROAD":
      nextState = applyBuildRoadPlaying(state, action);
      break;
    case "BUILD_CITY":
      nextState = applyBuildCityPlaying(state, action);
      break;
    case "BANK_TRADE":
      nextState = applyBankTrade(state, action);
      break;
    case "PROPOSE_TRADE":
      nextState = applyProposeTrade(state, action);
      break;
    case "ACCEPT_TRADE":
    case "REJECT_TRADE":
    case "CANCEL_TRADE":
      nextState = applyTradeResponse(state, action);
      break;
    case "DISCARD_RESOURCES":
      nextState = handleDiscardResources(state, action);
      break;
    case "MOVE_ROBBER":
      nextState = handleMoveRobber(state, action);
      break;
    case "STEAL_RESOURCE":
      nextState = handleStealResource(state, action);
      break;
    case "BUY_DEV_CARD":
      nextState = handleBuyDevCard(state, action);
      break;
    case "PLAY_DEV_CARD":
      nextState = handlePlayDevCard(state, action);
      break;
    case "END_TURN":
      nextState = applyEndTurn(state);
      break;
  }

  return finalizeActionState(state, nextState, action);
}
