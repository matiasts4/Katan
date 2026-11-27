"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Billboard, OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import {
  EdgeNode,
  GameState,
  HexTile,
  PortNode,
  TerrainType,
  VertexNode,
} from "@/game/types";
import {
  HexHarvestBadge,
  computeHexHarvestBadges,
} from "@/lib/matchStats";
import {
  DIE_BOX_FACES,
  DiceLandingSpots,
  DieFaceValue,
  computeEdgeRoadTransform,
  computePort3DTransform,
  getDiceLandingSpots,
  getDieFaceEuler,
  getTilePropPositions,
  sampleDiceRollPhase,
  toWorldXZ,
} from "./board3dGeometry";
import {
  getDieFaceTexture,
  getHarvestBadgeTexture,
  getNumberTokenTexture,
  getPortSignTexture,
  getTerrainTexture,
  getWaterTexture,
  getWoodTableTexture,
} from "./boardTextures";

export type CameraPreset = "tabletop" | "top";

export interface Board3DSceneProps {
  state: GameState;
  displayDice: [number, number] | null;
  rollSeq: number;
  interactionMode: "settlement" | "road" | "city" | "robber" | null;
  validVertices: string[];
  validEdges: string[];
  cameraView: CameraPreset;
  resetToken: number;
  onVertexClick: (vertexId: string) => void;
  onEdgeClick: (edgeId: string) => void;
  onHexClick: (hexId: string) => void;
}

const noopRaycast = () => null;

function setPointerCursor(active: boolean) {
  if (typeof document !== "undefined") {
    document.body.style.cursor = active ? "pointer" : "auto";
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const clamped = Math.max(0, Math.min(1, t));
  return 1 + c3 * Math.pow(clamped - 1, 3) + c1 * Math.pow(clamped - 1, 2);
}

/**
 * Smoothly animates newly placed buildings and roads dropping onto the board.
 */
function usePlacementSpring(dropHeight = 0.28, duration = 0.42) {
  const groupRef = useRef<THREE.Group>(null);
  const progressRef = useRef(0);

  useFrame((_, delta) => {
    const g = groupRef.current;
    if (!g || progressRef.current >= 1) return;
    progressRef.current = Math.min(
      1,
      progressRef.current + Math.min(delta, 0.05) / duration
    );
    const k = easeOutBack(progressRef.current);
    g.position.y = (1 - Math.min(1, k)) * dropHeight;
    const s = 0.72 + k * 0.28;
    g.scale.set(s, s, s);
  });

  return groupRef;
}

function createRobberGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.17, 0),
    new THREE.Vector2(0.17, 0.045),
    new THREE.Vector2(0.125, 0.072),
    new THREE.Vector2(0.098, 0.118),
    new THREE.Vector2(0.15, 0.26),
    new THREE.Vector2(0.132, 0.44),
    new THREE.Vector2(0.075, 0.505),
    new THREE.Vector2(0.106, 0.595),
    new THREE.Vector2(0.092, 0.675),
    new THREE.Vector2(0.042, 0.72),
    new THREE.Vector2(0, 0.73),
  ];
  const geom = new THREE.LatheGeometry(pts, 28);
  geom.computeVertexNormals();
  return geom;
}

function createSettlementGhostGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.105, 0);
  shape.lineTo(0.105, 0);
  shape.lineTo(0.105, 0.13);
  shape.lineTo(0, 0.235);
  shape.lineTo(-0.105, 0.13);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.2,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -0.1);
  geom.computeVertexNormals();
  return geom;
}

function createOctagonFrameGeometry(
  innerRadius: number,
  outerRadius: number,
  height: number
): THREE.ExtrudeGeometry {
  const outer = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const angle = Math.PI / 8 + (i * Math.PI) / 4;
    const x = Math.cos(angle) * outerRadius;
    const y = Math.sin(angle) * outerRadius;
    if (i === 0) outer.moveTo(x, y);
    else outer.lineTo(x, y);
  }
  outer.closePath();

  const hole = new THREE.Path();
  for (let i = 0; i < 8; i++) {
    const angle = Math.PI / 8 - (i * Math.PI) / 4;
    const x = Math.cos(angle) * innerRadius;
    const y = Math.sin(angle) * innerRadius;
    if (i === 0) hole.moveTo(x, y);
    else hole.lineTo(x, y);
  }
  hole.closePath();
  outer.holes.push(hole);

  const geom = new THREE.ExtrudeGeometry(outer, {
    depth: height,
    bevelEnabled: false,
  });
  geom.rotateX(-Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

function shadeHexColor(hex: string, factor: number): string {
  const c = new THREE.Color(hex);
  c.multiplyScalar(factor);
  return `#${c.getHexString()}`;
}

function CameraController({
  mode,
  cameraView,
  isVictory,
  resetToken,
}: {
  mode: GameState["mode"];
  cameraView: CameraPreset;
  isVictory: boolean;
  resetToken: number;
}) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();

  useEffect(() => {
    const isClassic = mode === "classic";
    let pos: [number, number, number] =
      cameraView === "top"
        ? isClassic
          ? [0, 11.4, 1.35]
          : [0, 7.9, 0.95]
        : isClassic
        ? [0, 7.35, 8.4]
        : [0, 5.25, 6.05];

    if (isVictory) {
      pos = isClassic ? [0.6, 4.9, 5.6] : [0.4, 3.3, 3.85];
    }

    const target: [number, number, number] =
      cameraView === "top"
        ? isClassic
          ? [0, 0, 0.24]
          : [0, 0, 0.2]
        : isClassic
        ? [0, -0.06, 0.44]
        : [0, -0.06, 0.38];

    camera.position.set(pos[0], pos[1], pos[2]);
    if (controlsRef.current) {
      controlsRef.current.target.set(target[0], target[1], target[2]);
      controlsRef.current.update();
    }
  }, [camera, mode, cameraView, isVictory, resetToken]);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      minDistance={2.8}
      maxDistance={15.0}
      minPolarAngle={0.14}
      maxPolarAngle={Math.PI / 2.22}
    />
  );
}

function toDieFace(n: number | undefined): DieFaceValue {
  if (n === 1 || n === 2 || n === 3 || n === 4 || n === 5 || n === 6) return n;
  return 1;
}

/**
 * Seamlessly drifting water material that gently brings the turquoise sea to life.
 */
function AnimatedOceanMesh({
  seaRadius,
  waterTex,
}: {
  seaRadius: number;
  waterTex: THREE.CanvasTexture | null;
}) {
  useFrame((_, delta) => {
    if (!waterTex) return;
    const dt = Math.min(delta, 0.05);
    waterTex.offset.x = (waterTex.offset.x + dt * 0.009) % 1;
    waterTex.offset.y = (waterTex.offset.y + dt * 0.005) % 1;
  });

  return (
    <mesh
      position={[0, -0.065, 0]}
      rotation={[0, Math.PI / 8, 0]}
      receiveShadow
    >
      <cylinderGeometry args={[seaRadius + 0.05, seaRadius + 0.07, 0.05, 8]} />
      <meshStandardMaterial map={waterTex} roughness={0.34} metalness={0.08} />
    </mesh>
  );
}

/**
 * Smooth, spin-free artisan 3D dice animated with shortest-arc quaternion slerp,
 * gentle mid-air hover tilt, cushioned bounce, and dynamic board contact shadows.
 */
