/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

test("no repite nombres, borra la descripción y ordena la búsqueda", async () => {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "u" });
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    return { userId, orgId };
  });
  const as = t.withIdentity({ subject: `${ids.userId}|s` });
  const create = (name: string, description?: string) =>
    as.mutation(api.services.create, { orgId: ids.orgId, name, description, billingType: "unit", salePrice: 10, costPrice: 5, status: "Activo" });

  const id = await create("Alineación", "Cuatro ruedas");
  await create("Balanceo", "Incluye alineación");
  await expect(create("alineacion")).rejects.toThrow("Ya existe");

  await as.mutation(api.services.update, { id, name: "Alineación", description: "" });
  expect((await t.run((ctx) => ctx.db.get(id)))?.description).toBeUndefined();

  const found = await as.query(api.services.searchActive, { orgId: ids.orgId, term: "aline" });
  expect(found.items.map((s) => s.name)).toEqual(["Alineación", "Balanceo"]);
});
