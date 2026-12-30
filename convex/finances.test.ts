/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

/** Taller con banco, red de cobro, caja abierta y una orden de $115 (IVA incluido). */
async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "u" });
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const stamp = { createdAt: 0, updatedAt: 0 };
    const bankId = await ctx.db.insert("banks", { orgId, name: "Banco", currentBalance: 0, status: "Activo", ...stamp });
    const networkId = await ctx.db.insert("payment_networks", { orgId, name: "Red", commissionRate: 5, currentBalance: 0, status: "Activo", ...stamp });
    const clientId = await ctx.db.insert("clients", { orgId, name: "c", type: "Cliente" });
    const vehicleId = await ctx.db.insert("vehicles", { orgId, clientId, plate: "A", make: "M", model: "X" });
    await ctx.db.insert("cash_sessions", { orgId, openingAmount: 100, openedAt: Date.now(), status: "open" });
    return { userId, orgId, bankId, networkId, clientId, vehicleId };
  });
  const as = t.withIdentity({ subject: `${ids.userId}|s` });
  const orderId = await as.mutation(api.work_orders.create, {
    orgId: ids.orgId, clientId: ids.clientId, vehicleId: ids.vehicleId, symptoms: "", inspection: "",
  });
  await as.mutation(api.work_orders.changeItems, { id: orderId, change: { op: "add", item: bare } });

  type Method = "Efectivo" | "Tarjeta" | "Transferencia";
  /** Deja la orden con exactamente estos cobros, quitando y registrando de uno en uno. */
  const pay = async (payments: [id: string, amount: number][], method: Method = "Transferencia") => {
    const current = (await t.run((ctx) => ctx.db.get(orderId)))!.payments ?? [];
    for (const old of current) {
      if (!payments.some(([id, amount]) => id === old.id && amount === old.amount)) {
        await as.mutation(api.work_orders.removePayment, { id: orderId, paymentId: old.id });
      }
    }
    for (const [id, amount] of payments) {
      await as.mutation(api.work_orders.addPayment, {
        id: orderId,
        payment: {
          id, amount, method, date: 1,
          ...(method === "Transferencia" ? { bankId: ids.bankId } : {}),
          ...(method === "Efectivo" ? {} : { reference: "001" }),
          ...(method === "Tarjeta" ? { networkId: ids.networkId } : {}),
        },
      });
    }
  };
  const bank = async () => (await t.run((ctx) => ctx.db.get(ids.bankId)))!.currentBalance;
  const network = async () => (await t.run((ctx) => ctx.db.get(ids.networkId)))!.currentBalance;
  const totals = async () => (await as.query(api.finances.getDashboard, { orgId: ids.orgId })).totals;
  const rows = () => t.run((ctx) => ctx.db.query("finance_transactions").collect());
  /** Cierra la caja contando lo que hay y abre otra. */
  const nextCashSession = async () => {
    await as.mutation(api.finances.closeCashSession, { orgId: ids.orgId, closingAmount: 150 });
    await as.mutation(api.finances.openCashSession, { orgId: ids.orgId, openingAmount: 100, openingDate: 2, openedBy: "u" });
  };
  return { t, as, orderId, pay, bank, network, totals, rows, nextCashSession, ...ids };
}

const line = { id: "l", type: "service" as const, description: "Trabajo", quantity: 1, unitPrice: 100, total: 100 };
const { total: _total, ...bare } = line;

