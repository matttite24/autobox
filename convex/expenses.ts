import { ConvexError, v, type ObjectType } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { requireOrgAccess } from "./access";
import { logActivity } from "./lib/activity";
import { assertCashAvailable, assertCashCurrent } from "./lib/cash";
import * as money from "./lib/money";
import { isLiveTransaction } from "./lib/transactions";
import { expenseCategory, expenseDocument } from "./schema";

/** Los gastos vigentes del periodo: un anulado no se lista. */
export const list = query({
  args: { orgId: v.id("organizations"), from: v.number(), to: v.number() },
  handler: async (ctx, { orgId, from, to }) => {
    await requireOrgAccess(ctx, orgId);
    const rows = await ctx.db
      .query("finance_transactions")
      .withIndex("by_org_and_sourceModule_and_confirmedAt", (q) => q.eq("orgId", orgId).eq("sourceModule", "gastos").gte("confirmedAt", from).lte("confirmedAt", to))
      .order("desc")
      .collect();
    const banks = await ctx.db.query("banks").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect();
    return rows.filter(isLiveTransaction).map((tx) => ({
      id: tx._id,
      confirmedAt: tx.confirmedAt,
      category: tx.expenseCategory ?? "Otros",
      documentType: tx.documentType ?? "DNA",
      documentNumber: tx.documentNumber,
      reference: tx.reference,
      description: tx.description,
      method: tx.method,
      bankName: tx.bankId ? banks.find((bank) => bank._id === tx.bankId)?.name : undefined,
      amount: tx.amount,
    }));
  },
});

/** Un gasto sale de la caja abierta o de una cuenta bancaria. */
const expenseArgs = {
    orgId: v.id("organizations"),
    category: expenseCategory,
    documentType: expenseDocument,
    documentNumber: v.optional(v.string()),
    description: v.string(),
    amount: v.number(),
    date: v.number(),
    // Sin cuenta: se paga en efectivo desde la caja
    bankId: v.optional(v.id("banks")),
    reference: v.optional(v.string()),
};

export async function insertExpense(ctx: MutationCtx, args: ObjectType<typeof expenseArgs>, by?: Id<"users">) {
  if (!(args.amount > 0)) throw new ConvexError("El monto debe ser mayor a cero.");
  const description = args.description.trim();
  if (!description) throw new ConvexError("Escribe el detalle del gasto.");
  const documentNumber = args.documentNumber?.trim() || undefined;
  if (args.documentType !== "DNA" && !documentNumber) throw new ConvexError(`Escribe el número de la ${args.documentType.toLowerCase()}.`);
  const amount = money.round(args.amount);

  const session = await ctx.db
    .query("cash_sessions")
    .withIndex("by_org_and_status", (q) => q.eq("orgId", args.orgId).eq("status", "open"))
    .first();
  const reference = args.reference?.trim() || undefined;
  if (args.bankId) {
    const bank = await ctx.db.get(args.bankId);
    if (!bank || bank.orgId !== args.orgId) throw new ConvexError("Cuenta bancaria no válida para este taller.");
    if (bank.status === "Inactivo") throw new ConvexError("La cuenta bancaria está inactiva.");
    if (!reference) throw new ConvexError("Escribe el número de comprobante del banco.");
    await ctx.db.patch(bank._id, { currentBalance: money.sub(bank.currentBalance ?? bank.initialBalance ?? 0, amount), updatedAt: Date.now() });
  } else {
    if (!session) throw new ConvexError("Abre la caja para pagar un gasto en efectivo.");
    await assertCashCurrent(ctx, session._id);
    await assertCashAvailable(ctx, args.orgId, session._id, amount);
  }

  const now = Date.now();
  const id = await ctx.db.insert("finance_transactions", {
    orgId: args.orgId,
    sessionId: session?._id,
    kind: "Egreso",
    flow: "Salida",
    method: args.bankId ? "Banco" : "Efectivo",
    bankId: args.bankId,
    amount,
    description,
    source: args.category,
    sourceModule: "gastos",
    expenseCategory: args.category,
    documentType: args.documentType,
    documentNumber,
    reference: args.bankId ? reference : undefined,
    confirmedAt: args.date,
    createdAt: now,
    updatedAt: now,
    status: "Confirmada",
  });
  await logActivity(ctx, { orgId: args.orgId, area: "caja", refId: String(id), text: `Gasto de ${args.category.toLowerCase()} por ${money.format(amount)}: ${description}` }, by);
  return id;
}

export const create = mutation({
  args: expenseArgs,
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return insertExpense(ctx, args);
  },
});
