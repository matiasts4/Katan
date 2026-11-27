import { Edge, Vertex } from "@/game/types";

/**
 * Matches HEX_RADIUS = 56 in demoMockEngine/engine coordinates so each hex tile
 * has circumradius 1.0 in Three.js world space.
 */
export const WORLD_SCALE = 1 / 56;

export interface RoadTransform {
  x: number;
  z: number;
  length: number;
  rotationY: number;
}

export interface PortTransform {
  vertexX: number;
  vertexZ: number;
  pierX: number;
  pierZ: number;
  dockX: number;
  dockZ: number;
  rotationY: number;
}

export interface TilePropOffset {
  dx: number;
  dz: number;
  scale: number;
  rotationY: number;
}

/** Converts 2D SVG/board `(x, y)` coordinates into Three.js `[X, Z]` world units. */
export function toWorldXZ(x: number, y: number): [number, number] {
  return [x * WORLD_SCALE, y * WORLD_SCALE];
}

/** Computes midpoint, length, and Y-axis orientation for a 3D road bar between two vertices. */
export function computeRoadTransform(edge: Edge): RoadTransform {
  const [x1, z1] = toWorldXZ(edge.x1, edge.y1);
  const [x2, z2] = toWorldXZ(edge.x2, edge.y2);
  const dx = x2 - x1;
  const dz = z2 - z1;
  return {
    x: (x1 + x2) / 2,
    z: (z1 + z2) / 2,
    length: Math.hypot(dx, dz),
    rotationY: -Math.atan2(dz, dx),
  };
}

/** Projects a coastal port dock outward from the board origin past its shoreline vertex. */
export function computePortTransform(vertex: Vertex): PortTransform {
  const [vx, vz] = toWorldXZ(vertex.x, vertex.y);
  const dist = Math.hypot(vx, vz);
  const nx = dist > 1e-4 ? vx / dist : 0;
  const nz = dist > 1e-4 ? vz / dist : 1;
  const dockOffset = 0.44;
  return {
    vertexX: vx,
    vertexZ: vz,
    pierX: vx + nx * (dockOffset * 0.46),
    pierZ: vz + nz * (dockOffset * 0.46),
    dockX: vx + nx * dockOffset,
    dockZ: vz + nz * dockOffset,
    rotationY: -Math.atan2(nz, nx),
  };
}

/**
 * Generates deterministic peripheral offsets `(dx, dz)` inside a hex tile (`r` in 0.48..0.72)
 * so miniature 3D landmarks decorate the outer perimeter while keeping the central number disc clear.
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
