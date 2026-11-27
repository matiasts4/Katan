import { describe, expect, it } from "vitest";
import {
  ACCESSORIES,
  BACKDROPS,
  EXPRESSIONS,
  HAIR_COLORS,
  HAIR_STYLES,
  OUTFITS,
  PIECE_COLORS,
  PRESET_CHARACTERS,
  SKIN_TONES,
  createRandomAvatarAppearance,
  pickDistinctBotCharacter,
  sanitizeCharacterProfile,
} from "../avatars";

describe("avatars library", () => {
  it("provides 6 unique preset characters with distinct piece colors", () => {
    expect(PRESET_CHARACTERS).toHaveLength(6);
    const ids = new Set(PRESET_CHARACTERS.map((c) => c.id));
    const colors = new Set(PRESET_CHARACTERS.map((c) => c.pieceColor.toLowerCase()));
    expect(ids.size).toBe(6);
    expect(colors.size).toBe(6);
  });

  it("sanitizes empty names, enforces max length, and recovers invalid enum keys", () => {
    const cleaned = sanitizeCharacterProfile({
      id: "  ",
      name: "   Capitán Estelar de los Siete Mares Infinitos   ",
      title: "",
      pieceColor: "#999999",
      isCustom: true,
      appearance: {
        skinTone: "invalid" as keyof typeof SKIN_TONES,
        hairStyle: "bob",
        hairColor: "invalid" as keyof typeof HAIR_COLORS,
        outfit: "captain",
        accessory: "tricorne",
        backdrop: "ocean",
        expression: "fierce",
      },
    });

    expect(cleaned.id).toBe(PRESET_CHARACTERS[0].id);
    expect(cleaned.name).toBe("Capitán Estelar de l");
    expect(cleaned.name.length).toBeLessThanOrEqual(20);
    expect(cleaned.title).toBe(PRESET_CHARACTERS[0].title);
    expect(PIECE_COLORS.some((c) => c.hex === cleaned.pieceColor)).toBe(true);
    expect(cleaned.appearance.skinTone).toBe(PRESET_CHARACTERS[0].appearance.skinTone);
    expect(cleaned.appearance.hairStyle).toBe("bob");
    expect(cleaned.appearance.accessory).toBe("tricorne");
    expect(cleaned.isCustom).toBe(true);
  });

  it("generates deterministic random appearances with valid enum keys", () => {
    const first = createRandomAvatarAppearance(42);
    const second = createRandomAvatarAppearance(42);

    expect(first).toEqual(second);
    expect(first.skinTone in SKIN_TONES).toBe(true);
    expect(first.hairStyle in HAIR_STYLES).toBe(true);
    expect(first.hairColor in HAIR_COLORS).toBe(true);
    expect(first.outfit in OUTFITS).toBe(true);
    expect(first.accessory in ACCESSORIES).toBe(true);
    expect(first.backdrop in BACKDROPS).toBe(true);
    expect(first.expression in EXPRESSIONS).toBe(true);
  });

  it("picks an opponent character that never collides with player id or piece color", () => {
    const defaultBotPreset = PRESET_CHARACTERS.find((c) => c.id === "valdes")!;
    const botA = pickDistinctBotCharacter(defaultBotPreset);
    expect(botA.id).not.toBe(defaultBotPreset.id);
    expect(botA.pieceColor.toLowerCase()).not.toBe(
      defaultBotPreset.pieceColor.toLowerCase()
    );

    const customSameColor = sanitizeCharacterProfile({
      id: "custom-cobalt",
      name: "Azulina",
      pieceColor: "#1E56B0",
      isCustom: true,
    });
    const botB = pickDistinctBotCharacter(customSameColor, "valdes");
    expect(botB.id).not.toBe(customSameColor.id);
    expect(botB.pieceColor.toLowerCase()).not.toBe("#1e56b0");
  });
});
