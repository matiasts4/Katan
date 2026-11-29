import type { BotVoiceEventType, GameAction, GameState } from "@/game/types";

export const DEFAULT_BOT_VOICE_VOLUME = 0.55;
export const QUIET_TURN_COOLDOWN_MS = 8000;

export type BotVoicePriority = "high" | "normal" | "low";

export interface BotTurnSpeechPlan {
  shouldSpeak: boolean;
  eventType: BotVoiceEventType;
  text: string;
  priority: BotVoicePriority;
  markTurnSpoken: boolean;
}

export interface SelectBotTurnSpeechParams {
  actionType: GameAction["type"];
  phaseBefore: GameState["phase"];
  phaseAfter: GameState["phase"];
  spanishLine?: string;
  turnKey: string;
  lastSpokenTurnKey: string | null;
  nowMs: number;
  lastSpokenAtMs: number;
  isCurrentlySpeaking: boolean;
}

const ROBBER_SPEECH_ACTIONS = new Set<GameAction["type"]>([
  "MOVE_ROBBER",
  "STEAL_RESOURCE",
]);

const MAIN_SPEECH_ACTIONS = new Set<GameAction["type"]>([
  "BUILD_CITY",
  "BUILD_SETTLEMENT",
  "BUILD_ROAD",
  "BUY_DEV_CARD",
  "PLAY_DEV_CARD",
  "BANK_TRADE",
  "PROPOSE_TRADE",
  "ACCEPT_TRADE",
  "REJECT_TRADE",
]);

function skippedSpeechPlan(): BotTurnSpeechPlan {
  return {
    shouldSpeak: false,
    eventType: "turn",
    text: "",
    priority: "low",
    markTurnSpoken: false,
  };
}

/**
 * Picks at most one calm, relevant line per bot turn so sequential micro-actions
 * (roll -> build -> end turn) never pile up into overlapping audio.
 */
export function selectBotTurnSpeech(
  params: SelectBotTurnSpeechParams,
): BotTurnSpeechPlan {
  const trimmed = params.spanishLine?.trim() ?? "";

  if (params.phaseAfter === "finished") {
    return {
      shouldSpeak: true,
      eventType: "victory",
      text: trimmed || "Partida finalizada.",
      priority: "high",
      markTurnSpoken: true,
    };
  }

  if (params.phaseBefore === "setup") {
    return skippedSpeechPlan();
  }

  if (ROBBER_SPEECH_ACTIONS.has(params.actionType)) {
    if (params.lastSpokenTurnKey === params.turnKey || !trimmed) {
      return skippedSpeechPlan();
    }
    return {
      shouldSpeak: true,
      eventType: "robber",
      text: trimmed,
      priority: "normal",
      markTurnSpoken: true,
    };
  }

  if (MAIN_SPEECH_ACTIONS.has(params.actionType)) {
    if (params.lastSpokenTurnKey === params.turnKey || !trimmed) {
      return skippedSpeechPlan();
    }
    return {
      shouldSpeak: true,
      eventType: "turn",
      text: trimmed,
      priority: "normal",
      markTurnSpoken: true,
    };
  }

  if (params.actionType === "END_TURN") {
    const cooldownElapsed =
      params.lastSpokenAtMs <= 0 ||
      params.nowMs - params.lastSpokenAtMs >= QUIET_TURN_COOLDOWN_MS;
    if (
      params.lastSpokenTurnKey !== params.turnKey &&
      !params.isCurrentlySpeaking &&
      cooldownElapsed
    ) {
      return {
        shouldSpeak: true,
        eventType: "turn",
        text: "Listo por este turno. Te toca.",
        priority: "low",
        markTurnSpoken: true,
      };
    }
    return skippedSpeechPlan();
  }

  // ROLL_DICE, DISCARD_RESOURCES, CANCEL_TRADE stay silent so the main action owns the turn voice.
  return skippedSpeechPlan();
}

export interface SpeakBotVoiceOptions {
  state: GameState;
  eventType: BotVoiceEventType;
  spokenText: string;
  enabled: boolean;
  priority?: BotVoicePriority;
  onSpeakingChange?: (speaking: boolean) => void;
  onTranscript?: (text: string) => void;
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_BOT_VOICE_VOLUME;
  return Math.min(1, Math.max(0, value));
}

function cancelBrowserSpeech(): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return;
  }
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Browser speech fallback is optional
  }
}

/**
 * Serializes all AI voice requests and audio elements into a single channel
 * with strict request sequencing, AbortController cancellation, and smooth volume control.
 */
export class BotVoiceController {
  private requestSeq = 0;
  private abortController: AbortController | null = null;
  private activeAudio: HTMLAudioElement | null = null;
  private volume = DEFAULT_BOT_VOICE_VOLUME;
  private speaking = false;
  private lastSpokenAt = 0;
  private speakingListener?: (speaking: boolean) => void;

