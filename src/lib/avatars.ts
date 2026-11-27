export type SkinToneId =
  | "porcelain"
  | "peach"
  | "olive"
  | "amber"
  | "chestnut"
  | "espresso";

export type HairStyleId =
  | "short"
  | "wavy"
  | "braids"
  | "mohawk"
  | "bob"
  | "bald";

export type HairColorId =
  | "raven"
  | "chestnut"
  | "copper"
  | "gold"
  | "silver"
  | "navy";

export type OutfitId =
  | "navigator"
  | "merchant"
  | "architect"
  | "captain"
  | "alchemist";

export type AccessoryId =
  | "none"
  | "tricorne"
  | "crown"
  | "goggles"
  | "scarf"
  | "laurel";

export type BackdropId =
  | "ocean"
  | "forest"
  | "crimson"
  | "amber"
  | "royal"
  | "twilight";

export type ExpressionId = "confident" | "warm" | "fierce";

export interface AvatarAppearance {
  skinTone: SkinToneId;
  hairStyle: HairStyleId;
  hairColor: HairColorId;
  outfit: OutfitId;
  accessory: AccessoryId;
  backdrop: BackdropId;
  expression: ExpressionId;
}

export interface CharacterProfile {
  id: string;
  name: string;
  title: string;
  pieceColor: string;
  appearance: AvatarAppearance;
  isCustom?: boolean;
}

export const SKIN_TONES: Record<
  SkinToneId,
  { label: string; base: string; highlight: string; shadow: string }
> = {
  porcelain: {
    label: "Porcelana",
    base: "#F5D0BA",
    highlight: "#FFE6D6",
    shadow: "#D9A88D",
  },
  peach: {
    label: "Durazno",
    base: "#EAC0A2",
    highlight: "#F8D7BD",
    shadow: "#C89572",
  },
  olive: {
    label: "Oliva",
    base: "#D8A984",
    highlight: "#EAC09C",
    shadow: "#B3805B",
  },
  amber: {
    label: "Canela",
    base: "#C28B63",
    highlight: "#D9A37B",
    shadow: "#9A643F",
  },
  chestnut: {
    label: "Castaño",
    base: "#94613F",
    highlight: "#AD7753",
    shadow: "#6D4124",
  },
  espresso: {
    label: "Ébano",
    base: "#68412A",
    highlight: "#82563B",
    shadow: "#482917",
  },
};

export const HAIR_STYLES: Record<HairStyleId, { label: string }> = {
  short: { label: "Corto" },
  wavy: { label: "Ondulado" },
  braids: { label: "Trenzas" },
  mohawk: { label: "Cresta" },
  bob: { label: "Melena" },
  bald: { label: "Rapado" },
};

export const HAIR_COLORS: Record<
  HairColorId,
  { label: string; main: string; highlight: string; shadow: string }
> = {
  raven: {
    label: "Azabache",
    main: "#221E24",
    highlight: "#3E3845",
    shadow: "#120F14",
  },
  chestnut: {
    label: "Castaño",
    main: "#5B3623",
    highlight: "#7C4D35",
    shadow: "#3B2013",
  },
  copper: {
    label: "Cobrizo",
    main: "#B44924",
    highlight: "#D4643B",
    shadow: "#802E13",
  },
  gold: {
    label: "Dorado",
    main: "#D4A338",
    highlight: "#EEBF56",
    shadow: "#9E731D",
  },
  silver: {
    label: "Plata",
    main: "#C7CDD6",
    highlight: "#E6ECF5",
    shadow: "#8F98A6",
  },
  navy: {
    label: "Marino",
    main: "#1F4B7A",
    highlight: "#366EA8",
    shadow: "#122E4D",
  },
};

export const OUTFITS: Record<
  OutfitId,
  { label: string; primary: string; secondary: string; trim: string }
> = {
  navigator: {
    label: "Navegante",
    primary: "#1D4E7A",
    secondary: "#123250",
    trim: "#E5B454",
  },
  merchant: {
    label: "Mercader",
    primary: "#8A3C22",
    secondary: "#5B2311",
    trim: "#F3C76A",
  },
  architect: {
    label: "Arquitecta",
    primary: "#1E5C3A",
    secondary: "#123B24",
    trim: "#DFB86C",
  },
  captain: {
    label: "Corsario",
    primary: "#7D1F28",
    secondary: "#4F1117",
    trim: "#F0BE59",
  },
  alchemist: {
    label: "Alquimista",
    primary: "#4C2E7A",
    secondary: "#311C52",
    trim: "#E4C068",
  },
};

export const ACCESSORIES: Record<AccessoryId, { label: string }> = {
  none: { label: "Ninguno" },
  tricorne: { label: "Tricornio" },
  crown: { label: "Corona" },
  goggles: { label: "Gafas" },
  scarf: { label: "Pañuelo" },
  laurel: { label: "Laurel" },
};

export const BACKDROPS: Record<
  BackdropId,
  { label: string; inner: string; outer: string; accent: string }
