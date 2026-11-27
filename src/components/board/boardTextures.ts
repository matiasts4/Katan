"use client";

import * as THREE from "three";
import { PortResource, Resource, TerrainType } from "@/game/types";
import type { DieFaceValue } from "./board3dGeometry";

const terrainTextureCache = new Map<TerrainType, THREE.CanvasTexture>();
const numberTextureCache = new Map<number, THREE.CanvasTexture>();
const portTextureCache = new Map<string, THREE.CanvasTexture>();
const dieTextureCache = new Map<string, THREE.CanvasTexture>();
const harvestBadgeCache = new Map<string, THREE.CanvasTexture>();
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
    grad.addColorStop(0, "#F9D058");
    grad.addColorStop(0.65, "#DE9F24");
    grad.addColorStop(1, "#AE7214");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    for (let i = -8; i < 20; i++) {
      ctx.strokeStyle =
        i % 2 === 0 ? "rgba(255,239,170,0.38)" : "rgba(133,82,12,0.24)";
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(0, i * 32);
      ctx.bezierCurveTo(170, i * 32 - 24, 340, i * 32 + 24, 512, i * 32);
      ctx.stroke();
    }
    for (let i = 0; i < 240; i++) {
      ctx.fillStyle =
        rand() > 0.5 ? "rgba(255,246,195,0.48)" : "rgba(148,93,14,0.3)";
      ctx.fillRect(rand() * 512, rand() * 512, 3, 11);
    }
  } else if (terrain === "wood") {
    const grad = ctx.createRadialGradient(256, 256, 30, 256, 256, 340);
    grad.addColorStop(0, "#388140");
    grad.addColorStop(0.7, "#245C2E");
    grad.addColorStop(1, "#163F1E");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = "#48A5CA";
    ctx.lineWidth = 18;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(70, 480);
    ctx.bezierCurveTo(190, 340, 310, 210, 430, 30);
    ctx.stroke();

    for (let i = 0; i < 105; i++) {
      const x = rand() * 480 + 16;
      const y = rand() * 480 + 16;
      const r = 12 + rand() * 20;
      ctx.fillStyle =
        rand() > 0.45 ? "rgba(78,154,75,0.58)" : "rgba(20,62,27,0.52)";
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (terrain === "sheep") {
    const grad = ctx.createRadialGradient(256, 256, 30, 256, 256, 340);
    grad.addColorStop(0, "#9FD95E");
    grad.addColorStop(0.7, "#78B53E");
    grad.addColorStop(1, "#508628");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = "rgba(226,200,142,0.48)";
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.moveTo(40, 120);
    ctx.quadraticCurveTo(260, 250, 470, 390);
    ctx.stroke();

    for (let i = 0; i < 170; i++) {
      ctx.fillStyle =
        rand() > 0.5 ? "rgba(186,236,120,0.4)" : "rgba(63,115,30,0.3)";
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
    grad.addColorStop(0, "#D66844");
    grad.addColorStop(0.65, "#AD4728");
    grad.addColorStop(1, "#7F2E18");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 14; i++) {
      const y = 36 + i * 34;
      ctx.strokeStyle =
        i % 2 === 0 ? "rgba(244,166,124,0.34)" : "rgba(89,27,12,0.34)";
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(20, y);
      ctx.quadraticCurveTo(256, y + (i % 2 === 0 ? 18 : -18), 492, y);
      ctx.stroke();
    }
  } else if (terrain === "ore") {
    const grad = ctx.createRadialGradient(256, 256, 30, 256, 256, 340);
    grad.addColorStop(0, "#949CAD");
    grad.addColorStop(0.6, "#666E7E");
    grad.addColorStop(1, "#414754");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 46; i++) {
      const x = rand() * 440 + 36;
      const y = rand() * 440 + 36;
      const s = 18 + rand() * 28;
      ctx.fillStyle =
        rand() > 0.62 ? "rgba(232,240,250,0.42)" : "rgba(40,44,52,0.46)";
      ctx.beginPath();
      ctx.moveTo(x, y - s);
      ctx.lineTo(x + s * 0.85, y + s * 0.7);
      ctx.lineTo(x - s * 0.85, y + s * 0.7);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    const grad = ctx.createRadialGradient(256, 256, 30, 256, 256, 340);
    grad.addColorStop(0, "#ECD29D");
    grad.addColorStop(0.7, "#D4AF72");
    grad.addColorStop(1, "#AD864B");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 12; i++) {
      const y = i * 44;
      ctx.strokeStyle = "rgba(138,101,50,0.24)";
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
  grad.addColorStop(0, "#FFF9EB");
  grad.addColorStop(0.75, "#F5E3BE");
  grad.addColorStop(1, "#DFC28C");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = isHot ? "rgba(182,42,40,0.52)" : "rgba(116,84,48,0.4)";
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(128, 128, 114, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = isHot ? "rgba(218,162,72,0.48)" : "rgba(185,146,82,0.42)";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(128, 128, 102, 0, Math.PI * 2);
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
 * Generates artisan wooden die face CanvasTextures with carved inner bevels and concave pips.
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
    grad.addColorStop(0, "#FFFDF8");
    grad.addColorStop(0.7, "#F5E7C8");
    grad.addColorStop(1, "#D8BA84");
  } else {
    grad.addColorStop(0, "#FFE8AF");
    grad.addColorStop(0.7, "#E3A336");
    grad.addColorStop(1, "#B36F13");
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle vertical artisan woodgrain lines
  const grainRand = seededRand(variant === "ivory" ? 701 : 709);
  for (let i = 0; i < 26; i++) {
    const x = grainRand() * 256;
    ctx.strokeStyle =
      variant === "ivory" ? "rgba(155,120,74,0.065)" : "rgba(110,62,10,0.085)";
    ctx.lineWidth = 1 + grainRand() * 2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + 4, 85, x - 4, 170, x, 256);
    ctx.stroke();
  }

  // Outer carved bevel & rounded artisan frame
  ctx.strokeStyle = variant === "ivory" ? "#AE8A54" : "#7B4A0D";
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 242, 242);

  ctx.strokeStyle = "rgba(255,255,255,0.42)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(18, 18, 220, 220, 22);
  ctx.stroke();

  ctx.strokeStyle =
    variant === "ivory" ? "rgba(130,96,52,0.34)" : "rgba(92,48,6,0.36)";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(21, 21, 214, 214, 20);
  ctx.stroke();

  const spread = 56;
  const pipRadius = face === 1 ? 26 : 18.5;
  const pipColor = face === 1 ? "#BA2222" : "#21130B";

  for (const [gx, gy] of DIE_PIP_COORDS[face]) {
    const px = 128 + gx * spread;
    const py = 128 + gy * spread;
    // Lower rim highlight for concave carved impression
    ctx.fillStyle = "rgba(255,250,235,0.36)";
    ctx.beginPath();
    ctx.arc(px, py + 2.5, pipRadius + 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Recessed rim + main pip dot
    ctx.fillStyle = "rgba(12,6,2,0.38)";
    ctx.beginPath();
    ctx.arc(px, py - 1, pipRadius + 1, 0, Math.PI * 2);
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
 * Generates seamlessly tileable coastal turquoise water texture with periodic wave caustics.
 */
export function getWaterTexture(): THREE.CanvasTexture | null {
  if (cachedWaterTexture) return cachedWaterTexture;
  const canvas = makeCanvas(512, 512);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#2695BA";
  ctx.fillRect(0, 0, 512, 512);

  // Subtle tile-periodic caustic bands so UV offset scrolling is 100% seamless
  for (let row = 0; row < 16; row++) {
    const baseY = row * 32 + 16;
    ctx.strokeStyle =
      row % 2 === 0 ? "rgba(215,248,255,0.22)" : "rgba(14,82,112,0.22)";
    ctx.lineWidth = row % 2 === 0 ? 2.8 : 3.4;
    ctx.beginPath();
    for (let x = 0; x <= 512; x += 16) {
      const y =
        baseY +
        Math.sin((x / 512) * Math.PI * 4 + row * 1.1) * 5.5 +
        Math.cos((x / 512) * Math.PI * 8 - row * 0.7) * 2.2;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Wrap-around sunlit water flecks
  const rand = seededRand(90210);
  for (let i = 0; i < 42; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 2 + rand() * 3.5;
    ctx.fillStyle = "rgba(226,251,255,0.26)";
    for (const dx of [-512, 0, 512]) {
      for (const dy of [-512, 0, 512]) {
        const px = x + dx;
        const py = y + dy;
        if (px < -10 || px > 522 || py < -10 || py > 522) continue;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  cachedWaterTexture = finalizeTexture(canvas, 3);
  return cachedWaterTexture;
}

/**
 * Generates warmly lit walnut tabletop plank texture filling the edge-to-edge table surface.
 */
export function getWoodTableTexture(): THREE.CanvasTexture | null {
  if (cachedWoodTexture) return cachedWoodTexture;
  const canvas = makeCanvas(512, 512);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, "#6E4326");
  grad.addColorStop(0.5, "#59351C");
  grad.addColorStop(1, "#442613");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  const rand = seededRand(4242);
  for (let y = 0; y < 512; y += 64) {
    ctx.fillStyle =
      y % 128 === 0 ? "rgba(255,214,160,0.06)" : "rgba(24,11,4,0.12)";
    ctx.fillRect(0, y, 512, 64);
    ctx.fillStyle = "rgba(18,8,3,0.45)";
    ctx.fillRect(0, y, 512, 2.5);
  }
  for (let i = 0; i < 190; i++) {
    const y = rand() * 512;
    ctx.strokeStyle =
      rand() > 0.5 ? "rgba(155,101,60,0.26)" : "rgba(32,16,6,0.24)";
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

  cachedWoodTexture = finalizeTexture(canvas, 4);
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
 * Generates circular parchment-and-gold harbor medallions for coastal ports.
 */
export function getPortSignTexture(
  resource: PortResource,
  ratio: 2 | 3
): THREE.CanvasTexture | null {
  const key = `circle:${resource}:${ratio}`;
  const existing = portTextureCache.get(key);
  if (existing) return existing;

  const canvas = makeCanvas(256, 256);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, 256, 256);

  // Outer shadow + gold rim
  ctx.fillStyle = "#4A2E17";
  ctx.beginPath();
  ctx.arc(128, 128, 120, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#E0AC48";
  ctx.beginPath();
  ctx.arc(128, 128, 112, 0, Math.PI * 2);
  ctx.fill();

  // Parchment inner disc
  const grad = ctx.createRadialGradient(114, 102, 16, 128, 128, 104);
  grad.addColorStop(0, "#FFFDF5");
  grad.addColorStop(1, "#EFE0BC");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(128, 128, 100, 0, Math.PI * 2);
  ctx.fill();

  const subtitle =
    resource === "any" ? "CUALQUIER" : PORT_META[resource].short;
  const accent =
    resource === "any" ? "#1E5B85" : PORT_META[resource].badge;

  // Resource pill band
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(44, 62, 168, 34, 17);
  ctx.fill();

  ctx.fillStyle = "#FFF8E9";
  ctx.font = "800 20px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(subtitle, 128, 80);

  // Ratio numeral
  ctx.fillStyle = "#23150D";
  ctx.font = "800 72px Georgia, serif";
  ctx.fillText(`${ratio}:1`, 128, 152);

  const tex = finalizeTexture(canvas);
  portTextureCache.set(key, tex);
  return tex;
}

/**
 * Generates circular floating `×1` / `×2` harvest badges colored by earning player.
 */
export function getHarvestBadgeTexture(
  amount: number,
  color: string
): THREE.CanvasTexture | null {
  const key = `${amount}:${color}`;
  const existing = harvestBadgeCache.get(key);
  if (existing) return existing;

  const canvas = makeCanvas(128, 128);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, 128, 128);

  ctx.fillStyle = "#FFF8EA";
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(64, 64, 49, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "900 50px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`×${amount}`, 64, 66);

  const tex = finalizeTexture(canvas);
  harvestBadgeCache.set(key, tex);
  return tex;
}
