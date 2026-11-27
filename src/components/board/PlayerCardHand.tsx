"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { canAfford } from "@/game/rules";
import {
  ALL_RESOURCES,
  BUILD_COSTS,
  DevCardInstance,
  GameState,
  PlayerState,
  Resource,
  ResourceHand,
  cloneHand,
  totalResources,
} from "@/game/types";
import {
  DEV_CARD_DESCRIPTIONS_ES,
  DEV_CARD_LABELS_ES,
  RESOURCE_LABELS_ES,
  RESOURCE_SHORT_ES,
} from "@/lib/gameLabels";
import { cn } from "@/lib/utils";
import {
  DevCardArtwork,
  ResourceArtwork,
  ResourceMicroEmblem,
} from "./ResourceCardArt";
import {
  computeHandFanLayout,
  expandResourceHandToCards,
} from "./handFanLayout";

interface PlayerCardHandProps {
  player: PlayerState;
  turnNumber: number;
  isHumanTurn: boolean;
  canActMain: boolean;
  devDeckCount: number;
  devCardPlayedThisTurn: boolean;
  phase: GameState["phase"];
  turnPhase: GameState["turnPhase"];
  subPhase: GameState["subPhase"];
  showDeckPill?: boolean;
  embedded?: boolean;
  onBuyDevCard: () => void;
  onPlayDevCard: (
    card: DevCardInstance,
    resources?: [Resource, Resource],
    resource?: Resource
  ) => void;
}

const CARD_ART: Record<
  Resource,
  {
    surface: string;
    rim: string;
    frameTint: string;
    footerBg: string;
    footerText: string;
  }
> = {
  wood: {
    surface: "from-[#2D7543] via-[#205832] to-[#143920]",
    rim: "border-[#A7DCBA]",
    frameTint: "border-[#D7F2DF]/55",
    footerBg: "bg-gradient-to-b from-[#FFFDF7] to-[#F3E2BE]",
    footerText: "text-[#174626]",
  },
  brick: {
    surface: "from-[#C85936] via-[#9E3D22] to-[#742814]",
    rim: "border-[#F0B49F]",
    frameTint: "border-[#FCE0D6]/55",
    footerBg: "bg-gradient-to-b from-[#FFFDF7] to-[#F3E2BE]",
    footerText: "text-[#7A2A14]",
  },
  wheat: {
    surface: "from-[#EBBA3F] via-[#CA901C] to-[#98670E]",
    rim: "border-[#F9E19B]",
    frameTint: "border-[#FFF5CC]/60",
    footerBg: "bg-gradient-to-b from-[#FFFDF7] to-[#F3E2BE]",
    footerText: "text-[#6D4708]",
  },
  sheep: {
    surface: "from-[#87C148] via-[#669B30] to-[#47721E]",
    rim: "border-[#C9E8A7]",
    frameTint: "border-[#ECFAE0]/55",
    footerBg: "bg-gradient-to-b from-[#FFFDF7] to-[#F3E2BE]",
    footerText: "text-[#385E14]",
  },
  ore: {
    surface: "from-[#737F94] via-[#515A6B] to-[#343B48]",
    rim: "border-[#CBD5E1]",
    frameTint: "border-[#E2E8F0]/55",
    footerBg: "bg-gradient-to-b from-[#FFFDF7] to-[#F3E2BE]",
    footerText: "text-[#1E293B]",
  },
};

