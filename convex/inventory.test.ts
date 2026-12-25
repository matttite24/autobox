/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

async function workshop() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "u" });
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const supplierId = await ctx.db.insert("clients", { orgId, name: "Prov", type: "Proveedor" });
    const categoryId = await ctx.db.insert("categories", { orgId, name: "Filtros" });
    return { userId, orgId, supplierId, categoryId };
  });
  const as = t.withIdentity({ subject: `${ids.userId}|s` });
  const create = (name: string, extra: { sku?: string; code?: string } = {}) =>
    as.mutation(api.inventory.create, { orgId: ids.orgId, name, categoryId: ids.categoryId, quantity: 0, salePrice: 1, status: "Activo", ...extra });
  return { t, as, create, ...ids };
}

test("no repite SKU ni código, y el SKU se puede borrar", async () => {
  const { as, t, create } = await workshop();
  const id = await create("Filtro", { sku: "Flt-10", code: "A-1" });
  await expect(create("Otro", { sku: "FLT-10" })).rejects.toThrow("SKU");
  await expect(create("Otro", { code: "a-1" })).rejects.toThrow("código");
  await as.mutation(api.inventory.update, { id, name: "Filtro 2", sku: "Flt-10", code: "A-1" });
  await as.mutation(api.inventory.update, { id, sku: "" });
  expect((await t.run((ctx) => ctx.db.get(id)))?.sku).toBeUndefined();
});

test("no elimina un producto que está en una compra en borrador", async () => {
  const { as, t, create, orgId, supplierId } = await workshop();
  const id = await create("Filtro");
  await t.run((ctx) =>
    ctx.db.insert("purchases", {
      orgId, supplierId, supplierName: "Prov", status: "Borrador", paymentStatus: "Pendiente", issueDate: 1, createdAt: 1, updatedAt: 1,
      items: [{ id: "a", inventoryId: id, description: "Filtro", quantity: 1, unitCost: 1, total: 1 }],
    } as never),
  );
  await expect(as.mutation(api.inventory.remove, { id })).rejects.toThrow("borrador");
});

test("una subcategoría puede volver a ser principal", async () => {
  const { as, t, orgId, categoryId } = await workshop();
  const child = await as.mutation(api.categories.create, { orgId, name: "Aire", parentId: categoryId });
  await as.mutation(api.categories.update, { id: child, name: "Aire", parentId: null });
  expect((await t.run((ctx) => ctx.db.get(child)))?.parentId).toBeUndefined();
});
