/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "u" });
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const clientId = await ctx.db.insert("clients", { orgId, name: "Ana", type: "Cliente" });
    const workerId = await ctx.db.insert("clients", { orgId, name: "Luis", type: "Trabajador" });
    return { userId, orgId, clientId, workerId };
  });
  return { t, as: t.withIdentity({ subject: `${ids.userId}|s` }), ...ids };
}

test("el perfil de una persona recién eliminada no da error", async () => {
  const { as, clientId } = await setup();
  await as.mutation(api.clients.remove, { id: clientId });
  expect(await as.query(api.clients.getById, { id: clientId })).toBeNull();
  expect(await as.query(api.clients.getProfileStats, { id: clientId })).toBeNull();
  expect(await as.query(api.legacyOrders.byClient, { clientId })).toEqual([]);
});

test("un cobro de más en una venta no tapa la deuda de otra, y se cuentan todas", async () => {
  const { t, as, orgId, clientId } = await setup();
  const item = { id: "a", type: "labor" as const, description: "x", quantity: 1, unitPrice: 100, total: 100 };
  await t.run(async (ctx) => {
    for (let i = 0; i < 101; i++) {
      await ctx.db.insert("sales", {
        orgId, clientId, clientName: "Ana", status: "Completada", createdAt: i, updatedAt: i, items: [item],
        payments: i === 0 ? [{ id: "p", amount: 500, method: "Efectivo", date: 1 }] : [],
      });
    }
  });
  const stats = await as.query(api.clients.getProfileStats, { id: clientId });
  expect(stats?.sales).toBe(101);
  expect(stats?.balance).toBe(11500);
});

test("no se elimina un técnico con órdenes, y la lista va por páginas", async () => {
  const { t, as, orgId, clientId, workerId } = await setup();
  await t.run((ctx) => ctx.db.insert("work_orders", { orgId, clientId, assignedWorkerId: workerId, status: "Completada", createdAt: 1, updatedAt: 1 }));
  await expect(as.mutation(api.clients.remove, { id: workerId })).rejects.toThrow("técnico");
  const page = await as.query(api.clients.page, { orgId, search: "", page: 2, size: 1 });
  expect(page.total).toBe(2);
  expect(page.rows).toHaveLength(1);
});

test("no se elimina a quien tiene ventas o citas, aunque ya no tenga el rol de cliente", async () => {
  const { t, as, orgId, clientId, workerId } = await setup();
  await t.run(async (ctx) => {
    await ctx.db.insert("sales", { orgId, clientId, clientName: "Ana", status: "Cancelada", items: [], createdAt: 0, updatedAt: 0 });
    await ctx.db.patch(clientId, { type: "Proveedor", roles: ["Proveedor"] });
    await ctx.db.insert("appointments", { orgId, clientId: workerId, date: "2026-01-01", clientName: "Luis", reason: "x", status: "pendiente" });
  });
  await expect(as.mutation(api.clients.remove, { id: clientId })).rejects.toThrow("ventas");
  await expect(as.mutation(api.clients.remove, { id: workerId })).rejects.toThrow("citas");
});
