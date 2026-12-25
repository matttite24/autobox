/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
const DAY = 24 * 60 * 60 * 1000;

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "u" });
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const clientId = await ctx.db.insert("clients", { orgId, name: "Ana", type: "Cliente", documentId: "0102" });
    const supplierId = await ctx.db.insert("clients", { orgId, name: "Repuestos SA", type: "Proveedor" });
    return { userId, orgId, clientId, supplierId };
  });
  const as = t.withIdentity({ subject: `${ids.userId}|s` });
  return { t, as, ...ids };
}

/** Compra de $115 por el total: recibida y sin pagar salvo que se diga otra cosa. */
const purchase = (s: Awaited<ReturnType<typeof setup>>, number: string, extra: Record<string, unknown> = {}) =>
  s.t.run((ctx) =>
    ctx.db.insert("purchases", {
      orgId: s.orgId, supplierId: s.supplierId, supplierName: "Repuestos SA", number, issueDate: 1000,
      items: [{ id: "i", description: `Filtro ${number}`, quantity: 1, unitCost: 100, total: 100 }],
      status: "Recibida", paymentStatus: "Pendiente", payments: [], createdAt: 1, updatedAt: 1,
      ...extra,
    } as never),
  );

describe("compras por páginas", () => {
  test("filtra, ordena y pagina en el servidor", async () => {
    const s = await setup();
    const late = Date.now() - DAY;
    await purchase(s, "001", { issueDate: 1000, dueDate: late });
    await purchase(s, "002", { issueDate: 2000, paymentStatus: "Pagado", payments: [{ id: "p", amount: 115, method: "Efectivo", date: 1 }] });
    await purchase(s, "003", { issueDate: 3000, status: "Borrador" });
    const page = (extra: Record<string, unknown> = {}) =>
      s.as.query(api.purchases.page, { orgId: s.orgId, status: "todas", search: "", sort: "fecha", dir: "desc", page: 1, size: 2, ...extra });
    const numbers = async (extra: Record<string, unknown> = {}) => (await page(extra)).rows.map((row) => row.number);

    expect((await page()).total).toBe(3);
    expect(await numbers()).toEqual(["003", "002"]);
    expect(await numbers({ page: 2 })).toEqual(["001"]);
    expect(await numbers({ status: "vencidas" })).toEqual(["001"]);
    expect(await numbers({ status: "pagadas" })).toEqual(["002"]);
    expect(await numbers({ status: "borradores" })).toEqual(["003"]);
    expect(await numbers({ search: "filtro 002" })).toEqual(["002"]);
    expect(await numbers({ from: 1500, to: 2500 })).toEqual(["002"]);
    expect((await s.as.query(api.purchases.open, { orgId: s.orgId })).map((row) => row.number).sort()).toEqual(["001", "003"]);
  });

  test("las notificaciones avisan solo de lo que vence y sigue sin pagar", async () => {
    const s = await setup();
    const soon = Date.now() + 2 * DAY;
    await purchase(s, "001", { dueDate: soon });
    await purchase(s, "002", { dueDate: soon, paymentStatus: "Parcial" });
    await purchase(s, "003", { dueDate: soon, paymentStatus: "Pagado" });
    await purchase(s, "004", { dueDate: Date.now() + 30 * DAY });
    await purchase(s, "005", { dueDate: soon, status: "Borrador" });
    const alerts = await s.as.query(api.notifications.get, { orgId: s.orgId });
    expect(alerts.filter((a) => a.kind === "compra_vencida")).toHaveLength(2);
  });

  test("las cotizaciones no avisan como órdenes sin iniciar", async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      const base = { orgId: s.orgId, clientId: s.clientId, status: "Pendiente" as const, createdAt: 1, updatedAt: 1 };
      await ctx.db.insert("work_orders", { ...base, number: 1 });
      await ctx.db.insert("work_orders", { ...base, number: 2, kind: "orden" });
      await ctx.db.insert("work_orders", { ...base, number: 3, kind: "cotizacion" });
    });
    const alerts = await s.as.query(api.notifications.get, { orgId: s.orgId });
    expect(alerts.filter((a) => a.kind === "orden_sin_iniciar")).toHaveLength(2);
  });
});

test("placa y documento repetidos se detectan, también en lo guardado antes", async () => {
  vi.useFakeTimers();
  const s = await setup();
  const old = await s.t.run((ctx) => ctx.db.insert("vehicles", { orgId: s.orgId, clientId: s.clientId, plate: "ABC-123", make: "M", model: "X" }));
  const add = (plate: string) => s.as.mutation(api.vehicles.create, { orgId: s.orgId, clientId: s.clientId, plate, make: "N", model: "Y" });

  await expect(add("abc123")).rejects.toThrow("ya está registrada");
  await s.t.mutation(internal.maintenance.backfill, {});
  await s.t.finishAllScheduledFunctions(vi.runAllTimers);
  vi.useRealTimers();
  expect((await s.t.run((ctx) => ctx.db.get(old)))?.plateKey).toBe("ABC123");
  await expect(add("abc 123")).rejects.toThrow("ya está registrada");

  await expect(
    s.as.mutation(api.clients.create, { orgId: s.orgId, roles: ["Cliente"], name: "Otra", documentId: " 0102 " }),
  ).rejects.toThrow("ya está registrado");
});

test("el historial antiguo se busca en el servidor y por páginas", async () => {
  const s = await setup();
  await s.t.run(async (ctx) => {
    for (let i = 1; i <= 3; i++) {
      await ctx.db.insert("legacy_orders", {
        orgId: s.orgId, number: String(i), date: i * DAY, status: "Cerrada", closed: i !== 2, customerName: "Ana", vehicleName: "Kia", plate: "ABC",
        items: [{ kind: "part", name: "Pastillas", unit: "u", quantity: 1, unitPrice: 1 }], total: 1, paid: 1,
      } as never);
    }
  });
  const search = (extra: Record<string, unknown> = {}) =>
    s.as.query(api.legacyOrders.search, { orgId: s.orgId, term: "pastillas", page: 1, size: 2, ...extra });
  expect(await search()).toMatchObject({ total: 3, rows: [{ number: "3" }, { number: "2" }] });
  expect(await search({ page: 2 })).toMatchObject({ rows: [{ number: "1" }] });
  expect((await search({ closed: true })).total).toBe(2);
  expect((await search({ term: "nada" })).total).toBe(0);
});
