import { canAfford } from "@/game/rules";
import {
  BUILD_COSTS,
  BUILD_LIMITS,
  GameState,
  PlayerState,
} from "@/game/types";

export type BuildCardKind = "road" | "settlement" | "city" | "dev_card";

export type BuildBlockReason =
  | "ready"
  | "rival_turn"
  | "roll_first"
  | "no_stock"
  | "missing_resources"
  | "no_valid_spot";

export interface BuildOptionStatus {
  kind: BuildCardKind;
  canBuild: boolean;
  affordable: boolean;
  hasStock: boolean;
  hasValidSpot: boolean;
  remaining: number;
  reason: BuildBlockReason;
  reasonLabel: string;
}

export interface BuildAvailabilityInput {
  player: PlayerState;
  isHumanTurn: boolean;
  canMainAct: boolean;
  turnPhase: GameState["turnPhase"];
  devDeckCount: number;
  validRoadSpots: number;
  validSettlementSpots: number;
  validCitySpots: number;
}

function evaluateSingleOption(
  kind: BuildCardKind,
  input: BuildAvailabilityInput,
  remaining: number,
  hasValidSpot: boolean
): BuildOptionStatus {
  const affordable = canAfford(input.player.resources, BUILD_COSTS[kind]);
  const hasStock = remaining > 0;

  let reason: BuildBlockReason = "ready";
  let reasonLabel = "Disponible";

  if (!input.isHumanTurn) {
    reason = "rival_turn";
    reasonLabel = "Turno rival";
  } else if (!input.canMainAct) {
    reason = "roll_first";
    reasonLabel = input.turnPhase === "roll" ? "Tira dados" : "En espera";
  } else if (!hasStock) {
    reason = "no_stock";
    reasonLabel = kind === "dev_card" ? "Mazo vacío" : "Sin piezas";
  } else if (!hasValidSpot) {
    reason = "no_valid_spot";
    reasonLabel = kind === "city" ? "Sin poblado" : "Sin espacio";
  } else if (!affordable) {
    reason = "missing_resources";
    reasonLabel = "Faltan recursos";
  }

  return {
    kind,
    canBuild: reason === "ready",
    affordable,
    hasStock,
    hasValidSpot,
    remaining: Math.max(0, remaining),
    reason,
    reasonLabel,
  };
}

/**
 * Evaluates true buildability of each construction/card option, checking turn phase,
 * remaining piece/deck stock, legal board placements, and held resources.
 */
export function evaluateBuildOptions(
  input: BuildAvailabilityInput
): Record<BuildCardKind, BuildOptionStatus> {
  return {
    road: evaluateSingleOption(
      "road",
      input,
      BUILD_LIMITS.road - input.player.roadsBuilt,
      input.validRoadSpots > 0
    ),
    settlement: evaluateSingleOption(
      "settlement",
      input,
      BUILD_LIMITS.settlement - input.player.settlementsBuilt,
      input.validSettlementSpots > 0
    ),
    city: evaluateSingleOption(
      "city",
      input,
      BUILD_LIMITS.city - input.player.citiesBuilt,
      input.validCitySpots > 0
    ),
    dev_card: evaluateSingleOption(
      "dev_card",
      input,
      input.devDeckCount,
      true
    ),
  };
}

/**
 * Counts how many construction/card options are currently truly buildable.
 */
export function countBuildableOptions(
  statuses: Record<BuildCardKind, BuildOptionStatus>
): number {
  return (Object.values(statuses) as BuildOptionStatus[]).filter(
    (s) => s.canBuild
  ).length;
}