function AnimatedDice3D({
  dice,
  rollSeq,
  mode,
}: {
  dice: [number, number] | null;
  rollSeq: number;
  mode: GameState["mode"];
}) {
  const die1YawRef = useRef<THREE.Group>(null);
  const die2YawRef = useRef<THREE.Group>(null);
  const die1MeshRef = useRef<THREE.Mesh>(null);
  const die2MeshRef = useRef<THREE.Mesh>(null);
  const shadow1Ref = useRef<THREE.Mesh>(null);
  const shadow2Ref = useRef<THREE.Mesh>(null);
  const ring1Ref = useRef<THREE.Mesh>(null);
  const ring2Ref = useRef<THREE.Mesh>(null);

  const lastSeqRef = useRef<number>(0);
  const prevSpotsRef = useRef<DiceLandingSpots>(
    getDiceLandingSpots(Math.max(1, rollSeq), mode)
  );
  const targetSpotsRef = useRef<DiceLandingSpots>(
    getDiceLandingSpots(Math.max(1, rollSeq), mode)
  );

  const startQ1Ref = useRef(new THREE.Quaternion());
  const endQ1Ref = useRef(new THREE.Quaternion());
  const curQ1Ref = useRef(new THREE.Quaternion());
  const startQ2Ref = useRef(new THREE.Quaternion());
  const endQ2Ref = useRef(new THREE.Quaternion());
  const curQ2Ref = useRef(new THREE.Quaternion());
  const tiltQRef = useRef(new THREE.Quaternion());
  const scratchEulerRef = useRef(new THREE.Euler(0, 0, 0, "XYZ"));

  const animRef = useRef({
    active: false,
    elapsed: 1.55,
    duration: 1.55,
  });

  const dieSize = mode === "quick" ? 0.24 : 0.27;
  const restHeight = 0.096 + dieSize / 2;

  const face1 = toDieFace(dice?.[0]);
  const face2 = toDieFace(dice?.[1]);

  const ivoryMaterials = useMemo(
    () =>
      DIE_BOX_FACES.map((face) => {
        const tex = getDieFaceTexture(face, "ivory");
        return new THREE.MeshStandardMaterial({
          map: tex ?? undefined,
          roughness: 0.34,
          metalness: 0.05,
        });
      }),
    []
  );

  const amberMaterials = useMemo(
    () =>
      DIE_BOX_FACES.map((face) => {
        const tex = getDieFaceTexture(face, "amber");
        return new THREE.MeshStandardMaterial({
          map: tex ?? undefined,
          roughness: 0.34,
          metalness: 0.06,
        });
      }),
    []
  );

  useEffect(() => {
    return () => {
      ivoryMaterials.forEach((m) => m.dispose());
      amberMaterials.forEach((m) => m.dispose());
    };
  }, [ivoryMaterials, amberMaterials]);

  useEffect(() => {
    const [rx1, ry1, rz1] = getDieFaceEuler(face1);
    const [rx2, ry2, rz2] = getDieFaceEuler(face2);

    if (rollSeq <= 0 || dice === null) {
      endQ1Ref.current.setFromEuler(new THREE.Euler(rx1, ry1, rz1, "XYZ"));
      startQ1Ref.current.copy(endQ1Ref.current);
      endQ2Ref.current.setFromEuler(new THREE.Euler(rx2, ry2, rz2, "XYZ"));
      startQ2Ref.current.copy(endQ2Ref.current);
      animRef.current.active = false;
      animRef.current.elapsed = animRef.current.duration;
      lastSeqRef.current = rollSeq;
      return;
    }

    if (rollSeq !== lastSeqRef.current) {
      startQ1Ref.current.copy(endQ1Ref.current);
      startQ2Ref.current.copy(endQ2Ref.current);
      endQ1Ref.current.setFromEuler(new THREE.Euler(rx1, ry1, rz1, "XYZ"));
      endQ2Ref.current.setFromEuler(new THREE.Euler(rx2, ry2, rz2, "XYZ"));

      const nextSpots = getDiceLandingSpots(rollSeq, mode);
      prevSpotsRef.current =
        lastSeqRef.current === 0
          ? {
              die1: [-0.24, 0.32],
              die2: [0.24, 0.32],
              yaw1: 0,
              yaw2: 0,
            }
          : targetSpotsRef.current;
      targetSpotsRef.current = nextSpots;
      lastSeqRef.current = rollSeq;
      animRef.current.active = true;
      animRef.current.elapsed = 0;
    }
  }, [rollSeq, dice, mode, face1, face2]);

  useFrame((_, delta) => {
    if (dice === null) return;
    const dt = Math.min(delta, 0.05);
    if (animRef.current.active) {
      animRef.current.elapsed = Math.min(
        animRef.current.duration,
        animRef.current.elapsed + dt
      );
      if (animRef.current.elapsed >= animRef.current.duration) {
        animRef.current.active = false;
      }
    }

    const t = Math.min(1, animRef.current.elapsed / animRef.current.duration);
    const phase = sampleDiceRollPhase(t);
    const prev = prevSpotsRef.current;
    const target = targetSpotsRef.current;
    const gatherZCenter = 0.2;

    // Die 1: shortest-arc quaternion slerp + gentle mid-air hover tilt (zero spin)
    const x1 = lerp(
      lerp(prev.die1[0], target.die1[0], phase.blendToTarget),
      -0.19 + phase.shakeX,
      phase.gatherFactor
    );
    const z1 = lerp(
      lerp(prev.die1[1], target.die1[1], phase.blendToTarget),
      gatherZCenter + phase.shakeZ,
      phase.gatherFactor
    );
    if (die1YawRef.current && die1MeshRef.current) {
      die1YawRef.current.position.set(x1, restHeight + phase.liftHeight, z1);
      die1YawRef.current.rotation.set(
        0,
        lerp(prev.yaw1, target.yaw1, phase.blendToTarget),
        0
      );
      curQ1Ref.current.slerpQuaternions(
        startQ1Ref.current,
        endQ1Ref.current,
        phase.faceBlend
      );
      scratchEulerRef.current.set(
        phase.tiltWave * 0.24,
        0,
        phase.tiltWave * 0.14,
        "XYZ"
      );
      tiltQRef.current.setFromEuler(scratchEulerRef.current);
      die1MeshRef.current.quaternion
        .copy(curQ1Ref.current)
        .multiply(tiltQRef.current);
    }

    // Die 2: shortest-arc quaternion slerp + mirrored gentle hover tilt (zero spin)
    const x2 = lerp(
      lerp(prev.die2[0], target.die2[0], phase.blendToTarget),
      0.19 - phase.shakeX,
      phase.gatherFactor
    );
    const z2 = lerp(
      lerp(prev.die2[1], target.die2[1], phase.blendToTarget),
      gatherZCenter - phase.shakeZ,
      phase.gatherFactor
    );
    if (die2YawRef.current && die2MeshRef.current) {
      die2YawRef.current.position.set(
        x2,
        restHeight + phase.liftHeight * 1.02,
        z2
      );
      die2YawRef.current.rotation.set(
        0,
        lerp(prev.yaw2, target.yaw2, phase.blendToTarget),
        0
      );
      curQ2Ref.current.slerpQuaternions(
        startQ2Ref.current,
        endQ2Ref.current,
        phase.faceBlend
      );
      scratchEulerRef.current.set(
        -phase.tiltWave * 0.22,
        0,
        -phase.tiltWave * 0.16,
        "XYZ"
      );
      tiltQRef.current.setFromEuler(scratchEulerRef.current);
      die2MeshRef.current.quaternion
        .copy(curQ2Ref.current)
        .multiply(tiltQRef.current);
    }

    const updateShadow = (
      mesh: THREE.Mesh | null,
      sx: number,
      sz: number,
      lift: number
    ) => {
      if (!mesh) return;
      mesh.position.set(sx, 0.097, sz);
      const scale = 1 + lift * 0.24;
      mesh.scale.set(scale, scale, 1);
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0.08, 0.34 - lift * 0.12);
    };

    updateShadow(shadow1Ref.current, x1, z1, phase.liftHeight);
    updateShadow(shadow2Ref.current, x2, z2, phase.liftHeight);

    const updateRipple = (
      mesh: THREE.Mesh | null,
      spot: [number, number]
    ) => {
      if (!mesh) return;
      if (phase.impactPulse > 0) {
        mesh.visible = true;
        mesh.position.set(spot[0], 0.101, spot[1]);
        const s = 0.72 + phase.impactPulse * 1.05;
        mesh.scale.set(s, s, 1);
        const mat = mesh.material as THREE.MeshBasicMaterial;
        mat.opacity = (1 - phase.impactPulse) * 0.65;
      } else {
        mesh.visible = false;
      }
    };

    updateRipple(ring1Ref.current, target.die1);
    updateRipple(ring2Ref.current, target.die2);
  });

  if (dice === null) {
    return null;
  }

  return (
    <group>
      {/* Dynamic soft board contact shadows */}
      <mesh
        ref={shadow1Ref}
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={noopRaycast}
      >
        <circleGeometry args={[dieSize * 0.68, 20]} />
        <meshBasicMaterial
          color="#160B05"
          transparent
          opacity={0.34}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>
      <mesh
        ref={shadow2Ref}
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={noopRaycast}
      >
        <circleGeometry args={[dieSize * 0.68, 20]} />
        <meshBasicMaterial
          color="#160B05"
          transparent
          opacity={0.34}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>

      <mesh
        ref={ring1Ref}
        rotation={[-Math.PI / 2, 0, 0]}
        visible={false}
        raycast={noopRaycast}
      >
        <ringGeometry args={[dieSize * 0.68, dieSize * 0.94, 24]} />
        <meshBasicMaterial
          color="#FBBF24"
          transparent
          opacity={0}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </mesh>
      <mesh
        ref={ring2Ref}
        rotation={[-Math.PI / 2, 0, 0]}
        visible={false}
        raycast={noopRaycast}
      >
        <ringGeometry args={[dieSize * 0.68, dieSize * 0.94, 24]} />
        <meshBasicMaterial
          color="#F59E0B"
          transparent
          opacity={0}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </mesh>

      <group ref={die1YawRef}>
        <mesh
          ref={die1MeshRef}
          material={ivoryMaterials}
          castShadow
          receiveShadow
          raycast={noopRaycast}
        >
          <boxGeometry args={[dieSize, dieSize, dieSize]} />
        </mesh>
      </group>

      <group ref={die2YawRef}>
        <mesh
          ref={die2MeshRef}
          material={amberMaterials}
          castShadow
          receiveShadow
          raycast={noopRaycast}
        >
          <boxGeometry args={[dieSize, dieSize, dieSize]} />
        </mesh>
      </group>
    </group>
  );
}

