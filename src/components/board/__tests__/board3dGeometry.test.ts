import { describe, expect, it } from "vitest";
import { Edge, Vertex } from "@/game/types";
import {
  WORLD_SCALE,
  computePortTransform,
  computeRoadTransform,
  getTilePropPositions,
  toWorldXZ,
} from "../board3dGeometry";

describe("board3dGeometry", () => {
  it("converts 2D board pixel coordinates into Three.js world XZ coordinates", () => {
    expect(WORLD_SCALE).toBeCloseTo(1 / 56, 6);
    const [xRight, zRight] = toWorldXZ(56, 0);
    expect(xRight).toBeCloseTo(1, 5);
    expect(zRight).toBeCloseTo(0, 5);

    const [xDown, zDown] = toWorldXZ(0, 56);
    expect(xDown).toBeCloseTo(0, 5);
    expect(zDown).toBeCloseTo(1, 5);
  });

  it("computes midpoint, length, and rotationY for horizontal, vertical, and diagonal roads", () => {
    const horizontal: Edge = {
      id: "e_h",
      vA: "a",
      vB: "b",
      x1: 0,
      y1: 0,
      x2: 56,
      y2: 0,
      ownerId: null,
    };
    const hRes = computeRoadTransform(horizontal);
    expect(hRes.x).toBeCloseTo(0.5, 5);
    expect(hRes.z).toBeCloseTo(0, 5);
    expect(hRes.length).toBeCloseTo(1, 5);
    expect(hRes.rotationY).toBeCloseTo(0, 5);

    const vertical: Edge = {
      id: "e_v",
      vA: "a",
      vB: "b",
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 56,
      ownerId: null,
    };
    const vRes = computeRoadTransform(vertical);
    expect(vRes.x).toBeCloseTo(0, 5);
    expect(vRes.z).toBeCloseTo(0.5, 5);
    expect(vRes.length).toBeCloseTo(1, 5);
    expect(vRes.rotationY).toBeCloseTo(-Math.PI / 2, 5);

    const diagonal: Edge = {
      id: "e_d",
      vA: "a",
      vB: "b",
      x1: 0,
      y1: 0,
      x2: 28,
      y2: 48.497,
      ownerId: null,
    };
    const dRes = computeRoadTransform(diagonal);
    expect(dRes.length).toBeCloseTo(1, 3);
    expect(dRes.rotationY).toBeCloseTo(-Math.atan2(48.497 / 56, 28 / 56), 4);
  });

  it("projects coastal port docks outward away from board origin without overlapping hexes", () => {
    const coastalVertex: Vertex = {
      id: "v_coast",
      x: 112,
      y: 0,
      adjacentHexIds: ["h_1_0"],
      adjacentVertexIds: [],
      adjacentEdgeIds: [],
      ownerId: null,
      building: null,
      port: "3:1",
    };

    const [vx, vz] = toWorldXZ(coastalVertex.x, coastalVertex.y);
    const port = computePortTransform(coastalVertex);
    const vertexRadius = Math.hypot(vx, vz);
    const dockRadius = Math.hypot(port.dockX, port.dockZ);

    expect(dockRadius).toBeGreaterThan(vertexRadius);
    expect(port.dockX).toBeGreaterThan(vx);
    expect(port.dockZ).toBeCloseTo(0, 5);
  });

  it("keeps deterministic tile prop positions outside the central number token zone", () => {
    const props = getTilePropPositions(1, -1, 5);
    expect(props).toHaveLength(5);
    for (const p of props) {
      const dist = Math.hypot(p.dx, p.dz);
      expect(dist).toBeGreaterThanOrEqual(0.45);
      expect(dist).toBeLessThanOrEqual(0.78);
    }
  });
});
