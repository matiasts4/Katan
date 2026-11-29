import { NextRequest, NextResponse } from "next/server";
import type { GameMode, GameState } from "@/game/types";
import {
  appendMatchEvent,
  createRoomRecord,
  deleteClosedRoom,
  getLeaderboard,
  getRoomByCode,
  isRoomStatus,
  listMatchEvents,
  listRooms,
  normalizeRoomCode,
  recordRankedMatch,
  RoomConflictError,
  updateRoomRecord,
  type LeaderboardRecord,
  type RoomRecord,
  type UpdateRoomPatch,
} from "@/lib/supabase";
import {
  checkFinishedEscrow,
  loadMatchEscrow,
  type MatchEscrowSnapshot,
} from "@/lib/matchVerification";

export const dynamic = "force-dynamic";

type JsonObject = Record<string, unknown>;
type PatchOperation = "join" | "sync" | "finish" | "cancel";

const ROOM_CODE_REGEX = /^[A-Z0-9]{6}$/;

function jsonError(error: string, status: number): NextResponse {
  return NextResponse.json({ error }, { status });
}

/** Error with a machine-readable `code` so clients can decide whether to retry. */
function jsonErrorWithCode(
  error: string,
  status: number,
  code: string,
): NextResponse {
  return NextResponse.json({ error, code }, { status });
}

const MATCH_PDA_IMMUTABLE =
  "matchPda can only be set when the room is created.";

function isPlainObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const MAX_BODY_BYTES = 512 * 1024;
const MAX_EVENT_PAYLOAD_BYTES = 16 * 1024;
const MAX_SHORT_STRING = 64;
/** Wallets and labels that are stored and echoed back; base58 keys are ≤ 44. */
const SHORT_STRING_FIELDS = [
  "hostWallet",
  "playerWallet",
  "actorWallet",
  "winnerWallet",
  "eventType",
  "matchPda",
] as const;

function jsonByteLength(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value ?? null), "utf8");
}

function isGameMode(value: unknown): value is GameMode {
  return value === "quick" || value === "classic";
}

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readOptionalNullableString(
  value: unknown,
  fieldName: string,
):
  | { ok: true; provided: boolean; value: string | null }
  | { ok: false; error: string } {
  if (value === undefined) {
    return { ok: true, provided: false, value: null };
  }
  if (value === null) {
    return { ok: true, provided: true, value: null };
  }
  if (typeof value !== "string") {
    return { ok: false, error: `${fieldName} must be a string or null.` };
  }
  const trimmed = value.trim();
  return {
    ok: true,
    provided: true,
    value: trimmed.length > 0 ? trimmed : null,
  };
}

const MAX_STATE_JSON_BYTES = 256 * 1024;

function readOptionalStateJson(
  value: unknown,
):
  | { ok: true; provided: boolean; value: GameState | null }
  | { ok: false; error: string; status: number } {
  if (value === undefined) {
    return { ok: true, provided: false, value: null };
  }
  if (value === null) {
    return { ok: true, provided: true, value: null };
  }
  if (!isPlainObject(value)) {
    return { ok: false, error: "stateJson must be an object or null.", status: 400 };
  }
  if (Buffer.byteLength(JSON.stringify(value), "utf8") > MAX_STATE_JSON_BYTES) {
    return {
      ok: false,
      error: "stateJson exceeds the 256 KB limit.",
      status: 413,
    };
  }
  return {
    ok: true,
    provided: true,
    value: value as unknown as GameState,
  };
}

async function parseJsonObjectBody(
  request: NextRequest,
): Promise<{ ok: true; body: JsonObject } | { ok: false; response: NextResponse }> {
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) {
    return {
      ok: false,
      response: jsonError("Request body exceeds the 512 KB limit.", 413),
    };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, response: jsonError("Invalid JSON body.", 400) };
  }

  const tooLong = SHORT_STRING_FIELDS.find(
    (field) =>
      typeof (raw as JsonObject | null)?.[field] === "string" &&
      ((raw as JsonObject)[field] as string).length > MAX_SHORT_STRING,
  );
  if (tooLong) {
    return {
      ok: false,
      response: jsonError(`${tooLong} must be at most ${MAX_SHORT_STRING} characters.`, 400),
    };
  }

  if (!isPlainObject(raw)) {
    return {
      ok: false,
      response: jsonError("Request body must be a JSON object.", 400),
    };
  }

  return { ok: true, body: raw };
}

