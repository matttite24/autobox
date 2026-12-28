/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

test("una cita se anota, queda vencida si nadie llega y al crear la orden se marca como convertida", async () => {
  const t = convexTest(schema, modules);
  const { userId, orgId, clientId, vehicleId, otherClient } = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "u" });
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    const otherOrg = await ctx.db.insert("organizations", { name: "otra" });
    await ctx.db.insert("memberships", { userId, orgId, role: "member" });
    const client = { name: "Ana", roles: ["Cliente" as const] };
    const clientId = await ctx.db.insert("clients", { ...client, orgId, phone: "099" });
    const otherClient = await ctx.db.insert("clients", { ...client, orgId: otherOrg });
    const vehicleId = await ctx.db.insert("vehicles", { orgId, clientId, plate: "ABC-123", make: "Kia", model: "Rio" });
    return { userId, orgId, clientId, vehicleId, otherClient };
  });
  const as = t.withIdentity({ subject: `${userId}|s` });
  const cita = { orgId, date: "2026-12-28", clientName: "Ana", clientId, vehicleId, reason: "Cambio de aceite" };

  await expect(as.mutation(api.appointments.save, { ...cita, reason: " " })).rejects.toThrow(/para qué/);
  await expect(as.mutation(api.appointments.save, { ...cita, clientId: otherClient })).rejects.toThrow(/no pertenece/);
  const tarde = await as.mutation(api.appointments.save, { ...cita, time: "15:00" });
  const sinHora = await as.mutation(api.appointments.save, { ...cita, clientId: undefined, vehicleId: undefined, clientName: "Luis" });
  const temprano = await as.mutation(api.appointments.save, { ...cita, time: "08:00" });

  const day = await as.query(api.appointments.list, { orgId, from: "2026-12-28", to: "2026-12-28" });
  expect(day.map((row) => row._id)).toEqual([temprano, tarde, sinHora]);
  expect(day[0]).toMatchObject({ plate: "ABC-123", phone: "099", vehicleLabel: "Kia Rio" });
  expect(await as.query(api.appointments.overdue, { orgId, today: "2026-12-28" })).toHaveLength(0);
  await as.mutation(api.appointments.setStatus, { id: sinHora, status: "cancelada" });
  expect(await as.query(api.appointments.overdue, { orgId, today: "2026-12-29" })).toHaveLength(2);

  const order = { orgId, clientId, vehicleId, symptoms: "- Cambio de aceite", inspection: "", appointmentId: temprano };
  const orderId = await as.mutation(api.work_orders.create, order);
  expect(await t.run((ctx) => ctx.db.get(temprano))).toMatchObject({ status: "convertida", workOrderId: orderId });
  // Una cita no genera dos órdenes, y la segunda no queda a medias
  await expect(as.mutation(api.work_orders.create, order)).rejects.toThrow(/ya no está pendiente/);
  expect(await t.run((ctx) => ctx.db.query("work_orders").collect())).toHaveLength(1);
});
