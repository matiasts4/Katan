"use client";

import React from "react";
import { Lock, Sparkles, X } from "lucide-react";
import { BUILD_COSTS, GameState, PlayerState, Resource } from "@/game/types";
import {
  BuildCardKind,
  countBuildableOptions,
  evaluateBuildOptions,
} from "@/lib/buildAvailability";
import { RESOURCE_SHORT_ES } from "@/lib/gameLabels";
import { cn } from "@/lib/utils";

interface BuildCardDeckProps {
  player: PlayerState;
  isHumanTurn: boolean;
  canMainAct: boolean;
  turnPhase: GameState["turnPhase"];
  devDeckCount: number;
  validRoadSpots: number;
  validSettlementSpots: number;
  validCitySpots: number;
  buildMode: "settlement" | "road" | "city" | null;
  onSelectBuildMode: (mode: "road" | "settlement" | "city") => void;
  onBuyDevCard: () => void;
  onClose: () => void;
}

const COST_CHIP_TONES: Record<Resource, string> = {
  wood: "border-[#73B587] bg-[#1F542F] text-[#E8F7ED]",
  brick: "border-[#E39B83] bg-[#9E3A1E] text-[#FDF1ED]",
  wheat: "border-[#F3D175] bg-[#B47D12] text-[#FFF9E6]",
  sheep: "border-[#B3DB88] bg-[#558724] text-[#F4FBE8]",
  ore: "border-[#B6BECC] bg-[#4C5462] text-[#F2F5FA]",
};

const BUILD_CARD_THEMES: Record<
  BuildCardKind,
  {
    surface: string;
    rim: string;
    medallionBg: string;
    title: string;
    fanDeg: number;
  }
> = {
  road: {
    surface: "from-[#2763A8] via-[#1C4A82] to-[#123159]",
    rim: "border-[#99C5F5]",
    medallionBg: "bg-[#E8F3FF]",
    title: "Camino",
    fanDeg: -2.2,
  },
  settlement: {
    surface: "from-[#C85936] via-[#9E3D22] to-[#742814]",
    rim: "border-[#F0B7A4]",
    medallionBg: "bg-[#FDF0EB]",
    title: "Poblado",
    fanDeg: -0.7,
  },
  city: {
    surface: "from-[#2C7847] via-[#1F5A34] to-[#143D23]",
    rim: "border-[#9BD6AF]",
    medallionBg: "bg-[#E9F7EE]",
    title: "Ciudad",
    fanDeg: 0.7,
  },
  dev_card: {
    surface: "from-[#2A3F68] via-[#1B2B4B] to-[#111B33]",
    rim: "border-[#E5B85B]",
    medallionBg: "bg-[#192845]",
    title: "Desarrollo",
    fanDeg: 2.2,
  },
};

