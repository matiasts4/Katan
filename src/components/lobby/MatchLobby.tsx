"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import {
  ArrowLeftRight,
  Coins,
  Cpu,
  ExternalLink,
  Hexagon,
  Pencil,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trophy,
  UserPlus,
  Users,
} from "lucide-react";
import { AvatarCreatorModal } from "@/components/avatar/AvatarCreatorModal";
import { AvatarPortrait } from "@/components/avatar/AvatarPortrait";
import { KatanMark } from "@/components/brand/KatanLogo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { GameMode, PlayerConfig } from "@/game/types";
import {
  CharacterProfile,
  PRESET_CHARACTERS,
  loadCustomCharacters,
  loadSelectedCharacterId,
  loadSelectedRivalId,
  pickDistinctBotCharacter,
  saveCustomCharacters,
  saveSelectedCharacterId,
  saveSelectedRivalId,
} from "@/lib/avatars";
import { CATAN_PROGRAM_ID } from "@/lib/catan";
import {
  createMatchOnChain,
  getExplorerAddressUrl,
  getProgramIdString,
  isProgramConfigured,
  joinMatchOnChain,
  lamportsToSol,
  solToLamports,
  translateKatanSolanaError,
} from "@/lib/solana";
import {
  createRoom,
  fetchLeaderboard,
  fetchRoom,
  isValidRoomCodeInput,
  joinRoom,
  normalizeRoomCodeInput,
  type LeaderboardEntry,
} from "@/lib/multiplayer";
import { cn } from "@/lib/utils";

interface MatchLobbyProps {
  onStartMatch: (params: {
    mode: GameMode;
    players: PlayerConfig[];
    avatars?: Record<string, CharacterProfile>;
    matchPda?: string;
    stakeLamports?: number;
    roomCode?: string;
    txSignature?: string;
    explorerUrl?: string;
    joinedRemote?: boolean;
  }) => void;
}

