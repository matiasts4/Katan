"use client";

import React, { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { ExternalLink, ShieldCheck, Trophy } from "lucide-react";
import { computeBoardHash } from "@/components/board/demoMockEngine";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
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
    <Dialog open onOpenChange={(open) => !open && onRestart()}>
      <DialogContent className="max-w-lg border-2 border-[#C97A16]">
        <DialogHeader className="items-center text-center">
          <div className="mb-1 flex h-14 w-14 items-center justify-center rounded-full border-2 border-[#E4AE52] bg-[#FBECC8] text-[#B36409] shadow-sm">
            <Trophy className="h-7 w-7" />
          </div>
          <DialogTitle className="font-display text-2xl">
            Victoria de {winner.name}
          </DialogTitle>
          <DialogDescription>
            Alcanzó {winner.victoryPoints} Puntos de Victoria en el turno{" "}
            {state.turn}.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 rounded-xl border border-[#DEC9A6] bg-[#F3E4C8] p-4 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#5D432E]">Pozo en Escrow:</span>
            <Badge variant="gold">
              {state.stakeLamports
                ? `${lamportsToSol(state.stakeLamports)} SOL`
                : "Modo Demo"}
            </Badge>
          </div>
          <Separator />
          <div>
            <span className="font-semibold text-[#5D432E]">
              Huella final SHA-256 (<code>final_board_hash</code>):
            </span>
            <div className="mt-1.5 break-all rounded-lg border border-[#D4BC96] bg-[#FAF2E1] p-2.5 font-mono text-[11px] font-semibold text-[#1C5C36]">
              {boardHashHex || "Calculando..."}
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-[#E3A09E] bg-[#FBE6E5] p-3 text-xs font-medium text-[#921D1A]">
            {errorMsg}
          </div>
        )}

        <div className="space-y-2">
          {explorerUrl ? (
            <Button asChild variant="secondary" size="lg" className="w-full">
              <a href={explorerUrl} target="_blank" rel="noreferrer">
                <ExternalLink className="h-4 w-4 text-[#1C5C36]" />
                Ver Liquidación del Pozo en Solana Explorer
              </a>
            </Button>
          ) : (
            canSettleOnChain && (
              <Button
                type="button"
                variant="gold"
                size="lg"
                className="w-full"
                disabled={settling}
                onClick={handleFinishOnChain}
              >
                <ShieldCheck className="h-4 w-4" />
                {settling
                  ? "Liquidando Pozo en Solana..."
                  : "Liquidar Pozo al Ganador en Solana Devnet"}
              </Button>
            )
          )}

          <Button
            type="button"
            variant="outline"
            size="default"
            className="w-full"
            onClick={onRestart}
          >
            Volver al Lobby
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
