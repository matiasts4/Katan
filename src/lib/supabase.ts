import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { GameMode, GameState, RealtimeGameEvent } from "@/game/types";

export type RoomStatus = "open" | "active" | "finished" | "cancelled";

export const ROOM_STATUSES: readonly RoomStatus[] = [
  "open",
  "active",
  "finished",
  "cancelled",
] as const;

export const ROOM_CHANNEL_PREFIX = "room:";
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export interface RoomRecord {
  code: string;
  match_pda: string | null;
  host_wallet: string;
  mode: GameMode;
  max_players: number;
  stake_lamports: number;
  status: RoomStatus;
  state_json: GameState | null;
  created_at?: string;
  updated_at: string;
}

export interface MatchEventRecord {
  id: number | string;
  room_code: string;
  actor_wallet: string;
  event_type: string;
  payload_json: Record<string, unknown>;
  tx_signature: string | null;
  created_at: string;
}

export interface LeaderboardRecord {
  wallet_address: string;
  wins: number;
  matches_played: number;
  total_sol_won_lamports: number;
  updated_at?: string;
}

export interface RoomSubscription {
  channelName: string;
  broadcastAction: (envelope: RealtimeGameEvent) => Promise<void>;
  unsubscribe: () => Promise<void>;
}

export interface SubscribeToRoomHandlers {
  onGameAction: (event: RealtimeGameEvent) => void;
  onStatusChange?: (status: string) => void;
}

export interface CreateRoomInput {
  code?: string;
  match_pda?: string | null;
  host_wallet: string;
  mode: GameMode;
  max_players: number;
  stake_lamports?: number;
  status?: RoomStatus;
  state_json?: GameState | null;
}

export type UpdateRoomPatch = Partial<
  Pick<RoomRecord, "match_pda" | "status" | "state_json">
>;

export interface AppendMatchEventInput {
  room_code: string;
  actor_wallet: string;
  event_type: string;
  payload_json?: Record<string, unknown>;
  tx_signature?: string | null;
}

export interface RecordMatchResultParams {
  winnerWallet: string;
  participantWallets: string[];
  potLamports: number;
}

export class RoomConflictError extends Error {
  public readonly code = "ROOM_EXISTS";

  constructor(message: string) {
    super(message);
    this.name = "RoomConflictError";
  }
}

interface MemoryRoomStore {
  rooms: Map<string, RoomRecord>;
  events: MatchEventRecord[];
  leaderboard: Map<string, LeaderboardRecord>;
  /** match_pda → room code that ranked it (mirror of `ranked_matches`). */
  rankedMatches: Map<string, string>;
  nextEventId: number;
}

const GLOBAL_STORE_KEY = "__katanMemoryRoomStore";
const CLIENT_CACHE_KEY = "__katanSupabaseClientCache";

function getMemoryStore(): MemoryRoomStore {
  const globalObj = globalThis as Record<string, unknown>;
  const existing = globalObj[GLOBAL_STORE_KEY] as MemoryRoomStore | undefined;
  if (existing) {
    existing.rankedMatches ??= new Map<string, string>();
    return existing;
  }

  const created: MemoryRoomStore = {
    rooms: new Map<string, RoomRecord>(),
    events: [],
    leaderboard: new Map<string, LeaderboardRecord>(),
    rankedMatches: new Map<string, string>(),
    nextEventId: 1,
  };
  globalObj[GLOBAL_STORE_KEY] = created;
  return created;
}

function getClientCache(): Map<string, SupabaseClient> {
  const globalObj = globalThis as Record<string, unknown>;
  const existing = globalObj[CLIENT_CACHE_KEY] as
    | Map<string, SupabaseClient>
    | undefined;
  if (existing) {
    return existing;
  }

  const cache = new Map<string, SupabaseClient>();
  globalObj[CLIENT_CACHE_KEY] = cache;
  return cache;
}

