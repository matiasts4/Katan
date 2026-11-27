import { describe, expect, it } from "vitest";
import { computeHandFanLayout, expandResourceHandToCards } from "../handFanLayout";

describe("handFanLayout", () => {
  it("expands resource counts into individual deterministically keyed playing cards", () => {
    const empty = expandResourceHandToCards({
      wood: 0,
      brick: 0,
      wheat: 0,
      sheep: 0,
      ore: 0,
    });
    expect(empty).toEqual([]);

    const cards = expandResourceHandToCards({
      wood: 2,
      brick: 1,
      wheat: 0,
      sheep: 1,
      ore: 0,
    });
    expect(cards).toHaveLength(4);
    expect(cards.map((c) => c.key)).toEqual([
      "wood-0",
      "wood-1",
      "brick-0",
      "sheep-0",
    ]);
    expect(cards.map((c) => c.resource)).toEqual([
      "wood",
      "wood",
      "brick",
      "sheep",
    ]);
  });

  it("computes symmetric curved hand fan slots and clamps wide hands safely", () => {
    expect(computeHandFanLayout(0)).toEqual([]);

    const single = computeHandFanLayout(1);
    expect(single).toHaveLength(1);
    expect(single[0].rotationDeg).toBe(0);
    expect(single[0].arcOffsetY).toBe(0);

    const five = computeHandFanLayout(5);
    expect(five).toHaveLength(5);
    expect(five[2].rotationDeg).toBe(0);
    expect(five[2].arcOffsetY).toBe(0);
    expect(five[0].rotationDeg).toBeLessThan(0);
    expect(five[4].rotationDeg).toBeCloseTo(-five[0].rotationDeg, 5);
    expect(five[0].arcOffsetY).toBeGreaterThan(0);
    expect(five[4].arcOffsetY).toBeCloseTo(five[0].arcOffsetY, 5);

    const twelve = computeHandFanLayout(12);
    expect(twelve).toHaveLength(12);
    for (let i = 0; i < twelve.length; i++) {
      expect(Math.abs(twelve[i].rotationDeg)).toBeLessThanOrEqual(22);
      expect(twelve[i].zIndex).toBe(i + 1);
    }
    expect(twelve[1].overlapPx).toBeLessThan(five[1].overlapPx);
  });
});
