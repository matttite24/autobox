/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

test("un miembro no cambia ajustes; no se guardan valores imposibles ni se desactiva una red con saldo", async () => {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    const person = async (role: "owner" | "member") => {
      const userId = await ctx.db.insert("users", { name: role });
      await ctx.db.insert("memberships", { userId, orgId, role });
      return userId;
    };
    return { orgId, owner: await person("owner"), member: await person("member") };
  });
  const owner = t.withIdentity({ subject: `${ids.owner}|s` });
  const member = t.withIdentity({ subject: `${ids.member}|s` });
  const { orgId } = ids;

  await expect(member.mutation(api.banks.create, { orgId, name: "Caja" })).rejects.toThrow("propietario");
  await expect(owner.mutation(api.payment_networks.create, { orgId, name: "Red", commissionRate: -1 })).rejects.toThrow("comisión");

  const network = await owner.mutation(api.payment_networks.create, { orgId, name: "Red", commissionRate: 3 });
  await t.run((ctx) => ctx.db.patch(network, { currentBalance: 10 }));
  await expect(owner.mutation(api.payment_networks.updateStatus, { id: network, status: "Inactivo" })).rejects.toThrow("Liquida");

  const settings = { orgId, commercialName: "o", taxRate: -1, zeroTaxRate: 0, roundingMode: "nearest" as const, currency: "USD", enabledPaymentMethods: ["Efectivo" as const], profitPlans: [] };
  await expect(owner.mutation(api.organizations.upsertSettings, settings)).rejects.toThrow("IVA");
  await expect(member.mutation(api.organizations.upsertSettings, { ...settings, taxRate: 15 })).rejects.toThrow("propietario");
  await owner.mutation(api.organizations.upsertSettings, { ...settings, taxRate: 15 });
});
