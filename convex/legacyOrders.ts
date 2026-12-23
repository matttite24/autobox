/** Órdenes del sistema anterior. Solo se consultan: nada aquí toca stock, caja, numeración ni facturación. */
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { requireDocAccess, requireOrgAccess } from "./access";

const MAX = 6000;

async function requireOwner(ctx: QueryCtx, orgId: Id<"organizations">) {
  const { membership } = await requireOrgAccess(ctx, orgId);
  if (membership.role !== "owner") throw new ConvexError("Solo el propietario puede hacer esto.");
}

/** Lo que necesita una fila; el detalle se pide al abrirla. */
const row = (o: Doc<"legacy_orders">) => ({
  _id: o._id,
  number: o.number,
  date: o.date,
  status: o.status,
  closed: o.closed,
  customerName: o.customerName,
  vehicleName: o.vehicleName,
  plate: o.plate,
  total: o.total,
  paid: o.paid,
  replacedBy: o.replacedBy,
});

export type LegacyRow = ReturnType<typeof row>;

export const list = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireOrgAccess(ctx, orgId);
    const orders = await ctx.db.query("legacy_orders").withIndex("by_org_date", (q) => q.eq("orgId", orgId)).order("desc").take(MAX);
    // `search` permite buscar por repuesto, servicio o nota sin mandar el detalle completo
    return orders.map((o) => ({ ...row(o), search: [o.number, o.customerName, o.vehicleName, o.plate, ...o.items.map((i) => i.name), o.reason, o.notes].filter(Boolean).join(" ") }));
  },
});

export const byClient = query({
  args: { clientId: v.id("clients") },
  handler: async (ctx, { clientId }) => {
    await requireDocAccess(ctx, "clients", clientId);
    return (await ctx.db.query("legacy_orders").withIndex("by_client", (q) => q.eq("clientId", clientId)).order("desc").take(300)).map(row);
  },
});

export const byVehicle = query({
  args: { vehicleId: v.id("vehicles") },
  handler: async (ctx, { vehicleId }) => {
    await requireDocAccess(ctx, "vehicles", vehicleId);
    return (await ctx.db.query("legacy_orders").withIndex("by_vehicle", (q) => q.eq("vehicleId", vehicleId)).order("desc").take(300)).map(row);
  },
});

export const get = query({
  args: { id: v.id("legacy_orders") },
  handler: async (ctx, { id }) => (await requireDocAccess(ctx, "legacy_orders", id)).doc,
});

const order = v.object({
  number: v.string(),
  date: v.number(),
  completedAt: v.optional(v.number()),
  status: v.string(),
  closed: v.boolean(),
  type: v.optional(v.string()),
  customerName: v.string(),
  clientId: v.optional(v.id("clients")),
  vehicleId: v.optional(v.id("vehicles")),
  plate: v.string(),
  vehicleName: v.string(),
  mileage: v.optional(v.number()),
  total: v.number(),
  paid: v.number(),
  items: v.array(v.object({ kind: v.union(v.literal("service"), v.literal("part")), name: v.string(), quantity: v.number(), unit: v.string(), unitPrice: v.number() })),
  reason: v.optional(v.string()),
  notes: v.optional(v.string()),
  contract: v.optional(v.string()),
});

/** Crea o actualiza por número: importar dos veces el mismo archivo no duplica. */
export const importBatch = mutation({
  args: { orgId: v.id("organizations"), orders: v.array(order) },
  handler: async (ctx, { orgId, orders }) => {
    await requireOwner(ctx, orgId);
    if (orders.length > 200) throw new ConvexError("Envía como máximo 200 órdenes por tanda.");
    let created = 0;
    let updated = 0;
    for (const data of orders) {
      for (const id of [data.clientId, data.vehicleId]) {
        if (id && (await ctx.db.get(id))?.orgId !== orgId) throw new ConvexError(`${data.number}: el cliente o vehículo no es de este taller.`);
      }
      const current = await ctx.db.query("legacy_orders").withIndex("by_org_number", (q) => q.eq("orgId", orgId).eq("number", data.number)).first();
      if (current) {
        const { replacedBy } = current;
        await ctx.db.replace(current._id, { ...data, orgId, replacedBy });
        updated += 1;
      } else {
        await ctx.db.insert("legacy_orders", { ...data, orgId });
        created += 1;
      }
    }
    return { created, updated };
  },
});

/** Marca que el trabajo siguió en una orden nueva; sin número, quita la marca. */
export const markReplaced = mutation({
  args: { id: v.id("legacy_orders"), orderNumber: v.optional(v.number()) },
  handler: async (ctx, { id, orderNumber }) => {
    const { doc } = await requireDocAccess(ctx, "legacy_orders", id);
    if (orderNumber !== undefined) {
      const found = await ctx.db.query("work_orders").withIndex("by_org_number", (q) => q.eq("orgId", doc.orgId).eq("number", orderNumber)).first();
      if (!found) throw new ConvexError(`No existe la orden #${orderNumber}.`);
    }
    await ctx.db.patch(id, { replacedBy: orderNumber });
  },
});

/** Deshace la importación por tandas. Devuelve cuántas borró; se repite hasta que sea 0. */
export const removeBatch = mutation({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireOwner(ctx, orgId);
    const orders = await ctx.db.query("legacy_orders").withIndex("by_org_number", (q) => q.eq("orgId", orgId)).take(300);
    for (const o of orders) await ctx.db.delete(o._id);
    return orders.length;
  },
});
