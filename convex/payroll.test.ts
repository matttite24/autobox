/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

/** Taller con banco, caja abierta y un trabajador activo de $500. */
async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "u" });
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const bankId = await ctx.db.insert("banks", { orgId, name: "Banco", currentBalance: 1000, status: "Activo", createdAt: 0, updatedAt: 0 });
    const workerId = await ctx.db.insert("clients", { orgId, name: "Ana", type: "Trabajador", employmentStatus: "Activo", baseSalary: 500 });
    return { userId, orgId, bankId, workerId };
  });
  const as = t.withIdentity({ subject: `${ids.userId}|s` });
  await as.mutation(api.finances.openCashSession, { orgId: ids.orgId, openingAmount: 1000, openingDate: 1, openedBy: "u" });
  const bank = async (id = ids.bankId) => (await t.run((ctx) => ctx.db.get(id)))!.currentBalance;
  const totals = async () => (await as.query(api.finances.getDashboard, { orgId: ids.orgId })).totals;
  const advance = (amount: number, confirmedAt?: number, workerId = ids.workerId) =>
    as.mutation(api.finances.createTransaction, {
      orgId: ids.orgId, kind: "Anticipo", flow: "Salida", method: "Efectivo", amount, description: "Anticipo", source: "Caja diaria", workerId, confirmedAt,
    });
  const run = (periodMonth = 3) => as.mutation(api.payroll.createRun, { orgId: ids.orgId, periodYear: 2026, periodMonth });
  const details = async (runId: Awaited<ReturnType<typeof run>>) => (await as.query(api.payroll.getRunDetails, { runId }))!;
  const only = async (runId: Awaited<ReturnType<typeof run>>) => (await details(runId)).payments[0];
  const load = async (runId: Awaited<ReturnType<typeof run>>) => {
    const payment = await only(runId);
    await as.mutation(api.payroll.toggleAdvanceSelection, { paymentId: payment._id, advanceId: payment.advances[0]._id, selected: true });
  };
  const pay = async (runId: Awaited<ReturnType<typeof run>>, method: "Efectivo" | "Transferencia" = "Transferencia") =>
    as.mutation(api.payroll.payPayment, {
      paymentId: (await only(runId))._id, method, paidAt: 1, ...(method === "Transferencia" ? { bankId: ids.bankId } : {}),
    });
  return { t, as, bank, totals, advance, run, details, only, load, pay, ...ids };
}

const march = Date.UTC(2026, 2, 10);

