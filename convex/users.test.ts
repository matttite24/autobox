/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

test("cada usuario cambia su propio nombre", async () => {
  const t = convexTest(schema, modules);
  const [userId, otherId] = await t.run(async (ctx) => [await ctx.db.insert("users", { name: "antes" }), await ctx.db.insert("users", { name: "otro" })]);
  const as = t.withIdentity({ subject: `${userId}|s` });
  await as.mutation(api.users.updateName, { name: "  María Pérez " });
  await expect(as.mutation(api.users.updateName, { name: " " })).rejects.toThrow(/nombre/);
  await expect(t.mutation(api.users.updateName, { name: "Nadie" })).rejects.toThrow(/sesión/);
  expect(await t.run(async (ctx) => [(await ctx.db.get(userId))!.name, (await ctx.db.get(otherId))!.name])).toEqual(["María Pérez", "otro"]);
});
