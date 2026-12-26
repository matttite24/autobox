import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { ecuadorTime, linker, parseItems, parseLegacyOrders } from "./lib/legacyOrders";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

test("líneas: coma decimal en la cantidad, nombres con guiones y saltos de línea", () => {
  const { items, leftover } = parseItems('ACEITE 5W30 - O.E.M - 1,5 uds - 60.40 $\nFILTRO\nDE AIRE, 2 - 1 uds - 2.50 $', "part");
  expect(items).toEqual([
    { kind: "part", name: "ACEITE 5W30 - O.E.M", quantity: 1.5, unit: "uds", unitPrice: 60.4 },
    { kind: "part", name: "FILTRO DE AIRE, 2", quantity: 1, unit: "uds", unitPrice: 2.5 },
  ]);
  expect(leftover).toBe("");
  expect(parseItems("texto suelto", "service")).toEqual({ items: [], leftover: "texto suelto" });
});

test("las fechas son hora de Ecuador", () => {
  const expected = Date.UTC(2026, 11, 7, 20, 30);
  expect(ecuadorTime("07.12.2026 15:30")).toBe(expected);
  expect(ecuadorTime(new Date(Date.UTC(2026, 11, 7, 15, 30)))).toBe(expected);
});

test("lee por posición y rechaza otro archivo", () => {
  const header = Array(68).fill("");
  const names: [number, string][] = [[0, "Creado en"], [2, "Orden #"], [3, "Tipo de orden"], [4, "Estado"], [5, "Nombre del cliente"], [6, "Teléfono del cliente"], [10, "Marca de activos"], [11, "Modelo de activos"], [13, "Número de serie"], [15, "Pagado"], [16, "Completado en"], [22, "Suma"], [23, "Notas del especialista"], [24, "Servicios/Obras"], [25, "Productos"], [31, "Notas del gerente"], [35, "Mal funcionamiento"], [47, "Kilometraje"], [66, "Número de placa"]];
  for (const [i, name] of names) header[i] = name;
  const row = Array(68).fill("");
  Object.assign(row, { 0: "07.12.2026 10:00", 2: "ODS-1", 4: "Pend. de Pago", 5: "Ana", 15: "10.00", 22: 30.75, 24: "ESCANEO - 1 uds - 20.00 $" });
  const { orders, problems } = parseLegacyOrders([header, row, row]);
  expect(orders).toHaveLength(1);
  expect(orders[0]).toMatchObject({ number: "ODS-1", closed: false, total: 30.75, paid: 10, items: [{ kind: "service", name: "ESCANEO" }] });
  expect(problems[0]).toContain("repetida");
  expect(() => parseLegacyOrders([["Nombre"], ["x"]])).toThrow("no parece");
});

test("enlace: por placa, sin placa por modelo y dueño, y ante la duda no enlaza", () => {
  const link = linker(
    [{ _id: "a", name: "Ana Paz", phone: "0991111111" }, { _id: "a2", name: "ANA PAZ", phone: "0992222222" }, { _id: "b", name: "Beto" }],
    [{ _id: "v1", plate: "AB-123", make: "Honda", model: "CB", clientId: "b" }, { _id: "v2", plate: "", make: "Suzuki", model: "GN", clientId: "a" }],
  );
  expect(link({ customerName: "beto", plate: "ab123" })).toMatchObject({ client: { _id: "b" }, vehicle: { _id: "v1" } });
  expect(link({ customerName: "Ana Paz", plate: "9-0001", make: "SUZUKI", model: "gn" })).toMatchObject({ client: { _id: "a" }, vehicle: { _id: "v2" } });
  expect(link({ customerName: "Ana Paz", customerPhone: "0992222222", plate: "" }).client?._id).toBe("a2");
  expect(link({ customerName: "Ana Paz", plate: "" })).toEqual({ client: undefined, vehicle: undefined });
});

