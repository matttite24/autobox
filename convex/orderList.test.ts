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
    const clientId = await ctx.db.insert("clients", { orgId, name: "Ana Ruiz", type: "Cliente" });
    const vehicleId = await ctx.db.insert("vehicles", { orgId, clientId, plate: "PBA1234", make: "M", model: "X" });
    return { userId, orgId, clientId, vehicleId };
  });
  return { t, ids, as: t.withIdentity({ subject: `${ids.userId}|s` }) };
}

test("el historial revisa todas las órdenes y entrega solo la página", async () => {
  const { t, ids, as } = await setup();
  await t.run(async (ctx) => {
    for (let number = 1; number <= 520; number++) {
      await ctx.db.insert("work_orders", {
        orgId: ids.orgId, clientId: ids.clientId, vehicleId: ids.vehicleId, number,
        status: "Completada", statusChangedAt: number, createdAt: number, updatedAt: number,
      });
    }
  });
  const args = { orgId: ids.orgId, view: "historial" as const, status: "Todas" as const, search: "", page: 1, size: 20 };
  const first = await as.query(api.work_orders.history, args);
  expect([first.total, first.rows.length, first.rows[0].number, first.capped]).toEqual([520, 20, 520, false]);
  const last = await as.query(api.work_orders.history, { ...args, page: 26 });
  expect(last.rows.at(-1)?.number).toBe(1);
  const found = await as.query(api.work_orders.history, { ...args, search: "#5" });
  expect(found.rows[0].number).toBe(5);
  const dated = await as.query(api.work_orders.history, { ...args, from: 10, to: 13 });
  expect(dated.rows.map((o) => o.number)).toEqual([12, 11, 10]);
});

test("una cotización se edita y solo pasa a orden con vehículo", async () => {
  const { t, ids, as } = await setup();
  const id = await as.mutation(api.work_orders.createCotizacion, { orgId: ids.orgId, clientId: ids.clientId });
  await expect(as.mutation(api.work_orders.convertToOrden, { id })).rejects.toThrow("vehículo");
  await as.mutation(api.work_orders.updateDetails, {
    id, clientId: ids.clientId, vehicleId: ids.vehicleId, symptoms: "- Frenos", inspection: "",
  });
  await as.mutation(api.work_orders.convertToOrden, { id });
  const order = await t.run((ctx) => ctx.db.get(id));
  expect([order?.kind, order?.vehicleId, order?.symptoms]).toEqual(["orden", ids.vehicleId, "- Frenos"]);
  expect(order?.statusChangedAt).toBeGreaterThan(0);
});

test("facturadas y sin facturar reparten las órdenes completadas", async () => {
  const { t, ids, as } = await setup();
  await t.run(async (ctx) => {
    const states = [undefined, "enviada", "enviando", "error"] as const;
    for (const [index, facturacionStatus] of states.entries()) {
      await ctx.db.insert("work_orders", {
        orgId: ids.orgId, clientId: ids.clientId, vehicleId: ids.vehicleId, number: index + 1, facturacionStatus,
        status: "Completada", statusChangedAt: index + 1, createdAt: 1, updatedAt: 1,
      });
    }
  });
  const numbers = async (status: "Facturada" | "SinFacturar") =>
    (await as.query(api.work_orders.history, { orgId: ids.orgId, view: "historial", status, search: "", page: 1, size: 20 })).rows.map((o) => o.number);
  expect(await numbers("Facturada")).toEqual([3, 2]);
  expect(await numbers("SinFacturar")).toEqual([4, 1]);
});