export function MatchLobby({ onStartMatch }: MatchLobbyProps) {
  const { connection } = useConnection();
  const wallet = useWallet();

  const [mode, setMode] = useState<GameMode>("quick");
  const [matchType, setMatchType] = useState<"bot" | "multi">("bot");
  const [stakeSol, setStakeSol] = useState<number>(0.05);
  const [roomCodeInput, setRoomCodeInput] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loadingLeaderboard, setLoadingLeaderboard] = useState(true);

  const [customCharacters, setCustomCharacters] = useState<CharacterProfile[]>([]);
  const [selectedCharacterId, setSelectedCharacterId] = useState<string>(
    PRESET_CHARACTERS[0].id
  );
  const [selectedRivalId, setSelectedRivalId] = useState<string>("valdes");
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<CharacterProfile | null>(
    null
  );

  useEffect(() => {
    const savedCustom = loadCustomCharacters();
    setCustomCharacters(savedCustom);
    const fullRoster = [...PRESET_CHARACTERS, ...savedCustom];
    const savedId = loadSelectedCharacterId();
    if (savedId && fullRoster.some((c) => c.id === savedId)) {
      setSelectedCharacterId(savedId);
    }
    const savedRival = loadSelectedRivalId();
    if (savedRival && fullRoster.some((c) => c.id === savedRival)) {
      setSelectedRivalId(savedRival);
    }
  }, []);

  async function refreshLeaderboard() {
    setLoadingLeaderboard(true);
    try {
      const rows = await fetchLeaderboard(5);
      setLeaderboard(rows);
    } finally {
      setLoadingLeaderboard(false);
    }
  }

  useEffect(() => {
    void refreshLeaderboard();
  }, []);

  const roster = useMemo(
    () => [...PRESET_CHARACTERS, ...customCharacters],
    [customCharacters]
  );

  const selectedPlayer = useMemo(
    () =>
      roster.find((c) => c.id === selectedCharacterId) ?? PRESET_CHARACTERS[0],
    [roster, selectedCharacterId]
  );

  const effectiveRival = useMemo(
    () => pickDistinctBotCharacter(selectedPlayer, selectedRivalId, roster),
    [selectedPlayer, selectedRivalId, roster]
  );

  const contractReady = isProgramConfigured();
  const programId = getProgramIdString();

  function selectPlayerCharacter(id: string) {
    setSelectedCharacterId(id);
    saveSelectedCharacterId(id);
  }

  function cycleRivalCharacter() {
    const candidates = roster.filter(
      (c) =>
        c.id !== selectedPlayer.id &&
        c.pieceColor.toLowerCase() !== selectedPlayer.pieceColor.toLowerCase()
    );
    if (candidates.length === 0) return;
    const currentIndex = candidates.findIndex(
      (c) => c.id === effectiveRival.id
    );
    const next = candidates[(currentIndex + 1) % candidates.length];
    setSelectedRivalId(next.id);
    saveSelectedRivalId(next.id);
  }

  function handleSaveCustomCharacter(profile: CharacterProfile) {
    setCustomCharacters((curr) => {
      const exists = curr.some((c) => c.id === profile.id);
      const updated = exists
        ? curr.map((c) => (c.id === profile.id ? profile : c))
        : [...curr, profile];
      saveCustomCharacters(updated);
      return updated;
    });
    selectPlayerCharacter(profile.id);
  }

  function buildMatchSetup(): {
    players: PlayerConfig[];
    avatars: Record<string, CharacterProfile>;
  } {
    const hostWallet = wallet.publicKey?.toBase58();
    const p1Name = hostWallet
      ? `${selectedPlayer.name} (${hostWallet.slice(0, 4)}..)`
      : selectedPlayer.name;

    if (matchType === "bot") {
      return {
        players: [
          {
            id: "p1",
            name: p1Name,
            walletAddress: hostWallet,
            color: selectedPlayer.pieceColor,
            isBot: false,
          },
          {
            id: "bot-1",
            name: effectiveRival.name,
            color: effectiveRival.pieceColor,
            isBot: true,
          },
        ],
        avatars: {
          p1: selectedPlayer,
          "bot-1": effectiveRival,
        },
      };
    }

    return {
      players: [
        {
          id: "p1",
          name: p1Name,
          walletAddress: hostWallet,
          color: selectedPlayer.pieceColor,
          isBot: false,
        },
        {
          id: "p2",
          name: effectiveRival.name,
          color: effectiveRival.pieceColor,
          isBot: false,
        },
      ],
      avatars: {
        p1: selectedPlayer,
        p2: effectiveRival,
      },
    };
  }

  async function handleStartOnChain() {
    setErrorMsg(null);
    if (!wallet.connected || !wallet.publicKey) {
      setErrorMsg(
        "Conecta tu billetera Phantom en Solana Devnet para crear el escrow."
      );
      return;
    }
    setIsSubmitting(true);
    try {
      const stakeLamports = solToLamports(stakeSol);
      const res = await createMatchOnChain({
        connection,
        wallet,
        mode: mode === "quick" ? 0 : 1,
        maxPlayers: matchType === "bot" ? 1 : 2,
        stakeLamports,
      });
      // FASE 3: crear la sala en Supabase para el jugador remoto
      let roomCode: string | undefined;
      if (matchType === "multi") {
        const code = String(res.matchId).slice(-6).toUpperCase();
        try {
          await createRoom({
            code,
            mode,
            maxPlayers: 2,
            stakeLamports,
            hostWallet: wallet.publicKey!.toBase58(),
            matchPda: res.matchPda,
          });
          roomCode = code;
        } catch (roomErr) {
          console.error("[lobby] no se pudo crear la sala:", roomErr);
        }
      }
      const setup = buildMatchSetup();
      onStartMatch({
        mode,
        players: setup.players,
        avatars: setup.avatars,
        matchPda: res.matchPda,
        stakeLamports,
        roomCode,
        txSignature: res.signature,
        explorerUrl: res.explorerUrl,
      });
    } catch (err) {
      setErrorMsg(translateKatanSolanaError(err));
    } finally {
      setIsSubmitting(false);
    }
  }

  /** FASE 3: un jugador remoto se une a la sala de un host. */
  async function handleJoinRoom() {
    setErrorMsg(null);
    const code = normalizeRoomCodeInput(roomCodeInput);
    if (!code) {
      setErrorMsg("Escribe el código de sala que te compartió el anfitrión.");
      return;
    }
    if (!isValidRoomCodeInput(code)) {
      setErrorMsg(
        "El código de sala debe tener exactamente 6 caracteres alfanuméricos (ej. KATAN1)."
      );
      return;
    }
    if (!wallet.connected || !wallet.publicKey) {
      setErrorMsg("Conecta tu billetera Phantom en Devnet para unirte.");
      return;
    }
    setIsSubmitting(true);
    try {
      const data = await fetchRoom(code);
      if (!data || !data.room) {
        setErrorMsg(`No existe la sala ${code}. Pídele el código al anfitrión.`);
        return;
      }
      // Entrar al escrow on-chain si la partida lo tiene
      if (data.room.match_pda) {
        try {
          await joinMatchOnChain({
            connection,
            wallet,
            matchPda: data.room.match_pda,
          });
        } catch (escrowErr) {
          setErrorMsg(
            translateKatanSolanaError(escrowErr) +
              " (necesitas SOL de prueba para la apuesta)"
          );
          return;
        }
      }
      await joinRoom(code, wallet.publicKey.toBase58());
      onStartMatch({
        mode: data.room.mode === "classic" ? "classic" : "quick",
        players: [],
        avatars: {},
        roomCode: code,
        matchPda: data.room.match_pda ?? undefined,
        stakeLamports: data.room.stake_lamports,
        joinedRemote: true,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleStartDemo() {
    setErrorMsg(null);
    const setup = buildMatchSetup();
    // FASE 3: en modo multijugador también publicamos la sala (sin escrow)
    // para que otro navegador pueda unirse con el código.
    if (matchType === "multi" && wallet.publicKey) {
      const trimmed = roomCodeInput.trim();
      if (trimmed.length > 0 && !isValidRoomCodeInput(trimmed)) {
        setErrorMsg(
          "El código de sala debe tener exactamente 6 caracteres alfanuméricos (ej. KATAN1)."
        );
        return;
      }
      const code = trimmed ? normalizeRoomCodeInput(trimmed) : "KATAN1";
      try {
        await createRoom({
          code,
          mode,
          maxPlayers: 2,
          stakeLamports: solToLamports(stakeSol),
          hostWallet: wallet.publicKey.toBase58(),
        });
      } catch (err) {
        // sala ya existente (re-demo) o error de red: seguimos igual
        console.error("[lobby] sala demo:", err);
      }
      onStartMatch({
        mode,
        players: setup.players,
        avatars: setup.avatars,
        stakeLamports: solToLamports(stakeSol),
        roomCode: code,
      });
      return;
    }
    onStartMatch({
      mode,
      players: setup.players,
      avatars: setup.avatars,
      stakeLamports: solToLamports(stakeSol),
    });
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <Card className="mb-6 border-2 border-[#D2B68A] bg-gradient-to-br from-[#FFF8EA] via-[#FAF2E1] to-[#F0DEC0]">
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex max-w-2xl items-start gap-4">
              <KatanMark
                className="h-16 w-16 shrink-0 drop-shadow-md sm:h-20 sm:w-20"
                showBackdrop
                title="Katan"
              />
              <div>
                <Badge variant="gold" className="mb-2.5">
                  <Sparkles className="h-3.5 w-3.5" />
                  Solana Devnet · Escrow &amp; Trueques On-Chain
                </Badge>
                <CardTitle className="font-display text-3xl font-extrabold tracking-tight text-[#23150D]">
                  Katan Estratégico en 3D
                </CardTitle>
                <CardDescription className="mt-1.5 text-sm leading-relaxed text-[#5D432E]">
                  Coloniza la isla sobre un tablero de madera en 3D con dados
                  físicos animados, cartas de desarrollo, puertos marítimos y
                  liquidación automática en Solana.
                </CardDescription>
              </div>
            </div>

            <div className="rounded-xl border border-[#D4BC96] bg-[#EFE0C4] px-4 py-3 text-right">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#6E523A]">
                Estado del Contrato
              </div>
              {contractReady ? (
                <div className="mt-1 flex items-center justify-end gap-1.5 text-xs font-bold text-[#1C5C36]">
                  <ShieldCheck className="h-4 w-4" />
                  Devnet Listo ({programId.slice(0, 6)}...{programId.slice(-4)})
                </div>
              ) : (
                <div className="mt-1 text-xs font-bold text-[#9A5B0B]">
                  Modo Demo Local (pendiente deploy en beta.solpg.io)
                </div>
              )}
              <div className="mt-2 flex flex-wrap items-center justify-end gap-x-2.5 gap-y-1 text-[10px] font-bold text-[#4B3422]">
                {contractReady && (
                  <a
                    href={getExplorerAddressUrl(programId)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 underline decoration-[#C97A16] underline-offset-2 hover:text-[#1C5C36]"
                  >
                    Escrow (katan)
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                )}
                <a
                  href={getExplorerAddressUrl(CATAN_PROGRAM_ID.toBase58())}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 underline decoration-[#C97A16] underline-offset-2 hover:text-[#1C5C36]"
                >
                  Tokens SPL (catan_game)
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
                <a
                  href="https://faucet.solana.com"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 underline decoration-[#1E56B0] underline-offset-2 hover:text-[#1E56B0]"
                >
                  Faucet Devnet
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              </div>
            </div>
          </div>
        </CardHeader>
      </Card>

      {/* Character Selector & Custom Avatar Roster */}
      <Card
        data-testid="character-selector-card"
        className="mb-6 border-2 border-[#D2B68A]"
      >
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4 text-[#C97A16]" />
                Tu Personaje y Rival
              </CardTitle>
              <CardDescription>
                Elige un aventurero de Katan o diseña tu propio avatar con color
                de fichas.
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedPlayer.isCustom && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setEditingProfile(selectedPlayer);
                    setCreatorOpen(true);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Editar
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="gold"
                data-testid="open-avatar-creator-btn"
                onClick={() => {
                  setEditingProfile(null);
                  setCreatorOpen(true);
                }}
              >
                <UserPlus className="h-3.5 w-3.5" />
                Crear personaje
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {/* Active Human Selection */}
            <div className="flex items-center gap-3.5 rounded-2xl border-2 border-[#DDA842] bg-[#FBF1DA] px-4 py-2.5 shadow-sm">
              <AvatarPortrait
                appearance={selectedPlayer.appearance}
                size="lg"
                ringColor={selectedPlayer.pieceColor}
                active
                title={selectedPlayer.name}
              />
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-display text-lg font-extrabold text-[#23150D]">
                    {selectedPlayer.name}
                  </span>
                  <Badge variant="gold" className="text-[10px]">
                    {selectedPlayer.title}
                  </Badge>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-[#5D432E]">
                  <span
                    className="inline-block h-3 w-3 rounded-full border border-black/25"
                    style={{ backgroundColor: selectedPlayer.pieceColor }}
                  />
                  Tu personaje activo
                </div>
              </div>
            </div>

            {/* Active Opponent Preview */}
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#D4BC96] bg-[#EFE0C4] px-3.5 py-2.5">
              <div className="flex items-center gap-2.5">
                <AvatarPortrait
                  appearance={effectiveRival.appearance}
                  size="md"
                  ringColor={effectiveRival.pieceColor}
                  title={effectiveRival.name}
                />
                <div>
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#6E523A]">
                    {matchType === "bot" ? "Rival IA" : "Jugador 2"}
                  </div>
                  <div className="flex items-center gap-1.5 text-sm font-bold text-[#23150D]">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full border border-black/20"
                      style={{ backgroundColor: effectiveRival.pieceColor }}
                    />
                    {effectiveRival.name}
                  </div>
                </div>
              </div>

              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={cycleRivalCharacter}
                title="Cambiar rival"
                className="h-8 px-2.5 text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Cambiar
              </Button>
            </div>
          </div>

          {/* Clickable Roster Strip */}
          <div className="flex gap-2.5 overflow-x-auto pb-1">
            {roster.map((char) => {
              const selected = char.id === selectedPlayer.id;
              return (
                <button
                  key={char.id}
                  type="button"
                  data-testid={`avatar-option-${char.id}`}
                  onClick={() => selectPlayerCharacter(char.id)}
                  className={cn(
                    "flex min-w-[116px] shrink-0 flex-col items-center rounded-xl border-2 px-3 py-2 text-center transition-all",
                    selected
                      ? "border-[#C97A16] bg-[#FBECC8] shadow-sm"
                      : "border-[#DEC9A6] bg-[#FFF8EB] hover:border-[#C2A06E]"
                  )}
                >
                  <AvatarPortrait
                    appearance={char.appearance}
                    size="md"
                    ringColor={char.pieceColor}
                    active={selected}
                    title={char.name}
                  />
                  <div className="mt-1.5 max-w-[100px] truncate text-xs font-extrabold text-[#23150D]">
                    {char.name}
                  </div>
                  <div className="flex items-center gap-1 text-[10px] font-semibold text-[#6E523A]">
                    <span
                      className="inline-block h-2 w-2 rounded-full"
                      style={{ backgroundColor: char.pieceColor }}
                    />
                    {char.title}
                  </div>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <AvatarCreatorModal
        open={creatorOpen}
        initialProfile={editingProfile}
        onOpenChange={setCreatorOpen}
        onSave={handleSaveCustomCharacter}
      />

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Hexagon className="h-4 w-4 text-[#C97A16]" />
              1. Modo de Tablero
            </CardTitle>
            <CardDescription>
              Elige entre una partida rápida o la isla clásica completa.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <button
              type="button"
              onClick={() => setMode("quick")}
              className={cn(
                "w-full rounded-xl border-2 p-4 text-left transition-all",
                mode === "quick"
                  ? "border-[#C97A16] bg-[#FBECC8]/70 shadow-sm"
                  : "border-[#DEC9A6] bg-[#F5E8CE]/60 hover:border-[#C2A06E]"
              )}
            >
              <div className="flex items-center justify-between">
                <span className="font-display text-base font-bold text-[#23150D]">
                  Modo Rápido (7 Hexágonos)
                </span>
                <Badge variant={mode === "quick" ? "gold" : "secondary"}>
                  Meta: 5 PV
                </Badge>
              </div>
              <p className="mt-1 text-xs text-[#614732]">
                Partida ágil de ~2 minutos con puertos, ladrón, cartas de
                desarrollo y dados 3D.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMode("classic")}
              className={cn(
                "w-full rounded-xl border-2 p-4 text-left transition-all",
                mode === "classic"
                  ? "border-[#C97A16] bg-[#FBECC8]/70 shadow-sm"
                  : "border-[#DEC9A6] bg-[#F5E8CE]/60 hover:border-[#C2A06E]"
              )}
            >
              <div className="flex items-center justify-between">
                <span className="font-display text-base font-bold text-[#23150D]">
                  Modo Clásico (19 Hexágonos)
                </span>
                <Badge variant={mode === "classic" ? "gold" : "secondary"}>
                  Meta: 10 PV
                </Badge>
              </div>
              <p className="mt-1 text-xs text-[#614732]">
                Isla completa con 54 vértices, 72 aristas, 9 puertos costeros y
                bonos de Ruta Larga y Gran Ejército.
              </p>
            </button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="h-4 w-4 text-[#1E56B0]" />
              2. Rivales &amp; Escrow Devnet
            </CardTitle>
            <CardDescription>
              Configura tu oponente y el pozo de entrada en SOL Devnet.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setMatchType("bot")}
                className={cn(
                  "rounded-xl border-2 p-3 text-left transition-all",
                  matchType === "bot"
                    ? "border-[#1E56B0] bg-[#DFEFF7]/75 shadow-sm"
                    : "border-[#DEC9A6] bg-[#F5E8CE]/60 hover:border-[#C2A06E]"
                )}
              >
                <Cpu className="mb-1.5 h-5 w-5 text-[#1E56B0]" />
                <div className="text-sm font-bold text-[#23150D]">
                  Solo vs Bot IA
                </div>
                <div className="text-[11px] text-[#5D432E]">Negocia por voz</div>
              </button>

              <button
                type="button"
                onClick={() => setMatchType("multi")}
                className={cn(
                  "rounded-xl border-2 p-3 text-left transition-all",
                  matchType === "multi"
                    ? "border-[#236B42] bg-[#E2F3E8]/80 shadow-sm"
                    : "border-[#DEC9A6] bg-[#F5E8CE]/60 hover:border-[#C2A06E]"
                )}
              >
                <Users className="mb-1.5 h-5 w-5 text-[#236B42]" />
                <div className="text-sm font-bold text-[#23150D]">
                  Multijugador
                </div>
                <div className="text-[11px] text-[#5D432E]">2–4 jugadores</div>
              </button>
            </div>

            <Separator />

            <div>
              <label className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[#5D432E]">
                <Coins className="h-3.5 w-3.5 text-[#C97A16]" />
                Apuesta de prueba en Escrow (SOL Devnet)
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[0.02, 0.05, 0.1].map((amt) => (
                  <Button
                    key={amt}
                    type="button"
                    size="sm"
                    variant={stakeSol === amt ? "gold" : "secondary"}
                    onClick={() => setStakeSol(amt)}
                  >
                    {amt} SOL
                  </Button>
                ))}
              </div>
            </div>

            {matchType === "multi" && (
              <div>
                <label className="mb-1.5 block text-xs font-bold text-[#5D432E]">
                  Código de Sala (opcional para unirse)
                </label>
                <input
                  type="text"
                  value={roomCodeInput}
                  onChange={(e) =>
                    setRoomCodeInput(normalizeRoomCodeInput(e.target.value))
                  }
                  placeholder="Ej. KATAN1"
                  maxLength={6}
                  className="w-full rounded-lg border border-[#C9AF86] bg-[#FFFDF7] px-3 py-2 text-sm font-semibold uppercase text-[#23150D] placeholder:text-[#A48A6D] focus:border-[#236B42] focus:outline-none"
                />
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {errorMsg && (
        <div className="mt-5 rounded-xl border border-[#E3A09E] bg-[#FBE6E5] px-4 py-3 text-sm font-medium text-[#921D1A]">
          {errorMsg}
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
        {matchType === "multi" && (
          <Button
            type="button"
            size="lg"
            variant="secondary"
            disabled={isSubmitting || !roomCodeInput.trim()}
            onClick={handleJoinRoom}
          >
            <ArrowLeftRight className="h-4 w-4 text-[#236B42]" />
            {isSubmitting
              ? "Uniéndose a la sala..."
              : "Unirse a Sala con Código"}
          </Button>
        )}

        <Button
          type="button"
          size="lg"
          variant="secondary"
          onClick={handleStartDemo}
        >
          <Play className="h-4 w-4 text-[#1E56B0]" />
          Jugar en Modo Demo Local
        </Button>

        <Button
          type="button"
          size="lg"
          variant="gold"
          disabled={!contractReady || isSubmitting}
          onClick={handleStartOnChain}
        >
          <ShieldCheck className="h-4 w-4" />
          {isSubmitting
            ? "Firmando Escrow en Phantom..."
            : `Crear Partida en Solana (${stakeSol} SOL)`}
        </Button>
      </div>

      {!contractReady && (
        <p className="mt-4 text-right text-xs text-[#DFC8A2]">
          Para activar firmas reales en Devnet, despliega{" "}
          <code className="rounded bg-[#3B2618] px-1.5 py-0.5 text-[#F8E4C0]">
            programs/katan/src/lib.rs
          </code>{" "}
          en <span className="font-semibold text-[#F8E4C0]">beta.solpg.io</span> y
          configura{" "}
          <code className="rounded bg-[#3B2618] px-1.5 py-0.5 text-[#F8E4C0]">
            NEXT_PUBLIC_PROGRAM_ID
          </code>{" "}
          en{" "}
          <code className="rounded bg-[#3B2618] px-1.5 py-0.5 text-[#F8E4C0]">
            .env.local
          </code>
          .
        </p>
      )}

      {/* Supabase Devnet Leaderboard */}
      <Card
        data-testid="lobby-leaderboard-card"
        className="mt-6 border-2 border-[#D2B68A]"
      >
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Trophy className="h-4 w-4 text-[#C97A16]" />
                Top Ganadores en Devnet (Supabase)
              </CardTitle>
              <CardDescription>
                Historial persistido de victorias y pozos liquidados on-chain.
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={loadingLeaderboard}
              onClick={() => void refreshLeaderboard()}
              className="h-8 px-2.5 text-xs"
            >
              <RefreshCw
                className={cn(
                  "h-3.5 w-3.5",
                  loadingLeaderboard && "animate-spin"
                )}
              />
              Actualizar
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {leaderboard.length === 0 ? (
            <p className="rounded-xl border border-[#DFC9A4] bg-[#F5E8CE]/70 px-3.5 py-2.5 text-xs font-medium text-[#614732]">
              {loadingLeaderboard
                ? "Cargando ranking desde Supabase..."
                : "Todavía no hay victorias registradas. Completa una partida y liquida/guarda el resultado para estrenar el ranking."}
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {leaderboard.map((entry, idx) => (
                <div
                  key={entry.wallet_address}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#DFC9A4] bg-[#FBF1DA] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-bold text-[#23150D]">
                      <span className="text-[#C97A16]">#{idx + 1}</span>
                      <span className="truncate font-mono">
                        {entry.wallet_address.slice(0, 4)}...
                        {entry.wallet_address.slice(-4)}
                      </span>
                    </div>
                    <div className="text-[11px] font-medium text-[#614732]">
                      {entry.wins} victorias · {entry.matches_played} partidas
                    </div>
                  </div>
                  <Badge variant="gold" className="shrink-0">
                    {lamportsToSol(entry.total_sol_won_lamports)} SOL
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
