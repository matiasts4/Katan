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
  getNumberTokenTexture,
  getPortSignTexture,
  getTerrainTexture,
  getWaterTexture,
  getWoodTableTexture,
} from "./boardTextures";

export type CameraPreset = "tabletop" | "top";

export interface Board3DSceneProps {
  state: GameState;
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

function createSettlementGeometry(): THREE.ExtrudeGeometry {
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

function createCityGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.155, 0);
  shape.lineTo(0.155, 0);
  shape.lineTo(0.155, 0.135);
  shape.lineTo(0.015, 0.135);
  shape.lineTo(0.015, 0.255);
  shape.lineTo(-0.07, 0.365);
  shape.lineTo(-0.155, 0.255);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.22,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -0.11);
  geom.computeVertexNormals();
  return geom;
}

function createRobberGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.165, 0),
    new THREE.Vector2(0.165, 0.045),
    new THREE.Vector2(0.12, 0.068),
    new THREE.Vector2(0.098, 0.11),
    new THREE.Vector2(0.145, 0.25),
    new THREE.Vector2(0.125, 0.43),
    new THREE.Vector2(0.075, 0.5),
    new THREE.Vector2(0.102, 0.585),
    new THREE.Vector2(0.088, 0.66),
    new THREE.Vector2(0.04, 0.705),
    new THREE.Vector2(0, 0.715),
  ];
  const geom = new THREE.LatheGeometry(pts, 28);
  geom.computeVertexNormals();
  return geom;
}

function setPointerCursor(active: boolean) {
  if (typeof document !== "undefined") {
    document.body.style.cursor = active ? "pointer" : "auto";
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function CameraController({
  mode,
  cameraView,
  resetToken,
}: {
  mode: GameState["mode"];
  cameraView: CameraPreset;
  resetToken: number;
}) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();

  useEffect(() => {
    const isClassic = mode === "classic";
    const pos: [number, number, number] =
      cameraView === "top"
        ? isClassic
          ? [0, 10.2, 1.2]
          : [0, 6.9, 0.85]
        : isClassic
        ? [0, 6.3, 7.2]
        : [0, 4.35, 4.95];

    camera.position.set(pos[0], pos[1], pos[2]);
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0, 0.1);
      controlsRef.current.update();
    }
  }, [camera, mode, cameraView, resetToken]);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      minDistance={2.8}
      maxDistance={14.5}
      minPolarAngle={0.14}
      maxPolarAngle={Math.PI / 2.22}
    />
  );
}

function toDieFace(n: number | undefined): DieFaceValue {
  if (n === 1 || n === 2 || n === 3 || n === 4 || n === 5 || n === 6) return n;
  return 1;
}

const noopRaycast = () => null;

