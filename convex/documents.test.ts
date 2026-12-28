/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import type { FunctionArgs } from "convex/server";
import { describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

const labor = (id: string, unitPrice = 100) => ({ id, type: "labor" as const, description: `Trabajo ${id}`, quantity: 1, unitPrice });
const cash = (id: string, amount: number) => ({ id, amount, method: "Efectivo" as const, date: 1 });

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "u" });
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    await ctx.db.insert("organization_settings", { orgId, commercialName: "o", taxRate: 15, zeroTaxRate: 0, roundingMode: "none", currency: "USD", enabledPaymentMethods: ["Efectivo"], profitPlans: [], createdAt: 0, updatedAt: 0 });
    const clientId = await ctx.db.insert("clients", { orgId, name: "Ana", type: "Cliente" });
    const vehicleId = await ctx.db.insert("vehicles", { orgId, clientId, plate: "S/N", make: "M", model: "X" });
    await ctx.db.insert("cash_sessions", { orgId, openingAmount: 0, openedAt: Date.now(), status: "open" });
    return { userId, orgId, clientId, vehicleId };
  });
  const as = t.withIdentity({ subject: `${ids.userId}|s` });
  const id = await as.mutation(api.work_orders.create, { orgId: ids.orgId, clientId: ids.clientId, vehicleId: ids.vehicleId, symptoms: "", inspection: "" });
  const change = (change: FunctionArgs<typeof api.work_orders.changeItems>["change"]) => as.mutation(api.work_orders.changeItems, { id, change });
  const order = async () => (await t.run((ctx) => ctx.db.get(id)))!;
  return { t, as, id, change, order, ...ids };
}

describe("cambios de uno en uno", () => {
  test("dos personas añadiendo a la vez conservan ambos ítems y ambos cobros", async () => {
    const s = await setup();
    await s.change({ op: "add", item: labor("a") });
    await s.change({ op: "add", item: labor("b", 50) });
    await s.as.mutation(api.work_orders.addPayment, { id: s.id, payment: cash("p1", 20) });
    await s.as.mutation(api.work_orders.addPayment, { id: s.id, payment: cash("p2", 30) });
    const order = await s.order();
    expect(order.items?.map((item) => item.total)).toEqual([100, 50]);
    expect(order.payments?.map((payment) => payment.id)).toEqual(["p1", "p2"]);
  });

  test("un reenvío no duplica el cobro ni el ítem", async () => {
    const s = await setup();
    for (let i = 0; i < 2; i++) await s.change({ op: "add", item: labor("a") });
    for (let i = 0; i < 2; i++) await s.as.mutation(api.work_orders.addPayment, { id: s.id, payment: cash("p", 20) });
    expect((await s.order()).items).toHaveLength(1);
    expect(await s.t.run((ctx) => ctx.db.query("finance_transactions").collect())).toHaveLength(1);
  });

  test("no se cambia un ítem que otro ya quitó", async () => {
    const s = await setup();
    await expect(s.change({ op: "update", id: "x", quantity: 2 })).rejects.toThrow("ya no está");
  });
});

describe("documentos cerrados", () => {
  test("el total no puede quedar bajo lo cobrado", async () => {
    const s = await setup();
    await s.change({ op: "add", item: labor("a") });
    await s.as.mutation(api.work_orders.addPayment, { id: s.id, payment: cash("p", 115) });
    await expect(s.change({ op: "remove", id: "a" })).rejects.toThrow("por debajo");
    await s.change({ op: "add", item: labor("b") });
    expect((await s.order()).items).toHaveLength(2);
  });

  test("completada, facturada o anulada ya no cambian de ítems", async () => {
    const s = await setup();
    await s.change({ op: "add", item: labor("a") });
    await s.as.mutation(api.work_orders.addPayment, { id: s.id, payment: cash("p", 115) });
    await s.as.mutation(api.work_orders.updateStatus, { id: s.id, status: "Completada" });
    await expect(s.change({ op: "add", item: labor("b") })).rejects.toThrow("completada");
    await expect(s.as.mutation(api.work_orders.removePayment, { id: s.id, paymentId: "p" })).rejects.toThrow("completada");

    await s.t.run((ctx) => ctx.db.patch(s.id, { facturacionStatus: "enviada" }));
    await expect(s.change({ op: "add", item: labor("b") })).rejects.toThrow("factura");
    const other = await s.as.mutation(api.clients.create, { orgId: s.orgId, roles: ["Cliente"], name: "Luis" });
    await expect(
      s.as.mutation(api.work_orders.updateDetails, { id: s.id, clientId: other, vehicleId: s.vehicleId, symptoms: "", inspection: "" }),
    ).rejects.toThrow("factura");

    await s.as.mutation(api.work_orders.updateStatus, { id: s.id, status: "Cancelada" });
    await expect(s.as.mutation(api.work_orders.updateStatus, { id: s.id, status: "Pendiente" })).rejects.toThrow("reactivar");
  });
});

describe("IVA de cada documento", () => {
  test("cambiar la tasa no altera lo ya creado, ni siquiera lo que no la tenía guardada", async () => {
    vi.useFakeTimers();
    const s = await setup();
    expect((await s.order()).taxRate).toBe(15);
    const old = await s.t.run((ctx) =>
      ctx.db.insert("sales", { orgId: s.orgId, number: 1, clientName: "x", status: "Pendiente", createdAt: 1, updatedAt: 1 }),
    );

    await s.t.run(async (ctx) => {
      const settings = (await ctx.db.query("organization_settings").first())!;
      await ctx.scheduler.runAfter(0, internal.maintenance.stampTaxRates, { orgId: s.orgId, taxRate: settings.taxRate, zeroTaxRate: 0 });
      await ctx.db.patch(settings._id, { taxRate: 12 });
    });
    await s.t.finishAllScheduledFunctions(vi.runAllTimers);
    vi.useRealTimers();

    expect((await s.t.run((ctx) => ctx.db.get(old)))?.taxRate).toBe(15);
    await s.change({ op: "add", item: labor("a") });
    // Con la tasa nueva el total sería $112: el cobro de $115 sigue siendo válido
    await s.as.mutation(api.work_orders.addPayment, { id: s.id, payment: cash("p", 115) });
    const next = await s.as.mutation(api.sales.create, { orgId: s.orgId, clientName: "y" });
    expect((await s.t.run((ctx) => ctx.db.get(next)))?.taxRate).toBe(12);
  });
});

test("varios vehículos pueden quedar sin placa", async () => {
  const s = await setup();
  await s.as.mutation(api.vehicles.create, { orgId: s.orgId, clientId: s.clientId, plate: "S/N", make: "N", model: "Y" });
  await s.as.mutation(api.vehicles.create, { orgId: s.orgId, clientId: s.clientId, plate: "s/n", make: "Z", model: "W" });
  expect(await s.t.run((ctx) => ctx.db.query("vehicles").collect())).toHaveLength(3);
});
