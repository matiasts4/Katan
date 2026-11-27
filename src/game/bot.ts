import {
  getEligibleRobberVictims,
  getPlayerTradeRate,
  hasValidRoadPlacementForPlayer,
  computePlayerLongestRoad,
} from "./expansion";
import { canAfford, getValidPlacements } from "./rules";
import {
  ALL_RESOURCES,
  BUILD_COSTS,
  BUILD_LIMITS,
  PIP_COUNT,
  type BoardState,
  type BotDecision,
  type BotVoiceEventType,
  type DevCardInstance,
  type GameAction,
  GameRuleError,
  type GameState,
  type PlayerState,
  type PortNode,
  type Resource,
  type ResourceHand,
  type TradeEvaluation,
  type TradeProposal,
  cloneHand,
  totalResources,
} from "./types";

type BuildKey = keyof typeof BUILD_COSTS;

const RESOURCE_LABEL_ES: Record<Resource, string> = {
  wood: "madera",
  brick: "ladrillo",
  wheat: "trigo",
  sheep: "oveja",
  ore: "mineral",
};

const BUILD_LABEL_ES: Record<BuildKey, string> = {
  city: "ciudad",
  settlement: "poblado",
  dev_card: "carta de desarrollo",
  road: "camino",
};

const BUILD_UTILITY_WEIGHTS: Record<BuildKey, number> = {
  city: 6.0,
  settlement: 5.5,
  dev_card: 2.4,
  road: 1.8,
};

function formatResourceListEs(hand: Partial<ResourceHand>): string {
  const parts: string[] = [];
  for (const resource of ALL_RESOURCES) {
    const amount = hand[resource] ?? 0;
    if (amount > 0) {
      parts.push(`${amount} de ${RESOURCE_LABEL_ES[resource]}`);
    }
  }
  return parts.length > 0 ? parts.join(" y ") : "recursos";
}

function getPlayerName(state: GameState, playerId: string): string {
  return state.players.find((p) => p.id === playerId)?.name ?? playerId;
}

function buildPortMap(board: BoardState): Map<string, PortNode> {
  const map = new Map<string, PortNode>();
  for (const port of board.ports) {
    map.set(port.id, port);
  }
  return map;
}

function getCoveredResources(board: BoardState, playerId: string): Set<Resource> {
  const covered = new Set<Resource>();
  for (const vertex of Object.values(board.vertices)) {
    if (vertex.building?.playerId !== playerId) {
      continue;
    }
    for (const hexId of vertex.adjacentHexIds) {
      const hex = board.hexes[hexId];
      if (hex && hex.terrain !== "desert") {
        covered.add(hex.terrain);
      }
    }
  }
  return covered;
}

function getProductionPipsByResource(
  board: BoardState,
  playerId: string,
): Record<Resource, number> {
  const pips: Record<Resource, number> = {
    wood: 0,
    brick: 0,
    wheat: 0,
    sheep: 0,
    ore: 0,
  };
  for (const vertex of Object.values(board.vertices)) {
    if (vertex.building?.playerId !== playerId) {
      continue;
    }
    const mult = vertex.building.type === "city" ? 2 : 1;
    for (const hexId of vertex.adjacentHexIds) {
      const hex = board.hexes[hexId];
      if (!hex || hex.terrain === "desert" || hex.id === board.robberHexId) {
        continue;
      }
      const pip = hex.numberToken !== null ? (PIP_COUNT[hex.numberToken] ?? 0) : 0;
      pips[hex.terrain] += pip * mult;
    }
  }
  return pips;
}

function isVertexDistanceClear(board: BoardState, vertexId: string): boolean {
  const vertex = board.vertices[vertexId];
  if (!vertex || vertex.building !== null) {
    return false;
  }
  return vertex.adjacentVertexIds.every(
    (adjId) => board.vertices[adjId]?.building === null,
  );
}

function scoreSettlementVertex(
  state: GameState,
  playerId: string,
  vertexId: string,
  portMap: ReadonlyMap<string, PortNode>,
  coveredResources: ReadonlySet<Resource>,
): number {
  const vertex = state.board.vertices[vertexId];
  if (!vertex) {
    return -Infinity;
  }

  let pipSum = 0;
  const vertexResources = new Set<Resource>();

  for (const hexId of vertex.adjacentHexIds) {
    const hex = state.board.hexes[hexId];
    if (!hex || hex.terrain === "desert") {
      continue;
    }
    const pip = hex.numberToken !== null ? (PIP_COUNT[hex.numberToken] ?? 0) : 0;
    pipSum += hex.id === state.board.robberHexId ? pip * 0.7 : pip;
    vertexResources.add(hex.terrain);
  }

  let diversityBonus = Math.max(0, vertexResources.size - 1) * 1.5;
  for (const res of vertexResources) {
    if (!coveredResources.has(res)) {
      diversityBonus += 1.25;
    }
  }

  let portBonus = 0;
  if (vertex.portId !== null) {
    const port = portMap.get(vertex.portId);
    if (port) {
      if (port.ratio === 2 && port.resource !== "any") {
        if (vertexResources.has(port.resource)) {
          portBonus = 2.0;
        } else if (coveredResources.has(port.resource)) {
          portBonus = 1.0;
        } else {
          portBonus = 0.3;
        }
      } else {
        portBonus = 1.5;
      }
    }
  }

  const criticalEarly = (["wood", "brick", "wheat"] as const).reduce(
    (acc, res) => acc + (vertexResources.has(res) ? 0.15 : 0),
    0,
  );

  return pipSum + diversityBonus + portBonus + criticalEarly;
}

function scoreCityVertex(
  state: GameState,
  vertexId: string,
  portMap: ReadonlyMap<string, PortNode>,
): number {
  const vertex = state.board.vertices[vertexId];
  if (!vertex) {
    return -Infinity;
  }

  let pipSum = 0;
  const adjacentResources = new Set<Resource>();

  for (const hexId of vertex.adjacentHexIds) {
    const hex = state.board.hexes[hexId];
    if (!hex || hex.terrain === "desert") {
      continue;
    }
    const pip = hex.numberToken !== null ? (PIP_COUNT[hex.numberToken] ?? 0) : 0;
    pipSum += hex.id === state.board.robberHexId ? pip * 0.7 : pip;
    adjacentResources.add(hex.terrain);
  }

  let portBonus = 0;
  if (vertex.portId !== null) {
    const port = portMap.get(vertex.portId);
    if (port && port.resource !== "any" && adjacentResources.has(port.resource)) {
      portBonus = 0.5;
    }
  }

  return pipSum + adjacentResources.size * 0.4 + portBonus;
}

function scoreSetupRoadEdge(
  state: GameState,
  playerId: string,
  edgeId: string,
  anchorVertexId: string,
  portMap: ReadonlyMap<string, PortNode>,
  coveredResources: ReadonlySet<Resource>,
): number {
  const edge = state.board.edges[edgeId];
  if (!edge) {
    return -Infinity;
  }

  const farVertexId =
    edge.vertexIds[0] === anchorVertexId ? edge.vertexIds[1] : edge.vertexIds[0];
  const farVertex = state.board.vertices[farVertexId];
  if (!farVertex) {
    return -Infinity;
  }

  let maxFarPip = 0;
  let sumFarPip = 0;
  for (const hexId of farVertex.adjacentHexIds) {
    const hex = state.board.hexes[hexId];
    if (!hex || hex.terrain === "desert") {
      continue;
    }
    const pip = hex.numberToken !== null ? (PIP_COUNT[hex.numberToken] ?? 0) : 0;
    if (pip > maxFarPip) {
      maxFarPip = pip;
    }
    sumFarPip += pip;
  }

  let bestOpenNeighborScore = 0;
  for (const nextVertexId of farVertex.adjacentVertexIds) {
    if (nextVertexId === anchorVertexId) {
      continue;
    }
    if (isVertexDistanceClear(state.board, nextVertexId)) {
      const candidateScore = scoreSettlementVertex(
        state,
        playerId,
        nextVertexId,
        portMap,
        coveredResources,
      );
      if (candidateScore > bestOpenNeighborScore) {
        bestOpenNeighborScore = candidateScore;
      }
    }
  }

  const junctionBonus = farVertex.adjacentVertexIds.length >= 3 ? 0.5 : 0;
  const farPortBonus = farVertex.portId !== null ? 0.6 : 0;

  return (
    maxFarPip * 1.4 +
    sumFarPip * 0.25 +
    bestOpenNeighborScore * 0.9 +
    junctionBonus +
    farPortBonus
  );
}

