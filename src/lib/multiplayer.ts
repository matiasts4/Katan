/**
 * multiplayer.ts — Cableado de las salas de Supabase con la UI (Fase 3).
 *
 * Modelo: HOST-AUTORITARIO.
 *  - El host (quien crea la partida) corre el motor del juego y sincroniza
 *    el estado completo a Supabase (rooms.state_json) tras cada jugada.
 *  - Los jugadores remotos se unen con el código de sala, firman su entrada
 *    al escrow (si hay), ven el tablero en vivo (realtime) y envían sus
 *    jugadas por broadcast del canal de la sala; el host las valida y aplica.
 */

import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import type { GameState, RealtimeGameEvent } from "@/game/types";
import { getSupabaseClient, isValidRealtimeGameEvent } from "@/lib/supabase";

export const ROOM_CODE_PATTERN = /^[A-Z0-9]{6}$/;

let dbChannelSeq = 0;

export interface RoomSyncHandlers {
  onState?: (state: GameState) => void;
  onEvent?: (event: { event_type: string; actor_wallet: string }) => void;
  onStatus?: (status: string) => void;
  onGameAction?: (event: RealtimeGameEvent) => void;
}

interface RoomSyncEntry {
  channel: RealtimeChannel;
  ready: Promise<void>;
  subscribers: Set<RoomSyncHandlers>;
  pendingSends: number;
  teardownTimer: ReturnType<typeof setTimeout> | null;
}

const syncEntries = new Map<string, RoomSyncEntry>();

export function resetSyncEntriesForTest(): void {
  for (const entry of syncEntries.values()) {
    if (entry.teardownTimer) {
      clearTimeout(entry.teardownTimer);
      entry.teardownTimer = null;
    }
    entry.subscribers.clear();
  }
  syncEntries.clear();
  dbChannelSeq = 0;
}

export function normalizeRoomCodeInput(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
}

export function isValidRoomCodeInput(raw: string): boolean {
  return ROOM_CODE_PATTERN.test(raw.trim().toUpperCase());
}

export function isLocalPlayersTurn(params: {
  gameState: GameState | null;
  humanPlayerId: string | null;
  isMultiplayerRoom: boolean;
}): boolean {
  if (!params.gameState) {
    return false;
  }
  const current = params.gameState.players[params.gameState.currentPlayerIndex];
  if (!current || current.isBot) {
    return false;
  }
  if (!params.isMultiplayerRoom) {
    return true;
  }
  return Boolean(params.humanPlayerId && current.id === params.humanPlayerId);
}

function unwrapBroadcastPayload<T>(msg: unknown): T | undefined {
  if (msg && typeof msg === "object" && "payload" in msg) {
    return (msg as { payload?: T }).payload;
  }
  return msg as T | undefined;
}

function acquireSyncEntry(
  client: SupabaseClient,
  normalizedCode: string
): RoomSyncEntry {
  const existing = syncEntries.get(normalizedCode);
  if (existing) {
    if (existing.teardownTimer) {
      clearTimeout(existing.teardownTimer);
      existing.teardownTimer = null;
    }
    return existing;
  }

  // Canal dedicado exclusivamente a Broadcast (nunca adjunta postgres_changes)
  const channel = client.channel(`room-sync:${normalizedCode}`, {
    config: { broadcast: { self: false } },
  });

  const subscribers = new Set<RoomSyncHandlers>();

  channel.on("broadcast", { event: "state_sync" }, (msg: unknown) => {
    const payload = unwrapBroadcastPayload<{
      state_json?: GameState;
      status?: string;
    }>(msg);
    if (!payload) return;
    for (const handlers of subscribers) {
      if (payload.state_json) handlers.onState?.(payload.state_json);
      if (payload.status) handlers.onStatus?.(payload.status);
    }
  });

  channel.on("broadcast", { event: "player_joined" }, (msg: unknown) => {
    const payload = unwrapBroadcastPayload<{
      event_type?: string;
      actor_wallet?: string;
    }>(msg);
    if (!payload?.event_type || !payload?.actor_wallet) return;
    for (const handlers of subscribers) {
      handlers.onEvent?.({
        event_type: payload.event_type,
        actor_wallet: payload.actor_wallet,
      });
    }
  });

  channel.on("broadcast", { event: "game_action" }, (msg: unknown) => {
    const payload = unwrapBroadcastPayload<unknown>(msg);
    if (!isValidRealtimeGameEvent(payload)) return;
    for (const handlers of subscribers) {
      handlers.onGameAction?.(payload);
    }
  });

  const ready = new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, 2000);
    channel.subscribe((status) => {
      if (
        status === "SUBSCRIBED" ||
        status === "CHANNEL_ERROR" ||
        status === "TIMED_OUT" ||
        status === "CLOSED"
      ) {
        finish();
      }
    });
  });

  const entry: RoomSyncEntry = {
    channel,
    ready,
    subscribers,
    pendingSends: 0,
    teardownTimer: null,
  };
  syncEntries.set(normalizedCode, entry);
  return entry;
}

