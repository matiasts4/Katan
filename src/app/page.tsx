"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Award,
  BrickWall,
  Castle,
  Dices,
  ExternalLink,
  Flower2,
  Home,
  Minimize2,
  Mountain,
  Route,
  Shield,
  Sparkles,
  Swords,
  Trees,
  Volume2,
  VolumeX,
  Wheat,
} from "lucide-react";
import { HexBoard } from "@/components/board/HexBoard";
import { MatchLobby } from "@/components/lobby/MatchLobby";
import { TradeModal } from "@/components/modals/TradeModal";
import { VictoryModal } from "@/components/modals/VictoryModal";
import { WalletConnectButton } from "@/components/providers/SolanaWalletProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { evaluateBotAction } from "@/game/bot";
import {
  applyAction,
  canAfford,
  createInitialState,
  getValidPlacements,
} from "@/game/rules";
import {
  ALL_RESOURCES,
  BUILD_COSTS,
  DevCardInstance,
  DevCardType,
  GameMode,
  GameState,
  PlayerConfig,
  Resource,
  ResourceHand,
  cloneHand,
  createEmptyHand,
  totalResources,
} from "@/game/types";
import {
  DEV_CARD_DESCRIPTIONS_ES,
  DEV_CARD_LABELS_ES,
  RESOURCE_LABELS_ES,
} from "@/lib/gameLabels";
import { getExplorerAddressUrl, lamportsToSol } from "@/lib/solana";
import { cn } from "@/lib/utils";

const CARD_FAN_TILTS = [
  "md:-rotate-2",
  "md:-rotate-1",
  "md:rotate-0",
  "md:rotate-1",
  "md:rotate-2",
];

const RESOURCE_CARD_STYLES: Record<
  Resource,
  { bg: string; header: string; border: string; text: string; iconBg: string }
> = {
  wood: {
    bg: "bg-[#E2F1E6]",
    header: "bg-[#236B3B]",
    border: "border-[#83BA95]",
    text: "text-[#194D2B]",
    iconBg: "bg-[#236B3B] text-[#FAF2E1]",
  },
  brick: {
    bg: "bg-[#FAE6DF]",
    header: "bg-[#B6492D]",
    border: "border-[#D8947D]",
    text: "text-[#802F17]",
    iconBg: "bg-[#B6492D] text-[#FAF2E1]",
  },
  wheat: {
    bg: "bg-[#FCF0CD]",
    header: "bg-[#D49B27]",
    border: "border-[#DDB452]",
    text: "text-[#7A510A]",
    iconBg: "bg-[#D49B27] text-[#23150D]",
  },
  sheep: {
    bg: "bg-[#ECF7DF]",
    header: "bg-[#659E31]",
    border: "border-[#A4CA79]",
    text: "text-[#3D6617]",
    iconBg: "bg-[#659E31] text-[#FAF2E1]",
  },
  ore: {
    bg: "bg-[#EAEDF2]",
    header: "bg-[#5D6678]",
    border: "border-[#A9B2C2]",
    text: "text-[#363E4D]",
    iconBg: "bg-[#5D6678] text-[#FAF2E1]",
  },
};

function ResourceIcon({ resource }: { resource: Resource }) {
  switch (resource) {
    case "wood":
      return <Trees className="h-4 w-4" />;
    case "brick":
      return <BrickWall className="h-4 w-4" />;
    case "wheat":
      return <Wheat className="h-4 w-4" />;
    case "sheep":
      return <Flower2 className="h-4 w-4" />;
    case "ore":
      return <Mountain className="h-4 w-4" />;
  }
}

function DevCardIcon({ type }: { type: DevCardType }) {
  switch (type) {
    case "knight":
      return <Swords className="h-3.5 w-3.5 text-[#9A3412]" />;
    case "road_building":
      return <Route className="h-3.5 w-3.5 text-[#1E56B0]" />;
    case "year_of_plenty":
      return <Sparkles className="h-3.5 w-3.5 text-[#A16207]" />;
    case "monopoly":
      return <Shield className="h-3.5 w-3.5 text-[#7C2D12]" />;
    case "victory_point":
      return <Award className="h-3.5 w-3.5 text-[#1C5C36]" />;
  }
}

function speakSpanish(text: string, enabled: boolean) {
  if (
    !enabled ||
    typeof window === "undefined" ||
    !("speechSynthesis" in window)
  ) {
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "es-CL";
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  } catch {
    // Browser speech fallback is optional
  }
}

async function playBotVoiceLine(
  state: GameState,
  eventType: "turn" | "trade_proposal" | "robber" | "victory",
  fallbackText: string,
  enabled: boolean
) {
  if (!enabled) return;
  try {
    const bot = state.players.find((p) => p.isBot);
    const res = await fetch("/api/bot-voice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        gameState: state,
        eventType,
        botPlayerId: bot?.id,
        proposedTrade: state.activeTradeOffer ?? undefined,
      }),
    });
    if (res.ok) {
      const payload = (await res.json()) as {
        audioBase64?: string | null;
      };
      if (payload.audioBase64) {
        const audio = new Audio(`data:audio/mpeg;base64,${payload.audioBase64}`);
        await audio.play();
        return;
      }
    }
  } catch {
    // Fall back to Web Speech API smoothly
  }
  speakSpanish(fallbackText, enabled);
}

