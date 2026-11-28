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

import type { GameState } from "@/game/types";
import { getSupabaseClient } from "@/lib/supabase";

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
  const res = await fetch("/api/rooms", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      operation: "join",
      code,
      playerWallet,
      hostWallet: (await fetchRoom(code))?.room.host_wallet ?? "",
    }),
  });
  const data = (await res.json()) as { room?: RoomInfo; error?: string };
  if (!res.ok || !data.room) {
    throw new Error(data.error ?? "No se pudo unir a la sala.");
  }
  return data.room;
}

/** El host empuja el estado del juego a Supabase (fire-and-forget con log). */
export async function syncRoomState(
  code: string,
  state: GameState,
  status?: string
): Promise<void> {
  try {
    const res = await fetch("/api/rooms", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        operation: "sync",
        code,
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
 * Suscripción en vivo a la sala (jugadores remotos):
 *  - cambios de rooms.state_json → nuevo estado del juego
 *  - inserts en match_events → eventos (p. ej. PLAYER_JOINED)
 * Sin Supabase configurado → suscripción inerte (el juego sigue local).
 */
export function subscribeRoomState(
  code: string,
  handlers: {
    onState?: (state: GameState) => void;
    onEvent?: (event: { event_type: string; actor_wallet: string }) => void;
    onStatus?: (status: string) => void;
  }
): RoomStateSubscription {
  const client = getSupabaseClient();
  if (!client) {
    return { unsubscribe: () => {} };
  }
  const channel = client.channel(`room-state-${code}`);

  channel.on(
    "postgres_changes" as never,
    {
      event: "UPDATE",
      schema: "public",
      table: "rooms",
      filter: `code=eq.${code}`,
    } as never,
    (payload: { new: RoomInfo }) => {
      const room = payload.new;
      if (room?.state_json) handlers.onState?.(room.state_json);
      if (room?.status) handlers.onStatus?.(room.status);
    }
  );

  channel.on(
    "postgres_changes" as never,
    {
      event: "INSERT",
      schema: "public",
      table: "match_events",
      filter: `room_code=eq.${code}`,
    } as never,
    (payload: { new: { event_type: string; actor_wallet: string } }) => {
      if (payload.new) handlers.onEvent?.(payload.new);
    }
  );

  channel.subscribe();
  return {
    unsubscribe: () => {
      void client.removeChannel(channel);
    },
  };
}
