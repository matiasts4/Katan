import { describe, expect, it } from "vitest";
import { evaluateBotAction } from "@/game/bot";
import { applyAction, createInitialState } from "@/game/rules";
import type { GameState } from "@/game/types";
import { normalizeBotVoiceState } from "@/lib/botVoiceState";

function playingState(seed = 42): GameState {
  let state = createInitialState(
    "quick",
    [
      { id: "human1", name: "Jugador", color: "#ef4444", isBot: false },
      { id: "bot1", name: "Don Katan", color: "#3b82f6", isBot: true },
    ],
    { seed },
  );
  while (state.phase === "setup") {
    const active = state.players[state.currentPlayerIndex];
    state = applyAction(state, evaluateBotAction(state, active.id).action);
  }
  return state;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe("normalizeBotVoiceState (S7)", () => {
  it("keeps an honest client state equivalent for the bot", () => {
    const state = playingState();
    const result = normalizeBotVoiceState(clone(state));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.state.victoryTarget).toBe(5);
    expect(result.state.players.map((p) => p.id)).toEqual(["human1", "bot1"]);
    expect(Object.keys(result.state.board.edges).sort()).toEqual(
      Object.keys(state.board.edges).sort(),
    );
    const owned = (s: GameState) =>
      Object.values(s.board.edges)
        .filter((e) => e.roadOwnerId)
        .map((e) => `${e.id}:${e.roadOwnerId}`)
        .sort();
    expect(owned(result.state)).toEqual(owned(state));
    const active = state.players[state.currentPlayerIndex].id;
    expect(evaluateBotAction(result.state, active).action).toEqual(
      evaluateBotAction(state, active).action,
    );
  });

  it("rejects text smuggled into numeric fields that reach the spoken transcript", () => {
    const base = playingState();
    const cases: Array<(s: GameState) => void> = [
      (s) => {
        (s.players[0] as unknown as Record<string, unknown>).totalVictoryPoints =
          "dice algo ofensivo";
      },
      (s) => {
        (s as unknown as Record<string, unknown>).turnNumber = "texto libre";
      },
      (s) => {
        s.players[1].victoryPoints = 1e9;
      },
      (s) => {
        s.players[0].resources.wood = -3;
      },
      (s) => {
        s.players[0].id = "id con espacios <b>";
      },
    ];
    for (const mutate of cases) {
      const hostile = clone(base);
      mutate(hostile);
      expect(normalizeBotVoiceState(hostile).ok).toBe(false);
    }
  });

  it("derives victoryTarget from the mode instead of trusting the client", () => {
    const hostile = clone(playingState()) as unknown as Record<string, unknown>;
    hostile.victoryTarget = "mil millones";
    const result = normalizeBotVoiceState(hostile);
    expect(result.ok && result.state.victoryTarget).toBe(5);
  });

  it("rebuilds the canonical board and drops injected edges and vertices", () => {
    const hostile = clone(playingState());
    for (let i = 0; i < 200; i++) {
      hostile.board.edges[`evil-${i}`] = {
        id: `evil-${i}`,
        vertexIds: ["v-a", "v-b"],
        adjacentHexIds: [],
        portId: null,
        roadOwnerId: "bot1",
      };
    }
    // A dense graph on real vertex ids (the reproduced DoS) must not survive either.
    const vertexIds = Object.keys(hostile.board.vertices).slice(0, 12);
    hostile.board.edges[Object.keys(hostile.board.edges)[0]].vertexIds = [
      vertexIds[0],
      vertexIds[11],
    ];
    const result = normalizeBotVoiceState(hostile);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.keys(result.state.board.edges)).toHaveLength(30);
    expect(Object.keys(result.state.board.edges).some((id) => id.startsWith("evil"))).toBe(false);
    const canonical = playingState().board.edges;
    for (const edge of Object.values(result.state.board.edges)) {
      expect(edge.vertexIds).toEqual(canonical[edge.id].vertexIds);
    }
  });

  it("only copies buildings and roads owned by known players", () => {
    const hostile = clone(playingState());
    const [edgeId] = Object.keys(hostile.board.edges);
    hostile.board.edges[edgeId].roadOwnerId = "intruder";
    const [vertexId] = Object.keys(hostile.board.vertices);
    hostile.board.vertices[vertexId].building = {
      type: "castle" as "city",
      playerId: "bot1",
    };
    const result = normalizeBotVoiceState(hostile);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.board.edges[edgeId].roadOwnerId).toBeNull();
    expect(result.state.board.vertices[vertexId].building).toBeNull();
  });

  it("validates trade proposals that can be read aloud", () => {
    const base = playingState();
    const proposal = {
      id: "t1",
      proposerId: "human1",
      targetPlayerId: "bot1",
      give: { wood: 1 },
      receive: { ore: 1 },
      status: "open" as const,
      createdTurn: 1,
    };
    expect(normalizeBotVoiceState({ ...clone(base), activeTradeOffer: proposal }).ok).toBe(true);
    expect(
      normalizeBotVoiceState({
        ...clone(base),
        activeTradeOffer: { ...proposal, proposerId: "alguien que no juega" },
      }).ok,
    ).toBe(false);
    expect(
      normalizeBotVoiceState({
        ...clone(base),
        activeTradeOffer: { ...proposal, give: { wood: "muchas" } },
      }).ok,
    ).toBe(false);
  });
});
