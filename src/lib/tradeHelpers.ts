import { getPlayerTradeRate } from "@/game/expansion";
import {
  ALL_RESOURCES,
  BUILD_COSTS,
  GameState,
  Resource,
  ResourceHand,
} from "@/game/types";

export interface OneCardNeed {
  buildKind: "road" | "settlement" | "city" | "dev_card";
  buildLabel: string;
  missingResource: Resource;
}

export interface OfferBalance {
  label: string;
  tone: "generous" | "fair" | "demanding";
}

const BUILD_META: ReadonlyArray<{
  kind: OneCardNeed["buildKind"];
  label: string;
}> = [
  { kind: "road", label: "Camino" },
  { kind: "settlement", label: "Poblado" },
  { kind: "city", label: "Ciudad" },
  { kind: "dev_card", label: "Desarrollo" },
];

/**
 * Returns the active harbor/bank trade ratio (`2`, `3`, or `4`) for each resource.
 */
export function getPlayerPortRates(
  state: GameState,
  playerId: string
): Record<Resource, 2 | 3 | 4> {
  return {
    wood: getPlayerTradeRate(state, playerId, "wood"),
    brick: getPlayerTradeRate(state, playerId, "brick"),
    wheat: getPlayerTradeRate(state, playerId, "wheat"),
    sheep: getPlayerTradeRate(state, playerId, "sheep"),
    ore: getPlayerTradeRate(state, playerId, "ore"),
  };
}

/**
 * Picks a practical default `(give, want)` resource pair so the trade modal opens ready to act.
 */
export function pickDefaultTradePair(
  resources: ResourceHand,
  rates: Record<Resource, 2 | 3 | 4>
): { give: Resource; want: Resource } {
  const bankReady = ALL_RESOURCES.find((r) => resources[r] >= rates[r]);
  let give: Resource = bankReady ?? "wood";

  if (!bankReady) {
    let bestCount = -1;
    for (const r of ALL_RESOURCES) {
      if (resources[r] > bestCount) {
        bestCount = resources[r];
        give = r;
      }
    }
  }

  const others = ALL_RESOURCES.filter((r) => r !== give);
  const zeroNeed = others.find((r) => resources[r] === 0);
  let want: Resource = zeroNeed ?? others[0];

  if (!zeroNeed) {
    let lowest = Number.POSITIVE_INFINITY;
    for (const r of others) {
      if (resources[r] < lowest) {
        lowest = resources[r];
        want = r;
      }
    }
  }

  return { give, want };
}

/**
 * Finds builds/cards blocked by exactly 1 missing resource card so the trade UI can suggest them.
 */
export function getOneCardAwayNeeds(resources: ResourceHand): OneCardNeed[] {
  const results: OneCardNeed[] = [];

  for (const item of BUILD_META) {
    const cost = BUILD_COSTS[item.kind];
    let totalMissing = 0;
    let lastMissing: Resource | null = null;

    for (const r of ALL_RESOURCES) {
      const req = cost[r] ?? 0;
      const deficit = Math.max(0, req - resources[r]);
      if (deficit > 0) {
        totalMissing += deficit;
        lastMissing = r;
      }
    }

    if (totalMissing === 1 && lastMissing) {
      results.push({
        buildKind: item.kind,
        buildLabel: item.label,
        missingResource: lastMissing,
      });
    }
  }

  return results;
}

/**
 * Evaluates P2P trade offer fairness badge copy from outgoing vs requested card counts.
 */
export function evaluateOfferBalance(
  giveAmount: number,
  wantAmount: number
): OfferBalance {
  if (giveAmount > wantAmount) {
    return {
      label: "Oferta generosa · alta aceptación",
      tone: "generous",
    };
  }
  if (giveAmount === wantAmount) {
    return {
      label: "Trueque equilibrado 1:1",
      tone: "fair",
    };
  }
  return {
    label: "Exigente · pides más de lo que das",
    tone: "demanding",
  };
}
