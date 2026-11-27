import { DevCardType, Resource, TerrainType } from "@/game/types";

export const RESOURCE_LABELS_ES: Record<Resource, string> = {
  wood: "Madera",
  brick: "Ladrillo",
  wheat: "Trigo",
  sheep: "Oveja",
  ore: "Mineral",
};

export const RESOURCE_SHORT_ES: Record<Resource, string> = {
  wood: "Mad",
  brick: "Lad",
  wheat: "Tri",
  sheep: "Ove",
  ore: "Min",
};

export const TERRAIN_LABELS_ES: Record<TerrainType, string> = {
  ...RESOURCE_LABELS_ES,
  desert: "Desierto",
};

export const DEV_CARD_LABELS_ES: Record<DevCardType, string> = {
  knight: "Caballero",
  road_building: "Construir Caminos",
  year_of_plenty: "Año de Abundancia",
  monopoly: "Monopolio",
  victory_point: "Punto de Victoria",
};

export const DEV_CARD_DESCRIPTIONS_ES: Record<DevCardType, string> = {
  knight: "Mueve al Ladrón y roba 1 carta de recurso a un rival adyacente.",
  road_building: "Construye 2 caminos gratis en este turno.",
  year_of_plenty: "Toma 2 recursos cualesquiera de la reserva del banco.",
  monopoly: "Reclama todas las cartas de 1 recurso que tengan los rivales.",
  victory_point: "Suma +1 Punto de Victoria oculto hasta alcanzar la meta.",
};
