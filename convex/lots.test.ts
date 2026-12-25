/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email: "duena@taller.com" });
    const orgId = await ctx.db.insert("organizations", { name: "Uno" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const a = await ctx.db.insert("clients", { orgId, name: "Proveedor A", roles: ["Proveedor"], type: "Proveedor" });
    const b = await ctx.db.insert("clients", { orgId, name: "Proveedor B", roles: ["Proveedor"], type: "Proveedor" });
    const categoryId = await ctx.db.insert("categories", { orgId, name: "Filtros" });
    return { userId, orgId, a, b, categoryId };
  });
  const owner = t.withIdentity({ subject: `${ids.userId}|s` });
  const productId = await owner.mutation(api.inventory.create, {
    orgId: ids.orgId, name: "Filtro", partNumber: "90915-YZZE1", categoryId: ids.categoryId, quantity: 2, salePrice: 10, costPrice: 4, status: "Activo",
  });
  const buy = async (supplierId: typeof ids.a, quantity: number, unitCost: number) => {
    const purchaseId = await t.run((ctx) =>
      ctx.db.insert("purchases", {
        orgId: ids.orgId, supplierId, supplierName: "x", status: "Borrador", paymentStatus: "Pendiente", issueDate: Date.now(),
        items: [{ id: `l${quantity}${unitCost}`, inventoryId: productId, description: "Filtro", quantity, unitCost, total: quantity * unitCost }],
        createdAt: Date.now(), updatedAt: Date.now(),
      }),
    );
    await owner.mutation(api.purchases.closePurchase, { id: purchaseId });
    return purchaseId;
  };
  const state = async () => {
    const { lots, untracked } = await owner.query(api.inventory.lots, { id: productId });
    return { untracked, lots: lots.map((lot) => lot.remaining) };
  };
  return { t, owner, productId, buy, state, ...ids };
}

test("salen primero el stock anterior y los lotes viejos; se puede elegir lote y todo vuelve al anular", async () => {
  const { t, owner, orgId, productId, buy, state, a, b } = await setup();
  await buy(a, 3, 5);
  await buy(b, 4, 6);
  // El alta inicial ya es un lote ("Stock inicial")
  expect(await state()).toEqual({ untracked: 0, lots: [2, 3, 4] });

  const saleId = await t.run((ctx) => ctx.db.insert("sales", { orgId, number: 1, clientName: "x", status: "Pendiente", createdAt: Date.now(), updatedAt: Date.now() }));
  const line = { id: "1", type: "part" as const, description: "Filtro", quantity: 3, unitPrice: 10, total: 30, inventoryId: productId };
  const { total: _total, ...item } = line;
  await owner.mutation(api.sales.changeItems, { id: saleId, change: { op: "add", item } });
  expect(await state()).toEqual({ untracked: 0, lots: [0, 2, 4] });

  const [, , newest] = (await owner.query(api.inventory.lots, { id: productId })).lots;
  await owner.mutation(api.sales.changeItems, { id: saleId, change: { op: "update", id: "1", lotId: newest._id } });
  expect(await state()).toEqual({ untracked: 0, lots: [2, 3, 1] });

  await owner.mutation(api.sales.changeItems, { id: saleId, change: { op: "remove", id: "1" } });
  expect(await state()).toEqual({ untracked: 0, lots: [2, 3, 4] });
});

test("la reversa de una compra y un ajuste a la baja descuentan de los lotes", async () => {
  const { owner, orgId, productId, buy, state, a, b } = await setup();
  await buy(a, 3, 5);
  const second = await buy(b, 4, 6);

  await owner.mutation(api.purchases.cancel, { id: second });
  expect(await state()).toEqual({ untracked: 0, lots: [2, 3] });

  await owner.mutation(api.inventory_adjustments.create, { orgId, reason: "Conteo", items: [{ inventoryId: productId, newQuantity: 1 }] });
  expect(await state()).toEqual({ untracked: 0, lots: [0, 1] });
});
