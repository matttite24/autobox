import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireManager, requireManagerDoc } from "./access";
import { sessionMovements } from "./lib/cash";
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
    const rows = await sessionMovements(ctx, session.orgId, session._id);
    const movements = rows
      .filter((tx) => !(tx.source === "Caja diaria" && tx.sourceId !== undefined) && tx.source !== "Arqueo de caja")
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((tx) => ({ id: tx._id, at: tx.createdAt, description: tx.description, flow: tx.flow, amount: tx.amount }));
    return {
      ...summary(session),
      orgId: session.orgId,
      movements,
      entradas: money.sum(movements.filter((m) => m.flow === "Ingreso").map((m) => m.amount)),
      salidas: money.sum(movements.filter((m) => m.flow === "Salida").map((m) => m.amount)),
    };
  },
});
