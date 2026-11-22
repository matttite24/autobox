/**
 * Nivel de stock de un producto. Una sola definición para la tabla, los filtros y el servidor:
 * - out: sin unidades.
 * - low: quedan unidades pero no más que el mínimo configurado (un mínimo de 0 significa "sin mínimo").
 * - ok: el resto.
 */
export type StockLevel = "out" | "low" | "ok";

export function stockLevel(item: { quantity: number; minQuantity?: number }): StockLevel {
  if (item.quantity <= 0) return "out";
  if (item.minQuantity !== undefined && item.minQuantity > 0 && item.quantity <= item.minQuantity) return "low";
  return "ok";
}
