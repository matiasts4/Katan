import { NextRequest, NextResponse } from "next/server";
import {
  evaluateBotAction,
  evaluateTradeOffer,
  generateBotVoiceLine,
} from "@/game/bot";
import {
  type BotVoiceEventType,
  type BotVoiceResponse,
  type GameAction,
  GameRuleError,
  type GameState,
  type TradeEvaluation,
  type TradeProposal,
} from "@/game/types";
import {
  botVoiceRateLimiter,
  capTranscript,
  exceedsGameStateLimits,
  getClientIp,
} from "@/lib/botVoiceGuards";
import {
  normalizeBotVoiceState,
  normalizeBotVoiceTrade,
} from "@/lib/botVoiceState";

export const dynamic = "force-dynamic";

const DEFAULT_ELEVENLABS_VOICE_ID = "JBFqnCBsd6RMkjVDRZzb";
const ELEVENLABS_TIMEOUT_MS = 8000;
const MAX_SPOKEN_TEXT_LENGTH = 280;

type JsonObject = Record<string, unknown>;

function jsonError(error: string, status: number): NextResponse {
  return NextResponse.json({ error }, { status });
}

function isPlainObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidEventType(value: unknown): value is BotVoiceEventType {
  return (
    value === "turn" ||
    value === "trade_proposal" ||
    value === "robber" ||
    value === "victory"
  );
}

function isValidGameState(value: unknown): value is GameState {
  if (!isPlainObject(value)) {
    return false;
  }
  if (!isPlainObject(value.board)) {
    return false;
  }
  if (!Array.isArray(value.players) || value.players.length === 0) {
    return false;
  }
  return true;
}

const MAX_BOT_VOICE_BODY_BYTES = 512 * 1024;

