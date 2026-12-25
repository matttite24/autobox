/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const ownerId = await ctx.db.insert("users", { name: "Dueña" });
    const memberId = await ctx.db.insert("users", { name: "Miembro" });
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    await ctx.db.insert("memberships", { userId: ownerId, orgId, role: "owner" });
    await ctx.db.insert("memberships", { userId: memberId, orgId, role: "member" });
    const clientId = await ctx.db.insert("clients", { orgId, name: "Ana", type: "Cliente" });
    const workerId = await ctx.db.insert("clients", { orgId, name: "Luis", type: "Trabajador", employmentStatus: "Activo", baseSalary: 500, employmentNotes: "reservado" });
    const vehicleId = await ctx.db.insert("vehicles", { orgId, clientId, plate: "AAA111", make: "K", model: "R" });
    const bankId = await ctx.db.insert("banks", { orgId, name: "B", currentBalance: 5000, status: "Activo", createdAt: 0, updatedAt: 0 });
    return { ownerId, memberId, orgId, clientId, workerId, vehicleId, bankId };
  });
  const as = (userId: string) => t.withIdentity({ subject: `${userId}|s` });
  const owner = as(ids.ownerId);
  const member = as(ids.memberId);
  return { t, owner, member, ...ids };
}

const item = { id: "a", type: "labor" as const, description: "T", quantity: 1, unitPrice: 100, total: 100 };
const { total: _total, ...bare } = item;
const denied = "propietario";

describe("miembro", () => {
  test("gestiona órdenes, ventas, clientes y cobros, y abre la caja", async () => {
    const s = await setup();
    await s.member.mutation(api.finances.openCashSession, { orgId: s.orgId, openingAmount: 10, openingDate: 1, openedBy: "m" });
    const clientId = await s.member.mutation(api.clients.create, { orgId: s.orgId, roles: ["Cliente"], name: "Beto" });
    await s.member.mutation(api.clients.update, { id: clientId, name: "Beto R" });
    const id = await s.member.mutation(api.work_orders.create, { orgId: s.orgId, clientId: s.clientId, vehicleId: s.vehicleId, symptoms: "- x", inspection: "" });
    await s.member.mutation(api.work_orders.changeItems, { id, change: { op: "add", item: bare } });
    await s.member.mutation(api.work_orders.addPayment, { id, payment: { id: "p", amount: 115, method: "Efectivo", date: 1 } });
    await s.member.mutation(api.work_orders.updateStatus, { id, status: "Completada" });
    const sale = await s.member.mutation(api.sales.create, { orgId: s.orgId, clientName: "CF" });
    await s.member.mutation(api.sales.changeItems, { id: sale, change: { op: "add", item: bare } });
  });

  test("no puede borrar", async () => {
    const s = await setup();
    const order = await s.owner.mutation(api.work_orders.create, { orgId: s.orgId, clientId: s.clientId, vehicleId: s.vehicleId, symptoms: "- x", inspection: "" });
    const sale = await s.owner.mutation(api.sales.create, { orgId: s.orgId, clientName: "CF" });
    const clientId = await s.owner.mutation(api.clients.create, { orgId: s.orgId, roles: ["Cliente"], name: "Sin uso" });
    await expect(s.member.mutation(api.work_orders.remove, { id: order })).rejects.toThrow(denied);
    await expect(s.member.mutation(api.sales.remove, { id: sale })).rejects.toThrow(denied);
    await expect(s.member.mutation(api.clients.remove, { id: clientId })).rejects.toThrow(denied);
    await s.owner.mutation(api.sales.remove, { id: sale });
  });

  test("solo deshace un vehículo recién creado", async () => {
    const s = await setup();
    const fresh = await s.member.mutation(api.vehicles.create, { orgId: s.orgId, clientId: s.clientId, plate: "BBB222", make: "K", model: "R" });
    await s.member.mutation(api.vehicles.remove, { id: fresh });
    const realNow = Date.now;
    Date.now = () => realNow() + 10 * 60 * 1000;
    try {
      await expect(s.member.mutation(api.vehicles.remove, { id: s.vehicleId })).rejects.toThrow(denied);
    } finally {
      Date.now = realNow;
    }
  });

  test("no ve ni cambia sueldos", async () => {
    const s = await setup();
    const workers = await s.member.query(api.clients.get, { orgId: s.orgId, type: "Trabajador" });
    expect(workers[0]).not.toHaveProperty("baseSalary");
    expect(workers[0]).not.toHaveProperty("employmentNotes");
    expect(await s.member.query(api.clients.getById, { id: s.workerId })).not.toHaveProperty("baseSalary");
    await s.member.mutation(api.clients.update, { id: s.workerId, roles: ["Trabajador"], name: "Luis M", baseSalary: 1, employmentNotes: "" });
    expect(await s.owner.query(api.clients.getById, { id: s.workerId })).toMatchObject({ name: "Luis M", baseSalary: 500, employmentNotes: "reservado" });
  });

  test("no entra a nómina, cierres ni conciliación", async () => {
    const s = await setup();
    await expect(s.member.query(api.payroll.listRuns, { orgId: s.orgId, year: 2026 })).rejects.toThrow(denied);
    await expect(s.member.mutation(api.payroll.createRun, { orgId: s.orgId, periodYear: 2026, periodMonth: 3 })).rejects.toThrow(denied);
    await expect(s.member.query(api.cashSessions.list, { orgId: s.orgId })).rejects.toThrow(denied);
    await expect(s.member.query(api.reconciliations.list, { orgId: s.orgId })).rejects.toThrow(denied);
    await s.member.mutation(api.finances.openCashSession, { orgId: s.orgId, openingAmount: 10, openingDate: 1, openedBy: "m" });
    await expect(s.member.mutation(api.finances.closeCashSession, { orgId: s.orgId, countedAmount: 10 })).rejects.toThrow(denied);
  });

  test("no anula movimientos ni registra anticipos, y no ve a quién se le pagó", async () => {
    const s = await setup();
    const movement = { orgId: s.orgId, flow: "Salida" as const, method: "Transferencia" as const, bankId: s.bankId, amount: 50, source: "Banco" };
    await expect(s.member.mutation(api.finances.createTransaction, { ...movement, kind: "Anticipo", description: "Anticipo Luis", workerId: s.workerId })).rejects.toThrow(denied);
    await s.owner.mutation(api.finances.createTransaction, { ...movement, kind: "Anticipo", description: "Anticipo Luis", workerId: s.workerId });
    const expense = await s.member.mutation(api.finances.createTransaction, { ...movement, kind: "Egreso", description: "Repuestos" });
    await expect(s.member.mutation(api.finances.annulMovement, { transactionId: expense })).rejects.toThrow(denied);

    const seen = (await s.member.query(api.finances.getDashboard, { orgId: s.orgId })).transactions.map((tx) => tx.description);
    expect(seen.sort()).toEqual(["Pago al personal", "Repuestos"]);
    const full = (await s.owner.query(api.finances.getDashboard, { orgId: s.orgId })).transactions.map((tx) => tx.description);
    expect(full).toContain("Anticipo Luis");
  });
});
