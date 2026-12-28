/**
 * IVA de una compra. Cada línea es de IVA general o de IVA 0; ambas tasas salen de Ajustes > Fiscal
 * (taxRate y zeroTaxRate), así que si la tasa cambia solo hay que cambiarla allí.
 * Las líneas sin marca (compras anteriores o cargadas a mano) llevan el IVA general.
 * El IVA se calcula una vez por tasa sobre la base del documento, como en la factura del SRI.
 */
import * as money from "./money";
import { normalizeSearch } from "./searchText";

export type PurchaseVat = "iva" | "cero";

export function purchaseTotals(items: { total: number; vat?: PurchaseVat }[], taxRate: number, zeroTaxRate = 0) {
  const zeroBase = money.sum(items.filter((item) => item.vat === "cero").map((item) => item.total));
  const taxableBase = money.sum(items.filter((item) => item.vat !== "cero").map((item) => item.total));
  const tax = money.add(money.percent(taxableBase, taxRate), money.percent(zeroBase, zeroTaxRate));
  const subtotal = money.add(taxableBase, zeroBase);
  return { subtotal, taxableBase, zeroBase, tax, total: money.add(subtotal, tax) };
}

/**
 * Categoría de IVA de una línea según el % que trae el XML, comparado con las tasas de Ajustes.
 * `known` es false si el % no coincide con ninguna (p. ej. 5 % o 13 %): se asigna la más cercana y se avisa.
 */
export function vatFromRate(rate: number, taxRate: number, zeroTaxRate = 0): { vat: PurchaseVat; known: boolean } {
  if (money.eq(rate, taxRate)) return { vat: "iva", known: true };
  if (money.eq(rate, zeroTaxRate)) return { vat: "cero", known: true };
  return { vat: Math.abs(rate - taxRate) <= Math.abs(rate - zeroTaxRate) ? "iva" : "cero", known: false };
}

/**
 * Fletes, servicios y trabajos de terceros: por defecto no entran al inventario. Solo si la descripción empieza así.
 * «Soldadura» y «torno» solo seguidos de «de»: a secas pueden ser un producto (soldadura 6011).
 */
/** Un gasto que es un trabajo que se puede revender (no un flete): se propone guardarlo como servicio. */
export const isServiceLine = (description: string) => isExpenseLine(description) && !/^(flete|fletes|transporte|envio|encomienda)\b/.test(normalizeSearch(description));

export const isExpenseLine = (description: string) =>
  /^(flete|fletes|transporte|envio|encomienda|servicio|mano de obra|trabajo de|rectificacion|rectificado|rectificada|rectificar|torneado|torno de|soldadura de|enderezado|calibracion|reparacion)\b/.test(normalizeSearch(description));
