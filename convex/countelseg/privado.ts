/** Pasos internos de `publico.vincular`. */
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation, internalQuery, type QueryCtx } from "../_generated/server";
import { requireDocAccess } from "../access";
import type { Id } from "../_generated/dataModel";
import { marcarDocumento } from "./facturas";

async function revisar(ctx: QueryCtx, id: Id<"countelseg_invoices">, apiId: number) {
  const { doc, access } = await requireDocAccess(ctx, "countelseg_invoices", id);
  if (access.membership.role !== "owner") throw new ConvexError("Solo el propietario puede hacer esto.");
  if (doc.estado !== "INCIERTA") throw new ConvexError("Solo se vincula una factura dudosa.");
  const usada = await ctx.db
    .query("countelseg_invoices")
    .withIndex("by_org", (q) => q.eq("orgId", doc.orgId))
    .filter((q) => q.and(q.eq(q.field("apiId"), apiId), q.eq(q.field("ambiente"), doc.ambiente)))
    .first();
  if (usada) throw new ConvexError("Ese ID ya pertenece a otra factura.");
  return doc;
}

export const paraVincular = internalQuery({
  args: { id: v.id("countelseg_invoices"), apiId: v.number() },
  handler: async (ctx, { id, apiId }): Promise<{ token: string }> => {
    const doc = await revisar(ctx, id, apiId);
    const config = await ctx.db.query("billing_config").withIndex("by_org", (q) => q.eq("orgId", doc.orgId)).first();
    if (!config?.token || config.ambiente !== doc.ambiente) throw new ConvexError("El token configurado es de otro ambiente.");
    return { token: config.token };
  },
});

export const enlazar = internalMutation({
  args: { id: v.id("countelseg_invoices"), apiId: v.number() },
  handler: async (ctx, { id, apiId }) => {
    await revisar(ctx, id, apiId);
    await ctx.db.patch(id, { apiId, estado: "PENDIENTE", mensaje: undefined, consultas: 0, proximaAccionEn: Date.now() });
    await marcarDocumento(ctx, (await ctx.db.get(id))!);
    await ctx.scheduler.runAfter(0, internal.countelseg.facturas.consultar, { id });
  },
});
