import { ALL_RESOURCES, Resource, ResourceHand } from "@/game/types";

export interface HandCardItem {
  key: string;
  resource: Resource;
  copyIndex: number;
}

export interface FanCardSlot {
  rotationDeg: number;
  arcOffsetY: number;
  overlapPx: number;
  zIndex: number;
}

/**
 * Expands a player's aggregated resource counts into individual deterministically keyed
 * card descriptors so each physical card in hand animates independently.
 */
export function expandResourceHandToCards(
  resources: ResourceHand
): HandCardItem[] {
  const cards: HandCardItem[] = [];
  for (const resource of ALL_RESOURCES) {
    const count = Math.max(0, Math.floor(resources[resource] ?? 0));
    for (let i = 0; i < count; i++) {
      cards.push({
        key: `${resource}-${i}`,
        resource,
        copyIndex: i,
      });
    }
  }
  return cards;
}

/**
 * Computes curved hand-fan transforms (rotation angle, parabolic downward offset, horizontal
 * overlap, and stacking z-index) across `totalCards` playing cards.
 */
export function computeHandFanLayout(totalCards: number): FanCardSlot[] {
  if (totalCards <= 0) return [];
  if (totalCards === 1) {
    return [{ rotationDeg: 0, arcOffsetY: 0, overlapPx: 0, zIndex: 1 }];
  }

  const mid = (totalCards - 1) / 2;
  const maxHalfAngle = Math.min(20, Math.max(4, (totalCards - 1) * 3.4));
  const stepAngle = (maxHalfAngle * 2) / (totalCards - 1);

  let overlapValue = -10;
  if (totalCards >= 5 && totalCards <= 7) {
    overlapValue = -18;
  } else if (totalCards >= 8 && totalCards <= 10) {
    overlapValue = -28;
  } else if (totalCards >= 11) {
    overlapValue = Math.max(-46, -(12 + totalCards * 2.2));
  }

  const maxArcDrop = Math.min(22, totalCards * 2.4);
  const slots: FanCardSlot[] = [];

  for (let i = 0; i < totalCards; i++) {
    const rawRotation = -maxHalfAngle + i * stepAngle;
    const rotationDeg = Math.abs(rawRotation) < 1e-6 ? 0 : rawRotation;
    const norm = (i - mid) / Math.max(1, mid);
    const arcDrop = Math.round(norm * norm * maxArcDrop * 10) / 10;

    slots.push({
      rotationDeg,
      arcOffsetY: arcDrop === 0 ? 0 : arcDrop,
      overlapPx: i === 0 ? 0 : overlapValue,
      zIndex: i + 1,
    });
  }

  return slots;
}