> = {
  ocean: {
    label: "Mar",
    inner: "#3EA8C9",
    outer: "#134263",
    accent: "#BEEAF7",
  },
  forest: {
    label: "Bosque",
    inner: "#3D8E58",
    outer: "#163B23",
    accent: "#C6ECCF",
  },
  crimson: {
    label: "Carmesí",
    inner: "#C44536",
    outer: "#5E1712",
    accent: "#FAD1C8",
  },
  amber: {
    label: "Sol",
    inner: "#E3A43B",
    outer: "#70420C",
    accent: "#FFF0C2",
  },
  royal: {
    label: "Realeza",
    inner: "#7651BA",
    outer: "#2E1959",
    accent: "#E3D6FF",
  },
  twilight: {
    label: "Bruma",
    inner: "#2B7A78",
    outer: "#132E35",
    accent: "#BCEBE8",
  },
};

export const EXPRESSIONS: Record<ExpressionId, { label: string }> = {
  confident: { label: "Decidida" },
  warm: { label: "Amistosa" },
  fierce: { label: "Audaz" },
};

export const CHARACTER_TITLES: readonly string[] = [
  "Navegante",
  "Mercader",
  "Arquitecta",
  "Corsario",
  "Alquimista",
  "Explorador",
  "Cartógrafa",
  "Colono",
] as const;

export const PIECE_COLORS: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: "#C82828", label: "Carmesí" },
  { hex: "#1E56B0", label: "Cobalto" },
  { hex: "#236B42", label: "Esmeralda" },
  { hex: "#D97706", label: "Ámbar" },
  { hex: "#7C3AED", label: "Amatista" },
  { hex: "#0F766E", label: "Turquesa" },
] as const;

export const PRESET_CHARACTERS: readonly CharacterProfile[] = [
  {
    id: "valeria",
    name: "Valeria",
    title: "Navegante",
    pieceColor: "#C82828",
    appearance: {
      skinTone: "peach",
      hairStyle: "wavy",
      hairColor: "copper",
      outfit: "navigator",
      accessory: "goggles",
      backdrop: "crimson",
      expression: "confident",
    },
  },
  {
    id: "mateo",
    name: "Mateo",
    title: "Mercader",
    pieceColor: "#D97706",
    appearance: {
      skinTone: "olive",
      hairStyle: "short",
      hairColor: "chestnut",
      outfit: "merchant",
      accessory: "scarf",
      backdrop: "amber",
      expression: "warm",
    },
  },
  {
    id: "sofia",
    name: "Sofía",
    title: "Arquitecta",
    pieceColor: "#236B42",
    appearance: {
      skinTone: "amber",
      hairStyle: "braids",
      hairColor: "raven",
      outfit: "architect",
      accessory: "laurel",
      backdrop: "forest",
      expression: "confident",
    },
  },
  {
    id: "valdes",
    name: "Capt. Valdés",
    title: "Corsario",
    pieceColor: "#1E56B0",
    appearance: {
      skinTone: "olive",
      hairStyle: "short",
      hairColor: "silver",
      outfit: "captain",
      accessory: "tricorne",
      backdrop: "ocean",
      expression: "fierce",
    },
  },
  {
    id: "elena",
    name: "Elena",
    title: "Alquimista",
    pieceColor: "#7C3AED",
    appearance: {
      skinTone: "porcelain",
      hairStyle: "bob",
      hairColor: "navy",
      outfit: "alchemist",
      accessory: "crown",
      backdrop: "royal",
      expression: "warm",
    },
  },
  {
    id: "tomas",
    name: "Tomás",
    title: "Explorador",
    pieceColor: "#0F766E",
    appearance: {
      skinTone: "chestnut",
      hairStyle: "mohawk",
      hairColor: "raven",
      outfit: "navigator",
      accessory: "none",
      backdrop: "twilight",
      expression: "fierce",
    },
  },
] as const;

export const CUSTOM_CHARACTERS_STORAGE_KEY = "katan.customCharacters.v1";
export const SELECTED_CHARACTER_STORAGE_KEY = "katan.selectedCharacterId.v1";
export const SELECTED_RIVAL_STORAGE_KEY = "katan.selectedRivalId.v1";

