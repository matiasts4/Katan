import React, { useId } from "react";

export interface KatanMarkProps {
  className?: string;
  showBackdrop?: boolean;
  showFrame?: boolean;
  showResourceRing?: boolean;
  showHexGrid?: boolean;
  showSolanaAccent?: boolean;
  mono?: boolean;
  title?: string;
}

export interface KatanWordmarkProps {
  className?: string;
  theme?: "dark" | "light";
  mono?: boolean;
  title?: string;
}

export interface KatanLogoProps extends KatanMarkProps {
  variant?: "lockup" | "mark" | "wordmark";
  theme?: "dark" | "light";
}

interface ResourceFacet {
  id: string;
  points: string;
  fill: string;
  highlight?: string;
  highlightColor?: string;
  highlightOpacity?: number;
}

const RESOURCE_FACETS: readonly ResourceFacet[] = [
  {
    id: "facet-wheat",
    points: "128,28 214.6,78 197.28,88 128,48",
    fill: "#D49B27",
    highlight: "131,31 211,77",
    highlightColor: "#FFF3D1",
    highlightOpacity: 0.28,
  },
  {
    id: "facet-ocean",
    points: "214.6,78 214.6,178 197.28,168 197.28,88",
    fill: "#2B84A8",
    highlight: "212,81 212,174",
    highlightColor: "#A6E4FA",
    highlightOpacity: 0.26,
  },
  {
    id: "facet-brick",
    points: "214.6,178 128,228 128,208 197.28,168",
    fill: "#B6492D",
    highlight: "196,169 129,207.5",
    highlightColor: "#F8C2AE",
    highlightOpacity: 0.18,
  },
  {
    id: "facet-wood",
    points: "128,228 41.4,178 58.72,168 128,208",
    fill: "#236B42",
    highlight: "60,169 127,207.5",
    highlightColor: "#9EE0B9",
    highlightOpacity: 0.18,
  },
  {
    id: "facet-sheep",
    points: "41.4,178 41.4,78 58.72,88 58.72,168",
    fill: "#6CA638",
    highlight: "44,82 44,174",
    highlightColor: "#DCF4BF",
    highlightOpacity: 0.24,
  },
  {
    id: "facet-ore",
    points: "41.4,78 128,28 128,48 58.72,88",
    fill: "#697180",
    highlight: "45,77 125,31",
    highlightColor: "#E2E8F0",
    highlightOpacity: 0.28,
  },
];

const HEX_LATTICE_POLYGONS: readonly string[] = [
  "146,128 137,143.59 119,143.59 110,128 119,112.41 137,112.41",
  "146,96.82 137,112.41 119,112.41 110,96.82 119,81.24 137,81.24",
  "173,112.41 164,128 146,128 137,112.41 146,96.82 164,96.82",
  "173,143.59 164,159.18 146,159.18 137,143.59 146,128 164,128",
  "146,159.18 137,174.76 119,174.76 110,159.18 119,143.59 137,143.59",
  "119,143.59 110,159.18 92,159.18 83,143.59 92,128 110,128",
  "119,112.41 110,128 92,128 83,112.41 92,96.82 110,96.82",
];

const MONOGRAM_K_PATHS = {
  pillar: "M 89 90 L 99 79 L 109 90 L 109 170 L 89 170 Z",
  pillarBevel: "M 99 79 L 109 90 L 109 170 L 99 170 Z",
  upperArm: "M 114 124 L 146 86 L 168 86 L 136 124 L 130 131 L 114 131 Z",
  lowerArm: "M 122.2 131 L 138 121.6 L 170 170 L 148 170 Z",
};

const SOLANA_TRIAD_PATHS = [
  "M 159 117 L 176 117 L 173 122 L 156 122 Z",
  "M 156 125.5 L 173 125.5 L 176 130.5 L 159 130.5 Z",
  "M 159 134 L 176 134 L 173 139 L 156 139 Z",
];