export async function POST(request: NextRequest): Promise<NextResponse> {
  const rate = botVoiceRateLimiter.check(getClientIp(request.headers));
  if (!rate.allowed) {
    const limited = jsonError(
      "Too many voice requests. Try again in a moment.",
      429,
    );
    limited.headers.set("Retry-After", String(rate.retryAfterSeconds));
    return limited;
  }

  const bodyText = await request.text();
  if (Buffer.byteLength(bodyText, "utf8") > MAX_BOT_VOICE_BODY_BYTES) {
    return jsonError("Request body exceeds the 512 KB limit.", 413);
  }

  let rawBody: unknown;
  try {
    rawBody = JSON.parse(bodyText);
  } catch {
    return jsonError("Invalid JSON request body.", 400);
  }

  if (!isPlainObject(rawBody)) {
    return jsonError("Request body must be a JSON object.", 400);
  }

  if (!isValidEventType(rawBody.eventType)) {
    return jsonError(
      "eventType must be one of: 'turn', 'trade_proposal', 'robber', 'victory'.",
      400,
    );
  }

  if (!isValidGameState(rawBody.gameState)) {
    return jsonError(
      "gameState must be a valid object containing board and a non-empty players array.",
      400,
    );
  }

  if (
    exceedsGameStateLimits(
      rawBody.gameState as unknown as {
        players: unknown[];
        board: Record<string, unknown>;
      },
    )
  ) {
    return jsonError(
      "gameState exceeds the supported size (max 4 players and 19 hexes).",
      400,
    );
  }

  if (
    rawBody.botPlayerId !== undefined &&
    rawBody.botPlayerId !== null &&
    typeof rawBody.botPlayerId !== "string"
  ) {
    return jsonError("botPlayerId must be a string when provided.", 400);
  }

  if (
    rawBody.voiceId !== undefined &&
    rawBody.voiceId !== null &&
    typeof rawBody.voiceId !== "string"
  ) {
    return jsonError("voiceId must be a string when provided.", 400);
  }

  // Everything the bot reads can be spoken aloud or drive the road search, so
  // the state is rebuilt from validated parts instead of being trusted.
  const normalized = normalizeBotVoiceState(rawBody.gameState);
  if (!normalized.ok) {
    return jsonError(`Invalid gameState: ${normalized.error}`, 400);
  }
  const gameState: GameState = normalized.state;

  let clientTrade: TradeProposal | undefined;
  if (rawBody.proposedTrade !== undefined && rawBody.proposedTrade !== null) {
    const trade = normalizeBotVoiceTrade(rawBody.proposedTrade, gameState);
    if (!trade.ok) {
      return jsonError(`Invalid proposedTrade: ${trade.error}`, 400);
    }
    clientTrade = trade.trade;
  }

  if (
    rawBody.spokenText !== undefined &&
    rawBody.spokenText !== null &&
    typeof rawBody.spokenText !== "string"
  ) {
    return jsonError("spokenText must be a string when provided.", 400);
  }

  const explicitSpokenText =
    typeof rawBody.spokenText === "string"
      ? rawBody.spokenText.trim().slice(0, MAX_SPOKEN_TEXT_LENGTH)
      : "";
  const eventType = rawBody.eventType;

  const requestedBotId =
    typeof rawBody.botPlayerId === "string" && rawBody.botPlayerId.trim().length > 0
      ? rawBody.botPlayerId.trim()
      : undefined;

  const botPlayerId =
    requestedBotId ??
    gameState.players.find((p) => p.isBot)?.id ??
    gameState.players[gameState.currentPlayerIndex]?.id;

  if (!botPlayerId || !gameState.players.some((p) => p.id === botPlayerId)) {
    return jsonError(
      "Unable to resolve a valid botPlayerId present in gameState.players.",
      400,
    );
  }

  let transcript: string;
  let botAction: GameAction | null = null;
  let tradeEvaluation: TradeEvaluation | undefined;

  if (eventType === "trade_proposal") {
    const proposedTrade = clientTrade ?? gameState.activeTradeOffer ?? undefined;

    if (proposedTrade) {
      tradeEvaluation = evaluateTradeOffer(gameState, botPlayerId, proposedTrade);
      transcript = explicitSpokenText || tradeEvaluation.spanishLine;
      botAction =
        proposedTrade.proposerId !== botPlayerId && gameState.phase !== "finished"
          ? {
              type: tradeEvaluation.accept ? "ACCEPT_TRADE" : "REJECT_TRADE",
              playerId: botPlayerId,
              ...(typeof proposedTrade.id === "string" && proposedTrade.id.length > 0
                ? { tradeId: proposedTrade.id }
                : {}),
            }
          : null;
    } else {
      botAction = null;
      transcript =
        explicitSpokenText ||
        generateBotVoiceLine({
          eventType: "trade_proposal",
          state: gameState,
          botPlayerId,
        });
    }
  } else if (explicitSpokenText) {
    botAction = null;
    transcript = explicitSpokenText;
  } else if (eventType === "victory" || gameState.phase === "finished") {
    botAction = null;
    transcript = generateBotVoiceLine({
      eventType: "victory",
      state: gameState,
      botPlayerId,
    });
  } else {
    try {
      const decision = evaluateBotAction(gameState, botPlayerId);
      botAction = decision.action;
      transcript = decision.spanishLine;
    } catch (error) {
      if (error instanceof GameRuleError) {
        botAction = null;
        transcript = generateBotVoiceLine({
          eventType,
          state: gameState,
          botPlayerId,
        });
      } else {
        throw error;
      }
    }
  }

  transcript = capTranscript(transcript);

  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  // The voice is server-owned: a client-supplied voiceId is accepted for
  // backwards compatibility but ignored, so callers cannot pick private voices.
  const voiceId =
    process.env.ELEVENLABS_VOICE_ID?.trim() || DEFAULT_ELEVENLABS_VOICE_ID;

  let audioBase64: string | null = null;
  let fallbackUsed = true;

  if (apiKey) {
    try {
      const res = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
        {
          method: "POST",
          headers: {
            Accept: "audio/mpeg",
            "Content-Type": "application/json",
            "xi-api-key": apiKey,
          },
          body: JSON.stringify({
            text: transcript,
            model_id: "eleven_multilingual_v2",
            voice_settings: {
              stability: 0.72,
              similarity_boost: 0.75,
              style: 0.08,
              use_speaker_boost: false,
              speed: 0.88,
            },
          }),
          signal: AbortSignal.timeout(ELEVENLABS_TIMEOUT_MS),
        },
      );

      if (res.ok) {
        const arrayBuffer = await res.arrayBuffer();
        audioBase64 = Buffer.from(arrayBuffer).toString("base64");
        fallbackUsed = false;
      }
    } catch {
      audioBase64 = null;
      fallbackUsed = true;
    }
  }

  const payload: BotVoiceResponse = {
    audioBase64,
    mimeType: "audio/mpeg",
    transcript,
    botAction,
    ...(tradeEvaluation ? { tradeEvaluation } : {}),
    fallbackUsed,
  };

  return NextResponse.json(payload, { status: 200 });
}