function BuildCardArtwork({ kind }: { kind: BuildCardKind }) {
  switch (kind) {
    case "road":
      return (
        <svg viewBox="0 0 64 64" className="h-11 w-11" aria-hidden="true">
          <path
            d="M10 52 C18 39, 28 36, 34 28 C40 20, 44 13, 54 10"
            stroke="#5D412C"
            strokeWidth="15"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M10 52 C18 39, 28 36, 34 28 C40 20, 44 13, 54 10"
            stroke="#DFC49A"
            strokeWidth="10.5"
            strokeLinecap="round"
            fill="none"
          />
          <ellipse cx="19" cy="44" rx="4" ry="2.6" fill="#A68B64" />
          <ellipse cx="32" cy="30" rx="4" ry="2.6" fill="#A68B64" />
          <ellipse cx="44" cy="17" rx="3.4" ry="2.2" fill="#A68B64" />
          <rect x="8" y="34" width="5" height="9" rx="1.5" fill="#7D4C29" />
          <rect x="49" y="18" width="5" height="9" rx="1.5" fill="#7D4C29" />
        </svg>
      );
    case "settlement":
      return (
        <svg viewBox="0 0 64 64" className="h-11 w-11" aria-hidden="true">
          <ellipse cx="32" cy="52" rx="22" ry="5.5" fill="#C9A87C" />
          <rect x="41" y="13" width="6" height="14" rx="1.5" fill="#8C3E24" />
          <path
            d="M16 32 L32 15 L48 32 Z"
            fill="#A6341C"
            stroke="#5E1B0D"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <rect
            x="19"
            y="31"
            width="26"
            height="20"
            rx="2"
            fill="#E8C698"
            stroke="#5E3A20"
            strokeWidth="1.8"
          />
          <rect x="28" y="38" width="8" height="13" rx="1.2" fill="#63371B" />
          <rect
            x="21.5"
            y="35"
            width="5.5"
            height="5.5"
            rx="1"
            fill="#FCD34D"
            stroke="#63371B"
            strokeWidth="1"
          />
          <rect
            x="37"
            y="35"
            width="5.5"
            height="5.5"
            rx="1"
            fill="#FCD34D"
            stroke="#63371B"
            strokeWidth="1"
          />
        </svg>
      );
    case "city":
      return (
        <svg viewBox="0 0 64 64" className="h-11 w-11" aria-hidden="true">
          <ellipse cx="32" cy="53" rx="24" ry="5.5" fill="#9BB3A2" />
          <rect
            x="15"
            y="20"
            width="15"
            height="31"
            rx="1.5"
            fill="#D2C2A8"
            stroke="#453A2E"
            strokeWidth="1.6"
          />
          <path
            d="M13 21 L22.5 9 L32 21 Z"
            fill="#1E5C3A"
            stroke="#0F3520"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M22.5 5 V10 M22.5 5 L31 7.5 L22.5 10"
            stroke="#7A4C1E"
            strokeWidth="1.5"
            fill="#F59E0B"
          />
          <rect
            x="29"
            y="31"
            width="21"
            height="20"
            rx="1.5"
            fill="#E5D5BA"
            stroke="#453A2E"
            strokeWidth="1.6"
          />
          <path
            d="M27 32 L39.5 23 L52 32 Z"
            fill="#2A7A4D"
            stroke="#0F3520"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <rect x="20" y="27" width="4.5" height="6.5" rx="1.5" fill="#FCD34D" />
          <rect x="34" y="38" width="4.5" height="6" rx="1.2" fill="#FCD34D" />
          <rect x="42" y="38" width="4.5" height="6" rx="1.2" fill="#FCD34D" />
        </svg>
      );
    case "dev_card":
      return (
        <svg viewBox="0 0 64 64" className="h-11 w-11" aria-hidden="true">
          <rect
            x="16"
            y="11"
            width="32"
            height="42"
            rx="5"
            fill="#F5E5C3"
            stroke="#DDA842"
            strokeWidth="2.5"
          />
          <circle
            cx="32"
            cy="29"
            r="10"
            fill="#23395D"
            stroke="#DDA842"
            strokeWidth="2"
          />
          <path
            d="M32 21 L34.6 26.5 L40.5 29 L34.6 31.5 L32 37 L29.4 31.5 L23.5 29 L29.4 26.5 Z"
            fill="#FCD34D"
          />
          <path
            d="M22 45 H42"
            stroke="#8C6239"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

/**
 * Collectible card tray showing clearly lit ("encendidas") truly buildable options vs
 * dimmed matte ("apagadas") locked options with exact block reasons.
 */
export function BuildCardDeck({
  player,
  isHumanTurn,
  canMainAct,
  turnPhase,
  devDeckCount,
  validRoadSpots,
  validSettlementSpots,
  validCitySpots,
  buildMode,
  onSelectBuildMode,
  onBuyDevCard,
  onClose,
}: BuildCardDeckProps) {
  const statuses = evaluateBuildOptions({
    player,
    isHumanTurn,
    canMainAct,
    turnPhase,
    devDeckCount,
    validRoadSpots,
    validSettlementSpots,
    validCitySpots,
  });

  const buildableCount = countBuildableOptions(statuses);

  const cards: Array<{
    kind: BuildCardKind;
    cost: Partial<Record<Resource, number>>;
    stockLabel: string;
    vpTag?: string;
    selected: boolean;
    onClick: () => void;
  }> = [
    {
      kind: "road",
      cost: BUILD_COSTS.road,
      stockLabel: `Quedan ${statuses.road.remaining}`,
      selected: buildMode === "road",
      onClick: () => onSelectBuildMode("road"),
    },
    {
      kind: "settlement",
      cost: BUILD_COSTS.settlement,
      stockLabel: `Quedan ${statuses.settlement.remaining}`,
      vpTag: "+1 PV",
      selected: buildMode === "settlement",
      onClick: () => onSelectBuildMode("settlement"),
    },
    {
      kind: "city",
      cost: BUILD_COSTS.city,
      stockLabel: `Quedan ${statuses.city.remaining}`,
      vpTag: "+2 PV",
      selected: buildMode === "city",
      onClick: () => onSelectBuildMode("city"),
    },
    {
      kind: "dev_card",
      cost: BUILD_COSTS.dev_card,
      stockLabel: `Mazo: ${statuses.dev_card.remaining}`,
      vpTag: "Sorpresa",
      selected: false,
      onClick: onBuyDevCard,
    },
  ];

  return (
    <div
      data-testid="build-popover"
      className="pointer-events-auto absolute bottom-[148px] right-[84px] z-30 max-w-[calc(100vw-100px)] rounded-2xl border-2 border-[#DDA842] bg-[#24160D]/95 p-3 shadow-[0_24px_60px_rgba(8,4,1,0.78)] backdrop-blur-md"
    >
      <div className="mb-2.5 flex items-center justify-between gap-4 px-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <div>
            <div className="font-display text-xs font-extrabold uppercase tracking-wider text-[#FCD34D]">
              Cartas de Construcción
            </div>
            <div className="text-[10px] font-medium text-[#E5CFA8]">
              {canMainAct
                ? "Iluminadas = listas para jugar · Apagadas = bloqueadas"
                : "Tira los dados para desbloquear construcciones"}
            </div>
          </div>

          <span
            data-testid="build-deck-available-summary"
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold",
              buildableCount > 0
                ? "border-[#86EFAC]/75 bg-[#1C5C36] text-[#ECFDF5]"
                : "border-[#635042] bg-[#18100B] text-[#A89684]"
            )}
          >
            {buildableCount > 0 && <Sparkles className="h-3 w-3 text-[#FDE68A]" />}
            {buildableCount === 0
              ? "Ninguna disponible"
              : buildableCount === 1
              ? "1 disponible"
              : `${buildableCount} disponibles`}
          </span>
        </div>

        <button
          type="button"
          aria-label="Cerrar menú construir"
          onClick={onClose}
          className="rounded-lg border border-[#7D5A36] bg-[#362114] p-1 text-[#EAD5B2] transition hover:bg-[#4B2F1D]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex flex-wrap items-end justify-center gap-2 sm:flex-nowrap sm:gap-2.5">
        {cards.map((card, idx) => {
          const status = statuses[card.kind];
          const lit = status.canBuild;
          const theme = BUILD_CARD_THEMES[card.kind];
          const costEntries = Object.entries(card.cost) as Array<
            [Resource, number]
          >;

          return (
            <button
              key={card.kind}
              type="button"
              data-testid={`build-card-${card.kind}`}
              data-buildable={lit ? "true" : "false"}
              data-block-reason={status.reason}
              disabled={!lit}
              onClick={card.onClick}
              style={{
                animationDelay: `${idx * 50}ms`,
                transform: card.selected
                  ? "translateY(-12px) rotate(0deg) scale(1.06)"
                  : lit
                  ? `rotate(${theme.fanDeg}deg)`
                  : `rotate(${theme.fanDeg}deg) scale(0.95)`,
              }}
              className={cn(
                "animate-build-card-deal group relative h-[170px] w-[106px] shrink-0 select-none rounded-xl border-2 bg-gradient-to-b p-1 text-left transition-all duration-200 ease-out sm:h-[182px] sm:w-[114px]",
                theme.surface,
                lit
                  ? "cursor-pointer border-[#FFF3C4] shadow-[0_0_24px_rgba(245,193,86,0.36),0_12px_24px_rgba(8,4,1,0.7)] ring-2 ring-[#F5C156]/90 hover:-translate-y-3.5 hover:!rotate-0 hover:scale-[1.07] hover:ring-[#FDE68A]"
                  : "cursor-not-allowed border-[#59493C] opacity-55 shadow-none brightness-[0.52] grayscale-[92%]",
                card.selected &&
                  "shadow-[0_18px_36px_rgba(8,4,1,0.82)] ring-2 ring-[#FDE047]"
              )}
            >
              <div
                className={cn(
                  "flex h-full w-full flex-col items-center justify-between overflow-hidden rounded-lg border",
                  lit ? theme.rim : "border-[#6B5A4D]"
                )}
              >
                {/* Top Stock & VP Tag */}
                <div className="flex w-full items-center justify-between px-1.5 pt-1 text-[9px] font-extrabold text-[#FAF2E1]">
                  <span className="truncate opacity-90">{card.stockLabel}</span>
                  {card.vpTag && (
                    <span className="rounded-full bg-black/40 px-1.5 py-0.5 text-[8px] font-extrabold text-[#FDE68A]">
                      {card.vpTag}
                    </span>
                  )}
                </div>

                {/* Illustrated Artwork Medallion */}
                <div
                  className={cn(
                    "flex h-12 w-12 items-center justify-center rounded-full border-2 shadow-inner transition-transform duration-200 sm:h-14 sm:w-14",
                    theme.medallionBg,
                    lit
                      ? "border-[#FFF6D6] group-hover:scale-105"
                      : "border-[#8C7B6B]"
                  )}
                >
                  <BuildCardArtwork kind={card.kind} />
                </div>

                {/* High-Contrast Availability Status Pill */}
                <div
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[8px] font-extrabold uppercase tracking-wide",
                    lit
                      ? "border border-[#86EFAC]/80 bg-[#1C5C36] text-[#DCFCE7]"
                      : "border border-[#756254] bg-[#1C140F] text-[#B8A898]"
                  )}
                >
                  {lit ? (
                    <>
                      <span className="h-1.5 w-1.5 rounded-full bg-[#4ADE80]" />
                      Listo
                    </>
                  ) : (
                    <>
                      <Lock className="h-2.5 w-2.5 shrink-0" />
                      {status.reasonLabel}
                    </>
                  )}
                </div>

                {/* Color-Coded Cost Strip */}
                <div className="flex flex-wrap items-center justify-center gap-0.5 px-1">
                  {costEntries.map(([res, qty]) => {
                    const hasEnough = player.resources[res] >= qty;
                    return (
                      <span
                        key={res}
                        className={cn(
                          "rounded px-1 py-0.5 text-[8px] font-extrabold leading-none shadow-xs",
                          hasEnough
                            ? cn("border", COST_CHIP_TONES[res])
                            : "border border-[#FCA5A5]/70 bg-[#2C1414]/85 text-[#FECACA]"
                        )}
                      >
                        {qty}
                        {RESOURCE_SHORT_ES[res]}
                      </span>
                    );
                  })}
                </div>

                {/* Bright Cream Ribbon (Lit) vs Dark Matte Ribbon (Off) */}
                <div
                  className={cn(
                    "w-full py-1 text-center text-[11px] font-extrabold tracking-tight",
                    lit
                      ? "bg-[#FFF8E6] text-[#1E120A]"
                      : "bg-[#32271F] text-[#9E8F80]"
                  )}
                >
                  {theme.title}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