function useSafeSvgPrefix(): string {
  const rawId = useId();
  return `katan-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

function MarkDefs({ prefix }: { prefix: string }) {
  return (
    <defs>
      <radialGradient id={`${prefix}-backdrop`} cx="50%" cy="22%" r="78%">
        <stop offset="0%" stopColor="#362417" />
        <stop offset="60%" stopColor="#1E140E" />
        <stop offset="100%" stopColor="#140D08" />
      </radialGradient>

      <linearGradient id={`${prefix}-gold-bevel`} x1="15%" y1="10%" x2="85%" y2="90%">
        <stop offset="0%" stopColor="#F4C878" />
        <stop offset="50%" stopColor="#E59C35" />
        <stop offset="100%" stopColor="#B46910" />
      </linearGradient>

      <radialGradient id={`${prefix}-walnut-shield`} cx="46%" cy="32%" r="70%">
        <stop offset="0%" stopColor="#2C1C12" />
        <stop offset="68%" stopColor="#1A110B" />
        <stop offset="100%" stopColor="#120A06" />
      </radialGradient>

      <linearGradient id={`${prefix}-gold-light`} x1="10%" y1="0%" x2="90%" y2="100%">
        <stop offset="0%" stopColor="#FFF6DF" />
        <stop offset="48%" stopColor="#F4C878" />
        <stop offset="100%" stopColor="#D99124" />
      </linearGradient>

      <linearGradient id={`${prefix}-gold-warm`} x1="20%" y1="0%" x2="85%" y2="100%">
        <stop offset="0%" stopColor="#E59C35" />
        <stop offset="100%" stopColor="#C97A16" />
      </linearGradient>

      <linearGradient id={`${prefix}-solana-accent`} x1="0%" y1="100%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#47A9CF" />
        <stop offset="52%" stopColor="#7AD4D8" />
        <stop offset="100%" stopColor="#F4C878" />
      </linearGradient>

      <clipPath id={`${prefix}-shield-clip`}>
        <polygon points="128,56 190.35,92 190.35,164 128,200 65.65,164 65.65,92" />
      </clipPath>
    </defs>
  );
}

function MarkLayers({
  prefix,
  showBackdrop = false,
  showFrame = true,
  showResourceRing = true,
  showHexGrid = true,
  showSolanaAccent = true,
  mono = false,
}: Omit<KatanMarkProps, "className" | "title"> & { prefix: string }) {
  if (mono) {
    return (
      <g fill="currentColor">
        {showBackdrop && (
          <g data-layer="backdrop">
            <rect
              x="11"
              y="11"
              width="234"
              height="234"
              rx="49"
              fill="none"
              stroke="currentColor"
              strokeWidth={6}
            />
          </g>
        )}

        {showFrame && (
          <g data-layer="outer-frame">
            <path
              fillRule="evenodd"
              d="M 128 14 L 226.73 71 L 226.73 185 L 128 242 L 29.27 185 L 29.27 71 Z M 128 30 L 43.13 79 L 43.13 177 L 128 226 L 212.87 177 L 212.87 79 Z"
            />
          </g>
        )}

        <g data-layer="inner-shield">
          <path
            fillRule="evenodd"
            fillOpacity={0.72}
            d="M 128 44 L 200.75 86 L 200.75 170 L 128 212 L 55.25 170 L 55.25 86 Z M 128 49 L 59.58 88.5 L 59.58 167.5 L 128 207 L 196.42 167.5 L 196.42 88.5 Z"
          />
        </g>

        <g data-layer="monogram-k">
          <path d={MONOGRAM_K_PATHS.pillar} />
          <path d={MONOGRAM_K_PATHS.upperArm} />
          <path d={MONOGRAM_K_PATHS.lowerArm} />
        </g>

        {showSolanaAccent && (
          <g data-layer="solana-triad">
            {SOLANA_TRIAD_PATHS.map((d, index) => (
              <path key={index} d={d} />
            ))}
          </g>
        )}
      </g>
    );
  }

  return (
    <g>
      {showBackdrop && (
        <g data-layer="backdrop">
          <rect
            x="8"
            y="8"
            width="240"
            height="240"
            rx="52"
            fill={`url(#${prefix}-backdrop)`}
            stroke="#543824"
            strokeWidth={2}
          />
        </g>
      )}

      {showFrame && (
        <g data-layer="outer-frame">
          <polygon
            points="128,14 226.73,71 226.73,185 128,242 29.27,185 29.27,71"
            fill={`url(#${prefix}-gold-bevel)`}
            stroke="#FFF3D1"
            strokeOpacity={0.45}
            strokeWidth={1.5}
            strokeLinejoin="round"
          />
          <polyline
            points="29.27,185 29.27,71 128,14 226.73,71"
            fill="none"
            stroke="#FFF3D1"
            strokeOpacity={0.72}
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <polygon
            points="128,26 216.33,77 216.33,179 128,230 39.67,179 39.67,77"
            fill="#160E09"
          />
        </g>
      )}

      {showResourceRing && (
        <g data-layer="resource-ring">
          {RESOURCE_FACETS.map((facet) => (
            <g key={facet.id} data-facet={facet.id}>
              <polygon
                points={facet.points}
                fill={facet.fill}
                stroke="#160E09"
                strokeWidth={3}
                strokeLinejoin="miter"
              />
              {facet.highlight && (
                <polyline
                  points={facet.highlight}
                  fill="none"
                  stroke={facet.highlightColor}
                  strokeOpacity={facet.highlightOpacity}
                  strokeWidth={1.1}
                />
              )}
            </g>
          ))}
        </g>
      )}

      <g data-layer="inner-shield">
        <polygon
          points="128,50 195.55,89 195.55,167 128,206 60.45,167 60.45,89"
          fill={`url(#${prefix}-gold-bevel)`}
        />
        <polygon
          points="128,56 190.35,92 190.35,164 128,200 65.65,164 65.65,92"
          fill={`url(#${prefix}-walnut-shield)`}
          stroke="#FFF3D1"
          strokeOpacity={0.18}
          strokeWidth={1}
        />
      </g>

      {showHexGrid && (
        <g
          data-layer="hex-grid-hint"
          clipPath={`url(#${prefix}-shield-clip)`}
          fill="none"
          stroke="#E59C35"
          strokeOpacity={0.14}
          strokeWidth={1.2}
          strokeLinejoin="round"
        >
          {HEX_LATTICE_POLYGONS.map((points, index) => (
            <polygon key={index} points={points} />
          ))}
        </g>
      )}

      <g data-layer="monogram-k">
        <g>
          <path d={MONOGRAM_K_PATHS.pillar} fill={`url(#${prefix}-gold-light)`} />
          <path
            d={MONOGRAM_K_PATHS.pillarBevel}
            fill="#140D08"
            fillOpacity={0.12}
          />
        </g>
        <path d={MONOGRAM_K_PATHS.upperArm} fill={`url(#${prefix}-gold-light)`} />
        <path d={MONOGRAM_K_PATHS.lowerArm} fill={`url(#${prefix}-gold-warm)`} />
      </g>

      {showSolanaAccent && (
        <g data-layer="solana-triad" fill={`url(#${prefix}-solana-accent)`}>
          {SOLANA_TRIAD_PATHS.map((d, index) => (
            <path key={index} d={d} />
          ))}
        </g>
      )}
    </g>
  );
}

