import { GameMode, HEX_SIZE, PortNode, VertexNode } from "@/game/types";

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

export interface DiceLandingSpots {
  die1: [number, number];
  die2: [number, number];
  yaw1: number;
  yaw2: number;
}

export interface DiceRollPhaseSample {
  liftHeight: number;
  blendToTarget: number;
  gatherFactor: number;
  isShaking: boolean;
  shakeX: number;
  shakeZ: number;
  spinRemain: number;
  impactPulse: number;
  faceBlend: number;
  tiltWave: number;
}

function smootherstep(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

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

/**
 * Generates deterministic non-overlapping `[x, z]` landing spots directly on the hex
 * board surface (`r` ring clear of central robber and outer water).
 */
export function getDiceLandingSpots(
  rollSeq: number,
  mode: GameMode
): DiceLandingSpots {
  let seed = ((rollSeq * 2654435761) ^ (mode === "classic" ? 0x517cc1 : 0x1b873f)) >>> 0;
  const rand = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Sweep around board perimeter ring between inner tile and ring centers
  const angle = ((rollSeq * 2.399963) % (Math.PI * 2)) + (rand() - 0.5) * 0.45;
  const ringRadius = mode === "quick" ? 1.02 : 1.48;
  const cx = Math.cos(angle) * ringRadius;
  const cz = Math.sin(angle) * ringRadius;

  // Tangent perpendicular axis guarantees non-overlapping separation >= 0.45
  const tx = -Math.sin(angle);
  const tz = Math.cos(angle);
  const nx = Math.cos(angle);
  const nz = Math.sin(angle);

  const halfSep = 0.29 + rand() * 0.06;
  const radialShift = (rand() - 0.5) * 0.14;

  return {
    die1: [cx - tx * halfSep + nx * radialShift, cz - tz * halfSep + nz * radialShift],
    die2: [cx + tx * halfSep - nx * radialShift, cz + tz * halfSep - nz * radialShift],
    yaw1: (rand() - 0.5) * 0.65,
    yaw2: (rand() - 0.5) * 0.65,
  };
}

/**
 * Evaluates normalized roll animation `progress` in `[0, 1]` across 3 smooth spin-free phases:
 * 1) `0.00..0.30`: Gentle levitation off board toward center hover
 * 2) `0.30..0.52`: Soft mid-air float & gentle sway (zero wild rotation)
 * 3) `0.52..1.00`: Cushioned descent & single soft bounce settle with shortest-arc face blend
 */
export function sampleDiceRollPhase(progress: number): DiceRollPhaseSample {
  const t = Math.max(0, Math.min(1, progress));

  if (t <= 0) {
    return {
      liftHeight: 0,
      blendToTarget: 0,
      gatherFactor: 0,
      isShaking: false,
      shakeX: 0,
      shakeZ: 0,
      spinRemain: 0,
      impactPulse: 0,
      faceBlend: 0,
      tiltWave: 0,
    };
  }

  if (t >= 1) {
    return {
      liftHeight: 0,
      blendToTarget: 1,
      gatherFactor: 0,
      isShaking: false,
      shakeX: 0,
      shakeZ: 0,
      spinRemain: 0,
      impactPulse: 0,
      faceBlend: 1,
      tiltWave: 0,
    };
  }

  const faceBlend = smootherstep(Math.min(1, t / 0.8));
  const tiltWave = t < 0.76 ? Math.sin((t / 0.76) * Math.PI) : 0;

  if (t < 0.3) {
    const k = t / 0.3;
    const ease = smootherstep(k);
    return {
      liftHeight: ease * 1.85,
      blendToTarget: ease * 0.25,
      gatherFactor: ease,
      isShaking: false,
      shakeX: 0,
      shakeZ: 0,
      spinRemain: 0,
      impactPulse: 0,
      faceBlend,
      tiltWave,
    };
  }

  if (t < 0.52) {
    const k = (t - 0.3) / 0.22;
    const ease = smootherstep(k);
    return {
      liftHeight: 1.85 + Math.sin(k * Math.PI) * 0.16,
      blendToTarget: 0.25 + ease * 0.25,
      gatherFactor: 1,
      isShaking: true,
      shakeX: Math.sin(k * Math.PI * 3) * 0.055,
      shakeZ: Math.cos(k * Math.PI * 3) * 0.045,
      spinRemain: 0,
      impactPulse: 0,
      faceBlend,
      tiltWave,
    };
  }

  const k = (t - 0.52) / 0.48;
  let liftHeight = 0;
  if (k < 0.46) {
    const u = k / 0.46;
    liftHeight = 1.85 * (1 - u * u);
  } else if (k < 0.78) {
    const u = (k - 0.46) / 0.32;
    liftHeight = Math.sin(u * Math.PI) * 0.22;
  } else {
    const u = (k - 0.78) / 0.22;
    liftHeight = Math.sin(u * Math.PI) * 0.045;
  }

  const spreadK = smootherstep(Math.min(1, k / 0.52));
  const impactPulse = k >= 0.44 && k <= 0.94 ? (k - 0.44) / 0.5 : 0;

  return {
    liftHeight,
    blendToTarget: 0.5 + 0.5 * smootherstep(Math.min(1, k / 0.62)),
    gatherFactor: 1 - spreadK,
    isShaking: false,
    shakeX: 0,
    shakeZ: 0,
    spinRemain: 0,
    impactPulse,
    faceBlend,
    tiltWave,
  };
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
