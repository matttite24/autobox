/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { ecuadorDayStart } from "./lib/dates";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "u" });
    const orgId = await ctx.db.insert("organizations", { name: "o" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    return { userId, orgId };
  });
  const as = t.withIdentity({ subject: `${ids.userId}|s` });
  const open = (openingAmount = 100) =>
    as.mutation(api.finances.openCashSession, { orgId: ids.orgId, openingAmount, openingDate: Date.now(), openedBy: "Ana" });
  const close = (closingAmount?: number) => as.mutation(api.finances.closeCashSession, { orgId: ids.orgId, closingAmount });
  const move = (flow: "Ingreso" | "Salida", amount: number) =>
    as.mutation(api.finances.createTransaction, {
      orgId: ids.orgId, kind: flow === "Ingreso" ? "Ajuste" : "Egreso", flow, method: "Efectivo", amount, description: "m", source: "Caja diaria",
    });
  const totals = async () => (await as.query(api.finances.getDashboard, { orgId: ids.orgId })).totals;
  const sessions = () => t.run((ctx) => ctx.db.query("cash_sessions").collect());
  return { t, as, open, close, move, totals, sessions, ...ids };
}

describe("caja diaria", () => {
  test("el fondo de apertura y el retiro de cierre no son ingresos ni gastos", async () => {
    const s = await setup();
    await s.open(100);
    await s.move("Ingreso", 50);
    await s.move("Salida", 20);
    expect(await s.totals()).toMatchObject({ openingAmount: 100, sessionIn: 50, sessionOut: 20, closing: 130, ingresos: 50, gastos: 20 });
    await s.close();
    expect(await s.totals()).toMatchObject({ closing: 0, efectivo: 0, ingresos: 50, gastos: 20 });
  });

  test("el cierre usa el saldo real, aunque la pantalla envíe otro", async () => {
    const s = await setup();
    await s.open(100);
    await s.move("Ingreso", 50);
    await s.close(10);
    expect((await s.sessions())[0]).toMatchObject({ status: "closed", closingAmount: 150 });
  });

  test("no se abre con un fondo negativo", async () => {
    const s = await setup();
    await expect(s.open(-5)).rejects.toThrow(/negativo/);
  });

  test("con la caja cerrada no se puede deshacer un cobro en efectivo de una caja anterior", async () => {
    const s = await setup();
    await s.open();
    const txId = await s.move("Ingreso", 50);
    await s.close();
    await expect(s.as.mutation(internal.finances.reverseTransaction, { transactionId: txId })).rejects.toThrow(/Abre la caja/);
  });

  test("solo avisa de la caja sin cerrar si se abrió un día anterior en Ecuador", async () => {
    const s = await setup();
    await s.open();
    const [session] = await s.sessions();
    const warned = async (openedAt: number) => {
      await s.t.run((ctx) => ctx.db.patch(session._id, { openedAt }));
      return (await s.as.query(api.notifications.get, { orgId: s.orgId })).some((n) => n.kind === "caja_abierta");
    };
    // Respecto al reloj real: el día se corta a medianoche de Ecuador, no de UTC
    const today = ecuadorDayStart(Date.now());
    expect(await warned(today)).toBe(false);
    expect(await warned(today - 1000)).toBe(true);
  });

  test("el arqueo guarda el faltante, lo registra y la caja queda en cero", async () => {
    const s = await setup();
    await s.open(100);
    await s.move("Ingreso", 50);
    await s.as.mutation(api.finances.closeCashSession, { orgId: s.orgId, countedAmount: 145, notes: "billete roto" });
    expect((await s.sessions())[0]).toMatchObject({ expectedAmount: 150, closingAmount: 145, difference: -5, closedBy: "u", closingNotes: "billete roto" });
    expect(await s.totals()).toMatchObject({ gastos: 5, efectivo: 0 });
    const [row] = await s.as.query(api.cashSessions.list, { orgId: s.orgId });
    expect(await s.as.query(api.cashSessions.get, { id: row._id })).toMatchObject({ entradas: 50, salidas: 0, difference: -5 });
  });

  test("no sale más efectivo del que hay", async () => {
    const s = await setup();
    await s.open(30);
    await expect(s.move("Salida", 30.01)).rejects.toThrow(/suficiente efectivo/);
    await s.move("Salida", 30);
    expect((await s.totals()).closing).toBe(0);
  });

  test("no se devuelve un cobro anterior si la caja actual no alcanza", async () => {
    const s = await setup();
    await s.open(0);
    const txId = await s.move("Ingreso", 50);
    await s.close();
    await s.open(10);
    await expect(s.as.mutation(api.finances.annulMovement, { transactionId: txId })).rejects.toThrow(/suficiente efectivo/);
  });
});

