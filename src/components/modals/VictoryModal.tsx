"use client";

import React, { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { ExternalLink, ShieldCheck, Trophy } from "lucide-react";
import { computeBoardHash } from "@/components/board/demoMockEngine";
import { GameState } from "@/game/types";
import {
  finishMatchOnChain,
  isProgramConfigured,
  lamportsToSol,
  translateKatanSolanaError,
} from "@/lib/solana";

interface VictoryModalProps {
  state: GameState;
  onRestart: () => void;
}

export function VictoryModal({ state, onRestart }: VictoryModalProps) {
  const { connection } = useConnection();
  const wallet = useWallet();

  const [boardHashHex, setBoardHashHex] = useState<string>("");
  const [boardHashBytes, setBoardHashBytes] = useState<Uint8Array | null>(null);
  const [settling, setSettling] = useState(false);
  const [explorerUrl, setExplorerUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const winner = state.players.find((p) => p.id === state.winnerId);

  useEffect(() => {
    computeBoardHash(state).then((bytes) => {
      setBoardHashBytes(bytes);
      const hex = Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      setBoardHashHex(hex);
    });
  }, [state]);

  if (!winner) return null;

  const canSettleOnChain =
    Boolean(state.matchPda) &&
    isProgramConfigured() &&
    Boolean(wallet.publicKey) &&
    boardHashBytes !== null;

  async function handleFinishOnChain() {
    if (!state.matchPda || !boardHashBytes || !wallet.publicKey) return;
    setErrorMsg(null);
    setSettling(true);
    try {
      const winnerPubkey = winner?.wallet || wallet.publicKey.toBase58();
      const res = await finishMatchOnChain({
        connection,
        wallet,
        matchPda: state.matchPda,
        winnerPubkey,
        finalBoardHash: boardHashBytes,
      });
      setExplorerUrl(res.explorerUrl);
    } catch (err) {
      setErrorMsg(translateKatanSolanaError(err));
    } finally {
      setSettling(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-amber-500/40 bg-panel p-6 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-amber-500/20 text-amber-400">
            <Trophy className="h-8 w-8" />
          </div>
          <h2 className="mt-3 text-2xl font-bold text-white">
            Victoria de {winner.name}
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Alcanzó {winner.victoryPoints} Puntos de Victoria en el turno {state.turn}.
          </p>
        </div>

        <div className="mt-5 space-y-2 rounded-xl border border-slate-800 bg-obsidian p-4 text-xs">
          <div className="flex justify-between text-slate-400">
            <span>Pozo en Escrow:</span>
            <span className="font-semibold text-amber-300">
              {state.stakeLamports
                ? `${lamportsToSol(state.stakeLamports)} SOL`
                : "Modo Demo"}
            </span>
          </div>
          <div className="text-slate-400">
            <span>Huella final SHA-256 (</span>
            <code className="text-slate-300">final_board_hash</code>
            <span>):</span>
            <div className="mt-1 break-all rounded bg-surface p-2 font-mono text-[11px] text-emerald-300">
              {boardHashHex || "Calculando..."}
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-4 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {explorerUrl ? (
          <a
            href={explorerUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 py-3 text-sm font-bold text-emerald-300 hover:bg-emerald-500/25"
          >
            <ExternalLink className="h-4 w-4" />
            Ver Liquidación del Pozo en Solana Explorer
          </a>
        ) : (
          canSettleOnChain && (
            <button
              type="button"
              disabled={settling}
              onClick={handleFinishOnChain}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 py-3 text-sm font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" />
              {settling
                ? "Liquidando Pozo en Solana..."
                : "Liquidar Pozo al Ganador en Solana Devnet"}
            </button>
          )
        )}

        <button
          type="button"
          onClick={onRestart}
          className="mt-3 w-full rounded-xl border border-slate-700 bg-surface py-2.5 text-sm font-semibold text-slate-200 hover:border-slate-500"
        >
          Volver al Lobby
        </button>
      </div>
    </div>
  );
}
