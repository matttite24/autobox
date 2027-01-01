/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { allocateInstallments } from "./lib/installments";

const modules = import.meta.glob("./**/*.*s");
const stamp = { createdAt: 0, updatedAt: 0 };

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "u" });
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const supplierId = await ctx.db.insert("clients", { orgId, name: "Prov", type: "Proveedor" });
    const bankId = await ctx.db.insert("banks", { orgId, name: "Banco", currentBalance: 1000, status: "Activo", ...stamp });
    const networkId = await ctx.db.insert("payment_networks", { orgId, name: "Red", commissionRate: 5, currentBalance: 200, status: "Activo", ...stamp });
    const otherOrg = await ctx.db.insert("organizations", { name: "otro" });
    const foreignBank = await ctx.db.insert("banks", { orgId: otherOrg, name: "Ajeno", currentBalance: 500, status: "Activo", ...stamp });
    const foreignSupplier = await ctx.db.insert("clients", { orgId: otherOrg, name: "Ajeno", type: "Proveedor" });
    return { userId, orgId, supplierId, bankId, networkId, foreignBank, foreignSupplier };
  });
  const as = t.withIdentity({ subject: `${ids.userId}|s` });
  const line = (quantity: number) => ({ id: "l1", description: "Filtro", quantity, unitCost: 100, total: 100 * quantity });
  const purchase = async (quantity = 1) => {
    const id = await as.mutation(api.purchases.create, { orgId: ids.orgId, supplierId: ids.supplierId, supplierName: "Prov", issueDate: 1, items: [line(quantity)] });
    return id;
  };
  const read = async (id: Awaited<ReturnType<typeof purchase>>) => (await t.run((ctx) => ctx.db.get(id)))!;
  const balanceOf = async (id: typeof ids.bankId | typeof ids.networkId) => (await t.run((ctx) => ctx.db.get(id)))!.currentBalance;
  return { t, as, line, purchase, read, balanceOf, ...ids };
}