describe("cobros por banco en el cierre", () => {
  test("guarda transferencias y tarjetas, también las hechas con la caja cerrada, y no cambian si se anulan", async () => {
    const s = await setup();
    const { bankId, networkId } = await s.t.run(async (ctx) => ({
      bankId: await ctx.db.insert("banks", { orgId: s.orgId, name: "Pichincha", initialBalance: 0, currentBalance: 0, status: "Activo", createdAt: 0, updatedAt: 0 }),
      networkId: await ctx.db.insert("payment_networks", { orgId: s.orgId, name: "Datafast", commissionRate: 5, currentBalance: 0, status: "Activo", createdAt: 0, updatedAt: 0 }),
    }));
    const pay = (paymentId: string, method: "Transferencia" | "Tarjeta", amount: number) =>
      s.as.mutation(internal.finances.recordAutomaticPayment, {
        orgId: s.orgId, kind: "Cobro", flow: "Ingreso", method, amount, description: paymentId, source: "Venta",
        sourceModule: "ventas", sourceId: "v1", paymentId, confirmedAt: Date.now(),
        ...(method === "Tarjeta" ? { paymentNetworkId: networkId } : { bankId }),
      });
    await s.open(10);
    await s.close();
    await pay("cerrada", "Transferencia", 30);
    await s.open(10);
    const txId = await pay("tarjeta", "Tarjeta", 100);
    await s.close();
    const list = () => s.as.query(api.cashSessions.list, { orgId: s.orgId });
    expect((await list())[0]).toMatchObject({ transferencias: 30, tarjetas: 100, comisiones: 5, cuentas: [{ name: "Pichincha", amount: 30 }], redes: [{ name: "Datafast", amount: 100 }] });
    await s.as.mutation(internal.finances.reverseTransaction, { transactionId: txId });
    expect((await list())[0]).toMatchObject({ tarjetas: 100 });
    // El siguiente cierre no los repite
    await s.open(10);
    await s.close();
    expect((await list())[0]).toMatchObject({ transferencias: 0, tarjetas: 0 });
  });
});

describe("caja de un día anterior", () => {
  test("no admite efectivo hasta cerrarla y abrir la de hoy", async () => {
    const s = await setup();
    await s.open(100);
    const [session] = await s.sessions();
    await s.t.run((ctx) => ctx.db.patch(session._id, { openedAt: ecuadorDayStart(Date.now()) - 1000 }));
    await expect(s.move("Ingreso", 5)).rejects.toThrow(/día anterior/);
    await expect(s.move("Salida", 5)).rejects.toThrow(/día anterior/);
    await s.close();
    await s.open(20);
    await s.move("Ingreso", 5);
    expect(await s.totals()).toMatchObject({ closing: 25 });
  });
});

describe("traspasos y depósitos", () => {
  const bank = (s: Awaited<ReturnType<typeof setup>>, name: string) =>
    s.t.run((ctx) => ctx.db.insert("banks", { orgId: s.orgId, name, initialBalance: 0, currentBalance: 0, status: "Activo", createdAt: 0, updatedAt: 0 }));
  const balance = (s: Awaited<ReturnType<typeof setup>>, id: Awaited<ReturnType<typeof bank>>) => s.t.run(async (ctx) => (await ctx.db.get(id))!.currentBalance);

  test("un traspaso mueve ambas cuentas y se anula completo", async () => {
    const s = await setup();
    const a = await bank(s, "A");
    const b = await bank(s, "B");
    await s.as.mutation(api.finances.createTransfer, { orgId: s.orgId, fromBankId: a, toBankId: b, amount: 15, reference: "001" });
    expect([await balance(s, a), await balance(s, b)]).toEqual([-15, 15]);
    const [leg] = await s.t.run((ctx) => ctx.db.query("finance_transactions").collect());
    await s.as.mutation(api.finances.annulMovement, { transactionId: leg._id });
    expect([await balance(s, a), await balance(s, b)]).toEqual([0, 0]);
  });

  test("depositar una caja cerrada la saca de pendientes y anular la devuelve", async () => {
    const s = await setup();
    const a = await bank(s, "A");
    await s.open(100);
    await s.close();
    const pending = () => s.as.query(api.cashSessions.pendingDeposit, { orgId: s.orgId });
    const [caja] = await pending();
    const deposit = () =>
      s.as.mutation(api.finances.createTransaction, {
        orgId: s.orgId, kind: "Movimiento bancario", flow: "Ingreso", method: "Banco", amount: 100, description: "Depósito",
        source: "Depósito de caja", bankId: a, reference: "77", cashSessionIds: [caja._id],
      });
    const txId = await deposit();
    expect(await pending()).toEqual([]);
    await expect(deposit()).rejects.toThrow(/ya fue depositada/);
    await s.as.mutation(api.finances.annulMovement, { transactionId: txId });
    expect(await pending()).toHaveLength(1);
    expect(await balance(s, a)).toBe(0);
  });
});

