import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { requireManager, requireManagerDoc } from "./access";
import * as money from "./lib/money";

const RECONCILE_ONLY = "La conciliación es solo para el propietario y los administradores.";

/**
 * Movimientos que se concilian en un mes: los del banco hasta fin de mes que no estén ya conciliados en otro.
 * Lo pendiente de meses anteriores se arrastra desde la primera conciliación de esa cuenta; lo previo a ella
 * se considera incluido en su saldo inicial.
 */
async function itemsOf(ctx: QueryCtx, reconciliation: Doc<"bank_reconciliations">) {
  const all = await ctx.db
    .query("bank_reconciliations")
    .withIndex("by_bank_period", (q) => q.eq("bankId", reconciliation.bankId))
    .collect();
  const start = Math.min(reconciliation.from, ...all.map((r) => r.from));
  const rows = await ctx.db
    .query("finance_transactions")
    .withIndex("by_bank_confirmedAt", (q) =>
      q.eq("bankId", reconciliation.bankId).gte("confirmedAt", start).lte("confirmedAt", reconciliation.to),
    )
    .collect();
  return rows.filter(
    (tx) => tx.status === "Confirmada" && (!tx.reconciliationId || tx.reconciliationId === reconciliation._id),
  );
}

function summarize(reconciliation: Doc<"bank_reconciliations">, items: Doc<"finance_transactions">[]) {
  const marked = items.filter((tx) => tx.reconciliationId === reconciliation._id);
  const income = money.sum(marked.filter((tx) => tx.flow === "Ingreso").map((tx) => tx.amount));
  const expense = money.sum(marked.filter((tx) => tx.flow === "Salida").map((tx) => tx.amount));
  const calculated = money.sub(money.add(reconciliation.openingBalance, income), expense);
  return {
    income,
    expense,
    calculated,
    difference: money.sub(reconciliation.closingBalance, calculated),
    marked: marked.length,
    pending: items.length - marked.length,
  };
}

export const list = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireManager(ctx, args.orgId, RECONCILE_ONLY);
    const rows = await ctx.db.query("bank_reconciliations").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).collect();
    const result = await Promise.all(
      rows.map(async (row) => ({
        ...row,
        bankName: (await ctx.db.get(row.bankId))?.name ?? "Cuenta eliminada",
        ...summarize(row, await itemsOf(ctx, row)),
      })),
    );
    return result.sort((a, b) => b.year - a.year || b.month - a.month || a.bankName.localeCompare(b.bankName));
  },
});

export const get = query({
  args: { id: v.id("bank_reconciliations") },
  handler: async (ctx, args) => {
    const { doc } = await requireManagerDoc(ctx, "bank_reconciliations", args.id, RECONCILE_ONLY);
    const items = await itemsOf(ctx, doc);
    const bank = await ctx.db.get(doc.bankId);
    return {
      ...doc,
      bankName: bank?.name ?? "Cuenta eliminada",
      accountNumber: bank?.accountNumber,
      ...summarize(doc, items),
      items: items
        .sort((a, b) => a.confirmedAt - b.confirmedAt)
        .map((tx) => ({
          _id: tx._id,
          confirmedAt: tx.confirmedAt,
          description: tx.description,
          source: tx.source,
          kind: tx.kind,
          flow: tx.flow,
          amount: tx.amount,
          marked: tx.reconciliationId === doc._id,
        })),
    };
  },
});

/** Saldo inicial propuesto: el del estado de cuenta anterior; si no hay, el que tenía el sistema al empezar el mes. */
export const suggestedOpening = query({
  args: { bankId: v.id("banks"), from: v.number() },
  handler: async (ctx, args) => {
    const { doc: bank } = await requireManagerDoc(ctx, "banks", args.bankId, RECONCILE_ONLY);
    const previous = (
      await ctx.db.query("bank_reconciliations").withIndex("by_bank_period", (q) => q.eq("bankId", args.bankId)).collect()
    )
      .filter((r) => r.from < args.from)
      .sort((a, b) => b.from - a.from)[0];
    if (previous) return { amount: previous.closingBalance, fromPrevious: true };

    const since = await ctx.db
      .query("finance_transactions")
      .withIndex("by_bank_confirmedAt", (q) => q.eq("bankId", args.bankId).gte("confirmedAt", args.from))
      .collect();
    const net = money.sum(since.filter((tx) => tx.status === "Confirmada").map((tx) => (tx.flow === "Ingreso" ? tx.amount : -tx.amount)));
    return { amount: money.sub(bank.currentBalance, net), fromPrevious: false };
  },
});

