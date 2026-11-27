import {
  BUILD_COSTS,
  Edge,
  GameAction,
  GameMode,
  GameState,
  HexTile,
  PlayerConfig,
  PlayerState,
  RESOURCE_LABELS_ES,
  RESOURCES,
  Resource,
  TERRAIN_LABELS_ES,
  Terrain,
  Vertex,
} from "@/game/types";

const HEX_RADIUS = 56;

const QUICK_TERRAINS: Terrain[] = [
  "desert",
  "wood",
  "brick",
  "wheat",
  "sheep",
  "ore",
  "wood",
];
const QUICK_NUMBERS: Array<number | null> = [null, 6, 8, 5, 9, 4, 10];

const CLASSIC_TERRAINS: Terrain[] = [
  "desert",
  "wood",
  "brick",
  "wheat",
  "sheep",
  "ore",
  "wood",
  "brick",
  "wheat",
  "sheep",
  "ore",
  "wood",
  "wheat",
  "sheep",
  "brick",
  "ore",
  "wood",
  "wheat",
  "sheep",
];
const CLASSIC_NUMBERS: Array<number | null> = [
  null,
  6,
  8,
  5,
  9,
  4,
  10,
  3,
  11,
  2,
  12,
  6,
  8,
  5,
  9,
  4,
  10,
  3,
  11,
];

function buildHexGrid(mode: GameMode): {
  hexes: HexTile[];
  vertices: Record<string, Vertex>;
  edges: Record<string, Edge>;
} {
  const radius = mode === "quick" ? 1 : 2;
  const coords: Array<{ q: number; r: number }> = [{ q: 0, r: 0 }];

  for (let q = -radius; q <= radius; q++) {
    for (let r = -radius; r <= radius; r++) {
      if (q === 0 && r === 0) continue;
      if (Math.abs(q + r) <= radius) {
        coords.push({ q, r });
      }
    }
  }

  const terrains = mode === "quick" ? QUICK_TERRAINS : CLASSIC_TERRAINS;
  const numbers = mode === "quick" ? QUICK_NUMBERS : CLASSIC_NUMBERS;

  const hexes: HexTile[] = [];
  const vertexList: Vertex[] = [];
  const edges: Record<string, Edge> = {};

  function findOrCreateVertex(x: number, y: number, hexId: string): Vertex {
    for (const v of vertexList) {
      if (Math.hypot(v.x - x, v.y - y) < 3.0) {
        if (!v.adjacentHexIds.includes(hexId)) {
          v.adjacentHexIds.push(hexId);
        }
        return v;
      }
    }
    const created: Vertex = {
      id: `v_${vertexList.length}`,
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      adjacentHexIds: [hexId],
      adjacentVertexIds: [],
      adjacentEdgeIds: [],
      ownerId: null,
      building: null,
      port: null,
    };
    vertexList.push(created);
    return created;
  }

  coords.forEach(({ q, r }, idx) => {
    const cx = HEX_RADIUS * Math.sqrt(3) * (q + r / 2);
    const cy = HEX_RADIUS * 1.5 * r;
    const terrain = terrains[idx % terrains.length];
    const numberToken = numbers[idx % numbers.length];
    const hexId = `h_${q}_${r}`;

    hexes.push({
      id: hexId,
      q,
      r,
      cx: Math.round(cx * 10) / 10,
      cy: Math.round(cy * 10) / 10,
      terrain,
      numberToken,
      hasRobber: terrain === "desert",
    });

    const cornerVertices: Vertex[] = [];
    for (let i = 0; i < 6; i++) {
      const angle = ((60 * i - 30) * Math.PI) / 180;
      const vx = cx + HEX_RADIUS * Math.cos(angle);
      const vy = cy + HEX_RADIUS * Math.sin(angle);
      cornerVertices.push(findOrCreateVertex(vx, vy, hexId));
    }

    for (let i = 0; i < 6; i++) {
      const a = cornerVertices[i];
      const b = cornerVertices[(i + 1) % 6];
      const [first, second] = a.id < b.id ? [a, b] : [b, a];
      const edgeId = `e_${first.id}_${second.id}`;

      if (!edges[edgeId]) {
        edges[edgeId] = {
          id: edgeId,
          vA: first.id,
          vB: second.id,
          x1: first.x,
          y1: first.y,
          x2: second.x,
          y2: second.y,
          ownerId: null,
        };
      }
      if (!first.adjacentVertexIds.includes(second.id)) {
        first.adjacentVertexIds.push(second.id);
      }
      if (!second.adjacentVertexIds.includes(first.id)) {
        second.adjacentVertexIds.push(first.id);
      }
      if (!first.adjacentEdgeIds.includes(edgeId)) {
        first.adjacentEdgeIds.push(edgeId);
      }
      if (!second.adjacentEdgeIds.includes(edgeId)) {
        second.adjacentEdgeIds.push(edgeId);
      }
    }
  });

  // Assign a few coastal ports for visual & bank-trade fidelity
  const coastalVertices = vertexList.filter((v) => v.adjacentHexIds.length === 1);
  const portTypes: Array<"3:1" | Resource> = ["3:1", "wood", "brick", "ore"];
  portTypes.forEach((pt, idx) => {
    const target = coastalVertices[idx * Math.max(2, Math.floor(coastalVertices.length / 4))];
    if (target) target.port = pt;
  });

  const vertices: Record<string, Vertex> = {};
  for (const v of vertexList) {
    vertices[v.id] = v;
  }

  return { hexes, vertices, edges };
}

