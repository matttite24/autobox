/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { armarFactura } from "./countelseg/calculo";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
const line = (id: string) => ({ id, type: "labor" as const, description: `Trabajo ${id}`, quantity: 1, unitPrice: 100 });

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "Dueña" });
    const memberId = await ctx.db.insert("users", { name: "Miembro" });
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    await ctx.db.insert("memberships", { userId: memberId, orgId, role: "member" });
    await ctx.db.insert("cash_sessions", { orgId, openingAmount: 0, openedAt: Date.now(), status: "open" });
    return { userId, memberId, orgId };
  });
  const owner = t.withIdentity({ subject: `${ids.userId}|s` });
  const member = t.withIdentity({ subject: `${ids.memberId}|s` });
  const sale = await owner.mutation(api.sales.create, { orgId: ids.orgId, clientName: "CF" });
  return { t, owner, member, sale, ...ids };
}

describe("bitácora", () => {
  test("anota quién hizo qué en la venta y en la caja", async () => {
    const s = await setup();
    await s.member.mutation(api.sales.changeItems, { id: s.sale, change: { op: "add", item: line("a") } });
    await s.member.mutation(api.sales.addPayment, { id: s.sale, payment: { id: "p", amount: 115, method: "Efectivo", date: 1 } });
    await s.owner.mutation(api.finances.closeCashSession, { orgId: s.orgId, countedAmount: 115 });

    const history = await s.member.query(api.activity.forDocument, { orgId: s.orgId, refId: String(s.sale) });
    expect(history.map((row) => [row.user, row.text.split(" ")[0]])).toEqual([["Miembro", "Cobro"], ["Miembro", "Se"], ["Dueña", "Venta"]]);

    const page = { numItems: 10, cursor: null };
    const all = await s.owner.query(api.activity.list, { orgId: s.orgId, area: "caja", paginationOpts: page });
    expect(all.page[0].text).toContain("Caja cerrada");
    await expect(s.member.query(api.activity.list, { orgId: s.orgId, paginationOpts: page })).rejects.toThrow("bitácora");
  });
});

describe("IVA por ítem en ventas", () => {
  test("un ítem con IVA 0 no suma impuesto, al cobrar ni en la factura", async () => {
    const s = await setup();
    await s.owner.mutation(api.sales.changeItems, { id: s.sale, change: { op: "add", item: line("a") } });
    await s.owner.mutation(api.sales.changeItems, { id: s.sale, change: { op: "add", item: { ...line("b"), vat: "cero" } } });
    const pay = (id: string, amount: number) => s.owner.mutation(api.sales.addPayment, { id: s.sale, payment: { id, amount, method: "Efectivo", date: 1 } });
    await expect(pay("x", 230)).rejects.toThrow("superan");
    await pay("p", 215);
    await s.owner.mutation(api.sales.updateStatus, { id: s.sale, status: "Completada" });

    const { payload, total } = armarFactura({
      establecimiento: "001", puntoEmision: "001", ahora: 1, tasaIva: 15, referencia: "VTA-0001",
      cliente: { name: "Ana", documentId: "0102030405" },
      lineas: [{ description: "a", quantity: 1, unitPrice: 100, total: 100 }, { description: "b", quantity: 1, unitPrice: 100, total: 100, vat: "cero" }],
      pagos: [{ method: "Efectivo", amount: 215 }],
    });
    expect(total).toBe(215);
    expect(payload.items.map((item) => item.codigo_iva)).toEqual([4, 0]);
  });
});

test("una venta o compra usada no se elimina; una vacía o en borrador sí", async () => {
  const s = await setup();
  const empty = await s.owner.mutation(api.sales.create, { orgId: s.orgId, clientName: "x" });
  await s.owner.mutation(api.sales.remove, { id: empty });
  await s.owner.mutation(api.sales.changeItems, { id: s.sale, change: { op: "add", item: line("a") } });
  await expect(s.owner.mutation(api.sales.remove, { id: s.sale })).rejects.toThrow("anúlala");

  const supplierId = await s.t.run((ctx) => ctx.db.insert("clients", { orgId: s.orgId, name: "p", type: "Proveedor" }));
  const create = () =>
    s.owner.mutation(api.purchases.create, {
      orgId: s.orgId, supplierId, supplierName: "p", issueDate: 1,
      items: [{ id: "i", description: "d", quantity: 1, unitCost: 10, total: 10 }],
    });
  const draft = await create();
  await s.owner.mutation(api.purchases.remove, { id: draft });
  const cancelled = await create();
  await s.owner.mutation(api.purchases.cancel, { id: cancelled });
  await expect(s.owner.mutation(api.purchases.remove, { id: cancelled })).rejects.toThrow("constancia");
});