function releaseSyncEntry(
  client: SupabaseClient,
  normalizedCode: string,
  entry: RoomSyncEntry
): void {
  if (entry.subscribers.size > 0 || entry.pendingSends > 0) {
    return;
  }
  if (entry.teardownTimer) {
    return;
  }
  entry.teardownTimer = setTimeout(() => {
    entry.teardownTimer = null;
    if (
      entry.subscribers.size === 0 &&
      entry.pendingSends === 0 &&
      syncEntries.get(normalizedCode) === entry
    ) {
      syncEntries.delete(normalizedCode);
      if (typeof client.removeChannel === "function") {
        void client.removeChannel(entry.channel);
      }
    }
  }, 150);
}

async function broadcastRoomSyncEvent(
  code: string,
  event: "state_sync" | "player_joined" | "game_action",
  payload: Record<string, unknown>
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const normalized = code.trim().toUpperCase();
  if (!normalized) return;

  const entry = acquireSyncEntry(client, normalized);
  entry.pendingSends += 1;
  try {
    await entry.ready;
    await entry.channel.send({ type: "broadcast", event, payload });
  } catch {
    // Realtime broadcast is best-effort alongside REST persistence
  } finally {
    entry.pendingSends -= 1;
    releaseSyncEntry(client, normalized, entry);
  }
}

export async function broadcastGameAction(
  code: string,
  envelope: RealtimeGameEvent
): Promise<void> {
  await broadcastRoomSyncEvent(code, "game_action", {
    ...envelope,
    sentAt: envelope.sentAt ?? new Date().toISOString(),
  });
}

export interface RoomInfo {
  code: string;
  match_pda: string | null;
  host_wallet: string;
  mode: string;
  max_players: number;
  stake_lamports: number;
  status: string;
  state_json: GameState | null;
  created_at?: string;
  updated_at: string;
}

export interface LeaderboardEntry {
  wallet_address: string;
  wins: number;
  matches_played: number;
  total_sol_won_lamports: number;
}

/** Carga el ranking de ganadores desde Supabase (/api/rooms?view=leaderboard). */
export async function fetchLeaderboard(limit = 5): Promise<LeaderboardEntry[]> {
  try {
    const res = await fetch(
      `/api/rooms?view=leaderboard&limit=${encodeURIComponent(String(limit))}`
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { leaderboard?: LeaderboardEntry[] };
    return Array.isArray(data.leaderboard) ? data.leaderboard : [];
  } catch {
    return [];
  }
}

const FINISH_RETRY_DELAYS_MS = [1_500, 3_000, 6_000];
const TRANSIENT_FINISH_CODES = new Set([
  "rpc_error",
  "program_not_configured",
  "not_finished",
  "not_found",
]);

function sendFinish(body: string): Promise<Response> {
  return fetch("/api/rooms", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body,
  });
}

async function isTransientFinishFailure(res: Response): Promise<boolean> {
  if (res.status === 503) return true;
  if (res.status !== 409) return false;
  try {
    // The body of a failed finish is not needed afterwards, so it is safe to consume.
    const data = (await res.json()) as { code?: string };
    return typeof data.code === "string" && TRANSIENT_FINISH_CODES.has(data.code);
  } catch {
    return false;
  }
}

