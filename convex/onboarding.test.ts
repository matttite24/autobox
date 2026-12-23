/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const owner = await ctx.db.insert("users", { name: "Dueña", email: "duena@taller.com" });
    const invited = await ctx.db.insert("users", { email: "nuevo@taller.com" });
    const other = await ctx.db.insert("users", { email: "otro@taller.com" });
    const orgId = await ctx.db.insert("organizations", { name: "Taller Uno" });
    await ctx.db.insert("memberships", { userId: owner, orgId, role: "owner" });
    const invitationId = await ctx.db.insert("invitations", { orgId, email: "nuevo@taller.com", role: "member", invitedBy: owner, createdAt: 1 });
    return { owner, invited, other, orgId, invitationId };
  });
  const as = (userId: string) => t.withIdentity({ subject: `${userId}|s` });
  return { t, as, ...ids };
}

test("la persona invitada ve la invitación, se une y no se le crea otro taller", async () => {
  const s = await setup();
  const invited = s.as(s.invited);
  expect(await invited.query(api.organizations.listMine)).toEqual([]);
  expect(await invited.query(api.organizations.myInvitations)).toMatchObject([{ orgName: "Taller Uno", role: "member", invitedBy: "Dueña" }]);

  await invited.mutation(api.organizations.acceptInvitation, { invitationId: s.invitationId });
  expect(await invited.query(api.organizations.listMine)).toMatchObject([{ name: "Taller Uno", role: "member" }]);
  expect(await invited.query(api.organizations.myInvitations)).toEqual([]);
});

test("nadie puede aceptar la invitación de otro correo", async () => {
  const s = await setup();
  expect(await s.as(s.other).query(api.organizations.myInvitations)).toEqual([]);
  await expect(s.as(s.other).mutation(api.organizations.acceptInvitation, { invitationId: s.invitationId })).rejects.toThrow("ya no está disponible");
});

test("si creó su propio taller y lo vuelven a invitar, se agrega y se limpia la invitación vieja", async () => {
  const s = await setup();
  await s.as(s.invited).mutation(api.organizations.create, { name: "Propio" });
  await s.as(s.owner).mutation(api.team.invite, { orgId: s.orgId, email: "Nuevo@Taller.com", role: "member" });
  expect(await s.as(s.invited).query(api.organizations.listMine)).toHaveLength(2);
  expect(await s.t.run((ctx) => ctx.db.query("invitations").collect())).toEqual([]);
});
