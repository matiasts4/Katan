import { describe, expect, it } from "vitest";
import {
  evaluateBotAction,
  evaluateTradeOffer,
  generateBotVoiceLine,
} from "../bot";
import { computeBoardHash } from "../hash";
import { applyAction, canAfford, createInitialState, getValidPlacements } from "../rules";
import {
  BUILD_COSTS,
  PIP_COUNT,
  type BoardState,
  type GameAction,
  type GameMode,
  type GameState,
  type PlayerConfig,
  type Resource,
  type ResourceHand,
  type TradeProposal,
  createEmptyHand,
  totalResources,
} from "../types";

function makeBotPlayers(count: number): PlayerConfig[] {
  const colors = ["#ef4444", "#3b82f6", "#22c55e", "#eab308"];
  return Array.from({ length: count }, (_, idx) => ({
    id: `bot${idx + 1}`,
    name: `Bot ${idx + 1}`,
    color: colors[idx % colors.length],
    isBot: true,
  }));
}

function makeHand(overrides: Partial<ResourceHand> = {}): ResourceHand {
  return {
    ...createEmptyHand(),
    ...overrides,
  };
}

function setPlayerResources(
  state: GameState,
  playerId: string,
  hand: Partial<ResourceHand>,
): GameState {
  return {
    ...state,
    players: state.players.map((p) =>
      p.id === playerId ? { ...p, resources: makeHand(hand) } : p,
    ),
  };
}

function setPlayerVp(
  state: GameState,
  playerId: string,
  victoryPoints: number,
): GameState {
  return {
    ...state,
    players: state.players.map((p) =>
      p.id === playerId
        ? { ...p, victoryPoints, totalVictoryPoints: victoryPoints }
        : p,
    ),
  };
}

function vertexPipStats(
  board: BoardState,
  vertexId: string,
): { pipSum: number; resources: Set<Resource> } {
  const vertex = board.vertices[vertexId];
  let pipSum = 0;
  const resources = new Set<Resource>();
  for (const hexId of vertex.adjacentHexIds) {
    const hex = board.hexes[hexId];
    if (!hex || hex.terrain === "desert") {
      continue;
    }
    pipSum += hex.numberToken !== null ? (PIP_COUNT[hex.numberToken] ?? 0) : 0;
    resources.add(hex.terrain);
  }
  return { pipSum, resources };
}

function completeSetupWithBots(initial: GameState): GameState {
  let state = initial;
  while (state.phase === "setup") {
    const active = state.players[state.currentPlayerIndex];
    const decision = evaluateBotAction(state, active.id);
    state = applyAction(state, decision.action);
  }
  return state;
}

function createPlayingStateWithCustomSetup(
  mode: GameMode,
  playerCount: number,
  seed = 42,
): GameState {
  const initial = createInitialState(mode, makeBotPlayers(playerCount), { seed });
  return completeSetupWithBots(initial);
}

function pickNextActorForSimulation(state: GameState): string {
  if (state.subPhase === "discard") {
    const pendingId = Object.keys(state.pendingDiscards).find(
      (id) => (state.pendingDiscards[id] ?? 0) > 0,
    );
    if (pendingId) {
      return pendingId;
    }
  }

  if (
    state.phase === "playing" &&
    state.turnPhase === "main" &&
    state.subPhase === "none" &&
    state.activeTradeOffer?.status === "open"
  ) {
    const offer = state.activeTradeOffer;
    if (offer.targetPlayerId !== null) {
      return offer.targetPlayerId;
    }
    const responder = state.players.find((p) => p.id !== offer.proposerId);
    if (responder) {
      return responder.id;
    }
  }

  return state.players[state.currentPlayerIndex].id;
}