/**
 * Registra el cierre de una partida y actualiza el Leaderboard de Supabase.
 * Si no existe `roomCode` (ej. partida 1vBot sin sala previa), crea primero
 * la sala y luego invoca `operation: "finish"`.
 */
export async function finishRoomMatch(params: {
  roomCode?: string;
  mode: "quick" | "classic";
  maxPlayers: number;
  hostWallet: string;
  winnerWallet: string;
  participantWallets: string[];
  potLamports: number;
  matchPda?: string | null;
  txSignature?: string | null;
  finalBoardHash?: string | null;
  stateJson?: GameState | null;
  /** Waits before each retry of a transient verification failure. */
  retryDelaysMs?: number[];
}): Promise<{
  roomCode: string;
  leaderboard: LeaderboardEntry[];
  /** Set when the server finished the room without ranking it (no verified PvP escrow). */
  leaderboardSkipped?: string;
} | null> {
  try {
    const safePot = Math.max(0, Math.floor(params.potLamports));
    let code =
      typeof params.roomCode === "string" && params.roomCode.trim().length > 0
        ? params.roomCode.trim().toUpperCase()
        : null;

    if (!code) {
      const createRes = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hostWallet: params.hostWallet,
          mode: params.mode,
          maxPlayers: Math.max(1, Math.min(4, params.maxPlayers)),
          stakeLamports: safePot,
          matchPda: params.matchPda ?? null,
          stateJson: params.stateJson ?? null,
        }),
      });
      if (!createRes.ok) return null;
      const created = (await createRes.json()) as { room?: RoomInfo };
      if (!created.room?.code) return null;
      code = created.room.code;
    }

    const finishBody = JSON.stringify({
      operation: "finish",
      code,
      winnerWallet: params.winnerWallet,
      txSignature: params.txSignature ?? null,
      finalBoardHash: params.finalBoardHash ?? null,
      stateJson: params.stateJson ?? null,
    });
    // Right after finish_match the RPC may still report the escrow as active,
    // or rate-limit us: retry those cases instead of losing the result.
    const delays = params.retryDelaysMs ?? FINISH_RETRY_DELAYS_MS;
    let finishRes = await sendFinish(finishBody);
    for (const delay of delays) {
      if (finishRes.ok || !(await isTransientFinishFailure(finishRes))) break;
      await new Promise((resolve) => setTimeout(resolve, delay));
      finishRes = await sendFinish(finishBody);
    }
    if (!finishRes.ok) return null;
    const finished = (await finishRes.json()) as {
      leaderboard?: LeaderboardEntry[] | null;
      leaderboardSkipped?: string | null;
    };
    return {
      roomCode: code,
      leaderboard: Array.isArray(finished.leaderboard)
        ? finished.leaderboard
        : [],
      ...(typeof finished.leaderboardSkipped === "string"
        ? { leaderboardSkipped: finished.leaderboardSkipped }
        : {}),
    };
  } catch {
    return null;
  }
}

/** Crea la sala en Supabase (host). */
export async function createRoom(params: {
  code: string;
  mode: "quick" | "classic";
  maxPlayers: number;
  stakeLamports: number;
  hostWallet: string;
  matchPda?: string | null;
  stateJson?: unknown;
}): Promise<RoomInfo> {
  const res = await fetch("/api/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      operation: "create",
      code: params.code,
      mode: params.mode,
      maxPlayers: params.maxPlayers,
      stakeLamports: params.stakeLamports,
      hostWallet: params.hostWallet,
      matchPda: params.matchPda ?? null,
      stateJson: params.stateJson ?? null,
    }),
  });
  const data = (await res.json()) as { room?: RoomInfo; error?: string };
  if (!res.ok || !data.room) {
    throw new Error(data.error ?? "No se pudo crear la sala.");
  }
  return data.room;
}

/** Lee una sala con sus eventos (para unirse / estado inicial). */
export async function fetchRoom(code: string): Promise<{
  room: RoomInfo;
  events: Array<{ event_type: string; actor_wallet: string }>;
} | null> {
  const res = await fetch(`/api/rooms?code=${encodeURIComponent(code)}`);
  if (!res.ok) return null;
  return (await res.json()) as {
    room: RoomInfo;
    events: Array<{ event_type: string; actor_wallet: string }>;
  };
}