function emptyResources(): Record<Resource, number> {
  return { wood: 0, brick: 0, wheat: 0, sheep: 0, ore: 0 };
}

function hasResources(
  hand: Record<Resource, number>,
  cost: Partial<Record<Resource, number>>
): boolean {
  return Object.entries(cost).every(
    ([res, amt]) => hand[res as Resource] >= (amt ?? 0)
  );
}

function spendResources(
  hand: Record<Resource, number>,
  cost: Partial<Record<Resource, number>>
): Record<Resource, number> {
  const next = { ...hand };
  for (const [res, amt] of Object.entries(cost)) {
    next[res as Resource] -= amt ?? 0;
  }
  return next;
}

function cloneState(state: GameState): GameState {
  return {
    ...state,
    hexes: state.hexes.map((h) => ({ ...h })),
    vertices: Object.fromEntries(
      Object.entries(state.vertices).map(([k, v]) => [
        k,
        {
          ...v,
          adjacentHexIds: [...v.adjacentHexIds],
          adjacentVertexIds: [...v.adjacentVertexIds],
          adjacentEdgeIds: [...v.adjacentEdgeIds],
        },
      ])
    ),
    edges: Object.fromEntries(
      Object.entries(state.edges).map(([k, e]) => [k, { ...e }])
    ),
    players: state.players.map((p) => ({
      ...p,
      resources: { ...p.resources },
    })),
    log: [...state.log],
  };
}

function addLog(
  state: GameState,
  actorName: string,
  message: string,
  txSignature?: string
) {
  state.log.unshift({
    id: `log-${state.log.length + 1}-${Date.now()}`,
    turn: state.turn,
    actorName,
    message,
    txSignature,
  });
  if (state.log.length > 24) {
    state.log.length = 24;
  }
}

export function createInitialState(
  mode: GameMode,
  playerConfigs: PlayerConfig[],
  options?: { matchPda?: string; stakeLamports?: number }
): GameState {
  const { hexes, vertices, edges } = buildHexGrid(mode);
  const players: PlayerState[] = playerConfigs.map((cfg) => ({
    id: cfg.id,
    name: cfg.name,
    wallet: cfg.wallet,
    color: cfg.color,
    isBot: cfg.isBot,
    resources: emptyResources(),
    victoryPoints: 0,
    settlementsBuilt: 0,
    citiesBuilt: 0,
    roadsBuilt: 0,
    knightsPlayed: 0,
  }));

  return {
    mode,
    targetVp: mode === "quick" ? 5 : 10,
    turn: 0,
    phase: "setup",
    currentPlayerIndex: 0,
    lastDice: null,
    hexes,
    vertices,
    edges,
    players,
    winnerId: null,
    longestRoadOwnerId: null,
    largestArmyOwnerId: null,
    pendingTrade: null,
    log: [
      {
        id: "log-init",
        turn: 0,
        actorName: "Sistema",
        message:
          mode === "quick"
            ? "Partida Rápida (7 Hex · meta 5 PV). Fase inicial: coloca 2 poblados y 2 caminos."
            : "Partida Clásica (19 Hex · meta 10 PV). Fase inicial: coloca 2 poblados y 2 caminos.",
      },
    ],
    matchPda: options?.matchPda,
    stakeLamports: options?.stakeLamports,
  };
}