function WindmillProp({
  position,
  scale,
  rotationY,
}: {
  position: [number, number, number];
  scale: number;
  rotationY: number;
}) {
  const sailsRef = useRef<THREE.Group>(null);
  useFrame((_, delta) => {
    if (!sailsRef.current) return;
    sailsRef.current.rotation.z -= Math.min(delta, 0.05) * 0.9;
  });

  return (
    <group position={position} scale={scale} rotation={[0, rotationY, 0]}>
      <mesh position={[0, 0.07, 0]} castShadow>
        <cylinderGeometry args={[0.042, 0.062, 0.14, 8]} />
        <meshStandardMaterial color="#8A5830" roughness={0.82} />
      </mesh>
      <mesh position={[0, 0.155, 0]} castShadow>
        <coneGeometry args={[0.055, 0.055, 8]} />
        <meshStandardMaterial color="#613B1E" roughness={0.85} />
      </mesh>
      <group ref={sailsRef} position={[0, 0.125, 0.048]}>
        {[0, Math.PI / 2].map((ang, i) => (
          <group key={i} rotation={[0, 0, ang]}>
            <mesh>
              <boxGeometry args={[0.012, 0.18, 0.008]} />
              <meshStandardMaterial color="#59351C" roughness={0.8} />
            </mesh>
            <mesh position={[0.014, 0.045, 0.004]}>
              <boxGeometry args={[0.022, 0.065, 0.004]} />
              <meshStandardMaterial color="#FAF0DA" roughness={0.7} />
            </mesh>
            <mesh position={[-0.014, -0.045, 0.004]}>
              <boxGeometry args={[0.022, 0.065, 0.004]} />
              <meshStandardMaterial color="#FAF0DA" roughness={0.7} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

function PineTreeProp({
  position,
  scale,
  rotationY,
  phase,
}: {
  position: [number, number, number];
  scale: number;
  rotationY: number;
  phase: number;
}) {
  const swayRef = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!swayRef.current) return;
    swayRef.current.rotation.z =
      Math.sin(clock.getElapsedTime() * 1.4 + phase) * 0.032;
  });

  return (
    <group
      ref={swayRef}
      position={position}
      scale={scale}
      rotation={[0, rotationY, 0]}
    >
      <mesh position={[0, 0.042, 0]} castShadow>
        <cylinderGeometry args={[0.022, 0.03, 0.088, 6]} />
        <meshStandardMaterial color="#5A371E" roughness={0.86} />
      </mesh>
      <mesh position={[0, 0.115, 0]} castShadow>
        <coneGeometry args={[0.095, 0.15, 7]} />
        <meshStandardMaterial color="#195226" roughness={0.78} />
      </mesh>
      <mesh position={[0, 0.185, 0]} castShadow>
        <coneGeometry args={[0.072, 0.13, 7]} />
        <meshStandardMaterial color="#236B35" roughness={0.75} />
      </mesh>
      <mesh position={[0, 0.245, 0]} castShadow>
        <coneGeometry args={[0.046, 0.095, 7]} />
        <meshStandardMaterial color="#318A46" roughness={0.72} />
      </mesh>
    </group>
  );
}

function TerrainMiniatureProps({
  terrain,
  q,
  r,
}: {
  terrain: TerrainType;
  q: number;
  r: number;
}) {
  const count =
    terrain === "wood"
      ? 8
      : terrain === "wheat" || terrain === "sheep"
      ? 6
      : terrain === "desert"
      ? 3
      : 5;
  const offsets = useMemo(() => getTilePropPositions(q, r, count), [q, r, count]);

  return (
    <group position={[0, 0.09, 0]}>
      {offsets.map((off, idx) => {
        if (terrain === "wood") {
          return (
            <PineTreeProp
              key={idx}
              position={[off.dx, 0, off.dz]}
              scale={off.scale}
              rotationY={off.rotationY}
              phase={idx * 0.9 + q + r}
            />
          );
        }

        if (terrain === "wheat" && idx === 0) {
          return (
            <WindmillProp
              key={idx}
              position={[off.dx, 0, off.dz]}
              scale={off.scale * 0.92}
              rotationY={off.rotationY}
            />
          );
        }

        return (
          <group
            key={idx}
            position={[off.dx, 0, off.dz]}
            scale={off.scale}
            rotation={[0, off.rotationY, 0]}
          >
            {terrain === "ore" && (
              <>
                <mesh position={[0, 0.1, 0]} castShadow>
                  <coneGeometry args={[0.125, 0.21, 5]} />
                  <meshStandardMaterial color="#585F6B" roughness={0.85} />
                </mesh>
                <mesh position={[0, 0.172, 0]}>
                  <coneGeometry args={[0.048, 0.075, 5]} />
                  <meshStandardMaterial color="#EEF4FA" roughness={0.5} />
                </mesh>
                <mesh position={[0.055, 0.065, 0.04]} rotation={[0.3, 0.4, -0.35]}>
                  <octahedronGeometry args={[0.036, 0]} />
                  <meshStandardMaterial
                    color="#7DD3FC"
                    roughness={0.22}
                    metalness={0.72}
                  />
                </mesh>
              </>
            )}

            {terrain === "brick" && (
              <>
                <mesh position={[0, 0.04, 0]} castShadow>
                  <cylinderGeometry args={[0.082, 0.125, 0.082, 6]} />
                  <meshStandardMaterial color="#B54829" roughness={0.82} />
                </mesh>
                <mesh position={[0.04, 0.035, 0.07]} castShadow>
                  <boxGeometry args={[0.048, 0.028, 0.028]} />
                  <meshStandardMaterial color="#D46642" roughness={0.74} />
                </mesh>
                <mesh position={[0.045, 0.06, 0.068]} rotation={[0, 0.3, 0]}>
                  <boxGeometry args={[0.042, 0.024, 0.024]} />
                  <meshStandardMaterial color="#9C361B" roughness={0.74} />
                </mesh>
              </>
            )}

            {terrain === "wheat" && (
              <>
                <mesh position={[0, 0.038, 0]} castShadow>
                  <cylinderGeometry args={[0.068, 0.09, 0.075, 8]} />
                  <meshStandardMaterial color="#DDA020" roughness={0.76} />
                </mesh>
                <mesh position={[0, 0.042, 0]}>
                  <cylinderGeometry args={[0.058, 0.058, 0.016, 8]} />
                  <meshStandardMaterial color="#8A5518" roughness={0.8} />
                </mesh>
                <mesh position={[0, 0.08, 0]}>
                  <coneGeometry args={[0.056, 0.05, 8]} />
                  <meshStandardMaterial color="#F6CE52" roughness={0.68} />
                </mesh>
              </>
            )}

            {terrain === "sheep" && (
              <group position={[0, 0.045, 0]}>
                <mesh castShadow>
                  <sphereGeometry args={[0.055, 10, 10]} />
                  <meshStandardMaterial color="#FFFDF7" roughness={0.86} />
                </mesh>
                <mesh position={[-0.025, 0.018, 0.02]}>
                  <sphereGeometry args={[0.035, 8, 8]} />
                  <meshStandardMaterial color="#FAF5E6" roughness={0.86} />
                </mesh>
                <mesh position={[0.052, 0.015, 0]}>
                  <sphereGeometry args={[0.026, 8, 8]} />
                  <meshStandardMaterial color="#382A22" roughness={0.8} />
                </mesh>
              </group>
            )}

            {terrain === "desert" && (
              <group position={[0, 0.05, 0]}>
                <mesh castShadow>
                  <cylinderGeometry args={[0.02, 0.026, 0.12, 7]} />
                  <meshStandardMaterial color="#4D7E3A" roughness={0.8} />
                </mesh>
                <mesh position={[0.03, 0.015, 0]} rotation={[0, 0, -0.45]}>
                  <cylinderGeometry args={[0.012, 0.015, 0.06, 6]} />
                  <meshStandardMaterial color="#4D7E3A" roughness={0.8} />
                </mesh>
                <mesh position={[-0.045, -0.022, 0.04]}>
                  <dodecahedronGeometry args={[0.032, 0]} />
                  <meshStandardMaterial color="#A8895C" roughness={0.88} />
                </mesh>
              </group>
            )}
          </group>
        );
      })}
    </group>
  );
}

function HarvestPopBadge({
  badge,
  offsetX,
}: {
  badge: HexHarvestBadge;
  offsetX: number;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const tex = useMemo(
    () => getHarvestBadgeTexture(badge.amount, badge.color),
    [badge.amount, badge.color]
  );

  useFrame(({ clock }) => {
    if (!groupRef.current) return;
    groupRef.current.position.y =
      0.56 + Math.sin(clock.getElapsedTime() * 4.5) * 0.06;
  });

  if (!tex) return null;

  return (
    <group ref={groupRef} position={[offsetX, 0.56, 0.18]}>
      <Billboard>
        <mesh raycast={noopRaycast}>
          <circleGeometry args={[0.2, 24]} />
          <meshBasicMaterial map={tex} transparent alphaTest={0.2} />
        </mesh>
      </Billboard>
    </group>
  );
}

function HexTileMesh({
  hex,
  hexSize,
  isRobberTarget,
  isHotDice,
  harvestBadges,
  onHexClick,
}: {
  hex: HexTile;
  hexSize: number;
  isRobberTarget: boolean;
  isHotDice: boolean;
  harvestBadges: HexHarvestBadge[];
  onHexClick: (hexId: string) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [wx, wz] = toWorldXZ(hex.cx, hex.cy, hexSize);

  const terrainTex = useMemo(() => getTerrainTexture(hex.terrain), [hex.terrain]);
  const numberTex = useMemo(
    () =>
      hex.numberToken !== null ? getNumberTokenTexture(hex.numberToken) : null,
    [hex.numberToken]
  );

  const glowColor =
    harvestBadges.length === 1
      ? harvestBadges[0].color
      : harvestBadges.length > 1
      ? "#F5C156"
      : null;

  return (
    <group position={[wx, 0, wz]}>
      {/* Coastal seafoam ripple (zero Z-fighting via depthWrite=false + polygonOffset) */}
      <mesh
        position={[0, -0.032, 0]}
        rotation={[-Math.PI / 2, 0, Math.PI / 6]}
        raycast={noopRaycast}
      >
        <ringGeometry args={[0.98, 1.05, 6]} />
        <meshBasicMaterial
          color="#E6F9FF"
          transparent
          opacity={0.26}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </mesh>

      {/* Earthy coastal cliff skirt */}
      <mesh position={[0, -0.065, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[0.985, 1.045, 0.21, 6]} />
        <meshStandardMaterial color="#59412D" roughness={0.85} />
      </mesh>

      {/* Cream outer tile border bevel */}
      <mesh position={[0, -0.005, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[0.985, 1.0, 0.145, 6]} />
        <meshStandardMaterial
          color={
            isRobberTarget && hovered
              ? "#FCA5A5"
              : glowColor
              ? glowColor
              : "#ECD8B0"
          }
          roughness={0.58}
        />
      </mesh>

      {/* Painted terrain hex cap */}
      <mesh
        position={[0, 0.02, 0]}
        receiveShadow
        onClick={(e) => {
          if (!isRobberTarget) return;
          e.stopPropagation();
          setPointerCursor(false);
          onHexClick(hex.id);
        }}
        onPointerOver={(e) => {
          if (!isRobberTarget) return;
          e.stopPropagation();
          setHovered(true);
          setPointerCursor(true);
        }}
        onPointerOut={() => {
          if (hovered) setHovered(false);
          setPointerCursor(false);
        }}
      >
        <cylinderGeometry args={[0.915, 0.93, 0.145, 6]} />
        <meshStandardMaterial map={terrainTex} roughness={0.78} metalness={0.02} />
      </mesh>

      <TerrainMiniatureProps terrain={hex.terrain} q={hex.q} r={hex.r} />

      {/* Player-colored bright inner rim when producing */}
      {glowColor && (
        <mesh
          position={[0, 0.098, 0]}
          rotation={[-Math.PI / 2, 0, Math.PI / 6]}
          raycast={noopRaycast}
        >
          <ringGeometry args={[0.84, 0.93, 6]} />
          <meshBasicMaterial
            color={glowColor}
            transparent
            opacity={0.95}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}

      {/* Floating ×1 / ×2 harvest badges */}
      {harvestBadges.map((b, idx) => (
        <HarvestPopBadge
          key={b.playerId}
          badge={b}
          offsetX={(idx - (harvestBadges.length - 1) / 2) * 0.44}
        />
      ))}

      {isRobberTarget && (
        <mesh position={[0, 0.102, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 6]}>
          <ringGeometry args={[0.76, 0.89, 6]} />
          <meshBasicMaterial
            color={hovered ? "#EF4444" : "#F87171"}
            transparent
            opacity={hovered ? 0.95 : 0.65}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}

      {hex.numberToken !== null && numberTex && (
        <group position={[0, 0.098, 0]}>
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[0.3, 0.314, 0.048, 32]} />
            <meshStandardMaterial color="#DFC38D" roughness={0.48} metalness={0.08} />
          </mesh>
          <mesh position={[0, 0.026, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <circleGeometry args={[0.295, 32]} />
            <meshStandardMaterial map={numberTex} roughness={0.44} />
          </mesh>
          {isHotDice && (
            <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.32, 0.39, 32]} />
              <meshBasicMaterial
                color="#F59E0B"
                transparent
                opacity={0.95}
                depthWrite={false}
                polygonOffset
                polygonOffsetFactor={-1}
                polygonOffsetUnits={-1}
              />
            </mesh>
          )}
        </group>
      )}
    </group>
  );
}

/**
 * Animated obsidian robber pawn that hops smoothly in a parabolic arc between hexes.
 */
function AnimatedRobber3D({
  hex,
  hexSize,
  robberGeometry,
  isSelectingTarget,
}: {
  hex: HexTile | undefined;
  hexSize: number;
  robberGeometry: THREE.LatheGeometry;
  isSelectingTarget: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const [targetX, targetZ] = useMemo(() => {
    if (!hex) return [0, 0];
    const [wx, wz] = toWorldXZ(hex.cx, hex.cy, hexSize);
    const dx = hex.numberToken !== null ? 0.3 : 0.02;
    const dz = hex.numberToken !== null ? 0.22 : 0.02;
    return [wx + dx, wz + dz];
  }, [hex, hexSize]);

  const initializedRef = useRef(false);
  const fromPosRef = useRef<[number, number]>([targetX, targetZ]);
  const toPosRef = useRef<[number, number]>([targetX, targetZ]);
  const hopProgressRef = useRef(1);

  useEffect(() => {
    if (!initializedRef.current) {
      initializedRef.current = true;
      fromPosRef.current = [targetX, targetZ];
      toPosRef.current = [targetX, targetZ];
      hopProgressRef.current = 1;
      if (groupRef.current) {
        groupRef.current.position.set(targetX, 0.095, targetZ);
      }
      return;
    }

    if (
      Math.hypot(
        toPosRef.current[0] - targetX,
        toPosRef.current[1] - targetZ
      ) > 0.02
    ) {
      fromPosRef.current = [...toPosRef.current];
      toPosRef.current = [targetX, targetZ];
      hopProgressRef.current = 0;
    }
  }, [targetX, targetZ]);

  useFrame(({ clock }, delta) => {
    const g = groupRef.current;
    if (!g) return;
    if (hopProgressRef.current < 1) {
      hopProgressRef.current = Math.min(
        1,
        hopProgressRef.current + Math.min(delta, 0.05) / 0.55
      );
      const u = hopProgressRef.current;
      const ease = u * u * (3 - 2 * u);
      const x = lerp(fromPosRef.current[0], toPosRef.current[0], ease);
      const z = lerp(fromPosRef.current[1], toPosRef.current[1], ease);
      const arc = Math.sin(u * Math.PI) * 0.62;
      g.position.set(x, 0.095 + arc, z);
    } else {
      const idleBob = isSelectingTarget
        ? Math.sin(clock.getElapsedTime() * 5.2) * 0.045
        : 0;
      g.position.set(toPosRef.current[0], 0.095 + Math.max(0, idleBob), toPosRef.current[1]);
    }
  });

  if (!hex) return null;

  return (
    <group ref={groupRef} position={[targetX, 0.095, targetZ]}>
      <mesh position={[0, 0.012, 0]} receiveShadow>
        <cylinderGeometry args={[0.195, 0.21, 0.024, 24]} />
        <meshStandardMaterial color="#EFE0BE" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.028, 0]} castShadow>
        <cylinderGeometry args={[0.145, 0.16, 0.018, 24]} />
        <meshStandardMaterial color="#C89643" roughness={0.35} metalness={0.48} />
      </mesh>
      <mesh geometry={robberGeometry} position={[0, 0.032, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#2D2724" roughness={0.4} metalness={0.18} />
      </mesh>
    </group>
  );
}

function PulsingBeacon({
  color,
  radius = 0.2,
}: {
  color: string;
  radius?: number;
}) {
  const ringRef = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!ringRef.current) return;
    const pulse = 1 + Math.sin(clock.getElapsedTime() * 4.2) * 0.1;
    ringRef.current.scale.set(pulse, pulse, 1);
  });
  return (
    <mesh ref={ringRef} position={[0, 0.105, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[radius * 0.62, radius, 24]} />
      <meshBasicMaterial
        color={color}
        transparent
        opacity={0.92}
        depthWrite={false}
        polygonOffset
        polygonOffsetFactor={-2}
        polygonOffsetUnits={-2}
      />
    </mesh>
  );
}

/**
 * Multi-part detailed miniature cottage for player settlements.
 */
function SettlementPiece3D({ ownerColor }: { ownerColor: string }) {
  const springRef = usePlacementSpring(0.28, 0.42);
  const roofColor = useMemo(() => shadeHexColor(ownerColor, 0.68), [ownerColor]);

  return (
    <group position={[0, 0.088, 0]}>
      <group ref={springRef}>
        {/* Cobblestone octagon foundation & dark shadow rim */}
        <mesh position={[0, 0.01, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.15, 0.165, 0.022, 8]} />
          <meshStandardMaterial color="#6F665C" roughness={0.78} />
        </mesh>

        {/* Main cottage body */}
        <mesh position={[0, 0.08, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.195, 0.12, 0.17]} />
          <meshStandardMaterial
            color={ownerColor}
            roughness={0.4}
            metalness={0.08}
          />
        </mesh>

        {/* Warm cream timber corner trim posts */}
        {[
          [-0.095, -0.082],
          [0.095, -0.082],
          [-0.095, 0.082],
          [0.095, 0.082],
        ].map(([cx, cz], idx) => (
          <mesh key={idx} position={[cx, 0.08, cz]} castShadow>
            <boxGeometry args={[0.02, 0.125, 0.02]} />
            <meshStandardMaterial color="#F1E2C5" roughness={0.62} />
          </mesh>
        ))}

        {/* Front dark oak door & warm glowing amber window */}
        <mesh position={[-0.032, 0.062, 0.088]}>
          <boxGeometry args={[0.044, 0.075, 0.01]} />
          <meshStandardMaterial color="#3E2312" roughness={0.78} />
        </mesh>
        <mesh position={[0.042, 0.084, 0.088]}>
          <boxGeometry args={[0.042, 0.04, 0.01]} />
          <meshStandardMaterial
            color="#FCD34D"
            emissive="#F59E0B"
            emissiveIntensity={0.5}
            roughness={0.3}
          />
        </mesh>

        {/* Overhanging two-slope gable roof + ridge beam */}
        <mesh
          position={[0, 0.168, 0.052]}
          rotation={[0.66, 0, 0]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[0.23, 0.024, 0.145]} />
          <meshStandardMaterial color={roofColor} roughness={0.5} metalness={0.08} />
        </mesh>
        <mesh
          position={[0, 0.168, -0.052]}
          rotation={[-0.66, 0, 0]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[0.23, 0.024, 0.145]} />
          <meshStandardMaterial color={roofColor} roughness={0.5} metalness={0.08} />
        </mesh>
        <mesh position={[0, 0.212, 0]} castShadow>
          <boxGeometry args={[0.235, 0.022, 0.024]} />
          <meshStandardMaterial color="#59351C" roughness={0.75} />
        </mesh>

        {/* Brick chimney */}
        <mesh position={[0.065, 0.21, -0.04]} castShadow>
          <boxGeometry args={[0.036, 0.072, 0.036]} />
          <meshStandardMaterial color="#8F4028" roughness={0.82} />
        </mesh>
      </group>
    </group>
  );
}

/**
 * Detailed fortified citadel with courtyard, keep tower, spire, and fluttering pennant.
 */
function CityPiece3D({ ownerColor }: { ownerColor: string }) {
  const springRef = usePlacementSpring(0.32, 0.45);
  const flagRef = useRef<THREE.Mesh>(null);
  const roofColor = useMemo(() => shadeHexColor(ownerColor, 0.65), [ownerColor]);

  useFrame(({ clock }) => {
    if (!flagRef.current) return;
    flagRef.current.rotation.y = Math.sin(clock.getElapsedTime() * 5.0) * 0.22;
  });

  return (
    <group position={[0, 0.088, 0]}>
      <group ref={springRef}>
        {/* Octagonal stone courtyard plinth */}
        <mesh position={[0, 0.013, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.2, 0.218, 0.026, 8]} />
          <meshStandardMaterial color="#6B6258" roughness={0.78} />
        </mesh>

        {/* Great Hall lower wing */}
        <mesh position={[0.055, 0.088, 0.01]} castShadow receiveShadow>
          <boxGeometry args={[0.175, 0.125, 0.165]} />
          <meshStandardMaterial
            color={ownerColor}
            roughness={0.38}
            metalness={0.09}
          />
        </mesh>
        <mesh
          position={[0.055, 0.176, 0.052]}
          rotation={[0.62, 0, 0]}
          castShadow
        >
          <boxGeometry args={[0.2, 0.022, 0.125]} />
          <meshStandardMaterial color={roofColor} roughness={0.48} />
        </mesh>
        <mesh
          position={[0.055, 0.176, -0.032]}
          rotation={[-0.62, 0, 0]}
          castShadow
        >
          <boxGeometry args={[0.2, 0.022, 0.125]} />
          <meshStandardMaterial color={roofColor} roughness={0.48} />
        </mesh>
        {/* Glowing Hall windows */}
        <mesh position={[0.09, 0.092, 0.095]}>
          <boxGeometry args={[0.035, 0.044, 0.01]} />
          <meshStandardMaterial
            color="#FCD34D"
            emissive="#F59E0B"
            emissiveIntensity={0.5}
          />
        </mesh>
        <mesh position={[0.028, 0.092, 0.095]}>
          <boxGeometry args={[0.035, 0.044, 0.01]} />
          <meshStandardMaterial
            color="#FCD34D"
            emissive="#F59E0B"
            emissiveIntensity={0.5}
          />
        </mesh>

        {/* Fortified Keep Watchtower */}
        <mesh position={[-0.072, 0.152, -0.008]} castShadow receiveShadow>
          <boxGeometry args={[0.128, 0.255, 0.135]} />
          <meshStandardMaterial
            color={ownerColor}
            roughness={0.36}
            metalness={0.1}
          />
        </mesh>
        {/* Stone battlement parapet */}
        <mesh position={[-0.072, 0.285, -0.008]} castShadow>
          <boxGeometry args={[0.146, 0.028, 0.152]} />
          <meshStandardMaterial color="#B5A996" roughness={0.72} />
        </mesh>
        {/* Steep conical turret spire */}
        <mesh position={[-0.072, 0.355, -0.008]} castShadow>
          <coneGeometry args={[0.088, 0.125, 6]} />
          <meshStandardMaterial color={roofColor} roughness={0.44} />
        </mesh>
        {/* Watchtower glowing lancet window */}
        <mesh position={[-0.072, 0.195, 0.062]}>
          <boxGeometry args={[0.032, 0.052, 0.01]} />
          <meshStandardMaterial
            color="#FDE68A"
            emissive="#F59E0B"
            emissiveIntensity={0.55}
          />
        </mesh>
        {/* Flagpole & fluttering pennant */}
        <mesh position={[-0.072, 0.445, -0.008]}>
          <cylinderGeometry args={[0.006, 0.007, 0.085, 6]} />
          <meshStandardMaterial color="#E0AC48" roughness={0.35} metalness={0.5} />
        </mesh>
        <mesh ref={flagRef} position={[-0.035, 0.468, -0.008]}>
          <boxGeometry args={[0.07, 0.03, 0.006]} />
          <meshStandardMaterial color={ownerColor} roughness={0.4} />
        </mesh>
      </group>
    </group>
  );
}

function VertexPiece({
  vertex,
  hexSize,
  ownerColor,
  isValidBuild,
  interactionMode,
  settlementGhostGeometry,
  onVertexClick,
}: {
  vertex: VertexNode;
  hexSize: number;
  ownerColor: string | null;
  isValidBuild: boolean;
  interactionMode: Board3DSceneProps["interactionMode"];
  settlementGhostGeometry: THREE.ExtrudeGeometry;
  onVertexClick: (vertexId: string) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [wx, wz] = toWorldXZ(vertex.x, vertex.y, hexSize);

  return (
    <group position={[wx, 0, wz]}>
      {vertex.building?.type === "settlement" && ownerColor && (
        <SettlementPiece3D ownerColor={ownerColor} />
      )}

      {vertex.building?.type === "city" && ownerColor && (
        <CityPiece3D ownerColor={ownerColor} />
      )}

      {isValidBuild && (
        <group>
          <PulsingBeacon
            color={interactionMode === "city" ? "#16A34A" : "#F59E0B"}
            radius={hovered ? 0.25 : 0.21}
          />
          {!vertex.building && (
            <mesh
              geometry={settlementGhostGeometry}
              position={[0, hovered ? 0.14 : 0.105, 0]}
              scale={hovered ? 0.96 : 0.82}
            >
              <meshStandardMaterial
                color={hovered ? "#FBBF24" : "#F59E0B"}
                transparent
                opacity={hovered ? 0.92 : 0.65}
                roughness={0.4}
              />
            </mesh>
          )}
          <mesh
            position={[0, 0.16, 0]}
            onClick={(e) => {
              e.stopPropagation();
              setPointerCursor(false);
              onVertexClick(vertex.id);
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              setHovered(true);
              setPointerCursor(true);
            }}
            onPointerOut={() => {
              if (hovered) setHovered(false);
              setPointerCursor(false);
            }}
          >
            <sphereGeometry args={[0.27, 12, 12]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        </group>
      )}
    </group>
  );
}

function BuiltRoadSegment({
  length,
  ownerColor,
}: {
  length: number;
  ownerColor: string;
}) {
  const springRef = usePlacementSpring(0.2, 0.36);
  const rimColor = useMemo(() => shadeHexColor(ownerColor, 0.72), [ownerColor]);

  return (
    <group ref={springRef}>
      {/* Cobbled dark stone base */}
      <mesh position={[0, -0.025, 0]} receiveShadow>
        <boxGeometry args={[length * 0.7, 0.032, 0.175]} />
        <meshStandardMaterial color="#5E554B" roughness={0.82} />
      </mesh>
      {/* Main road carriageway */}
      <mesh castShadow receiveShadow>
        <boxGeometry args={[length * 0.66, 0.086, 0.132]} />
        <meshStandardMaterial
          color={ownerColor}
          roughness={0.38}
          metalness={0.08}
        />
      </mesh>
      {/* Raised crown strip & milestone curbstones */}
      <mesh position={[0, 0.044, 0]} castShadow>
        <boxGeometry args={[length * 0.6, 0.016, 0.082]} />
        <meshStandardMaterial color={rimColor} roughness={0.45} />
      </mesh>
      {[-0.24, 0.24].map((rx, idx) => (
        <React.Fragment key={idx}>
          <mesh position={[length * rx, 0.022, 0.072]} castShadow>
            <boxGeometry args={[0.045, 0.058, 0.026]} />
            <meshStandardMaterial color="#EAE0CA" roughness={0.72} />
          </mesh>
          <mesh position={[length * rx, 0.022, -0.072]} castShadow>
            <boxGeometry args={[0.045, 0.058, 0.026]} />
            <meshStandardMaterial color="#EAE0CA" roughness={0.72} />
          </mesh>
        </React.Fragment>
      ))}
    </group>
  );
}

function EdgeRoad({
  edge,
  vertices,
  hexSize,
  ownerColor,
  isValid,
  onEdgeClick,
}: {
  edge: EdgeNode;
  vertices: Record<string, VertexNode>;
  hexSize: number;
  ownerColor: string | null;
  isValid: boolean;
  onEdgeClick: (edgeId: string) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const vA = vertices[edge.vertexIds[0]];
  const vB = vertices[edge.vertexIds[1]];

  const tr = useMemo(() => {
    if (!vA || !vB) return null;
    return computeEdgeRoadTransform(vA, vB, hexSize);
  }, [vA, vB, hexSize]);

  if (!tr || (!ownerColor && !isValid)) {
    return null;
  }

  return (
    <group position={[tr.x, 0.125, tr.z]} rotation={[0, tr.rotationY, 0]}>
      {ownerColor && (
        <BuiltRoadSegment length={tr.length} ownerColor={ownerColor} />
      )}

      {!ownerColor && isValid && (
        <>
          <mesh>
            <boxGeometry
              args={[
                tr.length * 0.68,
                hovered ? 0.095 : 0.065,
                hovered ? 0.15 : 0.12,
              ]}
            />
            <meshStandardMaterial
              color={hovered ? "#38BDF8" : "#0EA5E9"}
              transparent
              opacity={hovered ? 0.92 : 0.62}
              roughness={0.35}
            />
          </mesh>
          <mesh
            position={[0, 0.04, 0]}
            onClick={(e) => {
              e.stopPropagation();
              setPointerCursor(false);
              onEdgeClick(edge.id);
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              setHovered(true);
              setPointerCursor(true);
            }}
            onPointerOut={() => {
              if (hovered) setHovered(false);
              setPointerCursor(false);
            }}
          >
            <boxGeometry args={[tr.length * 0.82, 0.25, 0.34]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        </>
      )}
    </group>
  );
}

/**
 * Miniature harbor sailboat gently bobbing on the coastal water beside each port.
 */
function SailboatProp({
  dockX,
  dockZ,
  phase,
}: {
  dockX: number;
  dockZ: number;
  phase: number;
}) {
  const boatRef = useRef<THREE.Group>(null);
  const radial = Math.hypot(dockX, dockZ) || 1;
  const boatX = dockX + (dockX / radial) * 0.32;
  const boatZ = dockZ + (dockZ / radial) * 0.32;
  const yaw = Math.atan2(-dockZ, dockX) + Math.PI / 2;

  useFrame(({ clock }) => {
    if (!boatRef.current) return;
    const t = clock.getElapsedTime();
    boatRef.current.position.y = -0.025 + Math.sin(t * 2.1 + phase) * 0.012;
    boatRef.current.rotation.z = Math.sin(t * 1.7 + phase) * 0.07;
  });

  return (
    <group
      ref={boatRef}
      position={[boatX, -0.025, boatZ]}
      rotation={[0, yaw, 0]}
    >
      {/* Timber hull */}
      <mesh castShadow>
        <boxGeometry args={[0.14, 0.042, 0.07]} />
        <meshStandardMaterial color="#6D3F1E" roughness={0.78} />
      </mesh>
      <mesh position={[0.085, 0.008, 0]} rotation={[0, Math.PI / 4, 0]}>
        <boxGeometry args={[0.05, 0.036, 0.05]} />
        <meshStandardMaterial color="#593216" roughness={0.78} />
      </mesh>
      {/* Mast */}
      <mesh position={[0.01, 0.115, 0]}>
        <cylinderGeometry args={[0.007, 0.009, 0.21, 6]} />
        <meshStandardMaterial color="#4A2B13" roughness={0.82} />
      </mesh>
      {/* Warm cream canvas sail */}
      <mesh position={[0.015, 0.135, 0]} rotation={[0, 0, -0.15]}>
        <coneGeometry args={[0.068, 0.15, 3]} />
        <meshStandardMaterial color="#FFF6E2" roughness={0.62} />
      </mesh>
    </group>
  );
}

function PortMarker({
  port,
  vertices,
  hexSize,
  index,
}: {
  port: PortNode;
  vertices: Record<string, VertexNode>;
  hexSize: number;
  index: number;
}) {
  const tr = useMemo(
    () => computePort3DTransform(port, vertices, hexSize),
    [port, vertices, hexSize]
  );
  const signTex = useMemo(
    () => getPortSignTexture(port.resource, port.ratio),
    [port.resource, port.ratio]
  );

  if (!signTex) return null;

  return (
    <group>
      {tr.piers.map((pier, idx) => (
        <group key={idx}>
          <mesh
            position={[pier.x, 0.01, pier.z]}
            rotation={[0, pier.rotationY, 0]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[pier.length * 0.9, 0.036, 0.09]} />
            <meshStandardMaterial color="#8A5A32" roughness={0.75} />
          </mesh>
          {/* Wooden mooring piling at pier midpoint */}
          <mesh position={[pier.x, 0.018, pier.z]} castShadow>
            <cylinderGeometry args={[0.022, 0.026, 0.095, 6]} />
            <meshStandardMaterial color="#4E2F18" roughness={0.85} />
          </mesh>
        </group>
      ))}
      <SailboatProp
        dockX={tr.dockX}
        dockZ={tr.dockZ}
        phase={index * 1.3}
      />
      <Billboard position={[tr.dockX, 0.26, tr.dockZ]}>
        <mesh raycast={noopRaycast}>
          <circleGeometry args={[0.27, 32]} />
          <meshBasicMaterial map={signTex} transparent alphaTest={0.2} />
        </mesh>
      </Billboard>
    </group>
  );
}

function KatanSceneContent({
  state,
  displayDice,
  rollSeq,
  interactionMode,
  validVertices,
  validEdges,
  cameraView,
  resetToken,
  onVertexClick,
  onEdgeClick,
  onHexClick,
}: Board3DSceneProps) {
  const seaRadius = state.mode === "quick" ? 3.7 : 5.45;
  const hexSize = state.board.hexSize;

  const settlementGhostGeometry = useMemo(
    () => createSettlementGhostGeometry(),
    []
  );
  const robberGeometry = useMemo(() => createRobberGeometry(), []);
  const octagonFrameGeometry = useMemo(
    () => createOctagonFrameGeometry(seaRadius + 0.03, seaRadius + 0.42, 0.075),
    [seaRadius]
  );

  const waterTex = useMemo(() => getWaterTexture(), []);
  const woodTex = useMemo(() => getWoodTableTexture(), []);

  useEffect(() => {
    return () => {
      settlementGhostGeometry.dispose();
      robberGeometry.dispose();
    };
  }, [settlementGhostGeometry, robberGeometry]);

  useEffect(() => {
    return () => {
      octagonFrameGeometry.dispose();
    };
  }, [octagonFrameGeometry]);

  const playerColorMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of state.players) {
      map[p.id] = p.color;
    }
    return map;
  }, [state.players]);

  const validVertexSet = useMemo(() => new Set(validVertices), [validVertices]);
  const validEdgeSet = useMemo(() => new Set(validEdges), [validEdges]);

  const harvestByHex = useMemo(() => computeHexHarvestBadges(state), [state]);

  const activeDiceSum = state.lastDice
    ? state.lastDice[0] + state.lastDice[1]
    : null;

  const robberHex = state.board.hexes[state.board.robberHexId];

  return (
    <>
      {/* Warmly lit dining table atmosphere without black corners */}
      <color attach="background" args={["#321E12"]} />
      <fog attach="fog" args={["#26160D", 28, 52]} />

      <hemisphereLight args={["#FFF5E4", "#5C3A21", 1.16]} />
      <directionalLight
        position={[-4.5, 9.2, 5.0]}
        intensity={2.15}
        color="#FFF6E5"
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={1}
        shadow-camera-far={28}
        shadow-camera-left={-9}
        shadow-camera-right={9}
        shadow-camera-top={9}
        shadow-camera-bottom={-9}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[6, 4.5, -4]} intensity={0.62} color="#CBE5F5" />
      <pointLight position={[0, 4.5, 3.2]} intensity={0.4} color="#FFE4B5" />

      {/* Full-viewport walnut plank dining table */}
      <mesh position={[0, -0.35, 0]} receiveShadow>
        <boxGeometry args={[46, 0.3, 46]} />
        <meshStandardMaterial
          map={woodTex}
          color="#9E6E47"
          roughness={0.72}
          metalness={0.04}
        />
      </mesh>

      {/* Dark mahogany octagonal base pedestal (top at y = -0.090, safely below water) */}
      <mesh
        position={[0, -0.15, 0]}
        rotation={[0, Math.PI / 8, 0]}
        receiveShadow
        castShadow
      >
        <cylinderGeometry args={[seaRadius + 0.42, seaRadius + 0.5, 0.12, 8]} />
        <meshStandardMaterial color="#27160C" roughness={0.62} />
      </mesh>

      {/* Seamlessly animated coastal turquoise ocean (only surface at y = -0.040) */}
      <AnimatedOceanMesh seaRadius={seaRadius} waterTex={waterTex} />

      {/* Hollow raised dark-mahogany octagonal outer bezel (strictly outside water) */}
      <mesh
        geometry={octagonFrameGeometry}
        position={[0, -0.09, 0]}
        receiveShadow
        castShadow
      >
        <meshStandardMaterial color="#27160C" roughness={0.62} />
      </mesh>

      {/* Brushed-gold inlay trim ring sitting strictly on top of the raised wooden rim */}
      <mesh
        position={[0, -0.011, 0]}
        rotation={[-Math.PI / 2, 0, Math.PI / 8]}
        raycast={noopRaycast}
      >
        <ringGeometry args={[seaRadius + 0.09, seaRadius + 0.155, 8]} />
        <meshStandardMaterial
          color="#E0AC48"
          roughness={0.35}
          metalness={0.35}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>

      {Object.values(state.board.hexes).map((hex) => {
        const hasRobber = state.board.robberHexId === hex.id;
        return (
          <HexTileMesh
            key={hex.id}
            hex={hex}
            hexSize={hexSize}
            isRobberTarget={interactionMode === "robber" && !hasRobber}
            isHotDice={activeDiceSum !== null && hex.numberToken === activeDiceSum}
            harvestBadges={harvestByHex[hex.id] ?? []}
            onHexClick={onHexClick}
          />
        );
      })}

      {/* Smooth parabolic hopping robber */}
      <AnimatedRobber3D
        hex={robberHex}
        hexSize={hexSize}
        robberGeometry={robberGeometry}
        isSelectingTarget={interactionMode === "robber"}
      />

      {Object.values(state.board.edges).map((edge) => (
        <EdgeRoad
          key={edge.id}
          edge={edge}
          vertices={state.board.vertices}
          hexSize={hexSize}
          ownerColor={
            edge.roadOwnerId ? playerColorMap[edge.roadOwnerId] ?? null : null
          }
          isValid={interactionMode === "road" && validEdgeSet.has(edge.id)}
          onEdgeClick={onEdgeClick}
        />
      ))}

      {Object.values(state.board.vertices).map((vertex) => (
        <VertexPiece
          key={vertex.id}
          vertex={vertex}
          hexSize={hexSize}
          ownerColor={
            vertex.building ? playerColorMap[vertex.building.playerId] ?? null : null
          }
          isValidBuild={
            (interactionMode === "settlement" || interactionMode === "city") &&
            validVertexSet.has(vertex.id)
          }
          interactionMode={interactionMode}
          settlementGhostGeometry={settlementGhostGeometry}
          onVertexClick={onVertexClick}
        />
      ))}

      {state.board.ports.map((port, idx) => (
        <PortMarker
          key={port.id}
          port={port}
          vertices={state.board.vertices}
          hexSize={hexSize}
          index={idx}
        />
      ))}

      {/* Persistent resting + smooth spin-free 3D dice */}
      <AnimatedDice3D dice={displayDice} rollSeq={rollSeq} mode={state.mode} />

      <CameraController
        mode={state.mode}
        cameraView={cameraView}
        isVictory={state.phase === "finished"}
        resetToken={resetToken}
      />
    </>
  );
}

export function Board3DScene(props: Board3DSceneProps) {
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ fov: 40, near: 0.5, far: 60, position: [0, 5.25, 6.05] }}
      gl={{
        antialias: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.08,
      }}
      className="h-full w-full"
    >
      <KatanSceneContent {...props} />
    </Canvas>
  );
}

export default Board3DScene;