export const create = mutation({
  args: {
    bankId: v.id("banks"),
    year: v.number(),
    month: v.number(), // 1-12
    // Límites del mes en la hora local de quien concilia
    from: v.number(),
    to: v.number(),
    openingBalance: v.number(),
    closingBalance: v.number(),
  },
  handler: async (ctx, args) => {
    const { doc: bank } = await requireManagerDoc(ctx, "banks", args.bankId, RECONCILE_ONLY);
    if (args.month < 1 || args.month > 12 || args.from >= args.to) throw new ConvexError("Mes no válido.");
    const existing = await ctx.db
      .query("bank_reconciliations")
      .withIndex("by_bank_period", (q) => q.eq("bankId", args.bankId).eq("year", args.year).eq("month", args.month))
      .first();
    if (existing) throw new ConvexError("Ya existe una conciliación de esa cuenta para ese mes.");
    const now = Date.now();
    return await ctx.db.insert("bank_reconciliations", {
      ...args,
      orgId: bank.orgId,
      openingBalance: money.round(args.openingBalance),
      closingBalance: money.round(args.closingBalance),
      status: "Abierta",
      createdAt: now,
      updatedAt: now,
    });
  },
});

async function requireOpen(ctx: QueryCtx, id: Doc<"bank_reconciliations">["_id"]) {
  const { doc } = await requireManagerDoc(ctx, "bank_reconciliations", id, RECONCILE_ONLY);
  if (doc.status === "Cerrada") throw new ConvexError("La conciliación está cerrada. Reábrela para cambiarla.");
  return doc;
}

export const updateBalances = mutation({
  args: { id: v.id("bank_reconciliations"), openingBalance: v.number(), closingBalance: v.number() },
  handler: async (ctx, args) => {
    await requireOpen(ctx, args.id);
    await ctx.db.patch(args.id, {
      openingBalance: money.round(args.openingBalance),
      closingBalance: money.round(args.closingBalance),
      updatedAt: Date.now(),
    });
  },
});

export const setMarked = mutation({
  args: { id: v.id("bank_reconciliations"), transactionIds: v.array(v.id("finance_transactions")), marked: v.boolean() },
  handler: async (ctx, args) => {
    const doc = await requireOpen(ctx, args.id);
    for (const transactionId of args.transactionIds) {
      const tx = await ctx.db.get(transactionId);
      if (!tx || tx.bankId !== doc.bankId || tx.status !== "Confirmada" || tx.confirmedAt > doc.to) {
        throw new ConvexError("Ese movimiento no pertenece a esta conciliación.");
      }
      if (tx.reconciliationId && tx.reconciliationId !== doc._id) throw new ConvexError("Ese movimiento ya se concilió en otro mes.");
      await ctx.db.patch(tx._id, { reconciliationId: args.marked ? doc._id : undefined });
    }
    await ctx.db.patch(doc._id, { updatedAt: Date.now() });
  },
});

export const close = mutation({
  args: { id: v.id("bank_reconciliations") },
  handler: async (ctx, args) => {
    const doc = await requireOpen(ctx, args.id);
    const { difference } = summarize(doc, await itemsOf(ctx, doc));
    if (money.compare(difference, 0) !== 0) throw new ConvexError("No se puede cerrar: todavía hay diferencia con el estado de cuenta.");
    await ctx.db.patch(doc._id, { status: "Cerrada", closedAt: Date.now(), updatedAt: Date.now() });
  },
});

export const reopen = mutation({
  args: { id: v.id("bank_reconciliations") },
  handler: async (ctx, args) => {
    const { doc } = await requireManagerDoc(ctx, "bank_reconciliations", args.id, RECONCILE_ONLY);
    await ctx.db.patch(doc._id, { status: "Abierta", closedAt: undefined, updatedAt: Date.now() });
  },
});

export const remove = mutation({
  args: { id: v.id("bank_reconciliations") },
  handler: async (ctx, args) => {
    const doc = await requireOpen(ctx, args.id);
    const marked = await ctx.db
      .query("finance_transactions")
      .withIndex("by_reconciliation", (q) => q.eq("reconciliationId", doc._id))
      .collect();
    for (const tx of marked) await ctx.db.patch(tx._id, { reconciliationId: undefined });
    await ctx.db.delete(doc._id);
  },
});