export function getValidPlacements(
  state: GameState,
  playerId: string
): { vertices: string[]; edges: string[] } {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return { vertices: [], edges: [] };

  const totalSettlements = state.players.reduce(
    (sum, p) => sum + p.settlementsBuilt + p.citiesBuilt,
    0
  );
  const totalRoads = state.players.reduce((sum, p) => sum + p.roadsBuilt, 0);

  if (state.phase === "setup") {
    if (totalSettlements === totalRoads) {
      const validVerts = Object.values(state.vertices)
        .filter(
          (v) =>
            v.ownerId === null &&
            v.adjacentVertexIds.every(
              (adjId) => state.vertices[adjId]?.ownerId === null
            )
        )
        .map((v) => v.id);
      return { vertices: validVerts, edges: [] };
    }

    // Must place road touching a player settlement without a connected road yet
    const playerVerts = Object.values(state.vertices).filter(
      (v) => v.ownerId === playerId
    );
    const unlinkedVerts = playerVerts.filter((v) =>
      v.adjacentEdgeIds.every((eid) => state.edges[eid]?.ownerId !== playerId)
    );
    const anchorVerts = unlinkedVerts.length > 0 ? unlinkedVerts : playerVerts;
    const validEdges = anchorVerts
      .flatMap((v) => v.adjacentEdgeIds)
      .filter((eid) => state.edges[eid]?.ownerId === null);
    return { vertices: [], edges: Array.from(new Set(validEdges)) };
  }

  if (state.phase !== "main") {
    return { vertices: [], edges: [] };
  }

  const playerEdges = new Set(
    Object.values(state.edges)
      .filter((e) => e.ownerId === playerId)
      .map((e) => e.id)
  );

  const validSettlementVertices = Object.values(state.vertices)
    .filter((v) => {
      if (v.ownerId !== null) return false;
      const distanceOk = v.adjacentVertexIds.every(
        (adjId) => state.vertices[adjId]?.ownerId === null
      );
      if (!distanceOk) return false;
      return v.adjacentEdgeIds.some((eid) => playerEdges.has(eid));
    })
    .map((v) => v.id);

  const validCityVertices = Object.values(state.vertices)
    .filter((v) => v.ownerId === playerId && v.building === "settlement")
    .map((v) => v.id);

  const validRoadEdges = Object.values(state.edges)
    .filter((e) => {
      if (e.ownerId !== null) return false;
      const vA = state.vertices[e.vA];
      const vB = state.vertices[e.vB];
      const touchesOwnVertex = vA.ownerId === playerId || vB.ownerId === playerId;
      const touchesOwnRoad =
        (vA.ownerId === null || vA.ownerId === playerId) &&
        vA.adjacentEdgeIds.some((eid) => state.edges[eid]?.ownerId === playerId) ||
        ((vB.ownerId === null || vB.ownerId === playerId) &&
          vB.adjacentEdgeIds.some((eid) => state.edges[eid]?.ownerId === playerId));
      return touchesOwnVertex || touchesOwnRoad;
    })
    .map((e) => e.id);

  return {
    vertices: Array.from(
      new Set([...validSettlementVertices, ...validCityVertices])
    ),
    edges: validRoadEdges,
  };
}

function checkWinner(state: GameState) {
  for (const player of state.players) {
    if (player.victoryPoints >= state.targetVp) {
      state.phase = "finished";
      state.winnerId = player.id;
      addLog(
        state,
        player.name,
        `Alcanzó ${player.victoryPoints} PV y ganó la partida.`
      );
      return;
    }
  }
}

