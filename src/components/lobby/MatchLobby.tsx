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
import { GameMode, PlayerConfig } from "@/game/types";
import {
  createMatchOnChain,
  getProgramIdString,
  isProgramConfigured,
  solToLamports,
  translateKatanSolanaError,
} from "@/lib/solana";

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
    const hostWallet = wallet.publicKey?.toBase58() ?? null;
    if (matchType === "bot") {
      return [
        {
          id: "p1",
          name: hostWallet ? `Tú (${hostWallet.slice(0, 4)}..)` : "Tú",
          wallet: hostWallet,
          color: "#F59E0B",
          isBot: false,
        },
        {
          id: "bot-1",
          name: "Rival IA (Voz)",
          wallet: null,
          color: "#38BDF8",
          isBot: true,
        },
      ];
    }
    return [
      {
        id: "p1",
        name: hostWallet ? `Jugador 1 (${hostWallet.slice(0, 4)}..)` : "Jugador 1",
        wallet: hostWallet,
        color: "#F59E0B",
        isBot: false,
      },
      {
        id: "p2",
        name: "Jugador 2 (Local/Sala)",
        wallet: null,
        color: "#10B981",
        isBot: false,
      },
    ];
  }

  async function handleStartOnChain() {
    setErrorMsg(null);
    if (!wallet.connected || !wallet.publicKey) {
      setErrorMsg("Conecta tu billetera Phantom en Solana Devnet para crear el escrow.");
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
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="mb-8 rounded-2xl border border-slate-800 bg-panel/90 p-6 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
              <Sparkles className="h-3.5 w-3.5" />
              Solana Devnet · Escrow & Trueques On-Chain
            </span>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-white">
              Katan Estratégico en Solana
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Juega turnos fluidos en tablero hexagonal mientras Solana custodia el pozo, sella trueques clave y paga al ganador de forma automática.
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-obsidian/70 px-4 py-3 text-right">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">
              Estado del Contrato
            </div>
            {contractReady ? (
              <div className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                <ShieldCheck className="h-4 w-4" />
                Devnet Listo ({programId.slice(0, 6)}...{programId.slice(-4)})
              </div>
            ) : (
              <div className="mt-1 text-xs font-medium text-amber-400">
                Modo Demo Local (falta desplegar en beta.solpg.io)
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-2xl border border-slate-800 bg-panel p-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-slate-300">
            <Hexagon className="h-4 w-4 text-amber-400" />
            1. Modo de Tablero
          </h2>
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => setMode("quick")}
              className={`w-full rounded-xl border p-4 text-left transition ${
                mode === "quick"
                  ? "border-amber-500 bg-amber-500/10"
                  : "border-slate-800 bg-surface/50 hover:border-slate-700"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">
                  Modo Rápido (7 Hexágonos)
                </span>
                <span className="rounded bg-amber-500/20 px-2 py-0.5 text-xs font-semibold text-amber-300">
                  Meta: 5 PV
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Partida ágil de ~2 minutos ideal para probar el ciclo completo y cobrar el pozo en Solana.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMode("classic")}
              className={`w-full rounded-xl border p-4 text-left transition ${
                mode === "classic"
                  ? "border-amber-500 bg-amber-500/10"
                  : "border-slate-800 bg-surface/50 hover:border-slate-700"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">
                  Modo Clásico (19 Hexágonos)
                </span>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-xs font-semibold text-slate-300">
                  Meta: 10 PV
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Tablero completo con 54 vértices, 72 aristas, puertos costeros y estrategia extendida.
              </p>
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-panel p-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-slate-300">
            <Users className="h-4 w-4 text-sky-400" />
            2. Rivales & Escrow Devnet
          </h2>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setMatchType("bot")}
              className={`rounded-xl border p-3 text-left transition ${
                matchType === "bot"
                  ? "border-sky-500 bg-sky-500/10"
                  : "border-slate-800 bg-surface/50 hover:border-slate-700"
              }`}
            >
              <Cpu className="mb-1.5 h-5 w-5 text-sky-400" />
              <div className="text-sm font-semibold text-white">Solo vs Bot IA</div>
              <div className="text-[11px] text-slate-400">Negocia por voz</div>
            </button>

            <button
              type="button"
              onClick={() => setMatchType("multi")}
              className={`rounded-xl border p-3 text-left transition ${
                matchType === "multi"
                  ? "border-emerald-500 bg-emerald-500/10"
                  : "border-slate-800 bg-surface/50 hover:border-slate-700"
              }`}
            >
              <Users className="mb-1.5 h-5 w-5 text-emerald-400" />
              <div className="text-sm font-semibold text-white">Multijugador</div>
              <div className="text-[11px] text-slate-400">2–4 jugadores</div>
            </button>
          </div>

          <div className="mt-4">
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-400">
              <Coins className="h-3.5 w-3.5 text-amber-400" />
              Apuesta de prueba en Escrow (SOL Devnet)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[0.02, 0.05, 0.1].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setStakeSol(amt)}
                  className={`rounded-lg border py-2 text-xs font-semibold transition ${
                    stakeSol === amt
                      ? "border-amber-500 bg-amber-500/20 text-amber-300"
                      : "border-slate-800 bg-surface text-slate-300 hover:border-slate-700"
                  }`}
                >
                  {amt} SOL
                </button>
              ))}
            </div>
          </div>

          {matchType === "multi" && (
            <div className="mt-4">
              <label className="mb-1 block text-xs text-slate-400">
                Código de Sala (opcional para unirse)
              </label>
              <input
                type="text"
                value={roomCodeInput}
                onChange={(e) => setRoomCodeInput(e.target.value)}
                placeholder="Ej. KATAN1"
                maxLength={8}
                className="w-full rounded-lg border border-slate-700 bg-obsidian px-3 py-2 text-sm uppercase text-white placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          )}
        </section>
      </div>

      {errorMsg && (
        <div className="mt-5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {errorMsg}
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
        <button
          type="button"
          onClick={handleStartDemo}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-surface px-5 py-3 text-sm font-semibold text-slate-200 transition hover:border-slate-500 hover:bg-slate-800"
        >
          <Play className="h-4 w-4 text-sky-400" />
          Jugar en Modo Demo Local
        </button>

        <button
          type="button"
          disabled={!contractReady || isSubmitting}
          onClick={handleStartOnChain}
          className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-6 py-3 text-sm font-bold text-slate-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <ShieldCheck className="h-4 w-4" />
          {isSubmitting
            ? "Firmando Escrow en Phantom..."
            : `Crear Partida en Solana (${stakeSol} SOL)`}
        </button>
      </div>

      {!contractReady && (
        <p className="mt-4 text-right text-xs text-slate-500">
          Para activar las firmas reales en Devnet, despliega{" "}
          <code className="text-slate-300">programs/katan/src/lib.rs</code> en{" "}
          <span className="text-slate-300">beta.solpg.io</span> y configura{" "}
          <code className="text-slate-300">NEXT_PUBLIC_PROGRAM_ID</code> en{" "}
          <code className="text-slate-300">.env.local</code>.
        </p>
      )}
    </div>
  );
}
