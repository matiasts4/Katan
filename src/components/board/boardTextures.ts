"use client";

import * as THREE from "three";
import { PortResource, Resource, TerrainType } from "@/game/types";
import type { DieFaceValue } from "./board3dGeometry";

const terrainTextureCache = new Map<TerrainType, THREE.CanvasTexture>();
const numberTextureCache = new Map<number, THREE.CanvasTexture>();
const portTextureCache = new Map<string, THREE.CanvasTexture>();
const dieTextureCache = new Map<string, THREE.CanvasTexture>();
let cachedWaterTexture: THREE.CanvasTexture | null = null;
let cachedWoodTexture: THREE.CanvasTexture | null = null;

function makeCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeat = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat > 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
  }
  tex.needsUpdate = true;
  return tex;
}

function seededRand(seedInit: number): () => number {
  let s = seedInit >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Generates and caches a painterly 512x512 tabletop texture per Katan terrain type.
 */
export function getTerrainTexture(
  terrain: TerrainType
): THREE.CanvasTexture | null {
  const existing = terrainTextureCache.get(terrain);
  if (existing) return existing;

  const canvas = makeCanvas(512, 512);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const rand = seededRand(
    terrain.split("").reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 17)
  );

  if (terrain === "wheat") {
    const grad = ctx.createRadialGradient(256, 256, 30, 256, 256, 340);
    grad.addColorStop(0, "#F6CA4D");
    grad.addColorStop(0.65, "#D99A22");
    grad.addColorStop(1, "#A96E12");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    for (let i = -8; i < 20; i++) {
      ctx.strokeStyle =
        i % 2 === 0 ? "rgba(255,235,158,0.34)" : "rgba(133,82,12,0.22)";
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(0, i * 32);
      ctx.bezierCurveTo(170, i * 32 - 24, 340, i * 32 + 24, 512, i * 32);
      ctx.stroke();
    }
    for (let i = 0; i < 220; i++) {
      ctx.fillStyle =
        rand() > 0.5 ? "rgba(255,244,185,0.45)" : "rgba(148,93,14,0.28)";
      ctx.fillRect(rand() * 512, rand() * 512, 3, 11);
    }
  } else if (terrain === "wood") {
    const grad = ctx.createRadialGradient(256, 256, 30, 256, 256, 340);
    grad.addColorStop(0, "#377B3E");
    grad.addColorStop(0.7, "#245A2D");
    grad.addColorStop(1, "#173D1E");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = "#489AC0";
    ctx.lineWidth = 18;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(70, 480);
    ctx.bezierCurveTo(190, 340, 310, 210, 430, 30);
    ctx.stroke();

    for (let i = 0; i < 95; i++) {
      const x = rand() * 480 + 16;
      const y = rand() * 480 + 16;
      const r = 12 + rand() * 20;
      ctx.fillStyle =
        rand() > 0.45 ? "rgba(74,146,72,0.55)" : "rgba(21,62,28,0.5)";
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (terrain === "sheep") {
    const grad = ctx.createRadialGradient(256, 256, 30, 256, 256, 340);
    grad.addColorStop(0, "#9BD45B");
    grad.addColorStop(0.7, "#76B13E");
    grad.addColorStop(1, "#4F8327");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = "rgba(222,196,138,0.45)";
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.moveTo(40, 120);
    ctx.quadraticCurveTo(260, 250, 470, 390);
    ctx.stroke();

    for (let i = 0; i < 160; i++) {
      ctx.fillStyle =
        rand() > 0.5 ? "rgba(182,231,116,0.38)" : "rgba(63,115,30,0.28)";
      ctx.beginPath();
      ctx.ellipse(
        rand() * 512,
        rand() * 512,
        16 + rand() * 14,
        9 + rand() * 8,
        rand() * Math.PI,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  } else if (terrain === "brick") {
    const grad = ctx.createRadialGradient(256, 256, 30, 256, 256, 340);
    grad.addColorStop(0, "#CF6340");
    grad.addColorStop(0.65, "#A84528");
    grad.addColorStop(1, "#7B2C16");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 14; i++) {
      const y = 36 + i * 34;
      ctx.strokeStyle =
        i % 2 === 0 ? "rgba(241,158,116,0.3)" : "rgba(89,27,12,0.34)";
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(20, y);
      ctx.quadraticCurveTo(256, y + (i % 2 === 0 ? 18 : -18), 492, y);
      ctx.stroke();
    }
  } else if (terrain === "ore") {
    const grad = ctx.createRadialGradient(256, 256, 30, 256, 256, 340);
    grad.addColorStop(0, "#8B93A3");
    grad.addColorStop(0.6, "#606775");
    grad.addColorStop(1, "#3D424D");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 42; i++) {
      const x = rand() * 440 + 36;
      const y = rand() * 440 + 36;
      const s = 18 + rand() * 28;
      ctx.fillStyle =
        rand() > 0.65 ? "rgba(226,234,244,0.38)" : "rgba(42,46,54,0.45)";
      ctx.beginPath();
      ctx.moveTo(x, y - s);
      ctx.lineTo(x + s * 0.85, y + s * 0.7);
      ctx.lineTo(x - s * 0.85, y + s * 0.7);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    const grad = ctx.createRadialGradient(256, 256, 30, 256, 256, 340);
    grad.addColorStop(0, "#E9CD95");
    grad.addColorStop(0.7, "#CFA96B");
    grad.addColorStop(1, "#A88147");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 12; i++) {
      const y = i * 44;
      ctx.strokeStyle = "rgba(138,101,50,0.22)";
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(160, y + 26, 340, y - 22, 512, y + 10);
      ctx.stroke();
    }
  }

  const tex = finalizeTexture(canvas);
  terrainTextureCache.set(terrain, tex);
  return tex;
}

/**
 * Generates and caches a crisp wooden cream disc texture with bold number & probability pips.
 */
export function getNumberTokenTexture(num: number): THREE.CanvasTexture | null {
  const existing = numberTextureCache.get(num);
  if (existing) return existing;

  const canvas = makeCanvas(256, 256);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const isHot = num === 6 || num === 8;
  const pips = 6 - Math.abs(7 - num);

  const grad = ctx.createRadialGradient(112, 98, 20, 128, 128, 128);
  grad.addColorStop(0, "#FFF8E7");
  grad.addColorStop(0.75, "#F3DFB7");
  grad.addColorStop(1, "#DEC089");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = isHot ? "rgba(182,42,40,0.45)" : "rgba(116,84,48,0.35)";
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(128, 128, 114, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = isHot ? "#C42525" : "#24160E";
  ctx.font = "800 94px Georgia, 'Times New Roman', serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(num), 128, 116);

  const dotRadius = 5.5;
  const spacing = 17;
  const startX = 128 - ((pips - 1) * spacing) / 2;
  ctx.fillStyle = isHot ? "#C42525" : "#24160E";
  for (let i = 0; i < pips; i++) {
    ctx.beginPath();
    ctx.arc(startX + i * spacing, 178, dotRadius, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = finalizeTexture(canvas);
  numberTextureCache.set(num, tex);
  return tex;
}

const DIE_PIP_COORDS: Record<DieFaceValue, Array<[number, number]>> = {
  1: [[0, 0]],
  2: [
    [-1, -1],
    [1, 1],
  ],
  3: [
    [-1, -1],
    [0, 0],
    [1, 1],
  ],
  4: [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ],
  5: [
    [-1, -1],
    [1, -1],
    [0, 0],
    [-1, 1],
    [1, 1],
  ],
  6: [
    [-1, -1],
    [1, -1],
    [-1, 0],
    [1, 0],
    [-1, 1],
    [1, 1],
  ],
};

/**
 * Generates crisp wooden die face CanvasTextures with recessed classic pip layouts.
 */
export function getDieFaceTexture(
  face: DieFaceValue,
  variant: "ivory" | "amber"
): THREE.CanvasTexture | null {
  const key = `${variant}-${face}`;
  const existing = dieTextureCache.get(key);
  if (existing) return existing;

  const canvas = makeCanvas(256, 256);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(110, 96, 20, 128, 128, 180);
  if (variant === "ivory") {
    grad.addColorStop(0, "#FFFDF7");
    grad.addColorStop(0.72, "#F5E7C8");
    grad.addColorStop(1, "#DEC28F");
  } else {
    grad.addColorStop(0, "#FFE5A3");
    grad.addColorStop(0.72, "#E4A435");
    grad.addColorStop(1, "#BA7516");
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = variant === "ivory" ? "#B89763" : "#8A5410";
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 242, 242);

  const spread = 56;
  const pipRadius = face === 1 ? 26 : 19;
  const pipColor = face === 1 ? "#C42525" : "#21130B";

  for (const [gx, gy] of DIE_PIP_COORDS[face]) {
    const px = 128 + gx * spread;
    const py = 128 + gy * spread;
    ctx.fillStyle = "rgba(255,255,255,0.28)";
    ctx.beginPath();
    ctx.arc(px, py + 2, pipRadius + 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = pipColor;
    ctx.beginPath();
    ctx.arc(px, py, pipRadius, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = finalizeTexture(canvas);
  dieTextureCache.set(key, tex);
  return tex;
}

/**
 * Generates painted coastal azure water texture matching classic tabletop island borders.
 */
export function getWaterTexture(): THREE.CanvasTexture | null {
  if (cachedWaterTexture) return cachedWaterTexture;
  const canvas = makeCanvas(512, 512);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, "#24769C");
  grad.addColorStop(0.5, "#338FB8");
  grad.addColorStop(1, "#1D6082");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  const rand = seededRand(90210);
  for (let i = 0; i < 48; i++) {
    const x = rand() * 480;
    const y = rand() * 512;
    const w = 26 + rand() * 50;
    ctx.strokeStyle =
      rand() > 0.4 ? "rgba(176,227,247,0.24)" : "rgba(16,66,92,0.22)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + w / 2, y - 6, x + w, y);
    ctx.stroke();
  }

  cachedWaterTexture = finalizeTexture(canvas, 3);
  return cachedWaterTexture;
}

/**
 * Generates warm walnut tabletop wood-grain texture under the ocean frame.
 */
export function getWoodTableTexture(): THREE.CanvasTexture | null {
  if (cachedWoodTexture) return cachedWoodTexture;
  const canvas = makeCanvas(512, 512);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#3E2617";
  ctx.fillRect(0, 0, 512, 512);

  const rand = seededRand(4242);
  for (let y = 0; y < 512; y += 64) {
    ctx.fillStyle =
      y % 128 === 0 ? "rgba(255,212,163,0.04)" : "rgba(12,6,2,0.12)";
    ctx.fillRect(0, y, 512, 64);
    ctx.fillStyle = "rgba(12,6,2,0.35)";
    ctx.fillRect(0, y, 512, 2);
  }
  for (let i = 0; i < 160; i++) {
    const y = rand() * 512;
    ctx.strokeStyle =
      rand() > 0.5 ? "rgba(110,70,40,0.22)" : "rgba(22,12,6,0.22)";
    ctx.lineWidth = 1 + rand() * 2.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(
      170,
      y + (rand() - 0.5) * 14,
      340,
      y + (rand() - 0.5) * 14,
      512,
      y
    );
    ctx.stroke();
  }

  cachedWoodTexture = finalizeTexture(canvas, 2);
  return cachedWoodTexture;
}

const PORT_META: Record<Resource, { short: string; badge: string }> = {
  wood: { short: "MADERA", badge: "#246B3B" },
  brick: { short: "LADRILLO", badge: "#B84A29" },
  wheat: { short: "TRIGO", badge: "#C98C16" },
  sheep: { short: "OVEJA", badge: "#639E2E" },
  ore: { short: "MINERAL", badge: "#5E6775" },
};

/**
 * Generates crisp cream parchment plaque textures for coastal 3:1 and 2:1 ports.
 */
export function getPortSignTexture(
  resource: PortResource,
  ratio: 2 | 3
): THREE.CanvasTexture | null {
  const key = `${resource}:${ratio}`;
  const existing = portTextureCache.get(key);
  if (existing) return existing;

  const canvas = makeCanvas(256, 144);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#F8ECD0";
  ctx.fillRect(0, 0, 256, 144);

  ctx.strokeStyle = "#7D5631";
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 246, 134);

  const subtitle =
    resource === "any" ? "CUALQUIER" : PORT_META[resource].short;
  const accent =
    resource === "any" ? "#1E5B85" : PORT_META[resource].badge;

  ctx.fillStyle = accent;
  ctx.fillRect(16, 16, 224, 24);
  ctx.fillStyle = "#FFF8E9";
  ctx.font = "700 18px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(subtitle, 128, 29);

  ctx.fillStyle = "#23150D";
  ctx.font = "800 56px Georgia, serif";
  ctx.fillText(`${ratio}:1`, 128, 92);

  const tex = finalizeTexture(canvas);
  portTextureCache.set(key, tex);
  return tex;
}
