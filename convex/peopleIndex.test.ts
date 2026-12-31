/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
type Role = "Cliente" | "Proveedor" | "Trabajador";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** `old`: personas anteriores al índice. */
async function shop(old: { name: string; type?: Role; roles?: Role[]; phone?: string }[] = []) {
  const t = convexTest(schema, modules);
  const { userId, orgId } = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Ana" });
    const orgId = await ctx.db.insert("organizations", { name: "Taller" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    for (const person of old) await ctx.db.insert("clients", { orgId, ...person });
    // Otro taller con un nombre igual: nunca debe aparecer
    const other = await ctx.db.insert("organizations", { name: "Otro" });
    await ctx.db.insert("clients", { orgId: other, name: "José Peña ajeno", roles: ["Cliente", "Proveedor"] });
    return { userId, orgId };
  });
  const as = t.withIdentity({ subject: `${userId}|s` });
  const add = (name: string, roles: Role[] = ["Cliente"], extra: { documentId?: string; phone?: string; email?: string } = {}) =>
    as.mutation(api.clients.create, { orgId, name, roles, ...extra });
  const search = async (query: string, type?: Role) => (await as.query(api.clients.search, { orgId, query, type })).map((p) => p.name);
  const page = async (args: { type?: Role; search?: string; page?: number; size?: number } = {}) => {
    const r = await as.query(api.clients.page, { orgId, search: "", page: 1, size: 10, ...args });
    return { names: r.rows.map((p) => p.name), total: r.total, page: r.page };
  };
  const byRole = async (type: Role) => (await as.query(api.clients.get, { orgId, type })).map((p) => p.name);
  const counter = () => t.run((ctx) => ctx.db.query("people_counts").withIndex("by_org", (q) => q.eq("orgId", orgId)).unique());
  const prepare = async () => {
    await t.mutation(internal.clients.buildIndex, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  };
  const car = (clientId: Id<"clients">, plate: string) => as.mutation(api.vehicles.create, { orgId, clientId, plate, make: "Kia", model: "Rio" });
  return { t, as, orgId, add, search, page, byRole, counter, prepare, car };
}

test("un taller nuevo nace con el índice listo y busca por trozos, datos y rol", async () => {
  const s = await shop();
  await s.add("José Peña", ["Cliente"], { documentId: "0912345678", phone: "099 123 4567", email: "jpena@correo.com" });
  await s.add("Repuestos Peña", ["Proveedor"]);
  expect(await s.counter()).toMatchObject({ ready: true, total: 2, cliente: 1, proveedor: 1, trabajador: 0 });
  for (const term of ["jose", "pena jos", "pen jose", "eña jo", "0912345678", "345678", "0991234567", "099 123", "jpena@correo.com"]) {
    expect(await s.search(term, "Cliente"), term).toEqual(["José Peña"]);
  }
  expect(await s.search("peña", "Proveedor")).toEqual(["Repuestos Peña"]);
  expect((await s.search("peña")).sort()).toEqual(["José Peña", "Repuestos Peña"]);
  for (const term of ["zzz", " ", "-"]) expect(await s.search(term), term).toEqual([]);
});

test("la placa sigue al dueño del vehículo", async () => {
  const s = await shop();
  const ana = await s.add("Ana");
  const luis = await s.add("Luis");
  const id = await s.car(ana, "PBA-1234");
  for (const term of ["pba1234", "PBA-1234", "1234"]) expect(await s.search(term), term).toEqual(["Ana"]);
  await s.as.mutation(api.vehicles.update, { id, clientId: luis, plate: "PBA-1234", make: "Kia", model: "Rio" });
  expect(await s.search("pba1234")).toEqual(["Luis"]);
  await s.as.mutation(api.vehicles.update, { id, clientId: luis, plate: "XYZ-9876", make: "Kia", model: "Rio" });
  expect(await s.search("pba1234")).toEqual([]);
  expect(await s.search("xyz9876")).toEqual(["Luis"]);
  await s.as.mutation(api.vehicles.remove, { id });
  expect(await s.search("xyz9876")).toEqual([]);
});

test("importar vehículos deja la placa en su dueño, nuevo o existente", async () => {
  const s = await shop();
  await s.add("Repuestos Sur", ["Proveedor"], { documentId: "1790000000001" });
  await s.as.mutation(api.vehicles.bulkCreate, {
    orgId: s.orgId,
    createOwners: true,
    items: [
      { plate: "AAA-111", make: "Kia", model: "Rio", ownerName: "Repuestos Sur", ownerDocument: "1790000000001" },
      { plate: "BBB-222", make: "Kia", model: "Rio", ownerName: "Nuevo Dueño" },
    ],
  });
  expect(await s.search("aaa111", "Cliente")).toEqual(["Repuestos Sur"]);
  expect(await s.search("bbb222", "Cliente")).toEqual(["Nuevo Dueño"]);
  expect(await s.counter()).toMatchObject({ total: 2, cliente: 2, proveedor: 1 });
});

test("los totales y las listas por rol siguen a cada cambio", async () => {
  const s = await shop();
  const ana = await s.add("Ana");
  const luis = await s.add("Luis", ["Trabajador"]);
  await s.as.mutation(api.clients.addSupplierRole, { id: ana });
  await s.as.mutation(api.clients.bulkCreate, { orgId: s.orgId, items: [{ name: "Eva", type: "Proveedor" }] });
  expect(await s.byRole("Proveedor")).toEqual(["Eva", "Ana"]);
  expect(await s.byRole("Trabajador")).toEqual(["Luis"]);
  expect(await s.counter()).toMatchObject({ total: 3, cliente: 1, proveedor: 2, trabajador: 1 });
  await s.as.mutation(api.clients.update, { id: luis, name: "Lucho", roles: ["Cliente"] });
  await s.as.mutation(api.clients.remove, { id: ana });
  expect(await s.counter()).toMatchObject({ total: 2, cliente: 1, proveedor: 1, trabajador: 0 });
  expect(await s.search("luis")).toEqual([]);
  expect(await s.search("lucho")).toEqual(["Lucho"]);
});

test("las páginas dan lo mismo antes y después de preparar el índice", async () => {
  const s = await shop([{ name: "Uno" }, { name: "Dos", type: "Proveedor" }, { name: "Tres Peña", roles: ["Cliente", "Proveedor"] }, { name: "Cuatro" }]);
  const all = async () => [
    await s.page({ size: 2 }), await s.page({ size: 2, page: 2 }), await s.page({ size: 2, page: 9 }),
    await s.page({ type: "Cliente", size: 2, page: 2 }), await s.page({ type: "Proveedor" }), await s.page({ search: "pena" }),
    await s.byRole("Proveedor"), await s.search("peña"),
  ];
  const before = await all();
  // Tocar a una persona no da por listo un índice al que le faltan las demás
  await s.add("Cinco");
  expect(await s.counter()).toMatchObject({ ready: false });
  expect((await s.page()).total).toBe(5);
  const cinco = (await s.as.query(api.clients.search, { orgId: s.orgId, query: "cinco" }))[0];
  await s.as.mutation(api.clients.remove, { id: cinco._id });
  await s.prepare();
  await s.prepare(); // Repetirlo no duplica
  expect(await s.counter()).toMatchObject({ ready: true, total: 4, cliente: 3, proveedor: 2 });
  expect(await all()).toEqual(before);
});

test("byDocument da la persona de ese RUC en este taller", async () => {
  const s = await shop();
  await s.add("Repuestos Sur", ["Proveedor"], { documentId: "1790000000001" });
  const find = (documentId: string) => s.as.query(api.clients.byDocument, { orgId: s.orgId, documentId });
  expect(await find(" 1790000000001 ")).toMatchObject({ name: "Repuestos Sur" });
  expect(await find("999")).toBeNull();
});
