import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import * as money from "./money";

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

/** Una salida en efectivo no puede ser mayor que lo que hay en la caja abierta. */
export async function assertCashAvailable(ctx: QueryCtx, orgId: Id<"organizations">, sessionId: Id<"cash_sessions">, amount: number) {
  const balance = cashBalance(await sessionMovements(ctx, orgId, sessionId));
  if (money.compare(amount, balance) > 0) {
    throw new ConvexError(`No hay suficiente efectivo en caja: hay ${money.format(balance)} y la salida es de ${money.format(amount)}.`);
  }
}
