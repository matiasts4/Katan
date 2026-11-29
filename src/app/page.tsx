"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import {
  ArrowLeftRight,
  Award,
  Check,
  Dices,
  ExternalLink,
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
  Resource,
  ResourceHand,
  createEmptyHand,
  totalResources,
} from "@/game/types";
import { CharacterProfile, PRESET_CHARACTERS } from "@/lib/avatars";
import {
  arePlayerAtasInitialized,
  buildOnChain,
  BUILDING_COSTS,
  ensureRegisteredOnChain,
  fetchCatanPartida,
  hasEnoughOnChainBalance,
  readOnChainHand,
  repartirBatchOnChain,
  tradeWithBank,
  translateCatanError,
  type RepartirTransfer,
} from "@/lib/catan";
import {
  broadcastGameAction,
  fetchRoom,
  isLocalPlayersTurn,
  subscribeRoomState,
  syncRoomState,
} from "@/lib/multiplayer";
import type { RealtimeGameEvent } from "@/game/types";
import { RESOURCE_LABELS_ES } from "@/lib/gameLabels";
import { fetchMatchEscrow, getExplorerAddressUrl, lamportsToSol } from "@/lib/solana";
import { canAssignGuestWallet } from "@/lib/guestSeat";
import {
  botVoicePlayer,
  DEFAULT_BOT_VOICE_VOLUME,
  selectBotTurnSpeech,
} from "@/lib/botVoicePlayer";
import { cn } from "@/lib/utils";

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
    roomCode?: string;
    isRemote?: boolean;
  } | null>(null);
  const [buildMode, setBuildMode] = useState<
    "settlement" | "road" | "city" | null
  >(null);
  const [activePanel, setActivePanel] = useState<
    "voice" | "log" | null
  >(null);
  const [showTradeModal, setShowTradeModal] = useState(false);
  const [isAdmiringIsland, setIsAdmiringIsland] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [voiceVolume, setVoiceVolume] = useState(DEFAULT_BOT_VOICE_VOLUME);
  const [isBotSpeaking, setIsBotSpeaking] = useState(false);
  const [botQuote, setBotQuote] = useState<string>(
    "Listo para negociar trueques cuando empiece la partida."
  );
  const voiceEnabledRef = useRef(voiceEnabled);
  const lastSpokenBotTurnRef = useRef<string | null>(null);
  const [discardHand, setDiscardHand] = useState<ResourceHand>(createEmptyHand());
  const [actionError, setActionError] = useState<string | null>(null);
  const [isDiceBadgeRolling, setIsDiceBadgeRolling] = useState(false);

  // --- Solana on-chain: recursos como SPL tokens (catan_game) ---
  const wallet = useWallet();
  const { connection } = useConnection();
  const [onChainHand, setOnChainHand] = useState<ResourceHand | null>(null);
  const [onChainMsg, setOnChainMsg] = useState<string | null>(null);
  const [autoSignOnChain, setAutoSignOnChain] = useState(false);
  const [needsOnChainRegister, setNeedsOnChainRegister] = useState(false);
  const [isRegisteringOnChain, setIsRegisteringOnChain] = useState(false);
  const autoSignOnChainRef = useRef(autoSignOnChain);
  const catanAuthorityRef = useRef<string | null>(null);
  const registrationAttemptedRef = useRef<string | null>(null);
  const diceSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncingRef = useRef(false);
  // --- FASE 3: multijugador (host-autoritario) ---
  const roomSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gameStateRef = useRef<GameState | null>(null);
  gameStateRef.current = gameState;
  const dispatchSafeRef = useRef<typeof dispatchSafe | null>(null);
  const prevRollSeqRef = useRef(0);

  const currentPlayer = gameState
    ? gameState.players[gameState.currentPlayerIndex]
    : null;
  // HOST: jugador 0. REMOTO: el jugador cuya wallet coincide con la conectada.
  const humanPlayer = matchMeta?.isRemote
    ? gameState?.players.find(
        (p) => p.walletAddress === wallet.publicKey?.toBase58()
      ) ?? null
    : gameState?.players[0] ?? null;

  const isMultiplayerRoom = Boolean(matchMeta?.roomCode);
  const isHumanTurn = isLocalPlayersTurn({
    gameState,
    humanPlayerId: humanPlayer?.id ?? null,
    isMultiplayerRoom,
  });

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

  useEffect(() => {
    voiceEnabledRef.current = voiceEnabled;
    if (!voiceEnabled) {
      botVoicePlayer.stop();
      setIsBotSpeaking(false);
    }
  }, [voiceEnabled]);

  useEffect(() => () => botVoicePlayer.stop(), []);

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
    if (!gameState || !currentPlayer || !isHumanTurn) return null;

    if (
      gameState.phase === "playing" &&
      gameState.subPhase === "move_robber"
    ) {
      return "robber" as const;
    }

    if (
      gameState.phase === "playing" &&
      gameState.subPhase === "road_building"
    ) {
      return "road" as const;
    }

    if (gameState.phase === "setup") {
      return gameState.setupStep?.expecting === "settlement"
        ? ("settlement" as const)
        : ("road" as const);
    }

    if (
      gameState.phase === "playing" &&
      gameState.turnPhase === "main" &&
      gameState.subPhase === "none"
    ) {
      return buildMode;
    }

    return null;
  }, [gameState, currentPlayer, isHumanTurn, buildMode]);

  const validPlacements = useMemo(() => {
    if (!gameState || !currentPlayer || !isHumanTurn) {
      return { vertices: [], edges: [], cityVertices: [] };
    }
    return getValidPlacements(gameState, currentPlayer.id);
  }, [gameState, currentPlayer, isHumanTurn]);

  function dispatchSafe(action: Parameters<typeof applyAction>[1]) {
    const latest = gameStateRef.current;
    if (!latest) return;
    // FASE 3 — REMOTO: las jugadas viajan al host por broadcast; no se aplican localmente.
    if (matchMeta?.isRemote) {
      void sendRemoteAction(action);
      return latest; // truthy para limpiar UI optimista (el host sincroniza de vuelta)
    }
    try {
      setActionError(null);
      const next = applyAction(latest, action);
      gameStateRef.current = next;
      setGameState(next);
      // FASE 3 — HOST: sincroniza el estado a la sala (debounced)
      if (matchMeta?.roomCode && !matchMeta.isRemote) {
        scheduleRoomSync(matchMeta.roomCode, next);
      }
      void syncOnChainAfterAction(latest, next, action);
      return next;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Acción no válida.");
      return undefined;
    }
  }
  dispatchSafeRef.current = dispatchSafe;

  /** FASE 3: un jugador remoto envía su jugada al host. */
  async function sendRemoteAction(
    action: Parameters<typeof applyAction>[1]
  ) {
    if (!matchMeta?.roomCode || !wallet.publicKey) return;
    // Las construcciones y comercios 4:1 del remoto se firman on-chain desde SU navegador
    const isBuild =
      action.type === "BUILD_SETTLEMENT" ||
      action.type === "BUILD_CITY" ||
      action.type === "BUILD_ROAD" ||
      action.type === "BUY_DEV_CARD";
    const isBank4to1 =
      action.type === "BANK_TRADE" && action.giveAmount === 4;
    if (
      autoSignOnChainRef.current &&
      (isBuild || isBank4to1) &&
      gameStateRef.current?.phase === "playing"
    ) {
      try {
        const atasReady = await arePlayerAtasInitialized(
          connection,
          wallet.publicKey
        );
        if (!atasReady) {
          setNeedsOnChainRegister(true);
          setOnChainMsg("Activa tus cartas SPL para sincronizar esta jugada.");
        } else {
          const chainHand = await readOnChainHand(connection, wallet.publicKey);
          setOnChainHand(chainHand);
          if (action.type === "BANK_TRADE") {
            if (chainHand[action.giveResource] >= 4) {
              await tradeWithBank(
                connection,
                wallet,
                action.giveResource,
                action.receiveResource
              );
              setOnChainMsg("Comercio 4:1 ejecutado con tokens SPL on-chain ✅");
              await refreshOnChainHand();
            } else {
              setOnChainMsg("Sin saldo SPL suficiente para comercio 4:1.");
            }
          } else {
            const edificio =
              action.type === "BUILD_ROAD"
                ? "road"
                : action.type === "BUILD_SETTLEMENT"
                ? "settlement"
                : action.type === "BUILD_CITY"
                ? "city"
                : "dev_card";
            if (hasEnoughOnChainBalance(chainHand, BUILDING_COSTS[edificio])) {
              await buildOnChain(connection, wallet, edificio);
              setOnChainMsg("Construcción pagada con tokens on-chain ✅");
              await refreshOnChainHand();
            } else {
              setOnChainMsg("Sin saldo SPL suficiente en wallet para esta obra.");
            }
          }
        }
      } catch (err) {
        setOnChainMsg(translateCatanError(err));
      }
    }
    try {
      await broadcastGameAction(matchMeta.roomCode, {
        type: "GAME_ACTION",
        actorWallet: wallet.publicKey.toBase58(),
        action: action as unknown as Record<string, unknown>,
        sentAt: new Date().toISOString(),
      } as unknown as RealtimeGameEvent);
    } catch (err) {
      setActionError(
        "No se pudo enviar la jugada al anfitrión: " +
          (err instanceof Error ? err.message : String(err))
      );
    }
  }

  /** FASE 3: sync del host con debounce (evita spamear Supabase). */
  function scheduleRoomSync(code: string, next: GameState) {
    if (roomSyncTimerRef.current) {
      clearTimeout(roomSyncTimerRef.current);
    }
    roomSyncTimerRef.current = setTimeout(() => {
      void syncRoomState(code, next);
    }, 350);
  }

  // -------------------------------------------------------------------------
  // Sincronización con el contrato de recursos (catan_game, devnet)
  // -------------------------------------------------------------------------

  const hasActiveMatch = Boolean(gameState);
  const walletKey = wallet.publicKey?.toBase58() ?? null;

  useEffect(() => {
    autoSignOnChainRef.current = autoSignOnChain;
  }, [autoSignOnChain]);

  useEffect(() => {
    return () => {
      if (diceSyncTimerRef.current) {
        clearTimeout(diceSyncTimerRef.current);
      }
    };
  }, []);

  const refreshOnChainHand = useCallback(async () => {
    if (!wallet.publicKey) return;
    try {
      setOnChainHand(await readOnChainHand(connection, wallet.publicKey));
    } catch {
      // lectura silenciosa
    }
  }, [connection, wallet.publicKey]);

  async function handleManualRegisterOnChain() {
    if (!wallet.publicKey || isRegisteringOnChain) return;
    setIsRegisteringOnChain(true);
    try {
      const info = await fetchCatanPartida(connection);
      catanAuthorityRef.current = info?.authority ?? null;
      if (!info) {
        setOnChainMsg("Sin partida on-chain de recursos en devnet.");
        return;
      }
      await ensureRegisteredOnChain(connection, wallet);
      setNeedsOnChainRegister(false);
      await refreshOnChainHand();
      setOnChainMsg("Tus cartas SPL están listas en tu wallet ✅");
    } catch (err) {
      setNeedsOnChainRegister(true);
      setOnChainMsg(translateCatanError(err));
    } finally {
      setIsRegisteringOnChain(false);
    }
  }

  /**
   * Lee las cartas SPL de la wallet al iniciar partida.
   * Nunca reintenta firmar en bucle ante cada cambio de `gameState`: si falla o
   * auto-firma está desactivada, el jugador puede registrarlas manualmente cuando quiera.
   */
  useEffect(() => {
    if (!hasActiveMatch || !wallet.publicKey || !walletKey) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const info = await fetchCatanPartida(connection);
        if (cancelled) return;
        catanAuthorityRef.current = info?.authority ?? null;
        if (!info) {
          setOnChainMsg("Sin partida on-chain de recursos en devnet.");
          return;
        }
        const atasReady = await arePlayerAtasInitialized(
          connection,
          wallet.publicKey!
        );
        if (cancelled) return;
        await refreshOnChainHand();
        if (atasReady) {
          setNeedsOnChainRegister(false);
          setOnChainMsg(
            autoSignOnChain
              ? "Tus cartas SPL están listas en tu wallet ✅"
              : "Saldo SPL leído (auto-firma OFF)"
          );
          return;
        }
        setNeedsOnChainRegister(true);
        if (!autoSignOnChain) {
          setOnChainMsg("Demo local fluido (auto-firma OFF)");
          return;
        }
        if (registrationAttemptedRef.current === walletKey) {
          return;
        }
        registrationAttemptedRef.current = walletKey;
        await ensureRegisteredOnChain(connection, wallet);
        if (cancelled) return;
        setNeedsOnChainRegister(false);
        await refreshOnChainHand();
        setOnChainMsg("Tus cartas de Catán son tokens en tu wallet ✅");
      } catch (err) {
        if (cancelled) return;
        setNeedsOnChainRegister(true);
        setOnChainMsg(translateCatanError(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hasActiveMatch, walletKey, autoSignOnChain, wallet, connection, refreshOnChainHand]);

  /**
   * Ejecuta la sincronización SPL real cuando Auto-firma está activa:
   *  - Producción: empaqueta todas las entregas en 1 sola transacción (`repartirBatchOnChain`).
   *  - Construcciones / 4:1: valida antes que la wallet tenga tokens SPL suficientes.
   */
  async function runSyncOnChainAfterAction(
    prev: GameState,
    next: GameState,
    action: Parameters<typeof applyAction>[1]
  ) {
    if (
      !gameStateRef.current ||
      !wallet.publicKey ||
      !autoSignOnChainRef.current ||
      syncingRef.current
    ) {
      return;
    }
    syncingRef.current = true;
    try {
      if (!catanAuthorityRef.current) {
        catanAuthorityRef.current =
          (await fetchCatanPartida(connection))?.authority ?? null;
      }
      const isAuthority =
        catanAuthorityRef.current === wallet.publicKey.toBase58();

      // 1) Diferencias de recursos por jugador entre estados.
      const deltas = next.players
        .map((p) => {
          const before = prev.players.find((q) => q.id === p.id);
          if (!before || !p.walletAddress) return null;
          const diff: Array<[Resource, number]> = [];
          for (const r of ALL_RESOURCES) {
            const d = p.resources[r] - before.resources[r];
            if (d > 0) diff.push([r, d]);
          }
          return diff.length ? { wallet: p.walletAddress, diff } : null;
        })
        .filter((x): x is { wallet: string; diff: Array<[Resource, number]> } =>
          Boolean(x)
        );

      // 2) Producción → 1 sola transacción agrupada (solo si firma la autoridad).
      if (deltas.length > 0 && isAuthority) {
        const transfers: RepartirTransfer[] = [];
        for (const d of deltas) {
          try {
            const jugador = new PublicKey(d.wallet);
            for (const [resource, amount] of d.diff) {
              transfers.push({ jugador, resource, amount });
            }
          } catch {
            // Ignora jugadores sin publicKey válida (bots o aliases locales)
          }
        }
        if (transfers.length > 0) {
          try {
            const sig = await repartirBatchOnChain(connection, wallet, transfers);
            if (sig) {
              setOnChainMsg("Producción repartida en 1 firma on-chain ✅");
              await refreshOnChainHand();
            }
          } catch (err) {
            setOnChainMsg(translateCatanError(err));
          }
        }
      }

      // 3) Construcción del humano → pre-valida ATAs y saldo SPL antes de abrir Phantom.
      const isHumanBuild =
        (action.type === "BUILD_SETTLEMENT" ||
          action.type === "BUILD_CITY" ||
          action.type === "BUILD_ROAD" ||
          action.type === "BUY_DEV_CARD") &&
        action.playerId === humanPlayer?.id &&
        next.phase === "playing";
      if (isHumanBuild) {
        const before = prev.players.find((p) => p.id === humanPlayer!.id);
        const after = next.players.find((p) => p.id === humanPlayer!.id);
        const paid =
          before &&
          after &&
          totalResources(after.resources) < totalResources(before.resources);
        if (paid) {
          try {
            const atasReady = await arePlayerAtasInitialized(
              connection,
              wallet.publicKey
            );
            if (!atasReady) {
              setNeedsOnChainRegister(true);
              setOnChainMsg("Activa tus cartas SPL para pagar obras on-chain.");
            } else {
              const chainHand = await readOnChainHand(connection, wallet.publicKey);
              setOnChainHand(chainHand);
              const edificio =
                action.type === "BUILD_ROAD"
                  ? "road"
                  : action.type === "BUILD_SETTLEMENT"
                  ? "settlement"
                  : action.type === "BUILD_CITY"
                  ? "city"
                  : "dev_card";
              if (hasEnoughOnChainBalance(chainHand, BUILDING_COSTS[edificio])) {
                await buildOnChain(connection, wallet, edificio);
                setOnChainMsg("Construcción pagada con tokens on-chain ✅");
                await refreshOnChainHand();
              } else {
                setOnChainMsg("Sin saldo SPL suficiente en wallet para esta obra.");
              }
            }
          } catch (err) {
            setOnChainMsg(translateCatanError(err));
          }
        }
      }

      // 4) Comercio 4:1 con la banca → pre-valida saldo SPL antes de abrir Phantom.
      if (
        action.type === "BANK_TRADE" &&
        action.giveAmount === 4 &&
        action.playerId === humanPlayer?.id &&
        next.phase === "playing"
      ) {
        try {
          const atasReady = await arePlayerAtasInitialized(
            connection,
            wallet.publicKey
          );
          if (!atasReady) {
            setNeedsOnChainRegister(true);
            setOnChainMsg("Activa tus cartas SPL para comerciar on-chain.");
          } else {
            const chainHand = await readOnChainHand(connection, wallet.publicKey);
            setOnChainHand(chainHand);
            if (chainHand[action.giveResource] >= 4) {
              await tradeWithBank(
                connection,
                wallet,
                action.giveResource,
                action.receiveResource
              );
              setOnChainMsg("Comercio 4:1 ejecutado con tokens SPL on-chain ✅");
              await refreshOnChainHand();
            } else {
              setOnChainMsg("Sin saldo SPL suficiente para comercio 4:1.");
            }
          }
        } catch (err) {
          setOnChainMsg(translateCatanError(err));
        }
      }
    } finally {
      syncingRef.current = false;
    }
  }

  /**
   * Tras cada acción: si fue `ROLL_DICE`, espera 1.25s para que terminen de caer
   * los dados 3D antes de abrir cualquier firma Phantom.
   */
  function syncOnChainAfterAction(
    prev: GameState,
    next: GameState,
    action: Parameters<typeof applyAction>[1]
  ) {
    if (!wallet.publicKey || !autoSignOnChainRef.current) return;
    if (action.type === "ROLL_DICE") {
      if (diceSyncTimerRef.current) {
        clearTimeout(diceSyncTimerRef.current);
      }
      diceSyncTimerRef.current = setTimeout(() => {
        diceSyncTimerRef.current = null;
        void runSyncOnChainAfterAction(prev, next, action);
      }, 1250);
      return;
    }
    void runSyncOnChainAfterAction(prev, next, action);
  }

  // Execute Dev B AI turns smoothly whenever an AI player holds turn or discard obligation
  useEffect(() => {
    // FASE 3: solo el HOST corre los bots (los navegadores remotos solo renderizan)
    if (matchMeta?.isRemote) return;
    if (!gameState || gameState.phase === "finished") return;

    const botDiscardId = Object.keys(gameState.pendingDiscards).find((pid) => {
      const p = gameState.players.find((pl) => pl.id === pid);
      return p?.isBot && (gameState.pendingDiscards[pid] ?? 0) > 0;
    });

    const activePlayer = gameState.players[gameState.currentPlayerIndex];
    const actorBotId =
      botDiscardId ?? (activePlayer?.isBot ? activePlayer.id : null);
    if (!actorBotId) return;

    const delay = gameState.phase === "setup" ? 450 : 1150;
    const timer = setTimeout(() => {
      try {
        const decision = evaluateBotAction(gameState, actorBotId);
        const next = applyAction(gameState, decision.action);
        gameStateRef.current = next;
        setGameState(next);
        if (matchMeta?.roomCode && !matchMeta.isRemote) {
          scheduleRoomSync(matchMeta.roomCode, next);
        }

        if (decision.spanishLine && gameState.phase !== "setup") {
          setBotQuote(decision.spanishLine);
        }

        const turnKey = `${gameState.turnNumber}:${actorBotId}`;
        const speechPlan = selectBotTurnSpeech({
          actionType: decision.action.type,
          phaseBefore: gameState.phase,
          phaseAfter: next.phase,
          spanishLine: decision.spanishLine,
          turnKey,
          lastSpokenTurnKey: lastSpokenBotTurnRef.current,
          nowMs: Date.now(),
          lastSpokenAtMs: botVoicePlayer.getLastSpokenAt(),
          isCurrentlySpeaking: botVoicePlayer.isSpeaking(),
        });

        if (speechPlan.shouldSpeak) {
          if (speechPlan.markTurnSpoken) {
            lastSpokenBotTurnRef.current = turnKey;
          }
          setBotQuote(speechPlan.text);
          void botVoicePlayer.speak({
            state: next,
            eventType: speechPlan.eventType,
            spokenText: speechPlan.text,
            enabled: voiceEnabledRef.current,
            priority: speechPlan.priority,
            onSpeakingChange: setIsBotSpeaking,
          });
        }
      } catch {
        // Fallback: never freeze turn on transient bot edge state
      }
    }, delay);

    return () => clearTimeout(timer);
  }, [gameState, matchMeta?.isRemote, matchMeta?.roomCode]);

  // -------------------------------------------------------------------------
  // FASE 3 — HOST: recibe jugadas del jugador remoto y detecta su ingreso
  // -------------------------------------------------------------------------
  useEffect(() => {
    const code = matchMeta?.roomCode;
    if (!code || matchMeta.isRemote || !hasActiveMatch) return;

    const matchPda = matchMeta?.matchPda;

    // Wallets that joined the on-chain escrow, or null when there is none.
    // Throws when the escrow cannot be read, so the seat stays unassigned.
    const loadEscrowPlayers = async (): Promise<string[] | null> => {
      if (!matchPda) return null;
      const escrow = await fetchMatchEscrow(connection, wallet, matchPda);
      if (!escrow) throw new Error("escrow unavailable");
      const count = Number(escrow.playerCount ?? 0);
      const players = (escrow.players as Array<{ toBase58(): string }>) ?? [];
      return players.slice(0, count).map((p) => p.toBase58());
    };

    const assignGuestWallet = async (actorWallet: string): Promise<boolean> => {
      const current = gameStateRef.current;
      if (!current || !actorWallet) return false;
      const guest = current.players.find(
        (p) => p.id !== current.players[0]?.id && !p.isBot
      );
      if (!guest) return false;
      if (guest.walletAddress === actorWallet) return true;
      let escrowPlayers: string[] | null;
      try {
        escrowPlayers = await loadEscrowPlayers();
      } catch {
        return false; // retried by the join poll
      }
      // The seat is bound once; later PLAYER_JOINED messages cannot take it.
      const latest = gameStateRef.current;
      const latestGuest = latest?.players.find((p) => p.id === guest.id);
      if (!latest || !latestGuest) return false;
      if (!canAssignGuestWallet(latestGuest.walletAddress, actorWallet, escrowPlayers)) {
        return false;
      }
      const players = latest.players.map((p) =>
        p.id === guest.id ? { ...p, walletAddress: actorWallet } : p
      );
      const next = { ...latest, players };
      gameStateRef.current = next;
      setGameState(next);
      setMatchConfig((cfg) => (cfg ? { ...cfg, players } : cfg));
      void syncRoomState(code, next);
      return true;
    };

    // Canal unificado Broadcast + Postgres Changes para jugadas remotas e ingreso
    const dbSub = subscribeRoomState(code, {
      onGameAction: (envelope) => {
        const action = envelope.action as Parameters<typeof applyAction>[1];
        const current = gameStateRef.current;
        if (!current) return;
        // Solo aceptamos acciones del jugador remoto (valida su wallet contra
        // la wallet asignada al jugador en el estado del juego).
        const actor = current.players.find((p) => p.id === action.playerId);
        if (!actor || actor.walletAddress !== envelope.actorWallet) return;
        if (actor.id === current.players[0]?.id) return; // p1 = host local
        dispatchSafeRef.current?.(action);
      },
      onEvent: (event) => {
        if (event.event_type === "PLAYER_JOINED") {
          void assignGuestWallet(event.actor_wallet);
        }
      },
    });

    const checkJoinedEvents = async (): Promise<boolean> => {
      const current = gameStateRef.current;
      const guest = current?.players.find(
        (p) => p.id !== current.players[0]?.id && !p.isBot
      );
      if (guest?.walletAddress) return true;
      const data = await fetchRoom(code);
      // Oldest first: the real guest joins before anyone replaying the code.
      const joined = (data?.events ?? []).filter(
        (ev) => ev.event_type === "PLAYER_JOINED" && ev.actor_wallet
      );
      for (const ev of joined) {
        if (await assignGuestWallet(ev.actor_wallet)) return true;
      }
      return false;
    };

    void checkJoinedEvents();
    const pollTimer = setInterval(() => {
      void checkJoinedEvents().then((done) => {
        if (done) clearInterval(pollTimer);
      });
    }, 3000);

    return () => {
      clearInterval(pollTimer);
      dbSub.unsubscribe();
    };
    // connection/wallet are read through the closure on each join attempt.
  }, [matchMeta?.roomCode, matchMeta?.isRemote, matchMeta?.matchPda, hasActiveMatch]);

  // -------------------------------------------------------------------------
  // FASE 3 — REMOTO: el estado del juego llega desde Supabase en vivo
  // -------------------------------------------------------------------------
  useEffect(() => {
    const code = matchMeta?.roomCode;
    if (!code || !matchMeta.isRemote) return;

    const syncInitialRoom = async (): Promise<boolean> => {
      const data = await fetchRoom(code);
      if (data?.room?.state_json) {
        gameStateRef.current = data.room.state_json;
        setGameState(data.room.state_json);
        return true;
      }
      return false;
    };

    void syncInitialRoom();
    const retryTimer = setInterval(() => {
      if (gameStateRef.current) {
        clearInterval(retryTimer);
        return;
      }
      void syncInitialRoom().then((loaded) => {
        if (loaded) clearInterval(retryTimer);
      });
    }, 2500);

    const dbSub = subscribeRoomState(code, {
      onState: (state) => {
        clearInterval(retryTimer);
        gameStateRef.current = state;
        setGameState(state);
        // reset de UI derivada al cambiar el turno
        setBuildMode(null);
      },
      onStatus: (status) => {
        if (status === "finished") {
          setBotQuote("Partida finalizada.");
        }
      },
    });

    return () => {
      clearInterval(retryTimer);
      dbSub.unsubscribe();
    };
  }, [matchMeta?.roomCode, matchMeta?.isRemote]);

  function handleStartMatch(params: {
    mode: GameMode;
    players: PlayerConfig[];
    avatars?: Record<string, CharacterProfile>;
    matchPda?: string;
    stakeLamports?: number;
    roomCode?: string;
    joinedRemote?: boolean;
  }) {
    botVoicePlayer.stop();
    lastSpokenBotTurnRef.current = null;
    if (diceSyncTimerRef.current) {
      clearTimeout(diceSyncTimerRef.current);
      diceSyncTimerRef.current = null;
    }
    const shouldAutoSign = Boolean(params.matchPda);
    setAutoSignOnChain(shouldAutoSign);
    autoSignOnChainRef.current = shouldAutoSign;
    // FASE 3 — modo REMOTO: no creamos juego local; el estado llega por realtime.
    if (params.joinedRemote) {
      setMatchConfig({ mode: params.mode, players: params.players, avatars: params.avatars });
      setPlayerAvatars(params.avatars ?? {});
      gameStateRef.current = null;
      setGameState(null);
      setMatchMeta({
        matchPda: params.matchPda,
        stakeLamports: params.stakeLamports,
        roomCode: params.roomCode,
        isRemote: true,
      });
      setBuildMode(null);
      setActivePanel(null);
      setActionError(null);
      const intro = "Uniéndose a la sala… esperando el tablero del anfitrión.";
      setBotQuote(intro);
      return;
    }
    const initial = createInitialState(params.mode, params.players);
    setMatchConfig({
      mode: params.mode,
      players: params.players,
      avatars: params.avatars,
    });
    setPlayerAvatars(params.avatars ?? {});
    gameStateRef.current = initial;
    setGameState(initial);
    setMatchMeta({
      matchPda: params.matchPda,
      stakeLamports: params.stakeLamports,
      roomCode: params.roomCode,
      isRemote: false,
    });
    setBuildMode(null);
    setActivePanel(null);
    setIsAdmiringIsland(false);
    setDiscardHand(createEmptyHand());
    setActionError(null);
    prevRollSeqRef.current = 0;
    // FASE 3: el host publica el estado inicial de la sala
    if (params.roomCode) {
      void syncRoomState(params.roomCode, initial);
    }
    const intro =
      "Bienvenido a la isla de Katan. Coloca tu primer poblado para empezar.";
    setBotQuote(intro);
    if (initial.players.some((p) => p.isBot)) {
      void botVoicePlayer.speak({
        state: initial,
        eventType: "turn",
        spokenText: intro,
        enabled: voiceEnabledRef.current,
        priority: "normal",
        onSpeakingChange: setIsBotSpeaking,
      });
    }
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
    if (isMultiplayerRoom && !isHumanTurn) {
      return `Turno de ${currentPlayer.name} — esperando su jugada...`;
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
  }, [
    gameState,
    currentPlayer,
    pendingHumanDiscard,
    buildMode,
    isMultiplayerRoom,
    isHumanTurn,
  ]);

  const discardSelectedCount = totalResources(discardHand);

  if (!gameState) {
    // FASE 3 — REMOTO esperando el estado del host
    if (matchMeta?.isRemote) {
      return (
        <TooltipProvider delayDuration={200}>
          <div className="min-h-screen text-[#FAF2E1]">
            <header className="sticky top-0 z-30 border-b border-[#543824] bg-[#21140C]/95 shadow-md backdrop-blur-md">
              <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-2.5">
                <span className="font-display text-base font-extrabold tracking-tight">
                  Katan
                </span>
                <WalletConnectButton />
              </div>
            </header>
            <main className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-20 text-center">
              <div className="h-12 w-12 animate-spin rounded-full border-4 border-[#F2C675] border-t-transparent" />
              <h2 className="font-display text-xl font-extrabold">
                Uniéndose a la sala {matchMeta.roomCode}…
              </h2>
              <p className="text-sm text-[#DFC8A2]">
                Esperando el tablero del anfitrión. Si no carga en unos
                segundos, verifica el código de sala con quien creó la partida.
              </p>
            </main>
          </div>
        </TooltipProvider>
      );
    }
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
            if (!currentPlayer || !isHumanTurn) return;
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
            if (!currentPlayer || !isHumanTurn) return;
            dispatchSafe({
              type: "BUILD_ROAD",
              playerId: currentPlayer.id,
              edgeId,
            });
            setBuildMode(null);
          }}
          onHexClick={(hexId) => {
            if (!currentPlayer || !isHumanTurn) return;
            dispatchSafe({
              type: "MOVE_ROBBER",
              playerId: currentPlayer.id,
              hexId,
            });
          }}
          overlaySlot={
            humanPlayer ? (
              <div
                data-testid="bottom-tabletop-dock"
                className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2 pb-2.5 pl-[62px] pr-3 lg:flex-row lg:items-end lg:justify-between lg:gap-4 lg:pl-[74px] lg:pr-4"
              >
                <div
                  data-testid="onchain-hand"
                  className="pointer-events-auto flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border-2 border-[#D2B68A] bg-[#FAF2E1]/95 px-3 py-1.5 text-[11px] font-semibold text-[#543824] shadow-lg"
                >
                  <span className="text-[#921D1A]">⛓ Cartas en tu wallet:</span>
                  {onChainHand
                    ? ALL_RESOURCES.map((r) => (
                        <span key={r} data-testid={`onchain-${r}`}>
                          {RESOURCE_LABELS_ES[r]} {onChainHand[r]}
                        </span>
                      ))
                    : "conecta tu Phantom…"}
                  {onChainMsg && (
                    <span className="text-[#7A5A2E]" title={onChainMsg}>
                      · {onChainMsg.slice(0, 46)}
                    </span>
                  )}
                  <button
                    type="button"
                    data-testid="toggle-autosign-onchain"
                    onClick={() => setAutoSignOnChain((v) => !v)}
                    className={cn(
                      "rounded-md border px-1.5 py-0.5 text-[10px] font-bold transition",
                      autoSignOnChain
                        ? "border-[#2D6A4F] bg-[#D8F3DC] text-[#1B4332]"
                        : "border-[#C8B294] bg-[#EFE3CC] text-[#6E5238]"
                    )}
                    title="Activa o desactiva las firmas automáticas en Phantom para cartas SPL"
                  >
                    Auto-firma: {autoSignOnChain ? "ON" : "OFF"}
                  </button>
                  {wallet.publicKey && needsOnChainRegister && (
                    <button
                      type="button"
                      data-testid="register-spl-atas"
                      disabled={isRegisteringOnChain}
                      onClick={() => void handleManualRegisterOnChain()}
                      className="rounded-md border border-[#921D1A] bg-[#FBE6E5] px-1.5 py-0.5 text-[10px] font-bold text-[#921D1A] hover:bg-[#F7D1CE] disabled:opacity-50"
                    >
                      {isRegisteringOnChain ? "Registrando..." : "Activar cartas SPL"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="underline decoration-dotted"
                    title="Actualizar cartas SPL en wallet"
                    onClick={() => void refreshOnChainHand()}
                  >
                    ↻
                  </button>
                </div>

                <PlayerCardHand
                  key={`${matchConfig?.mode ?? "q"}-${gameState.seed}`}
                  embedded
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

                <div className="hidden h-24 w-px shrink-0 self-end bg-gradient-to-b from-transparent via-[#DDA842]/50 to-transparent lg:block" />

                <BuildCardDeck
                  variant="dock"
                  player={humanPlayer}
                  isHumanTurn={isHumanTurn}
                  canMainAct={canMainAct}
                  turnPhase={gameState.turnPhase}
                  devDeckCount={gameState.devCardDeck.length}
                  validRoadSpots={humanValidPlacements.edges.length}
                  validSettlementSpots={humanValidPlacements.vertices.length}
                  validCitySpots={humanValidPlacements.cityVertices.length}
                  buildMode={buildMode}
                  onSelectBuildMode={(mode) =>
                    setBuildMode((m) => (m === mode ? null : mode))
                  }
                  onBuyDevCard={() =>
                    dispatchSafe({
                      type: "BUY_DEV_CARD",
                      playerId: humanPlayer.id,
                    })
                  }
                />
              </div>
            ) : undefined
          }
        />

        {/* Top-Left Compact Escrow & Bot Voice Micro-Status */}
        <div className="pointer-events-none absolute left-3 top-3 z-20 flex max-w-[230px] flex-col gap-1.5">
          {matchMeta?.roomCode && !matchMeta.isRemote && (
            <div className="pointer-events-auto inline-flex items-center gap-1.5 self-start rounded-full border border-[#D2B68A] bg-[#3B2618]/90 px-3 py-1 text-[11px] font-bold tracking-widest text-[#F8E4C0] shadow-md backdrop-blur-sm">
              SALA {matchMeta.roomCode} — comparte el código
            </div>
          )}
          {matchMeta?.roomCode && matchMeta.isRemote && (
            <div className="pointer-events-auto inline-flex items-center gap-1.5 self-start rounded-full border border-[#4D8B64] bg-[#1E442D]/90 px-3 py-1 text-[11px] font-bold tracking-widest text-[#D6F5E0] shadow-md backdrop-blur-sm">
              SALA {matchMeta.roomCode} (jugador remoto)
            </div>
          )}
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
                onClick={() => {
                  botVoicePlayer.stop();
                  lastSpokenBotTurnRef.current = null;
                  setGameState(null);
                }}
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
                  botVoicePlayer.stop();
                  lastSpokenBotTurnRef.current = null;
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
          className="pointer-events-auto absolute right-3 top-[40%] z-20 flex -translate-y-1/2 flex-col gap-2"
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

          {/* 2. Comerciar Trigger */}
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

          {/* 3. Voz IA Trigger */}
          <button
            type="button"
            onClick={() =>
              setActivePanel((p) => (p === "voice" ? null : "voice"))
            }
            className={cn(
              "relative flex w-[62px] flex-col items-center justify-center gap-1 rounded-2xl border-2 py-2.5 text-[#FAF2E1] shadow-[0_10px_24px_rgba(8,4,1,0.5)] backdrop-blur-sm transition",
              activePanel === "voice"
                ? "border-[#7DD3FC] bg-[#1E3548]/95"
                : "border-[#7D5A36]/85 bg-[#24160D]/90 hover:bg-[#342013]"
            )}
          >
            {isBotSpeaking && (
              <span
                aria-label="Rival hablando vía ElevenLabs"
                className="absolute right-1.5 top-1.5 h-2 w-2 animate-pulse rounded-full bg-[#34D399]"
              />
            )}
            {voiceEnabled ? (
              <Volume2 className="h-5 w-5 text-[#7DD3FC]" />
            ) : (
              <VolumeX className="h-5 w-5 text-[#A48A6D]" />
            )}
            <span className="text-[10px] font-bold leading-none">Voz IA</span>
          </button>

          {/* 4. Bitácora Trigger */}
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
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <Badge variant="ocean" className="py-0 text-[9px]">
                        Voz IA · ElevenLabs
                      </Badge>
                      {isBotSpeaking && (
                        <span className="text-[10px] font-bold text-[#1C5C36]">
                          Hablando vía ElevenLabs...
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-6 w-6"
                    onClick={() => {
                      setVoiceEnabled((prev) => {
                        const next = !prev;
                        if (!next) {
                          botVoicePlayer.stop();
                          setIsBotSpeaking(false);
                        } else if (voiceVolume <= 0) {
                          setVoiceVolume(DEFAULT_BOT_VOICE_VOLUME);
                          botVoicePlayer.setVolume(DEFAULT_BOT_VOICE_VOLUME);
                        }
                        return next;
                      });
                    }}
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
              <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-[#CFE3EE] bg-white/80 px-2.5 py-1.5">
                <label
                  htmlFor="bot-voice-volume"
                  className="text-[11px] font-semibold text-[#36546B]"
                >
                  Volumen · {Math.round(voiceVolume * 100)}%
                </label>
                <input
                  id="bot-voice-volume"
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(voiceVolume * 100)}
                  aria-label="Volumen de voz IA"
                  onChange={(e) => {
                    const nextVol = Number(e.target.value) / 100;
                    setVoiceVolume(nextVol);
                    botVoicePlayer.setVolume(nextVol);
                    if (nextVol <= 0) {
                      setVoiceEnabled(false);
                      botVoicePlayer.stop();
                    } else if (!voiceEnabled) {
                      setVoiceEnabled(true);
                    }
                  }}
                  className="h-1.5 w-32 cursor-pointer accent-[#1E56B0]"
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="mt-2 h-7 w-full text-[11px]"
                onClick={() => {
                  if (!voiceEnabled) {
                    setVoiceEnabled(true);
                  }
                  if (voiceVolume <= 0) {
                    setVoiceVolume(DEFAULT_BOT_VOICE_VOLUME);
                    botVoicePlayer.setVolume(DEFAULT_BOT_VOICE_VOLUME);
                  }
                  void botVoicePlayer.speak({
                    state: gameState,
                    eventType: "turn",
                    spokenText: botQuote,
                    enabled: true,
                    priority: "high",
                    onSpeakingChange: setIsBotSpeaking,
                  });
                }}
              >
                <Volume2 className="h-3.5 w-3.5 text-[#1E56B0]" />
                Probar voz IA
              </Button>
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

        {showTradeModal && currentPlayer && isHumanTurn && (
          <TradeModal
            state={gameState}
            playerId={currentPlayer.id}
            playerAvatars={playerAvatars}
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
                    void botVoicePlayer.speak({
                      state: afterBot,
                      eventType: "trade_proposal",
                      spokenText: botDecision.spanishLine,
                      enabled: voiceEnabledRef.current,
                      priority: "high",
                      onSpeakingChange: setIsBotSpeaking,
                    });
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
            roomCode={matchMeta?.roomCode}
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
              botVoicePlayer.stop();
              lastSpokenBotTurnRef.current = null;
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