function seededStep(seed: number): () => number {
  let s = (seed || 1) >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function pickFrom<T extends string>(keys: readonly T[], r: number): T {
  const idx = Math.min(keys.length - 1, Math.floor(r * keys.length));
  return keys[idx];
}

/**
 * Generates an avatar appearance configuration. Uses deterministic PRNG when `seed` is provided.
 */
export function createRandomAvatarAppearance(seed?: number): AvatarAppearance {
  const rand = seed !== undefined ? seededStep(seed) : () => Math.random();

  return {
    skinTone: pickFrom(Object.keys(SKIN_TONES) as SkinToneId[], rand()),
    hairStyle: pickFrom(Object.keys(HAIR_STYLES) as HairStyleId[], rand()),
    hairColor: pickFrom(Object.keys(HAIR_COLORS) as HairColorId[], rand()),
    outfit: pickFrom(Object.keys(OUTFITS) as OutfitId[], rand()),
    accessory: pickFrom(Object.keys(ACCESSORIES) as AccessoryId[], rand()),
    backdrop: pickFrom(Object.keys(BACKDROPS) as BackdropId[], rand()),
    expression: pickFrom(Object.keys(EXPRESSIONS) as ExpressionId[], rand()),
  };
}

/**
 * Normalizes and validates user-supplied or persisted character data safely.
 */
export function sanitizeCharacterProfile(
  input: Partial<CharacterProfile>,
  fallback: CharacterProfile = PRESET_CHARACTERS[0]
): CharacterProfile {
  const rawName = typeof input.name === "string" ? input.name.trim() : "";
  const cleanName = (rawName || fallback.name).slice(0, 20);
  const rawTitle = typeof input.title === "string" ? input.title.trim() : "";
  const cleanTitle = (rawTitle || fallback.title).slice(0, 18);

  const validPieceColor = PIECE_COLORS.some(
    (c) => c.hex.toLowerCase() === String(input.pieceColor ?? "").toLowerCase()
  )
    ? (input.pieceColor as string)
    : fallback.pieceColor;

  const app = input.appearance ?? fallback.appearance;

  const appearance: AvatarAppearance = {
    skinTone: app.skinTone in SKIN_TONES ? app.skinTone : fallback.appearance.skinTone,
    hairStyle: app.hairStyle in HAIR_STYLES ? app.hairStyle : fallback.appearance.hairStyle,
    hairColor: app.hairColor in HAIR_COLORS ? app.hairColor : fallback.appearance.hairColor,
    outfit: app.outfit in OUTFITS ? app.outfit : fallback.appearance.outfit,
    accessory: app.accessory in ACCESSORIES ? app.accessory : fallback.appearance.accessory,
    backdrop: app.backdrop in BACKDROPS ? app.backdrop : fallback.appearance.backdrop,
    expression:
      app.expression in EXPRESSIONS ? app.expression : fallback.appearance.expression,
  };

  const cleanId =
    typeof input.id === "string" && input.id.trim().length > 0
      ? input.id.trim()
      : fallback.id;

  return {
    id: cleanId,
    name: cleanName,
    title: cleanTitle,
    pieceColor: validPieceColor,
    appearance,
    isCustom: Boolean(input.isCustom),
  };
}

/**
 * Selects a distinct opponent character whose ID and piece color never clash with the human player.
 */
export function pickDistinctBotCharacter(
  playerProfile: CharacterProfile,
  preferredId?: string,
  roster: readonly CharacterProfile[] = PRESET_CHARACTERS
): CharacterProfile {
  const matchesPlayer = (candidate: CharacterProfile) =>
    candidate.id === playerProfile.id ||
    candidate.pieceColor.toLowerCase() === playerProfile.pieceColor.toLowerCase();

  if (preferredId) {
    const preferred = roster.find((c) => c.id === preferredId);
    if (preferred && !matchesPlayer(preferred)) {
      return preferred;
    }
  }

  const defaultBot = roster.find((c) => c.id === "valdes");
  if (defaultBot && !matchesPlayer(defaultBot)) {
    return defaultBot;
  }

  const distinct = roster.find((c) => !matchesPlayer(c));
  if (distinct) return distinct;

  const fallbackColor =
    PIECE_COLORS.find(
      (c) => c.hex.toLowerCase() !== playerProfile.pieceColor.toLowerCase()
    )?.hex ?? "#1E56B0";
  const base = PRESET_CHARACTERS[3];
  return {
    ...base,
    id: `${base.id}-rival`,
    pieceColor: fallbackColor,
  };
}

export function loadCustomCharacters(): CharacterProfile[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_CHARACTERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item, idx) =>
      sanitizeCharacterProfile(
        { ...(item ?? {}), isCustom: true },
        {
          ...PRESET_CHARACTERS[idx % PRESET_CHARACTERS.length],
          id: `custom-${idx + 1}`,
          isCustom: true,
        }
      )
    );
  } catch {
    return [];
  }
}

export function saveCustomCharacters(characters: readonly CharacterProfile[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      CUSTOM_CHARACTERS_STORAGE_KEY,
      JSON.stringify(characters)
    );
  } catch {
    // Ignore storage quota or private browsing errors cleanly
  }
}

export function loadSelectedCharacterId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(SELECTED_CHARACTER_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveSelectedCharacterId(id: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SELECTED_CHARACTER_STORAGE_KEY, id);
  } catch {
    // Ignore storage restrictions
  }
}

export function loadSelectedRivalId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(SELECTED_RIVAL_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveSelectedRivalId(id: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SELECTED_RIVAL_STORAGE_KEY, id);
  } catch {
    // Ignore storage restrictions
  }
}
