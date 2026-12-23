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
    expect((await s.as.query(api.inventory.get, { orgId: s.orgId })).length).toBe(2100);
  });
});
