import { query, mutation, type MutationCtx } from "./_generated/server";
import { v, ConvexError, type ObjectType } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { requireOrgAccess, requireDocAccess } from "./access";
import * as money from "./lib/money";
import { moveStock } from "./lib/stockMovement";
import { trimLots } from "./lib/lots";
import { roundQty } from "./lib/units";

// Los ajustes son un registro de auditoría inmutable: solo existe `create`.
// No hay mutación de edición ni borrado, para que un ajuste fraudulento
// no pueda ocultarse después de aplicado.

const adjustmentArgs = {
  orgId: v.id("organizations"),
  reason: v.string(),
  note: v.optional(v.string()),
  items: v.array(
    v.object({
      inventoryId: v.id("inventory"),
      newQuantity: v.number(),
      // Stock que la persona vio al contar. Si cambió mientras tanto (una orden lo descontó), se pide revisar
      expectedQuantity: v.optional(v.number()),
    })
  ),
};

/** Aplica un ajuste de existencias a nombre de `userId`. La usan la app y el asistente. */
export async function adjustStock(ctx: MutationCtx, args: ObjectType<typeof adjustmentArgs>, userId: Id<"users">) {
  if (!args.reason.trim()) throw new ConvexError("El motivo del ajuste es obligatorio");
  if (args.items.length === 0) throw new ConvexError("Selecciona al menos un producto");

  const user = await ctx.db.get(userId);
  const userName = user?.name ?? user?.email ?? "Usuario";

  // Las cantidades previas se leen de la base, nunca del cliente:
  // el reporte refleja el estado real al momento del ajuste.
  const seen = new Set<string>();
  const items = [];
  for (const item of args.items) {
    if (seen.has(item.inventoryId)) continue;
    seen.add(item.inventoryId);

    const product = await ctx.db.get(item.inventoryId);
    if (!product || product.orgId !== args.orgId) {
      throw new ConvexError("Producto no encontrado en esta organización");
    }
    if (!Number.isFinite(item.newQuantity) || item.newQuantity < 0) {
      throw new ConvexError(`Cantidad inválida para "${product.name}"`);
    }

    if (item.expectedQuantity !== undefined && item.expectedQuantity !== product.quantity) {
      throw new ConvexError(`El stock de "${product.name}" cambió mientras ajustabas (ahora hay ${product.quantity}). Revisa la cantidad y vuelve a intentar.`);
    }
    const delta = roundQty(item.newQuantity - product.quantity);
    if (delta === 0) continue;

    items.push({
      inventoryId: item.inventoryId,
      name: product.name,
      sku: product.sku,
      code: product.code,
      previousQuantity: product.quantity,
      newQuantity: item.newQuantity,
      delta,
      costPrice: product.costPrice,
    });
  }

  if (items.length === 0) {
    throw new ConvexError("Ningún producto cambia de cantidad; no hay nada que ajustar");
  }

  // Número secuencial por organización
  const last = await ctx.db
    .query("inventory_adjustments")
    .withIndex("by_org_number", (q) => q.eq("orgId", args.orgId))
    .order("desc")
    .first();
  const number = (last?.number ?? 0) + 1;

  const adjustmentId = await ctx.db.insert("inventory_adjustments", {
    orgId: args.orgId,
    number,
    reason: args.reason.trim(),
    note: args.note?.trim() || undefined,
    userId,
    userName,
    items,
    totalDelta: roundQty(items.reduce((acc, i) => acc + i.delta, 0)),
    totalCostImpact: money.sum(items.map((i) => money.mul(i.costPrice ?? 0, i.delta))),
    createdAt: Date.now(),
  });

  // Aplicar el ajuste al stock; cada cambio queda también en el kardex del producto
  for (const item of items) {
    await moveStock(ctx, item.inventoryId, item.delta, {
      source: "ajuste",
      sourceId: String(adjustmentId),
      sourceLabel: `AJ-${String(number).padStart(4, "0")}`,
      note: args.reason.trim(),
    });
    await trimLots(ctx, item.inventoryId);
  }

  return { adjustmentId, number, adjustedCount: items.length };
}

export const create = mutation({
  args: adjustmentArgs,
  handler: async (ctx, args) => {
    const { userId } = await requireOrgAccess(ctx, args.orgId);
    return adjustStock(ctx, args, userId);
  },
});

export const list = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return await ctx.db
      .query("inventory_adjustments")
      .withIndex("by_org_number", (q) => q.eq("orgId", args.orgId))
      .order("desc")
      .collect();
  },
});

export const getById = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    // El id viene de la URL: puede no ser un id válido de esta tabla.
    const id = ctx.db.normalizeId("inventory_adjustments", args.id);
    if (!id) return null;
    const { doc } = await requireDocAccess(ctx, "inventory_adjustments", id);
    return doc;
  },
});
