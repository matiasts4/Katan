/**
 * Abuse guards for POST /api/bot-voice (security audit A-02 / A-03).
 *
 * The route is public and every call can spend ElevenLabs credits, and its
 * `gameState` comes from the client, so player names are untrusted text that
 * would otherwise be read aloud verbatim.
 */

export const BOT_VOICE_RATE_LIMIT = 20;
export const BOT_VOICE_RATE_WINDOW_MS = 60_000;
export const MAX_PLAYER_NAME_LENGTH = 24;
export const MAX_TRANSCRIPT_LENGTH = 280;
export const MAX_PLAYERS = 4;
export const MAX_BOARD_HEXES = 19;

const MAX_TRACKED_CLIENTS = 5_000;

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check(key: string, now?: number): RateLimitDecision;
  reset(): void;
}

/**
 * Sliding-window limiter kept in memory. On serverless platforms each
 * instance has its own window, so this bounds abuse per instance rather than
 * globally; a shared store (Upstash, Vercel Firewall) is needed for a hard cap.
 */
export function createRateLimiter(options: {
  limit: number;
  windowMs: number;
}): RateLimiter {
  const hits = new Map<string, number[]>();

  function prune(now: number) {
    for (const [key, times] of hits) {
      if (times.every((t) => now - t >= options.windowMs)) hits.delete(key);
    }
  }

  return {
    check(key: string, now: number = Date.now()): RateLimitDecision {
      if (hits.size > MAX_TRACKED_CLIENTS) prune(now);
      const recent = (hits.get(key) ?? []).filter(
        (t) => now - t < options.windowMs,
      );
      if (recent.length >= options.limit) {
        hits.set(key, recent);
        const retryAfterMs = options.windowMs - (now - recent[0]);
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
        };
      }
      recent.push(now);
      hits.set(key, recent);
      return { allowed: true, retryAfterSeconds: 0 };
    },
    reset() {
      hits.clear();
    },
  };
}

export const botVoiceRateLimiter = createRateLimiter({
  limit: BOT_VOICE_RATE_LIMIT,
  windowMs: BOT_VOICE_RATE_WINDOW_MS,
});

export function getClientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  const realIp = headers.get("x-real-ip")?.trim();
  return realIp || "unknown";
}

export function sanitizePlayerName(name: unknown): string {
  if (typeof name !== "string") return "Jugador";
  const cleaned = name
    .replace(/[^\p{L}\p{N} .,\-_']/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_PLAYER_NAME_LENGTH)
    .trim();
  return cleaned.length > 0 ? cleaned : "Jugador";
}

export function capTranscript(text: string): string {
  return text.length > MAX_TRANSCRIPT_LENGTH
    ? text.slice(0, MAX_TRANSCRIPT_LENGTH)
    : text;
}

/** True when the client game state is larger than any real Katan match. */
export function exceedsGameStateLimits(state: {
  players: unknown[];
  board: Record<string, unknown>;
}): boolean {
  if (state.players.length > MAX_PLAYERS) return true;
  const hexes = state.board.hexes;
  if (hexes && typeof hexes === "object") {
    return Object.keys(hexes).length > MAX_BOARD_HEXES;
  }
  return false;
}
