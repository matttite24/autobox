/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { productSearchText } from "./lib/inventorySearch";

const modules = import.meta.glob("./**/*.*s");

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

async function shop() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Ana" });
    const orgId = await ctx.db.insert("organizations", { name: "Taller" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    return { userId, orgId, categoryId: await ctx.db.insert("categories", { orgId, name: "General" }) };
  });
  const { orgId, categoryId } = ids;
  // Producto anterior al índice: solo aparece si se prepara
  await t.run((ctx) => ctx.db.insert("inventory", { orgId, categoryId, name: "Portafiltro", code: "P1", sku: "90915-YZZE1", quantity: 1, salePrice: 1, status: "Activo", createdAt: 0, updatedAt: 0 }));
  const as = t.withIdentity({ subject: `${ids.userId}|s` });
  const add = (name: string, code: string) => as.mutation(api.inventory.create, { orgId, categoryId, name, code, quantity: 0, salePrice: 1, status: "Activo" });
  const order = async (term: string, deep?: boolean) => {
    const r = await as.query(api.inventory.searchForOrder, { orgId, term, deep });
    return { names: r.items.map((i) => i.name), similar: r.suggestions.map((i) => i.name), partial: r.partial };
  };
  const list = async (searchTerm: string, extra: { filter?: "sin-costo" | "inactivos" } = {}) => {
    const r = await as.query(api.inventory.list, { orgId, searchTerm, ...extra });
    return { names: r.items.map((i) => i.name), similar: r.suggestions.map((i) => i.name), partial: r.partial };
  };
  const prepare = async () => {
    await as.mutation(api.inventory.ensureCount, { orgId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  };
  return { t, as, add, order, list, prepare, orgId };
}

test("el texto del índice lleva los códigos sin guiones y los finales de palabra, sin inflar la descripción", () => {
  const words = productSearchText({ name: "Rótula", code: "A 1", sku: "90915-YZZE1", description: "Delantera" }).split(" ");
  expect(words).toEqual(expect.arrayContaining(["rotula", "tula", "90915", "yzze1", "90915yzze1", "a1", "delantera"]));
  expect(words).not.toContain("lantera");
  expect(words).not.toContain("la");
});

test("sin el índice preparado sigue la búsqueda anterior", async () => {
  const s = await shop();
  expect(await s.order("tafil")).toEqual({ names: ["Portafiltro"], similar: [], partial: false });
  expect((await s.list("90915yzze1")).names).toEqual(["Portafiltro"]);
});

test("el índice encuentra códigos sin guion y trozos de palabra sin recorrer el catálogo", async () => {
  const s = await shop();
  await s.prepare();
  await s.add("Filtro de aceite Toyota", "F1");
  for (const term of ["90915yzze1", "90915-YZZE1", "yzze", "tafil"]) {
    expect(await s.order(term), term).toEqual({ names: ["Portafiltro"], similar: [], partial: true });
    expect(await s.list(term), term).toEqual({ names: ["Portafiltro"], similar: [], partial: true });
  }
  // La palabra incompleta puede ir en cualquier lugar
  expect((await s.order("filt toyota")).names).toEqual(["Filtro de aceite Toyota"]);
});

test("sin coincidencias recomienda parecidos, y nada si no los hay", async () => {
  const s = await shop();
  await s.prepare();
  await s.add("Filtro de aceite", "F1");
  await s.add("Bujía", "B1");
  expect(await s.order("filtro aceite corolla")).toMatchObject({ names: [], partial: true });
  expect((await s.order("filtro aceite corolla")).similar[0]).toBe("Filtro de aceite");
  expect((await s.order("filtor")).similar).toContain("Filtro de aceite");
  expect((await s.list("filtor")).similar).not.toContain("Bujía");
  expect(await s.order("zzzzzz")).toEqual({ names: [], similar: [], partial: true });
  // Con un filtro no se recomienda: el producto existe, solo no lo cumple
  expect(await s.list("bujia", { filter: "inactivos" })).toEqual({ names: [], similar: [], partial: true });
});

test("el índice sigue los cambios y las bajas del producto", async () => {
  const s = await shop();
  await s.prepare();
  const id = await s.add("Amortiguador", "AM-1");
  await s.as.mutation(api.inventory.update, { id, name: "Espiral" });
  expect((await s.order("amortiguador")).names).toEqual([]);
  expect((await s.order("espiral")).names).toEqual(["Espiral"]);
  await s.as.mutation(api.inventory.remove, { id });
  expect((await s.order("espiral")).names).toEqual([]);
  // Repetir la preparación no duplica filas
  await s.t.mutation(internal.inventory.buildSearchIndex, {});
  await s.t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await s.t.run((ctx) => ctx.db.query("inventory_search").collect())).toHaveLength(1);
});

