import { v } from "convex/values";
import { query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireDocAccess } from "./access";
import { STATUS_NAMES } from "./lib/orderLog";
import * as money from "./lib/money";

type Row = { key: string; at: number; text: string; userId?: Id<"users">; when?: number };

/** Lo anotado en la bitácora más lo que se puede saber por las fechas que ya guardaba el sistema. */
export const list = query({
  args: { id: v.id("work_orders") },
  handler: async (ctx, args) => {
    const { doc: order } = await requireDocAccess(ctx, "work_orders", args.id);
    const events = await ctx.db.query("work_order_events").withIndex("by_order", (q) => q.eq("orderId", args.id)).collect();
    const rows: Row[] = events.map((e) => ({ key: e._id, at: e.at, text: e.text, userId: e.userId, when: e.when }));
    // Desde aquí todo queda anotado: lo anterior se reconstruye
    const since = events.length ? Math.min(...events.map((e) => e.at)) : Infinity;
    const complete = events.some((e) => e.kind === "creada");

    if (!complete) {
      const name = order.kind === "cotizacion" ? "Cotización creada" : "Orden creada";
      rows.push({ key: "creada", at: order.createdAt, text: order.legacyNumber ? `${name} (venía de ${order.legacyNumber})` : name });
    }

    if (order.statusChangedAt && order.statusChangedAt < since && order.statusChangedAt !== order.createdAt) {
      rows.push({ key: "estado", at: order.statusChangedAt, text: `Estado: ${STATUS_NAMES[order.status]}` });
    }

    const logged = new Set(events.map((e) => e.ref).filter(Boolean));
    for (const payment of order.payments ?? []) {
      if (!logged.has(payment.id)) rows.push({ key: `pago-${payment.id}`, at: payment.date, text: `Cobro de ${money.format(payment.amount)} (${payment.method})` });
    }

    const movements = await ctx.db.query("inventory_movements").withIndex("by_source", (q) => q.eq("sourceId", String(order._id))).collect();
    for (const movement of movements) {
      if (movement.createdAt >= since) continue;
      const product = await ctx.db.get(movement.inventoryId);
      const action = movement.delta < 0 ? "Salida de inventario" : "Devolución a inventario";
      rows.push({ key: movement._id, at: movement.createdAt, text: `${action}: ${Math.abs(movement.delta)} × ${product?.name ?? "Producto eliminado"}` });
    }

    const invoices = await ctx.db.query("countelseg_invoices").withIndex("by_source", (q) => q.eq("sourceId", String(order._id))).collect();
    for (const invoice of invoices) {
      const number = invoice.numero ? ` ${invoice.serie ?? ""}-${invoice.numero}` : "";
      const test = invoice.ambiente === "PRUEBAS" ? " de prueba" : "";
      rows.push({ key: invoice._id, at: invoice._creationTime, text: `Factura electrónica${test}${number} enviada` });
    }

    const names = new Map<Id<"users">, string>();
    for (const userId of new Set(rows.flatMap((row) => (row.userId ? [row.userId] : [])))) {
      const user = await ctx.db.get(userId);
      const name = (user?.name || user?.email || "").split("@")[0];
      if (name) names.set(userId, name);
    }

    return {
      /** Falso en órdenes anteriores a la bitácora: puede faltar detalle. */
      complete,
      rows: rows
        .sort((a, b) => b.at - a.at)
        .map(({ userId, ...row }) => ({ ...row, user: userId ? names.get(userId) : undefined })),
    };
  },
});
