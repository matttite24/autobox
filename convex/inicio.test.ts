/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
const DAY = 86_400_000;

async function workshop() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "u" });
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const clientId = await ctx.db.insert("clients", { orgId, name: "c", type: "Cliente" });
    return { userId, orgId, clientId };
  });
  return { t, ids, as: t.withIdentity({ subject: `${ids.userId}|s` }) };
}

test("editar una venta o una orden antigua no mueve su ingreso al día de hoy", async () => {
  const { t, ids, as } = await workshop();
  const now = Date.now();
  const before = now - 3 * DAY;
  const item = { id: "a", type: "labor" as const, description: "Trabajo", quantity: 1, unitPrice: 100, total: 100 };
  const { saleId, orderId } = await t.run(async (ctx) => ({
    // Registros sin `completedAt`, como los anteriores a este cambio
    saleId: await ctx.db.insert("sales", {
      orgId: ids.orgId, clientName: "c", status: "Completada", items: [item],
      payments: [{ id: "p", amount: 115, method: "Efectivo", date: before }], createdAt: before, updatedAt: now,
    }),
    orderId: await ctx.db.insert("work_orders", {
      orgId: ids.orgId, clientId: ids.clientId, status: "Entregado", items: [item],
      statusChangedAt: before, createdAt: before, updatedAt: now,
    }),
  }));
  const chart = () => as.query(api.reports.dailyRevenue, { orgId: ids.orgId, from: now - 6 * DAY, to: now + DAY, tzOffset: 0 });
  const day = (ts: number) => new Date(ts).toISOString().slice(0, 10);
  const only = [{ date: day(before), ventas: 100, ordenes: 100, total: 200 }];
  expect((await chart()).filter((row) => row.total > 0)).toEqual(only);

  // Reabrir y volver a completar, o devolver al tablero, conserva el día
  await as.mutation(api.sales.updateStatus, { id: saleId, status: "Pendiente" });
  await as.mutation(api.sales.updateStatus, { id: saleId, status: "Completada" });
  await as.mutation(api.work_orders.updateStatus, { id: orderId, status: "Listo" });
  await as.mutation(api.work_orders.updateStatus, { id: orderId, status: "Entregado" });
  expect((await chart()).filter((row) => row.total > 0)).toEqual(only);
});

test("las cotizaciones no avisan como órdenes sin iniciar y la caja cerrada cuenta como primer paso", async () => {
  const { t, ids, as } = await workshop();
  const old = Date.now() - DAY;
  await t.run(async (ctx) => {
    const order = { orgId: ids.orgId, clientId: ids.clientId, status: "Pendiente" as const, createdAt: old, updatedAt: old };
    await ctx.db.insert("work_orders", { ...order, number: 1, kind: "cotizacion" });
    await ctx.db.insert("work_orders", { ...order, number: 2 });
    await ctx.db.insert("cash_sessions", { orgId: ids.orgId, openingAmount: 0, openedAt: old, closedAt: old, status: "closed" });
  });
  const notices = await as.query(api.notifications.get, { orgId: ids.orgId });
  expect(notices.filter((n) => n.kind === "orden_sin_iniciar").map((n) => n.description)).toEqual([expect.stringContaining("#2")]);
  expect((await as.query(api.onboarding.getStatus, { orgId: ids.orgId })).hasCashSession).toBe(true);
});

test("una orden completada sin facturar solo deja cambiar el texto de una línea", async () => {
  const { t, ids, as } = await workshop();
  const item = { id: "a", type: "labor" as const, description: "Trabajo", quantity: 1, unitPrice: 100, total: 100 };
  const id = await t.run((ctx) => ctx.db.insert("work_orders", { orgId: ids.orgId, clientId: ids.clientId, status: "Completada", items: [item], createdAt: 0, updatedAt: 0 }));
  const change = (extra: { description?: string; quantity?: number }) => as.mutation(api.work_orders.changeItems, { id, change: { op: "update", id: "a", ...extra } });

  await change({ description: "Cambio de caja" });
  expect((await t.run((ctx) => ctx.db.get(id)))!.items).toEqual([{ ...item, description: "Cambio de caja" }]);
  await expect(change({ description: "Otro", quantity: 2 })).rejects.toThrow("completada");
  await t.run((ctx) => ctx.db.patch(id, { facturacionStatus: "enviada" }));
  await expect(change({ description: "Otro" })).rejects.toThrow("factura");
});
