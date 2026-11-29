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

  it("prefers platform-set IP headers over the spoofable x-forwarded-for (S8)", () => {
    expect(
      getClientIp(
        new Headers({
          "x-vercel-forwarded-for": "7.7.7.7",
          "x-real-ip": "8.8.8.8",
          "x-forwarded-for": "9.9.9.9",
        }),
      ),
    ).toBe("7.7.7.7");
    expect(
      getClientIp(new Headers({ "x-real-ip": "8.8.8.8", "x-forwarded-for": "9.9.9.9" })),
    ).toBe("8.8.8.8");
    expect(getClientIp(new Headers({ "x-forwarded-for": "9.9.9.9, 10.0.0.1" }))).toBe("9.9.9.9");
    expect(getClientIp(new Headers())).toBe("unknown");
    expect(getClientIp(new Headers({ "x-forwarded-for": "a".repeat(500) }))).toHaveLength(64);
  });

  it("enforces a global cap per instance even when every request uses a new IP (S8)", () => {
    const limiter = createRateLimiter({ limit: 20, windowMs: 60_000, globalLimit: 120 });
    const t0 = 5_000_000;
    let allowed = 0;
    for (let i = 0; i < 300; i++) {
      if (limiter.check(`spoofed-${i}`, t0 + i).allowed) allowed += 1;
    }
    expect(allowed).toBe(120);
    expect(limiter.check("fresh-client", t0 + 60_500).allowed).toBe(true);
  });

  it("keeps at most 5,000 tracked clients (S8)", () => {
    const limiter = createRateLimiter({ limit: 20, windowMs: 60_000, globalLimit: 1_000_000 });
    for (let i = 0; i < 12_000; i++) limiter.check(`ip-${i}`, 1_000 + i);
    expect(limiter.size()).toBeLessThanOrEqual(5_000);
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