export function resetMemoryRoomStore(): void {
  const store = getMemoryStore();
  store.rooms.clear();
  store.events = [];
  store.leaderboard.clear();
  store.rankedMatches.clear();
  store.nextEventId = 1;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cloneValue<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }
  if (typeof globalThis.structuredClone === "function") {
    return globalThis.structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

export function normalizeRoomCode(code: string): string {
  return code.trim().toUpperCase();
}

export function isRoomStatus(value: unknown): value is RoomStatus {
  return (
    typeof value === "string" &&
    (ROOM_STATUSES as readonly string[]).includes(value)
  );
}

export function getRoomChannelName(code: string): string {
  return `${ROOM_CHANNEL_PREFIX}${normalizeRoomCode(code)}`;
}

export function generateRoomCode(): string {
  const length = 6;
  const alphabetLen = ROOM_CODE_ALPHABET.length;
  const cryptoObj = globalThis.crypto;

  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    const bytes = new Uint8Array(length);
    cryptoObj.getRandomValues(bytes);
    let code = "";
    for (let i = 0; i < length; i += 1) {
      code += ROOM_CODE_ALPHABET[bytes[i] % alphabetLen];
    }
    return code;
  }

  let code = "";
  for (let i = 0; i < length; i += 1) {
    const idx = Math.floor(Math.random() * alphabetLen);
    code += ROOM_CODE_ALPHABET[idx];
  }
  return code;
}

export function isValidRealtimeGameEvent(
  value: unknown,
): value is RealtimeGameEvent {
  if (!isRecord(value)) {
    return false;
  }
  if (value.type !== "GAME_ACTION") {
    return false;
  }
  if (
    typeof value.actorWallet !== "string" ||
    value.actorWallet.trim().length === 0
  ) {
    return false;
  }
  if (!isRecord(value.action)) {
    return false;
  }
  if (
    typeof value.action.type !== "string" ||
    value.action.type.trim().length === 0
  ) {
    return false;
  }
  if (
    typeof value.action.playerId !== "string" ||
    value.action.playerId.trim().length === 0
  ) {
    return false;
  }
  if (value.txSignature !== undefined && typeof value.txSignature !== "string") {
    return false;
  }
  if (value.sentAt !== undefined && typeof value.sentAt !== "string") {
    return false;
  }
  return true;
}