/**
 * Tabletop-sized wooden dice that scoop up from their previous spots on the hex board,
 * shake together mid-air, and tumble down onto fresh landing spots with exact result faces.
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
  const ring1Ref = useRef<THREE.Mesh>(null);
  const ring2Ref = useRef<THREE.Mesh>(null);

  const lastSeqRef = useRef<number>(0);
  const prevSpotsRef = useRef<DiceLandingSpots>(
    getDiceLandingSpots(Math.max(1, rollSeq), mode)
  );
  const targetSpotsRef = useRef<DiceLandingSpots>(
    getDiceLandingSpots(Math.max(1, rollSeq), mode)
  );

  const animRef = useRef({
    active: false,
    elapsed: 1.35,
    duration: 1.35,
  });

  const dieSize = mode === "quick" ? 0.24 : 0.27;
  const restHeight = 0.095 + dieSize / 2;

  const face1 = toDieFace(dice?.[0]);
  const face2 = toDieFace(dice?.[1]);

  const ivoryMaterials = useMemo(
    () =>
      DIE_BOX_FACES.map((face) => {
        const tex = getDieFaceTexture(face, "ivory");
        return new THREE.MeshStandardMaterial({
          map: tex ?? undefined,
          roughness: 0.36,
          metalness: 0.04,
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
          roughness: 0.36,
          metalness: 0.05,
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
    if (rollSeq <= 0 || dice === null) {
      animRef.current.active = false;
      animRef.current.elapsed = animRef.current.duration;
      lastSeqRef.current = rollSeq;
      return;
    }

    if (rollSeq !== lastSeqRef.current) {
      const nextSpots = getDiceLandingSpots(rollSeq, mode);
      prevSpotsRef.current =
        lastSeqRef.current === 0
          ? {
              die1: [-0.25, 0.35],
              die2: [0.25, 0.35],
              yaw1: 0,
              yaw2: 0,
            }
          : targetSpotsRef.current;
      targetSpotsRef.current = nextSpots;
      lastSeqRef.current = rollSeq;
      animRef.current.active = true;
      animRef.current.elapsed = 0;
    }
  }, [rollSeq, dice, mode]);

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

    const [rx1, ry1, rz1] = getDieFaceEuler(face1);
    const [rx2, ry2, rz2] = getDieFaceEuler(face2);

    const gatherYCenter = 0.22;

    if (die1YawRef.current && die1MeshRef.current) {
      const baseX = lerp(prev.die1[0], target.die1[0], phase.blendToTarget);
      const baseZ = lerp(prev.die1[1], target.die1[1], phase.blendToTarget);
      const x = lerp(baseX, -0.2 + phase.shakeX, phase.gatherFactor);
      const z = lerp(baseZ, gatherYCenter + phase.shakeZ, phase.gatherFactor);

      die1YawRef.current.position.set(x, restHeight + phase.liftHeight, z);
      die1YawRef.current.rotation.set(
        0,
        lerp(prev.yaw1, target.yaw1, phase.blendToTarget) +
          phase.spinRemain * Math.PI * 2,
        0
      );
      die1MeshRef.current.rotation.set(
        rx1 + phase.spinRemain * Math.PI * 6,
        ry1 + phase.spinRemain * Math.PI * 4,
        rz1 + phase.spinRemain * Math.PI * 2
      );
    }

    if (die2YawRef.current && die2MeshRef.current) {
      const baseX = lerp(prev.die2[0], target.die2[0], phase.blendToTarget);
      const baseZ = lerp(prev.die2[1], target.die2[1], phase.blendToTarget);
      const x = lerp(baseX, 0.2 - phase.shakeX, phase.gatherFactor);
      const z = lerp(baseZ, gatherYCenter - phase.shakeZ, phase.gatherFactor);

      die2YawRef.current.position.set(x, restHeight + phase.liftHeight * 1.03, z);
      die2YawRef.current.rotation.set(
        0,
        lerp(prev.yaw2, target.yaw2, phase.blendToTarget) -
          phase.spinRemain * Math.PI * 2,
        0
      );
      die2MeshRef.current.rotation.set(
        rx2 - phase.spinRemain * Math.PI * 4,
        ry2 + phase.spinRemain * Math.PI * 6,
        rz2 + phase.spinRemain * Math.PI * 4
      );
    }

    const updateRipple = (
      mesh: THREE.Mesh | null,
      spot: [number, number]
    ) => {
      if (!mesh) return;
      if (phase.impactPulse > 0) {
        mesh.visible = true;
        mesh.position.set(spot[0], 0.098, spot[1]);
        const s = 0.7 + phase.impactPulse * 1.15;
        mesh.scale.set(s, s, 1);
        const mat = mesh.material as THREE.MeshBasicMaterial;
        mat.opacity = (1 - phase.impactPulse) * 0.72;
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
      <mesh
        ref={ring1Ref}
        rotation={[-Math.PI / 2, 0, 0]}
        visible={false}
        raycast={noopRaycast}
      >
        <ringGeometry args={[dieSize * 0.68, dieSize * 0.94, 24]} />
        <meshBasicMaterial color="#FBBF24" transparent opacity={0} />
      </mesh>
      <mesh
        ref={ring2Ref}
        rotation={[-Math.PI / 2, 0, 0]}
        visible={false}
        raycast={noopRaycast}
      >
        <ringGeometry args={[dieSize * 0.68, dieSize * 0.94, 24]} />
        <meshBasicMaterial color="#F59E0B" transparent opacity={0} />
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

function TerrainMiniatureProps({
  terrain,
  q,
  r,
}: {
  terrain: TerrainType;
  q: number;
  r: number;
}) {
  const count = terrain === "desert" ? 3 : 5;
  const offsets = useMemo(() => getTilePropPositions(q, r, count), [q, r, count]);

  return (
    <group position={[0, 0.085, 0]}>
      {offsets.map((off, idx) => (
        <group
          key={idx}
          position={[off.dx, 0, off.dz]}
          scale={off.scale}
          rotation={[0, off.rotationY, 0]}
        >
          {terrain === "wood" && (
            <>
              <mesh position={[0, 0.04, 0]} castShadow>
                <cylinderGeometry args={[0.02, 0.025, 0.08, 6]} />
                <meshStandardMaterial color="#5C3A21" roughness={0.85} />
              </mesh>
              <mesh position={[0, 0.12, 0]} castShadow>
                <coneGeometry args={[0.085, 0.15, 7]} />
                <meshStandardMaterial color="#1F592C" roughness={0.75} />
              </mesh>
              <mesh position={[0, 0.19, 0]} castShadow>
                <coneGeometry args={[0.06, 0.11, 7]} />
                <meshStandardMaterial color="#2D783D" roughness={0.72} />
              </mesh>
            </>
          )}

          {terrain === "ore" && (
            <>
              <mesh position={[0, 0.085, 0]} castShadow>
                <coneGeometry args={[0.11, 0.18, 5]} />
                <meshStandardMaterial color="#585F6B" roughness={0.85} />
              </mesh>
              <mesh position={[0, 0.145, 0]}>
                <coneGeometry args={[0.042, 0.065, 5]} />
                <meshStandardMaterial color="#E6EEF7" roughness={0.55} />
              </mesh>
            </>
          )}

          {terrain === "brick" && (
            <mesh position={[0, 0.035, 0]} castShadow>
              <cylinderGeometry args={[0.08, 0.12, 0.075, 6]} />
              <meshStandardMaterial color="#B54829" roughness={0.82} />
            </mesh>
          )}

          {terrain === "wheat" && (
            <>
              <mesh position={[0, 0.035, 0]} castShadow>
                <cylinderGeometry args={[0.065, 0.085, 0.07, 8]} />
                <meshStandardMaterial color="#E0A624" roughness={0.76} />
              </mesh>
              <mesh position={[0, 0.075, 0]}>
                <coneGeometry args={[0.055, 0.045, 8]} />
                <meshStandardMaterial color="#F2C94C" roughness={0.7} />
              </mesh>
            </>
          )}

          {terrain === "sheep" && (
            <group position={[0, 0.042, 0]}>
              <mesh castShadow>
                <sphereGeometry args={[0.055, 10, 10]} />
                <meshStandardMaterial color="#FBF7EE" roughness={0.85} />
              </mesh>
              <mesh position={[0.05, 0.015, 0]}>
                <sphereGeometry args={[0.025, 8, 8]} />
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
            </group>
          )}
        </group>
      ))}
    </group>
  );
}

function HexTileMesh({
  hex,
  hexSize,
  hasRobber,
  isRobberTarget,
  isHotDice,
  robberGeometry,
  onHexClick,
}: {
  hex: HexTile;
  hexSize: number;
  hasRobber: boolean;
  isRobberTarget: boolean;
  isHotDice: boolean;
  robberGeometry: THREE.LatheGeometry;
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

  const robberPos: [number, number, number] =
    hex.numberToken !== null ? [0.28, 0.095, 0.22] : [0.02, 0.09, 0.02];

  return (
    <group position={[wx, 0, wz]}>
      <mesh position={[0, -0.02, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[0.985, 1.0, 0.16, 6]} />
        <meshStandardMaterial
          color={isRobberTarget && hovered ? "#FCA5A5" : "#EBD6AC"}
          roughness={0.62}
        />
      </mesh>

      <mesh
        position={[0, 0.015, 0]}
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
        <meshStandardMaterial map={terrainTex} roughness={0.8} metalness={0.02} />
      </mesh>

      <TerrainMiniatureProps terrain={hex.terrain} q={hex.q} r={hex.r} />

      {isRobberTarget && (
        <mesh position={[0, 0.095, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 6]}>
          <ringGeometry args={[0.76, 0.89, 6]} />
          <meshBasicMaterial
            color={hovered ? "#EF4444" : "#F87171"}
            transparent
            opacity={hovered ? 0.95 : 0.65}
          />
        </mesh>
      )}

      {hex.numberToken !== null && numberTex && (
        <group position={[0, 0.095, 0]}>
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[0.3, 0.312, 0.048, 32]} />
            <meshStandardMaterial color="#E6CE9D" roughness={0.5} />
          </mesh>
          <mesh position={[0, 0.026, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <circleGeometry args={[0.295, 32]} />
            <meshStandardMaterial map={numberTex} roughness={0.44} />
          </mesh>
          {isHotDice && (
            <mesh position={[0, -0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.32, 0.39, 32]} />
              <meshBasicMaterial color="#F59E0B" transparent opacity={0.95} />
            </mesh>
          )}
        </group>
      )}

      {hasRobber && (
        <group position={robberPos}>
          <mesh position={[0, 0.012, 0]} receiveShadow>
            <cylinderGeometry args={[0.19, 0.2, 0.024, 24]} />
            <meshStandardMaterial color="#EFE0BE" roughness={0.5} />
          </mesh>
          <mesh geometry={robberGeometry} position={[0, 0.02, 0]} castShadow receiveShadow>
            <meshStandardMaterial color="#736353" roughness={0.48} metalness={0.05} />
          </mesh>
        </group>
      )}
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
    <mesh ref={ringRef} position={[0, 0.1, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[radius * 0.62, radius, 24]} />
      <meshBasicMaterial color={color} transparent opacity={0.92} />
    </mesh>
  );
}

function VertexPiece({
  vertex,
  hexSize,
  ownerColor,
  isValidBuild,
  interactionMode,
  settlementGeometry,
  cityGeometry,
  onVertexClick,
}: {
  vertex: VertexNode;
  hexSize: number;
  ownerColor: string | null;
  isValidBuild: boolean;
  interactionMode: Board3DSceneProps["interactionMode"];
  settlementGeometry: THREE.ExtrudeGeometry;
  cityGeometry: THREE.ExtrudeGeometry;
  onVertexClick: (vertexId: string) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [wx, wz] = toWorldXZ(vertex.x, vertex.y, hexSize);

  return (
    <group position={[wx, 0, wz]}>
      {vertex.building?.type === "settlement" && ownerColor && (
        <mesh
          geometry={settlementGeometry}
          position={[0, 0.085, 0]}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial
            color={ownerColor}
            roughness={0.38}
            metalness={0.06}
          />
        </mesh>
      )}

      {vertex.building?.type === "city" && ownerColor && (
        <mesh
          geometry={cityGeometry}
          position={[0, 0.085, 0]}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial
            color={ownerColor}
            roughness={0.36}
            metalness={0.08}
          />
        </mesh>
      )}

      {isValidBuild && (
        <group>
          <PulsingBeacon
            color={interactionMode === "city" ? "#16A34A" : "#F59E0B"}
            radius={hovered ? 0.25 : 0.21}
          />
          {!vertex.building && (
            <mesh
              geometry={settlementGeometry}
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
        <mesh castShadow receiveShadow>
          <boxGeometry args={[tr.length * 0.66, 0.09, 0.135]} />
          <meshStandardMaterial
            color={ownerColor}
            roughness={0.4}
            metalness={0.06}
          />
        </mesh>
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

function PortMarker({
  port,
  vertices,
  hexSize,
}: {
  port: PortNode;
  vertices: Record<string, VertexNode>;
  hexSize: number;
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
        <mesh
          key={idx}
          position={[pier.x, 0.01, pier.z]}
          rotation={[0, pier.rotationY, 0]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[pier.length * 0.9, 0.04, 0.085]} />
          <meshStandardMaterial color="#8A5A32" roughness={0.75} />
        </mesh>
      ))}
      <Billboard position={[tr.dockX, 0.24, tr.dockZ]}>
        <mesh>
          <planeGeometry args={[0.56, 0.32]} />
          <meshBasicMaterial map={signTex} />
        </mesh>
      </Billboard>
    </group>
  );
}

function KatanSceneContent({
  state,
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
  const settlementGeometry = useMemo(() => createSettlementGeometry(), []);
  const cityGeometry = useMemo(() => createCityGeometry(), []);
  const robberGeometry = useMemo(() => createRobberGeometry(), []);

  const waterTex = useMemo(() => getWaterTexture(), []);
  const woodTex = useMemo(() => getWoodTableTexture(), []);

  useEffect(() => {
    return () => {
      settlementGeometry.dispose();
      cityGeometry.dispose();
      robberGeometry.dispose();
    };
  }, [settlementGeometry, cityGeometry, robberGeometry]);

  const playerColorMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of state.players) {
      map[p.id] = p.color;
    }
    return map;
  }, [state.players]);

  const validVertexSet = useMemo(() => new Set(validVertices), [validVertices]);
  const validEdgeSet = useMemo(() => new Set(validEdges), [validEdges]);

  const activeDiceSum = state.lastDice
    ? state.lastDice[0] + state.lastDice[1]
    : null;
  const seaRadius = state.mode === "quick" ? 3.6 : 5.4;
  const hexSize = state.board.hexSize;

  return (
    <>
      <color attach="background" args={["#1A100A"]} />
      <fog attach="fog" args={["#1A100A", 16, 28]} />

      <hemisphereLight args={["#FFEED8", "#4D321E", 0.92]} />
      <directionalLight
        position={[4.8, 8.6, 5.4]}
        intensity={1.95}
        color="#FFF3DB"
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={1}
        shadow-camera-far={26}
        shadow-camera-left={-8}
        shadow-camera-right={8}
        shadow-camera-top={8}
        shadow-camera-bottom={-8}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[-5, 4, -4]} intensity={0.45} color="#CBE5F5" />

      {/* Walnut wood table underneath */}
      <mesh position={[0, -0.35, 0]} receiveShadow>
        <boxGeometry args={[30, 0.3, 30]} />
        <meshStandardMaterial
          map={woodTex}
          color="#6E4A2F"
          roughness={0.78}
          metalness={0.04}
        />
      </mesh>

      {/* Carved wooden outer ocean harbor frame */}
      <mesh
        position={[0, -0.15, 0]}
        rotation={[0, Math.PI / 6, 0]}
        receiveShadow
        castShadow
      >
        <cylinderGeometry args={[seaRadius + 0.24, seaRadius + 0.34, 0.18, 6]} />
        <meshStandardMaterial color="#6D4728" roughness={0.68} />
      </mesh>

      {/* Coastal azure sea surface */}
      <mesh
        position={[0, -0.11, 0]}
        rotation={[0, Math.PI / 6, 0]}
        receiveShadow
      >
        <cylinderGeometry args={[seaRadius, seaRadius + 0.04, 0.14, 6]} />
        <meshStandardMaterial map={waterTex} roughness={0.42} metalness={0.05} />
      </mesh>

      {Object.values(state.board.hexes).map((hex) => {
        const hasRobber = state.board.robberHexId === hex.id;
        return (
          <HexTileMesh
            key={hex.id}
            hex={hex}
            hexSize={hexSize}
            hasRobber={hasRobber}
            isRobberTarget={interactionMode === "robber" && !hasRobber}
            isHotDice={activeDiceSum !== null && hex.numberToken === activeDiceSum}
            robberGeometry={robberGeometry}
            onHexClick={onHexClick}
          />
        );
      })}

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
          settlementGeometry={settlementGeometry}
          cityGeometry={cityGeometry}
          onVertexClick={onVertexClick}
        />
      ))}

      {state.board.ports.map((port) => (
        <PortMarker
          key={port.id}
          port={port}
          vertices={state.board.vertices}
          hexSize={hexSize}
        />
      ))}

      {/* Tabletop-proportioned 3D dice landing directly on board hexes */}
      <AnimatedDice3D dice={state.lastDice} rollSeq={rollSeq} mode={state.mode} />

      <CameraController
        mode={state.mode}
        cameraView={cameraView}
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
      camera={{ fov: 40, near: 0.1, far: 65, position: [0, 4.35, 4.95] }}
      gl={{
        antialias: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.06,
      }}
      className="h-full w-full"
    >
      <KatanSceneContent {...props} />
    </Canvas>
  );
}

export default Board3DScene;
