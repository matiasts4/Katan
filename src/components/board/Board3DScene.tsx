"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Billboard, OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { Edge, GameState, HexTile, Terrain, Vertex } from "@/game/types";
import {
  computePortTransform,
  computeRoadTransform,
  getTilePropPositions,
  toWorldXZ,
} from "./board3dGeometry";
import {
  getNumberTokenTexture,
  getPortSignTexture,
  getTerrainTexture,
  getWaterTexture,
  getWoodTableTexture,
} from "./boardTextures";

export type CameraPreset = "tabletop" | "top";

export interface Board3DSceneProps {
  state: GameState;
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
          ? [0, 9.6, 1.1]
          : [0, 6.7, 0.85]
        : isClassic
        ? [0, 6.1, 6.8]
        : [0, 4.15, 4.65];

    camera.position.set(pos[0], pos[1], pos[2]);
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0, 0.12);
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
      maxDistance={13.5}
      minPolarAngle={0.14}
      maxPolarAngle={Math.PI / 2.22}
    />
  );
}

function TerrainMiniatureProps({
  terrain,
  q,
  r,
}: {
  terrain: Terrain;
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
  isRobberTarget,
  isHotDice,
  robberGeometry,
  onHexClick,
}: {
  hex: HexTile;
  isRobberTarget: boolean;
  isHotDice: boolean;
  robberGeometry: THREE.LatheGeometry;
  onHexClick: (hexId: string) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [wx, wz] = toWorldXZ(hex.cx, hex.cy);

  const terrainTex = useMemo(() => getTerrainTexture(hex.terrain), [hex.terrain]);
  const numberTex = useMemo(
    () => (hex.numberToken !== null ? getNumberTokenTexture(hex.numberToken) : null),
    [hex.numberToken]
  );

  const robberPos: [number, number, number] =
    hex.numberToken !== null ? [0.28, 0.095, 0.22] : [0.02, 0.09, 0.02];

  return (
    <group position={[wx, 0, wz]}>
      {/* Cream outer cardboard border */}
      <mesh position={[0, -0.02, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[0.985, 1.0, 0.16, 6]} />
        <meshStandardMaterial
          color={isRobberTarget && hovered ? "#FCA5A5" : "#EBD6AC"}
          roughness={0.62}
        />
      </mesh>

      {/* Painted terrain hex cap */}
      <mesh
        position={[0, 0.015, 0]}
        receiveShadow
        onClick={(e) => {
          if (!isRobberTarget) return;
          e.stopPropagation();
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

      {/* Miniature low-poly landmarks around outer hex margin */}
      <TerrainMiniatureProps terrain={hex.terrain} q={hex.q} r={hex.r} />

      {/* Crimson ring when choosing robber destination */}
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

      {/* Extruded cream number token */}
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
              <ringGeometry args={[0.32, 0.38, 32]} />
              <meshBasicMaterial color="#F59E0B" transparent opacity={0.92} />
            </mesh>
          )}
        </group>
      )}

      {/* Turned wooden robber pawn */}
      {hex.hasRobber && (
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

function VertexNode({
  vertex,
  ownerColor,
  isValidBuild,
  interactionMode,
  settlementGeometry,
  cityGeometry,
  onVertexClick,
}: {
  vertex: Vertex;
  ownerColor: string | null;
  isValidBuild: boolean;
  interactionMode: Board3DSceneProps["interactionMode"];
  settlementGeometry: THREE.ExtrudeGeometry;
  cityGeometry: THREE.ExtrudeGeometry;
  onVertexClick: (vertexId: string) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [wx, wz] = toWorldXZ(vertex.x, vertex.y);

  const handleOver = (e: { stopPropagation: () => void }) => {
    if (!isValidBuild) return;
    e.stopPropagation();
    setHovered(true);
    setPointerCursor(true);
  };

  const handleOut = () => {
    if (hovered) setHovered(false);
    setPointerCursor(false);
  };

  return (
    <group position={[wx, 0, wz]}>
      {vertex.building === "settlement" && ownerColor && (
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

      {vertex.building === "city" && ownerColor && (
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

      {/* Interactive beacon + large invisible sphere hit target */}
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
            onPointerOver={handleOver}
            onPointerOut={handleOut}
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
  ownerColor,
  isValid,
  onEdgeClick,
}: {
  edge: Edge;
  ownerColor: string | null;
  isValid: boolean;
  onEdgeClick: (edgeId: string) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const tr = useMemo(() => computeRoadTransform(edge), [edge]);

  if (!ownerColor && !isValid) {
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

function PortMarker({ vertex }: { vertex: Vertex }) {
  const tr = useMemo(() => computePortTransform(vertex), [vertex]);
  const signTex = useMemo(
    () => (vertex.port ? getPortSignTexture(vertex.port) : null),
    [vertex.port]
  );

  if (!vertex.port || !signTex) return null;

  return (
    <group>
      {/* Wooden pier */}
      <mesh
        position={[tr.pierX, 0.01, tr.pierZ]}
        rotation={[0, tr.rotationY, 0]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[0.42, 0.045, 0.11]} />
        <meshStandardMaterial color="#8A5A32" roughness={0.75} />
      </mesh>
      {/* Upright parchment port sail/sign */}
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
  const seaRadius = state.mode === "quick" ? 3.55 : 5.35;

  return (
    <>
      <color attach="background" args={["#1A100A"]} />
      <fog attach="fog" args={["#1A100A", 14, 24]} />

      {/* Warm overhead tabletop studio lighting */}
      <hemisphereLight args={["#FFEED8", "#4D321E", 0.9]} />
      <directionalLight
        position={[4.5, 8.2, 5.2]}
        intensity={1.95}
        color="#FFF3DB"
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={1}
        shadow-camera-far={24}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[-5, 4, -4]} intensity={0.45} color="#CBE5F5" />

      {/* Walnut wood table underneath */}
      <mesh position={[0, -0.35, 0]} receiveShadow>
        <boxGeometry args={[28, 0.3, 28]} />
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

      {/* Hex tiles */}
      {state.hexes.map((hex) => (
        <HexTileMesh
          key={hex.id}
          hex={hex}
          isRobberTarget={interactionMode === "robber" && !hex.hasRobber}
          isHotDice={activeDiceSum !== null && hex.numberToken === activeDiceSum}
          robberGeometry={robberGeometry}
          onHexClick={onHexClick}
        />
      ))}

      {/* Roads */}
      {Object.values(state.edges).map((edge) => (
        <EdgeRoad
          key={edge.id}
          edge={edge}
          ownerColor={edge.ownerId ? playerColorMap[edge.ownerId] ?? null : null}
          isValid={interactionMode === "road" && validEdgeSet.has(edge.id)}
          onEdgeClick={onEdgeClick}
        />
      ))}

      {/* Settlements, Cities & placement beacons */}
      {Object.values(state.vertices).map((vertex) => (
        <VertexNode
          key={vertex.id}
          vertex={vertex}
          ownerColor={
            vertex.ownerId ? playerColorMap[vertex.ownerId] ?? null : null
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

      {/* Coastal port docks */}
      {Object.values(state.vertices)
        .filter((v) => v.port !== null)
        .map((vertex) => (
          <PortMarker key={`port3d-${vertex.id}`} vertex={vertex} />
        ))}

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
      camera={{ fov: 40, near: 0.1, far: 60, position: [0, 4.15, 4.65] }}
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