test("los productos importados también quedan en el índice", async () => {
  const s = await shop();
  await s.prepare();
  await s.as.mutation(api.inventory.importItems, { orgId: s.orgId, items: [{ name: "Termostato", code: "T-9", lots: [] }] });
  expect((await s.order("mostato")).names).toEqual(["Termostato"]);
});

test("los filtros por proveedor, sin stock y bajo stock salen completos del índice", async () => {
  const s = await shop();
  const [a, b] = await s.t.run(async (ctx) => {
    const supplier = (name: string) => ctx.db.insert("clients", { orgId: s.orgId, name, roles: ["Proveedor"] });
    const ids = [await supplier("Uno"), await supplier("Dos")];
    // Vinculado antes de que existiera la tabla de proveedores
    const old = await ctx.db.query("inventory").first();
    await ctx.db.patch(old!._id, { supplierIds: [ids[0]] });
    return ids;
  });
  type Args = { supplierId?: typeof a; filter?: "sin-stock" | "bajo-stock"; searchTerm?: string; limit?: number };
  const names = async (args: Args) => {
    const r = await s.as.query(api.inventory.list, { orgId: s.orgId, ...args });
    return { names: r.items.map((i) => i.name), total: r.total, partial: r.partial };
  };
  // Igual antes y después de prepararlo
  expect((await names({ supplierId: a })).names).toEqual(["Portafiltro"]);
  await s.prepare();
  expect((await names({ supplierId: a })).names).toEqual(["Portafiltro"]);

  const bujia = await s.add("Bujía", "B1");
  const correa = await s.add("Correa", "C1");
  await s.as.mutation(api.inventory.update, { id: bujia, supplierIds: [a, b], minQuantity: 2 });
  expect(await names({ supplierId: a, limit: 1 })).toEqual({ names: ["Bujía"], total: 2, partial: false });
  expect((await names({ supplierId: a, searchTerm: "tafil" })).names).toEqual(["Portafiltro"]);
  expect((await names({ supplierId: a, filter: "sin-stock" })).names).toEqual(["Bujía"]);
  expect(await names({ filter: "sin-stock" })).toEqual({ names: ["Correa", "Bujía"], total: 2, partial: false });
  expect((await names({ filter: "sin-stock", searchTerm: "corr" })).names).toEqual(["Correa"]);

  await s.t.run((ctx) => ctx.db.patch(bujia, { quantity: 1 }));
  expect((await names({ filter: "bajo-stock" })).names).toEqual(["Bujía"]);
  expect((await names({ filter: "sin-stock" })).names).toEqual(["Correa"]);

  await s.as.mutation(api.inventory.update, { id: bujia, supplierIds: [b] });
  expect((await names({ supplierId: a })).names).toEqual(["Portafiltro"]);
  expect((await names({ supplierId: b })).names).toEqual(["Bujía"]);
  await s.as.mutation(api.inventory.remove, { id: bujia });
  expect((await names({ supplierId: b })).names).toEqual([]);
  await s.as.mutation(api.inventory.remove, { id: correa });
  expect(await s.t.run((ctx) => ctx.db.query("inventory_suppliers").collect())).toHaveLength(1);
});
