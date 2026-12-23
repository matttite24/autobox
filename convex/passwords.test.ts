/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { hashPassword, verifyPassword } from "./lib/passwordHash";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

async function setup() {
  const t = convexTest(schema, modules);
  const secret = await hashPassword("clave-anterior-1");
  const ids = await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", { name: "Taller Uno" });
    const add = async (email: string, role: "owner" | "admin" | "member") => {
      const userId = await ctx.db.insert("users", { email });
      const membershipId = await ctx.db.insert("memberships", { userId, orgId, role });
      await ctx.db.insert("authAccounts", { userId, provider: "password", providerAccountId: email, secret });
      await ctx.db.insert("authSessions", { userId, expirationTime: Date.now() + 100000 });
      return { userId, membershipId };
    };
    return { owner: await add("duena@taller.com", "owner"), admin: await add("admin@taller.com", "admin"), member: await add("miembro@taller.com", "member") };
  });
  const as = (userId: Id<"users">) => t.withIdentity({ subject: `${userId}|s` });
  const state = (userId: Id<"users">) =>
    t.run(async (ctx) => ({
      secret: (await ctx.db.query("authAccounts").withIndex("userIdAndProvider", (q) => q.eq("userId", userId)).unique())!.secret!,
      sessions: (await ctx.db.query("authSessions").withIndex("userId", (q) => q.eq("userId", userId)).collect()).length,
    }));
  return { t, as, state, ...ids };
}

test("el propietario pone una clave temporal y se cierran las sesiones del miembro", async () => {
  const s = await setup();
  const { password } = await s.as(s.owner.userId).action(api.passwords.resetMemberPassword, { membershipId: s.member.membershipId });
  const after = await s.state(s.member.userId);
  expect(password).toHaveLength(10);
  expect(await verifyPassword(password, after.secret)).toBe(true);
  expect(await verifyPassword("clave-anterior-1", after.secret)).toBe(false);
  expect(after.sessions).toBe(0);
});

test("un administrador no puede restablecer, ni nadie a un propietario", async () => {
  const s = await setup();
  await expect(s.as(s.admin.userId).action(api.passwords.resetMemberPassword, { membershipId: s.member.membershipId })).rejects.toThrow("Solo el propietario");
  await expect(s.as(s.owner.userId).action(api.passwords.resetMemberPassword, { membershipId: s.owner.membershipId })).rejects.toThrow("de un propietario");
  expect((await s.state(s.member.userId)).sessions).toBe(1);
});

test("no se restablece a quien también pertenece a otro taller", async () => {
  const s = await setup();
  await s.t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", { name: "Otro" });
    await ctx.db.insert("memberships", { userId: s.member.userId, orgId, role: "owner" });
  });
  await expect(s.as(s.owner.userId).action(api.passwords.resetMemberPassword, { membershipId: s.member.membershipId })).rejects.toThrow("otros talleres");
});

test("desde la terminal se restablece por correo", async () => {
  const s = await setup();
  const { password } = await s.t.action(internal.passwords.resetByEmail, { email: "Duena@Taller.com" });
  expect(await verifyPassword(password, (await s.state(s.owner.userId)).secret)).toBe(true);
});
