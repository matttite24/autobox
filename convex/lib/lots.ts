/**
 * Lotes por proveedor. `inventory.quantity` sigue siendo el stock; los lotes dicen de dónde viene.
 * Lo que no está en ningún lote (stock anterior, ajustes positivos) es "sin lote" y sale primero.
 * Invariante: la suma de lo que queda en los lotes nunca supera el stock.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { roundQty } from "./units";

type Db = Pick<MutationCtx, "db">;

/** Lotes de un producto, del más antiguo al más nuevo. */
export const lotsOf = (ctx: Pick<QueryCtx, "db">, inventoryId: Id<"inventory">) =>
  ctx.db.query("inventory_lots").withIndex("by_inventory", (q) => q.eq("inventoryId", inventoryId)).collect();

const tracked = (lots: Doc<"inventory_lots">[]) => lots.reduce((sum, lot) => sum + lot.remaining, 0);

/** Registra un lote por unidades que acaban de entrar al stock. */
export async function openLot(
  ctx: Db,
  lot: {
    inventoryId: Id<"inventory">;
    quantity: number;
    unitCost: number;
    label: string;
    supplierId?: Id<"clients">;
    purchaseId?: Id<"purchases">;
    lineId?: string;
  },
) {
  const product = await ctx.db.get(lot.inventoryId);
  if (!product || lot.quantity <= 0) return;
  // Si el stock estaba en negativo, parte de lo que entra ya está vendido
  const free = product.quantity - tracked(await lotsOf(ctx, lot.inventoryId));
  await ctx.db.insert("inventory_lots", {
    ...lot,
    orgId: product.orgId,
    remaining: roundQty(Math.max(0, Math.min(lot.quantity, free))),
    receivedAt: Date.now(),
  });
}

/** Tras sacar stock sin pasar por un documento (ajuste, reversa de compra): descuenta de los lotes más antiguos. */
export async function trimLots(ctx: Db, inventoryId: Id<"inventory">) {
  const product = await ctx.db.get(inventoryId);
  if (!product) return;
  const lots = await lotsOf(ctx, inventoryId);
  let excess = tracked(lots) - Math.max(0, product.quantity);
  for (const lot of lots) {
    if (excess <= 0) break;
    const take = Math.min(lot.remaining, excess);
    if (take > 0) await ctx.db.patch(lot._id, { remaining: roundQty(lot.remaining - take) });
    excess = roundQty(excess - take);
  }
}

/** Devuelve a sus lotes lo que un documento había tomado de este producto. */
export async function releaseAllocations(ctx: Db, docId: string, inventoryId: Id<"inventory">) {
  const rows = await ctx.db
    .query("lot_allocations")
    .withIndex("by_doc", (q) => q.eq("docId", docId).eq("inventoryId", inventoryId))
    .collect();
  for (const row of rows) {
    const lot = await ctx.db.get(row.lotId);
    if (lot) await ctx.db.patch(lot._id, { remaining: roundQty(lot.remaining + row.quantity) });
    await ctx.db.delete(row._id);
  }
}

/**
 * Reparte entre los lotes las líneas de un documento. Se llama con el stock ya descontado.
 * Primero las líneas con lote elegido; el resto, en orden de antigüedad.
 */
export async function allocateLines(
  ctx: Db,
  docId: string,
  inventoryId: Id<"inventory">,
  lines: { quantity: number; lotId?: Id<"inventory_lots"> }[],
) {
  const product = await ctx.db.get(inventoryId);
  if (!product || lines.length === 0) return;
  const lots = await lotsOf(ctx, inventoryId);
  const units = lines.reduce((sum, line) => sum + line.quantity, 0);
  let untracked = Math.max(0, product.quantity + units - tracked(lots));
  const left = new Map(lots.map((lot) => [lot._id, lot.remaining]));
  const taken = new Map<Id<"inventory_lots">, number>();
  const take = (lotId: Id<"inventory_lots">, need: number) => {
    const amount = Math.min(left.get(lotId) ?? 0, need);
    if (amount <= 0) return need;
    left.set(lotId, roundQty(left.get(lotId)! - amount));
    taken.set(lotId, roundQty((taken.get(lotId) ?? 0) + amount));
    return roundQty(need - amount);
  };

  for (const line of [...lines].sort((a, b) => Number(!a.lotId) - Number(!b.lotId))) {
    let need = line.quantity;
    if (line.lotId) need = take(line.lotId, need);
    const fromUntracked = Math.min(untracked, need);
    untracked = roundQty(untracked - fromUntracked);
    need = roundQty(need - fromUntracked);
    for (const lot of lots) {
      if (need <= 0) break;
      need = take(lot._id, need);
    }
  }

  for (const [lotId, quantity] of taken) {
    await ctx.db.patch(lotId, { remaining: left.get(lotId)! });
    await ctx.db.insert("lot_allocations", { orgId: product.orgId, docId, inventoryId, lotId, quantity });
  }
}

/** Ajusta los lotes de una compra ya recibida cuando cambian sus líneas. */
export async function syncPurchaseLots(
  ctx: Db,
  purchase: { _id: Id<"purchases">; supplierId: Id<"clients">; label: string },
  lines: { id: string; inventoryId?: Id<"inventory">; quantity: number; unitCost: number }[],
) {
  const lots = await ctx.db.query("inventory_lots").withIndex("by_purchase", (q) => q.eq("purchaseId", purchase._id)).collect();
  const touched = new Set(lots.map((lot) => lot.inventoryId));
  const byLine = new Map(lots.map((lot) => [lot.lineId, lot]));
  for (const line of lines) {
    if (!line.inventoryId) continue;
    touched.add(line.inventoryId);
    const lot = byLine.get(line.id);
    if (lot && lot.inventoryId === line.inventoryId) {
      byLine.delete(line.id);
      const consumed = lot.quantity - lot.remaining;
      await ctx.db.patch(lot._id, { quantity: line.quantity, unitCost: line.unitCost, remaining: roundQty(Math.max(0, line.quantity - consumed)) });
    } else {
      await openLot(ctx, {
        inventoryId: line.inventoryId,
        quantity: line.quantity,
        unitCost: line.unitCost,
        label: purchase.label,
        supplierId: purchase.supplierId,
        purchaseId: purchase._id,
        lineId: line.id,
      });
    }
  }
  for (const lot of byLine.values()) await ctx.db.delete(lot._id);
  for (const inventoryId of touched) await trimLots(ctx, inventoryId);
}

export async function removePurchaseLots(ctx: Db, purchaseId: Id<"purchases">) {
  const lots = await ctx.db.query("inventory_lots").withIndex("by_purchase", (q) => q.eq("purchaseId", purchaseId)).collect();
  for (const lot of lots) await ctx.db.delete(lot._id);
}