export function applyAction(prev: GameState, action: GameAction): GameState {
  const state = cloneState(prev);
  const currentPlayer = state.players[state.currentPlayerIndex];
  const actor = state.players.find((p) => p.id === action.playerId);

  if (!actor || state.phase === "finished") return state;
  if (
    action.type !== "ACCEPT_TRADE" &&
    actor.id !== currentPlayer.id
  ) {
    return state;
  }

  switch (action.type) {
    case "BUILD_SETTLEMENT": {
      const vertex = state.vertices[action.vertexId];
      if (!vertex || vertex.ownerId !== null) return prev;
      const distanceOk = vertex.adjacentVertexIds.every(
        (id) => state.vertices[id]?.ownerId === null
      );
      if (!distanceOk) return prev;

      if (state.phase === "setup") {
        vertex.ownerId = actor.id;
        vertex.building = "settlement";
        actor.settlementsBuilt += 1;
        actor.victoryPoints += 1;
        if (actor.settlementsBuilt === 2) {
          for (const hexId of vertex.adjacentHexIds) {
            const hex = state.hexes.find((h) => h.id === hexId);
            if (hex && hex.terrain !== "desert") {
              actor.resources[hex.terrain] += 1;
            }
          }
        }
        addLog(state, actor.name, "Colocó un poblado inicial.");
        checkWinner(state);
        return state;
      }

      if (
        state.phase === "main" &&
        hasResources(actor.resources, BUILD_COSTS.settlement)
      ) {
        actor.resources = spendResources(actor.resources, BUILD_COSTS.settlement);
        vertex.ownerId = actor.id;
        vertex.building = "settlement";
        actor.settlementsBuilt += 1;
        actor.victoryPoints += 1;
        addLog(state, actor.name, "Construyó un nuevo poblado (+1 PV).");
        checkWinner(state);
      }
      return state;
    }

    case "BUILD_ROAD": {
      const edge = state.edges[action.edgeId];
      if (!edge || edge.ownerId !== null) return prev;

      if (state.phase === "setup") {
        edge.ownerId = actor.id;
        actor.roadsBuilt += 1;
        addLog(state, actor.name, "Colocó un camino inicial.");

        const totalPlayers = state.players.length;
        const totalRoads = state.players.reduce((s, p) => s + p.roadsBuilt, 0);
        if (totalRoads < totalPlayers) {
          state.currentPlayerIndex = totalRoads;
        } else if (totalRoads === totalPlayers) {
          state.currentPlayerIndex = totalPlayers - 1;
        } else if (totalRoads < totalPlayers * 2) {
          state.currentPlayerIndex = totalPlayers * 2 - 1 - totalRoads;
        } else {
          state.phase = "roll";
          state.currentPlayerIndex = 0;
          state.turn = 1;
          addLog(
            state,
            "Sistema",
            "Fase inicial completa. Turno 1: tira los dados."
          );
        }
        return state;
      }

      if (
        state.phase === "main" &&
        hasResources(actor.resources, BUILD_COSTS.road)
      ) {
        actor.resources = spendResources(actor.resources, BUILD_COSTS.road);
        edge.ownerId = actor.id;
        actor.roadsBuilt += 1;
        addLog(state, actor.name, "Construyó un camino.");
      }
      return state;
    }

    case "UPGRADE_CITY": {
      const vertex = state.vertices[action.vertexId];
      if (
        state.phase !== "main" ||
        !vertex ||
        vertex.ownerId !== actor.id ||
        vertex.building !== "settlement" ||
        !hasResources(actor.resources, BUILD_COSTS.city)
      ) {
        return prev;
      }
      actor.resources = spendResources(actor.resources, BUILD_COSTS.city);
      vertex.building = "city";
      actor.settlementsBuilt -= 1;
      actor.citiesBuilt += 1;
      actor.victoryPoints += 1;
      addLog(state, actor.name, "Mejoró un poblado a Ciudad (+1 PV).");
      checkWinner(state);
      return state;
    }

    case "ROLL_DICE": {
      if (state.phase !== "roll") return prev;
      const d1 = action.dice?.[0] ?? Math.floor(Math.random() * 6) + 1;
      const d2 = action.dice?.[1] ?? Math.floor(Math.random() * 6) + 1;
      const total = d1 + d2;
      state.lastDice = [d1, d2];

      if (total === 7) {
        state.phase = "robber";
        addLog(state, actor.name, "Sacó 7: debe mover al Ladrón.");
        return state;
      }

      const matchingHexes = state.hexes.filter(
        (h) => h.numberToken === total && !h.hasRobber && h.terrain !== "desert"
      );
      for (const hex of matchingHexes) {
        const res = hex.terrain as Resource;
        for (const v of Object.values(state.vertices)) {
          if (v.ownerId && v.adjacentHexIds.includes(hex.id)) {
            const owner = state.players.find((p) => p.id === v.ownerId);
            if (owner) {
              owner.resources[res] += v.building === "city" ? 2 : 1;
            }
          }
        }
      }
      state.phase = "main";
      addLog(
        state,
        actor.name,
        `Tiró ${d1}+${d2} (${total}) y repartió recursos.`
      );
      return state;
    }

    case "MOVE_ROBBER": {
      if (state.phase !== "robber") return prev;
      for (const h of state.hexes) {
        h.hasRobber = h.id === action.hexId;
      }
      const blockedHex = state.hexes.find((h) => h.id === action.hexId);
      if (action.victimId) {
        const victim = state.players.find((p) => p.id === action.victimId);
        if (victim) {
          const available = RESOURCES.filter((r) => victim.resources[r] > 0);
          if (available.length > 0) {
            const stolen = available[0];
            victim.resources[stolen] -= 1;
            actor.resources[stolen] += 1;
          }
        }
      }
      state.phase = "main";
      addLog(
        state,
        actor.name,
        `Movió al Ladrón a ${blockedHex ? TERRAIN_LABELS_ES[blockedHex.terrain] : "otro hexágono"}.`
      );
      return state;
    }

    case "BANK_TRADE": {
      if (
        state.phase !== "main" ||
        actor.resources[action.giveResource] < 4 ||
        action.giveResource === action.wantResource
      ) {
        return prev;
      }
      actor.resources[action.giveResource] -= 4;
      actor.resources[action.wantResource] += 1;
      addLog(
        state,
        actor.name,
        `Cambió 4 ${RESOURCE_LABELS_ES[action.giveResource]} por 1 ${RESOURCE_LABELS_ES[action.wantResource]} con el banco.`
      );
      return state;
    }

    case "PROPOSE_TRADE": {
      if (
        state.phase !== "main" ||
        actor.resources[action.giveResource] < action.giveAmount
      ) {
        return prev;
      }
      const partner = state.players.find((p) => p.id !== actor.id);
      if (partner) {
        actor.resources[action.giveResource] -= action.giveAmount;
        actor.resources[action.wantResource] += action.wantAmount;
        if (partner.resources[action.wantResource] >= action.wantAmount) {
          partner.resources[action.wantResource] -= action.wantAmount;
        }
        partner.resources[action.giveResource] += action.giveAmount;
      }
      addLog(
        state,
        actor.name,
        `Selló trueque: ${action.giveAmount} ${RESOURCE_LABELS_ES[action.giveResource]} ↔ ${action.wantAmount} ${RESOURCE_LABELS_ES[action.wantResource]}.`,
        action.onChainTradePda
      );
      return state;
    }

    case "END_TURN": {
      if (state.phase !== "main") return prev;
      state.currentPlayerIndex =
        (state.currentPlayerIndex + 1) % state.players.length;
      if (state.currentPlayerIndex === 0) {
        state.turn += 1;
      }
      state.phase = "roll";
      addLog(
        state,
        actor.name,
        `Terminó su turno. Sigue ${state.players[state.currentPlayerIndex].name}.`
      );
      return state;
    }

    default:
      return state;
  }
}

