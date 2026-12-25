import type { Doc } from "./_generated/dataModel";
import { query } from "./_generated/server";
import { v } from "convex/values";
import { requireOrgAccess } from "./access";
import * as money from "./lib/money";
import { completionDate } from "./lib/revenue";

// Returns daily revenue buckets for the given [from, to) range.
// Each bucket: { date: "YYYY-MM-DD", ventas: number, ordenes: number, total: number }
export const dailyRevenue = query({
  args: {
    orgId: v.id("organizations"),
    from: v.number(), // inicio del rango (ms): medianoche local del primer día
    to: v.number(),   // fin del rango (ms, exclusivo)
    // Desfase del navegador con UTC en minutos (`new Date().getTimezoneOffset()`): los días se cuentan en hora local
    tzOffset: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const offsetMs = (args.tzOffset ?? 0) * 60_000;

    // Se lee lo modificado desde el inicio del rango: nada puede haberse completado después de su último cambio
    const salesDone = ctx.db
      .query("sales")
      .withIndex("by_org_status_updated", (q) => q.eq("orgId", args.orgId).eq("status", "Completada").gte("updatedAt", args.from))
      .collect();
    const ordersDone = ["Completada", "Entregado"].map((status) =>
      ctx.db
        .query("work_orders")
        .withIndex("by_org_status_updated", (q) => q.eq("orgId", args.orgId).eq("status", status as "Completada" | "Entregado").gte("updatedAt", args.from))
        .collect(),
    );
    const [rawSales, ...rawOrderGroups] = await Promise.all([salesDone, ...ordersDone]);
    const rawOrders = (rawOrderGroups as Doc<"work_orders">[][]).flat().filter((order) => order.kind !== "cotizacion");

    // Fecha local (AAAA-MM-DD) de una marca de tiempo
    const dateKey = (ts: number) => {
      const d = new Date(ts - offsetMs);
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    };

    const buckets = new Map<string, { ventas: number; ordenes: number }>();
    // Todos los días del rango, aunque no tengan movimiento
    for (let ts = args.from; ts < args.to; ts += 86_400_000) buckets.set(dateKey(ts), { ventas: 0, ordenes: 0 });

    for (const sale of rawSales as Doc<"sales">[]) {
      const b = buckets.get(dateKey(completionDate(sale)));
      if (!b) continue;
      b.ventas = money.add(b.ventas, money.sum((sale.items ?? []).map((i) => i.total)));
    }
    for (const order of rawOrders) {
      const b = buckets.get(dateKey(completionDate(order)));
      if (!b) continue;
      b.ordenes = money.add(b.ordenes, money.sum((order.items ?? []).map((i) => i.total)));
    }

    return Array.from(buckets.entries())
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([date, { ventas, ordenes }]) => ({
        date,
        ventas,
        ordenes,
        total: money.add(ventas, ordenes),
      }));
  },
});
