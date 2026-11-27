"use client";

import React, { useEffect, useState } from "react";
import { Shuffle, Sparkles, UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ACCESSORIES,
  AccessoryId,
  AvatarAppearance,
  BACKDROPS,
  BackdropId,
  CHARACTER_TITLES,
  CharacterProfile,
  EXPRESSIONS,
  ExpressionId,
  HAIR_COLORS,
  HAIR_STYLES,
  HairColorId,
  HairStyleId,
  OUTFITS,
  OutfitId,
  PIECE_COLORS,
  PRESET_CHARACTERS,
  SKIN_TONES,
  SkinToneId,
  createRandomAvatarAppearance,
  sanitizeCharacterProfile,
} from "@/lib/avatars";
import { cn } from "@/lib/utils";
import { AvatarPortrait } from "./AvatarPortrait";

interface AvatarCreatorModalProps {
  open: boolean;
  initialProfile?: CharacterProfile | null;
  onOpenChange: (open: boolean) => void;
  onSave: (profile: CharacterProfile) => void;
}

export function AvatarCreatorModal({
  open,
  initialProfile,
  onOpenChange,
  onSave,
}: AvatarCreatorModalProps) {
  const [name, setName] = useState("Colono");
  const [title, setTitle] = useState("Navegante");
  const [pieceColor, setPieceColor] = useState<string>(PIECE_COLORS[0].hex);
  const [appearance, setAppearance] = useState<AvatarAppearance>(
    PRESET_CHARACTERS[0].appearance
  );

  useEffect(() => {
    if (!open) return;
    if (initialProfile) {
      setName(initialProfile.name);
      setTitle(initialProfile.title);
      setPieceColor(initialProfile.pieceColor);
      setAppearance({ ...initialProfile.appearance });
    } else {
      setName("Colono");
      setTitle("Navegante");
      setPieceColor(PIECE_COLORS[4].hex);
      setAppearance(createRandomAvatarAppearance());
    }
  }, [open, initialProfile]);

  function handleRandomize() {
    setAppearance(createRandomAvatarAppearance());
  }

  function handleSave() {
    const baseId =
      initialProfile?.isCustom && initialProfile.id
        ? initialProfile.id
        : `custom-${Date.now()}`;
    const sanitized = sanitizeCharacterProfile(
      {
        id: baseId,
        name,
        title,
        pieceColor,
        appearance,
        isCustom: true,
      },
      PRESET_CHARACTERS[0]
    );
    onSave(sanitized);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="avatar-creator-modal"
        className="max-w-3xl border-2 border-[#D2B68A] bg-[#FAF2E1] p-5 text-[#23150D]"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display text-xl font-extrabold text-[#23150D]">
            <UserPlus className="h-5 w-5 text-[#C97A16]" />
            {initialProfile?.isCustom
              ? "Editar Personaje"
              : "Crear Personaje Personalizado"}
          </DialogTitle>
          <DialogDescription className="text-xs text-[#5D432E]">
            Diseña tu retrato, título y color de fichas para tus partidas en
            Katan.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 grid grid-cols-1 gap-5 md:grid-cols-[230px_1fr]">
          {/* Left Preview Stage */}
          <div className="flex flex-col items-center justify-between rounded-2xl border-2 border-[#7D5A36] bg-gradient-to-b from-[#331F12] via-[#24160D] to-[#1A0F08] p-4 text-center text-[#FAF2E1] shadow-inner">
            <div className="flex flex-col items-center">
              <AvatarPortrait
                appearance={appearance}
                size="xl"
                ringColor={pieceColor}
                active
                title={name || "Colono"}
              />
              <div className="mt-3 font-display text-lg font-extrabold tracking-tight text-[#FFF4DC]">
                {name.trim() || "Colono"}
              </div>
              <Badge variant="gold" className="mt-1 text-[10px]">
                <Sparkles className="h-3 w-3" />
                {title}
              </Badge>
            </div>

            <div className="mt-4 w-full space-y-2.5">
              <div className="flex items-center justify-center gap-2 rounded-xl border border-[#6E4F33] bg-[#2D1B10]/85 px-3 py-1.5 text-[11px] font-semibold text-[#EAD5B2]">
                <span
                  className="inline-block h-3 w-3 rounded-full border border-white/60"
                  style={{ backgroundColor: pieceColor }}
                />
                Color de poblados y caminos
              </div>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleRandomize}
                className="w-full"
              >
                <Shuffle className="h-3.5 w-3.5" />
                Aleatorio
              </Button>
            </div>
          </div>

          {/* Right Customization Controls */}
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="avatar-name-input"
                  className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-[#5D432E]"
                >
                  Nombre
                </label>
                <input
                  id="avatar-name-input"
                  data-testid="avatar-name-input"
                  type="text"
                  maxLength={20}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej. Capitán Sol"
                  className="w-full rounded-lg border border-[#C9AF86] bg-[#FFFDF7] px-3 py-1.5 text-sm font-bold text-[#23150D] focus:border-[#C97A16] focus:outline-none"
                />
              </div>

              <div>
                <span className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-[#5D432E]">
                  Color de Fichas
                </span>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {PIECE_COLORS.map((c) => {
                    const selected =
                      pieceColor.toLowerCase() === c.hex.toLowerCase();
                    return (
                      <button
                        key={c.hex}
                        type="button"
                        aria-label={`Color ${c.label}`}
                        title={c.label}
                        onClick={() => setPieceColor(c.hex)}
                        className={cn(
                          "h-7 w-7 rounded-full border-2 transition-transform",
                          selected
                            ? "scale-110 border-[#23150D] ring-2 ring-[#E0AC48]"
                            : "border-white/80 hover:scale-105"
                        )}
                        style={{ backgroundColor: c.hex }}
                      />
                    );
                  })}
                </div>
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-wider text-[#5D432E]">
                Título
              </span>
              <div className="flex flex-wrap gap-1.5">
                {CHARACTER_TITLES.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setTitle(item)}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition",
                      title === item
                        ? "border-[#C97A16] bg-[#FBECC8] text-[#6E3D07]"
                        : "border-[#DEC9A6] bg-[#FFF8EB] text-[#5D432E] hover:border-[#C2A06E]"
                    )}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <Tabs defaultValue="face" className="w-full">
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="face">Rostro</TabsTrigger>
                <TabsTrigger value="hair">Cabello</TabsTrigger>
                <TabsTrigger value="gear">Atuendo</TabsTrigger>
              </TabsList>

              <TabsContent value="face" className="space-y-3 pt-2">
                <div>
                  <span className="mb-1.5 block text-[11px] font-bold text-[#5D432E]">
                    Tono de piel
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {(Object.keys(SKIN_TONES) as SkinToneId[]).map((id) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() =>
                          setAppearance((a) => ({ ...a, skinTone: id }))
                        }
                        className={cn(
                          "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition",
                          appearance.skinTone === id
                            ? "border-[#C97A16] bg-[#FBECC8] font-bold"
                            : "border-[#DEC9A6] bg-[#FFF8EB] hover:border-[#C2A06E]"
                        )}
                      >
                        <span
                          className="inline-block h-3.5 w-3.5 rounded-full border border-black/20"
                          style={{ backgroundColor: SKIN_TONES[id].base }}
                        />
                        {SKIN_TONES[id].label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="mb-1.5 block text-[11px] font-bold text-[#5D432E]">
                    Expresión
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {(Object.keys(EXPRESSIONS) as ExpressionId[]).map((id) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() =>
                          setAppearance((a) => ({ ...a, expression: id }))
                        }
                        className={cn(
                          "rounded-lg border px-3 py-1.5 text-xs font-bold transition",
                          appearance.expression === id
                            ? "border-[#C97A16] bg-[#FBECC8] text-[#6E3D07]"
                            : "border-[#DEC9A6] bg-[#FFF8EB] text-[#4E3826] hover:border-[#C2A06E]"
                        )}
                      >
                        {EXPRESSIONS[id].label}
                      </button>
                    ))}
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="hair" className="space-y-3 pt-2">
                <div>
                  <span className="mb-1.5 block text-[11px] font-bold text-[#5D432E]">
                    Estilo de cabello
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(Object.keys(HAIR_STYLES) as HairStyleId[]).map((id) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() =>
                          setAppearance((a) => ({ ...a, hairStyle: id }))
                        }
                        className={cn(
                          "rounded-lg border px-2.5 py-1.5 text-xs font-bold transition",
                          appearance.hairStyle === id
                            ? "border-[#C97A16] bg-[#FBECC8] text-[#6E3D07]"
                            : "border-[#DEC9A6] bg-[#FFF8EB] text-[#4E3826] hover:border-[#C2A06E]"
                        )}
                      >
                        {HAIR_STYLES[id].label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="mb-1.5 block text-[11px] font-bold text-[#5D432E]">
                    Color de cabello
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {(Object.keys(HAIR_COLORS) as HairColorId[]).map((id) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() =>
                          setAppearance((a) => ({ ...a, hairColor: id }))
                        }
                        className={cn(
                          "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition",
                          appearance.hairColor === id
                            ? "border-[#C97A16] bg-[#FBECC8] font-bold"
                            : "border-[#DEC9A6] bg-[#FFF8EB] hover:border-[#C2A06E]"
                        )}
                      >
                        <span
                          className="inline-block h-3.5 w-3.5 rounded-full border border-black/20"
                          style={{ backgroundColor: HAIR_COLORS[id].main }}
                        />
                        {HAIR_COLORS[id].label}
                      </button>
                    ))}
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="gear" className="space-y-3 pt-2">
                <div>
                  <span className="mb-1.5 block text-[11px] font-bold text-[#5D432E]">
                    Atuendo
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {(Object.keys(OUTFITS) as OutfitId[]).map((id) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() =>
                          setAppearance((a) => ({ ...a, outfit: id }))
                        }
                        className={cn(
                          "rounded-lg border px-2.5 py-1 text-xs font-bold transition",
                          appearance.outfit === id
                            ? "border-[#C97A16] bg-[#FBECC8] text-[#6E3D07]"
                            : "border-[#DEC9A6] bg-[#FFF8EB] text-[#4E3826] hover:border-[#C2A06E]"
                        )}
                      >
                        {OUTFITS[id].label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="mb-1.5 block text-[11px] font-bold text-[#5D432E]">
                    Accesorio
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {(Object.keys(ACCESSORIES) as AccessoryId[]).map((id) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() =>
                          setAppearance((a) => ({ ...a, accessory: id }))
                        }
                        className={cn(
                          "rounded-lg border px-2.5 py-1 text-xs font-bold transition",
                          appearance.accessory === id
                            ? "border-[#C97A16] bg-[#FBECC8] text-[#6E3D07]"
                            : "border-[#DEC9A6] bg-[#FFF8EB] text-[#4E3826] hover:border-[#C2A06E]"
                        )}
                      >
                        {ACCESSORIES[id].label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="mb-1.5 block text-[11px] font-bold text-[#5D432E]">
                    Fondo heráldico
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {(Object.keys(BACKDROPS) as BackdropId[]).map((id) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() =>
                          setAppearance((a) => ({ ...a, backdrop: id }))
                        }
                        className={cn(
                          "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition",
                          appearance.backdrop === id
                            ? "border-[#C97A16] bg-[#FBECC8] font-bold"
                            : "border-[#DEC9A6] bg-[#FFF8EB] hover:border-[#C2A06E]"
                        )}
                      >
                        <span
                          className="inline-block h-3.5 w-3.5 rounded-full border border-black/20"
                          style={{ backgroundColor: BACKDROPS[id].inner }}
                        />
                        {BACKDROPS[id].label}
                      </button>
                    ))}
                  </div>
                </div>
              </TabsContent>
            </Tabs>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onOpenChange(false)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="gold"
                size="sm"
                data-testid="avatar-save-btn"
                onClick={handleSave}
              >
                Guardar personaje
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