interface RoadEdgeAssessment {
  edgeId: string;
  score: number;
  unlocksSettlement: boolean;
  extendsTowardOpenSpot: boolean;
  helpsLongestRoad: boolean;
}

function assessRoadEdge(
  state: GameState,
  player: PlayerState,
  edgeId: string,
  portMap: ReadonlyMap<string, PortNode>,
  coveredResources: ReadonlySet<Resource>,
  currentRoadLen: number,
  maxOpponentRoadLen: number,
): RoadEdgeAssessment {
  const edge = state.board.edges[edgeId];
  if (!edge) {
    return {
      edgeId,
      score: -Infinity,
      unlocksSettlement: false,
      extendsTowardOpenSpot: false,
      helpsLongestRoad: false,
    };
  }

  const playerId = player.id;
  const canPlaceMoreSettlements = player.settlementsBuilt < BUILD_LIMITS.settlement;

  let unlocksSettlement = false;
  let bestDirectUnlockScore = 0;
  let extendsTowardOpenSpot = false;
  let bestTwoHopScore = 0;

  for (const vId of edge.vertexIds) {
    const vertex = state.board.vertices[vId];
    if (!vertex) {
      continue;
    }

    const alreadyConnected = vertex.adjacentEdgeIds.some(
      (adjEdgeId) => state.board.edges[adjEdgeId]?.roadOwnerId === playerId,
    );

    if (
      canPlaceMoreSettlements &&
      !alreadyConnected &&
      isVertexDistanceClear(state.board, vId)
    ) {
      unlocksSettlement = true;
      const vScore = scoreSettlementVertex(
        state,
        playerId,
        vId,
        portMap,
        coveredResources,
      );
      if (vScore > bestDirectUnlockScore) {
        bestDirectUnlockScore = vScore;
      }
    }

    if (
      vertex.building === null ||
      vertex.building.playerId === playerId
    ) {
      for (const nextId of vertex.adjacentVertexIds) {
        if (
          canPlaceMoreSettlements &&
          isVertexDistanceClear(state.board, nextId)
        ) {
          extendsTowardOpenSpot = true;
          const nextScore = scoreSettlementVertex(
            state,
            playerId,
            nextId,
            portMap,
            coveredResources,
          );
          if (nextScore > bestTwoHopScore) {
            bestTwoHopScore = nextScore;
          }
        }
      }
    }
  }

  const simulatedBoard: BoardState = {
    ...state.board,
    edges: {
      ...state.board.edges,
      [edgeId]: { ...edge, roadOwnerId: playerId },
    },
  };
  const simulatedRoadLen = computePlayerLongestRoad(simulatedBoard, playerId);
  const roadLenGain = Math.max(0, simulatedRoadLen - currentRoadLen);
  const helpsLongestRoad =
    roadLenGain > 0 &&
    (simulatedRoadLen >= 3 ||
      (state.longestRoadHolderId !== playerId &&
        simulatedRoadLen >= Math.max(4, maxOpponentRoadLen)) ||
      (state.longestRoadHolderId === playerId &&
        currentRoadLen <= maxOpponentRoadLen + 1));

  let score = 0;
  if (unlocksSettlement) {
    score += 25 + bestDirectUnlockScore * 1.4;
  }
  if (extendsTowardOpenSpot) {
    score += 10 + bestTwoHopScore * 0.8;
  }
  if (helpsLongestRoad) {
    const stealsLongestRoad =
      state.longestRoadHolderId !== playerId &&
      simulatedRoadLen >= 5 &&
      simulatedRoadLen > maxOpponentRoadLen;
    score += stealsLongestRoad ? 22 : roadLenGain * 6;
  }

  // Fallback tie-breaker based on max pip of endpoints.
  let endpointPipBonus = 0;
  for (const vId of edge.vertexIds) {
    const v = state.board.vertices[vId];
    if (!v) continue;
    for (const hId of v.adjacentHexIds) {
      const hex = state.board.hexes[hId];
      if (hex && hex.terrain !== "desert" && hex.numberToken !== null) {
        endpointPipBonus += (PIP_COUNT[hex.numberToken] ?? 0) * 0.1;
      }
    }
  }

  return {
    edgeId,
    score: score + endpointPipBonus,
    unlocksSettlement,
    extendsTowardOpenSpot,
    helpsLongestRoad,
  };
}

function getMaxOpponentRoadLength(state: GameState, botId: string): number {
  let maxLen = 0;
  for (const player of state.players) {
    if (player.id !== botId && player.longestRoadLength > maxLen) {
      maxLen = player.longestRoadLength;
    }
  }
  return maxLen;
}

function getMaxOpponentKnights(state: GameState, botId: string): number {
  let maxKnights = 0;
  for (const player of state.players) {
    if (player.id !== botId && player.knightsPlayed > maxKnights) {
      maxKnights = player.knightsPlayed;
    }
  }
  return maxKnights;
}

function getLeaderOpponentVp(state: GameState, botId: string): number {
  let maxVp = 0;
  for (const player of state.players) {
    if (player.id !== botId && player.victoryPoints > maxVp) {
      maxVp = player.victoryPoints;
    }
  }
  return maxVp;
}

function isRobberBlockingBot(state: GameState, botId: string): boolean {
  const robberHex = state.board.hexes[state.board.robberHexId];
  if (!robberHex) {
    return false;
  }
  return robberHex.vertexIds.some(
    (vertexId) => state.board.vertices[vertexId]?.building?.playerId === botId,
  );
}

function playerHasSettlementOnBoard(board: BoardState, playerId: string): boolean {
  return Object.values(board.vertices).some(
    (v) => v.building?.type === "settlement" && v.building.playerId === playerId,
  );
}

function isValidTargetBuildAvailable(
  state: GameState,
  build: BuildKey,
  placements: { vertices: string[]; edges: string[]; cityVertices: string[] },
  usefulRoadAvailable: boolean,
): boolean {
  switch (build) {
    case "city":
      return placements.cityVertices.length > 0;
    case "settlement":
      return placements.vertices.length > 0;
    case "dev_card":
      return state.devCardDeck.length > 0;
    case "road":
      return placements.edges.length > 0 && usefulRoadAvailable;
  }
}

function findSingleStepBankTrade(
  state: GameState,
  player: PlayerState,
  targets: readonly BuildKey[],
  placements: { vertices: string[]; edges: string[]; cityVertices: string[] },
  usefulRoadAvailable: boolean,
): {
  action: Extract<GameAction, { type: "BANK_TRADE" }>;
  targetBuild: BuildKey;
  rate: 2 | 3 | 4;
} | null {
  const hand = player.resources;

  for (const targetBuild of targets) {
    if (
      !isValidTargetBuildAvailable(
        state,
        targetBuild,
        placements,
        usefulRoadAvailable,
      )
    ) {
      continue;
    }

    const cost = BUILD_COSTS[targetBuild];
    const deficits: Array<{ resource: Resource; missing: number }> = [];
    for (const resource of ALL_RESOURCES) {
      const missing = Math.max(0, (cost[resource] ?? 0) - hand[resource]);
      if (missing > 0) {
        deficits.push({ resource, missing });
      }
    }

    if (deficits.length !== 1) {
      continue;
    }

    const { resource: receiveResource, missing: receiveAmount } = deficits[0];

    let bestCandidate: {
      giveResource: Resource;
      giveAmount: number;
      rate: 2 | 3 | 4;
      remainingSurplus: number;
    } | null = null;

    for (const giveResource of ALL_RESOURCES) {
      if (giveResource === receiveResource) {
        continue;
      }
      const rate = getPlayerTradeRate(state, player.id, giveResource);
      const giveAmount = rate * receiveAmount;
      const keepRequired = cost[giveResource] ?? 0;
      const remainingAfterTrade = hand[giveResource] - giveAmount;

      if (remainingAfterTrade < keepRequired) {
        continue;
      }

      const remainingSurplus = remainingAfterTrade - keepRequired;
      if (
        !bestCandidate ||
        rate < bestCandidate.rate ||
        (rate === bestCandidate.rate &&
          remainingSurplus > bestCandidate.remainingSurplus)
      ) {
        bestCandidate = {
          giveResource,
          giveAmount,
          rate,
          remainingSurplus,
        };
      }
    }

    if (bestCandidate) {
      return {
        action: {
          type: "BANK_TRADE",
          playerId: player.id,
          giveResource: bestCandidate.giveResource,
          giveAmount: bestCandidate.giveAmount,
          receiveResource,
          receiveAmount,
        },
        targetBuild,
        rate: bestCandidate.rate,
      };
    }
  }

  return null;
}