describe("Katan AI Bot Engine", () => {
  describe("setup phase", () => {
    it("selects a high-pip, diverse settlement vertex and a valid incident road", () => {
      const initial = createInitialState("classic", makeBotPlayers(3), {
        seed: 77,
      });
      const activeId = initial.players[initial.currentPlayerIndex].id;
      const validSettlements = getValidPlacements(initial, activeId).vertices;

      const settlementDecision = evaluateBotAction(initial, activeId);
      expect(settlementDecision.action.type).toBe("BUILD_SETTLEMENT");
      if (settlementDecision.action.type !== "BUILD_SETTLEMENT") {
        throw new Error("Expected BUILD_SETTLEMENT action.");
      }

      const chosenVertexId = settlementDecision.action.vertexId;
      expect(validSettlements).toContain(chosenVertexId);

      const chosenStats = vertexPipStats(initial.board, chosenVertexId);
      const allPipSums = validSettlements.map(
        (vId) => vertexPipStats(initial.board, vId).pipSum,
      );
      const minPipSum = Math.min(...allPipSums);
      const maxPipSum = Math.max(...allPipSums);

      expect(chosenStats.resources.size).toBeGreaterThanOrEqual(2);
      expect(chosenStats.pipSum).toBeGreaterThan(minPipSum);
      expect(chosenStats.pipSum).toBeGreaterThanOrEqual(maxPipSum - 2);

      const afterSettlement = applyAction(initial, settlementDecision.action);
      expect(afterSettlement.setupStep?.expecting).toBe("road");
      expect(afterSettlement.setupStep?.lastSettlementVertexId).toBe(
        chosenVertexId,
      );

      const validRoads = getValidPlacements(afterSettlement, activeId).edges;
      const roadDecision = evaluateBotAction(afterSettlement, activeId);
      expect(roadDecision.action.type).toBe("BUILD_ROAD");
      if (roadDecision.action.type !== "BUILD_ROAD") {
        throw new Error("Expected BUILD_ROAD action.");
      }

      const chosenEdgeId = roadDecision.action.edgeId;
      expect(validRoads).toContain(chosenEdgeId);
      expect(
        afterSettlement.board.edges[chosenEdgeId].vertexIds,
      ).toContain(chosenVertexId);

      const afterRoad = applyAction(afterSettlement, roadDecision.action);
      expect(afterRoad.players[0].roadsBuilt).toBe(1);
    });
  });

  describe("discard sub-phase", () => {
    it("discards the exact required card count while preserving City build resources", () => {
      let state = createPlayingStateWithCustomSetup("quick", 2, 42);
      const activeId = state.players[state.currentPlayerIndex].id;

      // 12 cards total: exact City cost (2 wheat + 3 ore) + 7 extra wood/sheep -> must discard 6.
      state = setPlayerResources(state, activeId, {
        wood: 4,
        brick: 0,
        wheat: 2,
        sheep: 3,
        ore: 3,
      });
      // Ensure opponent does not also trigger discard.
      state = setPlayerResources(state, "bot2", { wood: 1 });

      state = applyAction(state, {
        type: "ROLL_DICE",
        playerId: activeId,
        dice: [3, 4],
      });

      expect(state.subPhase).toBe("discard");
      const requiredDiscard = state.pendingDiscards[activeId];
      expect(requiredDiscard).toBe(6);

      const decision = evaluateBotAction(state, activeId);
      expect(decision.action.type).toBe("DISCARD_RESOURCES");
      if (decision.action.type !== "DISCARD_RESOURCES") {
        throw new Error("Expected DISCARD_RESOURCES action.");
      }

      expect(totalResources(decision.action.resources)).toBe(6);

      const afterDiscard = applyAction(state, decision.action);
      expect(afterDiscard.subPhase).toBe("move_robber");
      const remainingHand = afterDiscard.players.find(
        (p) => p.id === activeId,
      )!.resources;
      expect(totalResources(remainingHand)).toBe(6);
      expect(canAfford(remainingHand, BUILD_COSTS.city)).toBe(true);
    });

    it("preserves Settlement resources during discard when City is unavailable", () => {
      let state = createPlayingStateWithCustomSetup("quick", 2, 19);
      const activeId = state.players[state.currentPlayerIndex].id;

      // 8 cards total: settlement cost (1 wood, 1 brick, 1 wheat, 1 sheep) + surplus wood/sheep -> discard 4.
      state = setPlayerResources(state, activeId, {
        wood: 3,
        brick: 1,
        wheat: 1,
        sheep: 3,
        ore: 0,
      });
      state = setPlayerResources(state, "bot2", { ore: 1 });

      state = applyAction(state, {
        type: "ROLL_DICE",
        playerId: activeId,
        dice: [2, 5],
      });

      expect(state.subPhase).toBe("discard");
      const decision = evaluateBotAction(state, activeId);
      expect(decision.action.type).toBe("DISCARD_RESOURCES");
      if (decision.action.type !== "DISCARD_RESOURCES") {
        throw new Error("Expected DISCARD_RESOURCES action.");
      }
      expect(totalResources(decision.action.resources)).toBe(4);

      const afterDiscard = applyAction(state, decision.action);
      const remainingHand = afterDiscard.players.find(
        (p) => p.id === activeId,
      )!.resources;
      expect(canAfford(remainingHand, BUILD_COSTS.settlement)).toBe(true);
    });
  });

  describe("robber movement and stealing", () => {
    it("moves the robber to a different hex targeting an opponent rather than a self-occupied hex", () => {
      // Classic board has 19 hexes so bot1 and bot2 occupy clearly disjoint hexes.
      let state = createInitialState("classic", makeBotPlayers(3), {
        seed: 101,
      });

      // Deterministically place setup settlements on separated hexes so bot1 never touches targetHex.
      const hexList = Object.values(state.board.hexes).filter(
        (h) => h.id !== state.board.robberHexId && h.terrain !== "desert",
      );
      const bot1Hex = hexList[0];
      const bot2Hex = hexList.find((h) =>
        h.vertexIds.every((vId) => !bot1Hex.vertexIds.includes(vId)),
      )!;
      expect(bot2Hex).toBeDefined();

      // Complete setup using valid placements, steering bot1 away from bot2Hex and bot2 onto bot2Hex.
      while (state.phase === "setup") {
        const active = state.players[state.currentPlayerIndex];
        const placements = getValidPlacements(state, active.id);
        if (state.setupStep?.expecting === "settlement") {
          let chosenVertex: string | undefined;
          if (active.id === "bot1") {
            chosenVertex = placements.vertices.find(
              (vId) =>
                !state.board.vertices[vId].adjacentHexIds.includes(bot2Hex.id),
            );
          } else if (
            active.id === "bot2" &&
            state.setupStep.round === 1
          ) {
            chosenVertex = placements.vertices.find((vId) =>
              state.board.vertices[vId].adjacentHexIds.includes(bot2Hex.id),
            );
          }
          state = applyAction(state, {
            type: "BUILD_SETTLEMENT",
            playerId: active.id,
            vertexId: chosenVertex ?? placements.vertices[0],
          });
        } else {
          state = applyAction(state, {
            type: "BUILD_ROAD",
            playerId: active.id,
            edgeId: placements.edges[0],
          });
        }
      }

      // Ensure robber starts on one of bot1's hexes (or different from bot2Hex) and opponents hold cards.
      const bot1OccupiedHexId = Object.values(state.board.hexes).find(
        (h) =>
          h.id !== bot2Hex.id &&
          h.vertexIds.some(
            (vId) => state.board.vertices[vId].building?.playerId === "bot1",
          ),
      )!.id;

      state = {
        ...state,
        board: {
          ...state.board,
          robberHexId: bot1OccupiedHexId,
        },
      };
      state = setPlayerResources(state, "bot1", { wood: 1 });
      state = setPlayerResources(state, "bot2", { wheat: 2, ore: 2 });
      state = setPlayerResources(state, "bot3", { brick: 2 });

      state = applyAction(state, {
        type: "ROLL_DICE",
        playerId: "bot1",
        dice: [3, 4],
      });
      expect(state.subPhase).toBe("move_robber");

      const decision = evaluateBotAction(state, "bot1");
      expect(decision.action.type).toBe("MOVE_ROBBER");
      if (decision.action.type !== "MOVE_ROBBER") {
        throw new Error("Expected MOVE_ROBBER action.");
      }

      expect(decision.action.hexId).not.toBe(state.board.robberHexId);
      expect(decision.action.victimId).not.toBeNull();
      expect(decision.action.victimId).not.toBe("bot1");

      const chosenHex = state.board.hexes[decision.action.hexId];
      const touchesBot1 = chosenHex.vertexIds.some(
        (vId) => state.board.vertices[vId].building?.playerId === "bot1",
      );
      const touchesOpponent = chosenHex.vertexIds.some((vId) => {
        const owner = state.board.vertices[vId].building?.playerId;
        return owner !== undefined && owner !== "bot1";
      });
      expect(touchesBot1).toBe(false);
      expect(touchesOpponent).toBe(true);

      const afterMove = applyAction(state, decision.action);
      expect(afterMove.board.robberHexId).toBe(decision.action.hexId);
      expect(afterMove.subPhase).toBe("none");
    });

    it("selects the highest-priority victim during steal_resource sub-phase", () => {
      let state = createPlayingStateWithCustomSetup("quick", 3, 42);
      state = applyAction(state, {
        type: "ROLL_DICE",
        playerId: "bot1",
        dice: [1, 1],
      });

      state = setPlayerVp(state, "bot2", 2);
      state = setPlayerResources(state, "bot2", { wood: 1 });
      state = setPlayerVp(state, "bot3", 4);
      state = setPlayerResources(state, "bot3", { ore: 3 });

      const stealState: GameState = {
        ...state,
        subPhase: "steal_resource",
        stealCandidates: ["bot2", "bot3"],
      };

      const decision = evaluateBotAction(stealState, "bot1");
      expect(decision.action.type).toBe("STEAL_RESOURCE");
      if (decision.action.type !== "STEAL_RESOURCE") {
        throw new Error("Expected STEAL_RESOURCE action.");
      }
      expect(decision.action.victimId).toBe("bot3");

      const afterSteal = applyAction(stealState, decision.action);
      expect(afterSteal.subPhase).toBe("none");
      expect(totalResources(afterSteal.players[0].resources)).toBe(
        totalResources(stealState.players[0].resources) + 1,
      );
    });
  });

  describe("main phase build prioritization & bank trade termination", () => {
    function createStateWithSettlementSpotAvailable(): GameState {
      let state = createPlayingStateWithCustomSetup("classic", 2, 55);
      // Roll non-7 so bot1 is in main phase.
      state = applyAction(state, {
        type: "ROLL_DICE",
        playerId: "bot1",
        dice: [1, 2],
      });

      // Give bot1 enough roads to unlock at least 1 valid settlement vertex if not already present.
      while (getValidPlacements(state, "bot1").vertices.length === 0) {
        const roadEdges = getValidPlacements(state, "bot1").edges;
        expect(roadEdges.length).toBeGreaterThan(0);
        state = setPlayerResources(state, "bot1", { wood: 1, brick: 1 });
        state = applyAction(state, {
          type: "BUILD_ROAD",
          playerId: "bot1",
          edgeId: roadEdges[0],
        });
      }
      return state;
    }

    it("prioritizes BUILD_CITY > BUILD_SETTLEMENT > BUY_DEV_CARD > BUILD_ROAD > END_TURN", () => {
      const base = createStateWithSettlementSpotAvailable();
      const placements = getValidPlacements(base, "bot1");
      expect(placements.cityVertices.length).toBeGreaterThan(0);
      expect(placements.vertices.length).toBeGreaterThan(0);
      expect(placements.edges.length).toBeGreaterThan(0);

      // 1. Can afford City + Settlement + Dev Card + Road -> chooses BUILD_CITY.
      const cityState = setPlayerResources(base, "bot1", {
        wood: 1,
        brick: 1,
        wheat: 2,
        sheep: 1,
        ore: 3,
      });
      expect(evaluateBotAction(cityState, "bot1").action.type).toBe(
        "BUILD_CITY",
      );

      // 2. Cannot afford City, can afford Settlement + Dev Card + Road -> chooses BUILD_SETTLEMENT.
      const settlementState = setPlayerResources(base, "bot1", {
        wood: 1,
        brick: 1,
        wheat: 1,
        sheep: 1,
        ore: 1,
      });
      expect(evaluateBotAction(settlementState, "bot1").action.type).toBe(
        "BUILD_SETTLEMENT",
      );

      // 3. Cannot afford City/Settlement (or single-step bank trade for them), can afford Dev Card + Road -> chooses BUY_DEV_CARD.
      const devCardState = setPlayerResources(base, "bot1", {
        wood: 1,
        brick: 1,
        wheat: 1,
        sheep: 1,
        ore: 1,
      });
      const devOnlyState: GameState = {
        ...devCardState,
        players: devCardState.players.map((p) =>
          p.id === "bot1"
            ? { ...p, settlementsBuilt: 5 } // block settlement placement so BUY_DEV_CARD wins
            : p,
        ),
      };
      expect(evaluateBotAction(devOnlyState, "bot1").action.type).toBe(
        "BUY_DEV_CARD",
      );

      // 4. Cannot afford Dev Card/City/Settlement, can afford useful Road -> chooses BUILD_ROAD.
      const roadState = setPlayerResources(base, "bot1", {
        wood: 1,
        brick: 1,
        wheat: 0,
        sheep: 0,
        ore: 0,
      });
      expect(evaluateBotAction(roadState, "bot1").action.type).toBe(
        "BUILD_ROAD",
      );

      // 5. No builds or trades possible -> chooses END_TURN.
      const endState = setPlayerResources(base, "bot1", {
        wood: 1,
        brick: 0,
        wheat: 0,
        sheep: 0,
        ore: 0,
      });
      expect(evaluateBotAction(endState, "bot1").action.type).toBe("END_TURN");
    });

    it("uses single-step BANK_TRADE to unlock builds and never enters an infinite bank-trade loop", () => {
      const base = createStateWithSettlementSpotAvailable();
      // 5 wood + 1 brick + 1 wheat + 0 sheep -> 4:1 bank trade (4 wood -> 1 sheep) leaves 1 wood & unlocks BUILD_SETTLEMENT.
      let state = setPlayerResources(base, "bot1", {
        wood: 5,
        brick: 1,
        wheat: 1,
        sheep: 0,
        ore: 0,
      });

      const firstDecision = evaluateBotAction(state, "bot1");
      expect(firstDecision.action.type).toBe("BANK_TRADE");
      state = applyAction(state, firstDecision.action);

      const secondDecision = evaluateBotAction(state, "bot1");
      expect(secondDecision.action.type).toBe("BUILD_SETTLEMENT");
      state = applyAction(state, secondDecision.action);

      // Verify a turn full of surplus resources terminates cleanly with END_TURN and bounded actions.
      let surplusState = setPlayerResources(base, "bot1", {
        wood: 10,
        brick: 8,
        wheat: 8,
        sheep: 8,
        ore: 8,
      });
      const actionsTaken: GameAction["type"][] = [];
      let safety = 0;
      while (
        surplusState.phase === "playing" &&
        surplusState.players[surplusState.currentPlayerIndex].id === "bot1" &&
        safety < 25
      ) {
        const step = evaluateBotAction(surplusState, "bot1");
        actionsTaken.push(step.action.type);
        surplusState = applyAction(surplusState, step.action);
        safety += 1;
        if (step.action.type === "END_TURN") {
          break;
        }
      }

      expect(safety).toBeLessThan(25);
      expect(actionsTaken[actionsTaken.length - 1]).toBe("END_TURN");
      // Bank trades should never repeat endlessly.
      const bankTradeCount = actionsTaken.filter(
        (type) => type === "BANK_TRADE",
      ).length;
      expect(bankTradeCount).toBeLessThanOrEqual(3);
    });
  });

  describe("evaluateTradeOffer", () => {
    function setupTradeEvaluationState(): GameState {
      let state = createPlayingStateWithCustomSetup("quick", 2, 42);
      state = applyAction(state, {
        type: "ROLL_DICE",
        playerId: "bot1",
        dice: [1, 1],
      });
      return state;
    }

    it("accepts beneficial trades that immediately unlock a City", () => {
      let state = setupTradeEvaluationState();
      // bot2 needs 1 ore to afford City (wheat: 2, ore: 2) and has spare wood.
      state = setPlayerResources(state, "bot1", { ore: 2, wood: 0 });
      state = setPlayerResources(state, "bot2", {
        wheat: 2,
        ore: 2,
        wood: 2,
      });

      const offer: TradeProposal = {
        id: "t-accept",
        proposerId: "bot1",
        targetPlayerId: "bot2",
        give: { ore: 1 },
        receive: { wood: 1 },
        status: "open",
        createdTurn: state.turnNumber,
      };

      const evaluation = evaluateTradeOffer(state, "bot2", offer);
      expect(evaluation.accept).toBe(true);
      expect(evaluation.spanishLine.trim().length).toBeGreaterThan(0);
    });

    it("rejects unfavorable trades and includes a counter-offer when possible", () => {
      let state = setupTradeEvaluationState();
      // bot2 has wheat: 2, ore: 2 (close to City), proposer asks for wheat + ore in return for 1 wood.
      state = setPlayerResources(state, "bot1", { wood: 2, ore: 1 });
      state = setPlayerResources(state, "bot2", {
        wheat: 2,
        ore: 2,
        brick: 2,
      });

      const offer: TradeProposal = {
        id: "t-unfav",
        proposerId: "bot1",
        targetPlayerId: "bot2",
        give: { wood: 1 },
        receive: { wheat: 1, ore: 1 },
        status: "open",
        createdTurn: state.turnNumber,
      };

      const evaluation = evaluateTradeOffer(state, "bot2", offer);
      expect(evaluation.accept).toBe(false);
      expect(evaluation.counterOffer).toBeDefined();
    });

    it("rejects trades when either proposer or bot lacks sufficient resources", () => {
      let state = setupTradeEvaluationState();
      state = setPlayerResources(state, "bot1", { ore: 0, wood: 1 });
      state = setPlayerResources(state, "bot2", { wood: 2, brick: 0 });

      const proposerLacksOffer: TradeProposal = {
        id: "t-proposer-lacks",
        proposerId: "bot1",
        targetPlayerId: "bot2",
        give: { ore: 2 },
        receive: { wood: 1 },
        status: "open",
        createdTurn: state.turnNumber,
      };
      expect(evaluateTradeOffer(state, "bot2", proposerLacksOffer).accept).toBe(
        false,
      );

      const botLacksOffer: TradeProposal = {
        id: "t-bot-lacks",
        proposerId: "bot1",
        targetPlayerId: "bot2",
        give: { wood: 1 },
        receive: { brick: 1 },
        status: "open",
        createdTurn: state.turnNumber,
      };
      expect(evaluateTradeOffer(state, "bot2", botLacksOffer).accept).toBe(
        false,
      );
    });

    it("rejects kingmaker trades that would let the proposer immediately reach victoryTarget", () => {
      let state = setupTradeEvaluationState();
      // Quick mode victoryTarget is 5. bot1 has 4 VP and 2 wheat + 2 ore -> 1 ore lets bot1 build City (+1 VP = 5).
      state = setPlayerVp(state, "bot1", 4);
      state = setPlayerResources(state, "bot1", {
        wheat: 2,
        ore: 2,
        wood: 3,
      });
      state = setPlayerResources(state, "bot2", {
        ore: 2,
        wheat: 1,
        sheep: 1,
      });

      const kingmakerOffer: TradeProposal = {
        id: "t-kingmaker",
        proposerId: "bot1",
        targetPlayerId: "bot2",
        give: { wood: 3 },
        receive: { ore: 1 },
        status: "open",
        createdTurn: state.turnNumber,
      };

      const evaluation = evaluateTradeOffer(state, "bot2", kingmakerOffer);
      expect(evaluation.accept).toBe(false);
      expect(evaluation.reason.toLowerCase()).toContain("victory target");
    });
  });

  describe("Spanish voice line generation", () => {
    it("generates concise 1-sentence Spanish lines for turn, trade_proposal, robber, and victory", () => {
      let state = createPlayingStateWithCustomSetup("quick", 2, 42);
      state = applyAction(state, {
        type: "ROLL_DICE",
        playerId: "bot1",
        dice: [1, 1],
      });

      const turnLine = generateBotVoiceLine({
        eventType: "turn",
        state,
        botPlayerId: "bot1",
        action: { type: "END_TURN", playerId: "bot1" },
      });
      const tradeLine = generateBotVoiceLine({
        eventType: "trade_proposal",
        state,
        botPlayerId: "bot2",
      });
      const robberLine = generateBotVoiceLine({
        eventType: "robber",
        state,
        botPlayerId: "bot1",
        action: {
          type: "MOVE_ROBBER",
          playerId: "bot1",
          hexId: Object.keys(state.board.hexes)[0],
          victimId: "bot2",
        },
      });
      const victoryState: GameState = {
        ...setPlayerVp(state, "bot1", 5),
        phase: "finished",
        winnerId: "bot1",
      };
      const victoryLine = generateBotVoiceLine({
        eventType: "victory",
        state: victoryState,
        botPlayerId: "bot1",
      });

      for (const line of [turnLine, tradeLine, robberLine, victoryLine]) {
        const trimmed = line.trim();
        expect(trimmed.length).toBeGreaterThan(10);
        expect(trimmed).not.toContain("\n");
        expect(/[.!]$/.test(trimmed)).toBe(true);
      }

      expect(turnLine.toLowerCase()).toContain("turno");
      expect(tradeLine.toLowerCase()).toContain("intercambio");
      expect(robberLine.toLowerCase()).toContain("ladrón");
      expect(victoryLine.toLowerCase()).toContain("victoria");
    });
  });

  describe("Full Quick Mode Bot vs Bot simulations", () => {
    it.each([
      { bots: 2, seed: 42 },
      { bots: 3, seed: 123 },
    ])(
      "completes a $bots-bot Quick Mode match to 5 VP in < 400 actions with valid 32-byte board hash",
      async ({ bots, seed }) => {
        let state = createInitialState("quick", makeBotPlayers(bots), { seed });
        let actionsCount = 0;

        while (state.phase !== "finished" && actionsCount < 400) {
          const actorId = pickNextActorForSimulation(state);
          const decision = evaluateBotAction(state, actorId);
          state = applyAction(state, decision.action);
          actionsCount += 1;
        }

        expect(state.phase).toBe("finished");
        expect(actionsCount).toBeLessThan(400);
        expect(state.winnerId).not.toBeNull();

        const winner = state.players.find((p) => p.id === state.winnerId);
        expect(winner).toBeDefined();
        expect(winner!.totalVictoryPoints).toBeGreaterThanOrEqual(5);

        const hash = await computeBoardHash(state);
        expect(hash).toBeInstanceOf(Uint8Array);
        expect(hash.byteLength).toBe(32);
      },
    );
  });
});
