"use client";

import React, { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { ArrowLeftRight, ShieldCheck } from "lucide-react";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ArrowLeftRight className="h-5 w-5 text-[#C97A16]" />
            Comercio de Recursos
          </DialogTitle>
          <DialogDescription>
            Intercambia cartas con el banco marítimo (4:1) o sella un trueque
            directo con tu rival.
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={tab}
          onValueChange={(val) => setTab(val === "p2p" ? "p2p" : "bank")}
        >
          <TabsList>
            <TabsTrigger value="bank">Banco (4:1)</TabsTrigger>
            <TabsTrigger value="p2p">Trueque con Rival</TabsTrigger>
          </TabsList>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-[#5D432E]">
                Entregas
              </label>
              <select
                value={giveRes}
                onChange={(e) => setGiveRes(e.target.value as Resource)}
                className="w-full rounded-lg border border-[#C9AF86] bg-[#FFFDF7] px-3 py-2 text-sm font-medium text-[#23150D] focus:border-[#C97A16] focus:outline-none"
              >
                {RESOURCES.map((r) => (
                  <option key={r} value={r}>
                    {RESOURCE_LABELS_ES[r]} ({player.resources[r]})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#5D432E]">
                Recibes
              </label>
              <select
                value={wantRes}
                onChange={(e) => setWantRes(e.target.value as Resource)}
                className="w-full rounded-lg border border-[#C9AF86] bg-[#FFFDF7] px-3 py-2 text-sm font-medium text-[#23150D] focus:border-[#C97A16] focus:outline-none"
              >
                {RESOURCES.map((r) => (
                  <option key={r} value={r}>
                    {RESOURCE_LABELS_ES[r]} ({player.resources[r]})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <TabsContent value="bank" className="space-y-4">
            <div className="flex items-center justify-between rounded-xl border border-[#DFC9A4] bg-[#F3E4C8] px-3.5 py-2.5 text-xs">
              <span className="font-medium text-[#5D432E]">Tasa estándar</span>
              <Badge variant="ocean">4 {RESOURCE_LABELS_ES[giveRes]} → 1 {RESOURCE_LABELS_ES[wantRes]}</Badge>
            </div>

            <Button
              type="button"
              variant="gold"
              className="w-full"
              disabled={!canBankTrade}
              onClick={() => {
                onBankTrade(giveRes, wantRes);
                onClose();
              }}
            >
              Cambiar 4 {RESOURCE_LABELS_ES[giveRes]} por 1{" "}
              {RESOURCE_LABELS_ES[wantRes]}
            </Button>
          </TabsContent>

          <TabsContent value="p2p" className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#5D432E]">
                  Cantidad que das
                </label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={giveAmount}
                  onChange={(e) => setGiveAmount(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#C9AF86] bg-[#FFFDF7] px-3 py-2 text-sm font-semibold text-[#23150D] focus:border-[#C97A16] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#5D432E]">
                  Cantidad que pides
                </label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={wantAmount}
                  onChange={(e) => setWantAmount(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#C9AF86] bg-[#FFFDF7] px-3 py-2 text-sm font-semibold text-[#23150D] focus:border-[#C97A16] focus:outline-none"
                />
              </div>
            </div>

            <Separator />

            {errorMsg && (
              <div className="rounded-lg border border-[#E3A09E] bg-[#FBE6E5] p-3 text-xs font-medium text-[#921D1A]">
                {errorMsg}
              </div>
            )}

            <div className="space-y-2">
              {state.matchPda && isProgramConfigured() && (
                <Button
                  type="button"
                  variant="gold"
                  className="w-full"
                  disabled={!canRivalTrade || isSealing}
                  onClick={() => handleRivalTrade(true)}
                >
                  <ShieldCheck className="h-4 w-4" />
                  {isSealing
                    ? "Sellando TradeOffer en Solana..."
                    : "Sellar Trueque en Solana Devnet"}
                </Button>
              )}
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                disabled={!canRivalTrade || isSealing}
                onClick={() => handleRivalTrade(false)}
              >
                Ejecutar Trueque Off-Chain (Rápido)
              </Button>
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
