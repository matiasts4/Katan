import { GameState, MoveLogEntry, Resource } from "@/game/types";

export interface DiceHistogramBin {
  total: number;
  count: number;
  expected: number;
}

export interface DiceHistogramSummary {
  totalRolls: number;
  sevensCount: number;
  mostRolledTotal: number | null;
  bins: DiceHistogramBin[];
}

export interface PlayerStandingRow {
  playerId: string;
  name: string;
  color: string;
  settlementsVp: number;
  citiesVp: number;
  longestRoadVp: number;
  largestArmyVp: number;
  vpCardsCount: number;
  totalVp: number;
  publicVp: number;
}

export interface HexHarvestBadge {
  playerId: string;
  playerName: string;
  color: string;
  amount: number;
  resource: Resource;
}

const WAYS_OUT_OF_36: Record<number, number> = {
  2: 1,
  3: 2,
  4: 3,
  5: 4,
  6: 5,
  7: 6,
  8: 5,
  9: 4,
  10: 3,
  11: 2,
  12: 1,
};

/**
 * Aggregates all `ROLL_DICE` entries from `moveLog` into totals `2..12` alongside
 * theoretical 2d6 probability expectations (`(totalRolls * ways) / 36`).
 */
export function computeDiceHistogram(
  moveLog: readonly MoveLogEntry[]
): DiceHistogramSummary {
  const counts: Record<number, number> = {};
  for (let total = 2; total <= 12; total++) {
    counts[total] = 0;
  }

  let totalRolls = 0;
  for (const entry of moveLog) {
    if (entry.type !== "ROLL_DICE") continue;
    let total = Number(entry.payload?.total ?? 0);
    if ((!total || total < 2 || total > 12) && Array.isArray(entry.payload?.dice)) {
      const d = entry.payload.dice as number[];
      total = Number(d[0] ?? 0) + Number(d[1] ?? 0);
    }
    if (total >= 2 && total <= 12) {
      counts[total] += 1;
      totalRolls += 1;
    }
  }

  let mostRolledTotal: number | null = null;
  let maxCount = 0;
  const bins: DiceHistogramBin[] = [];

  for (let total = 2; total <= 12; total++) {
    const count = counts[total];
    if (count > maxCount) {
      maxCount = count;
      mostRolledTotal = total;
    }
    const expected = Number(((totalRolls * WAYS_OUT_OF_36[total]) / 36).toFixed(2));
    bins.push({ total, count, expected });
  }

  return {
    totalRolls,
    sevensCount: counts[7],
    mostRolledTotal,
    bins,
  };
}

/**
 * Ranks all players descending by `totalVictoryPoints` and breaks down each player's VP sources.
 */
export function computePlayerStandings(state: GameState): PlayerStandingRow[] {
  return state.players
    .map((p) => ({
      playerId: p.id,
      name: p.name,
      color: p.color,
      settlementsVp: p.settlementsBuilt,
      citiesVp: p.citiesBuilt * 2,
      longestRoadVp: state.longestRoadHolderId === p.id ? 2 : 0,
      largestArmyVp: state.largestArmyHolderId === p.id ? 2 : 0,
      vpCardsCount: p.devCards.filter((c) => c.type === "victory_point").length,
      totalVp: p.totalVictoryPoints,
      publicVp: p.victoryPoints,
    }))
    .sort((a, b) => b.totalVp - a.totalVp || b.publicVp - a.publicVp);
}

/**
 * Computes per-hex production badges (`+1` settlement, `+2` city) for the active `lastDice` roll,
 * omitting desert, non-matching totals, `7`, and any hex blocked by the Robber.
 */
export function computeHexHarvestBadges(
  state: GameState
): Record<string, HexHarvestBadge[]> {
  if (!state.lastDice) return {};
  const rollTotal = state.lastDice[0] + state.lastDice[1];
  if (rollTotal === 7) return {};

  const playerById = new Map(state.players.map((p) => [p.id, p]));
  const result: Record<string, HexHarvestBadge[]> = {};

  for (const hex of Object.values(state.board.hexes)) {
    if (
      hex.id === state.board.robberHexId ||
      hex.terrain === "desert" ||
      hex.numberToken !== rollTotal
    ) {
      continue;
    }

    const totalsByPlayer = new Map<string, number>();
    for (const vid of hex.vertexIds) {
      const building = state.board.vertices[vid]?.building;
      if (!building) continue;
      const gain = building.type === "city" ? 2 : 1;
      totalsByPlayer.set(
        building.playerId,
        (totalsByPlayer.get(building.playerId) ?? 0) + gain
      );
    }

    const badges: HexHarvestBadge[] = [];
    for (const [playerId, amount] of totalsByPlayer.entries()) {
      const player = playerById.get(playerId);
      if (!player || amount <= 0) continue;
      badges.push({
        playerId,
        playerName: player.name,
        color: player.color,
        amount,
        resource: hex.terrain,
      });
    }

    if (badges.length > 0) {
      result[hex.id] = badges;
    }
  }

  return result;
}
