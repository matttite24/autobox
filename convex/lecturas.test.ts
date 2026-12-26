/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

test("el aviso de stock bajo solo mira los productos con mínimo configurado", async () => {
  const t = convexTest(schema, modules);
  const { orgId, userId } = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Ana" });
    const orgId = await ctx.db.insert("organizations", { name: "Taller" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const categoryId = await ctx.db.insert("categories", { orgId, name: "General" });
    const base = { orgId, categoryId, salePrice: 1, status: "Activo" as const, createdAt: 1, updatedAt: 1 };
    await ctx.db.insert("inventory", { ...base, name: "Sin mínimo", code: "A", quantity: 0 });
    await ctx.db.insert("inventory", { ...base, name: "Agotado", code: "B", quantity: 0, minQuantity: 0 });
    await ctx.db.insert("inventory", { ...base, name: "Sobra", code: "C", quantity: 9, minQuantity: 2 });
    return { orgId, userId };
  });
  const found = await t.withIdentity({ subject: `${userId}|s` }).query(api.notifications.get, { orgId });
  expect(found.map((n) => n.description)).toEqual(["Agotado · 0 unidades (mínimo: 0)."]);
});

test("la lista del almacén pagina con el contador y la búsqueda sigue encontrando trozos de palabra", async () => {
  const t = convexTest(schema, modules);
  const { orgId, userId, categoryId } = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Ana" });
    const orgId = await ctx.db.insert("organizations", { name: "Taller" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const categoryId = await ctx.db.insert("categories", { orgId, name: "General" });
    return { orgId, userId, categoryId };
  });
  const as = t.withIdentity({ subject: `${userId}|s` });
  const add = (name: string) => as.mutation(api.inventory.create, { orgId, categoryId, name, code: name, quantity: 0, salePrice: 1, status: "Activo" });
  await add("Filtro de aire");
  await add("Portafiltro");
  const list = (searchTerm?: string) => as.query(api.inventory.list, { orgId, limit: 1, searchTerm });

  expect(await list()).toMatchObject({ total: 2, counted: false });
  await as.mutation(api.inventory.ensureCount, { orgId });
  const bujia = await add("Bujía");
  expect(await list()).toMatchObject({ total: 3, counted: true, hasMore: true, items: [{ name: "Bujía" }] });
  await as.mutation(api.inventory.remove, { id: bujia });
  expect((await list()).total).toBe(2);
  // "tafil" no es inicio de palabra: el índice no lo ve y se recorre el catálogo
  expect((await list("tafil")).items.map((item) => item.name)).toEqual(["Portafiltro"]);
});

test("con muchas coincidencias la búsqueda lo avisa, y a fondo encuentra también las de en medio de palabra", async () => {
  const t = convexTest(schema, modules);
  const { orgId, userId, categoryId } = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Ana" });
    const orgId = await ctx.db.insert("organizations", { name: "Taller" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const categoryId = await ctx.db.insert("categories", { orgId, name: "General" });
    return { orgId, userId, categoryId };
  });
  const as = t.withIdentity({ subject: `${userId}|s` });
  for (const name of [...Array.from({ length: 21 }, (_, i) => `Filtro ${i}`), "Portafiltro"]) {
    await as.mutation(api.inventory.create, { orgId, categoryId, name, code: name, quantity: 0, salePrice: 1, status: "Activo" });
  }
  const names = (result: { items: { name: string }[] }) => result.items.map((item) => item.name);
  const order = (deep?: boolean) => as.query(api.inventory.searchForOrder, { orgId, term: "filtro", limit: 20, deep });
  expect(await order()).toMatchObject({ partial: true });
  expect(await order(true)).toMatchObject({ partial: false, hasMore: true });
  const list = (deep?: boolean) => as.query(api.inventory.list, { orgId, searchTerm: "filtro", limit: 50, deep });
  // Aunque no llene la página, con coincidencias en el índice no se recorre todo
  expect(names(await list())).not.toContain("Portafiltro");
  expect(names(await list(true))).toContain("Portafiltro");
  const small = await as.query(api.inventory.list, { orgId, searchTerm: "filtro", limit: 20 });
  expect(small).toMatchObject({ partial: true, total: 21 });
  expect(await as.query(api.inventory.list, { orgId, searchTerm: "filtro", limit: 20, deep: true })).toMatchObject({ partial: false, total: 22 });
});

test("la búsqueda de repuestos solo recorre el catálogo si el índice no encuentra nada", async () => {
  const t = convexTest(schema, modules);
  const { orgId, userId, categoryId } = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Ana" });
    const orgId = await ctx.db.insert("organizations", { name: "Taller" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const categoryId = await ctx.db.insert("categories", { orgId, name: "General" });
    return { orgId, userId, categoryId };
  });
  const as = t.withIdentity({ subject: `${userId}|s` });
  for (const name of ["Filtro de aire", "Portafiltro"]) {
    await as.mutation(api.inventory.create, { orgId, categoryId, name, code: name, quantity: 0, salePrice: 1, status: "Activo" });
  }
  const search = async (term: string, deep?: boolean) => {
    const result = await as.query(api.inventory.searchForOrder, { orgId, term, deep });
    return { names: result.items.map((item) => item.name), partial: result.partial };
  };
  // Con una sola coincidencia ya no se lee todo: se avisa y queda el botón de buscar a fondo
  expect(await search("filtro")).toEqual({ names: ["Filtro de aire"], partial: true });
  expect(await search("filtro", true)).toEqual({ names: ["Filtro de aire", "Portafiltro"], partial: false });
  expect(await search("tafil")).toEqual({ names: ["Portafiltro"], partial: false });
});
