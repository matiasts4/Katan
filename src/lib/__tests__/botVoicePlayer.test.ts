import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialState } from "@/game/rules";
import type { GameState, PlayerConfig } from "@/game/types";
import {
  BotVoiceController,
  DEFAULT_BOT_VOICE_VOLUME,
  QUIET_TURN_COOLDOWN_MS,
  selectBotTurnSpeech,
} from "../botVoicePlayer";

function makePlayers(): PlayerConfig[] {
  return [
    { id: "p1", name: "Valeria", color: "#ef4444", isBot: false },
    { id: "bot1", name: "Capt. Valdés", color: "#3b82f6", isBot: true },
  ];
}

function makeState(): GameState {
  return createInitialState("quick", makePlayers(), { seed: 7 });
}

interface MockAudioInstance {
  src: string;
  volume: number;
  playbackRate: number;
  currentTime: number;
  onplay: (() => void) | null;
  onended: (() => void) | null;
  onerror: (() => void) | null;
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
}

describe("botVoicePlayer", () => {
  const originalFetch = globalThis.fetch;
  const originalAudio = globalThis.Audio;
  const createdAudios: MockAudioInstance[] = [];

  beforeEach(() => {
    createdAudios.length = 0;

    class FakeAudio implements MockAudioInstance {
      src: string;
      volume = 1;
      playbackRate = 1;
      currentTime = 0;
      onplay: (() => void) | null = null;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      play = vi.fn(async () => {
        this.onplay?.();
      });
      pause = vi.fn();

      constructor(src: string) {
        this.src = src;
        createdAudios.push(this);
      }
    }

    globalThis.Audio = FakeAudio as unknown as typeof Audio;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    globalThis.Audio = originalAudio;
    vi.restoreAllMocks();
  });

  it("aborts earlier concurrent speak() calls so only the latest audio plays", async () => {
    const controller = new BotVoiceController();
    const state = makeState();

    const resolvers: Array<(res: Response) => void> = [];
    const signals: AbortSignal[] = [];

    globalThis.fetch = vi.fn<typeof globalThis.fetch>((_url, init) => {
      if (init?.signal) {
        signals.push(init.signal);
      }
      return new Promise<Response>((resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const abortErr = new Error("Aborted");
          abortErr.name = "AbortError";
          reject(abortErr);
        });
        resolvers.push(resolve);
      });
    });

    const p1 = controller.speak({
      state,
      eventType: "turn",
      spokenText: "Frase uno",
      enabled: true,
    });
    const p2 = controller.speak({
      state,
      eventType: "turn",
      spokenText: "Frase dos",
      enabled: true,
    });
    const p3 = controller.speak({
      state,
      eventType: "turn",
      spokenText: "Frase tres",
      enabled: true,
    });

    expect(signals).toHaveLength(3);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(true);
    expect(signals[2].aborted).toBe(false);

    resolvers[2](
      new Response(
        JSON.stringify({
          audioBase64: "AQIDBA==",
          transcript: "Frase tres",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await Promise.all([p1, p2, p3]);

    expect(createdAudios).toHaveLength(1);
    expect(createdAudios[0].volume).toBe(DEFAULT_BOT_VOICE_VOLUME);
    expect(createdAudios[0].playbackRate).toBe(0.96);
    expect(createdAudios[0].play).toHaveBeenCalledTimes(1);
  });

  it("pauses active audio cleanly when another phrase or stop() interrupts it", async () => {
    const controller = new BotVoiceController();
    const state = makeState();
    const speakingStates: boolean[] = [];

    globalThis.fetch = vi.fn<typeof globalThis.fetch>(async () => {
      return new Response(
        JSON.stringify({ audioBase64: "AQIDBA==", transcript: "Ok" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    await controller.speak({
      state,
      eventType: "turn",
      spokenText: "Primera voz",
      enabled: true,
      onSpeakingChange: (speaking) => speakingStates.push(speaking),
    });

    expect(createdAudios).toHaveLength(1);
    expect(controller.isSpeaking()).toBe(true);

    await controller.speak({
      state,
      eventType: "robber",
      spokenText: "Segunda voz",
      enabled: true,
    });

    expect(createdAudios).toHaveLength(2);
    expect(createdAudios[0].pause).toHaveBeenCalledTimes(1);
    expect(createdAudios[1].play).toHaveBeenCalledTimes(1);

    controller.stop();
    expect(createdAudios[1].pause).toHaveBeenCalledTimes(1);
    expect(controller.isSpeaking()).toBe(false);
    expect(speakingStates.at(-1)).toBe(false);
  });

  it("clamps volume between 0 and 1 and updates active audio immediately", async () => {
    const controller = new BotVoiceController();
    const state = makeState();

    globalThis.fetch = vi.fn<typeof globalThis.fetch>(async () => {
      return new Response(
        JSON.stringify({ audioBase64: "AQIDBA==", transcript: "Ok" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    await controller.speak({
      state,
      eventType: "turn",
      spokenText: "Probando volumen",
      enabled: true,
    });

    expect(controller.setVolume(1.8)).toBe(1);
    expect(createdAudios[0].volume).toBe(1);

    expect(controller.setVolume(-0.5)).toBe(0);
    expect(createdAudios[0].volume).toBe(0);

    expect(controller.setVolume(0.4)).toBe(0.4);
    expect(createdAudios[0].volume).toBe(0.4);
  });

  it("enforces at most one calm speech plan per bot turn", () => {
    const base = {
      phaseBefore: "playing" as const,
      phaseAfter: "playing" as const,
      turnKey: "3:bot1",
      lastSpokenTurnKey: null as string | null,
      nowMs: 20_000,
      lastSpokenAtMs: 0,
      isCurrentlySpeaking: false,
    };

    // Setup placements remain silent
    expect(
      selectBotTurnSpeech({
        ...base,
        phaseBefore: "setup",
        actionType: "BUILD_SETTLEMENT",
        spanishLine: "Poblado inicial",
      }).shouldSpeak,
    ).toBe(false);

    // Roll dice stays silent so the main build speaks once
    expect(
      selectBotTurnSpeech({
        ...base,
        actionType: "ROLL_DICE",
        spanishLine: "Lanzo los dados",
      }).shouldSpeak,
    ).toBe(false);

    // First main build speaks
    const firstBuild = selectBotTurnSpeech({
      ...base,
      actionType: "BUILD_SETTLEMENT",
      spanishLine: "Levanto un nuevo poblado.",
    });
    expect(firstBuild.shouldSpeak).toBe(true);
    expect(firstBuild.eventType).toBe("turn");
    expect(firstBuild.markTurnSpoken).toBe(true);

    // Second action and END_TURN in the same turn stay silent
    expect(
      selectBotTurnSpeech({
        ...base,
        actionType: "BUILD_ROAD",
        spanishLine: "Extiendo mi camino.",
        lastSpokenTurnKey: "3:bot1",
      }).shouldSpeak,
    ).toBe(false);
    expect(
      selectBotTurnSpeech({
        ...base,
        actionType: "END_TURN",
        spanishLine: "Cedo el turno.",
        lastSpokenTurnKey: "3:bot1",
      }).shouldSpeak,
    ).toBe(false);

    // Quiet END_TURN speaks only when cooldown elapsed and not speaking
    expect(
      selectBotTurnSpeech({
        ...base,
        actionType: "END_TURN",
        lastSpokenAtMs: 20_000 - (QUIET_TURN_COOLDOWN_MS - 1000),
      }).shouldSpeak,
    ).toBe(false);

    const quietEnd = selectBotTurnSpeech({
      ...base,
      actionType: "END_TURN",
      lastSpokenAtMs: 20_000 - QUIET_TURN_COOLDOWN_MS,
    });
    expect(quietEnd.shouldSpeak).toBe(true);
    expect(quietEnd.priority).toBe("low");
    expect(quietEnd.text).toBe("Listo por este turno. Te toca.");

    // Victory always speaks regardless of prior turn speech
    const winPlan = selectBotTurnSpeech({
      ...base,
      phaseAfter: "finished",
      actionType: "BUILD_CITY",
      spanishLine: "¡Victoria!",
      lastSpokenTurnKey: "3:bot1",
    });
    expect(winPlan.shouldSpeak).toBe(true);
    expect(winPlan.eventType).toBe("victory");
    expect(winPlan.priority).toBe("high");
  });
});
