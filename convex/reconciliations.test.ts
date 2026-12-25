import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const day = (d: number, month = 3) => new Date(2026, month - 1, d, 12).getTime();
const month = (m: number) => ({ year: 2026, month: m, from: new Date(2026, m - 1, 1).getTime(), to: new Date(2026, m, 0, 23, 59, 59, 999).getTime() });

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email: "duena@taller.com" });
    const orgId = await ctx.db.insert("organizations", { name: "Uno" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const bankId = await ctx.db.insert("banks", { orgId, name: "Banco", currentBalance: 100, initialBalance: 100, status: "Activo", createdAt: 0, updatedAt: 0 });
    return { userId, orgId, bankId };
  });
  const owner = t.withIdentity({ subject: `${ids.userId}|s` });
  const movement = (flow: "Ingreso" | "Salida", amount: number, at: number) =>
    owner.mutation(api.finances.createTransaction, { orgId: ids.orgId, kind: flow === "Ingreso" ? "Ajuste" : "Egreso", flow, method: "Banco", amount, description: `${flow} ${amount}`, source: "Banco", bankId: ids.bankId, confirmedAt: at });
  const balance = async () => (await t.run((ctx) => ctx.db.get(ids.bankId)))!.currentBalance;
  return { t, owner, movement, balance, ...ids };
}

test("conciliar un mes: marcar hasta cuadrar, cerrar y arrastrar lo pendiente", async () => {
  const { owner, movement, bankId } = await setup();
  const a = await movement("Ingreso", 50, day(5));
  const b = await movement("Salida", 20, day(10));
  const cheque = await movement("Salida", 7, day(28));
  await movement("Ingreso", 999, day(2, 4)); // de abril: no entra en marzo

  expect(await owner.query(api.reconciliations.suggestedOpening, { bankId, from: month(3).from })).toEqual({ amount: 100, fromPrevious: false });
  const id = await owner.mutation(api.reconciliations.create, { bankId, ...month(3), openingBalance: 100, closingBalance: 130 });
  let view = await owner.query(api.reconciliations.get, { id });
  expect([view.items.length, view.pending, view.difference]).toEqual([3, 3, 30]);
  await expect(owner.mutation(api.reconciliations.close, { id })).rejects.toThrow("diferencia");

  await owner.mutation(api.reconciliations.setMarked, { id, transactionIds: [a, b], marked: true });
  view = await owner.query(api.reconciliations.get, { id });
  expect([view.income, view.expense, view.calculated, view.difference, view.pending]).toEqual([50, 20, 130, 0, 1]);
  await owner.mutation(api.reconciliations.close, { id });
  await expect(owner.mutation(api.reconciliations.setMarked, { id, transactionIds: [a], marked: false })).rejects.toThrow("cerrada");
  await expect(owner.mutation(api.finances.annulMovement, { transactionId: a })).rejects.toThrow("conciliación cerrada");
  await expect(owner.mutation(api.reconciliations.create, { bankId, ...month(3), openingBalance: 0, closingBalance: 0 })).rejects.toThrow("Ya existe");

  // Abril parte del saldo del estado anterior y arrastra el cheque sin cobrar
  expect(await owner.query(api.reconciliations.suggestedOpening, { bankId, from: month(4).from })).toEqual({ amount: 130, fromPrevious: true });
  const april = await owner.mutation(api.reconciliations.create, { bankId, ...month(4), openingBalance: 130, closingBalance: 123 });
  const next = await owner.query(api.reconciliations.get, { id: april });
  expect(next.items.map((i) => i._id)).toContain(cheque);
  expect(next.items).toHaveLength(2);
  await owner.mutation(api.reconciliations.setMarked, { id: april, transactionIds: [cheque], marked: true });
  expect((await owner.query(api.reconciliations.get, { id: april })).difference).toBe(0);
});

test("anular desde Finanzas: la liquidación devuelve el saldo a la red y lo de documentos no se toca", async () => {
  const { t, owner, orgId, bankId, balance } = await setup();
  const ids = await t.run(async (ctx) => {
    const networkId = await ctx.db.insert("payment_networks", { orgId, name: "Red", commissionRate: 0, currentBalance: 40, status: "Activo", createdAt: 0, updatedAt: 0 });
    const purchaseTx = await ctx.db.insert("finance_transactions", { orgId, kind: "Egreso", flow: "Salida", method: "Banco", bankId, amount: 5, description: "Cheque", source: "Compra", sourceModule: "compras", sourceId: "x", confirmedAt: 1, createdAt: 1, updatedAt: 1, status: "Confirmada" });
    return { networkId, purchaseTx };
  });
  const liquidation = await owner.mutation(api.finances.liquidatePaymentNetwork, { orgId, paymentNetworkId: ids.networkId, bankId, amount: 40, description: "Liq", confirmedAt: day(1) });
  await owner.mutation(api.finances.annulMovement, { transactionId: liquidation });
  expect((await t.run((ctx) => ctx.db.get(ids.networkId)))!.currentBalance).toBe(40);
  expect(await balance()).toBe(100);
  await expect(owner.mutation(api.finances.annulMovement, { transactionId: ids.purchaseTx })).rejects.toThrow("ese documento");
});

test("un movimiento exige descripción y una cuenta activa, salvo lo que se concilia", async () => {
  const { t, owner, orgId, bankId } = await setup();
  const move = (kind: "Egreso" | "Movimiento bancario", description: string) =>
    owner.mutation(api.finances.createTransaction, { orgId, kind, flow: "Salida", method: "Banco", amount: 5, description, source: "Banco", bankId });

  await expect(move("Egreso", "  ")).rejects.toThrow("descripción");
  await t.run((ctx) => ctx.db.patch(bankId, { status: "Inactivo" }));
  await expect(move("Egreso", "Luz")).rejects.toThrow("inactiva");
  await move("Movimiento bancario", "Comisión");
});
