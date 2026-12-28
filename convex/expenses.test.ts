/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

test("un gasto sale de la caja o del banco, y anulado deja de listarse", async () => {
  const t = convexTest(schema, modules);
  const { userId, orgId, bankId } = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "u" });
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const bankId = await ctx.db.insert("banks", { orgId, name: "A", initialBalance: 50, currentBalance: 50, status: "Activo", createdAt: 0, updatedAt: 0 });
    return { userId, orgId, bankId };
  });
  const as = t.withIdentity({ subject: `${userId}|s` });
  const gasto = { orgId, category: "Combustible" as const, documentType: "DNA" as const, description: "Gasolina", amount: 10, date: Date.now() };

  await expect(as.mutation(api.expenses.create, gasto)).rejects.toThrow(/Abre la caja/);
  await as.mutation(api.finances.openCashSession, { orgId, openingAmount: 25, openingDate: Date.now(), openedBy: "Ana" });
  await expect(as.mutation(api.expenses.create, { ...gasto, documentType: "Factura" })).rejects.toThrow(/número/);
  const cashId = await as.mutation(api.expenses.create, gasto);
  await expect(as.mutation(api.expenses.create, { ...gasto, bankId })).rejects.toThrow(/comprobante/);
  await as.mutation(api.expenses.create, { ...gasto, amount: 20, bankId, reference: "55" });

  const list = () => as.query(api.expenses.list, { orgId, from: 0, to: Date.now() + 1000 });
  expect(await list()).toHaveLength(2);
  const cash = async () => (await as.query(api.finances.getDashboard, { orgId, openCash: true })).totals.closing;
  expect(await cash()).toBe(15);
  expect((await t.run((ctx) => ctx.db.get(bankId)))!.currentBalance).toBe(30);
  await as.mutation(api.finances.annulMovement, { transactionId: cashId });
  expect(await list()).toHaveLength(1);
  expect(await cash()).toBe(25);
});
