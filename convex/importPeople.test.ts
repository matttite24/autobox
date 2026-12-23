/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { autoMap, buildPeople } from "./lib/importPeople";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

test("concilia cabeceras con otros nombres, une apellidos y recupera ceros", () => {
  const mapping = autoMap(["Cédula", "NOMBRES", "Apellidos", "Celular", "Ciudad"]);
  expect(mapping).toMatchObject({ documentId: 0, name: 1, lastName: 2, phone: 3, email: -1, roles: -1 });

  const [ok, bad, repeated] = buildPeople(
    [
      { line: 2, cells: ["912345678", "Ana", "Pérez", "991234567", "Puyo"] },
      { line: 3, cells: ["1.79E+12", "", "", "", ""] },
      { line: 4, cells: ["0912345678", "Otra", "", "", ""] },
    ],
    mapping,
    { defaultRole: "Cliente", fixZeros: true, existing: [{ name: "Ana vieja", documentId: "0912345678" }] },
  );
  expect(ok).toMatchObject({ errors: [], duplicateOf: "Ana vieja", data: { name: "Ana Pérez", documentId: "0912345678", phone: "0991234567", type: "Cliente" } });
  expect(bad.errors).toEqual(["Falta el nombre", "CI/RUC dañado: formatea la columna como texto"]);
  expect(repeated.errors).toEqual(["CI/RUC repetido en el archivo"]);
});

test("omite o actualiza a quien ya existe, sin borrar datos con celdas vacías", async () => {
  const t = convexTest(schema, modules);
  const { userId, orgId } = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email: "duena@taller.com" });
    const orgId = await ctx.db.insert("organizations", { name: "Uno" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    await ctx.db.insert("clients", { orgId, name: "Ana", documentId: "0912345678", phone: "0990000000", roles: ["Cliente"] });
    return { userId, orgId };
  });
  const owner = t.withIdentity({ subject: `${userId}|s` });
  const items = [
    { name: "Ana Pérez", documentId: "0912345678", roles: ["Proveedor" as const] },
    { name: "Beto", type: "Trabajador" as const, address: "Centro" },
  ];

  expect(await owner.mutation(api.clients.bulkCreate, { orgId, items: [items[0]] })).toEqual({ created: 0, updated: 0, skipped: 1 });
  expect(await owner.mutation(api.clients.bulkCreate, { orgId, items, updateExisting: true })).toEqual({ created: 1, updated: 1, skipped: 0 });

  const people = await t.run((ctx) => ctx.db.query("clients").collect());
  expect(people).toMatchObject([
    { name: "Ana Pérez", phone: "0990000000", roles: ["Cliente", "Proveedor"] },
    { name: "Beto", address: "Centro", roles: ["Trabajador"], employmentStatus: "Activo" },
  ]);
});