function WordmarkLetters({
  theme = "dark",
  mono = false,
}: Pick<KatanWordmarkProps, "theme" | "mono">) {
  const inkFill = mono
    ? "currentColor"
    : theme === "light"
      ? "#23150D"
      : "#FAF2E1";
  const accentFill = mono
    ? "currentColor"
    : theme === "light"
      ? "#C97A16"
      : "#E59C35";

  return (
    <g data-layer="wordmark">
      <g data-letter="K">
        <path d="M 18 24 L 24.5 18 L 31 24 L 31 88 L 18 88 Z" fill={inkFill} />
        <path d="M 35 53 L 60 20 L 75 20 L 47 56 L 35 56 Z" fill={inkFill} />
        <path d="M 41 54 L 51 50.8 L 76 88 L 60 88 Z" fill={accentFill} />
      </g>

      <g data-letter="A-1">
        <path
          d="M 90 88 L 115 20 L 129 20 L 154 88 L 140 88 L 122 36 L 104 88 Z"
          fill={inkFill}
        />
        <path d="M 110 64 L 134 64 L 137 74 L 107 74 Z" fill={accentFill} />
      </g>

      <g data-letter="T">
        <path
          d="M 164 20 H 222 V 32 H 199.5 V 88 H 186.5 V 32 H 164 Z"
          fill={inkFill}
        />
      </g>

      <g data-letter="A-2">
        <path
          d="M 232 88 L 257 20 L 271 20 L 296 88 L 282 88 L 264 36 L 246 88 Z"
          fill={inkFill}
        />
        <path d="M 252 64 L 276 64 L 279 74 L 249 74 Z" fill={accentFill} />
      </g>

      <g data-letter="N">
        <path
          d="M 314 20 H 327 L 363 67 V 20 H 376 V 88 H 363 L 327 41 V 88 H 314 Z"
          fill={inkFill}
        />
      </g>
    </g>
  );
}

/**
 * Standalone hexagonal Katan emblem mark with toggleable modular layers.
 */
