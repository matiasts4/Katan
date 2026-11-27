"use client";

import React, { useMemo, useState } from "react";
import { ZoomIn, ZoomOut, RotateCcw } from "lucide-react";
import { GameState, Terrain } from "@/game/types";

interface HexBoardProps {
  state: GameState;
  interactionMode: "settlement" | "road" | "city" | "robber" | null;
  validVertices: string[];
  validEdges: string[];
  onVertexClick: (vertexId: string) => void;
  onEdgeClick: (edgeId: string) => void;
  onHexClick: (hexId: string) => void;
}

const HEX_RADIUS = 56;

const TERRAIN_STYLES: Record<
  Terrain,
  { fill: string; stroke: string; badge: string; label: string }
> = {
  wood: {
    fill: "#123524",
    stroke: "#22C55E",
    badge: "Madera",
    label: "Bosque",
  },
  brick: {
    fill: "#4A1D18",
    stroke: "#F97316",
    badge: "Ladrillo",
    label: "Arcilla",
  },
  wheat: {
    fill: "#4A3B10",
    stroke: "#EAB308",
    badge: "Trigo",
    label: "Campos",
  },
  sheep: {
    fill: "#1E3A2F",
    stroke: "#84CC16",
    badge: "Oveja",
    label: "Pradera",
  },
  ore: {
    fill: "#272C3D",
    stroke: "#94A3B8",
    badge: "Mineral",
    label: "Montaña",
  },
  desert: {
    fill: "#3B2F22",
    stroke: "#D97706",
    badge: "Desierto",
    label: "Desierto",
  },
};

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

function getPips(num: number | null): number {
  if (!num) return 0;
  return 6 - Math.abs(7 - num);
}