/** Un jugador remoto se une a la sala. */
export async function joinRoom(
  code: string,
  playerWallet: string
): Promise<RoomInfo> {
  const normalizedCode = code.trim().toUpperCase();
  const res = await fetch("/api/rooms", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      operation: "join",
      code: normalizedCode,
      playerWallet,
      hostWallet: (await fetchRoom(normalizedCode))?.room.host_wallet ?? "",
    }),
  });
  const data = (await res.json()) as { room?: RoomInfo; error?: string };
  if (!res.ok || !data.room) {
    throw new Error(data.error ?? "No se pudo unir a la sala.");
  }
  void broadcastRoomSyncEvent(normalizedCode, "player_joined", {
    event_type: "PLAYER_JOINED",
    actor_wallet: playerWallet,
  });
  return data.room;
}

/** El host empuja el estado del juego a Supabase (fire-and-forget con log). */
export async function syncRoomState(
  code: string,
  state: GameState,
  status?: string
): Promise<void> {
  const normalizedCode = code.trim().toUpperCase();
  void broadcastRoomSyncEvent(normalizedCode, "state_sync", {
    state_json: state,
    ...(status ? { status } : {}),
  });
  try {
    const res = await fetch("/api/rooms", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        operation: "sync",
        code: normalizedCode,
        hostWallet: state.players[0]?.walletAddress ?? "",
        stateJson: state,
        ...(status ? { status } : {}),
      }),
    });
    if (!res.ok) {
      console.error("[multiplayer] sync falló:", await res.text());
    }
  } catch (err) {
    console.error("[multiplayer] sync error:", err);
  }
}

export interface RoomStateSubscription {
  unsubscribe: () => void;
}

/**
 * Suscripción en vivo a la sala (jugadores remotos, host y eventos de unión):
 *  - broadcast `room-sync:<CODE>` ref-counted para `state_sync`, `player_joined` y `game_action`
 *  - canal aislado `room-db:<CODE>:<SEQ>` para `postgres_changes` sin colisiones tras `subscribe()`
 * Sin Supabase configurado → suscripción inerte (el juego sigue local).
 */
export function subscribeRoomState(
  code: string,
  handlers: RoomSyncHandlers
): RoomStateSubscription {
  const client = getSupabaseClient();
  if (!client) {
    return { unsubscribe: () => {} };
  }
  const normalized = code.trim().toUpperCase();
  const entry = acquireSyncEntry(client, normalized);
  entry.subscribers.add(handlers);

  const dbChannel = client.channel(`room-db:${normalized}:${++dbChannelSeq}`);

  dbChannel.on(
    "postgres_changes" as never,
    {
      event: "UPDATE",
      schema: "public",
      table: "rooms",
      filter: `code=eq.${normalized}`,
    } as never,
    (payload: { new: RoomInfo }) => {
      const room = payload.new;
      if (room?.status) handlers.onStatus?.(room.status);
      if (room?.state_json) {
        handlers.onState?.(room.state_json);
      } else {
        // anon cannot select state_json, so the change carries metadata only.
        refreshStateFromApi();
      }
    }
  );

  // Broadcast `state_sync` is the primary path; this is a throttled fallback.
  let lastStateFetch = 0;
  function refreshStateFromApi() {
    const now = Date.now();
    if (!handlers.onState || now - lastStateFetch < 2_000) return;
    lastStateFetch = now;
    void fetchRoom(normalized)
      .then((data) => {
        if (data?.room?.state_json) handlers.onState?.(data.room.state_json);
      })
      .catch(() => {});
  }

  dbChannel.on(
    "postgres_changes" as never,
    {
      event: "INSERT",
      schema: "public",
      table: "match_events",
      filter: `room_code=eq.${normalized}`,
    } as never,
    (payload: { new: { event_type: string; actor_wallet: string } }) => {
      if (payload.new) handlers.onEvent?.(payload.new);
    }
  );

  dbChannel.subscribe();

  return {
    unsubscribe: () => {
      entry.subscribers.delete(handlers);
      releaseSyncEntry(client, normalized, entry);
      if (typeof client.removeChannel === "function") {
        void client.removeChannel(dbChannel);
      }
    },
  };
}
