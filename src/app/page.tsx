"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeftRight,
  Castle,
  Dices,
  ExternalLink,
  Home,
  Route,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  applyAction,
  createInitialState,
  getBotNextAction,
  getValidPlacements,
} from "@/components/board/demoMockEngine";
import { HexBoard } from "@/components/board/HexBoard";
import { MatchLobby } from "@/components/lobby/MatchLobby";
import { TradeModal } from "@/components/modals/TradeModal";
import { VictoryModal } from "@/components/modals/VictoryModal";
import { WalletConnectButton } from "@/components/providers/SolanaWalletProvider";
import {
  BUILD_COSTS,
  GameMode,
  GameState,
  PlayerConfig,
  RESOURCE_LABELS_ES,
  RESOURCES,
  Resource,
} from "@/game/types";
import { getExplorerAddressUrl, lamportsToSol } from "@/lib/solana";

function speakSpanish(text: string, enabled: boolean) {
  if (!enabled || typeof window === "undefined" || !("speechSynthesis" in window)) {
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

export default function HomePage() {
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [buildMode, setBuildMode] = useState<
    "settlement" | "road" | "city" | null
  >(null);
  const [showTradeModal, setShowTradeModal] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [botQuote, setBotQuote] = useState<string>(
    "Listo para negociar trueques cuando empiece la partida."
  );

  const currentPlayer = gameState
    ? gameState.players[gameState.currentPlayerIndex]
    : null;
  const humanPlayer = gameState?.players[0] ?? null;

  const interactionMode = useMemo(() => {
    if (!gameState || !currentPlayer || currentPlayer.isBot) return null;
    if (gameState.phase === "robber") return "robber";
    if (gameState.phase === "setup") {
      const valid = getValidPlacements(gameState, currentPlayer.id);
      if (valid.vertices.length > 0) return "settlement";
      if (valid.edges.length > 0) return "road";
      return null;
    }
    if (gameState.phase === "main") return buildMode;
    return null;
  }, [gameState, currentPlayer, buildMode]);

  const validPlacements = useMemo(() => {
    if (!gameState || !currentPlayer) return { vertices: [], edges: [] };
    return getValidPlacements(gameState, currentPlayer.id);
  }, [gameState, currentPlayer]);

  // Execute bot turns cleanly when active player is a bot
  useEffect(() => {
    if (!gameState || !currentPlayer?.isBot || gameState.phase === "finished") {
      return;
    }

    const timer = setTimeout(() => {
      const botAction = getBotNextAction(gameState);
      if (!botAction) return;

      const next = applyAction(gameState, botAction);
      setGameState(next);

      let spoken: string | null = null;
      if (botAction.type === "UPGRADE_CITY") {
        spoken = "Mejoré mi poblado a ciudad. Estoy más cerca de ganar.";
      } else if (botAction.type === "BUILD_SETTLEMENT" && next.phase !== "setup") {
        spoken = "Construí un nuevo poblado en el tablero.";
      } else if (botAction.type === "ROLL_DICE" && next.lastDice) {
        const sum = next.lastDice[0] + next.lastDice[1];
        spoken =
          sum === 7
            ? "Salió siete. Voy a mover al ladrón."
            : `Saqué un ${sum} en los dados.`;
      }

      if (spoken) {
        setBotQuote(spoken);
        speakSpanish(spoken, voiceEnabled);
      }
    }, 550);

    return () => clearTimeout(timer);
  }, [gameState, currentPlayer, voiceEnabled]);

  function handleStartMatch(params: {
    mode: GameMode;
    players: PlayerConfig[];
    matchPda?: string;
    stakeLamports?: number;
    txSignature?: string;
  }) {
    const initial = createInitialState(params.mode, params.players, {
      matchPda: params.matchPda,
      stakeLamports: params.stakeLamports,
    });
    setGameState(initial);
    setBuildMode(null);
    const intro =
      "Partida iniciada. Coloquen sus primeros poblados y caminos.";
    setBotQuote(intro);
    speakSpanish(intro, voiceEnabled);
  }

  function hasCost(
    resources: Record<Resource, number>,
    cost: Partial<Record<Resource, number>>
  ): boolean {
    return Object.entries(cost).every(
      ([res, amt]) => resources[res as Resource] >= (amt ?? 0)
    );
  }

  return (
    <div className="min-h-screen bg-obsidian text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-obsidian/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 font-black text-slate-950">
              K
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-white">
                Katan <span className="text-xs font-normal text-amber-400">Solana Devnet</span>
              </div>
              {gameState && (
                <div className="text-[11px] text-slate-400">
                  {gameState.mode === "quick" ? "Rápido · 5 PV" : "Clásico · 10 PV"} · Turno{" "}
                  {gameState.turn}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {gameState?.matchPda && (
              <a
                href={getExplorerAddressUrl(gameState.matchPda)}
                target="_blank"
                rel="noreferrer"
                className="hidden items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 sm:inline-flex"
              >
                Escrow: {gameState.stakeLamports ? `${lamportsToSol(gameState.stakeLamports)} SOL` : "Activo"}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            {gameState && (
              <button
                type="button"
                onClick={() => {
                  setGameState(null);
                  setBuildMode(null);
                }}
                className="rounded-lg border border-slate-700 bg-surface px-3 py-2 text-xs font-semibold text-slate-300 hover:border-slate-500"
              >
                Lobby
              </button>
            )}
            <WalletConnectButton />
          </div>
        </div>
      </header>

      {!gameState ? (
        <MatchLobby onStartMatch={handleStartMatch} />
      ) : (
        <main className="mx-auto max-w-7xl px-4 py-5">
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-8">
              <HexBoard
                state={gameState}
                interactionMode={interactionMode}
                validVertices={
                  interactionMode === "city"
                    ? validPlacements.vertices.filter(
                        (vid) =>
                          gameState.vertices[vid]?.ownerId === currentPlayer?.id
                      )
                    : interactionMode === "settlement"
                    ? validPlacements.vertices.filter(
                        (vid) => gameState.vertices[vid]?.ownerId === null
                      )
                    : []
                }
                validEdges={validPlacements.edges}
                onVertexClick={(vertexId) => {
                  if (!currentPlayer) return;
                  if (interactionMode === "city") {
                    setGameState(
                      applyAction(gameState, {
                        type: "UPGRADE_CITY",
                        playerId: currentPlayer.id,
                        vertexId,
                      })
                    );
                    setBuildMode(null);
                  } else if (interactionMode === "settlement") {
                    setGameState(
                      applyAction(gameState, {
                        type: "BUILD_SETTLEMENT",
                        playerId: currentPlayer.id,
                        vertexId,
                      })
                    );
                    setBuildMode(null);
                  }
                }}
                onEdgeClick={(edgeId) => {
                  if (!currentPlayer) return;
                  setGameState(
                    applyAction(gameState, {
                      type: "BUILD_ROAD",
                      playerId: currentPlayer.id,
                      edgeId,
                    })
                  );
                  setBuildMode(null);
                }}
                onHexClick={(hexId) => {
                  if (!currentPlayer) return;
                  setGameState(
                    applyAction(gameState, {
                      type: "MOVE_ROBBER",
                      playerId: currentPlayer.id,
                      hexId,
                    })
                  );
                }}
              />

              {/* Resource Hand Dock */}
              {humanPlayer && (
                <div className="rounded-2xl border border-slate-800 bg-panel p-4">
                  <div className="mb-2 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-400">
                    <span>Tu Mano de Recursos ({humanPlayer.name})</span>
                    {gameState.lastDice && (
                      <span className="rounded-md bg-surface px-2.5 py-1 text-amber-300">
                        Últimos dados: {gameState.lastDice[0]} +{" "}
                        {gameState.lastDice[1]} ={" "}
                        {gameState.lastDice[0] + gameState.lastDice[1]}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-5 gap-2">
                    {RESOURCES.map((res) => (
                      <div
                        key={res}
                        className="rounded-xl border border-slate-800 bg-obsidian/80 p-2.5 text-center"
                      >
                        <div className="text-[11px] font-medium text-slate-400">
                          {RESOURCE_LABELS_ES[res]}
                        </div>
                        <div className="mt-1 text-xl font-bold text-white">
                          {humanPlayer.resources[res]}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <aside className="space-y-4 lg:col-span-4">
              {/* Turn & Dice Controls */}
              <div className="rounded-2xl border border-slate-800 bg-panel p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-slate-500">
                      Turno Actual
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-base font-bold text-white">
                      <span
                        className="inline-block h-3 w-3 rounded-full"
                        style={{ backgroundColor: currentPlayer?.color }}
                      />
                      {currentPlayer?.name}
                    </div>
                  </div>
                  <span className="rounded-full bg-surface px-3 py-1 text-xs font-semibold text-sky-300">
                    {gameState.phase === "setup" && "Fase Inicial"}
                    {gameState.phase === "roll" && "Tirar Dados"}
                    {gameState.phase === "main" && "Construcción"}
                    {gameState.phase === "robber" && "Mover Ladrón"}
                    {gameState.phase === "finished" && "Finalizada"}
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={
                      gameState.phase !== "roll" || Boolean(currentPlayer?.isBot)
                    }
                    onClick={() =>
                      currentPlayer &&
                      setGameState(
                        applyAction(gameState, {
                          type: "ROLL_DICE",
                          playerId: currentPlayer.id,
                        })
                      )
                    }
                    className="flex items-center justify-center gap-2 rounded-xl bg-amber-500 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Dices className="h-4 w-4" />
                    Tirar Dados
                  </button>

                  <button
                    type="button"
                    disabled={
                      gameState.phase !== "main" || Boolean(currentPlayer?.isBot)
                    }
                    onClick={() => {
                      if (!currentPlayer) return;
                      setBuildMode(null);
                      setGameState(
                        applyAction(gameState, {
                          type: "END_TURN",
                          playerId: currentPlayer.id,
                        })
                      );
                    }}
                    className="rounded-xl border border-slate-700 bg-surface py-2.5 text-xs font-semibold text-slate-200 hover:border-slate-500 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Terminar Turno
                  </button>
                </div>

                {/* Build & Trade Toolbar */}
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={
                      gameState.phase !== "main" ||
                      Boolean(currentPlayer?.isBot) ||
                      !currentPlayer ||
                      !hasCost(currentPlayer.resources, BUILD_COSTS.road)
                    }
                    onClick={() =>
                      setBuildMode((m) => (m === "road" ? null : "road"))
                    }
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                      buildMode === "road"
                        ? "border-sky-400 bg-sky-500/20 text-white"
                        : "border-slate-800 bg-obsidian text-slate-300 disabled:opacity-40"
                    }`}
                  >
                    <span className="flex items-center gap-1.5 font-semibold">
                      <Route className="h-3.5 w-3.5 text-sky-400" />
                      Camino
                    </span>
                    <span className="text-[10px] text-slate-400">1M 1L</span>
                  </button>

                  <button
                    type="button"
                    disabled={
                      gameState.phase !== "main" ||
                      Boolean(currentPlayer?.isBot) ||
                      !currentPlayer ||
                      !hasCost(currentPlayer.resources, BUILD_COSTS.settlement)
                    }
                    onClick={() =>
                      setBuildMode((m) =>
                        m === "settlement" ? null : "settlement"
                      )
                    }
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                      buildMode === "settlement"
                        ? "border-amber-400 bg-amber-500/20 text-white"
                        : "border-slate-800 bg-obsidian text-slate-300 disabled:opacity-40"
                    }`}
                  >
                    <span className="flex items-center gap-1.5 font-semibold">
                      <Home className="h-3.5 w-3.5 text-amber-400" />
                      Poblado
                    </span>
                    <span className="text-[10px] text-slate-400">1M 1L 1T 1O</span>
                  </button>

                  <button
                    type="button"
                    disabled={
                      gameState.phase !== "main" ||
                      Boolean(currentPlayer?.isBot) ||
                      !currentPlayer ||
                      !hasCost(currentPlayer.resources, BUILD_COSTS.city)
                    }
                    onClick={() =>
                      setBuildMode((m) => (m === "city" ? null : "city"))
                    }
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                      buildMode === "city"
                        ? "border-emerald-400 bg-emerald-500/20 text-white"
                        : "border-slate-800 bg-obsidian text-slate-300 disabled:opacity-40"
                    }`}
                  >
                    <span className="flex items-center gap-1.5 font-semibold">
                      <Castle className="h-3.5 w-3.5 text-emerald-400" />
                      Ciudad
                    </span>
                    <span className="text-[10px] text-slate-400">2T 3Mi</span>
                  </button>

                  <button
                    type="button"
                    disabled={
                      gameState.phase !== "main" || Boolean(currentPlayer?.isBot)
                    }
                    onClick={() => setShowTradeModal(true)}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-surface px-3 py-2 text-xs font-semibold text-slate-200 hover:border-amber-500/50 disabled:opacity-40"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5 text-amber-400" />
                    Comerciar
                  </button>
                </div>
              </div>

              {/* AI Voice Copilot Card */}
              <div className="rounded-2xl border border-sky-500/25 bg-panel p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-sky-300">
                    Rival IA por Voz (ElevenLabs Slot)
                  </span>
                  <button
                    type="button"
                    onClick={() => setVoiceEnabled((v) => !v)}
                    className="rounded-lg border border-slate-800 bg-obsidian p-1.5 text-slate-300 hover:text-white"
                    title={voiceEnabled ? "Silenciar voz" : "Activar voz"}
                  >
                    {voiceEnabled ? (
                      <Volume2 className="h-4 w-4 text-sky-400" />
                    ) : (
                      <VolumeX className="h-4 w-4 text-slate-500" />
                    )}
                  </button>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-300">
                  &ldquo;{botQuote}&rdquo;
                </p>
              </div>

              {/* Scoreboard */}
              <div className="rounded-2xl border border-slate-800 bg-panel p-4">
                <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Marcador (Meta: {gameState.targetVp} PV)
                </h2>
                <div className="space-y-2.5">
                  {gameState.players.map((p) => {
                    const pct = Math.min(
                      100,
                      Math.round((p.victoryPoints / gameState.targetVp) * 100)
                    );
                    return (
                      <div key={p.id}>
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-2 font-semibold text-white">
                            <span
                              className="inline-block h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: p.color }}
                            />
                            {p.name}
                          </span>
                          <span className="font-bold text-amber-300">
                            {p.victoryPoints} / {gameState.targetVp} PV
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-obsidian">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: p.color,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Activity Log */}
              <div className="rounded-2xl border border-slate-800 bg-panel p-4">
                <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Bitácora de Partida
                </h2>
                <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1 text-xs">
                  {gameState.log.map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-lg bg-obsidian/70 px-2.5 py-1.5 text-slate-300"
                    >
                      <span className="font-semibold text-slate-100">
                        {entry.actorName}:
                      </span>{" "}
                      {entry.message}
                    </div>
                  ))}
                </div>
              </div>
            </aside>
          </div>
        </main>
      )}

      {showTradeModal && gameState && currentPlayer && (
        <TradeModal
          state={gameState}
          playerId={currentPlayer.id}
          onClose={() => setShowTradeModal(false)}
          onBankTrade={(give, want) =>
            setGameState(
              applyAction(gameState, {
                type: "BANK_TRADE",
                playerId: currentPlayer.id,
                giveResource: give,
                wantResource: want,
              })
            )
          }
          onSealedTrade={(
            giveResource,
            giveAmount,
            wantResource,
            wantAmount,
            tradePda
          ) => {
            setGameState(
              applyAction(gameState, {
                type: "PROPOSE_TRADE",
                playerId: currentPlayer.id,
                giveResource,
                giveAmount,
                wantResource,
                wantAmount,
                onChainTradePda: tradePda,
              })
            );
            const msg = tradePda
              ? "Trueque aceptado y sellado en Solana Devnet."
              : "Trueque ejecutado entre jugadores.";
            setBotQuote(msg);
            speakSpanish(msg, voiceEnabled);
          }}
        />
      )}

      {gameState?.phase === "finished" && (
        <VictoryModal
          state={gameState}
          onRestart={() => {
            setGameState(null);
            setBuildMode(null);
          }}
        />
      )}
    </div>
  );
}