function handleRouteError(error: unknown, fallbackMessage: string): NextResponse {
  if (error instanceof RoomConflictError) {
    return jsonError(error.message, 409);
  }
  // Internal messages (PostgREST, RPC) stay in server logs, never in responses.
  console.error(`[api/rooms] ${fallbackMessage}`, error);
  return jsonError(fallbackMessage, 500);
}

/** Room listings never expose game state (hands and hidden cards). */
function toRoomSummary(room: RoomRecord): Omit<RoomRecord, "state_json"> {
  const { state_json: _omitted, ...summary } = room;
  void _omitted;
  return summary;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const searchParams = request.nextUrl.searchParams;

    if (searchParams.has("code")) {
      const rawCode = searchParams.get("code") ?? "";
      const code = normalizeRoomCode(rawCode);
      if (!code) {
        return jsonError("code query parameter must be non-empty.", 400);
      }

      const room = await getRoomByCode(code);
      if (!room) {
        return jsonError(`Room ${code} not found.`, 404);
      }

      const events = await listMatchEvents(room.code);
      return NextResponse.json({ room, events }, { status: 200 });
    }

    if (searchParams.get("view") === "leaderboard") {
      const rawLimit = searchParams.get("limit");
      let limit: number | undefined;
      if (rawLimit !== null) {
        const parsed = Number(rawLimit);
        if (!Number.isInteger(parsed) || parsed < 1) {
          return jsonError("limit must be a positive integer.", 400);
        }
        limit = parsed;
      }

      const leaderboard = await getLeaderboard(limit);
      return NextResponse.json({ leaderboard }, { status: 200 });
    }

    const rawStatus = searchParams.get("status");
    if (rawStatus !== null) {
      if (!isRoomStatus(rawStatus)) {
        return jsonError(
          "Invalid status filter. Expected one of: open, active, finished, cancelled.",
          400,
        );
      }
      const rooms = await listRooms(rawStatus);
      return NextResponse.json(
        { rooms: rooms.map(toRoomSummary) },
        { status: 200 },
      );
    }

    const rooms = await listRooms();
    return NextResponse.json(
      { rooms: rooms.map(toRoomSummary) },
      { status: 200 },
    );
  } catch (error) {
    return handleRouteError(error, "Failed to load rooms.");
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const parsed = await parseJsonObjectBody(request);
  if (!parsed.ok) {
    return parsed.response;
  }
  const { body } = parsed;

  const hostWallet = readNonEmptyString(body.hostWallet);
  if (!hostWallet) {
    return jsonError("hostWallet must be a non-empty string.", 400);
  }

  if (!isGameMode(body.mode)) {
    return jsonError("mode must be 'quick' or 'classic'.", 400);
  }

  if (
    typeof body.maxPlayers !== "number" ||
    !Number.isInteger(body.maxPlayers) ||
    body.maxPlayers < 1 ||
    body.maxPlayers > 4
  ) {
    return jsonError("maxPlayers must be an integer between 1 and 4.", 400);
  }

  if (
    typeof body.stakeLamports !== "number" ||
    !Number.isFinite(body.stakeLamports) ||
    body.stakeLamports < 0
  ) {
    return jsonError("stakeLamports must be a non-negative number.", 400);
  }

  const matchPdaResult = readOptionalNullableString(body.matchPda, "matchPda");
  if (!matchPdaResult.ok) {
    return jsonError(matchPdaResult.error, 400);
  }

  const txSigResult = readOptionalNullableString(
    body.txSignature,
    "txSignature",
  );
  if (!txSigResult.ok) {
    return jsonError(txSigResult.error, 400);
  }

  const stateResult = readOptionalStateJson(body.stateJson);
  if (!stateResult.ok) {
    return jsonError(stateResult.error, stateResult.status);
  }

  let requestedCode: string | undefined;
  if (body.code !== undefined && body.code !== null) {
    if (typeof body.code !== "string") {
      return jsonError("code must be a 6-character alphanumeric string.", 400);
    }
    const normalized = normalizeRoomCode(body.code);
    if (!ROOM_CODE_REGEX.test(normalized)) {
      return jsonError(
        "code must be 6 uppercase alphanumeric characters.",
        400,
      );
    }
    requestedCode = normalized;
  }

  try {
    if (requestedCode) {
      const existing = await getRoomByCode(requestedCode);
      // A closed room's code can be reused (demo codes like KATAN1); its old
      // events go with it. Rankings live in ranked_matches, not in the room.
      const reusable =
        existing !== null &&
        (existing.status === "finished" || existing.status === "cancelled") &&
        (await deleteClosedRoom(requestedCode));
      if (existing && !reusable) {
        return jsonError(`Room ${requestedCode} already exists.`, 409);
      }
    }

    const room = await createRoomRecord({
      ...(requestedCode ? { code: requestedCode } : {}),
      match_pda: matchPdaResult.value,
      host_wallet: hostWallet,
      mode: body.mode,
      max_players: body.maxPlayers,
      stake_lamports: Math.floor(body.stakeLamports),
      status: body.maxPlayers === 1 ? "active" : "open",
      state_json: stateResult.value,
    });

    await appendMatchEvent({
      room_code: room.code,
      actor_wallet: room.host_wallet,
      event_type: "ROOM_CREATED",
      payload_json: {
        mode: room.mode,
        maxPlayers: room.max_players,
        stakeLamports: room.stake_lamports,
        matchPda: room.match_pda,
      },
      tx_signature: txSigResult.value,
    });

    return NextResponse.json({ room }, { status: 201 });
  } catch (error) {
    return handleRouteError(error, "Failed to create room.");
  }
}

