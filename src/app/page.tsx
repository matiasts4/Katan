"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Award,
  Check,
  Dices,
  ExternalLink,
  Hammer,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Route,
  ScrollText,
  Swords,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { AvatarPortrait } from "@/components/avatar/AvatarPortrait";
import { BuildCardDeck } from "@/components/board/BuildCardDeck";
import { DieFaceMiniSvg, HexBoard } from "@/components/board/HexBoard";
import { PlayerCardHand } from "@/components/board/PlayerCardHand";
import { MatchLobby } from "@/components/lobby/MatchLobby";
import { TradeModal } from "@/components/modals/TradeModal";
import { VictoryModal } from "@/components/modals/VictoryModal";
import { WalletConnectButton } from "@/components/providers/SolanaWalletProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { evaluateBotAction } from "@/game/bot";
import {
  applyAction,
  createInitialState,
  getValidPlacements,
} from "@/game/rules";
import {
  ALL_RESOURCES,
  GameMode,
  GameState,
  PlayerConfig,
  ResourceHand,
  createEmptyHand,
  totalResources,
} from "@/game/types";
import { CharacterProfile, PRESET_CHARACTERS } from "@/lib/avatars";
import {
  countBuildableOptions,
  evaluateBuildOptions,
} from "@/lib/buildAvailability";
import { RESOURCE_LABELS_ES } from "@/lib/gameLabels";
import { getExplorerAddressUrl, lamportsToSol } from "@/lib/solana";
import { cn } from "@/lib/utils";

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
  const [matchConfig, setMatchConfig] = useState<{
    mode: GameMode;
    players: PlayerConfig[];
    avatars?: Record<string, CharacterProfile>;
  } | null>(null);
  const [playerAvatars, setPlayerAvatars] = useState<
    Record<string, CharacterProfile>
  >({});
  const [matchMeta, setMatchMeta] = useState<{
    matchPda?: string;
    stakeLamports?: number;
  } | null>(null);
  const [buildMode, setBuildMode] = useState<
    "settlement" | "road" | "city" | null
  >(null);
  const [activePanel, setActivePanel] = useState<
    "build" | "voice" | "log" | null
  >(null);
  const [showTradeModal, setShowTradeModal] = useState(false);
  const [isAdmiringIsland, setIsAdmiringIsland] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [botQuote, setBotQuote] = useState<string>(
    "Listo para negociar trueques cuando empiece la partida."
  );
  const [discardHand, setDiscardHand] = useState<ResourceHand>(createEmptyHand());
  const [actionError, setActionError] = useState<string | null>(null);
  const [isDiceBadgeRolling, setIsDiceBadgeRolling] = useState(false);
  const prevRollSeqRef = useRef(0);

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

  // Sync fullscreen status cleanly
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // Track latest ROLL_DICE seq for dice mini pill shake animation
  const latestRollSeq = useMemo(() => {
    if (!gameState) return 0;
    for (let i = gameState.moveLog.length - 1; i >= 0; i--) {
      if (gameState.moveLog[i].type === "ROLL_DICE") {
        return gameState.moveLog[i].seq;
      }
    }
    return 0;
  }, [gameState]);

  useEffect(() => {
    if (latestRollSeq > 0 && latestRollSeq !== prevRollSeqRef.current) {
      prevRollSeqRef.current = latestRollSeq;
      setIsDiceBadgeRolling(true);
      const timer = setTimeout(() => setIsDiceBadgeRolling(false), 1250);
      return () => clearTimeout(timer);
    }
    prevRollSeqRef.current = latestRollSeq;
  }, [latestRollSeq]);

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

    const delay = gameState.phase === "setup" ? 320 : 640;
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

  function handleStartMatch(params: {
    mode: GameMode;
    players: PlayerConfig[];
    avatars?: Record<string, CharacterProfile>;
    matchPda?: string;
    stakeLamports?: number;
  }) {
    const initial = createInitialState(params.mode, params.players);
    setMatchConfig({
      mode: params.mode,
      players: params.players,
      avatars: params.avatars,
    });
    setPlayerAvatars(params.avatars ?? {});
    setGameState(initial);
    setMatchMeta({
      matchPda: params.matchPda,
      stakeLamports: params.stakeLamports,
    });
    setBuildMode(null);
    setActivePanel(null);
    setIsAdmiringIsland(false);
    setDiscardHand(createEmptyHand());
    setActionError(null);
    prevRollSeqRef.current = 0;
    const intro =
      "Partida iniciada. Coloquen sus primeros poblados y caminos.";
    setBotQuote(intro);
    speakSpanish(intro, voiceEnabled);
  }

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Browser may decline fullscreen in embedded previews
    }
  }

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

  const humanValidPlacements = useMemo(() => {
    if (!gameState || !humanPlayer) {
      return { vertices: [], edges: [], cityVertices: [] };
    }
    return getValidPlacements(gameState, humanPlayer.id);
  }, [gameState, humanPlayer]);

  const buildableCount = useMemo(() => {
    if (!gameState || !humanPlayer) return 0;
    return countBuildableOptions(
      evaluateBuildOptions({
        player: humanPlayer,
        isHumanTurn,
        canMainAct,
        turnPhase: gameState.turnPhase,
        devDeckCount: gameState.devCardDeck.length,
        validRoadSpots: humanValidPlacements.edges.length,
        validSettlementSpots: humanValidPlacements.vertices.length,
        validCitySpots: humanValidPlacements.cityVertices.length,
      })
    );
  }, [gameState, humanPlayer, isHumanTurn, canMainAct, humanValidPlacements]);

  const statusText = useMemo(() => {
    if (!gameState || !currentPlayer) return "";
    if (gameState.phase === "finished") {
      const winner = gameState.players.find((p) => p.id === gameState.winnerId);
      return `Victoria de ${winner?.name ?? ""}`;
    }
    if (pendingHumanDiscard > 0) {
      return `Salió 7: descarta ${pendingHumanDiscard} cartas`;
    }
    if (currentPlayer.isBot) {
      return `${currentPlayer.name} está pensando...`;
    }
    if (gameState.phase === "setup") {
      return gameState.setupStep?.expecting === "settlement"
        ? "Coloca tu poblado inicial"
        : "Coloca tu camino inicial";
    }
    if (gameState.subPhase === "move_robber") {
      return "Haz clic en un hexágono para mover al Ladrón";
    }
    if (gameState.subPhase === "steal_resource") {
      return "Elige a un rival para robar 1 carta";
    }
    if (gameState.subPhase === "road_building") {
      return `Coloca ${gameState.freeRoadsRemaining} camino(s) gratis`;
    }
    if (gameState.turnPhase === "roll") {
      return "Tira los dados para comenzar el turno";
    }
    if (buildMode === "road") return "Selecciona una arista azul para tu camino";
    if (buildMode === "settlement")
      return "Selecciona un vértice dorado para tu poblado";
    if (buildMode === "city")
      return "Elige uno de tus poblados para mejorarlo a ciudad";
    return "¿Qué vas a construir?";
  }, [gameState, currentPlayer, pendingHumanDiscard, buildMode]);

  const discardSelectedCount = totalResources(discardHand);

  if (!gameState) {
    return (
      <TooltipProvider delayDuration={200}>
        <div className="min-h-screen text-[#FAF2E1]">
          <header className="sticky top-0 z-30 border-b border-[#543824] bg-[#21140C]/95 shadow-md backdrop-blur-md">
            <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-2.5">
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#F5CF87] bg-gradient-to-br from-[#F2C675] to-[#C97A16] font-display text-base font-extrabold text-[#1E120A] shadow-sm">
                  K
                </div>
                <span className="font-display text-base font-extrabold tracking-tight text-[#FAF2E1]">
                  Katan
                </span>
                <Badge variant="gold" className="py-0 text-[10px]">
                  Solana Devnet
                </Badge>
              </div>
              <WalletConnectButton />
            </div>
          </header>

          <MatchLobby onStartMatch={handleStartMatch} />
        </div>
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider delayDuration={180}>
      <div className="fixed inset-0 h-screen w-screen overflow-hidden bg-[#321E12] text-[#FAF2E1]">
        {/* Edge-to-Edge 3D/2D Board + Hand-Held Card Fan */}
        <HexBoard
          fullViewport
          state={gameState}
          interactionMode={interactionMode}
          validVertices={
            interactionMode === "city"
              ? validPlacements.cityVertices
              : interactionMode === "settlement"
              ? validPlacements.vertices
              : []
          }
          validEdges={interactionMode === "road" ? validPlacements.edges : []}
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
          overlaySlot={
            humanPlayer ? (
              <PlayerCardHand
                key={`${matchConfig?.mode ?? "q"}-${gameState.seed}`}
                player={humanPlayer}
                turnNumber={gameState.turnNumber}
                isHumanTurn={isHumanTurn}
                canActMain={canMainAct}
                devDeckCount={gameState.devCardDeck.length}
                devCardPlayedThisTurn={gameState.devCardPlayedThisTurn}
                phase={gameState.phase}
                turnPhase={gameState.turnPhase}
                subPhase={gameState.subPhase}
                showDeckPill={false}
                onBuyDevCard={() =>
                  dispatchSafe({
                    type: "BUY_DEV_CARD",
                    playerId: humanPlayer.id,
                  })
                }
                onPlayDevCard={(card, resources, resource) =>
                  dispatchSafe({
                    type: "PLAY_DEV_CARD",
                    playerId: humanPlayer.id,
                    cardId: card.id,
                    cardType: card.type,
                    resources,
                    resource,
                  })
                }
              />
            ) : undefined
          }
        />

        {/* Top-Left Compact Escrow & Bot Voice Micro-Status */}
        <div className="pointer-events-none absolute left-3 top-3 z-20 flex max-w-[230px] flex-col gap-1.5">
          {matchMeta?.matchPda && (
            <a
              href={getExplorerAddressUrl(matchMeta.matchPda)}
              target="_blank"
              rel="noreferrer"
              className="pointer-events-auto inline-flex items-center gap-1.5 self-start rounded-full border border-[#4D8B64] bg-[#1E442D]/90 px-3 py-1 text-[11px] font-bold text-[#D6F5E0] shadow-md backdrop-blur-sm hover:bg-[#275A3C]"
            >
              Escrow:{" "}
              {matchMeta.stakeLamports
                ? `${lamportsToSol(matchMeta.stakeLamports)} SOL`
                : "Activo"}
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
          <div className="pointer-events-auto hidden items-center gap-1.5 rounded-full border border-[#7D5E3C]/80 bg-[#24160D]/85 px-2.5 py-1 text-[10px] font-semibold text-[#EAD5B2] shadow-md backdrop-blur-sm sm:inline-flex">
            <span className="inline-block h-2 w-2 rounded-full bg-[#E59D36]" />
            {gameState.mode === "quick" ? "Rápido" : "Clásico"} · Turno{" "}
            {gameState.turnNumber}
          </div>
        </div>

        {/* Top-Center Hearthsea-Style Ornate Player Plaques + Dice & Status Pill */}
        <div
          data-testid="top-player-bar"
          className="pointer-events-none absolute inset-x-0 top-2.5 z-20 flex flex-col items-center gap-1.5 px-4 sm:px-52"
        >
          <div className="flex flex-wrap items-center justify-center gap-2">
            {gameState.players.map((p, idx) => {
              const isActive = currentPlayer?.id === p.id;
              const shownVp = p.isBot ? p.victoryPoints : p.totalVictoryPoints;
              const hasRoad = gameState.longestRoadHolderId === p.id;
              const hasArmy = gameState.largestArmyHolderId === p.id;
              const cardCount = totalResources(p.resources);
              const avatar =
                playerAvatars[p.id] ??
                PRESET_CHARACTERS[idx % PRESET_CHARACTERS.length];

              return (
                <div
                  key={p.id}
                  className={cn(
                    "pointer-events-auto flex items-center gap-2.5 rounded-2xl border-2 px-3 py-1.5 shadow-[0_10px_24px_rgba(8,4,1,0.55)] backdrop-blur-sm transition-all",
                    isActive
                      ? "border-[#F5C156] bg-[#2D1A0E]/95 ring-2 ring-[#F5C156]/45"
                      : "border-[#7D5A36]/80 bg-[#20130B]/90 opacity-90"
                  )}
                >
                  <AvatarPortrait
                    appearance={avatar.appearance}
                    size="sm"
                    ringColor={p.color}
                    active={isActive}
                    title={p.name}
                  />

                  <div className="min-w-[82px]">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="max-w-[96px] truncate font-display font-bold text-[#FAF2E1]">
                        {p.name}
                      </span>
                      <span className="font-display font-extrabold text-[#FCD34D]">
                        {shownVp}/{gameState.victoryTarget}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[10px] font-semibold text-[#D8BE95]">
                      <span title="Cartas en mano">🂠 {cardCount}</span>
                      <span title="Caminos">
                        <Route className="inline h-2.5 w-2.5" /> {p.roadsBuilt}
                      </span>
                      <span title="Caballeros jugados">
                        <Swords className="inline h-2.5 w-2.5" />{" "}
                        {p.knightsPlayed}
                      </span>
                      {hasRoad && (
                        <Award
                          aria-label="Ruta Más Larga (+2 PV)"
                          className="h-3 w-3 text-[#7DD3FC]"
                        />
                      )}
                      {hasArmy && (
                        <Swords
                          aria-label="Gran Ejército (+2 PV)"
                          className="h-3 w-3 text-[#FCA5A5]"
                        />
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Docked 2-Dice Sub-Pill + Contextual Status Pill */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            {gameState.lastDice && (
              <div
                data-testid="dice-hud-badge"
                className={cn(
                  "pointer-events-auto flex items-center gap-1.5 rounded-full border-2 border-[#8C683E] bg-[#24160D]/95 px-2.5 py-1 shadow-lg",
                  isDiceBadgeRolling && "animate-dice-roll-ui border-[#F5C156]"
                )}
              >
                <DieFaceMiniSvg
                  value={gameState.lastDice[0]}
                  variant="ivory"
                  size={22}
                />
                <DieFaceMiniSvg
                  value={gameState.lastDice[1]}
                  variant="amber"
                  size={22}
                />
                <span
                  className={cn(
                    "pl-0.5 font-display text-sm font-extrabold",
                    gameState.lastDice[0] + gameState.lastDice[1] === 7
                      ? "text-[#FCA5A5]"
                      : "text-[#FCD34D]"
                  )}
                >
                  {gameState.lastDice[0] + gameState.lastDice[1]}
                </span>
              </div>
            )}

            <div
              data-testid="status-pill"
              className="pointer-events-auto flex items-center gap-2 rounded-full border-2 border-[#D2B68A] bg-[#FAF2E1]/95 px-3.5 py-1 text-xs font-bold text-[#23150D] shadow-lg backdrop-blur-sm"
            >
              <span
                className="inline-block h-2.5 w-2.5 rounded-full border border-black/20"
                style={{ backgroundColor: currentPlayer?.color }}
              />
              {statusText}
            </div>
          </div>

          {/* Admire Island Victory Ribbon */}
          {gameState.phase === "finished" && isAdmiringIsland && (
            <div className="pointer-events-auto mt-1 flex items-center gap-2 rounded-full border-2 border-[#DDA842] bg-[#24160D]/95 px-3.5 py-1 text-xs font-bold text-[#FCD34D] shadow-xl">
              <span>{statusText}</span>
              <Button
                type="button"
                size="sm"
                variant="gold"
                className="h-6 px-2.5 text-[10px]"
                onClick={() => setIsAdmiringIsland(false)}
              >
                Ver resumen
              </Button>
              <Button
                type="button"
                size="sm"
                variant="wood"
                className="h-6 px-2 text-[10px]"
                onClick={() => setGameState(null)}
              >
                Lobby
              </Button>
            </div>
          )}

          {/* Action Error or Urgent Discard / Steal Popover */}
          {actionError && (
            <div className="pointer-events-auto rounded-xl border border-[#E3A09E] bg-[#FBE6E5] px-3 py-1.5 text-xs font-semibold text-[#921D1A] shadow-lg">
              {actionError}
            </div>
          )}

          {pendingHumanDiscard > 0 && humanPlayer && (
            <div className="pointer-events-auto mt-1 w-72 space-y-2 rounded-2xl border-2 border-[#E3A09E] bg-[#FAF2E1]/95 p-3 text-xs text-[#23150D] shadow-2xl">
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
              <div className="pointer-events-auto mt-1 w-64 space-y-1.5 rounded-2xl border-2 border-[#E3A09E] bg-[#FAF2E1]/95 p-3 text-xs text-[#23150D] shadow-2xl">
                <div className="font-bold text-[#921D1A]">
                  Elige a quién robar 1 carta:
                </div>
                {gameState.stealCandidates.map((victimId) => {
                  const victim = gameState.players.find(
                    (p) => p.id === victimId
                  );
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

        {/* Top-Right Compact Circular Controls & Solana Wallet */}
        <div
          data-testid="top-right-controls"
          className="pointer-events-auto absolute right-3 top-3 z-20 flex items-center gap-2"
        >
          <WalletConnectButton />

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon"
                variant="wood"
                aria-label="Volver al Lobby"
                onClick={() => {
                  setGameState(null);
                  setBuildMode(null);
                  setActivePanel(null);
                  setIsAdmiringIsland(false);
                }}
                className="h-9 w-9 rounded-full"
              >
                <LayoutGrid className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Volver al Lobby</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon"
                variant="wood"
                aria-label="Pantalla completa"
                onClick={toggleFullscreen}
                className="h-9 w-9 rounded-full"
              >
                {isFullscreen ? (
                  <Minimize2 className="h-4 w-4" />
                ) : (
                  <Maximize2 className="h-4 w-4" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {isFullscreen ? "Salir de pantalla completa" : "Pantalla completa"}
            </TooltipContent>
          </Tooltip>
        </div>

        {/* Hearthsea-Style Slim Right Vertical Action Rail */}
        <div
          data-testid="right-action-rail"
          className="pointer-events-auto absolute right-3 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-2"
        >
          {/* 1. Primary Brushed-Gold Turn Button (Roll or End Turn) */}
          <button
            type="button"
            disabled={canRoll ? false : !canMainAct}
            onClick={() => {
              if (!currentPlayer) return;
              if (canRoll) {
                dispatchSafe({
                  type: "ROLL_DICE",
                  playerId: currentPlayer.id,
                });
              } else if (canMainAct) {
                setBuildMode(null);
                setActivePanel(null);
                dispatchSafe({
                  type: "END_TURN",
                  playerId: currentPlayer.id,
                });
              }
            }}
            className="flex w-[62px] flex-col items-center justify-center gap-1 rounded-2xl border-2 border-[#F5CF87] bg-gradient-to-b from-[#F2C675] via-[#DFA034] to-[#BD7011] py-2.5 text-[#1E120A] shadow-[0_10px_24px_rgba(8,4,1,0.55)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {canRoll ? (
              <Dices className="h-5 w-5" />
            ) : (
              <Check className="h-5 w-5" />
            )}
            <span className="text-[11px] font-extrabold leading-none">
              {canRoll ? "Tirar" : "Fin"}
            </span>
          </button>

          {/* 2. Construir Popover Trigger */}
          <button
            type="button"
            onClick={() =>
              setActivePanel((p) => (p === "build" ? null : "build"))
            }
            className={cn(
              "relative flex w-[62px] flex-col items-center justify-center gap-1 rounded-2xl border-2 py-2.5 text-[#FAF2E1] shadow-[0_10px_24px_rgba(8,4,1,0.5)] backdrop-blur-sm transition",
              activePanel === "build" || buildMode !== null
                ? "border-[#F5C156] bg-[#3A2213]/95 text-[#FCD34D]"
                : buildableCount > 0
                ? "border-[#DDA842] bg-[#2D1B0F]/95 text-[#FFF2CE] hover:bg-[#3A2213]"
                : "border-[#7D5A36]/85 bg-[#24160D]/90 hover:bg-[#342013]"
            )}
          >
            {buildableCount > 0 && (
              <span
                data-testid="buildable-count-badge"
                className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full border border-[#FFF8E6] bg-gradient-to-b from-[#FDE68A] to-[#D97706] px-1 text-[10px] font-extrabold text-[#1E120A] shadow-md"
              >
                {buildableCount}
              </span>
            )}
            <Hammer
              className={cn(
                "h-5 w-5",
                buildableCount > 0 && "text-[#FCD34D]"
              )}
            />
            <span className="text-[10px] font-bold leading-none">Construir</span>
          </button>

          {/* 3. Comerciar Trigger */}
          <button
            type="button"
            disabled={!canMainAct}
            onClick={() => {
              setActivePanel(null);
              setShowTradeModal(true);
            }}
            className="flex w-[62px] flex-col items-center justify-center gap-1 rounded-2xl border-2 border-[#7D5A36]/85 bg-[#24160D]/90 py-2.5 text-[#FAF2E1] shadow-[0_10px_24px_rgba(8,4,1,0.5)] backdrop-blur-sm transition hover:bg-[#342013] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <ArrowLeftRight className="h-5 w-5 text-[#F5C156]" />
            <span className="text-[10px] font-bold leading-none">Comerciar</span>
          </button>

          {/* 4. Voz IA Trigger */}
          <button
            type="button"
            onClick={() =>
              setActivePanel((p) => (p === "voice" ? null : "voice"))
            }
            className={cn(
              "flex w-[62px] flex-col items-center justify-center gap-1 rounded-2xl border-2 py-2.5 text-[#FAF2E1] shadow-[0_10px_24px_rgba(8,4,1,0.5)] backdrop-blur-sm transition",
              activePanel === "voice"
                ? "border-[#7DD3FC] bg-[#1E3548]/95"
                : "border-[#7D5A36]/85 bg-[#24160D]/90 hover:bg-[#342013]"
            )}
          >
            {voiceEnabled ? (
              <Volume2 className="h-5 w-5 text-[#7DD3FC]" />
            ) : (
              <VolumeX className="h-5 w-5 text-[#A48A6D]" />
            )}
            <span className="text-[10px] font-bold leading-none">Voz IA</span>
          </button>

          {/* 5. Bitácora Trigger */}
          <button
            type="button"
            onClick={() => setActivePanel((p) => (p === "log" ? null : "log"))}
            className={cn(
              "flex w-[62px] flex-col items-center justify-center gap-1 rounded-2xl border-2 py-2.5 text-[#FAF2E1] shadow-[0_10px_24px_rgba(8,4,1,0.5)] backdrop-blur-sm transition",
              activePanel === "log"
                ? "border-[#F5C156] bg-[#3A2213]/95"
                : "border-[#7D5A36]/85 bg-[#24160D]/90 hover:bg-[#342013]"
            )}
          >
            <ScrollText className="h-5 w-5 text-[#E8D5B3]" />
            <span className="text-[10px] font-bold leading-none">Bitácora</span>
          </button>
        </div>

        {/* Collectible Build Cards directly beside the Right Action Rail */}
        {activePanel === "build" && humanPlayer && (
          <BuildCardDeck
            player={humanPlayer}
            isHumanTurn={isHumanTurn}
            canMainAct={canMainAct}
            turnPhase={gameState.turnPhase}
            devDeckCount={gameState.devCardDeck.length}
            validRoadSpots={humanValidPlacements.edges.length}
            validSettlementSpots={humanValidPlacements.vertices.length}
            validCitySpots={humanValidPlacements.cityVertices.length}
            buildMode={buildMode}
            onSelectBuildMode={(mode) => {
              setBuildMode((m) => (m === mode ? null : mode));
              setActivePanel(null);
            }}
            onBuyDevCard={() => {
              dispatchSafe({
                type: "BUY_DEV_CARD",
                playerId: humanPlayer.id,
              });
              setActivePanel(null);
            }}
            onClose={() => setActivePanel(null)}
          />
        )}

        {/* Floating AI Voice Popover */}
        {activePanel === "voice" && (() => {
          const botPlayer = gameState.players.find((p) => p.isBot);
          const botAvatar =
            (botPlayer && playerAvatars[botPlayer.id]) ?? PRESET_CHARACTERS[3];
          return (
            <div className="pointer-events-auto absolute right-[82px] top-1/2 z-30 w-80 -translate-y-1/2 rounded-2xl border-2 border-[#8EC7DF] bg-[#F4F8FB]/95 p-3.5 text-[#253B4B] shadow-2xl backdrop-blur-md">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AvatarPortrait
                    appearance={botAvatar.appearance}
                    size="sm"
                    ringColor={botPlayer?.color ?? botAvatar.pieceColor}
                    title={botPlayer?.name ?? botAvatar.name}
                  />
                  <div>
                    <div className="text-xs font-extrabold text-[#1E3548]">
                      {botPlayer?.name ?? botAvatar.name}
                    </div>
                    <Badge variant="ocean" className="mt-0.5 py-0 text-[9px]">
                      Voz IA · ElevenLabs
                    </Badge>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-6 w-6"
                    onClick={() => setVoiceEnabled((v) => !v)}
                    title={voiceEnabled ? "Silenciar voz" : "Activar voz"}
                  >
                    {voiceEnabled ? (
                      <Volume2 className="h-3.5 w-3.5 text-[#1E56B0]" />
                    ) : (
                      <VolumeX className="h-3.5 w-3.5 text-[#7A6A5B]" />
                    )}
                  </Button>
                  <button
                    type="button"
                    aria-label="Cerrar panel de voz"
                    onClick={() => setActivePanel(null)}
                    className="rounded-md p-1 text-[#5E768A] hover:bg-[#E2EFF6]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <p className="rounded-xl border border-[#CFE3EE] bg-white px-3 py-2 text-xs italic leading-relaxed">
                &ldquo;{botQuote}&rdquo;
              </p>
            </div>
          );
        })()}

        {/* Floating Activity Log Popover */}
        {activePanel === "log" && (
          <div className="pointer-events-auto absolute right-[82px] top-1/2 z-30 w-80 -translate-y-1/2 rounded-2xl border-2 border-[#D2B68A] bg-[#FAF2E1]/95 p-3.5 text-[#23150D] shadow-2xl backdrop-blur-md">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-extrabold uppercase tracking-wider text-[#5A402C]">
                Bitácora de Partida
              </span>
              <button
                type="button"
                aria-label="Cerrar bitácora"
                onClick={() => setActivePanel(null)}
                className="rounded-md p-1 text-[#7A5D44] hover:bg-[#EAD8B8]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <ScrollArea className="h-60">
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
          </div>
        )}

        {showTradeModal && currentPlayer && (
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

        {gameState.phase === "finished" && !isAdmiringIsland && (
          <VictoryModal
            state={gameState}
            playerAvatars={playerAvatars}
            matchPda={matchMeta?.matchPda}
            stakeLamports={matchMeta?.stakeLamports}
            onAdmireIsland={() => setIsAdmiringIsland(true)}
            onPlayAgain={() => {
              if (matchConfig) {
                handleStartMatch({
                  mode: matchConfig.mode,
                  players: matchConfig.players,
                  avatars: matchConfig.avatars,
                  matchPda: matchMeta?.matchPda,
                  stakeLamports: matchMeta?.stakeLamports,
                });
              }
            }}
            onRestart={() => {
              setGameState(null);
              setMatchMeta(null);
              setBuildMode(null);
              setActivePanel(null);
              setIsAdmiringIsland(false);
            }}
          />
        )}
      </div>
    </TooltipProvider>
  );
}
