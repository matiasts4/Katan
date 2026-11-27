import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { PortNode, VertexNode } from "@/game/types";
import {
  DIE_FACE_NORMALS,
  computeEdgeRoadTransform,
  computePort3DTransform,
  getDiceLandingSpots,
  getDieFaceEuler,
  getTilePropPositions,
  sampleDiceRollPhase,
  toWorldXZ,
} from "../board3dGeometry";

describe("board3dGeometry", () => {
  it("converts 2D pixel coordinates dynamically using hexSize into Three.js world XZ coordinates", () => {
    const [xRight, zRight] = toWorldXZ(60, 0, 60);
    expect(xRight).toBeCloseTo(1, 5);
    expect(zRight).toBeCloseTo(0, 5);

    const [xDown, zDown] = toWorldXZ(0, 60, 60);
    expect(xDown).toBeCloseTo(0, 5);
    expect(zDown).toBeCloseTo(1, 5);

    const [scaledX, scaledZ] = toWorldXZ(28, -56, 56);
    expect(scaledX).toBeCloseTo(0.5, 5);
    expect(scaledZ).toBeCloseTo(-1, 5);
  });

  it("computes midpoint, length, and rotationY from Dev B VertexNode endpoints", () => {
    const vO: VertexNode = {
      id: "v0",
      x: 0,
      y: 0,
      adjacentVertexIds: [],
      adjacentEdgeIds: [],
      adjacentHexIds: [],
      portId: null,
      building: null,
    };
    const vRight: VertexNode = { ...vO, id: "v1", x: 60, y: 0 };
    const hRes = computeEdgeRoadTransform(vO, vRight, 60);
    expect(hRes.x).toBeCloseTo(0.5, 5);
    expect(hRes.z).toBeCloseTo(0, 5);
    expect(hRes.length).toBeCloseTo(1, 5);
    expect(hRes.rotationY).toBeCloseTo(0, 5);

    const vDown: VertexNode = { ...vO, id: "v2", x: 0, y: 60 };
    const vRes = computeEdgeRoadTransform(vO, vDown, 60);
    expect(vRes.x).toBeCloseTo(0, 5);
    expect(vRes.z).toBeCloseTo(0.5, 5);
    expect(vRes.length).toBeCloseTo(1, 5);
    expect(vRes.rotationY).toBeCloseTo(-Math.PI / 2, 5);

    const vDiag: VertexNode = { ...vO, id: "v3", x: 30, y: 51.9615 };
    const dRes = computeEdgeRoadTransform(vO, vDiag, 60);
    expect(dRes.length).toBeCloseTo(1, 3);
    expect(dRes.rotationY).toBeCloseTo(-Math.atan2(51.9615 / 60, 0.5), 4);
  });

  it("projects Dev B PortNode positions cleanly outside island vertices", () => {
    const vA: VertexNode = {
      id: "vA",
      x: 103.92,
      y: -30,
      adjacentVertexIds: ["vB"],
      adjacentEdgeIds: ["e1"],
      adjacentHexIds: [],
      portId: "port:0",
      building: null,
    };
    const vB: VertexNode = {
      id: "vB",
      x: 103.92,
      y: 30,
      adjacentVertexIds: ["vA"],
      adjacentEdgeIds: ["e1"],
      adjacentHexIds: [],
      portId: "port:0",
      building: null,
    };
    const port: PortNode = {
      id: "port:0",
      edgeId: "e1",
      vertexIds: ["vA", "vB"],
      resource: "any",
      ratio: 3,
      x: 132,
      y: 0,
      angle: 0,
    };

    const tr = computePort3DTransform(port, { vA, vB }, 60);
    expect(tr.dockX).toBeCloseTo(132 / 60, 4);
    expect(tr.dockZ).toBeCloseTo(0, 5);
    expect(tr.piers).toHaveLength(2);
    expect(Math.hypot(tr.dockX, tr.dockZ)).toBeGreaterThan(
      Math.hypot(vA.x / 60, vA.y / 60)
    );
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

  it("aligns every die face (1..6) upward to +Y when rotated by getDieFaceEuler", () => {
    for (const face of [1, 2, 3, 4, 5, 6] as const) {
      const normal = new THREE.Vector3(...DIE_FACE_NORMALS[face]);
      const [rx, ry, rz] = getDieFaceEuler(face);
      normal.applyEuler(new THREE.Euler(rx, ry, rz, "XYZ"));

      expect(normal.x).toBeCloseTo(0, 5);
      expect(normal.y).toBeCloseTo(1, 5);
      expect(normal.z).toBeCloseTo(0, 5);
    }
  });

  it("places both dice cleanly on the board surface without overlap or center-desert collision", () => {
    for (const mode of ["quick", "classic"] as const) {
      const maxRadius = mode === "quick" ? 1.45 : 2.2;
      const seen = new Set<string>();

      for (const seq of [1, 2, 3, 4]) {
        const spots = getDiceLandingSpots(seq, mode);
        const sep = Math.hypot(
          spots.die1[0] - spots.die2[0],
          spots.die1[1] - spots.die2[1]
        );
        expect(sep).toBeGreaterThanOrEqual(0.45);

        for (const [dx, dz] of [spots.die1, spots.die2]) {
          const r = Math.hypot(dx, dz);
          expect(r).toBeGreaterThanOrEqual(0.45);
          expect(r).toBeLessThanOrEqual(maxRadius);
        }

        seen.add(`${spots.die1[0].toFixed(2)},${spots.die1[1].toFixed(2)}`);
      }

      expect(seen.size).toBeGreaterThan(2);
    }
  });

  it("models smooth spin-free pickup -> float -> cushioned bounce choreography", () => {
    const start = sampleDiceRollPhase(0);
    expect(start.liftHeight).toBeCloseTo(0, 5);
    expect(start.blendToTarget).toBeCloseTo(0, 5);
    expect(start.faceBlend).toBeCloseTo(0, 5);
    expect(start.tiltWave).toBeCloseTo(0, 5);
    expect(start.spinRemain).toBe(0);
    expect(start.isShaking).toBe(false);

    const shake = sampleDiceRollPhase(0.38);
    expect(shake.liftHeight).toBeGreaterThan(1.7);
    expect(shake.isShaking).toBe(true);
    expect(shake.spinRemain).toBe(0);
    expect(shake.faceBlend).toBeGreaterThan(0.2);
    expect(shake.faceBlend).toBeLessThan(0.95);
    expect(shake.tiltWave).toBeGreaterThan(0.7);

    const end = sampleDiceRollPhase(1);
    expect(end.liftHeight).toBeCloseTo(0, 5);
    expect(end.blendToTarget).toBeCloseTo(1, 5);
    expect(end.faceBlend).toBeCloseTo(1, 5);
    expect(end.tiltWave).toBeCloseTo(0, 5);
    expect(end.spinRemain).toBeCloseTo(0, 5);
    expect(end.isShaking).toBe(false);
  });
});
