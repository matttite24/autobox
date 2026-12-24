/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { createSuggester, netLines } from "./lib/legacyMigration";
import * as money from "./lib/money";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Dueño" });
    const orgId = await ctx.db.insert("organizations", { name: "Taller" });
    await ctx.db.insert("memberships", { orgId, userId, role: "owner" });
    const clientId = await ctx.db.insert("clients", { orgId, name: "Ana", type: "Cliente" });
    const vehicleId = await ctx.db.insert("vehicles", { orgId, clientId, plate: "ABC-1", make: "Mazda", model: "3" });
    const categoryId = await ctx.db.insert("categories", { orgId, name: "Frenos" });
    const inventoryId = await ctx.db.insert("inventory", { orgId, name: "Pastilla de freno", code: "P1", categoryId, quantity: 10, salePrice: 20, status: "Activo", createdAt: 1, updatedAt: 1 });
    const legacyId = await ctx.db.insert("legacy_orders", {
      orgId, number: "ODS-1", date: 1_000_000, status: "En proceso", closed: false, customerName: "Ana", plate: "ABC-1", vehicleName: "Mazda 3",
      total: 57.5, paid: 10, reason: "Ruido",
      items: [
        { kind: "part", name: "PASTILLA DE FRENO", quantity: 2, unit: "un", unitPrice: 23 },
        { kind: "service", name: "Cambio", quantity: 1, unit: "un", unitPrice: 11.5 },
      ],
    });
    return { userId, orgId, clientId, vehicleId, inventoryId, legacyId };
  });
  const as = t.withIdentity({ subject: `${ids.userId}|s`, issuer: "test" });
  const migrate = (deduct: boolean, collected = true, status: "Pendiente" | "Completada" = "Completada") =>
    as.mutation(api.legacyMigration.migrate, {
      id: ids.legacyId, clientId: ids.clientId, vehicleId: ids.vehicleId, status, collected,
      lines: [
        { index: 0, action: "use", targetId: ids.inventoryId, deduct },
        { index: 1, action: "create" },
      ],
    });
  return { t, as, ids, migrate };
}

describe("migrar una orden histórica", () => {
  test("los precios con IVA conservan el total", () => {
    for (const gross of [57.5, 30.75, 46.11, 134.5]) {
      const net = netLines([{ quantity: 1, unitPrice: gross }], 15);
      expect(Math.abs(money.sub(money.withTax(net[0].total, 15).total, gross))).toBeLessThanOrEqual(0.01);
    }
    expect(netLines([{ quantity: 2, unitPrice: 23 }, { quantity: 1, unitPrice: 11.5 }], 15).map((l) => l.total)).toEqual([40, 10]);
  });

  test("propone el nombre más parecido", () => {
    const suggest = createSuggester(["Pastilla de freno", "Filtro de aceite"], (n) => n);
    expect(suggest("PASTILLAS FRENO DE")[0].candidate).toBe("Pastilla de freno");
  });

  test("queda completada y sin descontar stock", async () => {
    const { t, ids, migrate, as } = await setup();
    const { orderId } = await migrate(false);
    const state = await t.run(async (ctx) => ({
      order: await ctx.db.get(orderId),
      product: await ctx.db.get(ids.inventoryId),
      legacy: await ctx.db.get(ids.legacyId),
      cash: await ctx.db.query("finance_transactions").collect(),
      services: await ctx.db.query("services").collect(),
    }));
    expect(state.order?.status).toBe("Completada");
    expect(state.order?.items?.[0].inventoryId).toBeUndefined();
    expect(state.order?.payments?.[0].amount).toBe(57.5);
    expect(state.product?.quantity).toBe(10);
    expect(state.legacy?.replacedBy).toBe(1);
    expect(state.cash).toEqual([]);
    expect(state.services.map((s) => s.name)).toEqual(["Cambio"]);
    await expect(migrate(false)).rejects.toThrow("Ya se convirtió");
    const prepared = await as.query(api.legacyMigration.prepare, { id: ids.legacyId });
    expect(prepared.lines[1].match?.name).toBe("Cambio");
  });

  test("en Recepción no descuenta hasta iniciar la reparación", async () => {
    const { t, as, ids, migrate } = await setup();
    const { orderId } = await migrate(true, false, "Pendiente");
    const quantity = () => t.run(async (ctx) => (await ctx.db.get(ids.inventoryId))?.quantity);
    expect(await quantity()).toBe(10);
    await as.mutation(api.work_orders.updateStatus, { id: orderId, status: "En Progreso" });
    expect(await quantity()).toBe(8);
  });

  test("una completada vuelve a Entregado sin mover stock, salvo que esté facturada", async () => {
    const { t, as, ids, migrate } = await setup();
    const { orderId } = await migrate(true);
    await as.mutation(api.work_orders.updateStatus, { id: orderId, status: "Entregado" });
    expect((await t.run((ctx) => ctx.db.get(orderId)))?.status).toBe("Entregado");
    expect((await t.run((ctx) => ctx.db.get(ids.inventoryId)))?.quantity).toBe(8);
    await t.run((ctx) => ctx.db.patch(orderId, { status: "Completada", facturacionStatus: "enviada" }));
    await expect(as.mutation(api.work_orders.updateStatus, { id: orderId, status: "Entregado" })).rejects.toThrow("facturada");
  });

  test("descuenta stock si se elige, y al eliminar lo devuelve y libera la histórica", async () => {
    const { t, as, ids, migrate } = await setup();
    const { orderId } = await migrate(true, false);
    const quantity = () => t.run(async (ctx) => (await ctx.db.get(ids.inventoryId))?.quantity);
    expect(await quantity()).toBe(8);
    expect((await t.run((ctx) => ctx.db.get(orderId)))?.payments).toEqual([]);
    await as.mutation(api.work_orders.remove, { id: orderId });
    expect(await quantity()).toBe(10);
    expect((await t.run((ctx) => ctx.db.get(ids.legacyId)))?.replacedBy).toBeUndefined();
  });
});