function getEnvTrimmed(value: string | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function getSupabaseClient(): SupabaseClient | null {
  // Static property reads allow Next.js client bundling to inline NEXT_PUBLIC_* vars.
  const url = getEnvTrimmed(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const anonKey = getEnvTrimmed(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  if (!url || !anonKey) {
    return null;
  }

  const cacheKey = `anon\0${url}\0${anonKey}`;
  const cache = getClientCache();
  const cached = cache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const client = createClient(url, anonKey);
  cache.set(cacheKey, client);
  return client;
}

let missingServiceKeyWarned = false;

/** Test hook: lets the missing-service-key warning fire again. */
export function resetSupabaseConfigWarning(): void {
  missingServiceKeyWarned = false;
}

export function getSupabaseAdminClient(): SupabaseClient | null {
  const url = getEnvTrimmed(process.env.NEXT_PUBLIC_SUPABASE_URL);
  // Server writes require the service role key. Never fall back to the public
  // anon key: with RLS enabled it cannot write, and it must never need to.
  const key = getEnvTrimmed(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (url && !key && !missingServiceKeyWarned) {
    missingServiceKeyWarned = true;
    console.warn(
      "[katan] NEXT_PUBLIC_SUPABASE_URL is set but SUPABASE_SERVICE_ROLE_KEY is not: " +
        "/api/rooms will use a per-instance in-memory store and nothing is persisted.",
    );
  }
  if (!url || !key) {
    return null;
  }

  const cacheKey = `admin\0${url}\0${key}`;
  const cache = getClientCache();
  const cached = cache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const client = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  cache.set(cacheKey, client);
  return client;
}

export function subscribeToRoom(
  code: string,
  handlers: SubscribeToRoomHandlers,
  clientOverride?: SupabaseClient | null,
): RoomSubscription {
  const channelName = getRoomChannelName(code);
  const client =
    clientOverride !== undefined ? clientOverride : getSupabaseClient();

  if (!client) {
    return {
      channelName,
      broadcastAction: async () => {},
      unsubscribe: async () => {},
    };
  }

  const channel = client.channel(channelName);

  channel.on("broadcast", { event: "game_action" }, (msg: unknown) => {
    const candidate =
      isRecord(msg) && "payload" in msg && msg.payload !== undefined
        ? msg.payload
        : msg;

    if (isValidRealtimeGameEvent(candidate)) {
      handlers.onGameAction(candidate);
    }
  });

  channel.subscribe((status) => {
    handlers.onStatusChange?.(status);
  });

  return {
    channelName,
    broadcastAction: async (envelope: RealtimeGameEvent): Promise<void> => {
      const payload: RealtimeGameEvent = {
        ...envelope,
        sentAt: envelope.sentAt ?? new Date().toISOString(),
      };
      await channel.send({
        type: "broadcast",
        event: "game_action",
        payload,
      });
    },
    unsubscribe: async (): Promise<void> => {
      await channel.unsubscribe();
      if (typeof client.removeChannel === "function") {
        await client.removeChannel(channel);
      }
    },
  };
}

function normalizeRoomRow(row: Record<string, unknown>): RoomRecord {
  const mode: GameMode = row.mode === "classic" ? "classic" : "quick";
  const status: RoomStatus = isRoomStatus(row.status) ? row.status : "open";
  const stateJson = isRecord(row.state_json)
    ? cloneValue(row.state_json as unknown as GameState)
    : null;

  return {
    code: normalizeRoomCode(String(row.code ?? "")),
    match_pda: typeof row.match_pda === "string" ? row.match_pda : null,
    host_wallet: String(row.host_wallet ?? ""),
    mode,
    max_players: toFiniteNumber(row.max_players, 1),
    stake_lamports: toFiniteNumber(row.stake_lamports, 0),
    status,
    state_json: stateJson,
    ...(typeof row.created_at === "string" ? { created_at: row.created_at } : {}),
    updated_at:
      typeof row.updated_at === "string"
        ? row.updated_at
        : new Date().toISOString(),
  };
}

function normalizeMatchEventRow(row: Record<string, unknown>): MatchEventRecord {
  const rawId = row.id;
  const id: number | string =
    typeof rawId === "number" || typeof rawId === "string" ? rawId : 0;

  return {
    id,
    room_code: normalizeRoomCode(String(row.room_code ?? "")),
    actor_wallet: String(row.actor_wallet ?? ""),
    event_type: String(row.event_type ?? ""),
    payload_json: isRecord(row.payload_json)
      ? cloneValue(row.payload_json)
      : {},
    tx_signature:
      typeof row.tx_signature === "string" ? row.tx_signature : null,
    created_at:
      typeof row.created_at === "string"
        ? row.created_at
        : new Date().toISOString(),
  };
}

function normalizeLeaderboardRow(
  row: Record<string, unknown>,
): LeaderboardRecord {
  return {
    wallet_address: String(row.wallet_address ?? ""),
    wins: toFiniteNumber(row.wins, 0),
    matches_played: toFiniteNumber(row.matches_played, 0),
    total_sol_won_lamports: toFiniteNumber(row.total_sol_won_lamports, 0),
  };
}

function sortLeaderboardEntries(
  entries: LeaderboardRecord[],
): LeaderboardRecord[] {
  return [...entries].sort((a, b) => {
    if (b.wins !== a.wins) {
      return b.wins - a.wins;
    }
    if (b.total_sol_won_lamports !== a.total_sol_won_lamports) {
      return b.total_sol_won_lamports - a.total_sol_won_lamports;
    }
    if (b.matches_played !== a.matches_played) {
      return b.matches_played - a.matches_played;
    }
    return a.wallet_address.localeCompare(b.wallet_address);
  });
}

function sanitizeLimit(limit?: number): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return 25;
  }
  return Math.max(1, Math.min(100, Math.floor(limit)));
}

async function allocateUniqueRoomCode(
  admin: SupabaseClient | null,
): Promise<string> {
  const store = getMemoryStore();

  for (let attempt = 0; attempt < 16; attempt += 1) {
    const candidate = generateRoomCode();
    if (!admin) {
      if (!store.rooms.has(candidate)) {
        return candidate;
      }
      continue;
    }

    const { data, error } = await admin
      .from("rooms")
      .select("code")
      .eq("code", candidate)
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to check room code uniqueness: ${error.message}`);
    }
    if (!data) {
      return candidate;
    }
  }

  throw new Error("Unable to allocate a unique room code.");
}

export async function createRoomRecord(
  input: CreateRoomInput,
): Promise<RoomRecord> {
  const admin = getSupabaseAdminClient();
  const requestedCode =
    typeof input.code === "string" && input.code.trim().length > 0
      ? normalizeRoomCode(input.code)
      : null;

  const code = requestedCode ?? (await allocateUniqueRoomCode(admin));
  const status: RoomStatus =
    input.status ?? (input.max_players === 1 ? "active" : "open");
  const stakeLamports = Math.max(0, Math.floor(input.stake_lamports ?? 0));
  const nowIso = new Date().toISOString();

  const record: RoomRecord = {
    code,
    match_pda: input.match_pda ?? null,
    host_wallet: input.host_wallet.trim(),
    mode: input.mode,
    max_players: input.max_players,
    stake_lamports: stakeLamports,
    status,
    state_json: input.state_json ? cloneValue(input.state_json) : null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  if (!admin) {
    const store = getMemoryStore();
    if (store.rooms.has(code)) {
      throw new RoomConflictError(`Room ${code} already exists.`);
    }
    store.rooms.set(code, cloneValue(record));
    return cloneValue(record);
  }

  const { data, error } = await admin
    .from("rooms")
    .insert({
      code: record.code,
      match_pda: record.match_pda,
      host_wallet: record.host_wallet,
      mode: record.mode,
      max_players: record.max_players,
      stake_lamports: record.stake_lamports,
      status: record.status,
      state_json: record.state_json,
      updated_at: record.updated_at,
    })
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      throw new RoomConflictError(`Room ${code} already exists.`);
    }
    throw new Error(`Failed to create room: ${error.message}`);
  }

  return normalizeRoomRow(data as Record<string, unknown>);
}

export async function getRoomByCode(code: string): Promise<RoomRecord | null> {
  const normalizedCode = normalizeRoomCode(code);
  if (!normalizedCode) {
    return null;
  }

  const admin = getSupabaseAdminClient();
  if (!admin) {
    const existing = getMemoryStore().rooms.get(normalizedCode);
    return existing ? cloneValue(existing) : null;
  }

  const { data, error } = await admin
    .from("rooms")
    .select("*")
    .eq("code", normalizedCode)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to fetch room ${normalizedCode}: ${error.message}`);
  }
  if (!data) {
    return null;
  }

  return normalizeRoomRow(data as Record<string, unknown>);
}

export async function listRooms(status?: RoomStatus): Promise<RoomRecord[]> {
  const admin = getSupabaseAdminClient();
  if (!admin) {
    const rooms = Array.from(getMemoryStore().rooms.values())
      .filter((room) => (status ? room.status === status : true))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    return rooms.map((room) => cloneValue(room));
  }

  let query = admin
    .from("rooms")
    .select("*")
    .order("updated_at", { ascending: false });

  if (status) {
    query = query.eq("status", status);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(`Failed to list rooms: ${error.message}`);
  }

  return (data ?? []).map((row) =>
    normalizeRoomRow(row as Record<string, unknown>),
  );
}

export async function updateRoomRecord(
  code: string,
  patch: UpdateRoomPatch,
): Promise<RoomRecord | null> {
  const normalizedCode = normalizeRoomCode(code);
  if (!normalizedCode) {
    return null;
  }

  const nowIso = new Date().toISOString();
  const admin = getSupabaseAdminClient();

  if (!admin) {
    const store = getMemoryStore();
    const existing = store.rooms.get(normalizedCode);
    if (!existing) {
      return null;
    }

    const updated: RoomRecord = {
      ...existing,
      ...(patch.match_pda !== undefined ? { match_pda: patch.match_pda } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.state_json !== undefined
        ? {
            state_json: patch.state_json ? cloneValue(patch.state_json) : null,
          }
        : {}),
      updated_at: nowIso,
    };
    store.rooms.set(normalizedCode, cloneValue(updated));
    return cloneValue(updated);
  }

  const updateFields: Record<string, unknown> = {
    updated_at: nowIso,
  };
  if (patch.match_pda !== undefined) {
    updateFields.match_pda = patch.match_pda;
  }
  if (patch.status !== undefined) {
    updateFields.status = patch.status;
  }
  if (patch.state_json !== undefined) {
    updateFields.state_json = patch.state_json
      ? cloneValue(patch.state_json)
      : null;
  }

  const { data, error } = await admin
    .from("rooms")
    .update(updateFields)
    .eq("code", normalizedCode)
    .select("*")
    .maybeSingle();

  if (error) {
    throw new Error(
      `Failed to update room ${normalizedCode}: ${error.message}`,
    );
  }
  if (!data) {
    return null;
  }

  return normalizeRoomRow(data as Record<string, unknown>);
}

export async function appendMatchEvent(
  input: AppendMatchEventInput,
): Promise<MatchEventRecord> {
  const normalizedCode = normalizeRoomCode(input.room_code);
  const payloadJson = input.payload_json ? cloneValue(input.payload_json) : {};
  const txSignature = input.tx_signature ?? null;
  const nowIso = new Date().toISOString();

  const admin = getSupabaseAdminClient();
  if (!admin) {
    const store = getMemoryStore();
    const record: MatchEventRecord = {
      id: store.nextEventId,
      room_code: normalizedCode,
      actor_wallet: input.actor_wallet.trim(),
      event_type: input.event_type.trim(),
      payload_json: payloadJson,
      tx_signature: txSignature,
      created_at: nowIso,
    };
    store.nextEventId += 1;
    store.events.push(cloneValue(record));
    return cloneValue(record);
  }

  const { data, error } = await admin
    .from("match_events")
    .insert({
      room_code: normalizedCode,
      actor_wallet: input.actor_wallet.trim(),
      event_type: input.event_type.trim(),
      payload_json: payloadJson,
      tx_signature: txSignature,
    })
    .select("*")
    .single();

  if (error) {
    throw new Error(`Failed to append match event: ${error.message}`);
  }

  return normalizeMatchEventRow(data as Record<string, unknown>);
}

export async function listMatchEvents(
  roomCode: string,
): Promise<MatchEventRecord[]> {
  const normalizedCode = normalizeRoomCode(roomCode);
  if (!normalizedCode) {
    return [];
  }

  const admin = getSupabaseAdminClient();
  if (!admin) {
    return getMemoryStore()
      .events.filter((event) => event.room_code === normalizedCode)
      .map((event) => cloneValue(event));
  }

  const { data, error } = await admin
    .from("match_events")
    .select("*")
    .eq("room_code", normalizedCode)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (error) {
    throw new Error(
      `Failed to list events for room ${normalizedCode}: ${error.message}`,
    );
  }

  return (data ?? []).map((row) =>
    normalizeMatchEventRow(row as Record<string, unknown>),
  );
}

export async function getLeaderboard(
  limit?: number,
): Promise<LeaderboardRecord[]> {
  const effectiveLimit = sanitizeLimit(limit);
  const admin = getSupabaseAdminClient();

  if (!admin) {
    const entries = Array.from(getMemoryStore().leaderboard.values()).map(
      (entry) => cloneValue(entry),
    );
    return sortLeaderboardEntries(entries).slice(0, effectiveLimit);
  }

  const { data, error } = await admin
    .from("leaderboard")
    .select("wallet_address, wins, matches_played, total_sol_won_lamports")
    .order("wins", { ascending: false })
    .order("total_sol_won_lamports", { ascending: false })
    .limit(effectiveLimit);

  if (error) {
    throw new Error(`Failed to load leaderboard: ${error.message}`);
  }

  return (data ?? []).map((row) =>
    normalizeLeaderboardRow(row as Record<string, unknown>),
  );
}

export async function recordMatchResult(
  params: RecordMatchResultParams,
): Promise<LeaderboardRecord[]> {
  const winnerWallet = params.winnerWallet.trim();
  if (!winnerWallet) {
    throw new Error("winnerWallet is required to record a match result.");
  }

  const uniqueWallets = new Set<string>();
  for (const wallet of params.participantWallets) {
    const trimmed = wallet.trim();
    if (trimmed.length > 0) {
      uniqueWallets.add(trimmed);
    }
  }
  uniqueWallets.add(winnerWallet);

  const participantList = Array.from(uniqueWallets);
  const safePotLamports = Math.max(
    0,
    Math.floor(
      Number.isFinite(params.potLamports) ? params.potLamports : 0,
    ),
  );
  const nowIso = new Date().toISOString();

  const admin = getSupabaseAdminClient();
  if (!admin) {
    const store = getMemoryStore();
    for (const wallet of participantList) {
      const existing = store.leaderboard.get(wallet);
      const isWinner = wallet === winnerWallet;
      const updated: LeaderboardRecord = {
        wallet_address: wallet,
        wins: (existing?.wins ?? 0) + (isWinner ? 1 : 0),
        matches_played: (existing?.matches_played ?? 0) + 1,
        total_sol_won_lamports:
          (existing?.total_sol_won_lamports ?? 0) +
          (isWinner ? safePotLamports : 0),
      };
      store.leaderboard.set(wallet, updated);
    }
    return getLeaderboard();
  }

  const { data: existingRows, error: fetchError } = await admin
    .from("leaderboard")
    .select("wallet_address, wins, matches_played, total_sol_won_lamports")
    .in("wallet_address", participantList);

  if (fetchError) {
    throw new Error(
      `Failed to fetch existing leaderboard rows: ${fetchError.message}`,
    );
  }

  const existingByWallet = new Map<string, LeaderboardRecord>();
  for (const rawRow of existingRows ?? []) {
    const normalized = normalizeLeaderboardRow(
      rawRow as Record<string, unknown>,
    );
    existingByWallet.set(normalized.wallet_address, normalized);
  }

  const upsertPayload = participantList.map((wallet) => {
    const existing = existingByWallet.get(wallet);
    const isWinner = wallet === winnerWallet;
    return {
      wallet_address: wallet,
      wins: (existing?.wins ?? 0) + (isWinner ? 1 : 0),
      matches_played: (existing?.matches_played ?? 0) + 1,
      total_sol_won_lamports:
        (existing?.total_sol_won_lamports ?? 0) +
        (isWinner ? safePotLamports : 0),
      updated_at: nowIso,
    };
  });

  const { error: upsertError } = await admin
    .from("leaderboard")
    .upsert(upsertPayload, { onConflict: "wallet_address" });

  if (upsertError) {
    throw new Error(`Failed to update leaderboard: ${upsertError.message}`);
  }

  return getLeaderboard();
}

export interface RecordRankedMatchParams extends RecordMatchResultParams {
  matchPda: string;
  roomCode: string;
}

export type RankedMatchOutcome =
  | { status: "recorded"; leaderboard: LeaderboardRecord[] }
  | { status: "already_recorded"; roomCode: string };

function applyResultToMemoryLeaderboard(
  store: MemoryRoomStore,
  winnerWallet: string,
  participantWallets: string[],
  potLamports: number,
): void {
  const wallets = new Set(
    [...participantWallets, winnerWallet]
      .map((wallet) => wallet.trim())
      .filter((wallet) => wallet.length > 0),
  );
  for (const wallet of wallets) {
    const existing = store.leaderboard.get(wallet);
    const isWinner = wallet === winnerWallet;
    store.leaderboard.set(wallet, {
      wallet_address: wallet,
      wins: (existing?.wins ?? 0) + (isWinner ? 1 : 0),
      matches_played: (existing?.matches_played ?? 0) + 1,
      total_sol_won_lamports:
        (existing?.total_sol_won_lamports ?? 0) + (isWinner ? potLamports : 0),
    });
  }
}

/**
 * Claims `matchPda` in the ranked-matches ledger and updates the leaderboard
 * in one atomic step, so a settled match can never be counted twice — not by
 * replaying it from another room, nor by concurrent `finish` requests.
 */
export async function recordRankedMatch(
  params: RecordRankedMatchParams,
): Promise<RankedMatchOutcome> {
  const matchPda = params.matchPda.trim();
  const roomCode = normalizeRoomCode(params.roomCode);
  const winnerWallet = params.winnerWallet.trim();
  if (!matchPda || !roomCode || !winnerWallet) {
    throw new Error("matchPda, roomCode and winnerWallet are required.");
  }
  const potLamports = Math.max(
    0,
    Math.floor(Number.isFinite(params.potLamports) ? params.potLamports : 0),
  );

  const admin = getSupabaseAdminClient();
  if (!admin) {
    // Check and claim synchronously: no await between them.
    const store = getMemoryStore();
    const owner = store.rankedMatches.get(matchPda);
    if (owner !== undefined) {
      return { status: "already_recorded", roomCode: owner };
    }
    store.rankedMatches.set(matchPda, roomCode);
    applyResultToMemoryLeaderboard(
      store,
      winnerWallet,
      params.participantWallets,
      potLamports,
    );
    return { status: "recorded", leaderboard: await getLeaderboard() };
  }

  const { data, error } = await admin.rpc("katan_record_ranked_match", {
    p_match_pda: matchPda,
    p_room_code: roomCode,
    p_winner: winnerWallet,
    p_participants: params.participantWallets,
    p_pot: potLamports,
  });
  if (error) {
    throw new Error(`Failed to record ranked match: ${error.message}`);
  }

  const result = (data ?? {}) as { recorded?: boolean; room_code?: string };
  if (!result.recorded) {
    return {
      status: "already_recorded",
      roomCode: normalizeRoomCode(String(result.room_code ?? "")),
    };
  }
  return { status: "recorded", leaderboard: await getLeaderboard() };
}

/**
 * Deletes a finished or cancelled room (and, by cascade, its events) so its
 * code can be reused for a new match. Open or active rooms are never touched.
 */
export async function deleteClosedRoom(code: string): Promise<boolean> {
  const normalizedCode = normalizeRoomCode(code);
  if (!normalizedCode) return false;

  const admin = getSupabaseAdminClient();
  if (!admin) {
    const store = getMemoryStore();
    const room = store.rooms.get(normalizedCode);
    if (!room || (room.status !== "finished" && room.status !== "cancelled")) {
      return false;
    }
    store.rooms.delete(normalizedCode);
    store.events = store.events.filter((e) => e.room_code !== normalizedCode);
    return true;
  }

  const { data, error } = await admin
    .from("rooms")
    .delete()
    .eq("code", normalizedCode)
    .in("status", ["finished", "cancelled"])
    .select("code");
  if (error) {
    throw new Error(`Failed to reset room ${normalizedCode}: ${error.message}`);
  }
  return Array.isArray(data) && data.length > 0;
}
