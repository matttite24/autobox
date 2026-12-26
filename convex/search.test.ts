/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { searchMatcher } from "./lib/searchText";
import { findPeople } from "./lib/findPeople";

const modules = import.meta.glob("./**/*.*s");
const stamp = { createdAt: 0, updatedAt: 0 };

describe("búsqueda", () => {
  test("ignora tildes, orden de palabras y guiones", () => {
    const find = searchMatcher("rotula toyota");
    expect(find("Rótula inferior", "TOYOTA Hilux")).toBe(true);
    expect(find("Rótula inferior", "Mazda")).toBe(false);
    expect(searchMatcher("pba1234")("PBA-1234")).toBe(true);
    expect(searchMatcher("90915 yzzd1")("90915-YZZD1")).toBe(true);
    expect(searchMatcher("90915-yzzd1")("90915YZZD1")).toBe(true);
    expect(searchMatcher("")("cualquiera")).toBe(true);
  });

  test("el almacén encuentra cualquier producto del catálogo, también a mitad de palabra", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", { name: "u" });
      const orgId = await ctx.db.insert("organizations", { name: "o" });
      await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
      const categoryId = await ctx.db.insert("categories", { orgId, name: "c" } as never);
      const add = (name: string, code: string, partNumber?: string) =>
        ctx.db.insert("inventory", { orgId, name, code, partNumber, categoryId, quantity: 1, salePrice: 1, status: "Activo", ...stamp } as never);
      // El más antiguo queda detrás de 2.500 productos
      await add("Rótula de suspensión", "R1", "43330-09510");
      for (let i = 0; i < 2500; i++) await add(`Filtro ${i}`, `F${i}`);
      return { userId, orgId };
    });
    const as = t.withIdentity({ subject: `${ids.userId}|s` });
    for (const term of ["rotula", "suspension rotula", "spensi", "4333009510"]) {
      expect((await as.query(api.inventory.list, { orgId: ids.orgId, searchTerm: term })).items.map((i) => i.code), term).toEqual(["R1"]);
      expect((await as.query(api.inventory.searchForOrder, { orgId: ids.orgId, term })).items.map((i) => i.code), term).toEqual(["R1"]);
    }
  });

  test("la placa encuentra al propietario", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", { name: "u" });
      const orgId = await ctx.db.insert("organizations", { name: "o" });
      await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
      const clientId = await ctx.db.insert("clients", { orgId, name: "José Peña", type: "Cliente" });
      await ctx.db.insert("vehicles", { orgId, clientId, plate: "PBA-1234", make: "Kia", model: "Rio" } as never);
      return { userId, orgId };
    });
    const as = t.withIdentity({ subject: `${ids.userId}|s` });
    for (const query of ["pba1234", "pena jose"]) {
      expect((await as.query(api.clients.search, { orgId: ids.orgId, type: "Cliente", query })).map((c) => c.name), query).toEqual(["José Peña"]);
    }
  });

  test("la lista cargada en el navegador busca por placa, datos y rol", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", { name: "u" });
      const orgId = await ctx.db.insert("organizations", { name: "o" });
      await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
      const clientId = await ctx.db.insert("clients", { orgId, name: "José Peña", type: "Cliente", phone: "0991234567" });
      await ctx.db.insert("clients", { orgId, name: "Repuestos Peña", roles: ["Proveedor"] });
      await ctx.db.insert("vehicles", { orgId, clientId, plate: "PBA-1234", make: "Kia", model: "Rio" } as never);
      return { userId, orgId };
    });
    const as = t.withIdentity({ subject: `${ids.userId}|s` });
    const people = await as.query(api.clients.get, { orgId: ids.orgId });
    const plates = await as.query(api.vehicles.ownerPlates, { orgId: ids.orgId });
    const names = (term: string, role?: "Cliente" | "Proveedor") => findPeople(people, { role, term, plates }).map((p) => p.name);
    expect(names("pba1234", "Cliente")).toEqual(["José Peña"]);
    expect(names("pena 0991", "Cliente")).toEqual(["José Peña"]);
    expect(names("pena", "Proveedor")).toEqual(["Repuestos Peña"]);
    expect(names("zzz")).toEqual([]);
  });
});