function selectDiscardHand(
  state: GameState,
  player: PlayerState,
  requiredDiscard: number,
): Partial<ResourceHand> {
  const hand = player.resources;
  const totalHeld = totalResources(hand);
  const keepBudget = Math.max(0, totalHeld - requiredDiscard);
  const pipsByResource = getProductionPipsByResource(state.board, player.id);

  const canAimCity =
    player.citiesBuilt < BUILD_LIMITS.city &&
    playerHasSettlementOnBoard(state.board, player.id);
  const canAimSettlement = player.settlementsBuilt < BUILD_LIMITS.settlement;

  const cityMatched = ALL_RESOURCES.reduce(
    (sum, r) => sum + Math.min(hand[r], BUILD_COSTS.city[r] ?? 0),
    0,
  );
  const settlementMatched = ALL_RESOURCES.reduce(
    (sum, r) => sum + Math.min(hand[r], BUILD_COSTS.settlement[r] ?? 0),
    0,
  );

  // Choose primary build to protect when keeping cards after discard.
  let primaryCost: Partial<ResourceHand> = {};
  if (canAimCity && cityMatched === 5 && keepBudget >= 5) {
    primaryCost = BUILD_COSTS.city;
  } else if (canAimSettlement && settlementMatched === 4 && keepBudget >= 4) {
    primaryCost = BUILD_COSTS.settlement;
  } else if (canAimCity && cityMatched >= 3 && cityMatched >= settlementMatched) {
    primaryCost = BUILD_COSTS.city;
  } else if (canAimSettlement && settlementMatched >= 2) {
    primaryCost = BUILD_COSTS.settlement;
  } else if (canAimCity) {
    primaryCost = BUILD_COSTS.city;
  }

  const cards: Array<{ resource: Resource; keepScore: number }> = [];

  for (const resource of ALL_RESOURCES) {
    const count = hand[resource];
    const scarcityBonus = (10 - Math.min(8, pipsByResource[resource])) * 0.4;
    const primaryReq = primaryCost[resource] ?? 0;

    for (let copyIdx = 1; copyIdx <= count; copyIdx += 1) {
      let keepScore = scarcityBonus;

      if (copyIdx <= primaryReq) {
        // Protect copies required by the prioritized City/Settlement build.
        keepScore += 20 - (copyIdx - 1) * 0.1;
      } else {
        keepScore -= (copyIdx - primaryReq) * 1.8;
      }

      if (canAimCity && copyIdx <= (BUILD_COSTS.city[resource] ?? 0)) {
        keepScore += 4.0;
      }
      if (canAimSettlement && copyIdx <= (BUILD_COSTS.settlement[resource] ?? 0)) {
        keepScore += 3.5;
      }
      if (
        state.devCardDeck.length > 0 &&
        copyIdx <= (BUILD_COSTS.dev_card[resource] ?? 0)
      ) {
        keepScore += 1.5;
      }
      if (
        player.roadsBuilt < BUILD_LIMITS.road &&
        copyIdx <= (BUILD_COSTS.road[resource] ?? 0)
      ) {
        keepScore += 1.0;
      }

      cards.push({ resource, keepScore });
    }
  }

  cards.sort((a, b) => a.keepScore - b.keepScore);

  const discarded: Partial<ResourceHand> = {};
  for (let i = 0; i < requiredDiscard && i < cards.length; i += 1) {
    const res = cards[i].resource;
    discarded[res] = (discarded[res] ?? 0) + 1;
  }

  return discarded;
}

function selectRobberTarget(
  state: GameState,
  botId: string,
): { hexId: string; victimId: string | null } {
  const playerById = new Map<string, PlayerState>();
  for (const player of state.players) {
    playerById.set(player.id, player);
  }

  let bestHexId: string | null = null;
  let bestHexScore = -Infinity;

  const hexIds = Object.keys(state.board.hexes).sort();
  for (const hexId of hexIds) {
    if (hexId === state.board.robberHexId) {
      continue;
    }
    const hex = state.board.hexes[hexId];
    const pip =
      hex.terrain !== "desert" && hex.numberToken !== null
        ? (PIP_COUNT[hex.numberToken] ?? 0)
        : 0;

    let score = 0;
    let touchesBot = false;
    const opponentOwners = new Set<string>();

    for (const vertexId of hex.vertexIds) {
      const building = state.board.vertices[vertexId]?.building;
      if (!building) {
        continue;
      }
      if (building.playerId === botId) {
        touchesBot = true;
        score -= building.type === "city" ? 2000 : 1000;
        continue;
      }

      const opp = playerById.get(building.playerId);
      if (!opp) {
        continue;
      }
      const mult = building.type === "city" ? 2 : 1;
      const oppCards = totalResources(opp.resources);
      score += pip * mult * 1.5;
      if (!opponentOwners.has(opp.id)) {
        opponentOwners.add(opp.id);
        score += opp.victoryPoints * 3.5 + (oppCards >= 1 ? 6 : 0) + Math.min(4, oppCards) * 0.4;
      }
    }

    if (!touchesBot && opponentOwners.size === 0) {
      // Empty neutral hex scores 0 (above self-hexes, below opponent hexes).
      score = 0;
    } else if (!touchesBot && pip > 0) {
      // Prefer blocking actual resource production over parking on the desert.
      score += 8;
    }

    if (score > bestHexScore) {
      bestHexScore = score;
      bestHexId = hexId;
    }
  }

  if (!bestHexId) {
    throw new GameRuleError(
      "INVALID_BOARD",
      "No alternative hex found to move the robber.",
    );
  }

  const eligibleVictims = getEligibleRobberVictims(state, bestHexId, botId);
  if (eligibleVictims.length === 0) {
    return { hexId: bestHexId, victimId: null };
  }

  const bestVictimId = pickHighestPriorityVictim(state, eligibleVictims);
  return { hexId: bestHexId, victimId: bestVictimId };
}

function pickHighestPriorityVictim(
  state: GameState,
  candidateIds: readonly string[],
): string {
  const playerById = new Map<string, PlayerState>();
  for (const player of state.players) {
    playerById.set(player.id, player);
  }

  let bestId = candidateIds[0];
  let bestScore = -Infinity;

  for (const id of candidateIds) {
    const player = playerById.get(id);
    if (!player) {
      continue;
    }
    const cardCount = totalResources(player.resources);
    const score = player.victoryPoints * 100 + cardCount * 2;
    if (score > bestScore) {
      bestScore = score;
      bestId = id;
    }
  }

  return bestId;
}

function chooseYearOfPlentyResources(
  state: GameState,
  player: PlayerState,
  placements: { vertices: string[]; edges: string[]; cityVertices: string[] },
): [Resource, Resource] {
  const hand = player.resources;
  const pips = getProductionPipsByResource(state.board, player.id);

  const rankedResources = [...ALL_RESOURCES].sort((a, b) => {
    const scoreA = (hand[a] === 0 ? 3 : 0) + (8 - Math.min(8, pips[a]));
    const scoreB = (hand[b] === 0 ? 3 : 0) + (8 - Math.min(8, pips[b]));
    return scoreB - scoreA;
  });

  const goals: BuildKey[] = [];
  if (placements.cityVertices.length > 0) goals.push("city");
  if (placements.vertices.length > 0) goals.push("settlement");
  if (state.devCardDeck.length > 0) goals.push("dev_card");
  if (placements.edges.length > 0) goals.push("road");

  for (const goal of goals) {
    const cost = BUILD_COSTS[goal];
    const missing: Resource[] = [];
    for (const res of ALL_RESOURCES) {
      const deficit = Math.max(0, (cost[res] ?? 0) - hand[res]);
      for (let i = 0; i < deficit; i += 1) {
        missing.push(res);
      }
    }
    if (missing.length === 2) {
      return [missing[0], missing[1]];
    }
    if (missing.length === 1) {
      const secondary =
        rankedResources.find((r) => r !== missing[0]) ?? missing[0];
      return [missing[0], secondary];
    }
  }

  for (const goal of goals) {
    const cost = BUILD_COSTS[goal];
    const missing: Resource[] = [];
    for (const res of ALL_RESOURCES) {
      const deficit = Math.max(0, (cost[res] ?? 0) - hand[res]);
      for (let i = 0; i < deficit; i += 1) {
        missing.push(res);
      }
    }
    if (missing.length >= 2) {
      return [missing[0], missing[1]];
    }
  }

  return [rankedResources[0], rankedResources[1] ?? rankedResources[0]];
}