describe("saldo por movimiento", () => {
  test("acompaña a la caja y a cada cuenta, también si el periodo termina antes de hoy", async () => {
    const s = await setup();
    const bankId = await s.t.run((ctx) => ctx.db.insert("banks", { orgId: s.orgId, name: "A", initialBalance: 0, currentBalance: 0, status: "Activo", createdAt: 0, updatedAt: 0 }));
    await s.open(100);
    await s.move("Salida", 30);
    const deposit = (amount: number) =>
      s.as.mutation(api.finances.createTransaction, { orgId: s.orgId, kind: "Movimiento bancario", flow: "Ingreso", method: "Banco", amount, description: "d", source: "Depósito", bankId });
    await deposit(50);
    await deposit(5);
    const rows = async (to?: number) => (await s.as.query(api.finances.getDashboard, { orgId: s.orgId, to })).transactions;
    const all = await rows();
    const box = (await s.as.query(api.finances.getDashboard, { orgId: s.orgId, openCash: true })).transactions;
    const of = (amount: number, method: string) => (method === "Efectivo" ? box : all).find((tx) => tx.amount === amount && tx.method === method)!;
    expect(of(100, "Efectivo").cashBalance).toBe(100);
    expect(of(30, "Efectivo").cashBalance).toBe(70);
        expect(of(50, "Banco").bankBalance).toBe(50);
    expect(of(5, "Banco")).toMatchObject({ bankBalance: 55, totalBalance: 55 });
    // El último depósito queda fuera del periodo: no debe colarse en el saldo del anterior
    const first = all.find((tx) => tx.amount === 50 && tx.method === "Banco")!;
    await s.t.run(async (ctx) => {
      for (const tx of await ctx.db.query("finance_transactions").collect()) {
        if (tx.amount === 5) await ctx.db.patch(tx._id, { confirmedAt: first.confirmedAt + 10_000 });
      }
    });
    expect((await rows(first.confirmedAt + 1000)).find((tx) => tx.id === first.id)!.bankBalance).toBe(50);
  });
});

describe("pantalla de caja", () => {
  test("no arrastra cobros de días anteriores aunque el último cierre sea antiguo", async () => {
    const s = await setup();
    await s.open(1);
    await s.close();
    const yesterday = ecuadorDayStart(Date.now()) - 1000;
    await s.t.run(async (ctx) => {
      const [session] = await ctx.db.query("cash_sessions").collect();
      await ctx.db.patch(session._id, { closedAt: yesterday - 90 * 86_400_000 });
      await ctx.db.insert("finance_transactions", {
        orgId: s.orgId, kind: "Cobro", flow: "Ingreso", method: "Transferencia", amount: 9, description: "viejo",
        source: "Venta", sourceModule: "ventas", confirmedAt: yesterday, createdAt: yesterday, updatedAt: yesterday, status: "Confirmada",
      });
    });
    await s.open(20);
    const { transactions } = await s.as.query(api.finances.getDashboard, { orgId: s.orgId, openCash: true });
    expect(transactions.map((tx) => tx.amount)).toEqual([20]);
    expect(await s.as.query(api.cashSessions.openCollections, { orgId: s.orgId })).toMatchObject({ transferencias: 0 });
  });

  test("solo trae lo de la caja abierta", async () => {
    const s = await setup();
    const rows = async () => (await s.as.query(api.finances.getDashboard, { orgId: s.orgId, openCash: true })).transactions;
    await s.open(100);
    await s.move("Ingreso", 7);
    await s.close();
    expect(await rows()).toEqual([]);
    await s.open(20);
    expect((await rows()).map((tx) => [tx.amount, tx.cashBalance])).toEqual([[20, 20]]);
  });
});

describe("lista guardada en el cierre", () => {
  test("conserva los movimientos aunque después cambien", async () => {
    const s = await setup();
    await s.open(100);
    const txId = await s.move("Ingreso", 50);
    await s.move("Salida", 20);
    await s.close();
    const [session] = await s.sessions();
    const [saved] = await s.t.run((ctx) => ctx.db.query("cash_closing_details").collect());
    expect(saved.movements.map((m) => [m.flow, m.amount])).toEqual([["Ingreso", 50], ["Salida", 20]]);
    await s.t.run((ctx) => ctx.db.delete(txId));
    const detail = await s.as.query(api.cashSessions.get, { id: session._id });
    expect(detail).toMatchObject({ entradas: 50, salidas: 20 });
  });
});

describe("detalle de un movimiento", () => {
  test("trae cliente y comprobante del cobro, también en movimientos que no lo guardaron", async () => {
    const s = await setup();
    const saleId = await s.t.run(async (ctx) =>
      ctx.db.insert("sales", {
        orgId: s.orgId, number: 1, clientName: "Juan Pérez", status: "Pendiente", items: [], createdAt: 0, updatedAt: 0,
        payments: [{ id: "p1", amount: 30, method: "Transferencia", date: 0, reference: "TRX-99" }],
      } as never),
    );
    const id = await s.as.mutation(internal.finances.recordAutomaticPayment, {
      orgId: s.orgId, kind: "Cobro", flow: "Ingreso", method: "Transferencia", amount: 30, description: "Cobro", source: "Venta",
      sourceModule: "ventas", sourceId: String(saleId), paymentId: "p1", confirmedAt: Date.now(),
    });
    expect(await s.as.query(api.finances.movementDetail, { id: id! })).toEqual({ party: { label: "Cliente", name: "Juan Pérez" }, reference: "TRX-99" });
  });
});
