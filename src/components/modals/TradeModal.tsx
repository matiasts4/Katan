"use client";

import React, { useMemo, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import {
  Anchor,
  ArrowLeftRight,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { AvatarPortrait } from "@/components/avatar/AvatarPortrait";
import {
  ResourceArtwork,
  ResourceMicroEmblem,
} from "@/components/board/ResourceCardArt";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ALL_RESOURCES,
  GameState,
  RESOURCE_TO_ANCHOR_INDEX,
  Resource,
  totalResources,
} from "@/game/types";
import { CharacterProfile, PRESET_CHARACTERS } from "@/lib/avatars";
import { RESOURCE_LABELS_ES, RESOURCE_SHORT_ES } from "@/lib/gameLabels";
import {
  acceptTradeOnChain,
  createTradeOnChain,
  isProgramConfigured,
  translateKatanSolanaError,
} from "@/lib/solana";
import {
  evaluateOfferBalance,
  getOneCardAwayNeeds,
  getPlayerPortRates,
  pickDefaultTradePair,
} from "@/lib/tradeHelpers";
import { cn } from "@/lib/utils";

interface TradeModalProps {
  state: GameState;
  playerId: string;
  playerAvatars?: Record<string, CharacterProfile>;
  matchPda?: string;
  onClose: () => void;
  onBankTrade: (
    giveResource: Resource,
    giveAmount: number,
    receiveResource: Resource
  ) => void;
  onSealedTrade: (
    giveResource: Resource,
    giveAmount: number,
    wantResource: Resource,
    wantAmount: number,
    tradePda?: string,
    txSignature?: string
  ) => void;
}

const CARD_SURFACE: Record<
  Resource,
  { bg: string; border: string; text: string }
> = {
  wood: {
    bg: "from-[#2D7543] via-[#205832] to-[#143920]",
    border: "border-[#98D1AC]",
    text: "text-[#174626]",
  },
  brick: {
    bg: "from-[#C85936] via-[#9E3D22] to-[#742814]",
    border: "border-[#F0B49F]",
    text: "text-[#7A2A14]",
  },
  wheat: {
    bg: "from-[#EBBA3F] via-[#CA901C] to-[#98670E]",
    border: "border-[#F9E19B]",
    text: "text-[#6D4708]",
  },
  sheep: {
    bg: "from-[#87C148] via-[#669B30] to-[#47721E]",
    border: "border-[#C9E8A7]",
    text: "text-[#385E14]",
  },
  ore: {
    bg: "from-[#737F94] via-[#515A6B] to-[#343B48]",
    border: "border-[#CBD5E1]",
    text: "text-[#1E293B]",
  },
};

/**
 * Interactive Hearthsea-inspired Maritime Market & Rival Trade Studio using tactile
 * illustrated resource cards, port bonuses, exchange balance stage, and Solana settlement.
 */
export function TradeModal({
  state,
  playerId,
  playerAvatars,
  matchPda,
  onClose,
  onBankTrade,
  onSealedTrade,
}: TradeModalProps) {
  const { connection } = useConnection();
  const wallet = useWallet();
  const player = state.players.find((p) => p.id === playerId);
  const rivalPlayer =
    state.players.find((p) => p.id !== playerId) ?? state.players[0];

  const rates = useMemo(
    () => getPlayerPortRates(state, playerId),
    [state, playerId]
  );

  const initialPair = useMemo(
    () =>
      pickDefaultTradePair(
        player?.resources ?? {
          wood: 0,
          brick: 0,
          wheat: 0,
          sheep: 0,
          ore: 0,
        },
        rates
      ),
    [player, rates]
  );

  const [tab, setTab] = useState<"bank" | "p2p">("bank");
  const [giveRes, setGiveRes] = useState<Resource>(initialPair.give);
  const [wantRes, setWantRes] = useState<Resource>(initialPair.want);
  const [giveAmount, setGiveAmount] = useState<number>(1);
  const [wantAmount, setWantAmount] = useState<number>(1);
  const [isSealing, setIsSealing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!player) return null;

  const bankRate = rates[giveRes];
  const heldGive = player.resources[giveRes];
  const effectiveGiveAmount = Math.max(
    1,
    Math.min(giveAmount, Math.min(5, Math.max(1, heldGive)))
  );
  const canBankTrade = heldGive >= bankRate && giveRes !== wantRes;
  const canRivalTrade =
    heldGive >= effectiveGiveAmount &&
    effectiveGiveAmount > 0 &&
    wantAmount > 0 &&
    giveRes !== wantRes;

  const activePorts = ALL_RESOURCES.filter((r) => rates[r] < 4);
  const hasAny3For1 = Object.values(rates).some((v) => v === 3);
  const oneCardNeeds = getOneCardAwayNeeds(player.resources);
  const offerBalance = evaluateOfferBalance(effectiveGiveAmount, wantAmount);

  const rivalAvatar =
    (rivalPlayer && playerAvatars?.[rivalPlayer.id]) ?? PRESET_CHARACTERS[3];

  function handleSelectGive(res: Resource) {
    setErrorMsg(null);
    if (res === wantRes) {
      setWantRes(giveRes);
    }
    setGiveRes(res);
    const maxAffordable = Math.max(1, Math.min(5, player?.resources[res] ?? 1));
    if (giveAmount > maxAffordable) {
      setGiveAmount(maxAffordable);
    }
  }

  function handleSelectWant(res: Resource) {
    setErrorMsg(null);
    if (res === giveRes) {
      setGiveRes(wantRes);
    }
    setWantRes(res);
  }

  function handleSwapSides() {
    setErrorMsg(null);
    const prevGive = giveRes;
    const prevWant = wantRes;
    setGiveRes(prevWant);
    setWantRes(prevGive);
    const nextMax = Math.max(1, Math.min(5, player?.resources[prevWant] ?? 1));
    if (giveAmount > nextMax) {
      setGiveAmount(nextMax);
    }
  }

  async function handleRivalTrade(sealOnChain: boolean) {
    setErrorMsg(null);
    if (!canRivalTrade) {
      setErrorMsg("No tienes recursos suficientes para esa oferta.");
      return;
    }

    if (sealOnChain && matchPda && isProgramConfigured()) {
      setIsSealing(true);
      try {
        const created = await createTradeOnChain({
          connection,
          wallet,
          matchPda,
          giveResource: RESOURCE_TO_ANCHOR_INDEX[giveRes],
          giveAmount: effectiveGiveAmount,
          wantResource: RESOURCE_TO_ANCHOR_INDEX[wantRes],
          wantAmount,
        });
        const accepted = await acceptTradeOnChain({
          connection,
          wallet,
          matchPda,
          tradePda: created.tradePda,
        });
        onSealedTrade(
          giveRes,
          effectiveGiveAmount,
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

    onSealedTrade(giveRes, effectiveGiveAmount, wantRes, wantAmount);
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        data-testid="trade-modal"
        className="max-h-[92vh] max-w-2xl overflow-y-auto border-2 border-[#DDA842] bg-[#FAF2E1] p-0 text-[#23150D] shadow-[0_28px_80px_rgba(8,4,1,0.8)]"
      >
        {/* Dark-Walnut Ornate Maritime Banner */}
        <DialogHeader className="border-b-2 border-[#C89438] bg-gradient-to-r from-[#24150C] via-[#3A2213] to-[#24150C] px-5 py-4 text-left text-[#FAF2E1]">
          <div className="flex flex-wrap items-start justify-between gap-3 pr-6">
            <div>
              <DialogTitle className="flex items-center gap-2 font-display text-xl font-extrabold text-[#FFF4DC]">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#F5CF87] bg-gradient-to-b from-[#F2C675] to-[#BD7011] text-[#1E120A]">
                  <ArrowLeftRight className="h-4 w-4" />
                </span>
                Mercado y Trueque Marítimo
              </DialogTitle>
              <DialogDescription className="mt-1 text-xs text-[#E5CFA8]">
                Elige cartas ilustradas para cambiar con puertos marítimos o
                negociar directo con tu rival.
              </DialogDescription>
            </div>
          </div>

          {/* Active Harbor Rates Strip */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full border border-[#8E6A44] bg-[#1D1109] px-2.5 py-0.5 text-[10px] font-bold text-[#E8D5B3]">
              <Anchor className="h-3 w-3 text-[#7DD3FC]" />
              Puertos activos:
            </span>
            {activePorts.length === 0 ? (
              <span className="rounded-full border border-[#6E4F33] bg-[#2C1B10] px-2.5 py-0.5 text-[10px] font-semibold text-[#D6BE96]">
                Tarifa base 4:1 · Conecta un puerto para bajar a 3:1 o 2:1
              </span>
            ) : (
              <>
                {hasAny3For1 && (
                  <Badge variant="ocean" className="py-0 text-[10px]">
                    General 3:1
                  </Badge>
                )}
                {ALL_RESOURCES.filter((r) => rates[r] === 2).map((r) => (
                  <Badge key={r} variant="gold" className="py-0 text-[10px]">
                    {RESOURCE_LABELS_ES[r]} 2:1
                  </Badge>
                ))}
              </>
            )}
          </div>
        </DialogHeader>

        <div className="space-y-4 p-5">
          <Tabs
            value={tab}
            onValueChange={(val) => {
              setErrorMsg(null);
              setTab(val === "p2p" ? "p2p" : "bank");
            }}
          >
            <TabsList className="grid w-full grid-cols-2 border border-[#D2B68A] bg-[#EAD6B3]">
              <TabsTrigger data-testid="trade-tab-bank" value="bank">
                Banco y Puertos ({bankRate}:1)
              </TabsTrigger>
              <TabsTrigger data-testid="trade-tab-p2p" value="p2p">
                Trueque con Rival
              </TabsTrigger>
            </TabsList>

            {/* 1. Outgoing Resource Card Picker */}
            <div className="mt-4">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#5D432E]">
                  1. Cartas que entregas
                </span>
                <span className="text-[11px] font-semibold text-[#7A5D44]">
                  {tab === "bank"
                    ? "Solo se iluminan las que alcanzan la tasa del banco"
                    : "Selecciona cualquier recurso de tu mano"}
                </span>
              </div>

              <div
                data-testid="trade-give-grid"
                className="grid grid-cols-5 gap-2"
              >
                {ALL_RESOURCES.map((res) => {
                  const held = player.resources[res];
                  const rate = rates[res];
                  const eligible = tab === "bank" ? held >= rate : held > 0;
                  const selected = giveRes === res;
                  const surface = CARD_SURFACE[res];

                  return (
                    <button
                      key={res}
                      type="button"
                      data-testid={`trade-give-${res}`}
                      onClick={() => handleSelectGive(res)}
                      className={cn(
                        "group relative flex flex-col overflow-hidden rounded-xl border-2 bg-gradient-to-b p-1 text-left transition-all",
                        surface.bg,
                        selected
                          ? "scale-[1.03] border-[#FFF3C4] ring-2 ring-[#E0AC48] shadow-[0_10px_22px_rgba(8,4,1,0.4)]"
                          : eligible
                          ? "border-[#FAF2E1]/85 hover:-translate-y-1 hover:border-[#FCD34D]"
                          : "border-[#6B5849] opacity-55 brightness-[0.65] grayscale-[75%]"
                      )}
                    >
                      <div className="flex items-center justify-between px-1 pb-0.5 text-[9px] font-extrabold text-[#FAF2E1]">
                        <span className="flex items-center gap-0.5">
                          <ResourceMicroEmblem
                            resource={res}
                            className="h-3 w-3"
                          />
                          {RESOURCE_SHORT_ES[res]}
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-1.5 py-0 text-[8.5px]",
                            eligible
                              ? "bg-[#1C5C36] text-[#ECFDF5]"
                              : "bg-black/45 text-[#E5D3B3]"
                          )}
                        >
                          {tab === "bank" ? `${held}/${rate}` : `×${held}`}
                        </span>
                      </div>

                      <div className="relative h-12 w-full overflow-hidden rounded-md border border-white/50">
                        <ResourceArtwork resource={res} />
                      </div>

                      <div
                        className={cn(
                          "mt-1 rounded bg-[#FAF2E1] py-0.5 text-center text-[9.5px] font-extrabold",
                          surface.text
                        )}
                      >
                        {RESOURCE_LABELS_ES[res]}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Visual Exchange Stage */}
            <div
              data-testid="trade-preview-stage"
              className="mt-4 flex flex-col items-stretch justify-between gap-3 rounded-2xl border-2 border-[#D2B68A] bg-gradient-to-b from-[#F5E6C8] to-[#EBDCB8] p-3.5 shadow-inner sm:flex-row sm:items-center"
            >
              {/* Outgoing side */}
              <div className="flex flex-1 items-center gap-2.5">
                <div className="relative h-16 w-12 shrink-0 overflow-hidden rounded-lg border-2 border-[#FAF2E1] shadow-md">
                  <ResourceArtwork resource={giveRes} />
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#6B503B]">
                    Entregas
                  </div>
                  <div className="font-display text-base font-extrabold text-[#23150D]">
                    {tab === "bank" ? bankRate : effectiveGiveAmount} ×{" "}
                    {RESOURCE_LABELS_ES[giveRes]}
                  </div>
                  {tab === "p2p" ? (
                    <div className="mt-1 flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="icon"
                        variant="secondary"
                        className="h-6 w-6"
                        disabled={effectiveGiveAmount <= 1}
                        onClick={() =>
                          setGiveAmount((a) => Math.max(1, a - 1))
                        }
                      >
                        <Minus className="h-3 w-3" />
                      </Button>
                      <span className="w-5 text-center text-xs font-extrabold">
                        {effectiveGiveAmount}
                      </span>
                      <Button
                        type="button"
                        size="icon"
                        variant="secondary"
                        className="h-6 w-6"
                        disabled={
                          effectiveGiveAmount >= Math.min(5, Math.max(1, heldGive))
                        }
                        onClick={() =>
                          setGiveAmount((a) =>
                            Math.min(5, Math.max(1, heldGive), a + 1)
                          )
                        }
                      >
                        <Plus className="h-3 w-3" />
                      </Button>
                    </div>
                  ) : (
                    <div className="text-[11px] font-semibold text-[#5D432E]">
                      Tienes {heldGive} en mano
                    </div>
                  )}
                </div>
              </div>

              {/* Center Balance & Swap */}
              <div className="flex flex-row items-center justify-center gap-2 sm:flex-col">
                <button
                  type="button"
                  onClick={handleSwapSides}
                  title="Invertir recursos"
                  className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#F5CF87] bg-gradient-to-b from-[#3A2213] to-[#21130B] text-[#FCD34D] shadow-md transition hover:scale-105"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
                <Badge variant={tab === "bank" ? "ocean" : "gold"} className="text-[10px]">
                  {tab === "bank"
                    ? `${bankRate}:1`
                    : `${effectiveGiveAmount}:${wantAmount}`}
                </Badge>
              </div>

              {/* Incoming side + Rival Avatar in P2P */}
              <div className="flex flex-1 items-center justify-end gap-2.5 text-right">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#6B503B]">
                    Recibes
                  </div>
                  <div className="font-display text-base font-extrabold text-[#1C5C36]">
                    +{tab === "bank" ? 1 : wantAmount} ×{" "}
                    {RESOURCE_LABELS_ES[wantRes]}
                  </div>
                  {tab === "p2p" ? (
                    <div className="mt-1 flex items-center justify-end gap-1.5">
                      <Button
                        type="button"
                        size="icon"
                        variant="secondary"
                        className="h-6 w-6"
                        disabled={wantAmount <= 1}
                        onClick={() =>
                          setWantAmount((a) => Math.max(1, a - 1))
                        }
                      >
                        <Minus className="h-3 w-3" />
                      </Button>
                      <span className="w-5 text-center text-xs font-extrabold">
                        {wantAmount}
                      </span>
                      <Button
                        type="button"
                        size="icon"
                        variant="secondary"
                        className="h-6 w-6"
                        disabled={wantAmount >= 4}
                        onClick={() =>
                          setWantAmount((a) => Math.min(4, a + 1))
                        }
                      >
                        <Plus className="h-3 w-3" />
                      </Button>
                    </div>
                  ) : (
                    <div className="text-[11px] font-semibold text-[#5D432E]">
                      Tienes {player.resources[wantRes]} en mano
                    </div>
                  )}
                </div>

                <div className="relative h-16 w-12 shrink-0 overflow-hidden rounded-lg border-2 border-[#FAF2E1] shadow-md">
                  <ResourceArtwork resource={wantRes} />
                </div>
              </div>
            </div>

            {/* 2. Incoming Resource Card Picker + 1-Card Build Suggestions */}
            <div className="mt-4">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#5D432E]">
                  2. Recurso que recibes
                </span>

                {oneCardNeeds.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="flex items-center gap-1 text-[10px] font-bold text-[#9A5B0B]">
                      <Sparkles className="h-3 w-3" />A 1 carta de:
                    </span>
                    {oneCardNeeds.slice(0, 3).map((need) => (
                      <button
                        key={`${need.buildKind}-${need.missingResource}`}
                        type="button"
                        onClick={() => {
                          if (need.missingResource !== giveRes) {
                            setWantRes(need.missingResource);
                          }
                        }}
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[10px] font-extrabold transition",
                          wantRes === need.missingResource
                            ? "border-[#1C5C36] bg-[#1C5C36] text-white"
                            : "border-[#D49E35] bg-[#FEF3C7] text-[#78350F] hover:bg-[#FDE68A]"
                        )}
                      >
                        {need.buildLabel} ({RESOURCE_LABELS_ES[need.missingResource]})
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div
                data-testid="trade-want-grid"
                className="grid grid-cols-5 gap-2"
              >
                {ALL_RESOURCES.map((res) => {
                  const isSameAsGive = res === giveRes;
                  const selected = wantRes === res;
                  const surface = CARD_SURFACE[res];

                  return (
                    <button
                      key={res}
                      type="button"
                      data-testid={`trade-want-${res}`}
                      disabled={isSameAsGive}
                      onClick={() => handleSelectWant(res)}
                      className={cn(
                        "group relative flex flex-col overflow-hidden rounded-xl border-2 bg-gradient-to-b p-1 text-left transition-all",
                        surface.bg,
                        isSameAsGive
                          ? "cursor-not-allowed border-[#6B5849] opacity-40 grayscale-[85%]"
                          : selected
                          ? "scale-[1.03] border-[#FFF3C4] ring-2 ring-[#22C55E] shadow-[0_10px_22px_rgba(8,4,1,0.4)]"
                          : "border-[#FAF2E1]/85 hover:-translate-y-1 hover:border-[#86EFAC]"
                      )}
                    >
                      <div className="flex items-center justify-between px-1 pb-0.5 text-[9px] font-extrabold text-[#FAF2E1]">
                        <span className="flex items-center gap-0.5">
                          <ResourceMicroEmblem
                            resource={res}
                            className="h-3 w-3"
                          />
                          {RESOURCE_SHORT_ES[res]}
                        </span>
                        <span className="rounded-full bg-black/40 px-1.5 py-0 text-[8.5px]">
                          ×{player.resources[res]}
                        </span>
                      </div>

                      <div className="relative h-12 w-full overflow-hidden rounded-md border border-white/50">
                        <ResourceArtwork resource={res} />
                      </div>

                      <div
                        className={cn(
                          "mt-1 rounded bg-[#FAF2E1] py-0.5 text-center text-[9.5px] font-extrabold",
                          surface.text
                        )}
                      >
                        {RESOURCE_LABELS_ES[res]}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {errorMsg && (
              <div className="mt-3 rounded-lg border border-[#E3A09E] bg-[#FBE6E5] p-3 text-xs font-medium text-[#921D1A]">
                {errorMsg}
              </div>
            )}

            <TabsContent value="bank" className="mt-4">
              <Button
                type="button"
                variant="gold"
                size="lg"
                data-testid="confirm-bank-trade-btn"
                className="w-full"
                disabled={!canBankTrade}
                onClick={() => {
                  onBankTrade(giveRes, bankRate, wantRes);
                  onClose();
                }}
              >
                {canBankTrade ? (
                  <>
                    <ArrowLeftRight className="h-4 w-4" />
                    Cambiar {bankRate} {RESOURCE_LABELS_ES[giveRes]} → 1{" "}
                    {RESOURCE_LABELS_ES[wantRes]}
                  </>
                ) : (
                  <>
                    <Lock className="h-4 w-4" />
                    Necesitas {bankRate} {RESOURCE_LABELS_ES[giveRes]} para este
                    cambio (tienes {heldGive})
                  </>
                )}
              </Button>
            </TabsContent>

            <TabsContent value="p2p" className="mt-4 space-y-3">
              {/* Rival Profile & Fairness Evaluation Strip */}
              {rivalPlayer && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4BC96] bg-[#EFE0C4] px-3.5 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <AvatarPortrait
                      appearance={rivalAvatar.appearance}
                      size="sm"
                      ringColor={rivalPlayer.color}
                      title={rivalPlayer.name}
                    />
                    <div>
                      <div className="text-xs font-extrabold text-[#23150D]">
                        {rivalPlayer.name}
                      </div>
                      <div className="text-[11px] font-medium text-[#5D432E]">
                        Tiene {totalResources(rivalPlayer.resources)} cartas en
                        mano
                      </div>
                    </div>
                  </div>

                  <Badge
                    variant={
                      offerBalance.tone === "generous"
                        ? "forest"
                        : offerBalance.tone === "fair"
                        ? "gold"
                        : "destructive"
                    }
                  >
                    {offerBalance.label}
                  </Badge>
                </div>
              )}

              <div className="flex flex-col gap-2 sm:flex-row">
                {matchPda && isProgramConfigured() && (
                  <Button
                    type="button"
                    variant="gold"
                    size="lg"
                    className="flex-1"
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
                  variant="gold"
                  size="lg"
                  data-testid="confirm-p2p-trade-btn"
                  className="flex-1"
                  disabled={!canRivalTrade || isSealing}
                  onClick={() => handleRivalTrade(false)}
                >
                  <ArrowLeftRight className="h-4 w-4" />
                  {heldGive < effectiveGiveAmount
                    ? `No tienes ${effectiveGiveAmount} ${RESOURCE_LABELS_ES[giveRes]}`
                    : `Proponer Trueque a ${rivalPlayer?.name ?? "Rival"}`}
                </Button>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </DialogContent>
    </Dialog>
  );
}
