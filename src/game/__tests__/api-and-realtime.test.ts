import type { SupabaseClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as postBotVoice } from "@/app/api/bot-voice/route";
import { botVoiceRateLimiter } from "@/lib/botVoiceGuards";
import {
  loadMatchEscrow,
  type MatchEscrowSnapshot,
} from "@/lib/matchVerification";

vi.mock("@/lib/matchVerification", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/matchVerification")>();
  return { ...actual, loadMatchEscrow: vi.fn() };
});

const loadMatchEscrowMock = vi.mocked(loadMatchEscrow);
const onChainEscrows = new Map<string, MatchEscrowSnapshot>();

function finishedEscrow(
  host: string,
  players: string[],
  winner: string,
  stakeLamports: number,
): MatchEscrowSnapshot {
  return {
    host,
    winner,
    players,
    playerCount: players.length,
    stakeLamports,
    status: 2,
  };
}
import {
  GET as getRooms,
  PATCH as patchRooms,
  POST as postRooms,
} from "@/app/api/rooms/route";
import {
  getRoomChannelName,
  resetMemoryRoomStore,
  subscribeToRoom,
} from "@/lib/supabase";
import { evaluateBotAction } from "../bot";
import { applyAction, createInitialState } from "../rules";
import {
  type BotVoiceResponse,
  type GameState,
  type PlayerConfig,
  type RealtimeGameEvent,
  type ResourceHand,
  type TradeProposal,
  createEmptyHand,
} from "../types";

const BASE_URL = "http://localhost:3000";

function makePlayers(): PlayerConfig[] {
  return [
    {
      id: "human1",
      name: "Jugador",
      color: "#ef4444",
      isBot: false,
      walletAddress: "WalletHuman11111111111111111111111111111111",
    },
    {
      id: "bot1",
      name: "Don Katan",
      color: "#3b82f6",
      isBot: true,
    },
  ];
}

function makeHand(overrides: Partial<ResourceHand> = {}): ResourceHand {
  return {
    ...createEmptyHand(),
    ...overrides,
  };
}

function createPlayingGameState(seed = 42): GameState {
  let state = createInitialState("quick", makePlayers(), { seed });
  while (state.phase === "setup") {
    const active = state.players[state.currentPlayerIndex];
    const decision = evaluateBotAction(state, active.id);
    state = applyAction(state, decision.action);
  }
  return state;
}

