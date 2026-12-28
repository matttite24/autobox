import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import * as money from "./money";
import { ecuadorDayStart, isStaleCash } from "./dates";
import { isLiveTransaction } from "./transactions";

export function cashBalance(rows: { flow: "Ingreso" | "Salida"; amount: number }[]) {
  return rows.reduce((sum, tx) => money.add(sum, tx.flow === "Ingreso" ? tx.amount : -tx.amount), 0);
}

export async function sessionMovements(ctx: QueryCtx, orgId: Id<"organizations">, sessionId: Id<"cash_sessions">): Promise<Doc<"finance_transactions">[]> {
  const rows = await ctx.db
    .query("finance_transactions")
    .withIndex("by_org_and_sessionId", (q) => q.eq("orgId", orgId).eq("sessionId", sessionId))
    .collect();
  return rows.filter((tx) => tx.status === "Confirmada" && tx.method === "Efectivo");
}

export type Collection = NonNullable<Doc<"cash_sessions">["collections"]>[number];

/** Lo registrado con la caja cerrada el mismo día en que se abre esta (y después del último cierre): le pertenece. */
export async function unassignedSinceLastClosing(ctx: QueryCtx, session: Doc<"cash_sessions">) {
  const { orgId } = session;
  const previous = await ctx.db
    .query("cash_sessions")
    .withIndex("by_org_and_status", (q) => q.eq("orgId", orgId).eq("status", "closed"))
    .order("desc")
    .first();
  // Nunca de días anteriores: la caja es de un día, y lo demás se ve en Bancos
  const dayStart = ecuadorDayStart(session.openedAt);
  const since = Math.max(previous?.closedAt ?? 0, dayStart);
  const rows = await ctx.db
    .query("finance_transactions")
    .withIndex("by_org_and_sessionId", (q) => q.eq("orgId", orgId).eq("sessionId", undefined).gt("_creationTime", since))
    .collect();
  // Un cobro anotado hoy con fecha de otro día tampoco entra
  return rows.filter((tx) => tx.confirmedAt >= dayStart);
}

/**
 * Cobros de órdenes y ventas por transferencia o tarjeta que entran en el cierre de una caja: los hechos con
 * ella abierta y los hechos con la caja cerrada desde el cierre anterior (`orphans`).
 */
export async function sessionCollections(ctx: QueryCtx, session: Doc<"cash_sessions">) {
  const { orgId } = session;
  const own = await ctx.db
    .query("finance_transactions")
    .withIndex("by_org_and_sessionId", (q) => q.eq("orgId", orgId).eq("sessionId", session._id))
    .collect();
  const orphans = await unassignedSinceLastClosing(ctx, session);
  const rows = [...own, ...orphans].filter(isCollection).sort((a, b) => a.createdAt - b.createdAt);

  const collections: Collection[] = [];
  for (const tx of rows) {
    const target = tx.method === "Tarjeta"
      ? tx.paymentNetworkId && (await ctx.db.get(tx.paymentNetworkId))?.name
      : tx.bankId && (await ctx.db.get(tx.bankId))?.name;
    collections.push({
      id: tx._id,
      at: tx.createdAt,
      description: tx.description,
      method: tx.method as Collection["method"],
      amount: tx.grossAmount ?? tx.amount,
      commission: tx.commissionAmount ?? 0,
      target: target || undefined,
    });
  }
  return { collections, orphanIds: orphans.filter(isCollection).map((tx) => tx._id) };
}

function isCollection(tx: Doc<"finance_transactions">) {
  return (
    (tx.method === "Transferencia" || tx.method === "Tarjeta") &&
    tx.flow === "Ingreso" &&
    (tx.sourceModule === "ordenes" || tx.sourceModule === "ventas") &&
    isLiveTransaction(tx)
  );
}

export function collectionTotals(rows: Collection[]) {
  const of = (method: Collection["method"]) => rows.filter((row) => row.method === method);
  // Cuánto entró en cada cuenta y en cada red
  const porDestino = (method: Collection["method"]) => {
    const totals = new Map<string, number>();
    for (const row of of(method)) {
      const name = row.target ?? "Sin asignar";
      totals.set(name, money.add(totals.get(name) ?? 0, row.amount));
    }
    return [...totals].map(([name, amount]) => ({ name, amount }));
  };
  return {
    cuentas: porDestino("Transferencia"),
    redes: porDestino("Tarjeta"),
    transferencias: money.sum(of("Transferencia").map((row) => row.amount)),
    tarjetas: money.sum(of("Tarjeta").map((row) => row.amount)),
    comisiones: money.sum(of("Tarjeta").map((row) => row.commission)),
  };
}

/** El efectivo que se movió en una caja, sin el fondo de apertura, el arqueo ni el retiro del cierre. */
export async function cashMovements(ctx: QueryCtx, orgId: Id<"organizations">, sessionId: Id<"cash_sessions">) {
  return (await sessionMovements(ctx, orgId, sessionId))
    .filter((tx) => !(tx.source === "Caja diaria" && tx.sourceId !== undefined) && tx.source !== "Arqueo de caja")
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((tx) => ({ id: tx._id, at: tx.createdAt, description: tx.description, flow: tx.flow, amount: tx.amount }));
}

/** No entra ni sale efectivo de una caja de un día anterior. */
export async function assertCashCurrent(ctx: QueryCtx, sessionId: Id<"cash_sessions">) {
  const session = await ctx.db.get(sessionId);
  if (session && isStaleCash(session.openedAt)) {
    throw new ConvexError("La caja abierta es de un día anterior: ciérrala y abre la de hoy para registrar efectivo.");
  }
}

/** Una salida en efectivo no puede ser mayor que lo que hay en la caja abierta. */
export async function assertCashAvailable(ctx: QueryCtx, orgId: Id<"organizations">, sessionId: Id<"cash_sessions">, amount: number) {
  const balance = cashBalance(await sessionMovements(ctx, orgId, sessionId));
  if (money.compare(amount, balance) > 0) {
    throw new ConvexError(`No hay suficiente efectivo en caja: hay ${money.format(balance)} y la salida es de ${money.format(amount)}.`);
  }
}