export function getBotNextAction(state: GameState): GameAction | null {
  const player = state.players[state.currentPlayerIndex];
  if (!player) return null;

  if (state.phase === "setup") {
    const valid = getValidPlacements(state, player.id);
    if (valid.vertices.length > 0) {
      return {
        type: "BUILD_SETTLEMENT",
        playerId: player.id,
        vertexId: valid.vertices[0],
      };
    }
    if (valid.edges.length > 0) {
      return {
        type: "BUILD_ROAD",
        playerId: player.id,
        edgeId: valid.edges[0],
      };
    }
    return null;
  }

  if (state.phase === "roll") {
    return { type: "ROLL_DICE", playerId: player.id };
  }

  if (state.phase === "robber") {
    const targetHex = state.hexes.find((h) => !h.hasRobber && h.terrain !== "desert");
    return {
      type: "MOVE_ROBBER",
      playerId: player.id,
      hexId: targetHex?.id ?? state.hexes[0].id,
    };
  }

  if (state.phase === "main") {
    const valid = getValidPlacements(state, player.id);
    if (hasResources(player.resources, BUILD_COSTS.city)) {
      const cityVert = Object.values(state.vertices).find(
        (v) => v.ownerId === player.id && v.building === "settlement"
      );
      if (cityVert) {
        return {
          type: "UPGRADE_CITY",
          playerId: player.id,
          vertexId: cityVert.id,
        };
      }
    }
    if (
      hasResources(player.resources, BUILD_COSTS.settlement) &&
      valid.vertices.some((vid) => state.vertices[vid]?.ownerId === null)
    ) {
      const emptyVert = valid.vertices.find(
        (vid) => state.vertices[vid]?.ownerId === null
      );
      if (emptyVert) {
        return {
          type: "BUILD_SETTLEMENT",
          playerId: player.id,
          vertexId: emptyVert,
        };
      }
    }
    if (
      hasResources(player.resources, BUILD_COSTS.road) &&
      valid.edges.length > 0
    ) {
      return {
        type: "BUILD_ROAD",
        playerId: player.id,
        edgeId: valid.edges[0],
      };
    }
    return { type: "END_TURN", playerId: player.id };
  }

  return null;
}

export async function computeBoardHash(state: GameState): Promise<Uint8Array> {
  const payload = JSON.stringify({
    mode: state.mode,
    turn: state.turn,
    winnerId: state.winnerId,
    players: state.players.map((p) => ({
      id: p.id,
      vp: p.victoryPoints,
      settlements: p.settlementsBuilt,
      cities: p.citiesBuilt,
      roads: p.roadsBuilt,
    })),
  });
  const encoded = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return new Uint8Array(digest);
}