export function KatanMark({
  className,
  showBackdrop = false,
  showFrame = true,
  showResourceRing = true,
  showHexGrid = true,
  showSolanaAccent = true,
  mono = false,
  title = "Katan",
}: KatanMarkProps) {
  const prefix = useSafeSvgPrefix();
  const titleId = `${prefix}-mark-title`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 256 256"
      role="img"
      aria-labelledby={titleId}
      className={className}
    >
      <title id={titleId}>{title}</title>
      {!mono && <MarkDefs prefix={prefix} />}
      <MarkLayers
        prefix={prefix}
        showBackdrop={showBackdrop}
        showFrame={showFrame}
        showResourceRing={showResourceRing}
        showHexGrid={showHexGrid}
        showSolanaAccent={showSolanaAccent}
        mono={mono}
      />
    </svg>
  );
}

/**
 * Pure vector Katan wordmark with theme and monochrome controls.
 */
export function KatanWordmark({
  className,
  theme = "dark",
  mono = false,
  title = "Katan",
}: KatanWordmarkProps) {
  const prefix = useSafeSvgPrefix();
  const titleId = `${prefix}-wordmark-title`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 394 108"
      role="img"
      aria-labelledby={titleId}
      className={className}
    >
      <title id={titleId}>{title}</title>
      <WordmarkLetters theme={theme} mono={mono} />
    </svg>
  );
}

/**
 * Composable Katan brand logo supporting lockup, mark, and wordmark variants.
 */
export function KatanLogo({
  variant = "lockup",
  theme = "dark",
  mono = false,
  showBackdrop = false,
  showFrame = true,
  showResourceRing = true,
  showHexGrid = true,
  showSolanaAccent = true,
  className,
  title = "Katan",
}: KatanLogoProps) {
  const prefix = useSafeSvgPrefix();

  if (variant === "mark") {
    return (
      <KatanMark
        className={className}
        showBackdrop={showBackdrop}
        showFrame={showFrame}
        showResourceRing={showResourceRing}
        showHexGrid={showHexGrid}
        showSolanaAccent={showSolanaAccent}
        mono={mono}
        title={title}
      />
    );
  }

  if (variant === "wordmark") {
    return (
      <KatanWordmark
        className={className}
        theme={theme}
        mono={mono}
        title={title}
      />
    );
  }

  const titleId = `${prefix}-lockup-title`;
  const dividerStroke = mono
    ? "currentColor"
    : theme === "light"
      ? "#C97A16"
      : "#E59C35";
  const taglineFill = mono
    ? "currentColor"
    : theme === "light"
      ? "#5D432E"
      : "#D8C3A0";
  const accentHexFill = mono
    ? "currentColor"
    : theme === "light"
      ? "#C97A16"
      : "#E59C35";
  const triadFill = mono
    ? "currentColor"
    : theme === "light"
      ? "#2B84A8"
      : `url(#${prefix}-solana-accent)`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 760 220"
      role="img"
      aria-labelledby={titleId}
      className={className}
    >
      <title id={titleId}>{title}</title>
      {!mono && <MarkDefs prefix={prefix} />}

      <g data-layer="mark" transform="translate(18, 10.16) scale(0.78)">
        <MarkLayers
          prefix={prefix}
          showBackdrop={showBackdrop}
          showFrame={showFrame}
          showResourceRing={showResourceRing}
          showHexGrid={showHexGrid}
          showSolanaAccent={showSolanaAccent}
          mono={mono}
        />
      </g>

      <g transform="translate(232, 24) scale(1.25)">
        <WordmarkLetters theme={theme} mono={mono} />
      </g>

      <g data-layer="tagline">
        <line
          x1={255}
          y1={150}
          x2={702}
          y2={150}
          stroke={dividerStroke}
          strokeOpacity={mono ? 0.35 : 0.42}
          strokeWidth={1.5}
        />
        <polygon
          points="262,168 266.33,170.5 266.33,175.5 262,178 257.67,175.5 257.67,170.5"
          fill={accentHexFill}
        />
        <text
          x={278}
          y={177.5}
          fill={taglineFill}
          fontFamily="'Plus Jakarta Sans', 'Inter', system-ui, -apple-system, sans-serif"
          fontSize={13}
          fontWeight={700}
          letterSpacing={4.4}
        >
          HEX STRATEGY · SOLANA
        </text>
        {showSolanaAccent && (
          <g fill={triadFill} transform="translate(658, 165)">
            <path d="M 3 0 L 18 0 L 15.5 4 L 0.5 4 Z" />
            <path d="M 0.5 6 L 15.5 6 L 18 10 L 3 10 Z" />
            <path d="M 3 12 L 18 12 L 15.5 16 L 0.5 16 Z" />
          </g>
        )}
      </g>
    </svg>
  );
}

export default KatanLogo;