describe("compras", () => {
  test("la carga avisa a qué producto se sumará una línea nueva y no ignora uno borrado", async () => {
    const s = await setup();
    const productId = await s.t.run(async (ctx) => {
      const categoryId = await ctx.db.insert("categories", { orgId: s.orgId, name: "Filtros" });
      return ctx.db.insert("inventory", { orgId: s.orgId, name: "Filtro", code: "A-1", categoryId, quantity: 3, salePrice: 5, status: "Activo", ...stamp });
    });
    const id = await s.purchase(2);
    expect(await s.as.query(api.purchases.loadMatches, { id })).toMatchObject({ l1: { name: "Filtro", quantity: 3 } });

    const items = (await s.read(id)).items.map((item) => ({ ...item, inventoryId: productId }));
    await s.as.mutation(api.purchases.updateItems, { id, items });
    await s.t.run((ctx) => ctx.db.delete(productId));
    await expect(s.as.mutation(api.purchases.closePurchase, { id })).rejects.toThrow("ya no existe");
    await s.as.mutation(api.purchases.updateItems, { id, items });
  });

  test("marcar como proveedor conserva el resto de la ficha", async () => {
    const s = await setup();
    const id = await s.t.run((ctx) => ctx.db.insert("clients", { orgId: s.orgId, name: "Ana", type: "Cliente", baseSalary: 500 }));
    await s.as.mutation(api.clients.addSupplierRole, { id });
    expect(await s.t.run((ctx) => ctx.db.get(id))).toMatchObject({ roles: ["Cliente", "Proveedor"], baseSalary: 500 });
  });

  test("el avance de la carga se guarda sin tocar la línea y se conserva al editarla", async () => {
    const s = await setup();
    const id = await s.purchase(2);
    await s.as.mutation(api.purchases.saveLoadPlan, { id, lines: [{ lineId: "l1", code: " P-1 ", name: "Filtro nuevo", salePrice: 150 }], margin: 40 });
    const saved = await s.read(id);
    expect(saved).toMatchObject({ loadPlan: { margin: 40 }, items: [{ quantity: 2, total: 200, code: "P-1", load: { name: "Filtro nuevo", salePrice: 150 } }] });
    await s.as.mutation(api.purchases.updateItems, { id, items: saved.items });
    expect((await s.read(id)).items[0].load).toEqual({ name: "Filtro nuevo", salePrice: 150 });
  });

  test("respeta el total de línea de la factura si la diferencia es solo de redondeo", async () => {
    const s = await setup();
    const line = (id: string, total: number) => ({ id, description: id, quantity: 3, unitCost: 3.33, total });
    const id = await s.as.mutation(api.purchases.create, {
      orgId: s.orgId, supplierId: s.supplierId, supplierName: "Prov", issueDate: 1, items: [line("factura", 10), line("inventado", 50)],
    });
    expect((await s.read(id)).items.map((item) => item.total)).toEqual([10, 9.99]);
  });

  test("consultar una compra eliminada responde vacío, no un error", async () => {
    const s = await setup();
    const id = await s.purchase();
    await s.as.mutation(api.purchases.remove, { id });
    expect(await s.as.query(api.purchases.getById, { id })).toBeNull();
    // Un enlace mal copiado tampoco rompe la pantalla
    expect(await s.as.query(api.purchases.getById, { id: "xxxx" })).toBeNull();
  });

  test("al cargar crea los productos de las líneas sin producto, con su stock, sin duplicar", async () => {
    const s = await setup();
    const line = (id: string, description: string, code?: string) => ({ id, description, code, quantity: 3, unitCost: 10, total: 30 });
    const create = (items: ReturnType<typeof line>[]) =>
      s.as.mutation(api.purchases.create, { orgId: s.orgId, supplierId: s.supplierId, supplierName: "Prov", issueDate: 1, items });
    const id = await create([line("a", "Filtro de aceite", "FA-1"), line("b", "Filtro repetido", "fa-1"), line("c", "Flete")]);
    const newProducts = [
      { lineId: "a", name: "Filtro de aceite", salePrice: 13 },
      { lineId: "b", name: "Filtro repetido", salePrice: 13 },
    ];
    await s.as.mutation(api.purchases.closePurchase, { id, newProducts });
    const products = await s.t.run((ctx) => ctx.db.query("inventory").collect());
    expect(products).toMatchObject([{ name: "Filtro de aceite", sku: "FA-1", quantity: 6, costPrice: 10, salePrice: 13, supplierIds: [s.supplierId] }]);
    const items = (await s.read(id)).items;
    expect(items.map((item) => item.inventoryId)).toEqual([products[0]._id, products[0]._id, undefined]);

    // La siguiente compra con el mismo código enlaza el producto existente
    const again = await create([line("a", "Otro nombre", "FA-1")]);
    await s.as.mutation(api.purchases.closePurchase, { id: again, newProducts: [{ lineId: "a", name: "Otro nombre", salePrice: 20 }] });
    expect(await s.t.run((ctx) => ctx.db.query("inventory").collect())).toMatchObject([{ quantity: 9, salePrice: 13 }]);
  });

  test("un servicio comprado queda en Servicios y la siguiente compra le actualiza el costo", async () => {
    const s = await setup();
    const buy = async (unitCost: number, salePrice: number) => {
      const items = [{ id: "r", description: "Rectificación de motor", quantity: 1, unitCost, total: unitCost }];
      const id = await s.as.mutation(api.purchases.create, { orgId: s.orgId, supplierId: s.supplierId, supplierName: "Prov", issueDate: 1, items });
      await s.as.mutation(api.purchases.closePurchase, { id, newServices: [{ lineId: "r", name: "Rectificación de motor", salePrice }] });
    };
    await buy(100, 130);
    await buy(120, 160);
    const services = await s.t.run((ctx) => ctx.db.query("services").collect());
    expect(services).toMatchObject([{ name: "Rectificación de motor", billingType: "unit", costPrice: 120, salePrice: 160, status: "Activo" }]);
    expect((await s.as.query(api.services.searchActive, { orgId: s.orgId, term: "rectif" })).items).toHaveLength(1);
  });

  test("pagar con tarjeta a un proveedor no toca la red de cobro ni descuenta comisión", async () => {
    const s = await setup();
    const id = await s.purchase();
    await s.as.mutation(api.purchases.closePurchase, { id });
    const card = await s.as.mutation(api.purchases.addPayment, { id, amount: 115, method: "Tarjeta", bankId: s.bankId, networkId: s.networkId });
    expect(await s.balanceOf(s.networkId)).toBe(200);
    expect(await s.balanceOf(s.bankId)).toBe(885);
    await s.as.mutation(api.purchases.removePayment, { id, paymentId: card.id });
    expect(await s.balanceOf(s.bankId)).toBe(1000);
    // Con tarjeta de crédito no hay cuenta que debitar
    await s.as.mutation(api.purchases.addPayment, { id, amount: 115, method: "Tarjeta" });
    expect((await s.read(id)).paymentStatus).toBe("Pagado");
  });

  test("no se paga desde el banco de otro taller ni se compra a su proveedor", async () => {
    const s = await setup();
    const id = await s.purchase();
    await expect(s.as.mutation(api.purchases.addPayment, { id, amount: 10, method: "Transferencia", bankId: s.foreignBank })).rejects.toThrow();
    expect(await s.balanceOf(s.foreignBank)).toBe(500);
    await expect(
      s.as.mutation(api.purchases.create, { orgId: s.orgId, supplierId: s.foreignSupplier, supplierName: "x", issueDate: 1, items: [s.line(1)] }),
    ).rejects.toThrow(/proveedor/i);
  });

  test("una cuota no está vencida el mismo día en que vence", () => {
    const due = Date.UTC(2026, 11, 23, 5); // 23 dic 00:00 en Ecuador
    const at = (now: number) => allocateInstallments([{ id: "a", dueDate: due, amount: 10, method: "Efectivo" }], 0, now)[0].status;
    expect(at(due + 15 * 3600_000)).toBe("Pendiente");
    expect(at(due + 25 * 3600_000)).toBe("Vencida");
  });

  test("el almacén y el buscador de compras ven todo el catálogo, no solo 2000", async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      const categoryId = await ctx.db.insert("categories", { orgId: s.orgId, name: "c" } as never);
      for (let i = 0; i < 2100; i++) {
        await ctx.db.insert("inventory", { orgId: s.orgId, name: `P${i}`, code: `C${i}`, categoryId, quantity: 1, salePrice: 1, status: "Activo", ...stamp } as never);
      }
    });
    expect((await s.as.query(api.inventory.list, { orgId: s.orgId, limit: 5000 })).items.length).toBe(2100);
  });
});

test("el kardex nombra la compra por su factura, no por su código interno", async () => {
  const s = await setup();
  const productId = await s.t.run(async (ctx) => {
    const categoryId = await ctx.db.insert("categories", { orgId: s.orgId, name: "Filtros" });
    return ctx.db.insert("inventory", { orgId: s.orgId, name: "Filtro", code: "A-1", categoryId, quantity: 0, salePrice: 5, status: "Activo", ...stamp });
  });
  const id = await s.purchase(2);
  const items = (await s.read(id)).items.map((item) => ({ ...item, inventoryId: productId }));
  await s.as.mutation(api.purchases.updateItems, { id, items });
  await s.t.run((ctx) => ctx.db.patch(id, { number: "001-001-000004" }));
  await s.as.mutation(api.purchases.closePurchase, { id });
  // Un movimiento guardado antes con el código interno también se muestra bien
  await s.t.run(async (ctx) => {
    for (const row of await ctx.db.query("inventory_movements").collect()) await ctx.db.patch(row._id, { sourceLabel: "Compra …ab12" });
  });
  const [movement] = await s.as.query(api.inventory.movements, { inventoryId: productId });
  expect(movement).toMatchObject({ sourceLabel: "Compra 001-001-000004", linked: true });
});
