"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeftRight,
  BrickWall,
  Castle,
  Dices,
  ExternalLink,
  Flower2,
  Home,
  Mountain,
  Route,
  Trees,
  Volume2,
  VolumeX,
  Wheat,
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
import { cn } from "@/lib/utils";

const RESOURCE_CARD_STYLES: Record<
  Resource,
  { bg: string; border: string; text: string; iconBg: string }
> = {
  wood: {
    bg: "bg-[#E2F1E6]",
    border: "border-[#91C4A1]",
    text: "text-[#194D2B]",
    iconBg: "bg-[#236B3B] text-[#FAF2E1]",
  },
  brick: {
    bg: "bg-[#FAE6DF]",
    border: "border-[#DFA28E]",
    text: "text-[#802F17]",
    iconBg: "bg-[#B6492D] text-[#FAF2E1]",
  },
  wheat: {
    bg: "bg-[#FCF0CD]",
    border: "border-[#E4BD63]",
    text: "text-[#7A510A]",
    iconBg: "bg-[#D49B27] text-[#23150D]",
  },
  sheep: {
    bg: "bg-[#ECF7DF]",
    border: "border-[#AED185]",
    text: "text-[#3D6617]",
    iconBg: "bg-[#659E31] text-[#FAF2E1]",
  },
  ore: {
    bg: "bg-[#EAEDF2]",
    border: "border-[#B4BCC9]",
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
      } else if (
        botAction.type === "BUILD_SETTLEMENT" &&
        next.phase !== "setup"
      ) {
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
    <TooltipProvider delayDuration={200}>
      <div className="min-h-screen text-[#FAF2E1]">
        {/* Artisanal Walnut Top Navigation */}
        <header className="sticky top-0 z-30 border-b border-[#543824] bg-[#21140C]/95 shadow-md backdrop-blur-md">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#F5CF87] bg-gradient-to-br from-[#F2C675] to-[#C97A16] font-display text-lg font-extrabold text-[#1E120A] shadow-sm">
                K
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-display text-base font-extrabold tracking-tight text-[#FAF2E1]">
                    Katan
                  </span>
                  <Badge variant="gold" className="py-0 text-[10px]">
                    Solana Devnet
                  </Badge>
                </div>
                {gameState && (
                  <div className="text-[11px] font-medium text-[#D8BE95]">
                    {gameState.mode === "quick"
                      ? "Rápido · 5 PV"
                      : "Clásico · 10 PV"}{" "}
                    · Turno {gameState.turn}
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
                  className="hidden items-center gap-1.5 rounded-lg border border-[#4D8B64] bg-[#1E442D] px-3 py-1.5 text-xs font-semibold text-[#D6F5E0] transition hover:bg-[#275A3C] sm:inline-flex"
                >
                  Escrow:{" "}
                  {gameState.stakeLamports
                    ? `${lamportsToSol(gameState.stakeLamports)} SOL`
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
                    setBuildMode(null);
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
                            gameState.vertices[vid]?.ownerId ===
                            currentPlayer?.id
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

                {/* Resource Hand Card Dock */}
                {humanPlayer && (
                  <Card>
                    <CardHeader className="pb-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <CardTitle className="text-sm uppercase tracking-wider text-[#5A402C]">
                          Tu Mano de Recursos ({humanPlayer.name})
                        </CardTitle>
                        {gameState.lastDice && (
                          <Badge variant="gold" className="text-xs">
                            <Dices className="h-3.5 w-3.5" />
                            Dados: {gameState.lastDice[0]} +{" "}
                            {gameState.lastDice[1]} ={" "}
                            {gameState.lastDice[0] + gameState.lastDice[1]}
                          </Badge>
                        )}
                      </div>
                    </CardHeader>
                    <CardContent>
                      <div className="grid grid-cols-5 gap-2.5">
                        {RESOURCES.map((res) => {
                          const style = RESOURCE_CARD_STYLES[res];
                          return (
                            <div
                              key={res}
                              className={cn(
                                "flex flex-col items-center rounded-xl border-2 px-2 py-2.5 text-center shadow-xs transition-transform hover:-translate-y-0.5",
                                style.bg,
                                style.border
                              )}
                            >
                              <div
                                className={cn(
                                  "mb-1.5 flex h-7 w-7 items-center justify-center rounded-full shadow-xs",
                                  style.iconBg
                                )}
                              >
                                <ResourceIcon resource={res} />
                              </div>
                              <div
                                className={cn(
                                  "text-[11px] font-bold tracking-tight",
                                  style.text
                                )}
                              >
                                {RESOURCE_LABELS_ES[res]}
                              </div>
                              <div className="mt-0.5 font-display text-2xl font-extrabold leading-none text-[#23150D]">
                                {humanPlayer.resources[res]}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </CardContent>
                  </Card>
                )}
              </div>

              <aside className="space-y-4 lg:col-span-4">
                {/* Turn, Dice & Build Controls */}
                <Card>
                  <CardHeader className="pb-3">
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
                      <Badge
                        variant={
                          gameState.phase === "robber"
                            ? "destructive"
                            : gameState.phase === "main"
                            ? "forest"
                            : "ocean"
                        }
                      >
                        {gameState.phase === "setup" && "Fase Inicial"}
                        {gameState.phase === "roll" && "Tirar Dados"}
                        {gameState.phase === "main" && "Construcción"}
                        {gameState.phase === "robber" && "Mover Ladrón"}
                        {gameState.phase === "finished" && "Finalizada"}
                      </Badge>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        variant="gold"
                        disabled={
                          gameState.phase !== "roll" ||
                          Boolean(currentPlayer?.isBot)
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
                      >
                        <Dices className="h-4 w-4" />
                        Tirar Dados
                      </Button>

                      <Button
                        type="button"
                        variant="secondary"
                        disabled={
                          gameState.phase !== "main" ||
                          Boolean(currentPlayer?.isBot)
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
                      >
                        Terminar Turno
                      </Button>
                    </div>

                    <Separator />

                    {/* Build & Trade Toolbar */}
                    <div className="grid grid-cols-2 gap-2">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant={buildMode === "road" ? "gold" : "secondary"}
                            disabled={
                              gameState.phase !== "main" ||
                              Boolean(currentPlayer?.isBot) ||
                              !currentPlayer ||
                              !hasCost(
                                currentPlayer.resources,
                                BUILD_COSTS.road
                              )
                            }
                            onClick={() =>
                              setBuildMode((m) => (m === "road" ? null : "road"))
                            }
                            className="h-auto justify-between px-3 py-2 text-xs"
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
                              buildMode === "settlement" ? "gold" : "secondary"
                            }
                            disabled={
                              gameState.phase !== "main" ||
                              Boolean(currentPlayer?.isBot) ||
                              !currentPlayer ||
                              !hasCost(
                                currentPlayer.resources,
                                BUILD_COSTS.settlement
                              )
                            }
                            onClick={() =>
                              setBuildMode((m) =>
                                m === "settlement" ? null : "settlement"
                              )
                            }
                            className="h-auto justify-between px-3 py-2 text-xs"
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
                          Costo: 1 Madera + 1 Ladrillo + 1 Trigo + 1 Oveja (1 PV)
                        </TooltipContent>
                      </Tooltip>

                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant={buildMode === "city" ? "gold" : "secondary"}
                            disabled={
                              gameState.phase !== "main" ||
                              Boolean(currentPlayer?.isBot) ||
                              !currentPlayer ||
                              !hasCost(
                                currentPlayer.resources,
                                BUILD_COSTS.city
                              )
                            }
                            onClick={() =>
                              setBuildMode((m) => (m === "city" ? null : "city"))
                            }
                            className="h-auto justify-between px-3 py-2 text-xs"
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
                            disabled={
                              gameState.phase !== "main" ||
                              Boolean(currentPlayer?.isBot)
                            }
                            onClick={() => setShowTradeModal(true)}
                            className="h-auto justify-center gap-1.5 px-3 py-2 text-xs font-bold"
                          >
                            <ArrowLeftRight className="h-3.5 w-3.5 text-[#C97A16]" />
                            Comerciar
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          Banco 4:1 o trueque directo sellado en Solana
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  </CardContent>
                </Card>

                {/* AI Voice Copilot Card */}
                <Card className="border-[#8EC7DF] bg-[#F4F8FB]">
                  <CardHeader className="pb-2">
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
                        className="h-7 w-7"
                      >
                        {voiceEnabled ? (
                          <Volume2 className="h-4 w-4 text-[#1E56B0]" />
                        ) : (
                          <VolumeX className="h-4 w-4 text-[#7A6A5B]" />
                        )}
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <p className="rounded-lg border border-[#CFE3EE] bg-white/80 px-3 py-2 text-xs italic leading-relaxed text-[#253B4B]">
                      &ldquo;{botQuote}&rdquo;
                    </p>
                  </CardContent>
                </Card>

                {/* Scoreboard */}
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-xs uppercase tracking-wider text-[#5A402C]">
                      Marcador (Meta: {gameState.targetVp} PV)
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {gameState.players.map((p) => {
                      const pct = Math.min(
                        100,
                        Math.round((p.victoryPoints / gameState.targetVp) * 100)
                      );
                      return (
                        <div key={p.id}>
                          <div className="mb-1.5 flex items-center justify-between text-xs">
                            <span className="flex items-center gap-2 font-bold text-[#23150D]">
                              <span
                                className="inline-block h-3 w-3 rounded-full border border-black/15"
                                style={{ backgroundColor: p.color }}
                              />
                              {p.name}
                            </span>
                            <Badge variant="gold">
                              {p.victoryPoints} / {gameState.targetVp} PV
                            </Badge>
                          </div>
                          <Progress value={pct} indicatorColor={p.color} />
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>

                {/* Activity Log */}
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-xs uppercase tracking-wider text-[#5A402C]">
                      Bitácora de Partida
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ScrollArea className="h-40">
                      <div className="space-y-1.5 text-xs">
                        {gameState.log.map((entry) => (
                          <div
                            key={entry.id}
                            className="rounded-lg border border-[#E2CDA7] bg-[#F3E4C8] px-2.5 py-1.5 text-[#3D291A]"
                          >
                            <span className="font-bold text-[#1E120A]">
                              {entry.actorName}:
                            </span>{" "}
                            {entry.message}
                          </div>
                        ))}
                      </div>
                    </ScrollArea>
                  </CardContent>
                </Card>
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
    </TooltipProvider>
  );
}
