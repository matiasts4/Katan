"use client";

import React, { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import {
  Coins,
  Cpu,
  Hexagon,
  Play,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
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
  createMatchOnChain,
  getProgramIdString,
  isProgramConfigured,
  solToLamports,
  translateKatanSolanaError,
} from "@/lib/solana";
import { cn } from "@/lib/utils";

interface MatchLobbyProps {
  onStartMatch: (params: {
    mode: GameMode;
    players: PlayerConfig[];
    matchPda?: string;
    stakeLamports?: number;
    roomCode?: string;
    txSignature?: string;
    explorerUrl?: string;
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

  const contractReady = isProgramConfigured();
  const programId = getProgramIdString();

  function buildPlayers(): PlayerConfig[] {
    const hostWallet = wallet.publicKey?.toBase58();
    if (matchType === "bot") {
      return [
        {
          id: "p1",
          name: hostWallet ? `Tú (${hostWallet.slice(0, 4)}..)` : "Tú",
          walletAddress: hostWallet,
          color: "#C82828",
          isBot: false,
        },
        {
          id: "bot-1",
          name: "Rival IA (Voz)",
          color: "#1E56B0",
          isBot: true,
        },
      ];
    }
    return [
      {
        id: "p1",
        name: hostWallet ? `Jugador 1 (${hostWallet.slice(0, 4)}..)` : "Jugador 1",
        walletAddress: hostWallet,
        color: "#C82828",
        isBot: false,
      },
      {
        id: "p2",
        name: "Jugador 2 (Local/Sala)",
        color: "#D97706",
        isBot: false,
      },
    ];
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
      onStartMatch({
        mode,
        players: buildPlayers(),
        matchPda: res.matchPda,
        stakeLamports,
        roomCode: matchType === "multi" ? String(res.matchId).slice(-6) : undefined,
        txSignature: res.signature,
        explorerUrl: res.explorerUrl,
      });
    } catch (err) {
      setErrorMsg(translateKatanSolanaError(err));
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleStartDemo() {
    setErrorMsg(null);
    onStartMatch({
      mode,
      players: buildPlayers(),
      stakeLamports: solToLamports(stakeSol),
      roomCode:
        matchType === "multi"
          ? roomCodeInput.trim().toUpperCase() || "KATAN1"
          : undefined,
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
                <div className="mt-1 flex items-center gap-1.5 text-xs font-bold text-[#1C5C36]">
                  <ShieldCheck className="h-4 w-4" />
                  Devnet Listo ({programId.slice(0, 6)}...{programId.slice(-4)})
                </div>
              ) : (
                <div className="mt-1 text-xs font-bold text-[#9A5B0B]">
                  Modo Demo Local (pendiente deploy en beta.solpg.io)
                </div>
              )}
            </div>
          </div>
        </CardHeader>
      </Card>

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
                  onChange={(e) => setRoomCodeInput(e.target.value)}
                  placeholder="Ej. KATAN1"
                  maxLength={8}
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
    </div>
  );
}
