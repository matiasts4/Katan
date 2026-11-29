import { describe, expect, it } from "vitest";
import {
  capTranscript,
  createRateLimiter,
  getClientIp,
  sanitizePlayerName,
} from "@/lib/botVoiceGuards";

describe("bot-voice guards (S2)", () => {
  it("allows 20 requests per window per client and rejects the 21st with a retry delay", () => {
    const limiter = createRateLimiter({ limit: 20, windowMs: 60_000 });
    const t0 = 1_000_000;
    for (let i = 0; i < 20; i++) {
      expect(limiter.check("1.2.3.4", t0 + i).allowed).toBe(true);
    }
    const blocked = limiter.check("1.2.3.4", t0 + 20);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(60);

    // Other clients are unaffected, and the window slides.
    expect(limiter.check("5.6.7.8", t0 + 20).allowed).toBe(true);
    expect(limiter.check("1.2.3.4", t0 + 60_001).allowed).toBe(true);
  });

  it("reads the client IP from the first x-forwarded-for hop, then x-real-ip", () => {
    expect(getClientIp(new Headers({ "x-forwarded-for": "9.9.9.9, 10.0.0.1" }))).toBe("9.9.9.9");
    expect(getClientIp(new Headers({ "x-real-ip": "8.8.8.8" }))).toBe("8.8.8.8");
    expect(getClientIp(new Headers())).toBe("unknown");
  });

  it("keeps only safe characters, collapses spaces and truncates names to 24 chars", () => {
    expect(sanitizePlayerName("  Capt.   Valdés-2 ")).toBe("Capt. Valdés-2");
    expect(sanitizePlayerName("<script>alert(1)</script>")).toBe("scriptalert1script");
    expect(sanitizePlayerName("A".repeat(500))).toBe("A".repeat(24));
    expect(sanitizePlayerName("<<>>")).toBe("Jugador");
    expect(sanitizePlayerName(42)).toBe("Jugador");
  });

  it("caps transcripts at 280 characters", () => {
    expect(capTranscript("hola")).toBe("hola");
    expect(capTranscript("x".repeat(1000))).toHaveLength(280);
  });
});
