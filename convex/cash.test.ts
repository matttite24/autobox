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