function findBestMonopolyResource(
  state: GameState,
  botId: string,
): { resource: Resource; total: number } | null {
  let bestResource: Resource | null = null;
  let bestTotal = 0;

  for (const resource of ALL_RESOURCES) {
    let opponentTotal = 0;
    for (const player of state.players) {
      if (player.id !== botId) {
        opponentTotal += player.resources[resource];
      }
    }
    if (opponentTotal > bestTotal) {
      bestTotal = opponentTotal;
      bestResource = resource;
    }
  }

  if (!bestResource || bestTotal < 2) {
    return null;
  }
  return { resource: bestResource, total: bestTotal };
}

function pickBeneficialDevCardAction(
  state: GameState,
  player: PlayerState,
  placements: { vertices: string[]; edges: string[]; cityVertices: string[] },
): {
  action: Extract<GameAction, { type: "PLAY_DEV_CARD" }>;
  reasoning: string;
} | null {
  if (state.devCardPlayedThisTurn) {
    return null;
  }

  const playableCards = player.devCards.filter(
    (card) =>
      !card.played &&
      card.boughtTurn < state.turnNumber &&
      card.type !== "victory_point",
  );
  if (playableCards.length === 0) {
    return null;
  }

  const findCard = (type: DevCardInstance["type"]): DevCardInstance | undefined =>
    playableCards.find((c) => c.type === type);

  const knightCard = findCard("knight");
  const maxOppKnights = getMaxOpponentKnights(state, player.id);
  const newKnights = player.knightsPlayed + 1;
  const securesLargestArmy =
    newKnights >= 3 &&
    state.largestArmyHolderId !== player.id &&
    newKnights > maxOppKnights;

  if (
    knightCard &&
    securesLargestArmy &&
    player.totalVictoryPoints + 2 >= state.victoryTarget &&
    Object.keys(state.board.hexes).length > 1
  ) {
    return {
      action: {
        type: "PLAY_DEV_CARD",
        playerId: player.id,
        cardId: knightCard.id,
        cardType: "knight",
      },
      reasoning: "Playing Knight immediately claims Largest Army and wins the match.",
    };
  }

  const yopCard = findCard("year_of_plenty");
  if (yopCard) {
    const resources = chooseYearOfPlentyResources(state, player, placements);
    return {
      action: {
        type: "PLAY_DEV_CARD",
        playerId: player.id,
        cardId: yopCard.id,
        cardType: "year_of_plenty",
        resources,
      },
      reasoning: `Playing Year of Plenty for ${resources[0]} and ${resources[1]} to accelerate construction.`,
    };
  }

  const monopolyCard = findCard("monopoly");
  if (monopolyCard) {
    const target = findBestMonopolyResource(state, player.id);
    if (target) {
      return {
        action: {
          type: "PLAY_DEV_CARD",
          playerId: player.id,
          cardId: monopolyCard.id,
          cardType: "monopoly",
          resource: target.resource,
        },
        reasoning: `Playing Monopoly on ${target.resource} to claim ${target.total} opponent cards.`,
      };
    }
  }

  const roadBuildingCard = findCard("road_building");
  if (
    roadBuildingCard &&
    player.roadsBuilt < BUILD_LIMITS.road &&
    hasValidRoadPlacementForPlayer(state.board, player.id)
  ) {
    return {
      action: {
        type: "PLAY_DEV_CARD",
        playerId: player.id,
        cardId: roadBuildingCard.id,
        cardType: "road_building",
      },
      reasoning: "Playing Road Building for free road expansion.",
    };
  }

  if (knightCard && Object.keys(state.board.hexes).length > 1) {
    const robberBlocking = isRobberBlockingBot(state, player.id);
    const leaderNearWin = getLeaderOpponentVp(state, player.id) >= state.victoryTarget - 2;
    const contestsArmy =
      newKnights >= 3 && state.largestArmyHolderId !== player.id;

    if (robberBlocking || contestsArmy || leaderNearWin) {
      return {
        action: {
          type: "PLAY_DEV_CARD",
          playerId: player.id,
          cardId: knightCard.id,
          cardType: "knight",
        },
        reasoning: robberBlocking
          ? "Playing Knight to clear the robber off our producing hex."
          : contestsArmy
            ? "Playing Knight to contest Largest Army."
            : "Playing Knight to slow down the leading opponent.",
      };
    }
  }

  return null;
}

function findTradeProposalAction(
  state: GameState,
  player: PlayerState,
  placements: { vertices: string[]; edges: string[]; cityVertices: string[] },
  usefulRoadAvailable: boolean,
): {
  action: Extract<GameAction, { type: "PROPOSE_TRADE" }>;
  reasoning: string;
} | null {
  if (
    state.tradeProposedThisTurn ||
    (state.activeTradeOffer && state.activeTradeOffer.status === "open")
  ) {
    return null;
  }

  const hand = player.resources;
  const targetGoals: BuildKey[] = [];
  if (placements.cityVertices.length > 0) targetGoals.push("city");
  if (placements.vertices.length > 0) targetGoals.push("settlement");
  if (state.devCardDeck.length > 0) targetGoals.push("dev_card");
  if (placements.edges.length > 0 && usefulRoadAvailable) targetGoals.push("road");

  const opponents = state.players.filter((p) => p.id !== player.id);
  if (opponents.length === 0) {
    return null;
  }

  for (const goal of targetGoals) {
    const cost = BUILD_COSTS[goal];
    const neededResources = ALL_RESOURCES.filter(
      (res) => (cost[res] ?? 0) > hand[res],
    );
    if (neededResources.length === 0) {
      continue;
    }

    for (const neededRes of neededResources) {
      const candidateGiveResources = ALL_RESOURCES.filter(
        (res) =>
          res !== neededRes &&
          hand[res] >= 2 &&
          hand[res] - 1 >= (cost[res] ?? 0),
      ).sort((a, b) => hand[b] - hand[a]);

      if (candidateGiveResources.length === 0) {
        continue;
      }

      const candidates = opponents
        .filter((opp) => opp.resources[neededRes] >= 1)
        .sort((a, b) => a.victoryPoints - b.victoryPoints);

      for (const opp of candidates) {
        const giveRes =
          candidateGiveResources.find((r) => opp.resources[r] === 0) ??
          candidateGiveResources[0];
        const keepNeeded = cost[giveRes] ?? 0;
        const surplusAboveGoal = hand[giveRes] - keepNeeded;
        const giveAmount =
          hand[giveRes] >= 3 && surplusAboveGoal >= 3 ? 2 : 1;

        return {
          action: {
            type: "PROPOSE_TRADE",
            playerId: player.id,
            targetPlayerId: opp.id,
            give: { [giveRes]: giveAmount },
            receive: { [neededRes]: 1 },
          },
          reasoning: `Proposing ${giveAmount}:1 trade (${giveRes} for ${neededRes}) with ${opp.name} toward ${goal}.`,
        };
      }
    }
  }

  return null;
}

function addResourceDelta(
  hand: ResourceHand,
  delta: Partial<ResourceHand>,
): ResourceHand {
  const next = cloneHand(hand);
  for (const resource of ALL_RESOURCES) {
    next[resource] += delta[resource] ?? 0;
  }
  return next;
}

function subtractResourceDelta(
  hand: ResourceHand,
  delta: Partial<ResourceHand>,
): ResourceHand {
  const next = cloneHand(hand);
  for (const resource of ALL_RESOURCES) {
    next[resource] = Math.max(0, next[resource] - (delta[resource] ?? 0));
  }
  return next;
}

function computeHandUtility(
  state: GameState,
  player: PlayerState,
  hand: ResourceHand,
  viableBuilds: Readonly<Record<BuildKey, boolean>>,
): number {
  const pips = getProductionPipsByResource(state.board, player.id);
  let marginalValue = 0;

  for (const resource of ALL_RESOURCES) {
    const count = hand[resource];
    const pip = pips[resource];
    const scarcityMult =
      pip === 0 ? 1.35 : pip <= 3 ? 1.15 : pip <= 6 ? 1.0 : 0.85;

    for (let i = 1; i <= count; i += 1) {
      const unitWeight = i === 1 ? 1.25 : i === 2 ? 1.0 : i === 3 ? 0.75 : 0.55;
      marginalValue += unitWeight * scarcityMult;
    }
  }

  const buildScores: number[] = [];
  for (const buildKey of ["city", "settlement", "dev_card", "road"] as const) {
    if (!viableBuilds[buildKey]) {
      continue;
    }
    const cost = BUILD_COSTS[buildKey];
    let totalRequired = 0;
    let totalMatched = 0;
    for (const resource of ALL_RESOURCES) {
      const req = cost[resource] ?? 0;
      if (req > 0) {
        totalRequired += req;
        totalMatched += Math.min(hand[resource], req);
      }
    }
    if (totalRequired === 0) {
      continue;
    }
    const weight = BUILD_UTILITY_WEIGHTS[buildKey];
    if (totalMatched === totalRequired) {
      buildScores.push(weight);
    } else {
      buildScores.push((totalMatched / totalRequired) * weight * 0.35);
    }
  }

  buildScores.sort((a, b) => b - a);
  const topBuild = buildScores[0] ?? 0;
  const secondBuild = buildScores[1] ?? 0;

  return marginalValue + topBuild + secondBuild * 0.25;
}

