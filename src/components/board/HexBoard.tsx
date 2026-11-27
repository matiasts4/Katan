"use client";

import dynamic from "next/dynamic";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  Compass,
  Eye,
  Maximize2,
  Minimize2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { GameState, PIP_COUNT, TerrainType } from "@/game/types";
import { RESOURCE_SHORT_ES, TERRAIN_LABELS_ES } from "@/lib/gameLabels";
import { cn } from "@/lib/utils";
import type { CameraPreset } from "./Board3DScene";
import type { DieFaceValue } from "./board3dGeometry";

const Board3DSceneDynamic = dynamic(() => import("./Board3DScene"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#321E12] text-[#F5E1BE]">
      <Box className="h-8 w-8 animate-pulse text-[#E59D36]" />
      <span className="font-display text-sm font-bold">
        Preparando mesa 3D de Katan...
      </span>
    </div>
  ),
});

interface HexBoardProps {
  state: GameState;
  interactionMode: "settlement" | "road" | "city" | "robber" | null;
  validVertices: string[];
  validEdges: string[];
  fullViewport?: boolean;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  overlaySlot?: React.ReactNode;
  onVertexClick: (vertexId: string) => void;
  onEdgeClick: (edgeId: string) => void;
  onHexClick: (hexId: string) => void;
}

class WebGLErrorBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: React.ReactNode; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

const TERRAIN_STYLES_2D: Record<
  TerrainType,
  { fill: string; stroke: string }
> = {
  wood: { fill: "#286634", stroke: "#EBD6AC" },
  brick: { fill: "#AD472B", stroke: "#EBD6AC" },
  wheat: { fill: "#D99C24", stroke: "#EBD6AC" },
  sheep: { fill: "#7AB541", stroke: "#EBD6AC" },
  ore: { fill: "#697180", stroke: "#EBD6AC" },
  desert: { fill: "#D2AF72", stroke: "#EBD6AC" },
};

const PIP_GRID: Record<DieFaceValue, Array<[number, number]>> = {
  1: [[16, 16]],
  2: [
    [9, 9],
    [23, 23],
  ],
  3: [
    [9, 9],
    [16, 16],
    [23, 23],
  ],
  4: [
    [9, 9],
    [23, 9],
    [9, 23],
    [23, 23],
  ],
  5: [
    [9, 9],
    [23, 9],
    [16, 16],
    [9, 23],
    [23, 23],
  ],
  6: [
    [9, 8],
    [23, 8],
    [9, 16],
    [23, 16],
    [9, 24],
    [23, 24],
  ],
};

export function DieFaceMiniSvg({
  value,
  variant,
  size = 28,
}: {
  value: number;
  variant: "ivory" | "amber";
  size?: number;
}) {
  const safeVal = (
    value >= 1 && value <= 6 ? value : 1
  ) as DieFaceValue;
  const pips = PIP_GRID[safeVal];

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-label={`Dado ${safeVal}`}
      className="shrink-0 drop-shadow-sm"
    >
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="6"
        fill={variant === "ivory" ? "#FAF2E1" : "#F3B649"}
        stroke={variant === "ivory" ? "#C2A16D" : "#8A5410"}
        strokeWidth="2"
      />
      {pips.map(([cx, cy], idx) => (
        <circle
          key={idx}
          cx={cx}
          cy={cy}
          r={safeVal === 1 ? 3.5 : 2.5}
          fill={safeVal === 1 ? "#C42525" : "#24160E"}
        />
      ))}
    </svg>
  );
}

