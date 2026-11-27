# Katan Brand Kit

100% original, modular SVG brand assets and React components tailored to Katan's artisan walnut, parchment, burnished gold, and resource-terrain palette. Every main emblem and `KATAN` wordmark uses pure vector paths with zero external font dependencies.

## Asset Inventory

| Asset | ViewBox | Purpose |
| --- | --- | --- |
| `public/brand/katan-logo-master.svg` | `256x256` | Full emblem with rounded walnut backdrop (`#layer-backdrop`), ideal for app icons, Dev3pack submission icon, and social avatars. |
| `public/brand/katan-mark.svg` | `256x256` | Transparent-background emblem (no backdrop) for headers, badges, overlays, and presentations. |
| `public/brand/katan-wordmark.svg` | `394x108` | Standalone pure-vector `KATAN` wordmark with individually grouped letters. |
| `public/brand/katan-lockup-dark.svg` | `760x220` | Horizontal emblem + wordmark + detachable tagline for dark walnut or obsidian backgrounds. |
| `public/brand/katan-lockup-light.svg` | `760x220` | Horizontal lockup tuned for light parchment or cream surfaces. |
| `public/brand/katan-mono.svg` | `256x256` | Single-color `currentColor` vector stamp without gradients for embossing, monochrome badges, or CSS theming. |
| `public/brand/katan-kit.svg` | `1200x760` | Studio disassembly sheet laying out all showcase lockups, individual extractable parts, and palette swatches side by side. |
| `src/components/brand/KatanLogo.tsx` | Responsive | Composable React wrapper exporting `KatanMark`, `KatanWordmark`, and `KatanLogo`. |

## Disassembling & Layer Map

Open any SVG in Figma, Illustrator, Inkscape, or a text editor and toggle, extract, or delete individual `<g id="...">` groups:

- `#layer-backdrop` *(master only)*: Rounded dark-walnut tile (`rx="52"`).
- `#layer-outer-frame`: Burnished gold outer hex bevel and recessed bed.
- `#layer-resource-ring`: Six independently grouped resource facets (`#facet-wheat`, `#facet-ocean`, `#facet-brick`, `#facet-wood`, `#facet-sheep`, `#facet-ore`).
- `#layer-inner-shield`: Inner gold collar and deep walnut shield core.
- `#layer-hex-grid-hint`: Clipped 7-hex tabletop lattice lines inside the shield.
- `#layer-monogram-k`: Architectural `K` broken into `#k-settlement-pillar`, `#k-upper-arm`, and `#k-lower-arm`.
- `#layer-solana-triad`: Three alternating slanted bars (`#solana-bar-1`, `#solana-bar-2`, `#solana-bar-3`).
- `#layer-wordmark`: Five individual letter groups (`#letter-K`, `#letter-A-1`, `#letter-T`, `#letter-A-2`, `#letter-N`).
- `#layer-tagline` *(lockups)*: Detachable divider rule, hex ornament, caption, and Solana triad.

## CSS Custom Property Tokens

Inline the SVGs (or style the `.katan-root` / `.katan-wordmark-root` container) and override any palette token:

- Gold bevel & highlights: `--katan-gold-hi`, `--katan-gold-mid`, `--katan-gold-lo`, `--katan-gold-rim`
- Shield & backdrop: `--katan-bg-hi`, `--katan-bg-mid`, `--katan-bg-lo`, `--katan-shield-hi`, `--katan-shield-mid`, `--katan-shield-lo`
- Resource facets: `--katan-wheat`, `--katan-ocean`, `--katan-brick`, `--katan-wood`, `--katan-sheep`, `--katan-ore`
- Wordmark & Solana accent: `--katan-wordmark-ink`, `--katan-wordmark-accent`, `--katan-tagline-ink`, `--katan-solana-start`, `--katan-solana-mid`, `--katan-solana-end`

## React Component Usage

```tsx
import { KatanLogo, KatanMark, KatanWordmark } from "@/components/brand/KatanLogo";

// Full horizontal lockup (dark header)
<KatanLogo className="h-10 w-auto" />

// Compact transparent emblem without Solana triad or grid hint
<KatanMark className="h-9 w-9" showHexGrid={false} showSolanaAccent={false} />

// Monochrome stamp inheriting text color
<KatanMark className="h-6 w-6 text-[#FAF2E1]" mono />

// Standalone vector wordmark on parchment card
<KatanWordmark className="h-7 w-auto" theme="light" />
```