function computeImmediateProposerWinRisk(
  state: GameState,
  proposer: PlayerState,
  offer: TradeProposal,
): boolean {
  const proposerAfter = addResourceDelta(
    subtractResourceDelta(proposer.resources, offer.give),
    offer.receive,
  );

  const hasSettlementToUpgrade =
    proposer.citiesBuilt < BUILD_LIMITS.city &&
    playerHasSettlementOnBoard(state.board, proposer.id);
  const canAffordCityAfter =
    hasSettlementToUpgrade && canAfford(proposerAfter, BUILD_COSTS.city);

  const hasSettlementSlot =
    proposer.settlementsBuilt < BUILD_LIMITS.settlement &&
    (state.turnPhase === "main" && state.subPhase === "none"
      ? getValidPlacements(state, proposer.id).vertices.length > 0
      : true);
  const canAffordSettlementAfter =
    hasSettlementSlot && canAfford(proposerAfter, BUILD_COSTS.settlement);

  const canWinLongestRoadAfter =
    proposer.roadsBuilt < BUILD_LIMITS.road &&
    canAfford(proposerAfter, BUILD_COSTS.road) &&
    state.longestRoadHolderId !== proposer.id &&
    proposer.longestRoadLength + 1 >= 5 &&
    proposer.longestRoadLength + 1 > state.longestRoadLength &&
    hasValidRoadPlacementForPlayer(state.board, proposer.id);

  let immediateVpGain = 0;
  if (canAffordCityAfter) {
    immediateVpGain += 1;
  }
  if (canAffordSettlementAfter) {
    // Only count an additional +1 VP if proposer can afford city + settlement simultaneously.
    const remainingAfterCity = canAffordCityAfter
      ? subtractResourceDelta(proposerAfter, BUILD_COSTS.city)
      : proposerAfter;
    if (
      !canAffordCityAfter ||
      canAfford(remainingAfterCity, BUILD_COSTS.settlement)
    ) {
      immediateVpGain += 1;
    }
  }
  if (canWinLongestRoadAfter) {
    immediateVpGain += 2;
  }

  if (proposer.victoryPoints + immediateVpGain >= state.victoryTarget) {
    return true;
  }

  if (
    proposer.victoryPoints >= state.victoryTarget - 1 &&
    state.devCardDeck.length > 0 &&
    canAfford(proposerAfter, BUILD_COSTS.dev_card)
  ) {
    return true;
  }

  return false;
}

function buildSensibleCounterOffer(
  state: GameState,
  botPlayer: PlayerState,
  proposer: PlayerState,
  viableBuilds: Readonly<Record<BuildKey, boolean>>,
): TradeEvaluation["counterOffer"] | undefined {
  const botHand = botPlayer.resources;
  const proposerHand = proposer.resources;

  const targetOrder: BuildKey[] = ["city", "settlement", "dev_card", "road"];
  let wantedResource: Resource | null = null;

  for (const build of targetOrder) {
    if (!viableBuilds[build]) continue;
    const cost = BUILD_COSTS[build];
    for (const res of ALL_RESOURCES) {
      if ((cost[res] ?? 0) > botHand[res] && proposerHand[res] >= 1) {
        wantedResource = res;
        break;
      }
    }
    if (wantedResource) break;
  }

  if (!wantedResource) {
    const availableFromProposer = ALL_RESOURCES.filter(
      (res) => proposerHand[res] >= 1,
    ).sort((a, b) => botHand[a] - botHand[b]);
    wantedResource = availableFromProposer[0] ?? null;
  }

  if (!wantedResource) {
    return undefined;
  }

  const spareBotResources = ALL_RESOURCES.filter(
    (res) => res !== wantedResource && botHand[res] >= 2,
  ).sort((a, b) => botHand[b] - botHand[a]);

  const botGive = spareBotResources[0];
  if (!botGive) {
    return undefined;
  }

  // Counter-offer uses TradeProposal direction: proposer gives `give`, receives `receive`.
  return {
    give: { [wantedResource]: 1 },
    receive: { [botGive]: 1 },
  };
}

function resolveBotId(state: GameState, botPlayerId?: string): string {
  if (botPlayerId !== undefined) {
    return botPlayerId;
  }

  if (state.subPhase === "discard") {
    const pendingIds = Object.keys(state.pendingDiscards).filter(
      (id) => (state.pendingDiscards[id] ?? 0) > 0,
    );
    const botPendingId = pendingIds.find(
      (id) => state.players.find((p) => p.id === id)?.isBot === true,
    );
    if (botPendingId) {
      return botPendingId;
    }
    if (pendingIds.length > 0) {
      return pendingIds[0];
    }
    const anyPendingKey = Object.keys(state.pendingDiscards)[0];
    if (anyPendingKey) {
      return anyPendingKey;
    }
  }

  const activePlayerId = state.players[state.currentPlayerIndex]?.id;
  if (!activePlayerId) {
    throw new GameRuleError(
      "INVALID_STATE",
      "Cannot determine active bot player from game state.",
    );
  }
  return activePlayerId;
}

/**
 * Evaluates a `TradeProposal` from the bot counterparty's perspective.
 * Note: in `TradeProposal`, `offer.give` goes to the bot and `offer.receive` leaves the bot.
 */