async function handleJoinOperation(
  room: RoomRecord,
  body: JsonObject,
): Promise<NextResponse> {
  const playerWallet = readNonEmptyString(body.playerWallet);
  if (!playerWallet) {
    return jsonError("playerWallet is required for join operation.", 400);
  }

  if (room.status !== "open" && room.status !== "active") {
    return jsonError(
      `Cannot join room ${room.code} with status '${room.status}'.`,
      409,
    );
  }

  if (body.matchPda !== undefined) {
    return jsonError(MATCH_PDA_IMMUTABLE, 400);
  }

  const txSigResult = readOptionalNullableString(
    body.txSignature,
    "txSignature",
  );
  if (!txSigResult.ok) {
    return jsonError(txSigResult.error, 400);
  }

  const stateResult = readOptionalStateJson(body.stateJson);
  if (!stateResult.ok) {
    return jsonError(stateResult.error, stateResult.status);
  }

  if (body.activate !== undefined && typeof body.activate !== "boolean") {
    return jsonError("activate must be a boolean.", 400);
  }

  const nextStatus =
    body.activate === true || stateResult.value !== null
      ? "active"
      : room.status;

  const patch: UpdateRoomPatch = {
    status: nextStatus,
    ...(stateResult.provided ? { state_json: stateResult.value } : {}),
  };

  const updatedRoom = (await updateRoomRecord(room.code, patch)) ?? room;

  await appendMatchEvent({
    room_code: room.code,
    actor_wallet: playerWallet,
    event_type: "PLAYER_JOINED",
    payload_json: {
      playerWallet,
      status: updatedRoom.status,
      matchPda: updatedRoom.match_pda,
    },
    tx_signature: txSigResult.value,
  });

  return NextResponse.json({ room: updatedRoom }, { status: 200 });
}

