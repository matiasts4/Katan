import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInitialState } from "@/game/rules";
import * as supabaseMod from "@/lib/supabase";
import {
  broadcastGameAction,
  fetchLeaderboard,
  finishRoomMatch,
  isLocalPlayersTurn,
  isValidRoomCodeInput,
  joinRoom,
  normalizeRoomCodeInput,
  resetSyncEntriesForTest,
  subscribeRoomState,
  syncRoomState,
} from "@/lib/multiplayer";

function createStrictRealtimeClientDouble() {
  type Listener = { event?: string; cb: (payload: unknown) => void };
  const activeChannels = new Map<
    string,
    {
      topic: string;
      joined: boolean;
      broadcastListeners: Listener[];
      on: (
        type: string,
        filter: { event?: string },
        cb: (payload: unknown) => void
      ) => unknown;
      subscribe: (cb?: (status: string) => void) => unknown;
      unsubscribe: () => Promise<string>;
      send: (msg: { event: string; payload: unknown }) => Promise<string>;
    }
  >();

  const client = {
    channel(topic: string) {
      const realtimeTopic = `realtime:${topic}`;
      const existing = activeChannels.get(realtimeTopic);
      if (existing) {
        return existing;
      }

      const ch = {
        topic: realtimeTopic,
        joined: false,
        broadcastListeners: [] as Listener[],
        on(
          type: string,
          filter: { event?: string },
          cb: (payload: unknown) => void
        ) {
          if (
            this.joined &&
            (type === "postgres_changes" || type === "presence")
          ) {
            throw new Error(
              `cannot add \`${type}\` callbacks for ${this.topic} after \`subscribe()\`.`
            );
          }
          if (type === "broadcast") {
            this.broadcastListeners.push({ event: filter?.event, cb });
          }
          return this;
        },
        subscribe(cb?: (status: string) => void) {
          this.joined = true;
          cb?.("SUBSCRIBED");
          return this;
        },
        async unsubscribe() {
          return "ok";
        },
        async send(msg: { event: string; payload: unknown }) {
          for (const listener of this.broadcastListeners) {
            if (!listener.event || listener.event === msg.event) {
              listener.cb({ payload: msg.payload });
            }
          }
          return "ok";
        },
      };

      activeChannels.set(realtimeTopic, ch);
      return ch;
    },
    async removeChannel(ch: { topic: string }) {
      await Promise.resolve();
      activeChannels.delete(ch.topic);
      return "ok";
    },
  };

  return {
    client: client as unknown as SupabaseClient,
    activeChannels,
  };
}

