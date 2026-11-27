"use client";

import React, { useId } from "react";
import { DevCardType, Resource } from "@/game/types";

/**
 * Rich, painterly custom SVG scene illustrations for Katan resource cards.
 */
export function ResourceArtwork({
  resource,
  className = "h-full w-full",
}: {
  resource: Resource;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const gA = `ga-${uid}`;
  const gB = `gb-${uid}`;
  const gC = `gc-${uid}`;

  switch (resource) {
    case "ore":
      return (
        <svg viewBox="0 0 88 76" className={className} aria-hidden="true">
          <defs>
            <linearGradient id={gA} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#334155" />
              <stop offset="65%" stopColor="#1E293B" />
              <stop offset="100%" stopColor="#0F172A" />
            </linearGradient>
            <linearGradient id={gB} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#E0F2FE" />
              <stop offset="45%" stopColor="#7DD3FC" />
              <stop offset="100%" stopColor="#0284C7" />
            </linearGradient>
          </defs>
          <rect width="88" height="76" fill={`url(#${gA})`} />
          {/* Distant peaks silhouette */}
          <path d="M0 54 L20 26 L38 46 L58 18 L88 52 L88 76 L0 76 Z" fill="#1E293B" />
          {/* Left dark granite ridge */}
          <path d="M2 76 L26 24 L46 76 Z" fill="#475569" />
          <path d="M26 24 L46 76 L32 76 L24 44 Z" fill="#334155" />
          <path d="M26 24 L17 42 L26 39 L31 44 Z" fill="#CBD5E1" opacity="0.7" />
          {/* Main foreground crag */}
          <path d="M28 76 L54 14 L84 76 Z" fill="#64748B" />
          <path d="M54 14 L84 76 L58 76 L51 38 Z" fill="#334155" />
          <path d="M54 14 L44 33 L54 29 L61 36 Z" fill="#F1F5F9" />
          {/* Embedded shimmering mineral crystal veins */}
          <polygon
            points="44,50 51,38 59,49 52,61"
            fill={`url(#${gB})`}
            stroke="#BAE6FD"
            strokeWidth="1.2"
          />
          <polygon
            points="35,56 41,47 46,56 40,64"
            fill={`url(#${gB})`}
            stroke="#E0F2FE"
            strokeWidth="1"
          />
          <polygon
            points="58,57 65,45 71,56 64,65"
            fill={`url(#${gB})`}
            stroke="#BAE6FD"
            strokeWidth="1"
          />
          {/* Crystal metallic glints */}
          <path d="M51 40 L52.5 44 L56 45.5 L52.5 47 L51 51 L49.5 47 L46 45.5 L49.5 44 Z" fill="#FFFFFF" />
          <circle cx="38" cy="54" r="1.4" fill="#FFFFFF" />
          <circle cx="65" cy="52" r="1.2" fill="#E0F2FE" />
        </svg>
      );

    case "wood":
      return (
        <svg viewBox="0 0 88 76" className={className} aria-hidden="true">
          <defs>
            <linearGradient id={gA} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#2E7D4B" />
              <stop offset="65%" stopColor="#1B5230" />
              <stop offset="100%" stopColor="#10361F" />
            </linearGradient>
            <radialGradient id={gB} cx="45%" cy="45%" r="55%">
              <stop offset="0%" stopColor="#F5DBA8" />
              <stop offset="70%" stopColor="#D99B58" />
              <stop offset="100%" stopColor="#9A5F28" />
            </radialGradient>
          </defs>
          <rect width="88" height="76" fill={`url(#${gA})`} />
          {/* Background pine silhouettes */}
          <path d="M6 52 L17 18 L28 52 Z M10 38 L17 12 L24 38 Z" fill="#144526" />
          <path d="M58 54 L71 14 L84 54 Z M63 36 L71 9 L79 36 Z" fill="#144526" />
          <ellipse cx="44" cy="64" rx="34" ry="8" fill="#0B2415" opacity="0.55" />
          {/* Stacked timber logs */}
          {[
            { cx: 34, cy: 36, bodyEnd: 65 },
            { cx: 24, cy: 52, bodyEnd: 56 },
            { cx: 44, cy: 52, bodyEnd: 74 },
          ].map((log, i) => (
            <g key={i}>
              <path
                d={`M ${log.cx} ${log.cy - 9} L ${log.bodyEnd} ${log.cy - 13} A 9 9 0 0 1 ${log.bodyEnd} ${log.cy + 5} L ${log.cx} ${log.cy + 9} Z`}
                fill="#5A3318"
                stroke="#3A1F0D"
                strokeWidth="1.2"
              />
              <line
                x1={log.cx + 7}
                y1={log.cy - 4}
                x2={log.bodyEnd - 3}
                y2={log.cy - 8}
                stroke="#824F2A"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              <circle
                cx={log.cx}
                cy={log.cy}
                r="9"
                fill={`url(#${gB})`}
                stroke="#5A3318"
                strokeWidth="2"
              />
              <circle
                cx={log.cx}
                cy={log.cy}
                r="5.2"
                fill="none"
                stroke="#A86D35"
                strokeWidth="1"
              />
              <circle cx={log.cx} cy={log.cy} r="1.7" fill="#7D491F" />
            </g>
          ))}
          {/* Rope lash holding stack */}
          <path d="M40 24 Q49 44 48 63" stroke="#E8C98A" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        </svg>
      );

    case "brick":
      return (
        <svg viewBox="0 0 88 76" className={className} aria-hidden="true">
          <defs>
            <linearGradient id={gA} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#DF724A" />
              <stop offset="65%" stopColor="#A63F22" />
              <stop offset="100%" stopColor="#6D220F" />
            </linearGradient>
          </defs>
          <rect width="88" height="76" fill={`url(#${gA})`} />
          <ellipse cx="44" cy="64" rx="33" ry="7.5" fill="#421207" opacity="0.45" />
          {/* Isometric clay brick pyramid */}
          {[
            { x: 14, y: 46 },
            { x: 39, y: 46 },
            { x: 26, y: 31 },
            { x: 50, y: 31 },
            { x: 38, y: 17 },
          ].map((b, i) => (
            <g key={i}>
              {/* Top face */}
              <polygon
                points={`${b.x},${b.y} ${b.x + 11},${b.y - 6} ${b.x + 31},${b.y - 6} ${b.x + 21},${b.y}`}
                fill="#F29472"
                stroke="#7A2812"
                strokeWidth="1"
                strokeLinejoin="round"
              />
              {/* Front face */}
              <rect
                x={b.x}
                y={b.y}
                width="21"
                height="12"
                rx="1"
                fill="#C84E29"
                stroke="#7A2812"
                strokeWidth="1"
              />
              {/* Right shaded face */}
              <polygon
                points={`${b.x + 21},${b.y} ${b.x + 31},${b.y - 6} ${b.x + 31},${b.y + 6} ${b.x + 21},${b.y + 12}`}
                fill="#8B2D14"
                stroke="#5E1C0B"
                strokeWidth="1"
                strokeLinejoin="round"
              />
              {/* Highlight streak */}
              <line
                x1={b.x + 3}
                y1={b.y + 3.5}
                x2={b.x + 15}
                y2={b.y + 3.5}
                stroke="#F7B398"
                strokeWidth="1.2"
                strokeLinecap="round"
                opacity="0.7"
              />
            </g>
          ))}
        </svg>
      );

    case "wheat":
      return (
        <svg viewBox="0 0 88 76" className={className} aria-hidden="true">
          <defs>
            <linearGradient id={gA} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#F5C94C" />
              <stop offset="65%" stopColor="#D29218" />
              <stop offset="100%" stopColor="#945F09" />
            </linearGradient>
          </defs>
          <rect width="88" height="76" fill={`url(#${gA})`} />
          <ellipse cx="44" cy="64" rx="22" ry="6" fill="#633D05" opacity="0.4" />
          {/* Golden stalks fan */}
          <g stroke="#7C4D0B" strokeWidth="1.8" strokeLinecap="round" fill="none">
            <path d="M44 45 L30 64 M44 45 L44 65 M44 45 L58 64" />
            <path d="M44 45 Q31 28 24 14" />
            <path d="M44 45 L44 10" />
            <path d="M44 45 Q57 28 64 14" />
          </g>
          {/* Plump wheat grain heads */}
          {[
            { cx: 24, cy: 17, rot: -26 },
            { cx: 29, cy: 25, rot: -22 },
            { cx: 34, cy: 33, rot: -16 },
            { cx: 44, cy: 14, rot: 0 },
            { cx: 44, cy: 23, rot: 0 },
            { cx: 44, cy: 32, rot: 0 },
            { cx: 64, cy: 17, rot: 26 },
            { cx: 59, cy: 25, rot: 22 },
            { cx: 54, cy: 33, rot: 16 },
          ].map((k, idx) => (
            <g key={idx} transform={`translate(${k.cx}, ${k.cy}) rotate(${k.rot})`}>
              <ellipse cx="-3" cy="0" rx="3.4" ry="5.2" fill="#FEF08A" stroke="#9A640A" strokeWidth="0.9" />
              <ellipse cx="3" cy="0" rx="3.4" ry="5.2" fill="#FACC15" stroke="#9A640A" strokeWidth="0.9" />
            </g>
          ))}
          {/* Harvest crimson-gold tie ribbon */}
          <rect x="33" y="42" width="22" height="6" rx="2.5" fill="#B91C1C" stroke="#7F1D1D" strokeWidth="1" />
          <path d="M48 48 L56 57 L50 57 Z" fill="#991B1B" />
        </svg>
      );

    case "sheep":
      return (
        <svg viewBox="0 0 88 76" className={className} aria-hidden="true">
          <defs>
            <linearGradient id={gA} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#9EDB66" />
              <stop offset="55%" stopColor="#6EAD34" />
              <stop offset="100%" stopColor="#44751B" />
            </linearGradient>
          </defs>
          <rect width="88" height="76" fill={`url(#${gA})`} />
          {/* Rolling sunlit meadow hills */}
          <path d="M0 50 Q24 38 50 48 Q72 56 88 46 L88 76 L0 76 Z" fill="#528A23" />
          <ellipse cx="44" cy="61" rx="23" ry="6.5" fill="#2A4C0E" opacity="0.45" />
          {/* Legs */}
          <rect x="30" y="50" width="5" height="12" rx="2" fill="#2D231E" />
          <rect x="38" y="51" width="5" height="11" rx="2" fill="#2D231E" />
          <rect x="50" y="51" width="5" height="11" rx="2" fill="#2D231E" />
          <rect x="57" y="50" width="5" height="12" rx="2" fill="#2D231E" />
          {/* Fluffy layered ivory wool fleece */}
          <g fill="#FFFDF7" stroke="#D5C8AE" strokeWidth="1.2">
            <circle cx="32" cy="40" r="11" />
            <circle cx="44" cy="34" r="13" />
            <circle cx="56" cy="40" r="11" />
            <circle cx="38" cy="46" r="10.5" />
            <circle cx="50" cy="46" r="10.5" />
          </g>
          <circle cx="43" cy="39" r="12" fill="#FFFDF7" />
          {/* Dark face, floppy ears & cheerful eyes */}
          <ellipse cx="22" cy="41" rx="5.5" ry="3" fill="#2D231E" transform="rotate(-24 22 41)" />
          <ellipse cx="38" cy="41" rx="5.5" ry="3" fill="#2D231E" transform="rotate(24 38 41)" />
          <ellipse cx="30" cy="43" rx="8.5" ry="10.5" fill="#322620" />
          <circle cx="29" cy="34" r="4.5" fill="#FFFDF7" />
          <circle cx="26.5" cy="42" r="1.7" fill="#FFFDF7" />
          <circle cx="33" cy="42" r="1.7" fill="#FFFDF7" />
          <circle cx="26.8" cy="41.8" r="0.8" fill="#18120E" />
          <circle cx="33.3" cy="41.8" r="0.8" fill="#18120E" />
          <path d="M27.5 48 Q30 50.5 32.5 48" stroke="#E5B49A" strokeWidth="1.3" fill="none" strokeLinecap="round" />
        </svg>
      );
  }
}

/**
 * Crisp corner micro-icon matching each custom resource card illustration.
 */
export function ResourceMicroEmblem({
  resource,
  className = "h-3.5 w-3.5",
}: {
  resource: Resource;
  className?: string;
}) {
  switch (resource) {
    case "ore":
      return (
        <svg viewBox="0 0 20 20" className={className} aria-hidden="true">
          <polygon points="3,17 9,4 16,17" fill="currentColor" opacity="0.85" />
          <polygon points="9,12 13,6 17,12 13,17" fill="#7DD3FC" />
        </svg>
      );
    case "wood":
      return (
        <svg viewBox="0 0 20 20" className={className} aria-hidden="true">
          <rect x="5" y="4" width="12" height="12" rx="4" fill="#8C5327" />
          <circle cx="7" cy="10" r="5" fill="#F2D2A2" stroke="#5A3318" strokeWidth="1.5" />
        </svg>
      );
    case "brick":
      return (
        <svg viewBox="0 0 20 20" className={className} aria-hidden="true">
          <rect x="2" y="11" width="9" height="5.5" rx="1" fill="currentColor" />
          <rect x="9" y="11" width="9" height="5.5" rx="1" fill="currentColor" opacity="0.85" />
          <rect x="5.5" y="4.5" width="9" height="5.5" rx="1" fill="currentColor" />
        </svg>
      );
    case "wheat":
      return (
        <svg viewBox="0 0 20 20" className={className} aria-hidden="true">
          <path d="M10 18 V4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <ellipse cx="7.5" cy="7" rx="2.3" ry="3.2" fill="currentColor" />
          <ellipse cx="12.5" cy="7" rx="2.3" ry="3.2" fill="currentColor" />
          <ellipse cx="7.5" cy="12" rx="2.3" ry="3.2" fill="currentColor" />
          <ellipse cx="12.5" cy="12" rx="2.3" ry="3.2" fill="currentColor" />
        </svg>
      );
    case "sheep":
      return (
        <svg viewBox="0 0 20 20" className={className} aria-hidden="true">
          <circle cx="7" cy="10" r="4.5" fill="currentColor" />
          <circle cx="13" cy="10" r="4.5" fill="currentColor" />
          <circle cx="10" cy="7" r="4.5" fill="currentColor" />
          <circle cx="10" cy="12" r="3.5" fill="#322620" />
        </svg>
      );
  }
}

/**
 * Illustrated royal navy & gold emblem art for Development Cards held in hand.
 */
export function DevCardArtwork({
  type,
  className = "h-10 w-full",
}: {
  type: DevCardType;
  className?: string;
}) {
  switch (type) {
    case "knight":
      return (
        <svg viewBox="0 0 88 52" className={className} aria-hidden="true">
          <path d="M24 44 L62 10 M64 44 L26 10" stroke="#CBD5E1" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M30 40 C30 20, 38 11, 44 11 C50 11, 58 20, 58 40 L44 45 Z" fill="#94A3B8" stroke="#FCD34D" strokeWidth="1.8" />
          <rect x="35" y="25" width="18" height="4.5" rx="2" fill="#0F172A" />
          <path d="M44 11 V38" stroke="#E2E8F0" strokeWidth="1.4" />
        </svg>
      );
    case "road_building":
      return (
        <svg viewBox="0 0 88 52" className={className} aria-hidden="true">
          <path d="M12 45 Q30 30 44 26 Q62 21 76 9" stroke="#7DD3FC" strokeWidth="11" strokeLinecap="round" fill="none" opacity="0.35" />
          <path d="M12 45 Q30 30 44 26 Q62 21 76 9" stroke="#E5B85B" strokeWidth="6" strokeLinecap="round" fill="none" />
          <circle cx="44" cy="26" r="6" fill="#0284C7" stroke="#FAF2E1" strokeWidth="1.5" />
        </svg>
      );
    case "year_of_plenty":
      return (
        <svg viewBox="0 0 88 52" className={className} aria-hidden="true">
          <ellipse cx="44" cy="28" rx="22" ry="13" fill="#B45309" stroke="#FCD34D" strokeWidth="1.8" />
          <circle cx="35" cy="23" r="6" fill="#FACC15" />
          <circle cx="46" cy="20" r="6.5" fill="#22C55E" />
          <circle cx="55" cy="25" r="5.5" fill="#EF4444" />
          <circle cx="44" cy="31" r="5" fill="#7DD3FC" />
        </svg>
      );
    case "monopoly":
      return (
        <svg viewBox="0 0 88 52" className={className} aria-hidden="true">
          <path d="M44 10 V42 M26 18 H62 M34 42 H54" stroke="#FCD34D" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M26 18 L20 31 H32 Z M62 18 L56 31 H68 Z" fill="#F59E0B" opacity="0.85" />
          <circle cx="44" cy="11" r="3" fill="#FCA5A5" />
        </svg>
      );
    case "victory_point":
      return (
        <svg viewBox="0 0 88 52" className={className} aria-hidden="true">
          <path d="M24 38 L29 16 L39 27 L44 12 L49 27 L59 16 L64 38 Z" fill="#F59E0B" stroke="#FEF08A" strokeWidth="1.8" strokeLinejoin="round" />
          <rect x="24" y="38" width="40" height="5" rx="2" fill="#86EFAC" />
        </svg>
      );
  }
}