export default function HomePage() {
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [matchMeta, setMatchMeta] = useState<{
    matchPda?: string;
    stakeLamports?: number;
  } | null>(null);
  const [buildMode, setBuildMode] = useState<
    "settlement" | "road" | "city" | null
  >(null);
  const [isBoardExpanded, setIsBoardExpanded] = useState(false);
  const [showTradeModal, setShowTradeModal] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [botQuote, setBotQuote] = useState<string>(
    "Listo para negociar trueques cuando empiece la partida."
  );
  const [discardHand, setDiscardHand] = useState<ResourceHand>(createEmptyHand());
  const [pendingDevCardPrompt, setPendingDevCardPrompt] = useState<{
    card: DevCardInstance;
    resA: Resource;
    resB: Resource;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Tactile card animation tracking
  const prevResourcesRef = useRef<ResourceHand | null>(null);
  const prevDevCardIdsRef = useRef<Set<string>>(new Set());
  const burstSeqRef = useRef(0);
  const [resourceBursts, setResourceBursts] = useState<
    Partial<Record<Resource, { delta: number; seq: number }>>
  >({});
  const [newDevCardIds, setNewDevCardIds] = useState<Set<string>>(new Set());

  const currentPlayer = gameState
    ? gameState.players[gameState.currentPlayerIndex]
    : null;
  const humanPlayer = gameState?.players[0] ?? null;

  const isHumanTurn = Boolean(
    gameState && currentPlayer && !currentPlayer.isBot
  );

  const pendingHumanDiscard =
    gameState && humanPlayer
      ? gameState.pendingDiscards[humanPlayer.id] ?? 0
      : 0;

  // Allow Escape key to exit expanded panoramic mode
  useEffect(() => {
    if (!isBoardExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsBoardExpanded(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isBoardExpanded]);

  // Animate resource card gain/spend deltas whenever humanPlayer resources change
  useEffect(() => {
    if (!humanPlayer) {
      prevResourcesRef.current = null;
      return;
    }
    const prev = prevResourcesRef.current;
    const next = humanPlayer.resources;
    prevResourcesRef.current = cloneHand(next);

    if (!prev) return;

    const changed: Partial<Record<Resource, { delta: number; seq: number }>> =
      {};
    let hasChanges = false;

    for (const res of ALL_RESOURCES) {
      const delta = next[res] - prev[res];
      if (delta !== 0) {
        burstSeqRef.current += 1;
        changed[res] = { delta, seq: burstSeqRef.current };
        hasChanges = true;
      }
    }

    if (!hasChanges) return;

    setResourceBursts((curr) => ({ ...curr, ...changed }));
    const timer = setTimeout(() => {
      setResourceBursts((curr) => {
        const updated = { ...curr };
        for (const [res, info] of Object.entries(changed)) {
          if (info && updated[res as Resource]?.seq === info.seq) {
            delete updated[res as Resource];
          }
        }
        return updated;
      });
    }, 1150);

    return () => clearTimeout(timer);
  }, [humanPlayer]);

  // Trigger card-draw flip animation when newly acquired Dev Cards appear
  useEffect(() => {
    if (!humanPlayer) {
      prevDevCardIdsRef.current = new Set();
      return;
    }

    const prevIds = prevDevCardIdsRef.current;
    const addedIds: string[] = [];
    const nextIdSet = new Set<string>();

    for (const card of humanPlayer.devCards) {
      nextIdSet.add(card.id);
      if (!prevIds.has(card.id)) {
        addedIds.push(card.id);
      }
    }
    prevDevCardIdsRef.current = nextIdSet;

    if (addedIds.length === 0) return;

    setNewDevCardIds((curr) => {
      const merged = new Set(curr);
      addedIds.forEach((id) => merged.add(id));
      return merged;
    });

    const timer = setTimeout(() => {
      setNewDevCardIds((curr) => {
        const cleaned = new Set(curr);
        addedIds.forEach((id) => cleaned.delete(id));
        return cleaned;
      });
    }, 700);

    return () => clearTimeout(timer);
  }, [humanPlayer]);

  const interactionMode = useMemo(() => {
    if (!gameState || !currentPlayer) return null;

    if (
      gameState.phase === "playing" &&
      gameState.subPhase === "move_robber" &&
      !currentPlayer.isBot
    ) {
      return "robber" as const;
    }

    if (
      gameState.phase === "playing" &&
      gameState.subPhase === "road_building" &&
      !currentPlayer.isBot
    ) {
      return "road" as const;
    }

    if (gameState.phase === "setup" && !currentPlayer.isBot) {
      return gameState.setupStep?.expecting === "settlement"
        ? ("settlement" as const)
        : ("road" as const);
    }

    if (
      gameState.phase === "playing" &&
      gameState.turnPhase === "main" &&
      gameState.subPhase === "none" &&
      !currentPlayer.isBot
    ) {
      return buildMode;
    }

    return null;
  }, [gameState, currentPlayer, buildMode]);

  const validPlacements = useMemo(() => {
    if (!gameState || !currentPlayer) {
      return { vertices: [], edges: [], cityVertices: [] };
    }
    return getValidPlacements(gameState, currentPlayer.id);
  }, [gameState, currentPlayer]);

  function dispatchSafe(action: Parameters<typeof applyAction>[1]) {
    if (!gameState) return;
    try {
      setActionError(null);
      const next = applyAction(gameState, action);
      setGameState(next);
      return next;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Acción no válida.");
      return undefined;
    }
  }

  // Execute Dev B AI turns smoothly whenever an AI player holds turn or discard obligation
  useEffect(() => {
    if (!gameState || gameState.phase === "finished") return;

    const botDiscardId = Object.keys(gameState.pendingDiscards).find((pid) => {
      const p = gameState.players.find((pl) => pl.id === pid);
      return p?.isBot && (gameState.pendingDiscards[pid] ?? 0) > 0;
    });

    const activePlayer = gameState.players[gameState.currentPlayerIndex];
    const actorBotId =
      botDiscardId ?? (activePlayer?.isBot ? activePlayer.id : null);
    if (!actorBotId) return;

    const delay = gameState.phase === "setup" ? 320 : 620;
    const timer = setTimeout(() => {
      try {
        const decision = evaluateBotAction(gameState, actorBotId);
        const next = applyAction(gameState, decision.action);
        setGameState(next);

        if (decision.spanishLine && gameState.phase !== "setup") {
          setBotQuote(decision.spanishLine);
          const voiceEvent =
            next.phase === "finished"
              ? "victory"
              : decision.action.type === "MOVE_ROBBER" ||
                decision.action.type === "STEAL_RESOURCE"
              ? "robber"
              : "turn";
          void playBotVoiceLine(
            next,
            voiceEvent,
            decision.spanishLine,
            voiceEnabled
          );
        }
      } catch {
        // Fallback: never freeze turn on transient bot edge state
      }
    }, delay);

    return () => clearTimeout(timer);
  }, [gameState, voiceEnabled]);

  function resetMatchUiState() {
    setBuildMode(null);
    setDiscardHand(createEmptyHand());
    setPendingDevCardPrompt(null);
    setActionError(null);
    prevResourcesRef.current = null;
    prevDevCardIdsRef.current = new Set();
    setResourceBursts({});
    setNewDevCardIds(new Set());
  }

  function handleStartMatch(params: {
    mode: GameMode;
    players: PlayerConfig[];
    matchPda?: string;
    stakeLamports?: number;
  }) {
    const initial = createInitialState(params.mode, params.players);
    resetMatchUiState();
    setGameState(initial);
    setMatchMeta({
      matchPda: params.matchPda,
      stakeLamports: params.stakeLamports,
    });
    const intro =
      "Partida iniciada. Coloquen sus primeros poblados y caminos.";
    setBotQuote(intro);
    speakSpanish(intro, voiceEnabled);
  }

  function handlePlayCardClick(card: DevCardInstance) {
    if (!gameState || !humanPlayer) return;
    if (card.type === "year_of_plenty" || card.type === "monopoly") {
      setPendingDevCardPrompt({ card, resA: "wood", resB: "ore" });
      return;
    }
    dispatchSafe({
      type: "PLAY_DEV_CARD",
      playerId: humanPlayer.id,
      cardId: card.id,
      cardType: card.type,
    });
  }

  const phaseBadge = useMemo(() => {
    if (!gameState) return { label: "", variant: "default" as const };
    if (gameState.phase === "setup") {
      return { label: "Fase Inicial", variant: "ocean" as const };
    }
    if (gameState.phase === "finished") {
      return { label: "Finalizada", variant: "gold" as const };
    }
    if (pendingHumanDiscard > 0) {
      return {
        label: `Descartar (${pendingHumanDiscard})`,
        variant: "destructive" as const,
      };
    }
    if (gameState.subPhase === "move_robber") {
      return { label: "Mover Ladrón", variant: "destructive" as const };
    }
    if (gameState.subPhase === "steal_resource") {
      return { label: "Robar Carta", variant: "destructive" as const };
    }
    if (gameState.subPhase === "road_building") {
      return {
        label: `Caminos (${gameState.freeRoadsRemaining})`,
        variant: "ocean" as const,
      };
    }
    if (gameState.turnPhase === "roll") {
      return { label: "Tirar Dados", variant: "gold" as const };
    }
    return { label: "Construcción", variant: "forest" as const };
  }, [gameState, pendingHumanDiscard]);

  const discardSelectedCount = totalResources(discardHand);
  const canRoll =
    Boolean(currentPlayer) &&
    isHumanTurn &&
    gameState?.phase === "playing" &&
    gameState?.turnPhase === "roll" &&
    gameState?.subPhase === "none";
  const canMainAct =
    Boolean(currentPlayer) &&
    isHumanTurn &&
    gameState?.phase === "playing" &&
    gameState?.turnPhase === "main" &&
    gameState?.subPhase === "none";

  const urgentPhasePanel =
    gameState &&
    (pendingHumanDiscard > 0 ||
      (isHumanTurn &&
        gameState.subPhase === "steal_resource" &&
        gameState.stealCandidates.length > 0)) ? (
      <div className="space-y-2">
        {pendingHumanDiscard > 0 && humanPlayer && (
          <div className="space-y-2 rounded-xl border border-[#E3A09E] bg-[#FBE6E5] p-2.5 text-xs text-[#23150D]">
            <div className="font-bold text-[#921D1A]">
              Salió 7: descarta {pendingHumanDiscard} cartas (
              {discardSelectedCount}/{pendingHumanDiscard})
            </div>
            <div className="space-y-1">
              {ALL_RESOURCES.map((res) => (
                <div
                  key={res}
                  className="flex items-center justify-between text-[11px]"
                >
                  <span className="font-semibold text-[#3D2516]">
                    {RESOURCE_LABELS_ES[res]} ({humanPlayer.resources[res]})
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-5 w-5 p-0"
                      disabled={discardHand[res] <= 0}
                      onClick={() =>
                        setDiscardHand((h) => ({
                          ...h,
                          [res]: Math.max(0, h[res] - 1),
                        }))
                      }
                    >
                      -
                    </Button>
                    <span className="w-4 text-center font-bold">
                      {discardHand[res]}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-5 w-5 p-0"
                      disabled={
                        discardHand[res] >= humanPlayer.resources[res] ||
                        discardSelectedCount >= pendingHumanDiscard
                      }
                      onClick={() =>
                        setDiscardHand((h) => ({
                          ...h,
                          [res]: h[res] + 1,
                        }))
                      }
                    >
                      +
                    </Button>
                  </div>
                </div>
              ))}
            </div>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              className="w-full"
              disabled={discardSelectedCount !== pendingHumanDiscard}
              onClick={() => {
                const next = dispatchSafe({
                  type: "DISCARD_RESOURCES",
                  playerId: humanPlayer.id,
                  resources: discardHand,
                });
                if (next) setDiscardHand(createEmptyHand());
              }}
            >
              Confirmar Descarte
            </Button>
          </div>
        )}

        {isHumanTurn &&
          gameState.subPhase === "steal_resource" &&
          gameState.stealCandidates.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-[#E3A09E] bg-[#FBE6E5] p-2.5 text-xs text-[#23150D]">
              <div className="font-bold text-[#921D1A]">
                Elige a quién robar 1 carta:
              </div>
              {gameState.stealCandidates.map((victimId) => {
                const victim = gameState.players.find((p) => p.id === victimId);
                if (!victim) return null;
                return (
                  <Button
                    key={victimId}
                    type="button"
                    size="sm"
                    variant="destructive"
                    className="w-full"
                    onClick={() =>
                      currentPlayer &&
                      dispatchSafe({
                        type: "STEAL_RESOURCE",
                        playerId: currentPlayer.id,
                        victimId,
                      })
                    }
                  >
                    Robar a {victim.name} ({totalResources(victim.resources)}{" "}
                    cartas)
                  </Button>
                );
              })}
            </div>
          )}
      </div>
    ) : null;

  return (
    <TooltipProvider delayDuration={200}>
      <div className="min-h-screen text-[#FAF2E1]">
        {/* Artisanal Walnut Top Navigation */}
        <header className="sticky top-0 z-30 border-b border-[#543824] bg-[#21140C]/95 shadow-md backdrop-blur-md">
          <div
            className={cn(
              "mx-auto flex w-full items-center justify-between gap-3 px-3 py-2 sm:px-5",
              isBoardExpanded ? "max-w-[1860px]" : "max-w-[1720px]"
            )}
          >
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#F5CF87] bg-gradient-to-br from-[#F2C675] to-[#C97A16] font-display text-base font-extrabold text-[#1E120A] shadow-sm">
                K
              </div>
              <div className="flex items-center gap-2.5">
                <span className="font-display text-base font-extrabold tracking-tight text-[#FAF2E1]">
                  Katan
                </span>
                <Badge variant="gold" className="py-0 text-[10px]">
                  Solana Devnet
                </Badge>
                {gameState && (
                  <span className="hidden text-xs font-medium text-[#D8BE95] sm:inline">
                    {gameState.mode === "quick"
                      ? "Rápido · 5 PV"
                      : "Clásico · 10 PV"}{" "}
                    · Turno {gameState.turnNumber}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {matchMeta?.matchPda && (
                <a
                  href={getExplorerAddressUrl(matchMeta.matchPda)}
                  target="_blank"
                  rel="noreferrer"
                  className="hidden items-center gap-1.5 rounded-lg border border-[#4D8B64] bg-[#1E442D] px-3 py-1.5 text-xs font-semibold text-[#D6F5E0] transition hover:bg-[#275A3C] sm:inline-flex"
                >
                  Escrow:{" "}
                  {matchMeta.stakeLamports
                    ? `${lamportsToSol(matchMeta.stakeLamports)} SOL`
                    : "Activo"}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
              {gameState && (
                <Button
                  type="button"
                  size="sm"
                  variant="wood"
                  onClick={() => {
                    setGameState(null);
                    setIsBoardExpanded(false);
                    resetMatchUiState();
                  }}
                >
                  Lobby
                </Button>
              )}
              <WalletConnectButton />
            </div>
          </div>
        </header>

        {!gameState ? (
          <MatchLobby onStartMatch={handleStartMatch} />
        ) : (
          <main
            className={cn(
              "mx-auto w-full px-3 py-3 sm:px-5",
              isBoardExpanded ? "max-w-[1860px]" : "max-w-[1720px]"
            )}
          >
            {/* Compact Panoramic Action Ribbon shown only in Expanded Mode */}
            {isBoardExpanded && (
              <div
                data-testid="expanded-hud-bar"
                className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#D8C3A0] bg-[#FAF2E1] px-3.5 py-2 text-[#23150D] shadow-md"
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="flex items-center gap-1.5 font-display text-sm font-extrabold">
                    <span
                      className="inline-block h-3 w-3 rounded-full border border-black/15"
                      style={{ backgroundColor: currentPlayer?.color }}
                    />
                    {currentPlayer?.name}
                  </span>
                  <Badge variant={phaseBadge.variant}>{phaseBadge.label}</Badge>
                  <Separator orientation="vertical" className="hidden h-5 sm:block" />
                  <div className="flex flex-wrap items-center gap-1.5">
                    {gameState.players.map((p) => {
                      const vp = p.isBot ? p.victoryPoints : p.totalVictoryPoints;
                      return (
                        <Badge key={p.id} variant="secondary" className="gap-1">
                          <span
                            className="inline-block h-2 w-2 rounded-full"
                            style={{ backgroundColor: p.color }}
                          />
                          {p.name}: {vp}/{gameState.victoryTarget}
                        </Badge>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="gold"
                    disabled={!canRoll}
                    onClick={() =>
                      currentPlayer &&
                      dispatchSafe({
                        type: "ROLL_DICE",
                        playerId: currentPlayer.id,
                      })
                    }
                  >
                    <Dices className="h-3.5 w-3.5" />
                    Tirar Dados
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={!canMainAct}
                    onClick={() => {
                      if (!currentPlayer) return;
                      setBuildMode(null);
                      dispatchSafe({
                        type: "END_TURN",
                        playerId: currentPlayer.id,
                      });
                    }}
                  >
                    Terminar Turno
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={buildMode === "road" ? "gold" : "outline"}
                    disabled={
                      !canMainAct ||
                      !currentPlayer ||
                      !canAfford(currentPlayer.resources, BUILD_COSTS.road)
                    }
                    onClick={() =>
                      setBuildMode((m) => (m === "road" ? null : "road"))
                    }
                  >
                    <Route className="h-3.5 w-3.5" />
                    Camino
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={buildMode === "settlement" ? "gold" : "outline"}
                    disabled={
                      !canMainAct ||
                      !currentPlayer ||
                      !canAfford(currentPlayer.resources, BUILD_COSTS.settlement)
                    }
                    onClick={() =>
                      setBuildMode((m) =>
                        m === "settlement" ? null : "settlement"
                      )
                    }
                  >
                    <Home className="h-3.5 w-3.5" />
                    Poblado
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={buildMode === "city" ? "gold" : "outline"}
                    disabled={
                      !canMainAct ||
                      !currentPlayer ||
                      !canAfford(currentPlayer.resources, BUILD_COSTS.city)
                    }
                    onClick={() =>
                      setBuildMode((m) => (m === "city" ? null : "city"))
                    }
                  >
                    <Castle className="h-3.5 w-3.5" />
                    Ciudad
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!canMainAct}
                    onClick={() => setShowTradeModal(true)}
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                    Comerciar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="wood"
                    onClick={() => setIsBoardExpanded(false)}
                  >
                    <Minimize2 className="h-3.5 w-3.5" />
                    Contraer
                  </Button>
                </div>
              </div>
            )}

            {isBoardExpanded && urgentPhasePanel && (
              <div className="mb-3">{urgentPhasePanel}</div>
            )}

            <div className="grid gap-3.5 lg:grid-cols-12">
              {/* Board Stage + Always-Visible Fanned & Animated Cards */}
              <div
                className={cn(
                  "space-y-3",
                  isBoardExpanded ? "lg:col-span-12" : "lg:col-span-9"
                )}
              >
                <HexBoard
                  state={gameState}
                  interactionMode={interactionMode}
                  isExpanded={isBoardExpanded}
                  onToggleExpand={() => setIsBoardExpanded((e) => !e)}
                  validVertices={
                    interactionMode === "city"
                      ? validPlacements.cityVertices
                      : interactionMode === "settlement"
                      ? validPlacements.vertices
                      : []
                  }
                  validEdges={
                    interactionMode === "road" ? validPlacements.edges : []
                  }
                  onVertexClick={(vertexId) => {
                    if (!currentPlayer) return;
                    if (interactionMode === "city") {
                      dispatchSafe({
                        type: "BUILD_CITY",
                        playerId: currentPlayer.id,
                        vertexId,
                      });
                      setBuildMode(null);
                    } else if (interactionMode === "settlement") {
                      dispatchSafe({
                        type: "BUILD_SETTLEMENT",
                        playerId: currentPlayer.id,
                        vertexId,
                      });
                      setBuildMode(null);
                    }
                  }}
                  onEdgeClick={(edgeId) => {
                    if (!currentPlayer) return;
                    dispatchSafe({
                      type: "BUILD_ROAD",
                      playerId: currentPlayer.id,
                      edgeId,
                    });
                    setBuildMode(null);
                  }}
                  onHexClick={(hexId) => {
                    if (!currentPlayer) return;
                    dispatchSafe({
                      type: "MOVE_ROBBER",
                      playerId: currentPlayer.id,
                      hexId,
                    });
                  }}
                />

                {/* Always-Visible Animated Resource & Development Cards Tray */}
                {humanPlayer && (
                  <div className="grid gap-3 md:grid-cols-12">
                    {/* Tactile Fanned & Animated Resource Playing Cards */}
                    <Card
                      data-testid="resource-cards-dock"
                      className="overflow-visible md:col-span-7"
                    >
                      <CardHeader className="flex flex-row items-center justify-between px-4 py-2.5">
                        <CardTitle className="text-xs font-extrabold uppercase tracking-wider text-[#5A402C]">
                          Cartas de Recursos ({humanPlayer.name})
                        </CardTitle>
                        <Badge variant="default">
                          {totalResources(humanPlayer.resources)} en mano
                        </Badge>
                      </CardHeader>
                      <CardContent className="overflow-visible px-4 pb-3.5 pt-1">
                        <div className="grid grid-cols-5 gap-2.5">
                          {ALL_RESOURCES.map((res, idx) => {
                            const style = RESOURCE_CARD_STYLES[res];
                            const count = humanPlayer.resources[res];
                            const burst = resourceBursts[res];

                            return (
                              <div
                                key={res}
                                className={cn(
                                  "group relative transition-transform duration-200 ease-out hover:z-20",
                                  CARD_FAN_TILTS[idx]
                                )}
                              >
                                {/* Floating +N / -N gain or spend animation */}
                                {burst && (
                                  <span
                                    key={`burst-${res}-${burst.seq}`}
                                    className={cn(
                                      "animate-float-delta pointer-events-none absolute -top-2 left-1/2 z-30 rounded-full px-2 py-0.5 text-[11px] font-extrabold shadow-md",
                                      burst.delta > 0
                                        ? "bg-[#1C5C36] text-[#F0FDF4]"
                                        : "bg-[#B91C1C] text-[#FEF2F2]"
                                    )}
                                  >
                                    {burst.delta > 0
                                      ? `+${burst.delta}`
                                      : burst.delta}
                                  </span>
                                )}

                                {/* Stacked physical card deck backing */}
                                {count >= 4 && (
                                  <div
                                    className={cn(
                                      "pointer-events-none absolute inset-0 translate-x-1.5 translate-y-1.5 rounded-xl border opacity-55 transition-transform duration-200 group-hover:translate-x-2",
                                      style.bg,
                                      style.border
                                    )}
                                  />
                                )}
                                {count >= 2 && (
                                  <div
                                    className={cn(
                                      "pointer-events-none absolute inset-0 translate-x-0.5 translate-y-0.5 rounded-xl border opacity-80 transition-transform duration-200 group-hover:translate-x-1",
                                      style.bg,
                                      style.border
                                    )}
                                  />
                                )}

                                {/* Front Resource Playing Card */}
                                <div
                                  className={cn(
                                    "relative flex flex-col items-center overflow-hidden rounded-xl border-2 pb-2 text-center transition-all duration-200 ease-out group-hover:-translate-y-2.5 group-hover:scale-105 group-hover:rotate-0 group-hover:shadow-xl",
                                    style.bg,
                                    style.border,
                                    count > 0
                                      ? "shadow-[0_4px_0_rgba(62,39,20,0.25)]"
                                      : "opacity-80",
                                    burst &&
                                      burst.delta > 0 &&
                                      "animate-card-gain ring-2 ring-[#F59E0B]",
                                    burst &&
                                      burst.delta < 0 &&
                                      "animate-card-spend"
                                  )}
                                >
                                  <div
                                    className={cn("h-1.5 w-full", style.header)}
                                  />
                                  <div
                                    className={cn(
                                      "mt-1.5 flex h-6 w-6 items-center justify-center rounded-full shadow-xs",
                                      style.iconBg
                                    )}
                                  >
                                    <ResourceIcon resource={res} />
                                  </div>
                                  <div
                                    className={cn(
                                      "mt-1 text-[11px] font-bold tracking-tight",
                                      style.text
                                    )}
                                  >
                                    {RESOURCE_LABELS_ES[res]}
                                  </div>
                                  <div className="font-display text-xl font-extrabold leading-none text-[#23150D]">
                                    {count}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </CardContent>
                    </Card>

                    {/* Animated Development Cards Tray */}
                    <Card
                      data-testid="dev-cards-dock"
                      className="md:col-span-5"
                    >
                      <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <CardTitle className="text-xs font-extrabold uppercase tracking-wider text-[#5A402C]">
                            Cartas de Desarrollo
                          </CardTitle>
                          <Badge variant="secondary">
                            Mazo: {gameState.devCardDeck.length}
                          </Badge>
                        </div>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              size="sm"
                              variant="gold"
                              className="h-7 px-2.5 text-[11px]"
                              disabled={
                                !canMainAct ||
                                gameState.devCardDeck.length === 0 ||
                                !canAfford(
                                  humanPlayer.resources,
                                  BUILD_COSTS.dev_card
                                )
                              }
                              onClick={() =>
                                dispatchSafe({
                                  type: "BUY_DEV_CARD",
                                  playerId: humanPlayer.id,
                                })
                              }
                            >
                              <Sparkles className="h-3 w-3" />
                              Comprar (1T 1O 1Mi)
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>
                            Comprar carta de desarrollo (1 Trigo + 1 Oveja + 1
                            Mineral)
                          </TooltipContent>
                        </Tooltip>
                      </CardHeader>
                      <CardContent className="px-4 pb-3 pt-0">
                        {pendingDevCardPrompt ? (
                          <div className="space-y-2 rounded-xl border border-[#D4BC96] bg-[#F3E4C8] p-2.5 text-xs">
                            <div className="font-bold text-[#23150D]">
                              {
                                DEV_CARD_LABELS_ES[
                                  pendingDevCardPrompt.card.type
                                ]
                              }
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <select
                                value={pendingDevCardPrompt.resA}
                                onChange={(e) =>
                                  setPendingDevCardPrompt({
                                    ...pendingDevCardPrompt,
                                    resA: e.target.value as Resource,
                                  })
                                }
                                className="rounded-md border border-[#C9AF86] bg-[#FFFDF7] px-2 py-1 text-xs font-medium text-[#23150D]"
                              >
                                {ALL_RESOURCES.map((r) => (
                                  <option key={r} value={r}>
                                    {RESOURCE_LABELS_ES[r]}
                                  </option>
                                ))}
                              </select>
                              {pendingDevCardPrompt.card.type ===
                                "year_of_plenty" && (
                                <select
                                  value={pendingDevCardPrompt.resB}
                                  onChange={(e) =>
                                    setPendingDevCardPrompt({
                                      ...pendingDevCardPrompt,
                                      resB: e.target.value as Resource,
                                    })
                                  }
                                  className="rounded-md border border-[#C9AF86] bg-[#FFFDF7] px-2 py-1 text-xs font-medium text-[#23150D]"
                                >
                                  {ALL_RESOURCES.map((r) => (
                                    <option key={r} value={r}>
                                      {RESOURCE_LABELS_ES[r]}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                            <div className="flex justify-end gap-2">
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                className="h-7 px-2 text-[11px]"
                                onClick={() => setPendingDevCardPrompt(null)}
                              >
                                Cancelar
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="gold"
                                className="h-7 px-2.5 text-[11px]"
                                onClick={() => {
                                  const p = pendingDevCardPrompt;
                                  dispatchSafe({
                                    type: "PLAY_DEV_CARD",
                                    playerId: humanPlayer.id,
                                    cardId: p.card.id,
                                    cardType: p.card.type,
                                    resources:
                                      p.card.type === "year_of_plenty"
                                        ? [p.resA, p.resB]
                                        : undefined,
                                    resource:
                                      p.card.type === "monopoly"
                                        ? p.resA
                                        : undefined,
                                  });
                                  setPendingDevCardPrompt(null);
                                }}
                              >
                                Activar Carta
                              </Button>
                            </div>
                          </div>
                        ) : humanPlayer.devCards.length === 0 ? (
                          <div className="flex h-[74px] flex-col justify-center rounded-xl border border-dashed border-[#CEB389] bg-[#F4E7CE]/75 px-3 py-2 text-[11px] text-[#6B503B]">
                            <span className="font-bold text-[#3D2717]">
                              Aún no tienes cartas de desarrollo en mano.
                            </span>
                            <span>
                              Incluye Caballero, Caminos, Abundancia, Monopolio
                              y +1 PV secreto.
                            </span>
                          </div>
                        ) : (
                          <div className="flex gap-2 overflow-x-auto pb-1">
                            {humanPlayer.devCards.map((card) => {
                              const sameTurn =
                                card.boughtTurn >= gameState.turnNumber;
                              const isVp = card.type === "victory_point";
                              const isFresh = newDevCardIds.has(card.id);
                              const canPlay =
                                isHumanTurn &&
                                !card.played &&
                                !isVp &&
                                !sameTurn &&
                                !gameState.devCardPlayedThisTurn &&
                                gameState.phase === "playing" &&
                                gameState.subPhase === "none" &&
                                (card.type === "knight"
                                  ? gameState.turnPhase === "roll" ||
                                    gameState.turnPhase === "main"
                                  : gameState.turnPhase === "main");

                              return (
                                <Tooltip key={card.id}>
                                  <TooltipTrigger asChild>
                                    <div
                                      className={cn(
                                        "flex min-w-[116px] flex-col justify-between rounded-xl border-2 px-2.5 py-2 text-left transition-all duration-200 hover:-translate-y-1.5 hover:shadow-md",
                                        card.played
                                          ? "border-[#D8C3A0] bg-[#EFE0C4]/60 opacity-60"
                                          : "border-[#CFAF7A] bg-[#FFF8E8] shadow-xs",
                                        isFresh && "animate-card-deal"
                                      )}
                                    >
                                      <div className="flex items-center justify-between gap-1">
                                        <DevCardIcon type={card.type} />
                                        <span className="text-[10px] font-bold text-[#7A5D44]">
                                          {isVp
                                            ? "+1 PV"
                                            : card.played
                                            ? "Usada"
                                            : sameTurn
                                            ? "Próx. turno"
                                            : "Lista"}
                                        </span>
                                      </div>
                                      <div className="mt-1 truncate text-[11px] font-bold text-[#23150D]">
                                        {DEV_CARD_LABELS_ES[card.type]}
                                      </div>
                                      {!isVp && !card.played && (
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="gold"
                                          disabled={!canPlay}
                                          onClick={() =>
                                            handlePlayCardClick(card)
                                          }
                                          className="mt-1.5 h-6 px-2 text-[10px]"
                                        >
                                          Jugar
                                        </Button>
                                      )}
                                    </div>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    {DEV_CARD_DESCRIPTIONS_ES[card.type]}
                                  </TooltipContent>
                                </Tooltip>
                              );
                            })}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  </div>
                )}
              </div>

              {/* Compact Right HUD Column (hidden when Expanded) */}
              {!isBoardExpanded && (
                <aside className="space-y-3 lg:col-span-3">
                  <Card>
                    <CardHeader className="px-4 py-3 pb-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wider text-[#7A5D44]">
                            Turno Actual
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 font-display text-base font-extrabold text-[#23150D]">
                            <span
                              className="inline-block h-3.5 w-3.5 rounded-full border border-white/60 shadow-xs"
                              style={{ backgroundColor: currentPlayer?.color }}
                            />
                            {currentPlayer?.name}
                          </div>
                        </div>
                        <Badge variant={phaseBadge.variant}>
                          {phaseBadge.label}
                        </Badge>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-2.5 px-4 pb-3.5 pt-1">
                      {actionError && (
                        <div className="rounded-lg border border-[#E3A09E] bg-[#FBE6E5] px-2.5 py-1.5 text-[11px] font-medium text-[#921D1A]">
                          {actionError}
                        </div>
                      )}

                      {urgentPhasePanel}

                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          type="button"
                          variant="gold"
                          disabled={!canRoll}
                          onClick={() =>
                            currentPlayer &&
                            dispatchSafe({
                              type: "ROLL_DICE",
                              playerId: currentPlayer.id,
                            })
                          }
                        >
                          <Dices className="h-4 w-4" />
                          Tirar Dados
                        </Button>

                        <Button
                          type="button"
                          variant="secondary"
                          disabled={!canMainAct}
                          onClick={() => {
                            if (!currentPlayer) return;
                            setBuildMode(null);
                            dispatchSafe({
                              type: "END_TURN",
                              playerId: currentPlayer.id,
                            });
                          }}
                        >
                          Terminar Turno
                        </Button>
                      </div>

                      <Separator />

                      <div className="grid grid-cols-2 gap-2">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              variant={
                                buildMode === "road" ? "gold" : "secondary"
                              }
                              disabled={
                                !canMainAct ||
                                !currentPlayer ||
                                !canAfford(
                                  currentPlayer.resources,
                                  BUILD_COSTS.road
                                )
                              }
                              onClick={() =>
                                setBuildMode((m) =>
                                  m === "road" ? null : "road"
                                )
                              }
                              className="h-auto justify-between px-2.5 py-2 text-xs"
                            >
                              <span className="flex items-center gap-1.5">
                                <Route className="h-3.5 w-3.5 text-[#1E56B0]" />
                                Camino
                              </span>
                              <span className="text-[10px] opacity-75">
                                1M 1L
                              </span>
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>
                            Costo: 1 Madera + 1 Ladrillo
                          </TooltipContent>
                        </Tooltip>

                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              variant={
                                buildMode === "settlement"
                                  ? "gold"
                                  : "secondary"
                              }
                              disabled={
                                !canMainAct ||
                                !currentPlayer ||
                                !canAfford(
                                  currentPlayer.resources,
                                  BUILD_COSTS.settlement
                                )
                              }
                              onClick={() =>
                                setBuildMode((m) =>
                                  m === "settlement" ? null : "settlement"
                                )
                              }
                              className="h-auto justify-between px-2.5 py-2 text-xs"
                            >
                              <span className="flex items-center gap-1.5">
                                <Home className="h-3.5 w-3.5 text-[#B6492D]" />
                                Poblado
                              </span>
                              <span className="text-[10px] opacity-75">
                                1M 1L 1T 1O
                              </span>
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>
                            Costo: 1 Madera + 1 Ladrillo + 1 Trigo + 1 Oveja (1
                            PV)
                          </TooltipContent>
                        </Tooltip>

                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              variant={
                                buildMode === "city" ? "gold" : "secondary"
                              }
                              disabled={
                                !canMainAct ||
                                !currentPlayer ||
                                !canAfford(
                                  currentPlayer.resources,
                                  BUILD_COSTS.city
                                )
                              }
                              onClick={() =>
                                setBuildMode((m) =>
                                  m === "city" ? null : "city"
                                )
                              }
                              className="h-auto justify-between px-2.5 py-2 text-xs"
                            >
                              <span className="flex items-center gap-1.5">
                                <Castle className="h-3.5 w-3.5 text-[#236B42]" />
                                Ciudad
                              </span>
                              <span className="text-[10px] opacity-75">
                                2T 3Mi
                              </span>
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>
                            Costo: 2 Trigo + 3 Mineral (2 PV totales)
                          </TooltipContent>
                        </Tooltip>

                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              variant="outline"
                              disabled={!canMainAct}
                              onClick={() => setShowTradeModal(true)}
                              className="h-auto justify-center gap-1.5 px-2.5 py-2 text-xs font-bold"
                            >
                              <ArrowLeftRight className="h-3.5 w-3.5 text-[#C97A16]" />
                              Comerciar
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>
                            Puertos 2:1 / 3:1, Banco 4:1 o trueque en Solana
                          </TooltipContent>
                        </Tooltip>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="border-[#8EC7DF] bg-[#F4F8FB]">
                    <CardHeader className="px-4 py-2.5 pb-1.5">
                      <div className="flex items-center justify-between">
                        <Badge variant="ocean">
                          Rival IA por Voz · ElevenLabs
                        </Badge>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          onClick={() => setVoiceEnabled((v) => !v)}
                          title={voiceEnabled ? "Silenciar voz" : "Activar voz"}
                          className="h-6 w-6"
                        >
                          {voiceEnabled ? (
                            <Volume2 className="h-3.5 w-3.5 text-[#1E56B0]" />
                          ) : (
                            <VolumeX className="h-3.5 w-3.5 text-[#7A6A5B]" />
                          )}
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent className="px-4 pb-3 pt-0">
                      <p className="rounded-lg border border-[#CFE3EE] bg-white/85 px-2.5 py-2 text-xs italic leading-relaxed text-[#253B4B]">
                        &ldquo;{botQuote}&rdquo;
                      </p>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="px-4 py-2.5 pb-1.5">
                      <CardTitle className="text-xs uppercase tracking-wider text-[#5A402C]">
                        Marcador (Meta: {gameState.victoryTarget} PV)
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2.5 px-4 pb-3.5 pt-0">
                      {gameState.players.map((p) => {
                        const shownVp = p.isBot
                          ? p.victoryPoints
                          : p.totalVictoryPoints;
                        const pct = Math.min(
                          100,
                          Math.round((shownVp / gameState.victoryTarget) * 100)
                        );
                        const hasRoad = gameState.longestRoadHolderId === p.id;
                        const hasArmy = gameState.largestArmyHolderId === p.id;
                        return (
                          <div key={p.id}>
                            <div className="mb-1 flex items-center justify-between gap-1 text-xs">
                              <span className="flex items-center gap-1.5 font-bold text-[#23150D]">
                                <span
                                  className="inline-block h-2.5 w-2.5 rounded-full border border-black/15"
                                  style={{ backgroundColor: p.color }}
                                />
                                <span className="truncate">{p.name}</span>
                                {hasRoad && (
                                  <Badge
                                    variant="ocean"
                                    className="px-1.5 py-0 text-[9px]"
                                  >
                                    Ruta +2
                                  </Badge>
                                )}
                                {hasArmy && (
                                  <Badge
                                    variant="clay"
                                    className="px-1.5 py-0 text-[9px]"
                                  >
                                    Ejército +2
                                  </Badge>
                                )}
                              </span>
                              <Badge variant="gold" className="shrink-0">
                                {shownVp} / {gameState.victoryTarget} PV
                              </Badge>
                            </div>
                            <Progress value={pct} indicatorColor={p.color} />
                          </div>
                        );
                      })}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="px-4 py-2.5 pb-1.5">
                      <CardTitle className="text-xs uppercase tracking-wider text-[#5A402C]">
                        Bitácora de Partida
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="px-4 pb-3.5 pt-0">
                      <ScrollArea className="h-32">
                        <div className="space-y-1.5 text-[11px]">
                          {[...gameState.moveLog].reverse().map((entry) => {
                            const actor = gameState.players.find(
                              (p) => p.id === entry.playerId
                            );
                            return (
                              <div
                                key={entry.seq}
                                className="rounded-lg border border-[#E2CDA7] bg-[#F3E4C8] px-2.5 py-1.5 text-[#3D291A]"
                              >
                                <span className="font-bold text-[#1E120A]">
                                  {actor?.name ?? entry.playerId}:
                                </span>{" "}
                                {entry.summary}
                              </div>
                            );
                          })}
                        </div>
                      </ScrollArea>
                    </CardContent>
                  </Card>
                </aside>
              )}
            </div>
          </main>
        )}

        {showTradeModal && gameState && currentPlayer && (
          <TradeModal
            state={gameState}
            playerId={currentPlayer.id}
            matchPda={matchMeta?.matchPda}
            onClose={() => setShowTradeModal(false)}
            onBankTrade={(giveResource, giveAmount, receiveResource) =>
              dispatchSafe({
                type: "BANK_TRADE",
                playerId: currentPlayer.id,
                giveResource,
                giveAmount,
                receiveResource,
                receiveAmount: 1,
              })
            }
            onSealedTrade={(
              giveResource,
              giveAmount,
              wantResource,
              wantAmount,
              tradePda,
              txSignature
            ) => {
              const nextAfterPropose = dispatchSafe({
                type: "PROPOSE_TRADE",
                playerId: currentPlayer.id,
                targetPlayerId: null,
                give: { [giveResource]: giveAmount },
                receive: { [wantResource]: wantAmount },
                solanaTradePda: tradePda,
                txSignature,
              });
              const bot = gameState.players.find((p) => p.isBot);
              if (nextAfterPropose && bot) {
                try {
                  const botDecision = evaluateBotAction(
                    nextAfterPropose,
                    bot.id
                  );
                  const afterBot = applyAction(
                    nextAfterPropose,
                    botDecision.action
                  );
                  setGameState(afterBot);
                  if (botDecision.spanishLine) {
                    setBotQuote(botDecision.spanishLine);
                    void playBotVoiceLine(
                      afterBot,
                      "trade_proposal",
                      botDecision.spanishLine,
                      voiceEnabled
                    );
                  }
                } catch {
                  // Offer remains open if bot skips response
                }
              }
            }}
          />
        )}

        {gameState?.phase === "finished" && (
          <VictoryModal
            state={gameState}
            matchPda={matchMeta?.matchPda}
            stakeLamports={matchMeta?.stakeLamports}
            onRestart={() => {
              setGameState(null);
              setMatchMeta(null);
              setIsBoardExpanded(false);
              resetMatchUiState();
            }}
          />
        )}
      </div>
    </TooltipProvider>
  );
}
