import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { roundQty } from "./units";

export type MovementSource = "alta" | "importacion" | "orden" | "venta" | "compra" | "ajuste";

export type MovementOrigin = {
  source: MovementSource;
  /** Documento que originó el movimiento. */
  sourceId?: string;
  /** Nombre legible del documento (ORD-0010, VTA-0003…). */
  sourceLabel?: string;
  note?: string;
};

/**
 * Único punto por el que cambia el stock de un producto: aplica la variación y deja el movimiento en el kardex
 * (con el saldo resultante), en la misma transacción. Devuelve `null` si el producto ya no existe.
 */
export async function moveStock(
  ctx: Pick<MutationCtx, "db">,
  inventoryId: Id<"inventory">,
  delta: number,
  origin: MovementOrigin,
): Promise<{ before: number; after: number } | null> {
  if (delta === 0) return null;
  const item = await ctx.db.get(inventoryId);
  if (!item) return null;
  const now = Date.now();
  const after = roundQty(item.quantity + delta);
  await ctx.db.patch(inventoryId, { quantity: after, updatedAt: now });
  await ctx.db.insert("inventory_movements", {
    orgId: item.orgId,
    inventoryId,
    delta,
    quantityAfter: after,
    source: origin.source,
    sourceId: origin.sourceId,
    sourceLabel: origin.sourceLabel,
    note: origin.note,
    createdAt: now,
  });
  return { before: item.quantity, after };
}

/** En el kardex una compra se nombra por su número de factura, nunca por su código interno. */
export const purchaseMovementLabel = (purchase: { number?: string } | null) =>
  !purchase ? "Compra eliminada" : purchase.number ? `Compra ${purchase.number}` : "Compra sin número";

/** Nombre legible de un documento para el kardex: ORD-0010, VTA-0003… */
export const docLabel = (prefix: string, number?: number) => `${prefix}-${String(number ?? 0).padStart(4, "0")}`;
