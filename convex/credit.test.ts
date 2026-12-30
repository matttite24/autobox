/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
const DAY = 86400000;

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "u" });
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const clientId = await ctx.db.insert("clients", { orgId, name: "Institución", type: "Cliente" });
    const bankId = await ctx.db.insert("banks", { orgId, name: "B", currentBalance: 0, status: "Activo", createdAt: 1, updatedAt: 1 });
    const orderId = await ctx.db.insert("work_orders", {
      orgId, number: 1, clientId, status: "Entregado", createdAt: Date.now(), updatedAt: Date.now(),
      items: [{ id: "i", type: "labor", description: "Trabajo", quantity: 1, unitPrice: 100, total: 100 }],
    });
    return { userId, orgId, orderId, bankId };
  });
  const as = t.withIdentity({ subject: `${ids.userId}|s` });
  const close = (dueDate?: number) =>
    as.mutation(api.work_orders.updateStatus, { id: ids.orderId, status: "Completada", credit: dueDate === undefined ? undefined : { dueDate } });
  /** Deja la orden con estos cobros: quita los que sobran y registra los nuevos. */
  const pay = async (amounts: number[]) => {
    const current = (await t.run((ctx) => ctx.db.get(ids.orderId)))!.payments ?? [];
    for (const old of current.slice(amounts.length)) await as.mutation(api.work_orders.removePayment, { id: ids.orderId, paymentId: old.id });
    for (const [i, amount] of amounts.entries()) {
      await as.mutation(api.work_orders.addPayment, {
        id: ids.orderId,
        payment: { id: `p${i}`, amount, method: "Transferencia" as const, bankId: ids.bankId, reference: "001", date: 1 },
      });
    }
  };
  const order = () => t.run((ctx) => ctx.db.get(ids.orderId));
  const alerts = async () => (await as.query(api.notifications.get, { orgId: ids.orgId })).filter((n) => n.kind === "credito");
  return { t, as, close, pay, order, alerts, ...ids };
}

describe("órdenes a crédito", () => {
  test("con saldo solo se cierra indicando una fecha límite válida", async () => {
    const s = await setup();
    await expect(s.close()).rejects.toThrow(/saldo pendiente/);
    await expect(s.close(Date.now() - 2 * DAY)).rejects.toThrow(/anterior a hoy/);
    await s.close(Date.now() + 30 * DAY);
    expect(await s.order()).toMatchObject({ status: "Completada", credit: { grantedBy: s.userId } });
  });

  test("al cobrar todo queda pagado, y vuelve a deber si se quita el cobro", async () => {
    const s = await setup();
    await s.close(Date.now());
    expect(await s.alerts()).toHaveLength(1);
    await s.pay([115]);
    expect((await s.order())?.credit?.paidAt).toBeDefined();
    expect(await s.alerts()).toHaveLength(0);
    await s.pay([]);
    expect((await s.order())?.credit?.paidAt).toBeUndefined();
    expect(await s.alerts()).toHaveLength(1);
  });

  test("un crédito lejano no avisa todavía", async () => {
    const s = await setup();
    await s.close(Date.now() + 30 * DAY);
    expect(await s.alerts()).toHaveLength(0);
  });

  test("al devolverla al tablero se quita el crédito", async () => {
    const s = await setup();
    await s.close(Date.now() + DAY);
    await s.as.mutation(api.work_orders.updateStatus, { id: s.orderId, status: "Entregado" });
    expect((await s.order())?.credit).toBeUndefined();
    await expect(s.close()).rejects.toThrow(/saldo pendiente/);
  });
});