async function handleSyncOperation(
  room: RoomRecord,
  body: JsonObject,
): Promise<NextResponse> {
  if (room.status === "finished" || room.status === "cancelled") {
    return jsonError(`Room ${room.code} is already '${room.status}'.`, 409);
  }

  if (body.matchPda !== undefined) {
    return jsonError(MATCH_PDA_IMMUTABLE, 400);
  }

  const txSigResult = readOptionalNullableString(
    body.txSignature,
    "txSignature",
  );
  if (!txSigResult.ok) {
    return jsonError(txSigResult.error, 400);
  }

  const stateResult = readOptionalStateJson(body.stateJson);
  if (!stateResult.ok) {
    return jsonError(stateResult.error, stateResult.status);
  }

  if (body.status !== undefined && !isRoomStatus(body.status)) {
    return jsonError(
      "status must be one of: open, active, finished, cancelled.",
      400,
    );
  }
  if (body.status === "finished") {
    return jsonError(
      "sync cannot finish a room; use the finish operation.",
      400,
    );
  }

  if (
    jsonByteLength(body.payload) > MAX_EVENT_PAYLOAD_BYTES ||
    jsonByteLength(body.action) > MAX_EVENT_PAYLOAD_BYTES
  ) {
    return jsonError("payload and action must be at most 16 KB each.", 400);
  }

  const actorWallet = readNonEmptyString(body.actorWallet);
  const customEventType = readNonEmptyString(body.eventType);
  const hasEventToAppend =
    actorWallet !== null && (customEventType !== null || body.action !== undefined);

  if (!stateResult.provided && body.status === undefined && !hasEventToAppend) {
    return jsonError(
      "sync requires stateJson, status, or actorWallet + eventType.",
      400,
    );
  }

  const patch: UpdateRoomPatch = {
    ...(body.status !== undefined && isRoomStatus(body.status)
      ? { status: body.status }
      : {}),
    ...(stateResult.provided ? { state_json: stateResult.value } : {}),
  };

  const updatedRoom = (await updateRoomRecord(room.code, patch)) ?? room;

  if (hasEventToAppend && actorWallet) {
    const eventType = customEventType ?? "GAME_ACTION";
    const payloadJson = isPlainObject(body.payload)
      ? body.payload
      : isPlainObject(body.action)
        ? { action: body.action }
        : {};

    await appendMatchEvent({
      room_code: room.code,
      actor_wallet: actorWallet,
      event_type: eventType,
      payload_json: payloadJson,
      tx_signature: txSigResult.value,
    });
  }

  return NextResponse.json({ room: updatedRoom }, { status: 200 });
}

async function handleFinishOperation(
  room: RoomRecord,
  body: JsonObject,
): Promise<NextResponse> {
  // Only a claim kept in the event log; never trusted for the ranking.
  const claimedWinnerWallet = readNonEmptyString(body.winnerWallet);

  if (room.status === "finished" || room.status === "cancelled") {
    return jsonErrorWithCode(
      `Room ${room.code} is already '${room.status}'.`,
      409,
      "room_closed",
    );
  }

  const txSigResult = readOptionalNullableString(
    body.txSignature,
    "txSignature",
  );
  if (!txSigResult.ok) {
    return jsonError(txSigResult.error, 400);
  }

  const boardHashResult = readOptionalNullableString(
    body.finalBoardHash,
    "finalBoardHash",
  );
  if (!boardHashResult.ok) {
    return jsonError(boardHashResult.error, 400);
  }

  const stateResult = readOptionalStateJson(body.stateJson);
  if (!stateResult.ok) {
    return jsonError(stateResult.error, stateResult.status);
  }

  // The client-supplied winnerWallet, participantWallets and potLamports are
  // never trusted for the leaderboard: results come from the on-chain escrow.
  let verified: MatchEscrowSnapshot | null = null;
  let leaderboardSkipped:
    | "no_onchain_match"
    | "solo_match"
    | "already_recorded"
    | null = null;
  let leaderboard: LeaderboardRecord[] | null = null;

  if (!room.match_pda) {
    leaderboardSkipped = "no_onchain_match";
  } else {
    const loaded = await loadMatchEscrow(room.match_pda);
    if (!loaded.ok) {
      const transient =
        loaded.reason === "rpc_error" ||
        loaded.reason === "program_not_configured";
      return jsonErrorWithCode(
        `Cannot verify the on-chain match for room ${room.code} (${loaded.reason}).`,
        transient ? 503 : 409,
        loaded.reason,
      );
    }
    const check = checkFinishedEscrow(loaded.escrow, room.host_wallet);
    if (!check.ok) {
      return jsonErrorWithCode(
        `On-chain match for room ${room.code} is not a settled match of this host (${check.reason}).`,
        409,
        check.reason,
      );
    }
    if (loaded.escrow.playerCount < 2) {
      leaderboardSkipped = "solo_match";
    } else {
      verified = loaded.escrow;
      // Rank BEFORE closing the room: the ledger claim is atomic, so replays
      // and concurrent requests can never count this escrow twice.
      const outcome = await recordRankedMatch({
        matchPda: room.match_pda,
        roomCode: room.code,
        winnerWallet: verified.winner,
        participantWallets: verified.players,
        potLamports: verified.stakeLamports * verified.playerCount,
      });
      if (outcome.status === "recorded") {
        leaderboard = outcome.leaderboard;
      } else if (outcome.roomCode === room.code) {
        // Retry of this same room after a partial failure: idempotent.
        leaderboard = await getLeaderboard();
      } else {
        leaderboardSkipped = "already_recorded";
      }
    }
  }

  const patch: UpdateRoomPatch = {
    status: "finished",
    ...(stateResult.provided ? { state_json: stateResult.value } : {}),
  };

  const updatedRoom = (await updateRoomRecord(room.code, patch)) ?? room;

  await appendMatchEvent({
    room_code: room.code,
    actor_wallet: verified?.winner ?? room.host_wallet,
    event_type: "MATCH_FINISHED",
    payload_json: {
      claimedWinnerWallet,
      verifiedWinnerWallet: verified?.winner ?? null,
      finalBoardHash: boardHashResult.value,
      leaderboardSkipped,
    },
    tx_signature: txSigResult.value,
  });

  return NextResponse.json(
    {
      room: updatedRoom,
      leaderboard,
      ...(leaderboardSkipped ? { leaderboardSkipped } : {}),
    },
    { status: 200 },
  );
}

