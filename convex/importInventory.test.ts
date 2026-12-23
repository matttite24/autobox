/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { autoMapItems, buildItems, groupItems, parseAmount } from "./lib/importInventory";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

test("junta las filas del mismo producto como lotes y lo guarda", async () => {
  expect([parseAmount("$ 1.234,50"), parseAmount("1,234.50"), parseAmount("8.5"), parseAmount("abc")]).toEqual([1234.5, 1234.5, 8.5, undefined]);

  const mapping = autoMapItems(["Nombre", "Número de parte", "Alterno", "Cantidad", "Costo", "PVP", "Proveedor"]);
  const rows = buildItems(
    [
      { line: 2, cells: ["Filtro", "90915-YZZE1", "PH3593A", "5", "3,20", "7.50", "Uno"] },
      { line: 3, cells: ["Filtro aceite", "90915 yzze1", "W67/1", "3", "3.60", "", "Dos"] },
      { line: 4, cells: ["", "X-1", "", "1", "", "", ""] },
    ],
    mapping,
    [],
  );
  expect(rows.map((row) => [row.joins, row.errors])).toEqual([[undefined, []], [2, []], [undefined, ["Falta el nombre"]]]);
  const items = groupItems(rows.filter((row) => row.errors.length === 0));
  expect(items).toMatchObject([{ name: "Filtro", altPartNumbers: "PH3593A, W67/1", costPrice: 3.6, salePrice: 7.5, lots: [{ quantity: 5 }, { quantity: 3 }] }]);

  const t = convexTest(schema, modules);
  const { userId, orgId } = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email: "duena@taller.com" });
    const orgId = await ctx.db.insert("organizations", { name: "Uno" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    return { userId, orgId };
  });
  const owner = t.withIdentity({ subject: `${userId}|s` });

  expect(await owner.mutation(api.inventory.importItems, { orgId, items })).toEqual({ created: 1, updated: 0, skipped: 0, lots: 2, suppliers: 2 });
  // Repetir el archivo no duplica; sumar stock solo si se pide
  expect(await owner.mutation(api.inventory.importItems, { orgId, items })).toMatchObject({ skipped: 1 });
  expect(await owner.mutation(api.inventory.importItems, { orgId, items, updateExisting: true })).toMatchObject({ updated: 1, lots: 0 });
  expect(await owner.mutation(api.inventory.importItems, { orgId, items, updateExisting: true, addStock: true })).toMatchObject({ lots: 2 });

  const [product] = await t.run((ctx) => ctx.db.query("inventory").collect());
  expect(product).toMatchObject({ quantity: 16, salePrice: 7.5, partNumber: "90915-YZZE1" });
  expect(product.supplierIds).toHaveLength(2);
  expect((await owner.query(api.inventory.lots, { id: product._id })).lots.map((lot) => lot.remaining)).toEqual([5, 3, 5, 3]);
});

test("marca y unidad: se reconocen las columnas, se abrevia la unidad y marcas distintas no se juntan", () => {
  const headers = ["Nombre", "Marca", "Und", "Cantidad"];
  const rows = buildItems(
    [
      { line: 2, cells: ["Filtro de aceite", "Bosch", "und", "2"] },
      { line: 3, cells: ["Filtro de aceite", "Mann", "LTS.", "3"] },
      { line: 4, cells: ["Filtro de aceite", "bosch", "", "1"] },
    ],
    autoMapItems(headers),
    [],
  );
  const items = groupItems(rows);
  expect(items.map((i) => [i.brand, i.unit, i.lots.length])).toEqual([["Bosch", "Unidad", 2], ["Mann", "Litro", 1]]);
});