export function PlayerCardHand({
  player,
  turnNumber,
  isHumanTurn,
  canActMain,
  devDeckCount,
  devCardPlayedThisTurn,
  phase,
  turnPhase,
  subPhase,
  showDeckPill = false,
  embedded = false,
  onBuyDevCard,
  onPlayDevCard,
}: PlayerCardHandProps) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [freshKeys, setFreshKeys] = useState<Set<string>>(new Set());
  const [deltaBadges, setDeltaBadges] = useState<
    Array<{ id: number; resource: Resource; delta: number }>
  >([]);
  const [pendingDevPrompt, setPendingDevPrompt] = useState<{
    card: DevCardInstance;
    resA: Resource;
    resB: Resource;
  } | null>(null);

  const mountedOnceRef = useRef(false);
  const prevKeysRef = useRef<Set<string>>(new Set());
  const prevResourcesRef = useRef<ResourceHand | null>(null);
  const badgeSeqRef = useRef(0);

  const resourceCards = useMemo(
    () => expandResourceHandToCards(player.resources),
    [player.resources]
  );

  const visibleDevCards = useMemo(
    () => player.devCards.filter((card) => !card.played),
    [player.devCards]
  );

  const combinedKeys = useMemo(
    () => [
      ...resourceCards.map((c) => c.key),
      ...visibleDevCards.map((c) => `dev-${c.id}`),
    ],
    [resourceCards, visibleDevCards]
  );

  const fanSlots = useMemo(
    () => computeHandFanLayout(combinedKeys.length),
    [combinedKeys.length]
  );

  // Detect newly dealt individual cards to trigger spring entrance animation
  useEffect(() => {
    const nextSet = new Set(combinedKeys);
    if (!mountedOnceRef.current) {
      mountedOnceRef.current = true;
      prevKeysRef.current = nextSet;
      return;
    }

    const newlyAdded = combinedKeys.filter((k) => !prevKeysRef.current.has(k));
    prevKeysRef.current = nextSet;

    if (newlyAdded.length === 0) return;

    setFreshKeys((curr) => {
      const updated = new Set(curr);
      newlyAdded.forEach((k) => updated.add(k));
      return updated;
    });

    const timer = setTimeout(() => {
      setFreshKeys((curr) => {
        const cleaned = new Set(curr);
        newlyAdded.forEach((k) => cleaned.delete(k));
        return cleaned;
      });
    }, 680);

    return () => clearTimeout(timer);
  }, [combinedKeys]);

  // Detect +N / -N resource deltas for floating feedback pills
  useEffect(() => {
    const prev = prevResourcesRef.current;
    const next = player.resources;
    prevResourcesRef.current = cloneHand(next);
    if (!prev) return;

    const spawned: Array<{ id: number; resource: Resource; delta: number }> = [];
    for (const res of ALL_RESOURCES) {
      const delta = next[res] - prev[res];
      if (delta !== 0) {
        badgeSeqRef.current += 1;
        spawned.push({ id: badgeSeqRef.current, resource: res, delta });
      }
    }

    if (spawned.length === 0) return;

    setDeltaBadges((curr) => [...curr, ...spawned]);
    const ids = new Set(spawned.map((s) => s.id));
    const timer = setTimeout(() => {
      setDeltaBadges((curr) => curr.filter((b) => !ids.has(b.id)));
    }, 1150);

    return () => clearTimeout(timer);
  }, [player.resources]);

  const totalCount = totalResources(player.resources);

  return (
    <>
      {/* Hand-Held Fan of Individual Cards */}
      <div
        className={cn(
          "pointer-events-none flex flex-col items-center",
          embedded
            ? "min-w-0 flex-1 lg:items-start"
            : "absolute inset-x-4 bottom-0 z-20 pb-2.5 sm:inset-x-[100px]"
        )}
      >
        {/* Floating +N / -N Gain & Spend Burst Badges */}
        {deltaBadges.length > 0 && (
          <div className="mb-1.5 flex flex-wrap justify-center gap-1.5">
            {deltaBadges.map((b) => (
              <span
                key={b.id}
                className={cn(
                  "animate-float-delta pointer-events-none relative !transform-none rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold shadow-md",
                  b.delta > 0
                    ? "border-[#86EFAC] bg-[#1C5C36] text-[#F0FDF4]"
                    : "border-[#FCA5A5] bg-[#B91C1C] text-[#FEF2F2]"
                )}
              >
                {b.delta > 0 ? `+${b.delta}` : b.delta}{" "}
                {RESOURCE_LABELS_ES[b.resource]}
              </span>
            ))}
          </div>
        )}

        {/* Resource Picker Popover when playing Abundancia / Monopolio */}
        {pendingDevPrompt && (
          <div className="pointer-events-auto mb-2 w-72 rounded-xl border-2 border-[#D2B68A] bg-[#FAF2E1]/95 p-3 text-xs text-[#23150D] shadow-xl backdrop-blur-sm">
            <div className="mb-2 font-bold">
              {DEV_CARD_LABELS_ES[pendingDevPrompt.card.type]}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={pendingDevPrompt.resA}
                onChange={(e) =>
                  setPendingDevPrompt({
                    ...pendingDevPrompt,
                    resA: e.target.value as Resource,
                  })
                }
                className="rounded-md border border-[#C9AF86] bg-[#FFFDF7] px-2 py-1 text-xs font-medium"
              >
                {ALL_RESOURCES.map((r) => (
                  <option key={r} value={r}>
                    {RESOURCE_LABELS_ES[r]}
                  </option>
                ))}
              </select>
              {pendingDevPrompt.card.type === "year_of_plenty" && (
                <select
                  value={pendingDevPrompt.resB}
                  onChange={(e) =>
                    setPendingDevPrompt({
                      ...pendingDevPrompt,
                      resB: e.target.value as Resource,
                    })
                  }
                  className="rounded-md border border-[#C9AF86] bg-[#FFFDF7] px-2 py-1 text-xs font-medium"
                >
                  {ALL_RESOURCES.map((r) => (
                    <option key={r} value={r}>
                      {RESOURCE_LABELS_ES[r]}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="mt-2.5 flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-7 px-2 text-[11px]"
                onClick={() => setPendingDevPrompt(null)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                size="sm"
                variant="gold"
                className="h-7 px-2.5 text-[11px]"
                onClick={() => {
                  const p = pendingDevPrompt;
                  onPlayDevCard(
                    p.card,
                    p.card.type === "year_of_plenty"
                      ? [p.resA, p.resB]
                      : undefined,
                    p.card.type === "monopoly" ? p.resA : undefined
                  );
                  setPendingDevPrompt(null);
                }}
              >
                Activar
              </Button>
            </div>
          </div>
        )}

        {/* Quick micro summary pill for large hands (7+ cards) */}
        {totalCount >= 7 && (
          <div className="pointer-events-auto mb-1 rounded-full border border-[#8E6A44] bg-[#24160D]/90 px-3 py-0.5 text-[10px] font-bold tracking-wide text-[#F6E4C2] shadow-sm backdrop-blur-sm">
            {ALL_RESOURCES.map(
              (r) => `${RESOURCE_SHORT_ES[r]}:${player.resources[r]}`
            ).join(" · ")}
          </div>
        )}

        {/* Physical Hand Fan */}
        <div
          data-testid="player-card-hand"
          className="flex min-h-[114px] items-end justify-center sm:min-h-[128px]"
        >
          {combinedKeys.length === 0 ? (
            <div className="pointer-events-auto mb-1 rounded-full border border-[#7B5A3C] bg-[#24160D]/85 px-4 py-1.5 text-center text-[11px] font-medium text-[#EAD6B3] shadow-lg backdrop-blur-sm">
              Mano vacía · Recibe cartas al colocar tu 2.º poblado o al tirar
              los dados
            </div>
          ) : (
            <>
              {resourceCards.map((item, idx) => {
                const slot = fanSlots[idx];
                const art = CARD_ART[item.resource];
                const hovered = hoveredKey === item.key;
                const isFresh = freshKeys.has(item.key);

                return (
                  <div
                    key={item.key}
                    data-testid={`hand-card-${item.key}`}
                    onMouseEnter={() => setHoveredKey(item.key)}
                    onMouseLeave={() =>
                      setHoveredKey((curr) => (curr === item.key ? null : curr))
                    }
                    style={{
                      marginLeft: `${slot.overlapPx}px`,
                      zIndex: hovered ? 60 : slot.zIndex,
                      transform: hovered
                        ? "translateY(-30px) rotate(0deg) scale(1.1)"
                        : `translateY(${slot.arcOffsetY}px) rotate(${slot.rotationDeg}deg)`,
                      transformOrigin: "bottom center",
                    }}
                    className={cn(
                      "pointer-events-auto relative h-[108px] w-[76px] shrink-0 cursor-pointer select-none rounded-xl border-2 border-[#FAF2E1] bg-gradient-to-b p-1 shadow-[0_8px_20px_rgba(8,4,1,0.58)] transition-all duration-200 ease-out sm:h-[122px] sm:w-[86px]",
                      art.surface,
                      hovered &&
                        "shadow-[0_20px_38px_rgba(8,4,1,0.78)] ring-2 ring-[#FCD34D]",
                      isFresh && "animate-hand-card-enter"
                    )}
                  >
                    <div
                      className={cn(
                        "flex h-full w-full flex-col items-center justify-between overflow-hidden rounded-lg border",
                        art.rim
                      )}
                    >
                      <div className="flex w-full items-center justify-between px-1.5 py-0.5 text-[#FAF2E1]">
                        <ResourceMicroEmblem
                          resource={item.resource}
                          className="h-3.5 w-3.5 drop-shadow-xs"
                        />
                        <span className="text-[8.5px] font-extrabold tracking-wide opacity-90">
                          {RESOURCE_SHORT_ES[item.resource].toUpperCase()}
                        </span>
                      </div>

                      {/* Illustrated Artwork Window */}
                      <div
                        className={cn(
                          "relative mx-1 mb-1 flex w-[calc(100%-8px)] flex-1 items-center justify-center overflow-hidden rounded-md border shadow-inner",
                          art.frameTint
                        )}
                      >
                        <ResourceArtwork
                          resource={item.resource}
                          className="h-full w-full object-cover"
                        />
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/18 via-transparent to-black/20" />
                      </div>

                      <div
                        className={cn(
                          "w-full border-t border-[#D6BA8C] py-0.5 text-center text-[10px] font-extrabold tracking-tight shadow-inner",
                          art.footerBg,
                          art.footerText
                        )}
                      >
                        {RESOURCE_LABELS_ES[item.resource]}
                      </div>
                    </div>
                  </div>
                );
              })}

              {visibleDevCards.map((card, devIdx) => {
                const slot = fanSlots[resourceCards.length + devIdx];
                const key = `dev-${card.id}`;
                const hovered = hoveredKey === key;
                const isFresh = freshKeys.has(key);
                const sameTurn = card.boughtTurn >= turnNumber;
                const isVp = card.type === "victory_point";
                const canPlay =
                  isHumanTurn &&
                  !isVp &&
                  !sameTurn &&
                  !devCardPlayedThisTurn &&
                  phase === "playing" &&
                  subPhase === "none" &&
                  (card.type === "knight"
                    ? turnPhase === "roll" || turnPhase === "main"
                    : turnPhase === "main");

                return (
                  <Tooltip key={card.id}>
                    <TooltipTrigger asChild>
                      <div
                        data-testid={`hand-card-${key}`}
                        onMouseEnter={() => setHoveredKey(key)}
                        onMouseLeave={() =>
                          setHoveredKey((curr) => (curr === key ? null : curr))
                        }
                        style={{
                          marginLeft: `${slot.overlapPx}px`,
                          zIndex: hovered ? 60 : slot.zIndex,
                          transform: hovered
                            ? "translateY(-30px) rotate(0deg) scale(1.1)"
                            : `translateY(${slot.arcOffsetY}px) rotate(${slot.rotationDeg}deg)`,
                          transformOrigin: "bottom center",
                        }}
                        className={cn(
                          "pointer-events-auto relative h-[108px] w-[80px] shrink-0 cursor-pointer select-none rounded-xl border-2 border-[#E5B85B] bg-gradient-to-b from-[#23395D] via-[#182742] to-[#101A2E] p-1 text-[#FAF2E1] shadow-[0_8px_20px_rgba(8,4,1,0.58)] transition-all duration-200 ease-out sm:h-[122px] sm:w-[90px]",
                          hovered &&
                            "shadow-[0_20px_38px_rgba(8,4,1,0.78)] ring-2 ring-[#FCD34D]",
                          isFresh && "animate-hand-card-enter"
                        )}
                      >
                        <div className="flex h-full w-full flex-col items-center justify-between overflow-hidden rounded-lg border border-[#E5B85B]/45 px-1 py-1 text-center">
                          <div className="flex w-full items-center justify-between px-0.5 text-[8.5px] font-bold text-[#FDE68A]">
                            <span>{DEV_CARD_LABELS_ES[card.type]}</span>
                            <span>
                              {isVp
                                ? "+1 PV"
                                : sameTurn
                                ? "Próx."
                                : "Lista"}
                            </span>
                          </div>
                          <div className="relative flex w-full flex-1 items-center justify-center overflow-hidden rounded border border-[#E5B85B]/35 bg-[#101C33]">
                            <DevCardArtwork
                              type={card.type}
                              className="h-full w-full"
                            />
                          </div>
                          {!isVp ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="gold"
                              disabled={!canPlay}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (
                                  card.type === "year_of_plenty" ||
                                  card.type === "monopoly"
                                ) {
                                  setPendingDevPrompt({
                                    card,
                                    resA: "wood",
                                    resB: "ore",
                                  });
                                } else {
                                  onPlayDevCard(card);
                                }
                              }}
                              className="mt-1 h-5 w-full px-1 text-[9px]"
                            >
                              Jugar
                            </Button>
                          ) : (
                            <Badge variant="gold" className="mt-1 px-1.5 py-0 text-[9px]">
                              Secreta
                            </Badge>
                          )}
                        </div>
                      </div>
                    </TooltipTrigger>
                    <TooltipContent>
                      {DEV_CARD_DESCRIPTIONS_ES[card.type]}
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </>
          )}
        </div>
      </div>

      {/* Bottom-Right Floating Dev Deck Purchase Pill (optional when Build Popover is used) */}
      {showDeckPill && (
        <div
          data-testid="dev-deck-pill"
          className="pointer-events-auto absolute bottom-3 right-3 z-20 flex flex-col items-end gap-1 rounded-xl border-2 border-[#D2B68A] bg-[#FAF2E1]/95 px-2.5 py-2 text-[#23150D] shadow-lg backdrop-blur-sm"
        >
          <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[#5A402C]">
            <span>Desarrollo</span>
            <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
              Mazo {devDeckCount}
            </Badge>
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="gold"
                className="h-7 px-2.5 text-[11px]"
                disabled={
                  !canActMain ||
                  devDeckCount === 0 ||
                  !canAfford(player.resources, BUILD_COSTS.dev_card)
                }
                onClick={onBuyDevCard}
              >
                <Sparkles className="h-3 w-3" />
                Comprar (1T 1O 1Mi)
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              Comprar carta de desarrollo (1 Trigo + 1 Oveja + 1 Mineral)
            </TooltipContent>
          </Tooltip>
        </div>
      )}
    </>
  );
}
