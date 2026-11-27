"use client";

import React, { useId } from "react";
import {
  AvatarAppearance,
  BACKDROPS,
  HAIR_COLORS,
  OUTFITS,
  SKIN_TONES,
} from "@/lib/avatars";
import { cn } from "@/lib/utils";

export type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl";

interface AvatarPortraitProps {
  appearance: AvatarAppearance;
  size?: AvatarSize;
  ringColor?: string;
  active?: boolean;
  title?: string;
  className?: string;
}

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: "h-6 w-6",
  sm: "h-9 w-9",
  md: "h-12 w-12",
  lg: "h-16 w-16",
  xl: "h-28 w-28",
};

/**
 * Painterly layered SVG portrait inside an ornate Hearthsea-style circular medallion.
 */
export function AvatarPortrait({
  appearance,
  size = "md",
  ringColor,
  active = false,
  title,
  className,
}: AvatarPortraitProps) {
  const uid = useId().replace(/:/g, "");
  const skin = SKIN_TONES[appearance.skinTone] ?? SKIN_TONES.peach;
  const hair = HAIR_COLORS[appearance.hairColor] ?? HAIR_COLORS.chestnut;
  const outfit = OUTFITS[appearance.outfit] ?? OUTFITS.navigator;
  const backdrop = BACKDROPS[appearance.backdrop] ?? BACKDROPS.ocean;

  const bgGradId = `bg-${uid}`;
  const skinGradId = `sk-${uid}`;
  const goldGradId = `gd-${uid}`;
  const clipId = `cp-${uid}`;

  return (
    <div
      title={title}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-full p-[2px] transition-all",
        SIZE_CLASSES[size],
        active
          ? "shadow-[0_0_16px_rgba(245,193,86,0.6)] ring-2 ring-[#FCD34D]"
          : "shadow-[0_4px_10px_rgba(8,4,1,0.45)]",
        className
      )}
      style={{
        background: ringColor
          ? `linear-gradient(145deg, #F5CF87 0%, ${ringColor} 65%, #7D4F18 100%)`
          : "linear-gradient(145deg, #F5CF87 0%, #C98B2B 60%, #6A4114 100%)",
      }}
    >
      <div className="relative h-full w-full overflow-hidden rounded-full border border-[#2B190E]/75 bg-[#1B110B]">
        <svg
          viewBox="0 0 120 120"
          className="h-full w-full"
          role="img"
          aria-label={title ?? "Retrato de personaje"}
        >
          <defs>
            <radialGradient id={bgGradId} cx="42%" cy="32%" r="72%">
              <stop offset="0%" stopColor={backdrop.inner} />
              <stop offset="100%" stopColor={backdrop.outer} />
            </radialGradient>
            <radialGradient id={skinGradId} cx="42%" cy="34%" r="68%">
              <stop offset="0%" stopColor={skin.highlight} />
              <stop offset="68%" stopColor={skin.base} />
              <stop offset="100%" stopColor={skin.shadow} />
            </radialGradient>
            <linearGradient id={goldGradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FFF0B8" />
              <stop offset="50%" stopColor="#DDA842" />
              <stop offset="100%" stopColor="#8C5814" />
            </linearGradient>
            <clipPath id={clipId}>
              <circle cx="60" cy="60" r="59" />
            </clipPath>
          </defs>

          <g clipPath={`url(#${clipId})`}>
            {/* 1. Heraldic Backdrop & Compass Halo */}
            <rect width="120" height="120" fill={`url(#${bgGradId})`} />
            <circle
              cx="60"
              cy="60"
              r="49"
              fill="none"
              stroke={backdrop.accent}
              strokeOpacity="0.22"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />
            <path
              d="M60 12 L63 22 L60 19 L57 22 Z M108 60 L98 63 L101 60 L98 57 Z M12 60 L22 57 L19 60 L22 63 Z"
              fill={backdrop.accent}
              fillOpacity="0.22"
            />

            {/* 2. Back Hair Layers */}
            {appearance.hairStyle === "wavy" && (
              <path
                d="M27 56 C24 30, 42 18, 60 18 C78 18, 96 30, 93 56 C96 74, 92 92, 84 98 L36 98 C28 92, 24 74, 27 56 Z"
                fill={hair.shadow}
              />
            )}
            {appearance.hairStyle === "bob" && (
              <path
                d="M28 52 C27 26, 44 18, 60 18 C76 18, 93 26, 92 52 C92 70, 90 83, 82 86 L38 86 C30 83, 28 70, 28 52 Z"
                fill={hair.shadow}
              />
            )}
            {appearance.hairStyle === "braids" && (
              <g fill={hair.shadow} stroke={hair.main} strokeWidth="1.2">
                <rect x="29" y="54" width="11" height="44" rx="5.5" />
                <rect x="80" y="54" width="11" height="44" rx="5.5" />
                <circle cx="34.5" cy="91" r="2.6" fill="#E5B454" />
                <circle cx="85.5" cy="91" r="2.6" fill="#E5B454" />
              </g>
            )}

            {/* 3. Shoulders & Detailed Outfit */}
            <path
              d="M16 122 C18 93, 35 84, 60 84 C85 84, 102 93, 104 122 Z"
              fill={outfit.secondary}
            />
            <path
              d="M24 122 C26 96, 40 87, 60 87 C80 87, 94 96, 96 122 Z"
              fill={outfit.primary}
            />
            {/* Outfit lapel / cloak trim */}
            <path
              d="M41 88 L60 112 L79 88 L73 122 L47 122 Z"
              fill={outfit.secondary}
              opacity="0.88"
            />
            <path
              d="M41 88 L56 105 M79 88 L64 105"
              stroke={outfit.trim}
              strokeWidth="3"
              strokeLinecap="round"
              fill="none"
            />
            <circle cx="60" cy="108" r="4.2" fill={`url(#${goldGradId})`} />

            {appearance.accessory === "scarf" && (
              <g>
                <path
                  d="M36 88 Q60 100 84 88 L88 99 Q60 110 32 99 Z"
                  fill="#C84B31"
                  stroke="#7D2415"
                  strokeWidth="1.4"
                />
                <path
                  d="M66 96 L79 120 L65 120 L57 98 Z"
                  fill="#B23A22"
                />
              </g>
            )}

            {/* 4. Neck & Sculpted Face */}
            <rect
              x="51"
              y="72"
              width="18"
              height="18"
              rx="6"
              fill={skin.shadow}
            />
            <circle cx="33" cy="60" r="6" fill={skin.shadow} />
            <circle cx="87" cy="60" r="6" fill={skin.shadow} />
            <path
              d="M34 55 C34 36, 45 27, 60 27 C75 27, 86 36, 86 55 C86 73, 75 84, 60 84 C45 84, 34 73, 34 55 Z"
              fill={`url(#${skinGradId})`}
            />
            {/* Subtle cheek warmth */}
            <ellipse
              cx="44"
              cy="65"
              rx="5.5"
              ry="3"
              fill="#E56B6F"
              fillOpacity="0.18"
            />
            <ellipse
              cx="76"
              cy="65"
              rx="5.5"
              ry="3"
              fill="#E56B6F"
              fillOpacity="0.18"
            />

            {/* 5. Eyes, Brows & Expression */}
            {appearance.expression === "fierce" ? (
              <>
                <path
                  d="M41 49 L53 52"
                  stroke={hair.shadow}
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
                <path
                  d="M79 49 L67 52"
                  stroke={hair.shadow}
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
              </>
            ) : appearance.expression === "warm" ? (
              <>
                <path
                  d="M41 50 Q47 46 53 49"
                  stroke={hair.shadow}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  fill="none"
                />
                <path
                  d="M67 49 Q73 46 79 50"
                  stroke={hair.shadow}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  fill="none"
                />
              </>
            ) : (
              <>
                <path
                  d="M41 50 Q47 47 53 50"
                  stroke={hair.shadow}
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  fill="none"
                />
                <path
                  d="M67 49 Q73 46 79 49"
                  stroke={hair.shadow}
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  fill="none"
                />
              </>
            )}

            {/* Eyes with iris + glint */}
            <ellipse cx="47.5" cy="57.5" rx="4.8" ry="4.4" fill="#FFFDF9" />
            <ellipse cx="72.5" cy="57.5" rx="4.8" ry="4.4" fill="#FFFDF9" />
            <circle cx="48" cy="57.8" r="2.9" fill="#23160E" />
            <circle cx="72" cy="57.8" r="2.9" fill="#23160E" />
            <circle cx="49" cy="56.5" r="1.1" fill="#FFFFFF" />
            <circle cx="73" cy="56.5" r="1.1" fill="#FFFFFF" />

            {/* Nose shadow */}
            <path
              d="M60 56 L58.5 64.5 Q60 66 62.5 64.5"
              stroke={skin.shadow}
              strokeWidth="1.9"
              strokeLinecap="round"
              fill="none"
            />

            {/* Mouth */}
            {appearance.expression === "warm" && (
              <path
                d="M52 71.5 Q60 78 68 71.5"
                stroke="#7A3628"
                strokeWidth="2.4"
                strokeLinecap="round"
                fill="none"
              />
            )}
            {appearance.expression === "confident" && (
              <path
                d="M53 72.5 Q61 76.5 68 70.5"
                stroke="#7A3628"
                strokeWidth="2.3"
                strokeLinecap="round"
                fill="none"
              />
            )}
            {appearance.expression === "fierce" && (
              <path
                d="M53 73 Q60 71 67 73"
                stroke="#6E2E22"
                strokeWidth="2.5"
                strokeLinecap="round"
                fill="none"
              />
            )}

            {/* 6. Front Hair Silhouette */}
            {appearance.hairStyle === "bald" && (
              <ellipse
                cx="51"
                cy="34"
                rx="9"
                ry="3.5"
                fill="#FFFFFF"
                fillOpacity="0.24"
                transform="rotate(-14 51 34)"
              />
            )}
            {appearance.hairStyle === "short" && (
              <path
                d="M32 52 C31 30, 44 20, 60 20 C76 20, 89 30, 88 52 C85 41, 77 35, 65 36 C56 37, 45 43, 35 45 Z"
                fill={hair.main}
              />
            )}
            {appearance.hairStyle === "wavy" && (
              <path
                d="M31 53 C31 28, 45 19, 60 19 C76 19, 89 29, 89 53 C83 39, 73 34, 62 38 C51 42, 41 37, 34 49 Z"
                fill={hair.main}
              />
            )}
            {appearance.hairStyle === "braids" && (
              <path
                d="M32 52 C32 29, 45 20, 60 20 C75 20, 88 29, 88 52 C80 39, 70 35, 60 39 C50 35, 40 39, 32 52 Z"
                fill={hair.main}
              />
            )}
            {appearance.hairStyle === "bob" && (
              <path
                d="M30 56 C30 27, 44 19, 60 19 C76 19, 90 27, 90 56 C86 43, 77 39, 64 38 L52 44 C42 42, 35 46, 30 56 Z"
                fill={hair.main}
              />
            )}
            {appearance.hairStyle === "mohawk" && (
              <path
                d="M47 40 C48 24, 52 10, 60 9 C68 10, 72 24, 73 40 C66 36, 54 36, 47 40 Z"
                fill={hair.main}
              />
            )}
            {appearance.hairStyle !== "bald" && (
              <path
                d="M46 29 Q60 23 73 29"
                stroke={hair.highlight}
                strokeWidth="2.5"
                strokeLinecap="round"
                fill="none"
                opacity="0.7"
              />
            )}

            {/* 7. Head Accessories */}
            {appearance.accessory === "goggles" && (
              <g>
                <rect x="33" y="34" width="54" height="5" rx="2" fill="#4E311D" />
                <circle
                  cx="48"
                  cy="36.5"
                  r="8.5"
                  fill="#7DD3FC"
                  stroke="#DDA842"
                  strokeWidth="2.6"
                />
                <circle
                  cx="72"
                  cy="36.5"
                  r="8.5"
                  fill="#7DD3FC"
                  stroke="#DDA842"
                  strokeWidth="2.6"
                />
                <circle cx="45.5" cy="34" r="2.3" fill="#FFFFFF" opacity="0.7" />
                <circle cx="69.5" cy="34" r="2.3" fill="#FFFFFF" opacity="0.7" />
              </g>
            )}

            {appearance.accessory === "crown" && (
              <g>
                <path
                  d="M39 32 L43 17 L52 25 L60 14 L68 25 L77 17 L81 32 Z"
                  fill={`url(#${goldGradId})`}
                  stroke="#70420E"
                  strokeWidth="1.4"
                  strokeLinejoin="round"
                />
                <circle cx="60" cy="24" r="2.6" fill="#C82828" />
                <circle cx="48" cy="26" r="1.9" fill="#1E56B0" />
                <circle cx="72" cy="26" r="1.9" fill="#1E56B0" />
              </g>
            )}

            {appearance.accessory === "tricorne" && (
              <g>
                <path
                  d="M22 36 C36 27, 46 11, 60 11 C74 11, 84 27, 98 36 C82 39, 38 39, 22 36 Z"
                  fill="#2C1B12"
                  stroke="#E0AC48"
                  strokeWidth="2"
                />
                <path
                  d="M27 35 Q60 28 93 35"
                  stroke="#C98A2B"
                  strokeWidth="2"
                  fill="none"
                />
                <circle cx="60" cy="24" r="3" fill="#E0AC48" />
              </g>
            )}

            {appearance.accessory === "laurel" && (
              <g fill="#E5B84B" stroke="#7A5212" strokeWidth="0.9">
                <ellipse
                  cx="36"
                  cy="41"
                  rx="4.8"
                  ry="2.5"
                  transform="rotate(-35 36 41)"
                />
                <ellipse
                  cx="42"
                  cy="31"
                  rx="4.8"
                  ry="2.5"
                  transform="rotate(-18 42 31)"
                />
                <ellipse
                  cx="84"
                  cy="41"
                  rx="4.8"
                  ry="2.5"
                  transform="rotate(35 84 41)"
                />
                <ellipse
                  cx="78"
                  cy="31"
                  rx="4.8"
                  ry="2.5"
                  transform="rotate(18 78 31)"
                />
              </g>
            )}
          </g>

          {/* Crisp inner bronze rim highlight */}
          <circle
            cx="60"
            cy="60"
            r="58.5"
            fill="none"
            stroke="#FFF3C8"
            strokeOpacity="0.45"
            strokeWidth="1.4"
          />
        </svg>
      </div>
    </div>
  );
}
