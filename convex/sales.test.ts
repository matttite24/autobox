/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

/** Venta de $115 cobrada en efectivo, con caja abierta. */
async function paidSale() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "u" });
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const clientId = await ctx.db.insert("clients", { orgId, name: "Ana", type: "Cliente" });
    await ctx.db.insert("cash_sessions", { orgId, openingAmount: 0, openedAt: Date.now(), status: "open" });
    return { userId, orgId, clientId };
  });
  const as = t.withIdentity({ subject: `${ids.userId}|s` });
  const id = await as.mutation(api.sales.create, { orgId: ids.orgId, clientName: "Consumidor Final" });
  await as.mutation(api.sales.changeItems, {
    id, change: { op: "add", item: { id: "a", type: "labor", description: "Trabajo", quantity: 1, unitPrice: 100 } },
  });
  await as.mutation(api.sales.addPayment, { id, payment: { id: "p", amount: 115, method: "Efectivo", date: 1 } });
  const list = (status: "Todas" | "SinFacturar", search = "") =>
    as.query(api.sales.history, { orgId: ids.orgId, status, search, page: 1, size: 20 });
  return { t, as, id, list, ...ids };
}

const confirmed = (t: ReturnType<typeof convexTest>) =>
  t.run(async (ctx) => (await ctx.db.query("finance_transactions").collect()).filter((tx) => tx.status === "Confirmada"));

test("una venta facturada se puede anular pero no eliminar, reabrir ni cambiar de cliente", async () => {
  const { t, as, id, clientId } = await paidSale();
  await as.mutation(api.sales.updateStatus, { id, status: "Completada" });
  await t.run((ctx) => ctx.db.patch(id, { facturacionStatus: "enviando" }));

  await expect(as.mutation(api.sales.updateStatus, { id, status: "Pendiente" })).rejects.toThrow("factura");
  await expect(as.mutation(api.sales.remove, { id })).rejects.toThrow("factura");
  await expect(as.mutation(api.sales.updateClient, { id, clientId, clientName: "" })).rejects.toThrow("factura");
  await as.mutation(api.sales.updateStatus, { id, status: "Cancelada" });
});

test("anular una venta cobrada deja constancia y no toca el dinero", async () => {
  const { t, as, id } = await paidSale();
  await as.mutation(api.sales.updateStatus, { id, status: "Cancelada" });

  await expect(as.mutation(api.sales.removePayment, { id, paymentId: "p" })).rejects.toThrow("constancia");
  await expect(as.mutation(api.sales.remove, { id })).rejects.toThrow("constancia");
  expect(await confirmed(t)).toHaveLength(1);
});

test("la venta de Consumidor Final puede pasar a nombre de un cliente", async () => {
  const { as, id, clientId } = await paidSale();
  await as.mutation(api.sales.updateClient, { id, clientId, clientName: "cualquiera" });
  expect((await as.query(api.sales.getById, { id }))?.clientName).toBe("Ana");
});

test("la lista filtra las que faltan facturar y encuentra por número", async () => {
  const { as, id, list } = await paidSale();
  expect((await list("SinFacturar")).total).toBe(0);
  await as.mutation(api.sales.updateStatus, { id, status: "Completada" });
  expect((await list("SinFacturar")).total).toBe(1);
  for (const search of ["1", "#1", "VTA-0001", "trabajo"]) expect((await list("Todas", search)).total).toBe(1);
});

test("una venta sin productos no se puede completar", async () => {
  const { as, orgId } = await paidSale();
  const empty = await as.mutation(api.sales.create, { orgId, clientName: "Consumidor Final" });
  await expect(as.mutation(api.sales.updateStatus, { id: empty, status: "Completada" })).rejects.toThrow("vacía");
});