export function evaluateTradeOffer(
  state: GameState,
  botPlayerId: string,
  offer: TradeProposal,
): TradeEvaluation {
  const botPlayer = state.players.find((p) => p.id === botPlayerId);
  if (!botPlayer) {
    return {
      accept: false,
      reason: `Bot player "${botPlayerId}" not found in match state.`,
      spanishLine:
        "No puedo evaluar este intercambio porque mi ficha no está en la mesa.",
    };
  }

  const proposer = state.players.find((p) => p.id === offer.proposerId);
  if (!proposer || offer.proposerId === botPlayerId) {
    return {
      accept: false,
      reason: "Invalid trade proposer.",
      spanishLine:
        "Descarto este trueque porque la propuesta no viene de un rival válido.",
    };
  }

  if (
    offer.targetPlayerId !== null &&
    offer.targetPlayerId !== botPlayerId
  ) {
    return {
      accept: false,
      reason: `Trade offer targets "${offer.targetPlayerId}", not "${botPlayerId}".`,
      spanishLine:
        "Ese intercambio va dirigido a otro jugador y no toca mi reserva.",
    };
  }

  if (totalResources(offer.give) <= 0 || totalResources(offer.receive) <= 0) {
    return {
      accept: false,
      reason: "Trade offer must transfer at least one resource on each side.",
      spanishLine:
        "Rechazo la oferta porque ambos lados deben mover recursos reales antes del sello en Solana.",
    };
  }

  const viableBuilds: Record<BuildKey, boolean> = {
    city:
      botPlayer.citiesBuilt < BUILD_LIMITS.city &&
      playerHasSettlementOnBoard(state.board, botPlayer.id),
    settlement:
      botPlayer.settlementsBuilt < BUILD_LIMITS.settlement &&
      (state.turnPhase === "main" && state.subPhase === "none"
        ? getValidPlacements(state, botPlayer.id).vertices.length > 0
        : true),
    dev_card: state.devCardDeck.length > 0,
    road:
      botPlayer.roadsBuilt < BUILD_LIMITS.road &&
      hasValidRoadPlacementForPlayer(state.board, botPlayer.id),
  };

  if (!canAfford(proposer.resources, offer.give)) {
    return {
      accept: false,
      reason: `Proposer "${proposer.id}" lacks the resources offered in trade.`,
      spanishLine:
        "Rechazo el trueque porque te faltan recursos para respaldar esa oferta en Solana.",
    };
  }

  if (!canAfford(botPlayer.resources, offer.receive)) {
    const counterOffer = buildSensibleCounterOffer(
      state,
      botPlayer,
      proposer,
      viableBuilds,
    );
    return {
      accept: false,
      reason: `Bot "${botPlayerId}" lacks the requested resources (${formatResourceListEs(offer.receive)}).`,
      ...(counterOffer ? { counterOffer } : {}),
      spanishLine: `No me alcanzan ${formatResourceListEs(offer.receive)} para cerrar ese intercambio ahora.`,
    };
  }

  if (computeImmediateProposerWinRisk(state, proposer, offer)) {
    return {
      accept: false,
      reason: `Accepting would allow proposer "${proposer.id}" to reach victory target (${state.victoryTarget} VP).`,
      spanishLine:
        "Ni pensarlo: ese intercambio te deja la victoria servida y no voy a regalar la partida.",
    };
  }

  const beforeUtility = computeHandUtility(
    state,
    botPlayer,
    botPlayer.resources,
    viableBuilds,
  );
  const botAfter = addResourceDelta(
    subtractResourceDelta(botPlayer.resources, offer.receive),
    offer.give,
  );
  const afterUtility = computeHandUtility(
    state,
    botPlayer,
    botAfter,
    viableBuilds,
  );

  const utilityDelta = afterUtility - beforeUtility;
  const gainedCount = totalResources(offer.give);
  const givenCount = totalResources(offer.receive);

  const unlockedCity =
    viableBuilds.city &&
    !canAfford(botPlayer.resources, BUILD_COSTS.city) &&
    canAfford(botAfter, BUILD_COSTS.city);
  const unlockedSettlement =
    viableBuilds.settlement &&
    !canAfford(botPlayer.resources, BUILD_COSTS.settlement) &&
    canAfford(botAfter, BUILD_COSTS.settlement);

  const accept = utilityDelta >= -0.05 && (utilityDelta > 0 || gainedCount > givenCount);

  if (accept) {
    const gainText = formatResourceListEs(offer.give);
    const giveText = formatResourceListEs(offer.receive);
    const spanishLine = unlockedCity
      ? `Acepto tu ${gainText} por mi ${giveText}; sello el intercambio en Solana y voy directo por una ciudad.`
      : unlockedSettlement
        ? `Acepto tu ${gainText} por mi ${giveText}; sellamos el trato en Solana para levantar un nuevo poblado.`
        : `Trato hecho: tomo ${gainText} a cambio de ${giveText} y dejamos el sello listo en Solana.`;

    return {
      accept: true,
      reason: `Net utility gain +${utilityDelta.toFixed(2)} (${gainedCount} gained vs ${givenCount} given).`,
      spanishLine,
    };
  }

  const counterOffer = buildSensibleCounterOffer(
    state,
    botPlayer,
    proposer,
    viableBuilds,
  );
  const requestedText = formatResourceListEs(offer.receive);
  const spanishLine = counterOffer
    ? `Rechazo ceder ${requestedText}, pero aceptaría sellar en Solana a cambio de ${formatResourceListEs(counterOffer.give)}.`
    : `Rechazo esa propuesta porque ceder ${requestedText} frena mi progreso hacia la victoria.`;

  return {
    accept: false,
    reason: `Unfavorable net utility (${utilityDelta.toFixed(2)}) giving ${givenCount} for ${gainedCount}.`,
    ...(counterOffer ? { counterOffer } : {}),
    spanishLine,
  };
}

/**
 * Generates a single concise Chilean neutral Spanish voice line for a bot event or action.
 */
export function generateBotVoiceLine(context: {
  eventType: BotVoiceEventType;
  state: GameState;
  botPlayerId: string;
  action?: GameAction | null;
  tradeEvaluation?: TradeEvaluation | null;
}): string {
  const { eventType, state, botPlayerId, action, tradeEvaluation } = context;
  const botPlayer = state.players.find((p) => p.id === botPlayerId);
  const vp = botPlayer?.victoryPoints ?? 0;

  if (eventType === "trade_proposal") {
    if (tradeEvaluation?.spanishLine) {
      return tradeEvaluation.spanishLine;
    }
    if (state.activeTradeOffer) {
      return evaluateTradeOffer(state, botPlayerId, state.activeTradeOffer)
        .spanishLine;
    }
    return "Evalúo cada recurso antes de firmar cualquier intercambio con sello en Solana.";
  }

  if (eventType === "victory") {
    const winnerId = state.winnerId;
    const winner =
      (winnerId ? state.players.find((p) => p.id === winnerId) : undefined) ??
      [...state.players].sort(
        (a, b) => b.totalVictoryPoints - a.totalVictoryPoints,
      )[0];

    if (winner && winner.id === botPlayerId) {
      return `¡Partida cerrada con ${winner.totalVictoryPoints} puntos de victoria y el triunfo sellado en Solana!`;
    }
    if (winner) {
      return `${winner.name} aseguró la victoria con ${winner.totalVictoryPoints} puntos, pero la próxima ronda será mía.`;
    }
    return "La partida terminó con el tablero disputado hasta el último punto de victoria.";
  }

  if (eventType === "robber") {
    if (action?.type === "MOVE_ROBBER") {
      if (action.victimId) {
        const victimName = getPlayerName(state, action.victimId);
        return `Muevo el ladrón para frenar la producción de ${victimName} y sacarle un recurso clave.`;
      }
      return "Desplazo el ladrón lejos de mis hexágonos para proteger mi producción.";
    }
    if (action?.type === "STEAL_RESOURCE") {
      const victimName = getPlayerName(state, action.victimId);
      return `Le quito un recurso a ${victimName} con el ladrón para acortar distancia hacia la victoria.`;
    }
    if (action?.type === "DISCARD_RESOURCES") {
      const total = totalResources(action.resources);
      return `Descarto ${total} cartas por el ladrón sin soltar mis recursos clave para construir.`;
    }
    return "El ladrón aprieta el tablero, así que cuido mis recursos más valiosos.";
  }

  // eventType === "turn"
  if (!action) {
    return `Sigo firme con ${vp} de ${state.victoryTarget} puntos de victoria buscando el mejor cruce de recursos.`;
  }

  switch (action.type) {
    case "ROLL_DICE":
      return `Lanzo los dados en el turno ${state.turnNumber} buscando recursos para acercarme a los ${state.victoryTarget} puntos.`;

    case "BUILD_CITY":
      return `Mejoro a ciudad para duplicar mi cosecha de recursos y subir a ${Math.min(state.victoryTarget, vp + 1)} puntos de victoria.`;

    case "BUILD_SETTLEMENT":
      return state.phase === "setup"
        ? "Aseguro este cruce inicial con buenos números y acceso equilibrado a recursos."
        : `Levanto un nuevo poblado para sumar producción y alcanzar ${Math.min(state.victoryTarget, vp + 1)} puntos de victoria.`;

    case "BUILD_ROAD":
      return state.phase === "setup"
        ? "Trazo mi camino inicial hacia un cruce abierto con mejor potencial de recursos."
        : "Extiendo mi camino para abrir terreno y disputar la ruta comercial.";

    case "BUY_DEV_CARD":
      return "Invierto trigo, oveja y mineral en una carta de desarrollo para ganar ventaja táctica.";

    case "PLAY_DEV_CARD": {
      if (action.cardType === "knight") {
        return "Activo un caballero para despejar al ladrón y disputar el gran ejército.";
      }
      if (action.cardType === "year_of_plenty" && action.resources) {
        return `Juego Año de Abundancia para sumar ${RESOURCE_LABEL_ES[action.resources[0]]} y ${RESOURCE_LABEL_ES[action.resources[1]]} de inmediato.`;
      }
      if (action.cardType === "monopoly" && action.resource) {
        return `Aplico Monopolio sobre ${RESOURCE_LABEL_ES[action.resource]} para concentrar toda la reserva del tablero.`;
      }
      if (action.cardType === "road_building") {
        return "Juego Construcción de Caminos para expandir mi red sin gastar madera ni ladrillo.";
      }
      return "Despliego una carta de desarrollo para acelerar mi camino hacia la victoria.";
    }

    case "BANK_TRADE":
      return `Cambio ${action.giveAmount} de ${RESOURCE_LABEL_ES[action.giveResource]} en el puerto para completar mi próxima jugada al instante.`;

    case "PROPOSE_TRADE": {
      const giveText = formatResourceListEs(action.give);
      const receiveText = formatResourceListEs(action.receive);
      const targetName = action.targetPlayerId
        ? getPlayerName(state, action.targetPlayerId)
        : "la mesa";
      return `Propongo a ${targetName} cambiar ${giveText} por ${receiveText} con sello en Solana.`;
    }

    case "ACCEPT_TRADE":
      return "Acepto el intercambio y lo sellamos en Solana para seguir avanzando.";

    case "REJECT_TRADE":
      return "Rechazo esa propuesta porque necesito proteger mis recursos clave.";

    case "DISCARD_RESOURCES": {
      const total = totalResources(action.resources);
      return `Entrego ${total} cartas al ladrón protegiendo lo esencial para mi siguiente obra.`;
    }

    case "MOVE_ROBBER":
      return action.victimId
        ? `Coloco el ladrón sobre ${getPlayerName(state, action.victimId)} para frenar su avance.`
        : "Ubico el ladrón fuera de mis tierras para no frenar mi economía.";

    case "STEAL_RESOURCE":
      return `Aprovecho el ladrón para quitarle un recurso a ${getPlayerName(state, action.victimId)}.`;

    case "CANCEL_TRADE":
      return "Retiro la propuesta de intercambio para ajustar mi estrategia este turno.";

    case "END_TURN":
      return `Cierro mi turno con ${vp} de ${state.victoryTarget} puntos listos para la siguiente ronda.`;
  }
}

