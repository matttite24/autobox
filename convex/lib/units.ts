/** Unidades de medida del almacén. */
import { normalize } from "./importShared";

export const UNITS = ["Unidad", "Par", "Juego", "Kit", "Caja", "Litro", "Galón", "Mililitro", "Kilogramo", "Gramo", "Metro"] as const;

const ABBREVIATIONS: Record<string, (typeof UNITS)[number]> = {
  u: "Unidad", un: "Unidad", und: "Unidad", unid: "Unidad", unds: "Unidad", unidades: "Unidad", pza: "Unidad", pzas: "Unidad", pieza: "Unidad", piezas: "Unidad",
  pares: "Par", jgo: "Juego", juegos: "Juego", set: "Juego", kits: "Kit", cja: "Caja", cajas: "Caja",
  l: "Litro", lt: "Litro", lts: "Litro", litros: "Litro", gal: "Galón", gl: "Galón", galones: "Galón",
  ml: "Mililitro", mililitros: "Mililitro", kg: "Kilogramo", kgs: "Kilogramo", kilo: "Kilogramo", kilos: "Kilogramo",
  g: "Gramo", gr: "Gramo", grs: "Gramo", gramos: "Gramo", m: "Metro", mt: "Metro", mts: "Metro", metros: "Metro",
};

/** Las cantidades admiten decimales (1.5 litros); se redondean a milésimas para no arrastrar 8.299999999. */
export const roundQty = (quantity: number) => Math.round(quantity * 1000) / 1000;

/** "und", "LTS." o "galon" → la unidad de la lista. Una que no se reconoce se conserva como venga. */
export function normalizeUnit(value?: string): string | undefined {
  const text = value?.trim();
  if (!text) return undefined;
  const key = normalize(text).replace(/\./g, "").trim();
  return UNITS.find((unit) => normalize(unit) === key) ?? ABBREVIATIONS[key] ?? text;
}