describe("Multiplayer turn gating & room code validation", () => {
  afterEach(() => {
    resetSyncEntriesForTest();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("normalizes and validates 6-character alphanumeric room codes", () => {
    expect(normalizeRoomCodeInput(" katan1! ")).toBe("KATAN1");
    expect(normalizeRoomCodeInput("abcdefgh")).toBe("ABCDEF");
    expect(normalizeRoomCodeInput("a-b_1 2")).toBe("AB12");

    expect(isValidRoomCodeInput("KATAN1")).toBe(true);
    expect(isValidRoomCodeInput("p9w5yc")).toBe(true);
    expect(isValidRoomCodeInput("KATAN")).toBe(false);
    expect(isValidRoomCodeInput("KATAN123")).toBe(false);
    expect(isValidRoomCodeInput("KAT-N1")).toBe(false);
    expect(isValidRoomCodeInput("")).toBe(false);
  });

  it("gates turns strictly by local humanPlayerId only in multiplayer rooms", () => {
    expect(
      isLocalPlayersTurn({
        gameState: null,
        humanPlayerId: "p1",
        isMultiplayerRoom: true,
      })
    ).toBe(false);

    const botMatch = createInitialState("quick", [
      { id: "p1", name: "Host", color: "#C84B31", isBot: false },
      { id: "bot-1", name: "Valdes", color: "#1E56B0", isBot: true },
    ]);
    expect(
      isLocalPlayersTurn({
        gameState: { ...botMatch, currentPlayerIndex: 0 },
        humanPlayerId: "p1",
        isMultiplayerRoom: false,
      })
    ).toBe(true);
    expect(
      isLocalPlayersTurn({
        gameState: { ...botMatch, currentPlayerIndex: 1 },
        humanPlayerId: "p1",
        isMultiplayerRoom: false,
      })
    ).toBe(false);

    const twoHumans = createInitialState("quick", [
      { id: "p1", name: "Host", color: "#C84B31", isBot: false, walletAddress: "W1" },
      { id: "p2", name: "Guest", color: "#1E56B0", isBot: false, walletAddress: "W2" },
    ]);

    expect(
      isLocalPlayersTurn({
        gameState: { ...twoHumans, currentPlayerIndex: 1 },
        humanPlayerId: "p1",
        isMultiplayerRoom: false,
      })
    ).toBe(true);

    expect(
      isLocalPlayersTurn({
        gameState: { ...twoHumans, currentPlayerIndex: 0 },
        humanPlayerId: "p1",
        isMultiplayerRoom: true,
      })
    ).toBe(true);
    expect(
      isLocalPlayersTurn({
        gameState: { ...twoHumans, currentPlayerIndex: 1 },
        humanPlayerId: "p1",
        isMultiplayerRoom: true,
      })
    ).toBe(false);

    expect(
      isLocalPlayersTurn({
        gameState: { ...twoHumans, currentPlayerIndex: 0 },
        humanPlayerId: "p2",
        isMultiplayerRoom: true,
      })
    ).toBe(false);
    expect(
      isLocalPlayersTurn({
        gameState: { ...twoHumans, currentPlayerIndex: 1 },
        humanPlayerId: "p2",
        isMultiplayerRoom: true,
      })
    ).toBe(true);

    expect(
      isLocalPlayersTurn({
        gameState: { ...twoHumans, currentPlayerIndex: 1 },
        humanPlayerId: null,
        isMultiplayerRoom: true,
      })
    ).toBe(false);
  });

  it("separates Broadcast and postgres_changes channels across sync-before-subscribe and StrictMode remounts", async () => {
    const { client } = createStrictRealtimeClientDouble();
    vi.spyOn(supabaseMod, "getSupabaseClient").mockReturnValue(client);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          room: {
            code: "PLAY28",
            match_pda: null,
            host_wallet: "W1",
            mode: "quick",
            max_players: 2,
            stake_lamports: 0,
            status: "open",
            state_json: null,
            updated_at: new Date().toISOString(),
          },
        }),
        text: async () => "",
      }))
    );

    const state = createInitialState("quick", [
      { id: "p1", name: "Host", color: "#C84B31", isBot: false, walletAddress: "W1" },
      { id: "p2", name: "Guest", color: "#1E56B0", isBot: false, walletAddress: "W2" },
    ]);

    // 1) syncRoomState before subscribeRoomState must NOT trigger post-subscribe postgres_changes throw
    const syncBeforeSub = syncRoomState("PLAY28", state);

    const onState1 = vi.fn();
    const s1 = subscribeRoomState("PLAY28", { onState: onState1 });
    // StrictMode unmount -> immediate remount before async removeChannel completes
    s1.unsubscribe();

    const onState2 = vi.fn();
    const onEvent2 = vi.fn();
    const onGameAction2 = vi.fn();
    const s2 = subscribeRoomState("PLAY28", {
      onState: onState2,
      onEvent: onEvent2,
      onGameAction: onGameAction2,
    });

    await syncBeforeSub;
    expect(onState2).toHaveBeenCalledTimes(1);
    expect(onState1).not.toHaveBeenCalled();

    // Subsequent syncRoomState, joinRoom, and broadcastGameAction deliver cleanly to s2
    await syncRoomState("PLAY28", state);
    expect(onState2).toHaveBeenCalledTimes(2);

    await joinRoom("PLAY28", "W2");
    await Promise.resolve();
    expect(onEvent2).toHaveBeenCalledWith({
      event_type: "PLAYER_JOINED",
      actor_wallet: "W2",
    });

    await broadcastGameAction("PLAY28", {
      type: "GAME_ACTION",
      actorWallet: "W2",
      action: { type: "ROLL_DICE", playerId: "p2" },
    });
    expect(onGameAction2).toHaveBeenCalledTimes(1);

    s2.unsubscribe();
  });

  it("fetchLeaderboard returns parsed entries on 200 and falls back to empty array on error", async () => {
    const sample = [
      {
        wallet_address: "2JEYJpbAe1yjekiJAC7yRv1FikMhQxYkDf58Gv1WNZWU",
        wins: 2,
        matches_played: 3,
        total_sol_won_lamports: 100_000_000,
      },
    ];
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ leaderboard: sample }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    const list = await fetchLeaderboard(5);
    expect(list).toEqual(sample);
    expect(fetchMock).toHaveBeenCalledWith("/api/rooms?view=leaderboard&limit=5");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("Network failure");
      })
    );
    await expect(fetchLeaderboard(5)).resolves.toEqual([]);
  });

  it("finishRoomMatch updates leaderboard directly when roomCode is present or creates a room for solo matches", async () => {
    const leaderboard = [
      {
        wallet_address: "W1",
        wins: 1,
        matches_played: 1,
        total_sol_won_lamports: 50_000_000,
      },
    ];
    const existingRoomFetch = vi.fn(
      async (_url: string, _init?: { method?: string }) => ({
        ok: true,
        json: async () => ({ leaderboard }),
      })
    );
    vi.stubGlobal("fetch", existingRoomFetch);

    const directResult = await finishRoomMatch({
      roomCode: "abc123",
      mode: "quick",
      maxPlayers: 2,
      hostWallet: "W1",
      winnerWallet: "W1",
      participantWallets: ["W1", "W2"],
      potLamports: 50_000_000,
    });
    expect(directResult).toEqual({ roomCode: "ABC123", leaderboard });
    expect(existingRoomFetch).toHaveBeenCalledTimes(1);
    expect(existingRoomFetch.mock.calls[0]?.[1]).toMatchObject({
      method: "PATCH",
    });

    const soloCalls: Array<{ url: string; method?: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: { method?: string }) => {
        soloCalls.push({ url, method: init?.method });
        if (init?.method === "POST") {
          return {
            ok: true,
            json: async () => ({ room: { code: "SOLO99" } }),
          };
        }
        return {
          ok: true,
          json: async () => ({ leaderboard }),
        };
      })
    );

    const soloResult = await finishRoomMatch({
      mode: "quick",
      maxPlayers: 2,
      hostWallet: "W1",
      winnerWallet: "W1",
      participantWallets: ["W1"],
      potLamports: 50_000_000,
    });
    expect(soloResult).toEqual({ roomCode: "SOLO99", leaderboard });
    expect(soloCalls).toEqual([
      { url: "/api/rooms", method: "POST" },
      { url: "/api/rooms", method: "PATCH" },
    ]);
  });

  it("finishRoomMatch retries transient verification failures and gives up on permanent ones (S6)", async () => {
    const responses = [
      { ok: false, status: 503, json: async () => ({ error: "rpc", code: "rpc_error" }) },
      { ok: false, status: 409, json: async () => ({ error: "x", code: "not_finished" }) },
      { ok: true, status: 200, json: async () => ({ leaderboard: [] }) },
    ];
    const transientFetch = vi.fn(async () => responses.shift());
    vi.stubGlobal("fetch", transientFetch);

    const recovered = await finishRoomMatch({
      roomCode: "RETRY1",
      mode: "quick",
      maxPlayers: 2,
      hostWallet: "W1",
      winnerWallet: "W1",
      participantWallets: ["W1", "W2"],
      potLamports: 1,
      retryDelaysMs: [0, 0, 0],
    });
    expect(recovered).toEqual({ roomCode: "RETRY1", leaderboard: [] });
    expect(transientFetch).toHaveBeenCalledTimes(3);

    const permanentFetch = vi.fn(async () => ({
      ok: false,
      status: 409,
      json: async () => ({ error: "x", code: "host_mismatch" }),
    }));
    vi.stubGlobal("fetch", permanentFetch);
    const failed = await finishRoomMatch({
      roomCode: "RETRY2",
      mode: "quick",
      maxPlayers: 2,
      hostWallet: "W1",
      winnerWallet: "W1",
      participantWallets: ["W1"],
      potLamports: 1,
      retryDelaysMs: [0, 0, 0],
    });
    expect(failed).toBeNull();
    expect(permanentFetch).toHaveBeenCalledTimes(1);
  });
});