/**
 * Computes the next legal tactical action for a bot player across every `GameState` phase and subPhase.
 */
export function evaluateBotAction(
  state: GameState,
  botPlayerId?: string,
): BotDecision {
  if (state.phase === "finished") {
    throw new GameRuleError(
      "MATCH_FINISHED",
      "Cannot evaluate bot action after the match has finished.",
    );
  }

  const botId = resolveBotId(state, botPlayerId);
  const botPlayer = state.players.find((p) => p.id === botId);
  if (!botPlayer) {
    throw new GameRuleError(
      "UNKNOWN_PLAYER",
      `Bot player "${botId}" is not part of this match.`,
    );
  }

  // 1. Pending robber discard (can occur for any player during subPhase === "discard").
  if (state.subPhase === "discard") {
    const requiredDiscard = state.pendingDiscards[botId] ?? 0;
    if (requiredDiscard <= 0) {
      throw new GameRuleError(
        "NO_DISCARD_PENDING",
        `Player "${botId}" does not have a pending robber discard.`,
      );
    }
    const resources = selectDiscardHand(state, botPlayer, requiredDiscard);
    const action: GameAction = {
      type: "DISCARD_RESOURCES",
      playerId: botId,
      resources,
    };
    return {
      action,
      reasoning: `Discarding ${requiredDiscard} lowest-priority cards while preserving City/Settlement pieces.`,
      spanishLine: generateBotVoiceLine({
        eventType: "robber",
        state,
        botPlayerId: botId,
        action,
      }),
    };
  }

  // 2. Open trade offer addressed to the bot (or open table offer).
  if (
    state.phase === "playing" &&
    state.turnPhase === "main" &&
    state.subPhase === "none" &&
    state.activeTradeOffer?.status === "open" &&
    state.activeTradeOffer.proposerId !== botId &&
    (state.activeTradeOffer.targetPlayerId === null ||
      state.activeTradeOffer.targetPlayerId === botId)
  ) {
    const offer = state.activeTradeOffer;
    const evaluation = evaluateTradeOffer(state, botId, offer);
    const proposer = state.players.find((p) => p.id === offer.proposerId);
    const canExecuteAccept =
      evaluation.accept &&
      proposer !== undefined &&
      canAfford(botPlayer.resources, offer.receive) &&
      canAfford(proposer.resources, offer.give);

    const action: GameAction = canExecuteAccept
      ? { type: "ACCEPT_TRADE", playerId: botId, tradeId: offer.id }
      : { type: "REJECT_TRADE", playerId: botId, tradeId: offer.id };

    return {
      action,
      reasoning: evaluation.reason,
      spanishLine: evaluation.spanishLine,
    };
  }

  // All remaining decisions require botId to be the active turn owner.
  const activePlayer = state.players[state.currentPlayerIndex];
  if (!activePlayer || activePlayer.id !== botId) {
    throw new GameRuleError(
      "NOT_ACTIVE_PLAYER",
      `Player "${botId}" is not the active player.`,
    );
  }

  const portMap = buildPortMap(state.board);
  const coveredResources = getCoveredResources(state.board, botId);

  // 3. Setup phase.
  if (state.phase === "setup") {
    if (!state.setupStep) {
      throw new GameRuleError(
        "INVALID_STATE",
        "Setup phase is missing setupStep metadata.",
      );
    }

    const placements = getValidPlacements(state, botId);

    if (state.setupStep.expecting === "settlement") {
      if (placements.vertices.length === 0) {
        throw new GameRuleError(
          "INVALID_PLACEMENT",
          "No valid setup settlement placements available.",
        );
      }

      let bestVertexId = placements.vertices[0];
      let bestScore = -Infinity;
      for (const vertexId of placements.vertices) {
        const score = scoreSettlementVertex(
          state,
          botId,
          vertexId,
          portMap,
          coveredResources,
        );
        if (score > bestScore) {
          bestScore = score;
          bestVertexId = vertexId;
        }
      }

      const action: GameAction = {
        type: "BUILD_SETTLEMENT",
        playerId: botId,
        vertexId: bestVertexId,
      };
      return {
        action,
        reasoning: `Selected highest-value setup settlement ${bestVertexId} (score ${bestScore.toFixed(2)}).`,
        spanishLine: generateBotVoiceLine({
          eventType: "turn",
          state,
          botPlayerId: botId,
          action,
        }),
      };
    }

    // setupStep.expecting === "road"
    if (placements.edges.length === 0 || !state.setupStep.lastSettlementVertexId) {
      throw new GameRuleError(
        "INVALID_PLACEMENT",
        "No valid setup road placements available.",
      );
    }

    const anchorId = state.setupStep.lastSettlementVertexId;
    let bestEdgeId = placements.edges[0];
    let bestScore = -Infinity;
    for (const edgeId of placements.edges) {
      const score = scoreSetupRoadEdge(
        state,
        botId,
        edgeId,
        anchorId,
        portMap,
        coveredResources,
      );
      if (score > bestScore) {
        bestScore = score;
        bestEdgeId = edgeId;
      }
    }

    const action: GameAction = {
      type: "BUILD_ROAD",
      playerId: botId,
      edgeId: bestEdgeId,
    };
    return {
      action,
      reasoning: `Selected setup road ${bestEdgeId} toward highest-value expansion (${bestScore.toFixed(2)}).`,
      spanishLine: generateBotVoiceLine({
        eventType: "turn",
        state,
        botPlayerId: botId,
        action,
      }),
    };
  }

  // 4. Playing phase subPhases.
  if (state.subPhase === "move_robber") {
    const { hexId, victimId } = selectRobberTarget(state, botId);
    const action: GameAction = {
      type: "MOVE_ROBBER",
      playerId: botId,
      hexId,
      victimId,
    };
    return {
      action,
      reasoning: victimId
        ? `Moving robber to ${hexId} targeting high-VP opponent ${victimId}.`
        : `Moving robber to neutral hex ${hexId} without hurting self.`,
      spanishLine: generateBotVoiceLine({
        eventType: "robber",
        state,
        botPlayerId: botId,
        action,
      }),
    };
  }

  if (state.subPhase === "steal_resource") {
    if (state.stealCandidates.length === 0) {
      throw new GameRuleError(
        "INVALID_STATE",
        "No steal candidates available during steal_resource subPhase.",
      );
    }
    const victimId = pickHighestPriorityVictim(state, state.stealCandidates);
    const action: GameAction = {
      type: "STEAL_RESOURCE",
      playerId: botId,
      victimId,
    };
    return {
      action,
      reasoning: `Stealing from highest-priority candidate ${victimId}.`,
      spanishLine: generateBotVoiceLine({
        eventType: "robber",
        state,
        botPlayerId: botId,
        action,
      }),
    };
  }

  if (state.subPhase === "road_building") {
    const placements = getValidPlacements(state, botId);
    if (placements.edges.length === 0) {
      throw new GameRuleError(
        "INVALID_PLACEMENT",
        "No valid road placements during road_building subPhase.",
      );
    }

    const maxOppRoadLen = getMaxOpponentRoadLength(state, botId);
    let bestEdgeId = placements.edges[0];
    let bestScore = -Infinity;
    for (const edgeId of placements.edges) {
      const assessment = assessRoadEdge(
        state,
        botPlayer,
        edgeId,
        portMap,
        coveredResources,
        botPlayer.longestRoadLength,
        maxOppRoadLen,
      );
      if (assessment.score > bestScore) {
        bestScore = assessment.score;
        bestEdgeId = edgeId;
      }
    }

    const action: GameAction = {
      type: "BUILD_ROAD",
      playerId: botId,
      edgeId: bestEdgeId,
    };
    return {
      action,
      reasoning: `Placing free Road Building edge ${bestEdgeId} (score ${bestScore.toFixed(2)}).`,
      spanishLine: generateBotVoiceLine({
        eventType: "turn",
        state,
        botPlayerId: botId,
        action,
      }),
    };
  }

  // 5. Playing phase: turnPhase === "roll".
  if (state.turnPhase === "roll") {
    if (!state.devCardPlayedThisTurn) {
      const knightCard = botPlayer.devCards.find(
        (card) =>
          !card.played &&
          card.type === "knight" &&
          card.boughtTurn < state.turnNumber,
      );
      if (knightCard && Object.keys(state.board.hexes).length > 1) {
        const robberBlocking = isRobberBlockingBot(state, botId);
        const maxOppKnights = getMaxOpponentKnights(state, botId);
        const newKnights = botPlayer.knightsPlayed + 1;
        const securesLargestArmy =
          newKnights >= 3 &&
          state.largestArmyHolderId !== botId &&
          newKnights > maxOppKnights;
        const winsWithKnight =
          securesLargestArmy &&
          botPlayer.totalVictoryPoints + 2 >= state.victoryTarget;

        if (robberBlocking || securesLargestArmy || winsWithKnight) {
          const action: GameAction = {
            type: "PLAY_DEV_CARD",
            playerId: botId,
            cardId: knightCard.id,
            cardType: "knight",
          };
          return {
            action,
            reasoning: robberBlocking
              ? "Playing Knight before roll to unblock our producing hex."
              : "Playing Knight before roll to claim Largest Army.",
            spanishLine: generateBotVoiceLine({
              eventType: "turn",
              state,
              botPlayerId: botId,
              action,
            }),
          };
        }
      }
    }

    const action: GameAction = { type: "ROLL_DICE", playerId: botId };
    return {
      action,
      reasoning: "Rolling dice to start turn production.",
      spanishLine: generateBotVoiceLine({
        eventType: "turn",
        state,
        botPlayerId: botId,
        action,
      }),
    };
  }

  // 6. Playing phase: turnPhase === "main" && subPhase === "none".
  const placements = getValidPlacements(state, botId);
  const hand = botPlayer.resources;

  // Priority 1: BUILD_CITY
  if (placements.cityVertices.length > 0 && canAfford(hand, BUILD_COSTS.city)) {
    let bestCityId = placements.cityVertices[0];
    let bestScore = -Infinity;
    for (const vertexId of placements.cityVertices) {
      const score = scoreCityVertex(state, vertexId, portMap);
      if (score > bestScore) {
        bestScore = score;
        bestCityId = vertexId;
      }
    }

    const action: GameAction = {
      type: "BUILD_CITY",
      playerId: botId,
      vertexId: bestCityId,
    };
    return {
      action,
      reasoning: `Upgrading settlement ${bestCityId} to City for +1 VP and double output.`,
      spanishLine: generateBotVoiceLine({
        eventType: "turn",
        state,
        botPlayerId: botId,
        action,
      }),
    };
  }

  // Priority 2: BUILD_SETTLEMENT
  if (placements.vertices.length > 0 && canAfford(hand, BUILD_COSTS.settlement)) {
    let bestVertexId = placements.vertices[0];
    let bestScore = -Infinity;
    for (const vertexId of placements.vertices) {
      const score = scoreSettlementVertex(
        state,
        botId,
        vertexId,
        portMap,
        coveredResources,
      );
      if (score > bestScore) {
        bestScore = score;
        bestVertexId = vertexId;
      }
    }

    const action: GameAction = {
      type: "BUILD_SETTLEMENT",
      playerId: botId,
      vertexId: bestVertexId,
    };
    return {
      action,
      reasoning: `Building Settlement at ${bestVertexId} (score ${bestScore.toFixed(2)}).`,
      spanishLine: generateBotVoiceLine({
        eventType: "turn",
        state,
        botPlayerId: botId,
        action,
      }),
    };
  }

  // Priority 3: Play beneficial unplayed Dev Card
  const devCardPlay = pickBeneficialDevCardAction(state, botPlayer, placements);
  if (devCardPlay) {
    return {
      action: devCardPlay.action,
      reasoning: devCardPlay.reasoning,
      spanishLine: generateBotVoiceLine({
        eventType: "turn",
        state,
        botPlayerId: botId,
        action: devCardPlay.action,
      }),
    };
  }

  // Precompute road edge assessments for Priority 5/6/7.
  const maxOppRoadLen = getMaxOpponentRoadLength(state, botId);
  const roadAssessments = placements.edges
    .map((edgeId) =>
      assessRoadEdge(
        state,
        botPlayer,
        edgeId,
        portMap,
        coveredResources,
        botPlayer.longestRoadLength,
        maxOppRoadLen,
      ),
    )
    .sort((a, b) => b.score - a.score);

  const usefulRoadAssessment = roadAssessments.find(
    (item) =>
      item.unlocksSettlement ||
      item.extendsTowardOpenSpot ||
      item.helpsLongestRoad,
  );
  const usefulRoadAvailable = usefulRoadAssessment !== undefined;

  // Check if a 1-step BANK_TRADE immediately unlocks a high-VP build (City or Settlement)
  // before spending those resources on a Dev Card or Road.
  const highValueBankTrade = findSingleStepBankTrade(
    state,
    botPlayer,
    ["city", "settlement"],
    placements,
    usefulRoadAvailable,
  );
  if (highValueBankTrade) {
    return {
      action: highValueBankTrade.action,
      reasoning: `Executing ${highValueBankTrade.rate}:1 bank trade to immediately afford ${BUILD_LABEL_ES[highValueBankTrade.targetBuild]}.`,
      spanishLine: generateBotVoiceLine({
        eventType: "turn",
        state,
        botPlayerId: botId,
        action: highValueBankTrade.action,
      }),
    };
  }

  // Priority 4: BUY_DEV_CARD
  if (
    state.devCardDeck.length > 0 &&
    canAfford(hand, BUILD_COSTS.dev_card)
  ) {
    const action: GameAction = { type: "BUY_DEV_CARD", playerId: botId };
    return {
      action,
      reasoning: "Buying a Development Card while City/Settlement is unavailable.",
      spanishLine: generateBotVoiceLine({
        eventType: "turn",
        state,
        botPlayerId: botId,
        action,
      }),
    };
  }

  // Priority 5: BUILD_ROAD
  if (
    usefulRoadAssessment &&
    canAfford(hand, BUILD_COSTS.road)
  ) {
    const action: GameAction = {
      type: "BUILD_ROAD",
      playerId: botId,
      edgeId: usefulRoadAssessment.edgeId,
    };
    return {
      action,
      reasoning: `Building strategic road ${usefulRoadAssessment.edgeId} (unlocks=${usefulRoadAssessment.unlocksSettlement}, extends=${usefulRoadAssessment.extendsTowardOpenSpot}, longestRoad=${usefulRoadAssessment.helpsLongestRoad}).`,
      spanishLine: generateBotVoiceLine({
        eventType: "turn",
        state,
        botPlayerId: botId,
        action,
      }),
    };
  }

  // Priority 6: BANK_TRADE for remaining immediate builds (dev_card, road)
  const secondaryBankTrade = findSingleStepBankTrade(
    state,
    botPlayer,
    ["dev_card", "road"],
    placements,
    usefulRoadAvailable,
  );
  if (secondaryBankTrade) {
    return {
      action: secondaryBankTrade.action,
      reasoning: `Executing ${secondaryBankTrade.rate}:1 bank trade to immediately afford ${BUILD_LABEL_ES[secondaryBankTrade.targetBuild]}.`,
      spanishLine: generateBotVoiceLine({
        eventType: "turn",
        state,
        botPlayerId: botId,
        action: secondaryBankTrade.action,
      }),
    };
  }

  // Priority 7: PROPOSE_TRADE (max once per turn)
  const tradeProposal = findTradeProposalAction(
    state,
    botPlayer,
    placements,
    usefulRoadAvailable,
  );
  if (tradeProposal) {
    return {
      action: tradeProposal.action,
      reasoning: tradeProposal.reasoning,
      spanishLine: generateBotVoiceLine({
        eventType: "turn",
        state,
        botPlayerId: botId,
        action: tradeProposal.action,
      }),
    };
  }

  // Priority 8: END_TURN fallback
  const endTurnAction: GameAction = { type: "END_TURN", playerId: botId };
  return {
    action: endTurnAction,
    reasoning: "No beneficial builds or trades remain; ending turn.",
    spanishLine: generateBotVoiceLine({
      eventType: "turn",
      state,
      botPlayerId: botId,
      action: endTurnAction,
    }),
  };
}
