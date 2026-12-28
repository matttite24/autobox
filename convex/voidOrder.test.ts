/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

/** Orden de $115 cobrada en efectivo, con caja abierta. */
async function paidOrder() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "u" });
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const clientId = await ctx.db.insert("clients", { orgId, name: "c", type: "Cliente" });
    const vehicleId = await ctx.db.insert("vehicles", { orgId, clientId, plate: "A", make: "M", model: "X" });
    await ctx.db.insert("cash_sessions", { orgId, openingAmount: 0, openedAt: Date.now(), status: "open" });
    return { userId, orgId, clientId, vehicleId };
  });
  const as = t.withIdentity({ subject: `${ids.userId}|s` });
  const id = await as.mutation(api.work_orders.create, {
    orgId: ids.orgId, clientId: ids.clientId, vehicleId: ids.vehicleId, symptoms: "", inspection: "",
  });
  await as.mutation(api.work_orders.changeItems, {
    id, change: { op: "add", item: { id: "a", type: "labor", description: "Trabajo", quantity: 1, unitPrice: 100 } },
  });
  await as.mutation(api.work_orders.addPayment, { id, payment: { id: "p", amount: 115, method: "Efectivo", date: 1 } });
  return { t, as, id };
}

const confirmed = (t: ReturnType<typeof convexTest>) =>
  t.run(async (ctx) => (await ctx.db.query("finance_transactions").collect()).filter((tx) => tx.status === "Confirmada"));
const events = (t: ReturnType<typeof convexTest>) =>
  t.run(async (ctx) => (await ctx.db.query("work_order_events").collect()).map((event) => event.text));

test("anular una orden cobrada deja constancia y no toca el dinero", async () => {
  const { t, as, id } = await paidOrder();
  await as.mutation(api.work_orders.updateStatus, { id, status: "Cancelada" });

  expect(await confirmed(t)).toHaveLength(1);
  expect(await events(t)).toContain("Anulada con cobros por $115.00: la devolución se hace a mano y se registra en Finanzas");
  await expect(as.mutation(api.work_orders.removePayment, { id, paymentId: "p" })).rejects.toThrow("constancia");
  await expect(as.mutation(api.work_orders.remove, { id })).rejects.toThrow("constancia");
  expect(await confirmed(t)).toHaveLength(1);
});

test("anular una orden facturada se permite y avisa de la factura", async () => {
  const { t, as, id } = await paidOrder();
  await t.run((ctx) => ctx.db.patch(id, { facturacionStatus: "enviada" }));
  await as.mutation(api.work_orders.updateStatus, { id, status: "Cancelada" });

  expect((await t.run((ctx) => ctx.db.get(id)))?.status).toBe("Cancelada");
  expect(await events(t)).toContain("Anulada estando facturada: falta anular la factura en el SRI o emitir una nota de crédito");
});
