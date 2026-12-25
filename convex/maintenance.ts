import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { plateKey } from "./lib/importVehicles";

const TABLES = ["work_orders", "sales", "purchases"] as const;
const BATCH = 200;

/**
 * Escribe en los documentos sin IVA guardado la tasa que les corresponde (la vigente antes de un cambio).
 * Se encadena sola hasta terminar.
 */
export const stampTaxRates = internalMutation({
  args: {
    orgId: v.id("organizations"),
    taxRate: v.number(),
    zeroTaxRate: v.number(),
    table: v.optional(v.number()),
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const index = args.table ?? 0;
    const table = TABLES[index];
    const result = await ctx.db
      .query(table)
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .paginate({ numItems: BATCH, cursor: args.cursor ?? null });
    for (const doc of result.page) {
      if (doc.taxRate !== undefined) continue;
      await ctx.db.patch(doc._id, {
        taxRate: args.taxRate,
        ...(table === "purchases" ? { zeroTaxRate: args.zeroTaxRate } : {}),
      });
    }
    const next = result.isDone ? index + 1 : index;
    if (next < TABLES.length) {
      await ctx.scheduler.runAfter(0, internal.maintenance.stampTaxRates, {
        ...args,
        table: next,
        cursor: result.isDone ? null : result.continueCursor,
      });
    }
  },
});

/** Guarda la placa normalizada en los vehículos anteriores a ese campo. */
export const stampPlateKeys = internalMutation({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("vehicles")
      .withIndex("by_plateKey", (q) => q.eq("plateKey", undefined))
      .take(BATCH);
    for (const vehicle of rows) await ctx.db.patch(vehicle._id, { plateKey: plateKey(vehicle.plate) });
    if (rows.length === BATCH) await ctx.scheduler.runAfter(0, internal.maintenance.stampPlateKeys, {});
  },
});

/** Una sola vez tras publicar: `npx convex run maintenance:backfill` */
export const backfill = internalMutation({
  args: {},
  handler: async (ctx) => {
    await ctx.scheduler.runAfter(0, internal.maintenance.stampPlateKeys, {});
    const settings = await ctx.db.query("organization_settings").take(500);
    for (const row of settings) {
      await ctx.scheduler.runAfter(0, internal.maintenance.stampTaxRates, {
        orgId: row.orgId,
        taxRate: row.taxRate,
        zeroTaxRate: row.zeroTaxRate ?? 0,
      });
    }
  },
});