describe("quitar o anular pagos", () => {
  test("un cobro en efectivo quitado no resta dos veces en la caja", async () => {
    const s = await setup();
    await s.pay([["p1", 50]], "Efectivo");
    await s.pay([], "Efectivo");
    expect(await s.totals()).toMatchObject({ efectivo: 0, closing: 0, ingresos: 0, gastos: 0 });
    expect((await s.rows()).map((r) => r.status)).toEqual(["Anulada"]);
  });

  test("dos abonos del mismo monto devuelven los dos el saldo del banco", async () => {
    const s = await setup();
    await s.pay([["p1", 50], ["p2", 50]]);
    expect(await s.bank()).toBe(100);
    await s.pay([]);
    expect(await s.bank()).toBe(0);
    expect(await s.totals()).toMatchObject({ transferencia: 0, ingresos: 0, gastos: 0 });
  });

  test("registrar de nuevo el mismo monto y volver a quitarlo deja el banco en cero", async () => {
    const s = await setup();
    for (const id of ["p1", "p2"]) {
      await s.pay([[id, 50]]);
      await s.pay([]);
      expect(await s.bank()).toBe(0);
    }
  });

  test("tarjeta: la red de cobro recupera el neto", async () => {
    const s = await setup();
    await s.pay([["p1", 50], ["p2", 50]], "Tarjeta");
    expect(await s.network()).toBe(95);
    await s.pay([], "Tarjeta");
    expect(await s.network()).toBe(0);
  });

  test("efectivo de una caja cerrada: la devolución sale de la caja actual, una sola vez", async () => {
    const s = await setup();
    await s.pay([["p1", 50]], "Efectivo");
    const original = (await s.rows())[0];
    await s.nextCashSession();
    const before = (await s.totals()).closing;

    await s.pay([], "Efectivo");
    expect((await s.totals()).closing).toBe(before - 50);
    expect((await s.t.run((ctx) => ctx.db.get(original._id)))!.status).toBe("Confirmada");
    await expect(s.as.mutation(internal.finances.reverseTransaction, { transactionId: original._id })).rejects.toThrow("ya fue anulado");

    // La orden ya movió dinero: no se elimina
    await expect(s.as.mutation(api.work_orders.remove, { id: s.orderId })).rejects.toThrow("anúlala");
  });

  test("tras devolver efectivo de una caja cerrada se puede registrar otra vez el mismo pago", async () => {
    const s = await setup();
    await s.pay([["p1", 50]], "Efectivo");
    await s.nextCashSession();
    const before = (await s.totals()).closing;
    await s.pay([], "Efectivo");
    await s.pay([["p1", 50]], "Efectivo");
    expect((await s.totals()).closing).toBe(before);
    await s.pay([], "Efectivo");
    expect((await s.totals()).closing).toBe(before - 50);
  });

  test("las reversas guardadas antes de este cambio no se vuelven a reversar", async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      const base = {
        orgId: s.orgId, kind: "Cobro" as const, method: "Transferencia" as const, bankId: s.bankId,
        amount: 50, source: "Orden de trabajo", sourceModule: "ordenes" as const, sourceId: String(s.orderId),
        paymentId: "viejo", confirmedAt: 1, createdAt: 1, updatedAt: 1,
      };
      await ctx.db.insert("finance_transactions", { ...base, flow: "Ingreso", description: "Cobro de orden #0001", status: "Anulada" });
      await ctx.db.insert("finance_transactions", { ...base, flow: "Salida", description: "Reversa de: Cobro de orden #0001", status: "Confirmada" });
      await ctx.db.patch(s.orderId, { payments: [{ id: "viejo", amount: 50, method: "Transferencia", bankId: s.bankId, date: 1 }] });
    });
    await s.as.mutation(api.work_orders.removePayment, { id: s.orderId, paymentId: "viejo" });
    expect(await s.bank()).toBe(0);
    expect(await s.rows()).toHaveLength(2);
  });

  test("ventas: dos cobros iguales quitados", async () => {
    const s = await setup();
    const id: Id<"sales"> = await s.as.mutation(api.sales.create, { orgId: s.orgId, clientName: "x" });
    await s.as.mutation(api.sales.changeItems, { id, change: { op: "add", item: bare } });
    const payment = { amount: 50, method: "Transferencia" as const, bankId: s.bankId, reference: "001", date: 1 };
    for (const pid of ["a", "b"]) await s.as.mutation(api.sales.addPayment, { id, payment: { id: pid, ...payment } });
    await expect(s.as.mutation(api.sales.remove, { id })).rejects.toThrow("anúlala");
    for (const paymentId of ["a", "b"]) await s.as.mutation(api.sales.removePayment, { id, paymentId });
    expect(await s.bank()).toBe(0);
  });

  test("compras: anular con dos pagos iguales devuelve ambos", async () => {
    const s = await setup();
    const supplierId = await s.t.run((ctx) => ctx.db.insert("clients", { orgId: s.orgId, name: "p", type: "Proveedor" }));
    const id = await s.as.mutation(api.purchases.create, {
      orgId: s.orgId, supplierId, supplierName: "p", issueDate: 1,
      items: [{ id: "i", description: "d", quantity: 1, unitCost: 100, total: 100 }],
    });
    for (let i = 0; i < 2; i++) await s.as.mutation(api.purchases.addPayment, { id, amount: 50, method: "Transferencia", bankId: s.bankId });
    expect(await s.bank()).toBe(-100);
    await s.as.mutation(api.purchases.cancel, { id });
    expect(await s.bank()).toBe(0);
  });
});