  getVolume(): number {
    return this.volume;
  }

  setVolume(nextVolume: number): number {
    this.volume = clampVolume(nextVolume);
    if (this.activeAudio) {
      this.activeAudio.volume = this.volume;
    }
    return this.volume;
  }

  isSpeaking(): boolean {
    return this.speaking;
  }

  getLastSpokenAt(): number {
    return this.lastSpokenAt;
  }

  private updateSpeaking(next: boolean): void {
    this.speaking = next;
    this.speakingListener?.(next);
  }

  private clearActiveAudio(): void {
    if (!this.activeAudio) return;
    const audio = this.activeAudio;
    this.activeAudio = null;
    audio.onplay = null;
    audio.onended = null;
    audio.onerror = null;
    try {
      audio.pause();
      audio.currentTime = 0;
    } catch {
      // Ignore audio teardown edge errors
    }
  }

  stop(): void {
    this.requestSeq += 1;
    const controller = this.abortController;
    this.abortController = null;
    controller?.abort();
    this.clearActiveAudio();
    cancelBrowserSpeech();
    this.updateSpeaking(false);
  }

  async speak(options: SpeakBotVoiceOptions): Promise<void> {
    if (options.onSpeakingChange) {
      this.speakingListener = options.onSpeakingChange;
    }

    const text = options.spokenText.trim();
    if (!options.enabled || !text) {
      if (!options.enabled) {
        this.stop();
      }
      return;
    }

    const priority = options.priority ?? "normal";
    if (priority === "low" && this.speaking) {
      return;
    }

    // Stop any previous fetch or audio stream so two voices can never overlap.
    this.stop();

    const mySeq = ++this.requestSeq;
    const controller = new AbortController();
    this.abortController = controller;

    try {
      const bot = options.state.players.find((p) => p.isBot);
      const res = await fetch("/api/bot-voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gameState: options.state,
          eventType: options.eventType,
          botPlayerId: bot?.id,
          proposedTrade: options.state.activeTradeOffer ?? undefined,
          spokenText: text,
        }),
        signal: controller.signal,
      });

      if (mySeq !== this.requestSeq || controller.signal.aborted) {
        return;
      }

      if (res.ok) {
        const payload = (await res.json()) as {
          audioBase64?: string | null;
          transcript?: string;
        };

        if (mySeq !== this.requestSeq || controller.signal.aborted) {
          return;
        }

        if (payload.transcript) {
          options.onTranscript?.(payload.transcript);
        }

        if (payload.audioBase64 && typeof Audio !== "undefined") {
          cancelBrowserSpeech();
          const audio = new Audio(`data:audio/mpeg;base64,${payload.audioBase64}`);
          audio.volume = this.volume;
          audio.playbackRate = 0.96;
          this.abortController = null;
          this.activeAudio = audio;

          audio.onplay = () => {
            if (mySeq !== this.requestSeq) return;
            this.lastSpokenAt = Date.now();
            this.updateSpeaking(true);
          };
          audio.onended = () => {
            if (mySeq !== this.requestSeq) return;
            this.activeAudio = null;
            this.updateSpeaking(false);
          };
          audio.onerror = () => {
            if (mySeq !== this.requestSeq) return;
            this.activeAudio = null;
            this.updateSpeaking(false);
          };

          this.lastSpokenAt = Date.now();
          this.updateSpeaking(true);
          await audio.play();
          return;
        }
      }
    } catch (error) {
      if (
        (error instanceof Error && error.name === "AbortError") ||
        controller.signal.aborted ||
        mySeq !== this.requestSeq
      ) {
        return;
      }
    }

    if (mySeq !== this.requestSeq || controller.signal.aborted) {
      return;
    }

    this.abortController = null;
    this.playBrowserFallback(text, mySeq);
  }

  private playBrowserFallback(text: string, expectedSeq: number): void {
    if (
      typeof window === "undefined" ||
      !("speechSynthesis" in window) ||
      typeof SpeechSynthesisUtterance === "undefined"
    ) {
      this.updateSpeaking(false);
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "es-CL";
      utter.rate = 0.88;
      utter.pitch = 0.96;
      utter.volume = this.volume;
      utter.onstart = () => {
        if (expectedSeq !== this.requestSeq) return;
        this.lastSpokenAt = Date.now();
        this.updateSpeaking(true);
      };
      utter.onend = () => {
        if (expectedSeq !== this.requestSeq) return;
        this.updateSpeaking(false);
      };
      utter.onerror = () => {
        if (expectedSeq !== this.requestSeq) return;
        this.updateSpeaking(false);
      };
      this.lastSpokenAt = Date.now();
      window.speechSynthesis.speak(utter);
    } catch {
      this.updateSpeaking(false);
    }
  }
}

export const botVoicePlayer = new BotVoiceController();
