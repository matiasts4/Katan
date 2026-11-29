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

export const MAX_TRACKED_CLIENTS = 5_000;

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

export const BOT_VOICE_GLOBAL_RATE_LIMIT = 120;
const MAX_CLIENT_KEY_LENGTH = 64;

export interface RateLimiter {
  check(key: string, now?: number): RateLimitDecision;
  reset(): void;
  /** Number of tracked client keys (for tests and diagnostics). */
  size(): number;
}

/**
 * Sliding-window limiter kept in memory: a per-client window plus a global
 * window per instance. The global cap protects ElevenLabs credits even when
 * the client IP is spoofed. On serverless platforms each instance has its own
 * windows; a shared store (Upstash, Vercel Firewall) gives a hard global cap.
 */
export function createRateLimiter(options: {
  limit: number;
  windowMs: number;
  globalLimit?: number;
}): RateLimiter {
  const hits = new Map<string, number[]>();
  let globalHits: number[] = [];

  function deny(oldest: number, now: number): RateLimitDecision {
    const retryAfterMs = options.windowMs - (now - oldest);
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
    };
  }

  return {
    check(rawKey: string, now: number = Date.now()): RateLimitDecision {
      const key = rawKey.slice(0, MAX_CLIENT_KEY_LENGTH);
      globalHits = globalHits.filter((t) => now - t < options.windowMs);
      const recent = (hits.get(key) ?? []).filter(
        (t) => now - t < options.windowMs,
      );

      // Re-insert to keep Map order as least-recently-used first.
      hits.delete(key);
      if (recent.length > 0) hits.set(key, recent);

      if (recent.length >= options.limit) return deny(recent[0], now);
      if (
        options.globalLimit !== undefined &&
        globalHits.length >= options.globalLimit
      ) {
        return deny(globalHits[0], now);
      }

      recent.push(now);
      globalHits.push(now);
      hits.set(key, recent);
      while (hits.size > MAX_TRACKED_CLIENTS) {
        const oldest = hits.keys().next().value as string;
        hits.delete(oldest);
      }
      return { allowed: true, retryAfterSeconds: 0 };
    },
    reset() {
      hits.clear();
      globalHits = [];
    },
    size() {
      return hits.size;
    },
  };
}

export const botVoiceRateLimiter = createRateLimiter({
  limit: BOT_VOICE_RATE_LIMIT,
  windowMs: BOT_VOICE_RATE_WINDOW_MS,
  globalLimit: BOT_VOICE_GLOBAL_RATE_LIMIT,
});

/**
 * Platform-set headers first: `x-vercel-forwarded-for` and `x-real-ip` are
 * written by the edge, while a self-hosted `next start` keeps whatever
 * `x-forwarded-for` the client sent (the global cap still applies then).
 */
export function getClientIp(headers: Headers): string {
  const candidates = [
    headers.get("x-vercel-forwarded-for")?.split(",")[0],
    headers.get("x-real-ip"),
    headers.get("x-forwarded-for")?.split(",")[0],
  ];
  for (const candidate of candidates) {
    const value = candidate?.trim();
    if (value) return value.slice(0, MAX_CLIENT_KEY_LENGTH);
  }
  return "unknown";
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
