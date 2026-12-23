/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { autoMapVehicles, buildVehicles } from "./lib/importVehicles";

const modules = import.meta.glob("./**/*.*s");
const headers = ["Placa", "Marca", "Modelo", "Cliente", "Cédula", "Km"];
const build = (rows: string[][], extra: Partial<Parameters<typeof buildVehicles>[2]> = {}) =>
  buildVehicles(rows.map((cells, i) => ({ line: i + 2, cells })), autoMapVehicles(headers), {
    createOwners: true,
    fixZeros: true,
    identifierLabel: "Placa",
    people: [{ name: "José Núñez", documentId: "0912345678" }, { name: "Ana Paz" }, { name: "Ana Paz" }],
    vehicles: [{ plate: "PBA-1234", make: "Kia", model: "Rio" }],
    ...extra,
  });

describe("importación de vehículos", () => {
  test("concilia, encuentra al propietario y detecta problemas", () => {
    const rows = build([
      ["pba1234", "", "", "", "", "45.000 km"],
      ["ABC-111", "Honda", "CB", "otro nombre", "912345678", ""],
      ["ABC-222", "Honda", "CB", "Luis Vera", "", ""],
      ["ABC-333", "Honda", "CB", "luis vera", "", ""],
      ["abc 222", "Honda", "CB", "Luis Vera", "", ""],
      ["ABC-444", "Honda", "CB", "Ana Paz", "", ""],
      ["ABC-555", "Honda", "", "", "", "muchos"],
    ]);

    expect(rows[0]).toMatchObject({ errors: [], duplicateOf: "Kia Rio", data: { mileage: 45000 } });
    expect(rows[1]).toMatchObject({ errors: [], ownerLabel: "José Núñez", newOwner: undefined });
    expect(rows[2].newOwner).toBe("luis vera");
    expect(rows[3].newOwner).toBe("luis vera");
    expect(rows[4].errors).toContain("Placa repetida en el archivo");
    expect(rows[5].errors[0]).toMatch(/varias personas/);
    expect(rows[6].errors).toEqual(["Falta el modelo", "Kilometraje no válido", "Falta el propietario"]);
  });

  test("sin crear propietarios, los desconocidos son error", () => {
    expect(build([["ABC-222", "Honda", "CB", "Luis Vera", "", ""]], { createOwners: false })[0].errors).toEqual(["El propietario no existe"]);
  });
});

test("guarda propietarios y vehículos, y actualiza sin borrar", async () => {
  const t = convexTest(schema, modules);
  const { userId, orgId } = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email: "duena@taller.com" });
    const orgId = await ctx.db.insert("organizations", { name: "Uno" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    return { userId, orgId };
  });
  const owner = t.withIdentity({ subject: `${userId}|s` });
  const items = [
    { plate: "abc-111", make: "Honda", model: "CB", version: "160F", notes: "Llave de repuesto", pin: "0042", color: "Rojo", ownerName: "Luis Vera" },
    { plate: "ABC-222", make: "Honda", model: "XR", ownerName: "luis vera", ownerDocument: "0102030405" },
    { plate: "ABC-333", make: "Honda", model: "XR" },
  ];

  expect(await owner.mutation(api.vehicles.bulkCreate, { orgId, createOwners: true, items })).toEqual({ created: 2, updated: 0, skipped: 1, owners: 1 });

  const update = [{ plate: "ABC111", make: "", model: "", mileage: 500 }];
  expect(await owner.mutation(api.vehicles.bulkCreate, { orgId, items: update })).toMatchObject({ skipped: 1 });
  expect(await owner.mutation(api.vehicles.bulkCreate, { orgId, items: update, updateExisting: true })).toMatchObject({ updated: 1 });

  const vehicles = await t.run((ctx) => ctx.db.query("vehicles").collect());
  expect(vehicles).toHaveLength(2);
  expect(vehicles[0]).toMatchObject({ make: "Honda", model: "CB", color: "Rojo", mileage: 500, version: "160F", notes: "Llave de repuesto", pin: "0042" });

  // El formulario: vacía borra la versión
  await owner.mutation(api.vehicles.update, { id: vehicles[0]._id, clientId: vehicles[0].clientId, plate: "ABC-111", make: "Honda", model: "CB", version: "" });
  expect((await t.run((ctx) => ctx.db.get(vehicles[0]._id)))?.version).toBeUndefined();
  expect(vehicles[0].clientId).toBe(vehicles[1].clientId);
});