function getHexPolygonPoints(cx: number, cy: number, radius: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = ((60 * i - 30) * Math.PI) / 180;
    const x = cx + radius * Math.cos(angle);
    const y = cy + radius * Math.sin(angle);
    pts.push(`${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return pts.join(" ");
}

function HexBoard2DFallback({
  state,
  interactionMode,
  validVertexSet,
  validEdgeSet,
  playerColorMap,
  zoom,
  onVertexClick,
  onEdgeClick,
  onHexClick,
}: {
  state: GameState;
  interactionMode: HexBoardProps["interactionMode"];
  validVertexSet: Set<string>;
  validEdgeSet: Set<string>;
  playerColorMap: Record<string, string>;
  zoom: number;
  onVertexClick: (vertexId: string) => void;
  onEdgeClick: (edgeId: string) => void;
  onHexClick: (hexId: string) => void;
}) {
  const hexRadius = state.board.hexSize;
  const baseSpan = state.mode === "quick" ? 235 : 335;
  const viewWidth = baseSpan * 2.2;
  const viewHeight = baseSpan * 1.9;
  const scaledW = viewWidth / zoom;
  const scaledH = viewHeight / zoom;
  const viewBox = `${(-scaledW / 2).toFixed(1)} ${(-scaledH / 2).toFixed(
    1
  )} ${scaledW.toFixed(1)} ${scaledH.toFixed(1)}`;
  const activeDiceSum = state.lastDice
    ? state.lastDice[0] + state.lastDice[1]
    : null;

  return (
    <svg
      viewBox={viewBox}
      className="h-full w-full select-none bg-[radial-gradient(circle_at_center,#2B8FB3_0%,#1D627F_62%,#3B2213_100%)]"
      role="img"
      aria-label="Tablero hexagonal de Katan"
    >
      {Object.values(state.board.hexes).map((hex) => {
        const style = TERRAIN_STYLES_2D[hex.terrain];
        const isHot = hex.numberToken === 6 || hex.numberToken === 8;
        const isDiceMatch =
          activeDiceSum !== null && hex.numberToken === activeDiceSum;
        const pips = hex.numberToken ? PIP_COUNT[hex.numberToken] ?? 0 : 0;
        const hasRobber = state.board.robberHexId === hex.id;
        const robberSelectable = interactionMode === "robber" && !hasRobber;

        return (
          <g
            key={hex.id}
            onClick={() => robberSelectable && onHexClick(hex.id)}
            className={robberSelectable ? "cursor-pointer" : ""}
          >
            <polygon
              points={getHexPolygonPoints(hex.cx, hex.cy, hexRadius - 1)}
              fill={style.fill}
              stroke={robberSelectable ? "#EF4444" : style.stroke}
              strokeWidth={4.5}
              strokeLinejoin="round"
            />

            <text
              x={hex.cx}
              y={hex.cy - 25}
              textAnchor="middle"
              fill="#FFF8EA"
              fontSize="8"
              fontWeight="700"
              letterSpacing="0.06em"
              className="pointer-events-none"
            >
              {TERRAIN_LABELS_ES[hex.terrain].toUpperCase()}
            </text>

            {hex.numberToken !== null && (
              <g className="pointer-events-none">
                {isDiceMatch && (
                  <circle
                    cx={hex.cx}
                    cy={hex.cy + 4}
                    r={20.5}
                    fill="none"
                    stroke="#FBBF24"
                    strokeWidth={2.8}
                  />
                )}
                <circle
                  cx={hex.cx}
                  cy={hex.cy + 4}
                  r={16.5}
                  fill="#F7E8C6"
                  stroke={isHot ? "#C42525" : "#CBB082"}
                  strokeWidth={isHot ? 1.8 : 1.2}
                />
                <text
                  x={hex.cx}
                  y={hex.cy + 8.5}
                  textAnchor="middle"
                  fill={isHot ? "#C42525" : "#24160E"}
                  fontSize="13.5"
                  fontWeight="800"
                  fontFamily="Georgia, serif"
                >
                  {hex.numberToken}
                </text>
                <text
                  x={hex.cx}
                  y={hex.cy + 16.8}
                  textAnchor="middle"
                  fill={isHot ? "#C42525" : "#3E2A1D"}
                  fontSize="6"
                  letterSpacing="0.8"
                >
                  {"•".repeat(pips)}
                </text>
              </g>
            )}

            {hasRobber && (
              <g
                transform={`translate(${hex.cx + 19}, ${hex.cy + 15})`}
                className="pointer-events-none"
              >
                <circle r="10" fill="#F3DFB7" stroke="#5A4A3A" strokeWidth="1.8" />
                <circle cy="-2.5" r="3.4" fill="#736353" />
                <path d="M -4.8 5.8 C -4.8 0.5, 4.8 0.5, 4.8 5.8 Z" fill="#736353" />
              </g>
            )}
          </g>
        );
      })}

      {Object.values(state.board.edges).map((edge) => {
        const vA = state.board.vertices[edge.vertexIds[0]];
        const vB = state.board.vertices[edge.vertexIds[1]];
        if (!vA || !vB) return null;
        const isValid = interactionMode === "road" && validEdgeSet.has(edge.id);
        const ownerColor = edge.roadOwnerId
          ? playerColorMap[edge.roadOwnerId]
          : null;

        return (
          <g
            key={edge.id}
            onClick={() => isValid && onEdgeClick(edge.id)}
            className={isValid ? "cursor-pointer" : ""}
          >
            {isValid && (
              <line
                x1={vA.x}
                y1={vA.y}
                x2={vB.x}
                y2={vB.y}
                stroke="#38BDF8"
                strokeWidth={13}
                strokeLinecap="round"
                strokeOpacity={0.28}
                className="pointer-events-none"
              />
            )}
            <line
              x1={vA.x}
              y1={vA.y}
              x2={vB.x}
              y2={vB.y}
              stroke={ownerColor || (isValid ? "#38BDF8" : "#6B5038")}
              strokeWidth={ownerColor ? 7.5 : isValid ? 5 : 1.5}
              strokeLinecap="round"
              strokeDasharray={!ownerColor && isValid ? "4 3" : undefined}
              strokeOpacity={ownerColor ? 1 : isValid ? 0.95 : 0.25}
            />
          </g>
        );
      })}

      {state.board.ports.map((port) => (
        <g
          key={port.id}
          transform={`translate(${port.x}, ${port.y})`}
          className="pointer-events-none"
        >
          <circle
            r="14"
            fill="#F8ECD0"
            stroke="#DDA842"
            strokeWidth="2.2"
          />
          <text
            y="3"
            textAnchor="middle"
            fill="#24160E"
            fontSize="7"
            fontWeight="800"
          >
            {port.ratio}:1
          </text>
          {port.resource !== "any" && (
            <text
              y="-5"
              textAnchor="middle"
              fill="#7A510A"
              fontSize="5"
              fontWeight="700"
            >
              {RESOURCE_SHORT_ES[port.resource].toUpperCase()}
            </text>
          )}
        </g>
      ))}

      {Object.values(state.board.vertices).map((vertex) => {
        const isValidBuild =
          (interactionMode === "settlement" || interactionMode === "city") &&
          validVertexSet.has(vertex.id);
        const ownerColor = vertex.building
          ? playerColorMap[vertex.building.playerId]
          : null;

        return (
          <g
            key={vertex.id}
            onClick={() => isValidBuild && onVertexClick(vertex.id)}
            className={isValidBuild ? "cursor-pointer" : ""}
          >
            {isValidBuild && (
              <circle
                cx={vertex.x}
                cy={vertex.y}
                r={12.5}
                fill="#F59E0B"
                fillOpacity={0.28}
                stroke="#F59E0B"
                strokeWidth={1.8}
                className="pointer-events-none"
              />
            )}

            {vertex.building?.type === "settlement" && ownerColor && (
              <g transform={`translate(${vertex.x}, ${vertex.y})`}>
                <polygon
                  points="0,-9.5 8.5,-2 8.5,7.5 -8.5,7.5 -8.5,-2"
                  fill={ownerColor}
                  stroke="#FAF2E1"
                  strokeWidth="1.6"
                />
              </g>
            )}

            {vertex.building?.type === "city" && ownerColor && (
              <g transform={`translate(${vertex.x}, ${vertex.y})`}>
                <polygon
                  points="-10.5,8.5 -10.5,-3 -3,-10.5 4,-3 10.5,-3 10.5,8.5"
                  fill={ownerColor}
                  stroke="#FAF2E1"
                  strokeWidth="1.6"
                />
                <circle cx="0" cy="2" r="2.2" fill="#FAF2E1" />
              </g>
            )}

            {!vertex.building && (
              <circle
                cx={vertex.x}
                cy={vertex.y}
                r={isValidBuild ? 6.8 : 3.2}
                fill={isValidBuild ? "#FBBF24" : "#FAF2E1"}
                stroke={isValidBuild ? "#24160E" : "#8D7051"}
                strokeWidth={isValidBuild ? 1.6 : 0.9}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function HexBoard({
  state,
  interactionMode,
  validVertices,
  validEdges,
  fullViewport = true,
  isExpanded = false,
  onToggleExpand,
  overlaySlot,
  onVertexClick,
  onEdgeClick,
  onHexClick,
}: HexBoardProps) {
  const [viewMode, setViewMode] = useState<"3d" | "2d">("3d");
  const [cameraView, setCameraView] = useState<CameraPreset>("tabletop");
  const [resetToken, setResetToken] = useState(0);
  const [zoom2D, setZoom2D] = useState(1);
  const [isDiceAnimating, setIsDiceAnimating] = useState(false);

  const prevRollSeqRef = useRef<number>(0);

  const playerColorMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of state.players) {
      map[p.id] = p.color;
    }
    return map;
  }, [state.players]);

  const validVertexSet = useMemo(() => new Set(validVertices), [validVertices]);
  const validEdgeSet = useMemo(() => new Set(validEdges), [validEdges]);

  const { rollSeq, loggedDice } = useMemo(() => {
    for (let i = state.moveLog.length - 1; i >= 0; i--) {
      const entry = state.moveLog[i];
      if (entry.type === "ROLL_DICE") {
        const raw = entry.payload?.dice;
        const dice =
          Array.isArray(raw) && raw.length === 2
            ? ([Number(raw[0]), Number(raw[1])] as [number, number])
            : null;
        return { rollSeq: entry.seq, loggedDice: dice };
      }
    }
    return { rollSeq: 0, loggedDice: null };
  }, [state.moveLog]);

  const displayDice = state.lastDice ?? loggedDice;

  useEffect(() => {
    if (rollSeq > 0 && rollSeq !== prevRollSeqRef.current) {
      prevRollSeqRef.current = rollSeq;
      setIsDiceAnimating(true);
      const timer = setTimeout(() => setIsDiceAnimating(false), 1250);
      return () => clearTimeout(timer);
    }
    prevRollSeqRef.current = rollSeq;
  }, [rollSeq]);

  const diceSum = state.lastDice
    ? state.lastDice[0] + state.lastDice[1]
    : null;

  const fallback2D = (
    <HexBoard2DFallback
      state={state}
      interactionMode={interactionMode}
      validVertexSet={validVertexSet}
      validEdgeSet={validEdgeSet}
      playerColorMap={playerColorMap}
      zoom={zoom2D}
      onVertexClick={onVertexClick}
      onEdgeClick={onEdgeClick}
      onHexClick={onHexClick}
    />
  );

  if (fullViewport) {
    return (
      <div
        data-testid="board-stage"
        className="relative h-screen w-screen overflow-hidden bg-[#321E12]"
      >
        {viewMode === "3d" ? (
          <WebGLErrorBoundary fallback={fallback2D}>
            <Board3DSceneDynamic
              state={state}
              displayDice={displayDice}
              rollSeq={rollSeq}
              interactionMode={interactionMode}
              validVertices={validVertices}
              validEdges={validEdges}
              cameraView={cameraView}
              resetToken={resetToken}
              onVertexClick={onVertexClick}
              onEdgeClick={onEdgeClick}
              onHexClick={onHexClick}
            />
          </WebGLErrorBoundary>
        ) : (
          fallback2D
        )}

        {/* Hearthsea-style Bottom-Left Floating Camera Controls Stack */}
        <div
          data-testid="camera-controls-pill"
          className="pointer-events-auto absolute bottom-3 left-3 z-20 flex flex-col items-center gap-1 rounded-2xl border border-[#8C683E]/85 bg-[#24160D]/90 p-1.5 shadow-[0_12px_28px_rgba(8,4,1,0.55)] backdrop-blur-sm"
        >
          {viewMode === "3d" ? (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="icon"
                    variant={cameraView === "tabletop" ? "gold" : "wood"}
                    aria-label="Mesa 3D"
                    onClick={() => setCameraView("tabletop")}
                    className="h-8 w-8 rounded-xl"
                  >
                    <Compass className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="right">Vista Mesa 3D</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="icon"
                    variant={cameraView === "top" ? "gold" : "wood"}
                    aria-label="Cenital"
                    onClick={() => setCameraView("top")}
                    className="h-8 w-8 rounded-xl"
                  >
                    <Eye className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="right">Vista Cenital</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="icon"
                    variant="wood"
                    aria-label="Centrar cámara"
                    onClick={() => setResetToken((t) => t + 1)}
                    className="h-8 w-8 rounded-xl"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="right">Restablecer cámara</TooltipContent>
              </Tooltip>
            </>
          ) : (
            <>
              <Button
                type="button"
                size="icon"
                variant="wood"
                title="Acercar"
                onClick={() =>
                  setZoom2D((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))
                }
                className="h-8 w-8 rounded-xl"
              >
                <ZoomIn className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="wood"
                title="Alejar"
                onClick={() =>
                  setZoom2D((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))
                }
                className="h-8 w-8 rounded-xl"
              >
                <ZoomOut className="h-4 w-4" />
              </Button>
            </>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                aria-label={viewMode === "3d" ? "Vista 2D" : "Vista 3D"}
                onClick={() => setViewMode((m) => (m === "3d" ? "2d" : "3d"))}
                className="mt-0.5 h-7 w-full px-1.5 text-[10px] font-extrabold"
              >
                {viewMode === "3d" ? "2D" : "3D"}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">
              Cambiar a {viewMode === "3d" ? "Vista 2D" : "Vista 3D"}
            </TooltipContent>
          </Tooltip>
        </div>

        {overlaySlot}
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border-2 border-[#6D4B32] bg-[#24160D] shadow-[0_18px_48px_rgba(10,5,2,0.55)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#4D3321] bg-[#2C1B10] px-3.5 py-2">
        <div className="flex items-center gap-2">
          <Badge variant="gold">
            {state.mode === "quick" ? "Rápido · 7 Hex" : "Clásico · 19 Hex"}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {viewMode === "3d" ? (
            <>
              <Button
                type="button"
                size="sm"
                variant={cameraView === "tabletop" ? "gold" : "wood"}
                onClick={() => setCameraView("tabletop")}
                className="h-7 px-2.5 text-[11px]"
              >
                <Compass className="h-3.5 w-3.5" />
                Mesa 3D
              </Button>
              <Button
                type="button"
                size="sm"
                variant={cameraView === "top" ? "gold" : "wood"}
                onClick={() => setCameraView("top")}
                className="h-7 px-2.5 text-[11px]"
              >
                <Eye className="h-3.5 w-3.5" />
                Cenital
              </Button>
              <Button
                type="button"
                size="icon"
                variant="wood"
                title="Restablecer cámara"
                onClick={() => setResetToken((t) => t + 1)}
                className="h-7 w-7"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            </>
          ) : (
            <div className="flex items-center gap-1 rounded-md border border-[#5B3D28] bg-[#1E130B] p-0.5">
              <Button
                type="button"
                size="icon"
                variant="wood"
                title="Alejar"
                onClick={() =>
                  setZoom2D((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))
                }
                className="h-6 w-6 border-0"
              >
                <ZoomOut className="h-3 w-3" />
              </Button>
              <span className="px-1 text-[11px] font-bold text-[#FAF2E1]">
                {Math.round(zoom2D * 100)}%
              </span>
              <Button
                type="button"
                size="icon"
                variant="wood"
                title="Acercar"
                onClick={() =>
                  setZoom2D((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))
                }
                className="h-6 w-6 border-0"
              >
                <ZoomIn className="h-3 w-3" />
              </Button>
            </div>
          )}

          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => setViewMode((m) => (m === "3d" ? "2d" : "3d"))}
            className="h-7 px-2.5 text-[11px]"
          >
            <Box className="h-3.5 w-3.5" />
            {viewMode === "3d" ? "Vista 2D" : "Vista 3D"}
          </Button>

          {onToggleExpand && (
            <Button
              type="button"
              size="sm"
              variant={isExpanded ? "gold" : "wood"}
              onClick={onToggleExpand}
              className="h-7 px-2.5 text-[11px]"
            >
              {isExpanded ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" />
                  Contraer
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" />
                  Expandir
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      <div
        data-testid="board-stage"
        className={cn(
          "relative w-full transition-[height] duration-300",
          isExpanded
            ? "h-[calc(100vh-180px)] min-h-[500px]"
            : "h-[calc(100vh-124px)] min-h-[520px]"
        )}
      >
        {viewMode === "3d" ? (
          <WebGLErrorBoundary fallback={fallback2D}>
            <Board3DSceneDynamic
              state={state}
              displayDice={displayDice}
              rollSeq={rollSeq}
              interactionMode={interactionMode}
              validVertices={validVertices}
              validEdges={validEdges}
              cameraView={cameraView}
              resetToken={resetToken}
              onVertexClick={onVertexClick}
              onEdgeClick={onEdgeClick}
              onHexClick={onHexClick}
            />
          </WebGLErrorBoundary>
        ) : (
          fallback2D
        )}

        {state.lastDice && diceSum !== null && (
          <div
            data-testid="dice-hud-badge"
            className={cn(
              "pointer-events-none absolute bottom-3 left-3 z-10 flex items-center gap-2 rounded-xl border-2 border-[#D2B68A] bg-[#FAF2E1]/95 px-3 py-1.5 shadow-lg backdrop-blur-sm",
              isDiceAnimating && "animate-dice-roll-ui border-[#F59E0B]"
            )}
          >
            <DieFaceMiniSvg value={state.lastDice[0]} variant="ivory" />
            <DieFaceMiniSvg value={state.lastDice[1]} variant="amber" />
            <div className="pl-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#7A5D44]">
                {isDiceAnimating ? "Rodando..." : "Resultado"}
              </div>
              <div
                className={cn(
                  "font-display text-lg font-extrabold leading-none",
                  diceSum === 7 ? "text-[#C42525]" : "text-[#23150D]"
                )}
              >
                {diceSum}
              </div>
            </div>
          </div>
        )}

        {overlaySlot}
      </div>
    </div>
  );
}