export function HexBoard({
  state,
  interactionMode,
  validVertices,
  validEdges,
  onVertexClick,
  onEdgeClick,
  onHexClick,
}: HexBoardProps) {
  const [zoom, setZoom] = useState<number>(1);

  const playerColorMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of state.players) {
      map[p.id] = p.color;
    }
    return map;
  }, [state.players]);

  const validVertexSet = useMemo(() => new Set(validVertices), [validVertices]);
  const validEdgeSet = useMemo(() => new Set(validEdges), [validEdges]);

  const baseSpan = state.mode === "quick" ? 210 : 300;
  const viewWidth = baseSpan * 2;
  const viewHeight = baseSpan * 1.9;
  const scaledW = viewWidth / zoom;
  const scaledH = viewHeight / zoom;
  const viewBox = `${(-scaledW / 2).toFixed(1)} ${(-scaledH / 2).toFixed(1)} ${scaledW.toFixed(1)} ${scaledH.toFixed(1)}`;

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-b from-[#08121E] to-[#0A0E17] p-3 shadow-2xl">
      <div className="mb-2 flex items-center justify-between px-1">
        <div className="text-xs font-medium text-slate-400">
          {interactionMode === "settlement" && (
            <span className="text-amber-300">
              Selecciona un vértice iluminado para construir tu poblado
            </span>
          )}
          {interactionMode === "road" && (
            <span className="text-sky-300">
              Selecciona una arista iluminada para construir tu camino
            </span>
          )}
          {interactionMode === "city" && (
            <span className="text-emerald-300">
              Selecciona uno de tus poblados para mejorarlo a ciudad
            </span>
          )}
          {interactionMode === "robber" && (
            <span className="text-rose-300">
              Salió 7: haz clic en un hexágono para mover al Ladrón
            </span>
          )}
          {!interactionMode && (
            <span>
              Tablero {state.mode === "quick" ? "Rápido (7 Hex)" : "Clásico (19 Hex)"}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-obsidian/80 p-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))}
            title="Alejar"
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="px-1.5 text-[11px] font-semibold text-slate-300">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
            title="Acercar"
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            title="Restablecer zoom"
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <svg
        viewBox={viewBox}
        className="h-[380px] w-full select-none sm:h-[470px]"
        role="img"
        aria-label="Tablero hexagonal de Katan"
      >
        {/* Hex Tiles */}
        {state.hexes.map((hex) => {
          const style = TERRAIN_STYLES[hex.terrain];
          const isHot = hex.numberToken === 6 || hex.numberToken === 8;
          const pips = getPips(hex.numberToken);
          const robberSelectable = interactionMode === "robber" && !hex.hasRobber;

          return (
            <g
              key={hex.id}
              onClick={() => robberSelectable && onHexClick(hex.id)}
              className={robberSelectable ? "cursor-pointer" : ""}
            >
              <polygon
                points={getHexPolygonPoints(hex.cx, hex.cy, HEX_RADIUS - 2)}
                fill={style.fill}
                stroke={robberSelectable ? "#FB7185" : style.stroke}
                strokeWidth={robberSelectable ? 2.5 : 1.5}
                strokeOpacity={robberSelectable ? 0.95 : 0.45}
              />

              <text
                x={hex.cx}
                y={hex.cy - 22}
                textAnchor="middle"
                fill="#CBD5E1"
                fontSize="8.5"
                fontWeight="600"
                letterSpacing="0.04em"
              >
                {style.badge.toUpperCase()}
              </text>

              {hex.numberToken !== null && (
                <g>
                  <circle
                    cx={hex.cx}
                    cy={hex.cy + 4}
                    r={16}
                    fill="#0F172A"
                    stroke={isHot ? "#F43F5E" : "#475569"}
                    strokeWidth={isHot ? 1.8 : 1.2}
                  />
                  <text
                    x={hex.cx}
                    y={hex.cy + 8}
                    textAnchor="middle"
                    fill={isHot ? "#FB7185" : "#F8FAFC"}
                    fontSize="13"
                    fontWeight="700"
                  >
                    {hex.numberToken}
                  </text>
                  <text
                    x={hex.cx}
                    y={hex.cy + 16.5}
                    textAnchor="middle"
                    fill={isHot ? "#FB7185" : "#94A3B8"}
                    fontSize="6"
                    letterSpacing="0.8"
                  >
                    {"•".repeat(pips)}
                  </text>
                </g>
              )}

              {hex.hasRobber && (
                <g transform={`translate(${hex.cx + 18}, ${hex.cy + 14})`}>
                  <circle r="9" fill="#1E293B" stroke="#F43F5E" strokeWidth="1.6" />
                  <circle cy="-2" r="3" fill="#FDA4AF" />
                  <path d="M -4 5 C -4 1, 4 1, 4 5 Z" fill="#FB7185" />
                </g>
              )}
            </g>
          );
        })}

        {/* Edges (Roads) */}
        {Object.values(state.edges).map((edge) => {
          const isValid = interactionMode === "road" && validEdgeSet.has(edge.id);
          const ownerColor = edge.ownerId ? playerColorMap[edge.ownerId] : null;

          return (
            <g
              key={edge.id}
              onClick={() => isValid && onEdgeClick(edge.id)}
              className={isValid ? "cursor-pointer" : ""}
            >
              {isValid && (
                <line
                  x1={edge.x1}
                  y1={edge.y1}
                  x2={edge.x2}
                  y2={edge.y2}
                  stroke="#38BDF8"
                  strokeWidth={11}
                  strokeLinecap="round"
                  strokeOpacity={0.25}
                />
              )}
              <line
                x1={edge.x1}
                y1={edge.y1}
                x2={edge.x2}
                y2={edge.y2}
                stroke={ownerColor || (isValid ? "#38BDF8" : "#334155")}
                strokeWidth={ownerColor ? 6.5 : isValid ? 4 : 1.8}
                strokeLinecap="round"
                strokeDasharray={!ownerColor && isValid ? "4 3" : undefined}
                strokeOpacity={ownerColor ? 0.95 : isValid ? 0.95 : 0.35}
              />
            </g>
          );
        })}

        {/* Coastal Ports */}
        {Object.values(state.vertices)
          .filter((v) => v.port !== null)
          .map((v) => (
            <g key={`port-${v.id}`} transform={`translate(${v.x}, ${v.y - 14})`}>
              <rect
                x="-14"
                y="-7"
                width="28"
                height="13"
                rx="4"
                fill="#0F172A"
                stroke="#38BDF8"
                strokeWidth="0.9"
                strokeOpacity="0.7"
              />
              <text
                y="2"
                textAnchor="middle"
                fill="#7DD3FC"
                fontSize="6.5"
                fontWeight="700"
              >
                {v.port === "3:1" ? "3:1" : `2:1`}
              </text>
            </g>
          ))}

        {/* Vertices (Settlements & Cities) */}
        {Object.values(state.vertices).map((vertex) => {
          const isValidBuild =
            (interactionMode === "settlement" || interactionMode === "city") &&
            validVertexSet.has(vertex.id);
          const ownerColor = vertex.ownerId ? playerColorMap[vertex.ownerId] : null;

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
                  r={12}
                  fill="#F59E0B"
                  fillOpacity={0.22}
                  stroke="#FBBF24"
                  strokeWidth={1.6}
                />
              )}

              {vertex.building === "settlement" && ownerColor && (
                <g transform={`translate(${vertex.x}, ${vertex.y})`}>
                  <polygon
                    points="0,-9 8,-2 8,7 -8,7 -8,-2"
                    fill={ownerColor}
                    stroke="#0A0E17"
                    strokeWidth="1.6"
                  />
                </g>
              )}

              {vertex.building === "city" && ownerColor && (
                <g transform={`translate(${vertex.x}, ${vertex.y})`}>
                  <polygon
                    points="-10,8 -10,-3 -3,-10 4,-3 10,-3 10,8"
                    fill={ownerColor}
                    stroke="#FFFFFF"
                    strokeWidth="1.6"
                  />
                  <circle cx="0" cy="2" r="2.2" fill="#0A0E17" />
                </g>
              )}

              {!vertex.building && (
                <circle
                  cx={vertex.x}
                  cy={vertex.y}
                  r={isValidBuild ? 6 : 3}
                  fill={isValidBuild ? "#FBBF24" : "#1E293B"}
                  stroke={isValidBuild ? "#0A0E17" : "#475569"}
                  strokeWidth={isValidBuild ? 1.5 : 0.9}
                />
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