function setResources(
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

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function makeJsonNextRequest(
  path: string,
  method: "POST" | "PATCH",
  body: unknown,
): NextRequest {
  return new NextRequest(`${BASE_URL}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function makeGetNextRequest(pathAndQuery: string): NextRequest {
  return new NextRequest(`${BASE_URL}${pathAndQuery}`, {
    method: "GET",
  });
}

describe("Katan API Routes & Supabase Realtime", () => {
  const originalFetch = globalThis.fetch;
  let envSnapshot: Record<string, string | undefined>;

  beforeEach(() => {
    envSnapshot = { ...process.env };
    delete process.env.ELEVENLABS_API_KEY;
    delete process.env.ELEVENLABS_VOICE_ID;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    resetMemoryRoomStore();
    botVoiceRateLimiter.reset();
    onChainEscrows.clear();
    loadMatchEscrowMock.mockReset();
    loadMatchEscrowMock.mockImplementation(async (matchPda: string) => {
      const escrow = onChainEscrows.get(matchPda);
      return escrow
        ? { ok: true as const, escrow }
        : { ok: false as const, reason: "not_found" as const };
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) {
      if (!(key in envSnapshot)) {
        delete process.env[key];
      }
    }
    for (const [key, value] of Object.entries(envSnapshot)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    vi.restoreAllMocks();
    resetMemoryRoomStore();
  });

  describe("POST /api/bot-voice", () => {
    it("calls ElevenLabs TTS endpoint with xi-api-key and returns base64 audio when key is set", async () => {
      process.env.ELEVENLABS_API_KEY = "test-key";

      const sampleAudio = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0x10, 0x7f]);
      const expectedBase64 = bytesToBase64(sampleAudio);

      const fetchMock = vi.fn<typeof globalThis.fetch>(async () => {
        return new Response(sampleAudio, {
          status: 200,
          headers: { "Content-Type": "audio/mpeg" },
        });
      });
      globalThis.fetch = fetchMock;

      // Advance to bot1's turn in roll phase.
      let state = createPlayingGameState(42);
      state = applyAction(state, {
        type: "ROLL_DICE",
        playerId: "human1",
        dice: [1, 1],
      });
      state = applyAction(state, {
        type: "END_TURN",
        playerId: "human1",
      });

      const req = makeJsonNextRequest("/api/bot-voice", "POST", {
        gameState: state,
        eventType: "turn",
        botPlayerId: "bot1",
        voiceId: "custom-voice-123",
      });

      const res = await postBotVoice(req);
      expect(res.status).toBe(200);

      const body = (await res.json()) as BotVoiceResponse;
      expect(body.audioBase64).toBe(expectedBase64);
      expect(body.mimeType).toBe("audio/mpeg");
      expect(body.fallbackUsed).toBe(false);
      expect(body.transcript.trim().length).toBeGreaterThan(0);
      expect(body.botAction).toEqual({ type: "ROLL_DICE", playerId: "bot1" });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [calledUrl, calledInit] = fetchMock.mock.calls[0];
      // S2: the client-supplied voiceId is ignored; only the server voice is used.
      expect(String(calledUrl)).toBe(
        "https://api.elevenlabs.io/v1/text-to-speech/JBFqnCBsd6RMkjVDRZzb",
      );
      expect(calledInit?.method).toBe("POST");
      expect(
        (calledInit?.headers as Record<string, string>)["xi-api-key"],
      ).toBe("test-key");
    });

    it("falls back gracefully without calling fetch when ELEVENLABS_API_KEY is missing", async () => {
      const fetchMock = vi.fn<typeof globalThis.fetch>();
      globalThis.fetch = fetchMock;

      let state = createPlayingGameState(42);
      state = applyAction(state, {
        type: "ROLL_DICE",
        playerId: "human1",
        dice: [1, 1],
      });
      state = applyAction(state, {
        type: "END_TURN",
        playerId: "human1",
      });

      const req = makeJsonNextRequest("/api/bot-voice", "POST", {
        gameState: state,
        eventType: "turn",
        botPlayerId: "bot1",
      });

      const res = await postBotVoice(req);
      expect(res.status).toBe(200);

      const body = (await res.json()) as BotVoiceResponse;
      expect(body.audioBase64).toBeNull();
      expect(body.mimeType).toBe("audio/mpeg");
      expect(body.fallbackUsed).toBe(true);
      expect(body.transcript.trim().length).toBeGreaterThan(0);
      expect(body.botAction).toEqual({ type: "ROLL_DICE", playerId: "bot1" });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("falls back gracefully to 200 with audioBase64: null when ElevenLabs returns HTTP 500 or fetch rejects", async () => {
      process.env.ELEVENLABS_API_KEY = "test-key";

      let state = createPlayingGameState(42);
      state = applyAction(state, {
        type: "ROLL_DICE",
        playerId: "human1",
        dice: [1, 1],
      });
      state = applyAction(state, {
        type: "END_TURN",
        playerId: "human1",
      });

      // Case 1: ElevenLabs returns HTTP 500
      globalThis.fetch = vi.fn<typeof globalThis.fetch>(
        async () => new Response("Internal Server Error", { status: 500 }),
      );
      const res500 = await postBotVoice(
        makeJsonNextRequest("/api/bot-voice", "POST", {
          gameState: state,
          eventType: "turn",
          botPlayerId: "bot1",
        }),
      );
      expect(res500.status).toBe(200);
      const body500 = (await res500.json()) as BotVoiceResponse;
      expect(body500.audioBase64).toBeNull();
      expect(body500.fallbackUsed).toBe(true);
      expect(body500.transcript.trim().length).toBeGreaterThan(0);
      expect(body500.botAction).toEqual({ type: "ROLL_DICE", playerId: "bot1" });

      // Case 2: fetch rejects with network error
      globalThis.fetch = vi.fn<typeof globalThis.fetch>(async () => {
        throw new Error("Network unreachable");
      });
      const resReject = await postBotVoice(
        makeJsonNextRequest("/api/bot-voice", "POST", {
          gameState: state,
          eventType: "turn",
          botPlayerId: "bot1",
        }),
      );
      expect(resReject.status).toBe(200);
      const bodyReject = (await resReject.json()) as BotVoiceResponse;
      expect(bodyReject.audioBase64).toBeNull();
      expect(bodyReject.fallbackUsed).toBe(true);
      expect(bodyReject.transcript.trim().length).toBeGreaterThan(0);
    });

    it("evaluates trade_proposal and returns tradeEvaluation with ACCEPT_TRADE or REJECT_TRADE botAction", async () => {
      let state = createPlayingGameState(42);
      state = applyAction(state, {
        type: "ROLL_DICE",
        playerId: "human1",
        dice: [1, 1],
      });

      // Beneficial offer: bot1 needs 1 ore to unlock City (wheat: 2, ore: 2) and gives spare wood.
      const acceptState = setResources(
        setResources(state, "human1", { ore: 2 }),
        "bot1",
        { wheat: 2, ore: 2, wood: 2 },
      );
      const beneficialTrade: TradeProposal = {
        id: "trade-accept-1",
        proposerId: "human1",
        targetPlayerId: "bot1",
        give: { ore: 1 },
        receive: { wood: 1 },
        status: "open",
        createdTurn: acceptState.turnNumber,
      };

      const acceptRes = await postBotVoice(
        makeJsonNextRequest("/api/bot-voice", "POST", {
          gameState: acceptState,
          eventType: "trade_proposal",
          botPlayerId: "bot1",
          proposedTrade: beneficialTrade,
        }),
      );
      expect(acceptRes.status).toBe(200);
      const acceptBody = (await acceptRes.json()) as BotVoiceResponse;
      expect(acceptBody.tradeEvaluation?.accept).toBe(true);
      expect(acceptBody.botAction).toEqual({
        type: "ACCEPT_TRADE",
        playerId: "bot1",
        tradeId: "trade-accept-1",
      });

      // Unfavorable offer: bot1 asked for wheat + ore in return for 1 wood.
      const rejectTrade: TradeProposal = {
        id: "trade-reject-2",
        proposerId: "human1",
        targetPlayerId: "bot1",
        give: { wood: 1 },
        receive: { wheat: 1, ore: 1 },
        status: "open",
        createdTurn: acceptState.turnNumber,
      };
      const rejectState = setResources(
        setResources(state, "human1", { wood: 2 }),
        "bot1",
        { wheat: 2, ore: 2, brick: 2 },
      );

      const rejectRes = await postBotVoice(
        makeJsonNextRequest("/api/bot-voice", "POST", {
          gameState: rejectState,
          eventType: "trade_proposal",
          botPlayerId: "bot1",
          proposedTrade: rejectTrade,
        }),
      );
      expect(rejectRes.status).toBe(200);
      const rejectBody = (await rejectRes.json()) as BotVoiceResponse;
      expect(rejectBody.tradeEvaluation?.accept).toBe(false);
      expect(rejectBody.botAction).toEqual({
        type: "REJECT_TRADE",
        playerId: "bot1",
        tradeId: "trade-reject-2",
      });
    });

    it("returns Spanish victory transcript and botAction: null for eventType 'victory'", async () => {
      const base = createPlayingGameState(42);
      const finishedState: GameState = {
        ...base,
        phase: "finished",
        winnerId: "bot1",
        players: base.players.map((p) =>
          p.id === "bot1"
            ? { ...p, victoryPoints: 5, totalVictoryPoints: 5 }
            : p,
        ),
      };

      const res = await postBotVoice(
        makeJsonNextRequest("/api/bot-voice", "POST", {
          gameState: finishedState,
          eventType: "victory",
          botPlayerId: "bot1",
        }),
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as BotVoiceResponse;
      expect(body.botAction).toBeNull();
      expect(body.transcript.trim().length).toBeGreaterThan(0);
      expect(body.transcript.toLowerCase()).toContain("victoria");
    });

    it("sanitizes client-controlled player names before they reach the spoken transcript (S2)", async () => {
      const base = createPlayingGameState(42);
      const hostileName = `<b>${"Z".repeat(600)}`;
      const finishedState: GameState = {
        ...base,
        phase: "finished",
        winnerId: "human1",
        players: base.players.map((p) =>
          p.id === "human1"
            ? { ...p, name: hostileName, victoryPoints: 5, totalVictoryPoints: 5 }
            : p,
        ),
      };

      const res = await postBotVoice(
        makeJsonNextRequest("/api/bot-voice", "POST", {
          gameState: finishedState,
          eventType: "victory",
          botPlayerId: "bot1",
        }),
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as BotVoiceResponse;
      expect(body.transcript).not.toContain("<");
      expect(body.transcript).toContain(`b${"Z".repeat(23)} `);
      expect(body.transcript).not.toContain("Z".repeat(24));
      expect(body.transcript.length).toBeLessThanOrEqual(280);
    });

    it("rejects text in numeric fields with 400 before anything is spoken (S7)", async () => {
      const base = createPlayingGameState(42);
      const hostile = {
        ...base,
        phase: "finished",
        winnerId: "human1",
        players: base.players.map((p) =>
          p.id === "human1"
            ? { ...p, totalVictoryPoints: "Texto que el atacante quiere oír" }
            : p,
        ),
      };
      process.env.ELEVENLABS_API_KEY = "test-key";
      const fetchMock = vi.fn<typeof globalThis.fetch>();
      globalThis.fetch = fetchMock;

      const res = await postBotVoice(
        makeJsonNextRequest("/api/bot-voice", "POST", {
          gameState: hostile,
          eventType: "victory",
        }),
      );
      expect(res.status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("rejects bodies over 512 KB with 413 (S7)", async () => {
      const res = await postBotVoice(
        makeJsonNextRequest("/api/bot-voice", "POST", {
          gameState: createPlayingGameState(42),
          eventType: "turn",
          padding: "x".repeat(600 * 1024),
        }),
      );
      expect(res.status).toBe(413);
    });

    it("rejects game states with more than 4 players (S2)", async () => {
      const base = createPlayingGameState(42);
      const crowded: GameState = {
        ...base,
        players: [...base.players, ...base.players, ...base.players].map(
          (p, i) => ({ ...p, id: `p${i}` }),
        ),
      };
      const res = await postBotVoice(
        makeJsonNextRequest("/api/bot-voice", "POST", {
          gameState: crowded,
          eventType: "turn",
          botPlayerId: "p1",
        }),
      );
      expect(res.status).toBe(400);
    });

    it("returns 429 with Retry-After after 20 requests per minute from one client (S2)", async () => {
      const state = createPlayingGameState(42);
      const send = () =>
        postBotVoice(
          new NextRequest("http://localhost/api/bot-voice", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-forwarded-for": "203.0.113.7",
            },
            body: JSON.stringify({ gameState: state, eventType: "victory" }),
          }),
        );
      for (let i = 0; i < 20; i++) {
        expect((await send()).status).toBe(200);
      }
      const limited = await send();
      expect(limited.status).toBe(429);
      expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
      const limitedBody = (await limited.json()) as { error?: string };
      expect(typeof limitedBody.error).toBe("string");
    });

    it("returns 400 with { error } for malformed JSON, missing gameState, or invalid eventType", async () => {
      const malformedRes = await postBotVoice(
        makeJsonNextRequest("/api/bot-voice", "POST", "{not-valid-json"),
      );
      expect(malformedRes.status).toBe(400);
      const malformedBody = (await malformedRes.json()) as { error?: string };
      expect(typeof malformedBody.error).toBe("string");

      const missingStateRes = await postBotVoice(
        makeJsonNextRequest("/api/bot-voice", "POST", {
          eventType: "turn",
        }),
      );
      expect(missingStateRes.status).toBe(400);
      const missingStateBody = (await missingStateRes.json()) as {
        error?: string;
      };
      expect(typeof missingStateBody.error).toBe("string");

      const invalidEventRes = await postBotVoice(
        makeJsonNextRequest("/api/bot-voice", "POST", {
          gameState: createPlayingGameState(42),
          eventType: "invalid_event",
        }),
      );
      expect(invalidEventRes.status).toBe(400);
      const invalidEventBody = (await invalidEventRes.json()) as {
        error?: string;
      };
      expect(typeof invalidEventBody.error).toBe("string");
    });

    it("uses explicit spokenText during setup and sends calm slow voice_settings to ElevenLabs", async () => {
      process.env.ELEVENLABS_API_KEY = "test-key";
      const sampleAudio = new Uint8Array([0x49, 0x44, 0x33, 0x05]);

      const fetchMock = vi.fn<typeof globalThis.fetch>(async () => {
        return new Response(sampleAudio, {
          status: 200,
          headers: { "Content-Type": "audio/mpeg" },
        });
      });
      globalThis.fetch = fetchMock;

      const setupState = createInitialState("quick", makePlayers(), { seed: 42 });
      const customLine =
        "Bienvenido a la isla de Katan. Coloca tu primer poblado para empezar.";

      const res = await postBotVoice(
        makeJsonNextRequest("/api/bot-voice", "POST", {
          gameState: setupState,
          eventType: "turn",
          botPlayerId: "bot1",
          spokenText: customLine,
        }),
      );

      expect(res.status).toBe(200);
      const body = (await res.json()) as BotVoiceResponse;
      expect(body.transcript).toBe(customLine);
      expect(body.botAction).toBeNull();
      expect(body.fallbackUsed).toBe(false);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [calledUrl, calledInit] = fetchMock.mock.calls[0];
      expect(String(calledUrl)).toBe(
        "https://api.elevenlabs.io/v1/text-to-speech/JBFqnCBsd6RMkjVDRZzb",
      );
      const payload = JSON.parse(String(calledInit?.body)) as {
        text: string;
        voice_settings: Record<string, unknown>;
      };
      expect(payload.text).toBe(customLine);
      expect(payload.voice_settings).toEqual({
        stability: 0.72,
        similarity_boost: 0.75,
        style: 0.08,
        use_speaker_boost: false,
        speed: 0.88,
      });
    });
  });

  describe("GET / POST / PATCH /api/rooms", () => {
    it("creates rooms with proper status ('active' for 1vBot, 'open' for multiplayer), rejects duplicates (409) and invalid input (400)", async () => {
      // 1vBot -> active
      const botRoomRes = await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          code: "BOT101",
          hostWallet: "WalletHostA",
          mode: "quick",
          maxPlayers: 1,
          stakeLamports: 0,
          txSignature: "sig-create-bot",
        }),
      );
      expect(botRoomRes.status).toBe(201);
      const botRoomData = (await botRoomRes.json()) as {
        room: { code: string; status: string; max_players: number };
      };
      expect(botRoomData.room.code).toBe("BOT101");
      expect(botRoomData.room.status).toBe("active");
      expect(botRoomData.room.max_players).toBe(1);

      // Multiplayer (maxPlayers >= 2) -> open
      const mpRoomRes = await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          code: "PVP202",
          hostWallet: "WalletHostB",
          mode: "classic",
          maxPlayers: 3,
          stakeLamports: 100_000_000,
          matchPda: "MatchPda202",
          txSignature: "sig-create-mp",
        }),
      );
      expect(mpRoomRes.status).toBe(201);
      const mpRoomData = (await mpRoomRes.json()) as {
        room: { code: string; status: string; stake_lamports: number };
      };
      expect(mpRoomData.room.code).toBe("PVP202");
      expect(mpRoomData.room.status).toBe("open");
      expect(mpRoomData.room.stake_lamports).toBe(100_000_000);

      // Duplicate code -> 409
      const dupRes = await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          code: "PVP202",
          hostWallet: "WalletHostC",
          mode: "quick",
          maxPlayers: 2,
          stakeLamports: 0,
        }),
      );
      expect(dupRes.status).toBe(409);
      expect(((await dupRes.json()) as { error: string }).error).toBeTruthy();

      // Invalid inputs -> 400
      const invalidPayloads: unknown[] = [
        "{bad-json",
        { hostWallet: "", mode: "quick", maxPlayers: 2, stakeLamports: 0 },
        {
          hostWallet: "Wallet1",
          mode: "blitz",
          maxPlayers: 2,
          stakeLamports: 0,
        },
        {
          hostWallet: "Wallet1",
          mode: "quick",
          maxPlayers: 5,
          stakeLamports: 0,
        },
        {
          hostWallet: "Wallet1",
          mode: "quick",
          maxPlayers: 2,
          stakeLamports: -10,
        },
        {
          code: "BAD",
          hostWallet: "Wallet1",
          mode: "quick",
          maxPlayers: 2,
          stakeLamports: 0,
        },
      ];

      for (const invalidBody of invalidPayloads) {
        const res = await postRooms(
          makeJsonNextRequest("/api/rooms", "POST", invalidBody),
        );
        expect(res.status).toBe(400);
        const json = (await res.json()) as { error?: string };
        expect(typeof json.error).toBe("string");
      }
    });

    it("supports GET by code (with ROOM_CREATED event), 404 on unknown code, and GET list with status filter", async () => {
      await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          code: "OPEN01",
          hostWallet: "WalletA",
          mode: "quick",
          maxPlayers: 2,
          stakeLamports: 50_000,
          txSignature: "sig-open01",
        }),
      );
      await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          code: "ACTV01",
          hostWallet: "WalletB",
          mode: "quick",
          maxPlayers: 1,
          stakeLamports: 0,
        }),
      );

      // GET ?code=... (case-insensitive)
      const detailRes = await getRooms(
        makeGetNextRequest("/api/rooms?code=open01"),
      );
      expect(detailRes.status).toBe(200);
      const detail = (await detailRes.json()) as {
        room: { code: string; status: string };
        events: Array<{ event_type: string; tx_signature: string | null }>;
      };
      expect(detail.room.code).toBe("OPEN01");
      expect(detail.events.some((e) => e.event_type === "ROOM_CREATED")).toBe(
        true,
      );
      expect(detail.events[0].tx_signature).toBe("sig-open01");

      // GET unknown code -> 404
      const notFoundRes = await getRooms(
        makeGetNextRequest("/api/rooms?code=ZZZZ99"),
      );
      expect(notFoundRes.status).toBe(404);

      // GET all rooms
      const allRes = await getRooms(makeGetNextRequest("/api/rooms"));
      expect(allRes.status).toBe(200);
      const allBody = (await allRes.json()) as {
        rooms: Array<{ code: string }>;
      };
      expect(allBody.rooms).toHaveLength(2);

      // GET filtered by ?status=open
      const openRes = await getRooms(
        makeGetNextRequest("/api/rooms?status=open"),
      );
      expect(openRes.status).toBe(200);
      const openBody = (await openRes.json()) as {
        rooms: Array<{ code: string; status: string }>;
      };
      expect(openBody.rooms).toHaveLength(1);
      expect(openBody.rooms[0].code).toBe("OPEN01");
      expect(openBody.rooms[0].status).toBe("open");

      // Invalid status filter -> 400
      const badFilterRes = await getRooms(
        makeGetNextRequest("/api/rooms?status=unknown"),
      );
      expect(badFilterRes.status).toBe(400);
    });

    it("handles PATCH join, sync, finish (plus ranked leaderboard), and cancel operations", async () => {
      const sampleState = createPlayingGameState(42);

      // S3: the leaderboard comes from the on-chain escrows, not the request body.
      onChainEscrows.set(
        "PdaGame01",
        finishedEscrow("WalletAlpha", ["WalletAlpha", "WalletBeta"], "WalletBeta", 1_000_000),
      );
      onChainEscrows.set(
        "PdaGame02",
        finishedEscrow("WalletAlpha", ["WalletAlpha", "WalletGamma"], "WalletAlpha", 2_500_000),
      );
      onChainEscrows.set(
        "PdaGame03",
        finishedEscrow("WalletBeta", ["WalletBeta", "WalletGamma"], "WalletBeta", 500_000),
      );
      onChainEscrows.set(
        "PdaGame04",
        finishedEscrow("WalletDelta", ["WalletDelta", "WalletGamma"], "WalletDelta", 4_500_000),
      );

      // Create Room 1 for join -> sync -> finish
      await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          code: "GAME01",
          hostWallet: "WalletAlpha",
          mode: "quick",
          maxPlayers: 2,
          stakeLamports: 1_000_000,
          matchPda: "PdaGame01",
        }),
      );

      // PATCH join
      const joinRes = await patchRooms(
        makeJsonNextRequest("/api/rooms", "PATCH", {
          code: "GAME01",
          operation: "join",
          playerWallet: "WalletBeta",
          txSignature: "sig-join-beta",
          activate: true,
        }),
      );
      expect(joinRes.status).toBe(200);
      const joinData = (await joinRes.json()) as {
        room: { status: string };
      };
      expect(joinData.room.status).toBe("active");

      // PATCH sync
      const syncRes = await patchRooms(
        makeJsonNextRequest("/api/rooms", "PATCH", {
          code: "GAME01",
          operation: "sync",
          stateJson: sampleState,
          actorWallet: "WalletAlpha",
          eventType: "GAME_ACTION",
          action: { type: "ROLL_DICE", playerId: "human1", dice: [3, 3] },
          txSignature: "sig-sync-1",
        }),
      );
      expect(syncRes.status).toBe(200);
      const syncData = (await syncRes.json()) as {
        room: { state_json: GameState | null };
      };
      expect(syncData.room.state_json?.seed).toBe(42);

      // PATCH finish
      const finalHashHex = "a".repeat(64);
      const finishRes = await patchRooms(
        makeJsonNextRequest("/api/rooms", "PATCH", {
          code: "GAME01",
          operation: "finish",
          winnerWallet: "WalletGamma",
          participantWallets: ["WalletAlpha", "WalletBeta"],
          potLamports: 77,
          txSignature: "sig-finish-1",
          finalBoardHash: finalHashHex,
          stateJson: { ...sampleState, phase: "finished", winnerId: "human1" },
        }),
      );
      expect(finishRes.status).toBe(200);
      const finishData = (await finishRes.json()) as {
        room: { status: string };
      };
      expect(finishData.room.status).toBe("finished");

      // Verify events logged on GAME01
      const game01Detail = await getRooms(
        makeGetNextRequest("/api/rooms?code=GAME01"),
      );
      const game01Json = (await game01Detail.json()) as {
        events: Array<{
          event_type: string;
          tx_signature: string | null;
          payload_json: Record<string, unknown>;
        }>;
      };
      const joinedEvent = game01Json.events.find(
        (e) => e.event_type === "PLAYER_JOINED",
      );
      expect(joinedEvent?.tx_signature).toBe("sig-join-beta");

      const syncEvent = game01Json.events.find(
        (e) => e.event_type === "GAME_ACTION",
      );
      expect(syncEvent?.tx_signature).toBe("sig-sync-1");

      const finishEvent = game01Json.events.find(
        (e) => e.event_type === "MATCH_FINISHED",
      );
      expect(finishEvent?.tx_signature).toBe("sig-finish-1");
      expect(finishEvent?.payload_json.finalBoardHash).toBe(finalHashHex);

      // Finish 2 more matches to test leaderboard ranking (wins desc, then total_sol_won_lamports desc)
      // Match 2: WalletAlpha wins with higher pot (5_000_000) -> Alpha: 1 win (5M), Beta: 1 win (2M)
      await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          code: "GAME02",
          hostWallet: "WalletAlpha",
          mode: "quick",
          maxPlayers: 2,
          stakeLamports: 2_500_000,
          matchPda: "PdaGame02",
        }),
      );
      await patchRooms(
        makeJsonNextRequest("/api/rooms", "PATCH", {
          code: "GAME02",
          operation: "finish",
          winnerWallet: "WalletGamma",
          participantWallets: ["WalletAlpha", "WalletGamma"],
          potLamports: 88,
          txSignature: "sig-finish-2",
          finalBoardHash: "b".repeat(64),
        }),
      );

      // Match 3: WalletBeta wins a 2nd match (1_000_000) -> Beta: 2 wins (3M), Alpha: 1 win (5M), Gamma: 0 wins
      await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          code: "GAME03",
          hostWallet: "WalletBeta",
          mode: "quick",
          maxPlayers: 2,
          stakeLamports: 500_000,
          matchPda: "PdaGame03",
        }),
      );
      await patchRooms(
        makeJsonNextRequest("/api/rooms", "PATCH", {
          code: "GAME03",
          operation: "finish",
          winnerWallet: "WalletGamma",
          participantWallets: ["WalletBeta", "WalletGamma"],
          potLamports: 99,
          txSignature: "sig-finish-3",
          finalBoardHash: "c".repeat(64),
        }),
      );

      // Match 4: WalletDelta wins 1 match with 9_000_000 -> Delta (1 win, 9M) ranks above Alpha (1 win, 5M), both below Beta (2 wins)
      await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          code: "GAME04",
          hostWallet: "WalletDelta",
          mode: "quick",
          maxPlayers: 2,
          stakeLamports: 4_500_000,
          matchPda: "PdaGame04",
        }),
      );
      await patchRooms(
        makeJsonNextRequest("/api/rooms", "PATCH", {
          code: "GAME04",
          operation: "finish",
          winnerWallet: "WalletGamma",
          participantWallets: ["WalletDelta", "WalletGamma"],
          potLamports: 111,
          txSignature: "sig-finish-4",
          finalBoardHash: "d".repeat(64),
        }),
      );

      const lbRes = await getRooms(
        makeGetNextRequest("/api/rooms?view=leaderboard"),
      );
      expect(lbRes.status).toBe(200);
      const lbJson = (await lbRes.json()) as {
        leaderboard: Array<{
          wallet_address: string;
          wins: number;
          matches_played: number;
          total_sol_won_lamports: number;
        }>;
      };
      expect(lbJson.leaderboard.map((e) => e.wallet_address)).toEqual([
        "WalletBeta",
        "WalletDelta",
        "WalletAlpha",
        "WalletGamma",
      ]);
      expect(lbJson.leaderboard[0].wins).toBe(2);
      expect(lbJson.leaderboard[0].total_sol_won_lamports).toBe(3_000_000);
      expect(lbJson.leaderboard[1].total_sol_won_lamports).toBe(9_000_000);
      expect(lbJson.leaderboard[2].total_sol_won_lamports).toBe(5_000_000);

      // Create & cancel Room 5
      await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          code: "CANC05",
          hostWallet: "WalletAlpha",
          mode: "quick",
          maxPlayers: 2,
          stakeLamports: 100_000,
        }),
      );
      const cancelRes = await patchRooms(
        makeJsonNextRequest("/api/rooms", "PATCH", {
          code: "CANC05",
          operation: "cancel",
          actorWallet: "WalletAlpha",
          reason: "Host left lobby",
          txSignature: "sig-cancel-5",
        }),
      );
      expect(cancelRes.status).toBe(200);
      const cancelData = (await cancelRes.json()) as {
        room: { status: string };
      };
      expect(cancelData.room.status).toBe("cancelled");

      const cancelDetail = await getRooms(
        makeGetNextRequest("/api/rooms?code=CANC05"),
      );
      const cancelJson = (await cancelDetail.json()) as {
        events: Array<{
          event_type: string;
          tx_signature: string | null;
          payload_json: Record<string, unknown>;
        }>;
      };
      const cancelEvent = cancelJson.events.find(
        (e) => e.event_type === "MATCH_CANCELLED",
      );
      expect(cancelEvent).toBeDefined();
      expect(cancelEvent?.tx_signature).toBe("sig-cancel-5");
      expect(cancelEvent?.payload_json.reason).toBe("Host left lobby");
    });
  });

  describe("PATCH /api/rooms finish uses verified on-chain results (S3)", () => {
    async function createRoom(code: string, body: Record<string, unknown>) {
      const res = await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          code,
          mode: "quick",
          maxPlayers: 2,
          stakeLamports: 1_000_000,
          ...body,
        }),
      );
      expect(res.status).toBe(201);
    }

    function finish(code: string, body: Record<string, unknown> = {}) {
      return patchRooms(
        makeJsonNextRequest("/api/rooms", "PATCH", {
          code,
          operation: "finish",
          winnerWallet: "Mallory",
          participantWallets: ["Mallory"],
          potLamports: 999_000_000_000,
          ...body,
        }),
      );
    }

    async function leaderboard() {
      const res = await getRooms(
        makeGetNextRequest("/api/rooms?view=leaderboard"),
      );
      return ((await res.json()) as {
        leaderboard: Array<{
          wallet_address: string;
          wins: number;
          total_sol_won_lamports: number;
        }>;
      }).leaderboard;
    }

    it("ignores the client winner and pot, recording the escrow's winner instead", async () => {
      onChainEscrows.set("PdaReal", finishedEscrow("Host", ["Host", "Guest"], "Guest", 1_000_000));
      await createRoom("REAL01", { hostWallet: "Host", matchPda: "PdaReal" });

      const res = await finish("REAL01");
      expect(res.status).toBe(200);

      const board = await leaderboard();
      expect(board.find((e) => e.wallet_address === "Mallory")).toBeUndefined();
      const guest = board.find((e) => e.wallet_address === "Guest");
      expect(guest?.wins).toBe(1);
      expect(guest?.total_sol_won_lamports).toBe(2_000_000);
    });

    it("finishes rooms without a match PDA but skips the leaderboard", async () => {
      await createRoom("DEMO01", { hostWallet: "Host" });

      const res = await finish("DEMO01");
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        room: { status: string };
        leaderboardSkipped?: string;
      };
      expect(body.room.status).toBe("finished");
      expect(body.leaderboardSkipped).toBe("no_onchain_match");
      expect(await leaderboard()).toEqual([]);
    });

    it("skips the leaderboard for solo on-chain matches", async () => {
      onChainEscrows.set("PdaSolo", finishedEscrow("Host", ["Host"], "Host", 1_000_000));
      await createRoom("SOLO01", { hostWallet: "Host", matchPda: "PdaSolo", maxPlayers: 1 });

      const res = await finish("SOLO01");
      expect(res.status).toBe(200);
      const body = (await res.json()) as { leaderboardSkipped?: string };
      expect(body.leaderboardSkipped).toBe("solo_match");
      expect(await leaderboard()).toEqual([]);
    });

    it("rejects with 409 when the escrow is not finished, is missing, or has another host", async () => {
      onChainEscrows.set("PdaOpen", { ...finishedEscrow("Host", ["Host", "Guest"], "Guest", 1), status: 1 });
      onChainEscrows.set("PdaOther", finishedEscrow("OtherHost", ["OtherHost", "Guest"], "Guest", 1));
      await createRoom("OPEN01", { hostWallet: "Host", matchPda: "PdaOpen" });
      await createRoom("MISS01", { hostWallet: "Host", matchPda: "PdaMissing" });
      await createRoom("HOST01", { hostWallet: "Host", matchPda: "PdaOther" });

      for (const code of ["OPEN01", "MISS01", "HOST01"]) {
        const res = await finish(code);
        expect(res.status).toBe(409);
        const detail = await getRooms(makeGetNextRequest(`/api/rooms?code=${code}`));
        const json = (await detail.json()) as { room: { status: string } };
        expect(json.room.status).not.toBe("finished");
      }
      expect(await leaderboard()).toEqual([]);
    });

    it("never counts a match PDA twice, even from another room (S6)", async () => {
      onChainEscrows.set("PdaDup", finishedEscrow("Host", ["Host", "Guest"], "Guest", 1_000_000));
      await createRoom("DUP001", { hostWallet: "Host", matchPda: "PdaDup" });
      await createRoom("DUP002", { hostWallet: "Host", matchPda: "PdaDup" });

      expect((await finish("DUP001")).status).toBe(200);
      const second = await finish("DUP002");
      expect(second.status).toBe(200);
      const secondBody = (await second.json()) as { leaderboardSkipped?: string };
      expect(secondBody.leaderboardSkipped).toBe("already_recorded");

      const guest = (await leaderboard()).find((e) => e.wallet_address === "Guest");
      expect(guest?.wins).toBe(1);
    });

    it("blocks the sync replay: closed rooms stay closed and sync cannot finish or re-point rooms (S6)", async () => {
      onChainEscrows.set("PdaReplay", finishedEscrow("Host", ["Host", "Guest"], "Guest", 1_000_000));
      await createRoom("RPLY01", { hostWallet: "Host", matchPda: "PdaReplay" });
      expect((await finish("RPLY01")).status).toBe(200);

      const sync = (body: Record<string, unknown>) =>
        patchRooms(
          makeJsonNextRequest("/api/rooms", "PATCH", {
            code: "RPLY01",
            operation: "sync",
            ...body,
          }),
        );
      expect((await sync({ status: "active" })).status).toBe(409);
      expect((await sync({ matchPda: null })).status).toBe(409);
      expect((await finish("RPLY01")).status).toBe(409);

      await createRoom("RPLY02", { hostWallet: "Host" });
      expect((await patchRooms(
        makeJsonNextRequest("/api/rooms", "PATCH", {
          code: "RPLY02",
          operation: "sync",
          matchPda: null,
        }),
      )).status).toBe(400);
      expect((await patchRooms(
        makeJsonNextRequest("/api/rooms", "PATCH", {
          code: "RPLY02",
          operation: "sync",
          status: "finished",
        }),
      )).status).toBe(400);
      expect((await patchRooms(
        makeJsonNextRequest("/api/rooms", "PATCH", {
          code: "RPLY02",
          operation: "join",
          playerWallet: "Guest",
          matchPda: "PdaReplay",
        }),
      )).status).toBe(400);

      const guest = (await leaderboard()).find((e) => e.wallet_address === "Guest");
      expect(guest?.wins).toBe(1);
    });

    it("counts a match exactly once under concurrent finishes (S6)", async () => {
      onChainEscrows.set("PdaRace", finishedEscrow("Host", ["Host", "Guest"], "Guest", 1_000_000));
      const codes = Array.from({ length: 8 }, (_, i) => `RACE0${i}`);
      for (const code of codes) {
        await createRoom(code, { hostWallet: "Host", matchPda: "PdaRace" });
      }

      // Every request is inside verification before any of them ranks.
      let release!: () => void;
      const barrier = new Promise<void>((resolve) => {
        release = resolve;
      });
      let waiting = 0;
      loadMatchEscrowMock.mockImplementation(async (matchPda: string) => {
        waiting += 1;
        if (waiting === codes.length + 2) release();
        await barrier;
        return { ok: true as const, escrow: onChainEscrows.get(matchPda)! };
      });

      const responses = await Promise.all([
        ...codes.map((code) => finish(code)),
        finish("RACE00"),
        finish("RACE00"),
      ]);
      for (const res of responses) {
        expect([200, 409]).toContain(res.status);
      }

      const guest = (await leaderboard()).find((e) => e.wallet_address === "Guest");
      expect(guest?.wins).toBe(1);
      expect(guest?.total_sol_won_lamports).toBe(2_000_000);
    });

    it("answers 503 with a code when the RPC fails, leaving the room open (S6)", async () => {
      await createRoom("RPC001", { hostWallet: "Host", matchPda: "PdaRpc" });
      loadMatchEscrowMock.mockResolvedValueOnce({ ok: false, reason: "rpc_error" });

      const res = await finish("RPC001");
      expect(res.status).toBe(503);
      const body = (await res.json()) as { code?: string };
      expect(body.code).toBe("rpc_error");

      const detail = await getRooms(makeGetNextRequest("/api/rooms?code=RPC001"));
      const json = (await detail.json()) as { room: { status: string } };
      expect(json.room.status).toBe("open");
    });

    it("lets a closed room code be reused as a fresh room without its old events (S6)", async () => {
      await createRoom("KATAN1", { hostWallet: "Host" });
      expect((await finish("KATAN1")).status).toBe(200);

      const reused = await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          code: "KATAN1",
          hostWallet: "Host",
          mode: "quick",
          maxPlayers: 2,
          stakeLamports: 1,
        }),
      );
      expect(reused.status).toBe(201);

      const detail = await getRooms(makeGetNextRequest("/api/rooms?code=KATAN1"));
      const json = (await detail.json()) as {
        room: { status: string };
        events: Array<{ event_type: string }>;
      };
      expect(json.room.status).toBe("open");
      expect(json.events.map((e) => e.event_type)).toEqual(["ROOM_CREATED"]);

      await createRoom("OPEN99", { hostWallet: "Host" });
      const conflict = await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          code: "OPEN99",
          hostWallet: "Host",
          mode: "quick",
          maxPlayers: 2,
          stakeLamports: 1,
        }),
      );
      expect(conflict.status).toBe(409);
    });
  });

  describe("/api/rooms hardening (S5)", () => {
    it("returns a generic 500 message without internal error details", async () => {
      await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          code: "ERR001",
          hostWallet: "Host",
          mode: "quick",
          maxPlayers: 2,
          stakeLamports: 1,
          matchPda: "PdaErr",
        }),
      );
      vi.spyOn(console, "error").mockImplementation(() => {});
      loadMatchEscrowMock.mockRejectedValueOnce(
        new Error("postgres password=hunter2 at db.internal:5432"),
      );

      const res = await patchRooms(
        makeJsonNextRequest("/api/rooms", "PATCH", {
          code: "ERR001",
          operation: "finish",
          winnerWallet: "Host",
        }),
      );
      expect(res.status).toBe(500);
      const body = (await res.json()) as { error: string };
      expect(body.error).not.toContain("hunter2");
      expect(body.error).not.toContain("db.internal");
    });

    it("rejects request bodies over 512 KB and oversized sync fields (S8)", async () => {
      const big = await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          hostWallet: "Host",
          mode: "quick",
          maxPlayers: 2,
          stakeLamports: 1,
          padding: "x".repeat(600 * 1024),
        }),
      );
      expect(big.status).toBe(413);

      await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          code: "CAPS01",
          hostWallet: "Host",
          mode: "quick",
          maxPlayers: 2,
          stakeLamports: 1,
        }),
      );
      const sync = (body: Record<string, unknown>) =>
        patchRooms(
          makeJsonNextRequest("/api/rooms", "PATCH", {
            code: "CAPS01",
            operation: "sync",
            actorWallet: "Host",
            ...body,
          }),
        );
      expect((await sync({ eventType: "X", payload: { blob: "y".repeat(20 * 1024) } })).status).toBe(400);
      expect((await sync({ action: { blob: "y".repeat(20 * 1024) } })).status).toBe(400);
      expect((await sync({ eventType: "E".repeat(65) })).status).toBe(400);
      expect((await sync({ actorWallet: "W".repeat(65), eventType: "X" })).status).toBe(400);
      expect((await sync({ eventType: "GAME_ACTION", action: { type: "ROLL_DICE" } })).status).toBe(200);

      const longHost = await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          hostWallet: "H".repeat(65),
          mode: "quick",
          maxPlayers: 2,
          stakeLamports: 1,
        }),
      );
      expect(longHost.status).toBe(400);
    });

    it("rejects stateJson larger than 256 KB with 413", async () => {
      const res = await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          code: "BIG001",
          hostWallet: "Host",
          mode: "quick",
          maxPlayers: 2,
          stakeLamports: 1,
          stateJson: { blob: "x".repeat(300 * 1024) },
        }),
      );
      expect(res.status).toBe(413);
    });

    it("omits state_json from room listings but keeps it for single-room reads", async () => {
      await postRooms(
        makeJsonNextRequest("/api/rooms", "POST", {
          code: "LIST01",
          hostWallet: "Host",
          mode: "quick",
          maxPlayers: 2,
          stakeLamports: 1,
          stateJson: createPlayingGameState(42),
        }),
      );

      const listRes = await getRooms(makeGetNextRequest("/api/rooms"));
      const list = (await listRes.json()) as { rooms: Array<Record<string, unknown>> };
      expect(list.rooms).toHaveLength(1);
      expect("state_json" in list.rooms[0]).toBe(false);

      const oneRes = await getRooms(makeGetNextRequest("/api/rooms?code=LIST01"));
      const one = (await oneRes.json()) as { room: { state_json: GameState | null } };
      expect(one.room.state_json?.seed).toBe(42);
    });
  });

  describe("Supabase Realtime channel (subscribeToRoom & getRoomChannelName)", () => {
    it("formats canonical room channel name via getRoomChannelName", () => {
      expect(getRoomChannelName("abc123")).toBe("room:ABC123");
      expect(getRoomChannelName("  xy9z12 ")).toBe("room:XY9Z12");
    });

    it("subscribes, validates broadcast envelopes, broadcasts actions, and unsubscribes", async () => {
      type BroadcastHandler = (msg: unknown) => void;
      let capturedBroadcastCb: BroadcastHandler | null = null;

      const mockChannel = {
        on: vi.fn(
          (
            type: string,
            filter: { event?: string },
            cb: BroadcastHandler,
          ) => {
            if (type === "broadcast" && filter.event === "game_action") {
              capturedBroadcastCb = cb;
            }
            return mockChannel;
          },
        ),
        subscribe: vi.fn((statusCb?: (status: string) => void) => {
          statusCb?.("SUBSCRIBED");
          return mockChannel;
        }),
        send: vi.fn(async () => "ok"),
        unsubscribe: vi.fn(async () => "ok"),
      };

      const mockClient = {
        channel: vi.fn(() => mockChannel),
        removeChannel: vi.fn(async () => "ok"),
      } as unknown as SupabaseClient;

      const onGameAction = vi.fn<(event: RealtimeGameEvent) => void>();
      const onStatusChange = vi.fn<(status: string) => void>();

      const subscription = subscribeToRoom(
        "abc123",
        { onGameAction, onStatusChange },
        mockClient,
      );

      expect(subscription.channelName).toBe("room:ABC123");
      expect(
        (mockClient.channel as unknown as ReturnType<typeof vi.fn>),
      ).toHaveBeenCalledWith("room:ABC123");
      expect(mockChannel.on).toHaveBeenCalledWith(
        "broadcast",
        { event: "game_action" },
        expect.any(Function),
      );
      expect(onStatusChange).toHaveBeenCalledWith("SUBSCRIBED");
      expect(capturedBroadcastCb).not.toBeNull();

      // Valid broadcast envelope forwarded to onGameAction
      const validEvent: RealtimeGameEvent = {
        type: "GAME_ACTION",
        actorWallet: "WalletPlayer1",
        action: { type: "ROLL_DICE", playerId: "human1", dice: [4, 2] },
        txSignature: "sig-rt-1",
      };
      capturedBroadcastCb!({
        type: "broadcast",
        event: "game_action",
        payload: validEvent,
      });
      expect(onGameAction).toHaveBeenCalledTimes(1);
      expect(onGameAction).toHaveBeenCalledWith(validEvent);

      // Invalid payloads are safely ignored without throwing
      const invalidPayloads: unknown[] = [
        null,
        undefined,
        "bad",
        {},
        { payload: { type: "OTHER_EVENT", actorWallet: "W", action: {} } },
        {
          payload: {
            type: "GAME_ACTION",
            actorWallet: "",
            action: { type: "END_TURN", playerId: "human1" },
          },
        },
        {
          payload: {
            type: "GAME_ACTION",
            actorWallet: "Wallet1",
            action: { type: "END_TURN", playerId: "" },
          },
        },
        {
          payload: {
            type: "GAME_ACTION",
            actorWallet: "Wallet1",
            action: { type: "END_TURN", playerId: "human1" },
            txSignature: 12345,
          },
        },
      ];
      for (const badMsg of invalidPayloads) {
        expect(() => capturedBroadcastCb!(badMsg)).not.toThrow();
      }
      expect(onGameAction).toHaveBeenCalledTimes(1);

      // broadcastAction calls channel.send
      await subscription.broadcastAction(validEvent);
      expect(mockChannel.send).toHaveBeenCalledTimes(1);
      expect(mockChannel.send).toHaveBeenCalledWith({
        type: "broadcast",
        event: "game_action",
        payload: {
          ...validEvent,
          sentAt: expect.any(String),
        },
      });

      // unsubscribe calls channel.unsubscribe
      await subscription.unsubscribe();
      expect(mockChannel.unsubscribe).toHaveBeenCalledTimes(1);
    });

    it("falls back to safe async no-ops when Supabase client is null", async () => {
      const onGameAction = vi.fn();
      const onStatusChange = vi.fn();

      const subscription = subscribeToRoom(
        "abc123",
        { onGameAction, onStatusChange },
        null,
      );

      expect(subscription.channelName).toBe("room:ABC123");
      await expect(
        subscription.broadcastAction({
          type: "GAME_ACTION",
          actorWallet: "Wallet1",
          action: { type: "END_TURN", playerId: "human1" },
        }),
      ).resolves.toBeUndefined();
      await expect(subscription.unsubscribe()).resolves.toBeUndefined();
      expect(onGameAction).not.toHaveBeenCalled();
      expect(onStatusChange).not.toHaveBeenCalled();
    });
  });
});
