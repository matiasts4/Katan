import { HEX_SIZE, PortNode, VertexNode } from "@/game/types";

export const DEFAULT_HEX_SIZE = HEX_SIZE;

export interface RoadTransform {
  x: number;
  z: number;
  length: number;
  rotationY: number;
}

export interface PortPierSegment {
  x: number;
  z: number;
  length: number;
  rotationY: number;
}

export interface Port3DTransform {
  dockX: number;
  dockZ: number;
  piers: PortPierSegment[];
}

export interface TilePropOffset {
  dx: number;
  dz: number;
  scale: number;
  rotationY: number;
}

export type DieFaceValue = 1 | 2 | 3 | 4 | 5 | 6;

/**
 * BoxGeometry material group order in Three.js is:
 * [0:+X, 1:-X, 2:+Y, 3:-Y, 4:+Z, 5:-Z].
 * We assign die faces [3, 4, 1, 6, 2, 5] so opposite faces always sum to 7.
 */
export const DIE_BOX_FACES: readonly DieFaceValue[] = [3, 4, 1, 6, 2, 5];

export const DIE_FACE_NORMALS: Record<
  DieFaceValue,
  readonly [number, number, number]
> = {
  1: [0, 1, 0],
  6: [0, -1, 0],
  3: [1, 0, 0],
  4: [-1, 0, 0],
  2: [0, 0, 1],
  5: [0, 0, -1],
};

/** Returns `[rx, ry, rz]` Euler angles that orient `face` straight up (+Y). */
export function getDieFaceEuler(
  face: DieFaceValue
): readonly [number, number, number] {
  switch (face) {
    case 1:
      return [0, 0, 0];
    case 6:
      return [Math.PI, 0, 0];
    case 3:
      return [0, 0, Math.PI / 2];
    case 4:
      return [0, 0, -Math.PI / 2];
    case 2:
      return [-Math.PI / 2, 0, 0];
    case 5:
      return [Math.PI / 2, 0, 0];
  }
}

/** Converts 2D pixel coordinates into Three.js `[X, Z]` world units scaled by `1 / hexSize`. */
export function toWorldXZ(
  x: number,
  y: number,
  hexSize: number = DEFAULT_HEX_SIZE
): [number, number] {
  const scale = 1 / hexSize;
  return [x * scale, y * scale];
}

/** Computes midpoint, length, and Y-axis orientation for a 3D road bar between two vertices. */
export function computeEdgeRoadTransform(
  vA: VertexNode,
  vB: VertexNode,
  hexSize: number = DEFAULT_HEX_SIZE
): RoadTransform {
  const [x1, z1] = toWorldXZ(vA.x, vA.y, hexSize);
  const [x2, z2] = toWorldXZ(vB.x, vB.y, hexSize);
  const dx = x2 - x1;
  const dz = z2 - z1;
  return {
    x: (x1 + x2) / 2,
    z: (z1 + z2) / 2,
    length: Math.hypot(dx, dz),
    rotationY: -Math.atan2(dz, dx),
  };
}

/** Converts Dev B's coastal `PortNode` and adjacent vertices into 3D harbor pier & sign transforms. */
export function computePort3DTransform(
  port: PortNode,
  vertices: Record<string, VertexNode>,
  hexSize: number = DEFAULT_HEX_SIZE
): Port3DTransform {
  const [dockX, dockZ] = toWorldXZ(port.x, port.y, hexSize);
  const piers: PortPierSegment[] = [];

  for (const vid of port.vertexIds) {
    const v = vertices[vid];
    if (!v) continue;
    const [vx, vz] = toWorldXZ(v.x, v.y, hexSize);
    const dx = dockX - vx;
    const dz = dockZ - vz;
    piers.push({
      x: (vx + dockX) / 2,
      z: (vz + dockZ) / 2,
      length: Math.hypot(dx, dz),
      rotationY: -Math.atan2(dz, dx),
    });
  }

  return { dockX, dockZ, piers };
}

/**
 * Generates deterministic peripheral offsets `(dx, dz)` inside a hex tile (`r` in 0.48..0.72)
 * so miniature 3D landmarks decorate the outer margin while leaving the central number disc clear.
 */
export function getTilePropPositions(
  q: number,
  r: number,
  count: number
): TilePropOffset[] {
  let seed = ((q * 73856093) ^ (r * 19349663) ^ 0x9e3779b9) >>> 0;
  const nextRand = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const results: TilePropOffset[] = [];
  const baseAngle = nextRand() * Math.PI * 2;
  for (let i = 0; i < count; i++) {
    const sector = (i / Math.max(1, count)) * Math.PI * 2;
    const angle = baseAngle + sector + (nextRand() - 0.5) * 0.35;
    const radius = 0.5 + nextRand() * 0.2;
    results.push({
      dx: Math.cos(angle) * radius,
      dz: Math.sin(angle) * radius,
      scale: 0.85 + nextRand() * 0.32,
      rotationY: nextRand() * Math.PI * 2,
    });
  }
  return results;
}