describe("nómina", () => {
  test("flujo completo: anticipo, ingreso, descuento y pago por banco", async () => {
    const s = await setup();
    await s.advance(100, march);
    const runId = await s.run();
    const { _id } = await s.only(runId);
    await s.load(runId);
    await s.as.mutation(api.payroll.addAdjustment, { paymentId: _id, kind: "Ingreso", concept: "Bono", amount: 50 });
    await s.as.mutation(api.payroll.addAdjustment, { paymentId: _id, kind: "Descuento", concept: "Multa", amount: 20 });
    expect((await s.only(runId)).netAmount).toBe(430);
    await s.as.mutation(api.payroll.confirmRun, { runId });
    await s.pay(runId);
    expect(await s.bank()).toBe(570);
    const { run, payments } = await s.details(runId);
    expect([run.status, payments[0].status, payments[0].advances[0].status]).toEqual(["Pagado", "Pagado", "Aplicado"]);
  });

  test("se puede revertir el último pago: el lote vuelve a Confirmado", async () => {
    const s = await setup();
    const runId = await s.run();
    await s.as.mutation(api.payroll.confirmRun, { runId });
    await s.pay(runId);
    await s.as.mutation(api.payroll.undoPaidPayment, { paymentId: (await s.only(runId))._id });
    const { run, payments } = await s.details(runId);
    expect([run.status, payments[0].status, await s.bank()]).toEqual(["Confirmado", "Confirmado", 1000]);
  });

  test("un anticipo no se descuenta en dos meses", async () => {
    const s = await setup();
    await s.advance(100, march);
    const first = await s.run(3);
    const second = await s.run(4);
    await s.load(first);
    await s.load(second);
    await s.as.mutation(api.payroll.confirmRun, { runId: first });
    await expect(s.as.mutation(api.payroll.confirmRun, { runId: second })).rejects.toThrow(/anticipo/i);
  });

  test("anular un anticipo cargado en un borrador lo quita del borrador", async () => {
    const s = await setup();
    const txId = await s.advance(100, march);
    const runId = await s.run();
    await s.load(runId);
    await s.as.mutation(api.finances.annulMovement, { transactionId: txId });
    expect(await s.only(runId)).toMatchObject({ advanceAmount: 0, netAmount: 500, advances: [] });
    await s.as.mutation(api.payroll.confirmRun, { runId });
  });

  test("revertir un pago de una caja ya cerrada no cambia ese cierre", async () => {
    const s = await setup();
    await s.advance(100, march); // deja la nómina sin cerrarse al pagar: hay dos trabajadores
    await s.t.run((ctx) => ctx.db.insert("clients", { orgId: s.orgId, name: "Zoe", type: "Trabajador", employmentStatus: "Activo", baseSalary: 300 }));
    const runId = await s.run();
    await s.as.mutation(api.payroll.confirmRun, { runId });
    await s.pay(runId, "Efectivo");
    await s.as.mutation(api.finances.closeCashSession, { orgId: s.orgId, closingAmount: 400 });
    await s.as.mutation(api.finances.openCashSession, { orgId: s.orgId, openingAmount: 400, openingDate: 2, openedBy: "u" });
    const paid = (await s.details(runId)).payments.find((p) => p.status === "Pagado")!;
    await s.as.mutation(api.payroll.undoPaidPayment, { paymentId: paid._id });
    const rows = await s.t.run((ctx) => ctx.db.query("finance_transactions").collect());
    expect(rows.filter((r) => r.source === "Nómina").map((r) => [r.flow, r.status])).toEqual([["Salida", "Confirmada"], ["Ingreso", "Confirmada"]]);
  });

  test("un pago en una conciliación cerrada no se revierte", async () => {
    const s = await setup();
    await s.t.run((ctx) => ctx.db.insert("clients", { orgId: s.orgId, name: "Zoe", type: "Trabajador", employmentStatus: "Activo", baseSalary: 300 }));
    const runId = await s.run();
    await s.as.mutation(api.payroll.confirmRun, { runId });
    await s.pay(runId);
    await s.t.run(async (ctx) => {
      const tx = (await ctx.db.query("finance_transactions").collect()).find((row) => row.source === "Nómina")!;
      const reconciliationId = await ctx.db.insert("bank_reconciliations", {
        orgId: s.orgId, bankId: s.bankId, year: 2026, month: 3, from: 0, to: 1, openingBalance: 0, closingBalance: 0, status: "Cerrada", createdAt: 0, updatedAt: 0,
      });
      await ctx.db.patch(tx._id, { reconciliationId });
    });
    const paid = (await s.details(runId)).payments.find((p) => p.status === "Pagado")!;
    await expect(s.as.mutation(api.payroll.undoPaidPayment, { paymentId: paid._id })).rejects.toThrow(/conciliación/);
  });

  test("no se paga desde el banco de otro taller", async () => {
    const s = await setup();
    const foreign = await s.t.run(async (ctx) => {
      const orgId = await ctx.db.insert("organizations", { name: "otro" });
      return ctx.db.insert("banks", { orgId, name: "Ajeno", currentBalance: 900, status: "Activo", createdAt: 0, updatedAt: 0 });
    });
    const runId = await s.run();
    await s.as.mutation(api.payroll.confirmRun, { runId });
    const paymentId = (await s.only(runId))._id;
    await expect(s.as.mutation(api.payroll.payPayment, { paymentId, method: "Transferencia", bankId: foreign, paidAt: 1 })).rejects.toThrow();
    expect(await s.bank(foreign)).toBe(900);
  });

  test("quien es cliente y también trabajador entra en la nómina y recibe anticipos", async () => {
    const s = await setup();
    const both = await s.t.run((ctx) =>
      ctx.db.insert("clients", { orgId: s.orgId, name: "Luis", type: "Cliente", roles: ["Cliente", "Trabajador"], employmentStatus: "Activo", baseSalary: 200 }),
    );
    await s.advance(10, march, both);
    expect((await s.details(await s.run())).payments.map((p) => p.workerName).sort()).toEqual(["Ana", "Luis"]);
  });

  test("los avisos llegan como mensajes, no como error del servidor", async () => {
    const s = await setup();
    await s.advance(600, march);
    const runId = await s.run();
    await s.load(runId);
    await expect(s.as.mutation(api.payroll.confirmRun, { runId })).rejects.toMatchObject({ data: expect.stringContaining("Ana") });
  });

  test("un anticipo de la noche del último día cuenta en ese mes", async () => {
    const s = await setup();
    await s.advance(100, Date.UTC(2026, 3, 1, 1)); // 31 de marzo, 20:00 en Ecuador
    expect((await s.only(await s.run(3))).advances).toHaveLength(1);
  });

  test("sin trabajadores activos no se crea un lote vacío", async () => {
    const s = await setup();
    await s.t.run((ctx) => ctx.db.patch(s.workerId, { employmentStatus: "Inactivo" }));
    await expect(s.run()).rejects.toThrow(/trabajadores activos/);
  });

  test("los anticipos pendientes se cargan solos, antes o después de crear el lote", async () => {
    const s = await setup();
    await s.advance(100, march);
    const runId = await s.run();
    expect((await s.only(runId)).netAmount).toBe(400);
    await s.advance(50, march);
    expect((await s.only(runId)).netAmount).toBe(350);
    const next = await s.run(4);
    expect((await s.only(next)).advanceAmount).toBe(0);
  });

  test("un lote en borrador o anulado se borra; uno confirmado no", async () => {
    const s = await setup();
    await s.advance(100, march);
    const runId = await s.run();
    await s.as.mutation(api.payroll.confirmRun, { runId });
    await expect(s.as.mutation(api.payroll.deleteRun, { runId })).rejects.toThrow(/anúlalo/i);
    await s.as.mutation(api.payroll.annulRun, { runId, reason: "prueba" });
    await s.as.mutation(api.payroll.deleteRun, { runId });
    expect(await s.as.query(api.payroll.getRunDetails, { runId })).toBeNull();
    expect((await s.only(await s.run())).advanceAmount).toBe(100);
  });
});
