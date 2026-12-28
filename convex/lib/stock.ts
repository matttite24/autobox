import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { allocateLines, releaseAllocations, trimLots } from "./lots";
import { moveStock, type MovementOrigin } from "./stockMovement";
import { roundQty } from "./units";

/** Línea de un documento (orden, venta) que puede estar enlazada a un producto de inventario. */
export type StockItem = { inventoryId?: Id<"inventory">; quantity: number; lotId?: Id<"inventory_lots"> };

/** Ajusta el inventario por la diferencia entre las líneas anteriores y las nuevas (devuelve lo que se quita). */
export async function applyStockDelta(
  ctx: Pick<MutationCtx, "db">,
  prevItems: StockItem[],
  nextItems: StockItem[],
  origin: MovementOrigin,
) {
  const delta = new Map<Id<"inventory">, number>();
  for (const item of prevItems) {
    if (item.inventoryId) delta.set(item.inventoryId, (delta.get(item.inventoryId) ?? 0) + item.quantity);
  }
  for (const item of nextItems) {
    if (item.inventoryId) delta.set(item.inventoryId, (delta.get(item.inventoryId) ?? 0) - item.quantity);
  }
  const docId = origin.sourceId;
  for (const [inventoryId, d] of delta.entries()) {
    // Los lotes se rehacen aunque la cantidad no cambie: puede haber cambiado el lote elegido
    if (docId) await releaseAllocations(ctx, docId, inventoryId);
    if (roundQty(d) !== 0) await moveStock(ctx, inventoryId, roundQty(d), origin);
    if (docId) await allocateLines(ctx, docId, inventoryId, nextItems.filter((item) => item.inventoryId === inventoryId));
    await trimLots(ctx, inventoryId);
  }
}

/** Rechaza el cambio si dejaría stock negativo (salvo que la organización lo permita). */
export async function checkStock(
  ctx: Pick<QueryCtx, "db">,
  orgId: Id<"organizations">,
  prevItems: StockItem[],
  nextItems: StockItem[]
) {
  const settings = await ctx.db
    .query("organization_settings")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .first();
  if (settings?.allowNegativeStock) return;

  const netRemove = new Map<Id<"inventory">, number>();
  for (const item of nextItems) {
    if (item.inventoryId) netRemove.set(item.inventoryId, (netRemove.get(item.inventoryId) ?? 0) + item.quantity);
  }
  for (const item of prevItems) {
    if (item.inventoryId) netRemove.set(item.inventoryId, (netRemove.get(item.inventoryId) ?? 0) - item.quantity);
  }
  for (const [inventoryId, total] of netRemove.entries()) {
    const need = roundQty(total);
    if (need <= 0) continue;
    const inv = await ctx.db.get(inventoryId);
    if (inv && inv.quantity < need) {
      throw new ConvexError(`Stock insuficiente para "${inv.name}": disponible ${inv.quantity}, requerido ${need}.`);
    }
  }
}

