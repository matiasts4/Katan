"use client";

import React, { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { ArrowLeftRight, ShieldCheck, X } from "lucide-react";
import {
  GameState,
  RESOURCE_INDEX,
  RESOURCE_LABELS_ES,
  RESOURCES,
  Resource,
} from "@/game/types";
import {
  acceptTradeOnChain,
  createTradeOnChain,
  isProgramConfigured,
  translateKatanSolanaError,
} from "@/lib/solana";

interface TradeModalProps {
  state: GameState;
  playerId: string;
  onClose: () => void;
  onBankTrade: (give: Resource, want: Resource) => void;
  onSealedTrade: (
    give: Resource,
    giveAmount: number,
    want: Resource,
    wantAmount: number,
    tradePda?: string,
    txSignature?: string
  ) => void;
}

export function TradeModal({
  state,
  playerId,
  onClose,
  onBankTrade,
  onSealedTrade,
}: TradeModalProps) {
  const { connection } = useConnection();
  const wallet = useWallet();
  const player = state.players.find((p) => p.id === playerId);

  const [tab, setTab] = useState<"bank" | "p2p">("bank");
  const [giveRes, setGiveRes] = useState<Resource>("wood");
  const [wantRes, setWantRes] = useState<Resource>("ore");
  const [giveAmount, setGiveAmount] = useState<number>(2);
  const [wantAmount, setWantAmount] = useState<number>(1);
  const [isSealing, setIsSealing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!player) return null;

  const canBankTrade = player.resources[giveRes] >= 4 && giveRes !== wantRes;
  const canRivalTrade =
    player.resources[giveRes] >= giveAmount &&
    giveAmount > 0 &&
    wantAmount > 0 &&
    giveRes !== wantRes;

  async function handleRivalTrade(sealOnChain: boolean) {
    setErrorMsg(null);
    if (!canRivalTrade) {
      setErrorMsg("No tienes recursos suficientes para esa oferta.");
      return;
    }

    if (sealOnChain && state.matchPda && isProgramConfigured()) {
      setIsSealing(true);
      try {
        const created = await createTradeOnChain({
          connection,
          wallet,
          matchPda: state.matchPda,
          giveResource: RESOURCE_INDEX[giveRes],
          giveAmount,
          wantResource: RESOURCE_INDEX[wantRes],
          wantAmount,
        });
        const accepted = await acceptTradeOnChain({
          connection,
          wallet,
          matchPda: state.matchPda,
          tradePda: created.tradePda,
        });
        onSealedTrade(
          giveRes,
          giveAmount,
          wantRes,
          wantAmount,
          created.tradePda,
          accepted.signature
        );
        onClose();
      } catch (err) {
        setErrorMsg(translateKatanSolanaError(err));
      } finally {
        setIsSealing(false);
      }
      return;
    }

    onSealedTrade(giveRes, giveAmount, wantRes, wantAmount);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-panel p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-lg font-bold text-white">
            <ArrowLeftRight className="h-5 w-5 text-amber-400" />
            Comercio de Recursos
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-obsidian p-1">
          <button
            type="button"
            onClick={() => setTab("bank")}
            className={`rounded-lg py-2 text-xs font-semibold transition ${
              tab === "bank"
                ? "bg-surface text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Banco (4:1)
          </button>
          <button
            type="button"
            onClick={() => setTab("p2p")}
            className={`rounded-lg py-2 text-xs font-semibold transition ${
              tab === "p2p"
                ? "bg-surface text-amber-300"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Trueque con Rival
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-slate-400">
                Entregas
              </label>
              <select
                value={giveRes}
                onChange={(e) => setGiveRes(e.target.value as Resource)}
                className="w-full rounded-lg border border-slate-700 bg-obsidian px-3 py-2 text-sm text-white"
              >
                {RESOURCES.map((r) => (
                  <option key={r} value={r}>
                    {RESOURCE_LABELS_ES[r]} ({player.resources[r]})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">
                Recibes
              </label>
              <select
                value={wantRes}
                onChange={(e) => setWantRes(e.target.value as Resource)}
                className="w-full rounded-lg border border-slate-700 bg-obsidian px-3 py-2 text-sm text-white"
              >
                {RESOURCES.map((r) => (
                  <option key={r} value={r}>
                    {RESOURCE_LABELS_ES[r]} ({player.resources[r]})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {tab === "p2p" && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  Cantidad que das
                </label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={giveAmount}
                  onChange={(e) => setGiveAmount(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-700 bg-obsidian px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  Cantidad que pides
                </label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={wantAmount}
                  onChange={(e) => setWantAmount(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-700 bg-obsidian px-3 py-2 text-sm text-white"
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          {tab === "bank" ? (
            <button
              type="button"
              disabled={!canBankTrade}
              onClick={() => {
                onBankTrade(giveRes, wantRes);
                onClose();
              }}
              className="w-full rounded-xl bg-sky-500 py-3 text-sm font-bold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Cambiar 4 {RESOURCE_LABELS_ES[giveRes]} por 1{" "}
              {RESOURCE_LABELS_ES[wantRes]}
            </button>
          ) : (
            <div className="space-y-2">
              {state.matchPda && isProgramConfigured() && (
                <button
                  type="button"
                  disabled={!canRivalTrade || isSealing}
                  onClick={() => handleRivalTrade(true)}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 py-3 text-sm font-bold text-slate-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {isSealing
                    ? "Sellando TradeOffer en Solana..."
                    : "Sellar Trueque en Solana Devnet"}
                </button>
              )}
              <button
                type="button"
                disabled={!canRivalTrade || isSealing}
                onClick={() => handleRivalTrade(false)}
                className="w-full rounded-xl border border-slate-700 bg-surface py-2.5 text-xs font-semibold text-slate-200 hover:border-slate-500 disabled:opacity-40"
              >
                Ejecutar Trueque Off-Chain (Rápido)
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
