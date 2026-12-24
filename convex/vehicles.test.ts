/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "u" });
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const clientId = await ctx.db.insert("clients", { orgId, name: "Ana", type: "Cliente" });
    return { userId, orgId, clientId };
  });
  const as = t.withIdentity({ subject: `${ids.userId}|s` });
  const id = await as.mutation(api.vehicles.create, { orgId: ids.orgId, clientId: ids.clientId, plate: "ABC-123", make: "Kia", model: "Rio", year: 2020, color: "Rojo" });
  const list = (chips: "inactivo"[] = [], search = "") =>
    as.query(api.vehicles.page, { orgId: ids.orgId, search, chips, inactiveBefore: 1000, page: 1, size: 20 });
  return { t, as, id, list, ...ids };
}

test("no se repite la placa aunque se escriba distinto", async () => {
  const { as, orgId, clientId } = await setup();
  await expect(as.mutation(api.vehicles.create, { orgId, clientId, plate: "abc123", make: "M", model: "X" })).rejects.toThrow("ya está registrada");
});

test("vaciar un campo lo borra y no mandarlo lo conserva", async () => {
  const { as, id, clientId } = await setup();
  await as.mutation(api.vehicles.update, { id, clientId, plate: "ABC-123", make: "Kia", model: "Rio", year: null });
  const vehicle = await as.query(api.vehicles.getById, { id });
  expect(vehicle?.year).toBeUndefined();
  expect(vehicle?.color).toBe("Rojo");
});

test("lo importado del sistema anterior cuenta como última visita", async () => {
  const { t, as, id, orgId, list } = await setup();
  await t.run((ctx) =>
    ctx.db.insert("legacy_orders", { orgId, number: "H-1", date: 500, status: "Cerrada", closed: true, customerName: "Ana", vehicleId: id, plate: "ABC123", vehicleName: "Kia", total: 1, paid: 1, items: [] }),
  );
  expect((await list()).needsLegacy).toBe(true);
  await as.mutation(api.legacyOrders.dateVehicles, { orgId });
  const result = await list(["inactivo"], "ana");
  expect(result.needsLegacy).toBe(false);
  expect(result.rows[0].lastVisit).toBe(500);
  expect(result.counts.inactivo).toBe(1);
});
