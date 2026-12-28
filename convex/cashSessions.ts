import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireManager, requireManagerDoc } from "./access";
import { cashMovements, collectionTotals, sessionCollections } from "./lib/cash";
import * as money from "./lib/money";
import type { Doc } from "./_generated/dataModel";

const CLOSINGS_ONLY = "Los cierres de caja son solo para el propietario y los administradores.";

function summary(session: Doc<"cash_sessions">) {
  return {
    _id: session._id,
    openedAt: session.openedAt,
    closedAt: session.closedAt,
    openedBy: session.openedBy,
    closedBy: session.closedBy,
    openingAmount: session.openingAmount,
    expectedAmount: session.expectedAmount,
    closingAmount: session.closingAmount ?? 0,
    difference: session.difference,
    closingNotes: session.closingNotes,
    deposited: session.depositId !== undefined,
    // Sin foto (cierres anteriores a esta función) no se conocen los cobros por banco
    ...(session.totals ?? (session.collections ? collectionTotals(session.collections) : {})),
  };
}

/** Las últimas 200 cajas cerradas, de la más reciente a la más antigua. */
export const list = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireManager(ctx, orgId, CLOSINGS_ONLY);
    const sessions = await ctx.db
      .query("cash_sessions")
      .withIndex("by_org_and_status", (q) => q.eq("orgId", orgId).eq("status", "closed"))
      .order("desc")
      .take(200);
    return sessions.map(summary);
  },
});

/** Un cierre con sus movimientos; el fondo y el retiro van en el resumen, no en la lista. */
export const get = query({
  args: { id: v.id("cash_sessions") },
  handler: async (ctx, { id }) => {
    const { doc: session } = await requireManagerDoc(ctx, "cash_sessions", id, CLOSINGS_ONLY);
    // Los cierres anteriores a la lista guardada se reconstruyen desde sus movimientos
    const detail = await ctx.db.query("cash_closing_details").withIndex("by_sessionId", (q) => q.eq("sessionId", session._id)).first();
    const movements = detail?.movements ?? session.movements ?? (await cashMovements(ctx, session.orgId, session._id));
    return {
      ...summary(session),
      orgId: session.orgId,
      movements,
      collections: detail?.collections ?? session.collections,
      entradas: money.sum(movements.filter((m) => m.flow === "Ingreso").map((m) => m.amount)),
      salidas: money.sum(movements.filter((m) => m.flow === "Salida").map((m) => m.amount)),
    };
  },
});

/** Lo cobrado por banco que entrará en el cierre de la caja abierta. */
export const openCollections = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireManager(ctx, orgId, CLOSINGS_ONLY);
    const session = await ctx.db
      .query("cash_sessions")
      .withIndex("by_org_and_status", (q) => q.eq("orgId", orgId).eq("status", "open"))
      .first();
    if (!session) return null;
    return collectionTotals((await sessionCollections(ctx, session)).collections);
  },
});

/** Cierres con efectivo que todavía no se ha llevado al banco (los 60 más recientes). */
export const pendingDeposit = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireManager(ctx, orgId, CLOSINGS_ONLY);
    const sessions = await ctx.db
      .query("cash_sessions")
      .withIndex("by_org_and_status", (q) => q.eq("orgId", orgId).eq("status", "closed"))
      .order("desc")
      .take(60);
    return sessions.filter((session) => !session.depositId && (session.closingAmount ?? 0) > 0).map(summary);
  },
});