async function handleCancelOperation(
  room: RoomRecord,
  body: JsonObject,
): Promise<NextResponse> {
  if (room.status === "finished" || room.status === "cancelled") {
    return jsonError(
      `Room ${room.code} is already '${room.status}'.`,
      409,
    );
  }

  const txSigResult = readOptionalNullableString(
    body.txSignature,
    "txSignature",
  );
  if (!txSigResult.ok) {
    return jsonError(txSigResult.error, 400);
  }

  const reasonResult = readOptionalNullableString(body.reason, "reason");
  if (!reasonResult.ok) {
    return jsonError(reasonResult.error, 400);
  }

  const stateResult = readOptionalStateJson(body.stateJson);
  if (!stateResult.ok) {
    return jsonError(stateResult.error, stateResult.status);
  }

  const actorWallet = readNonEmptyString(body.actorWallet) ?? room.host_wallet;

  const patch: UpdateRoomPatch = {
    status: "cancelled",
    ...(stateResult.provided ? { state_json: stateResult.value } : {}),
  };

  const updatedRoom = (await updateRoomRecord(room.code, patch)) ?? room;

  await appendMatchEvent({
    room_code: room.code,
    actor_wallet: actorWallet,
    event_type: "MATCH_CANCELLED",
    payload_json: {
      reason: reasonResult.value,
    },
    tx_signature: txSigResult.value,
  });

  return NextResponse.json({ room: updatedRoom }, { status: 200 });
}

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  const parsed = await parseJsonObjectBody(request);
  if (!parsed.ok) {
    return parsed.response;
  }
  const { body } = parsed;

  const rawCode = readNonEmptyString(body.code);
  if (!rawCode) {
    return jsonError("code must be a non-empty string.", 400);
  }
  const code = normalizeRoomCode(rawCode);

  const operation = body.operation;
  if (
    operation !== "join" &&
    operation !== "sync" &&
    operation !== "finish" &&
    operation !== "cancel"
  ) {
    return jsonError(
      "operation must be one of: join, sync, finish, cancel.",
      400,
    );
  }

  try {
    const room = await getRoomByCode(code);
    if (!room) {
      return jsonError(`Room ${code} not found.`, 404);
    }

    const handlers: Record<
      PatchOperation,
      (targetRoom: RoomRecord, payload: JsonObject) => Promise<NextResponse>
    > = {
      join: handleJoinOperation,
      sync: handleSyncOperation,
      finish: handleFinishOperation,
      cancel: handleCancelOperation,
    };

    return await handlers[operation](room, body);
  } catch (error) {
    return handleRouteError(error, "Failed to update room.");
  }
}
