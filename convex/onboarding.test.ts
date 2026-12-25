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
    return { owner, invited, other, orgId };
  });
  const as = (userId: string) => t.withIdentity({ subject: `${userId}|s` });
  return { t, as, ...ids };
}

const invite = (s: Awaited<ReturnType<typeof setup>>, email = "nuevo@taller.com") =>
  s.as(s.owner).mutation(api.team.invite, { orgId: s.orgId, email, role: "member" });

test("con el enlace, la persona invitada ve la invitación, se une y no se le crea otro taller", async () => {
  const s = await setup();
  const { token } = await invite(s, "Nuevo@Taller.com");
  const invited = s.as(s.invited);
  expect(await invited.query(api.organizations.listMine)).toEqual([]);
  expect(await invited.query(api.organizations.invitation, { token })).toMatchObject({ orgName: "Taller Uno", role: "member", invitedBy: "Dueña", emailMatches: true });

  await invited.mutation(api.organizations.acceptInvitation, { token });
  expect(await invited.query(api.organizations.listMine)).toMatchObject([{ name: "Taller Uno", role: "member" }]);
  expect(await invited.query(api.organizations.invitation, { token })).toBeNull();
});

test("tener cuenta con ese correo no basta: nadie entra sin aceptar con el enlace", async () => {
  const s = await setup();
  await invite(s);
  expect(await s.as(s.invited).query(api.organizations.listMine)).toEqual([]);
  await expect(s.as(s.invited).mutation(api.organizations.acceptInvitation, { token: "inventado" })).rejects.toThrow("ya no está disponible");
});

test("el enlace no sirve con otro correo, caducado ni después de generar otro", async () => {
  const s = await setup();
  const { token } = await invite(s);
  expect(await s.as(s.other).query(api.organizations.invitation, { token })).toMatchObject({ emailMatches: false });
  await expect(s.as(s.other).mutation(api.organizations.acceptInvitation, { token })).rejects.toThrow("ya no está disponible");

  const next = await invite(s);
  await expect(s.as(s.invited).mutation(api.organizations.acceptInvitation, { token })).rejects.toThrow("ya no está disponible");

  await s.t.run(async (ctx) => {
    for (const row of await ctx.db.query("invitations").collect()) await ctx.db.patch(row._id, { expiresAt: Date.now() - 1 });
  });
  expect(await s.as(s.invited).query(api.organizations.invitation, next)).toBeNull();
  await expect(s.as(s.invited).mutation(api.organizations.acceptInvitation, next)).rejects.toThrow("ya no está disponible");
});

test("la base no guarda la clave del enlace", async () => {
  const s = await setup();
  const { token } = await invite(s);
  expect(JSON.stringify(await s.t.run((ctx) => ctx.db.query("invitations").collect()))).not.toContain(token);
});