test("importar dos veces no duplica; solo el propietario; no crea órdenes ni deja borrar al cliente", async () => {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", {});
    const workerId = await ctx.db.insert("users", {});
    const orgId = await ctx.db.insert("organizations", { name: "Uno" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    await ctx.db.insert("memberships", { userId: workerId, orgId, role: "member" });
    const clientId = await ctx.db.insert("clients", { orgId, name: "Ana", type: "Cliente" });
    return { userId, workerId, orgId, clientId };
  });
  const owner = t.withIdentity({ subject: `${ids.userId}|s` });
  const worker = t.withIdentity({ subject: `${ids.workerId}|s` });
  const orders = [{ number: "ODS-1", date: 1, status: "Listo", closed: true, customerName: "Ana", clientId: ids.clientId, plate: "", vehicleName: "", total: 5, paid: 0, items: [] }];
  await expect(worker.mutation(api.legacyOrders.importBatch, { orgId: ids.orgId, orders })).rejects.toThrow("propietario");
  expect(await owner.mutation(api.legacyOrders.importBatch, { orgId: ids.orgId, orders })).toEqual({ created: 1, updated: 0 });
  expect(await owner.mutation(api.legacyOrders.importBatch, { orgId: ids.orgId, orders })).toEqual({ created: 0, updated: 1 });
  expect(await worker.query(api.legacyOrders.list, { orgId: ids.orgId })).toHaveLength(1);
  expect(await t.run((ctx) => ctx.db.query("work_orders").collect())).toHaveLength(0);
  await expect(owner.mutation(api.clients.remove, { id: ids.clientId })).rejects.toThrow("históricas");
  const [saved] = await worker.query(api.legacyOrders.list, { orgId: ids.orgId });
  await expect(worker.mutation(api.legacyOrders.markReplaced, { id: saved._id, orderNumber: 9 })).rejects.toThrow("No existe");
  expect(await owner.mutation(api.legacyOrders.removeBatch, { orgId: ids.orgId })).toBe(1);
});

test("la lista lee por páginas y el conteo por día sigue a las importaciones", async () => {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", {});
    const orgId = await ctx.db.insert("organizations", { name: "Uno" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    return { userId, orgId };
  });
  const owner = t.withIdentity({ subject: `${ids.userId}|s` });
  const orgId = ids.orgId;
  const day = (d: number) => Date.UTC(2025, 0, d, 15);
  const order = (n: number, closed = true) => ({ number: `ODS-${n}`, date: day(n), status: "Listo", closed, customerName: "", plate: "", vehicleName: "", total: 1, paid: 0, items: [] });
  const count = async () => (await owner.query(api.legacyOrders.summary, { orgId }))!.reduce((sum, [, closed, open]) => sum + closed + open, 0);

  await owner.mutation(api.legacyOrders.importBatch, { orgId, orders: [order(1), order(2, false), order(3)] });
  expect(await owner.query(api.legacyOrders.summary, { orgId })).toBeNull();
  await owner.mutation(api.legacyOrders.buildSummary, { orgId });
  expect(await count()).toBe(3);

  const numbers = async (args: { page: number; closed?: boolean; from?: number; to?: number }) =>
    (await owner.query(api.legacyOrders.page, { orgId, size: 2, ...args })).map((o) => o.number);
  expect(await numbers({ page: 1 })).toEqual(["ODS-3", "ODS-2"]);
  expect(await numbers({ page: 2 })).toEqual(["ODS-1"]);
  expect(await numbers({ page: 1, closed: false })).toEqual(["ODS-2"]);
  expect(await numbers({ page: 1, from: day(2), to: day(3) })).toEqual(["ODS-2"]);

  // Reimportar no duplica el conteo; cambiar de estado lo mueve
  await owner.mutation(api.legacyOrders.importBatch, { orgId, orders: [order(2), order(4)] });
  expect(await count()).toBe(4);
  expect((await owner.query(api.legacyOrders.summary, { orgId }))!.every(([, , open]) => open === 0)).toBe(true);
  await owner.mutation(api.legacyOrders.removeBatch, { orgId });
  expect(await count()).toBe(0);
});

test("la búsqueda usa el índice y solo recorre todo si no encuentra o se pide", async () => {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", {});
    const orgId = await ctx.db.insert("organizations", { name: "Uno" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    return { userId, orgId };
  });
  const as = t.withIdentity({ subject: `${ids.userId}|s` });
  const base = { status: "Listo", closed: true, vehicleName: "", total: 5, paid: 0, items: [] };
  await as.mutation(api.legacyOrders.importBatch, {
    orgId: ids.orgId,
    orders: [
      { ...base, number: "ODS-1", date: 1, customerName: "José Peña", plate: "PBA-1234", items: [{ kind: "part" as const, name: "Filtro de aire", quantity: 1, unit: "uds", unitPrice: 5 }] },
      { ...base, number: "ODS-2", date: 2, customerName: "Beto", plate: "", items: [{ kind: "part" as const, name: "Portafiltro", quantity: 1, unit: "uds", unitPrice: 5 }] },
    ],
  });
  const search = async (term: string, deep?: boolean) => {
    const result = await as.query(api.legacyOrders.search, { orgId: ids.orgId, term, page: 1, size: 20, deep });
    return { numbers: result.rows.map((row) => row.number), partial: result.partial };
  };
  expect(await search("pba1234")).toEqual({ numbers: ["ODS-1"], partial: true });
  expect(await search("pena")).toEqual({ numbers: ["ODS-1"], partial: true });
  expect(await search("filtro")).toEqual({ numbers: ["ODS-1"], partial: true });
  expect(await search("filtro", true)).toEqual({ numbers: ["ODS-2", "ODS-1"], partial: false });
  expect(await search("tafil")).toEqual({ numbers: ["ODS-2"], partial: false });
});
