/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const owner = await ctx.db.insert("users", { email: "duena@taller.com" });
    const member = await ctx.db.insert("users", { email: "miembro@taller.com" });
    const orgId = await ctx.db.insert("organizations", { name: "Taller Uno" });
    await ctx.db.insert("memberships", { userId: owner, orgId, role: "owner" });
    await ctx.db.insert("memberships", { userId: member, orgId, role: "member" });
    return { owner, member, orgId };
  });
  const as = (userId: string) => t.withIdentity({ subject: `${userId}|s` });
  return { t, as, ...ids };
}

test("configura el taller una sola vez y crea el banco", async () => {
  const s = await setup();
  const owner = s.as(s.owner);
  const orgId = s.orgId;
  expect(await owner.query(api.setup.needed, { orgId })).toBe(true);

  const args = { orgId, asset: "motorbike" as const, taxRate: 12, paymentMethods: ["Efectivo" as const], bank: { bankName: "Pichincha", accountNumber: "2200112233" } };
  await owner.mutation(api.setup.complete, args);
  await owner.mutation(api.setup.complete, args);

  expect(await owner.query(api.setup.needed, { orgId })).toBe(false);
  expect(await owner.query(api.organizations.settings, { orgId })).toMatchObject({ commercialName: "Taller Uno", taxRate: 12, assetConfig: { assetLabel: "Moto" } });
  const banks = await s.t.run((ctx) => ctx.db.query("banks").collect());
  expect(banks).toMatchObject([{ name: "Pichincha", bankName: "Pichincha", accountNumber: "2200112233", currentBalance: 0 }]);
});

test("un miembro no lo ve ni puede configurarlo", async () => {
  const s = await setup();
  expect(await s.as(s.member).query(api.setup.needed, { orgId: s.orgId })).toBe(false);
  await expect(s.as(s.member).mutation(api.setup.complete, { orgId: s.orgId })).rejects.toThrow("Solo el propietario");
});

test("guardar Ajustes no borra lo que esa pantalla no envía", async () => {
  const s = await setup();
  const owner = s.as(s.owner);
  const orgId = s.orgId;
  await owner.mutation(api.setup.complete, { orgId, asset: "motorbike" });
  const current = (await owner.query(api.organizations.settings, { orgId }))!;
  await owner.mutation(api.organizations.upsertSettings, {
    orgId,
    commercialName: "Nuevo nombre",
    taxRate: current.taxRate,
    zeroTaxRate: current.zeroTaxRate,
    roundingMode: current.roundingMode,
    currency: current.currency,
    enabledPaymentMethods: current.enabledPaymentMethods,
    profitPlans: current.profitPlans,
  });
  expect(await owner.query(api.organizations.settings, { orgId })).toMatchObject({ commercialName: "Nuevo nombre", defaultProfitPlanId: "base-1", assetConfig: { assetLabel: "Moto" } });
});
