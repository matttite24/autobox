import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import { api } from "./_generated/api";
import { requireOrgAccess, requireDocAccess } from "./access";
import * as money from "./lib/money";
import { isLiveTransaction } from "./lib/transactions";
import { applyStockDelta, checkStock, type StockItem } from "./lib/stock";
import { docLabel } from "./lib/stockMovement";

const saleOrigin = (sale: { _id: string; number?: number }) => ({ source: "venta" as const, sourceId: String(sale._id), sourceLabel: docLabel("VTA", sale.number) });
import type { Doc } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";

/** Subtotal, IVA, total, pagado y saldo de una venta. El IVA sale de la configuración de la organización. */
async function getSaleTotals(
  ctx: Pick<QueryCtx, "db">,
  sale: Pick<Doc<"sales">, "orgId">,
  items: { total: number }[],
  payments: { amount: number }[],
) {
  const settings = await ctx.db
    .query("organization_settings")
    .withIndex("by_org", (q) => q.eq("orgId", sale.orgId))
    .first();
  const { subtotal, tax, total } = money.withTax(money.sum(items.map((item) => item.total)), settings?.taxRate ?? 15);
  const paid = money.sum(payments.map((payment) => payment.amount));
  return { subtotal, tax, total, paid, balance: money.sub(total, paid) };
}

export const get = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return await ctx.db
      .query("sales")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .order("desc")
      .take(1000);
  },
});

/** Filas resumidas para la lista: sin los ítems ni pagos completos, solo lo que la tabla necesita. */
export const list = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const settings = await ctx.db
      .query("organization_settings")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .first();
    const taxRate = settings?.taxRate ?? 15;
    const sales = await ctx.db
      .query("sales")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .order("desc")
      .take(1000);
    return sales.map((sale) => {
      const { total } = money.withTax(money.sum((sale.items ?? []).map((item) => item.total)), taxRate);
      const paid = money.sum((sale.payments ?? []).map((payment) => payment.amount));
      return {
        _id: sale._id,
        _creationTime: sale._creationTime,
        number: sale.number,
        clientName: sale.clientName,
        status: sale.status,
        facturacionStatus: sale.facturacionStatus,
        itemCount: (sale.items ?? []).length,
        total,
        balance: money.sub(total, paid),
      };
    });
  },
});

export const getById = query({
  args: { id: v.id("sales") },
  handler: async (ctx, args) => {
    // Una venta que se acaba de eliminar mientras su panel seguía abierto no es un error: simplemente ya no existe
    if (!(await ctx.db.get(args.id))) return null;
    const { doc: sale } = await requireDocAccess(ctx, "sales", args.id);
    if (!sale) return null;
    const client = sale.clientId ? await ctx.db.get(sale.clientId) : null;
    return {
      ...sale,
      clientData: client,
    };
  },
});

export const getForFacturacion = internalQuery({
  args: { id: v.id("sales") },
  handler: async (ctx, args) => {
    const sale = await ctx.db.get(args.id); // Internal queries skip auth
    if (!sale) return null;
    const client = sale.clientId ? await ctx.db.get(sale.clientId) : null;
    return { sale, client };
  },
});

export const create = mutation({
  args: {
    orgId: v.id("organizations"),
    clientId: v.optional(v.id("clients")),
    clientName: v.string(),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    // Con un cliente registrado, el nombre sale del cliente (no del texto enviado) y debe ser de esta organización
    let clientName = args.clientName.trim();
    if (args.clientId) {
      const client = await ctx.db.get(args.clientId);
      if (!client || client.orgId !== args.orgId) throw new ConvexError("El cliente no pertenece a esta organización.");
      clientName = client.name;
    }
    if (!clientName) throw new ConvexError("Ingresa el nombre del cliente.");
    const now = Date.now();
    
    // Obtener el último número de venta para esta organización
    const lastSale = await ctx.db
      .query("sales")
      .withIndex("by_org_number", (q) => q.eq("orgId", args.orgId))
      .order("desc")
      .first();
      
    const nextNumber = lastSale?.number ? lastSale.number + 1 : 1;

    return await ctx.db.insert("sales", {
      orgId: args.orgId,
      number: nextNumber,
      clientId: args.clientId,
      clientName,
      status: "Pendiente",
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const updateStatus = mutation({
  args: {
    id: v.id("sales"),
    status: v.union(
      v.literal("Pendiente"),
      v.literal("Completada"),
      v.literal("Cancelada")
    ),
  },
  handler: async (ctx, args) => {
    const { doc: sale } = await requireDocAccess(ctx, "sales", args.id);
    if (!sale) throw new ConvexError("Venta no encontrada");
    if (args.status === "Completada") {
      const { balance } = await getSaleTotals(ctx, sale, sale.items ?? [], sale.payments ?? []);
      if (money.compare(balance, 0) > 0) {
        throw new ConvexError(`No se puede cerrar la venta: saldo pendiente de ${money.format(balance)}.`);
      }
    }
    const wasCancelled = sale.status === "Cancelada";
    const isCancelling = args.status === "Cancelada";
    if (isCancelling && !wasCancelled) {
      await applyStockDelta(ctx, sale.items ?? [], [], saleOrigin(sale));
    } else if (!isCancelling && wasCancelled) {
      const items = (sale.items ?? []) as StockItem[];
      await checkStock(ctx, sale.orgId, [], items);
      await applyStockDelta(ctx, [], items, saleOrigin(sale));
    }
    return await ctx.db.patch(args.id, { status: args.status, updatedAt: Date.now() });
  },
});

export const setFacturacionState = internalMutation({
  args: {
    id: v.id("sales"),
    facturacionStatus: v.union(
      v.literal("pendiente"),
      v.literal("enviando"),
      v.literal("enviada"),
      v.literal("error")
    ),
    facturacionLabel: v.optional(v.string()),
    datilInvoiceId: v.optional(v.string()),
    datilInvoiceUrl: v.optional(v.string()),
    datilPdfUrl: v.optional(v.string()),
    datilXmlUrl: v.optional(v.string()),
    datilStatus: v.optional(v.string()),
    datilLastError: v.optional(v.string()),
    facturadaAt: v.optional(v.number()),
    facturacionAttempts: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    // Internal mutations skip auth
    const { id, ...fields } = args;
    await ctx.db.patch(id, {
      ...fields,
      updatedAt: Date.now(),
    });
  },
});

export const updateItems = mutation({
  args: {
    id: v.id("sales"),
    items: v.array(
      v.object({
        id: v.string(),
        type: v.union(v.literal("part"), v.literal("labor"), v.literal("service")),
        description: v.string(),
        quantity: v.number(),
        unitPrice: v.number(),
        total: v.number(),
        inventoryId: v.optional(v.id("inventory")),
        lotId: v.optional(v.id("inventory_lots")),
      })
    ),
  },
  handler: async (ctx, args) => {
    const { doc: sale } = await requireDocAccess(ctx, "sales", args.id);
    if (!sale) throw new ConvexError("Venta no encontrada");
    for (const item of args.items) {
      if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
        throw new ConvexError(`Cantidad inválida en "${item.description}".`);
      }
      if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
        throw new ConvexError(`Precio inválido en "${item.description}".`);
      }
      if (item.inventoryId) {
        const inv = await ctx.db.get(item.inventoryId);
        if (!inv || inv.orgId !== sale.orgId) {
          throw new ConvexError(`El producto "${item.description}" no existe en este taller.`);
        }
      }
    }
    // El total siempre se recalcula en el servidor
    const items = args.items.map((item) => ({
      ...item,
      unitPrice: money.round(item.unitPrice),
      total: money.mul(item.unitPrice, item.quantity),
    }));
    const prevItems = (sale.items ?? []) as StockItem[];
    const nextItems = items as StockItem[];
    await checkStock(ctx, sale.orgId, prevItems, nextItems);
    await ctx.db.patch(args.id, { items, updatedAt: Date.now() });
    await applyStockDelta(ctx, prevItems, nextItems, saleOrigin(sale));
  },
});

export const updatePayments = mutation({
  args: {
    id: v.id("sales"),
    payments: v.array(
      v.object({
        id: v.string(),
        amount: v.number(),
        method: v.union(
          v.literal("Efectivo"),
          v.literal("Tarjeta"),
          v.literal("Transferencia")
        ),
        bankId: v.optional(v.id("banks")),
        networkId: v.optional(v.id("payment_networks")),
        date: v.number(),
        reference: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    const { doc: sale } = await requireDocAccess(ctx, "sales", args.id);
    if (!sale) throw new ConvexError("Venta no encontrada");
    const previousPayments = sale.payments ?? [];
    const nextPayments = args.payments;
    const previousIds = new Set(previousPayments.map((payment) => payment.id));
    const nextIds = new Set(nextPayments.map((payment) => payment.id));
    const addedPayments = nextPayments.filter((payment) => !previousIds.has(payment.id));
    const removedPayments = previousPayments.filter((payment) => !nextIds.has(payment.id));
    for (const payment of addedPayments) {
      if (money.toCents(payment.amount) <= 0) throw new ConvexError("El monto del pago debe ser mayor a cero.");
      if (payment.method === "Tarjeta" && !payment.networkId) {
        throw new ConvexError("La tarjeta requiere una red de cobro.");
      }
      if (payment.method === "Transferencia" && !payment.bankId) {
        throw new ConvexError("La transferencia requiere un banco destino.");
      }
    }

    if (addedPayments.length > 0) {
      const { total, paid } = await getSaleTotals(ctx, sale, sale.items ?? [], nextPayments);
      if (money.compare(paid, total) > 0) {
        throw new ConvexError(`Los pagos (${money.format(paid)}) superan el total de la venta (${money.format(total)}).`);
      }
    }

    // Reverse finance transactions for removed payments
    for (const payment of removedPayments) {
      const tx = await ctx.db
        .query("finance_transactions")
        .withIndex("by_org_and_sourceModule", (q) =>
          q.eq("orgId", sale.orgId).eq("sourceModule", "ventas")
        )
        .filter((q) =>
          q.and(
            q.eq(q.field("paymentId"), payment.id),
            q.eq(q.field("sourceId"), String(sale._id)),
            q.eq(q.field("status"), "Confirmada"),
          )
        )
        .collect()
        .then((rows) => rows.find(isLiveTransaction));
      if (tx) {
        await ctx.runMutation(api.finances.reverseTransaction, { transactionId: tx._id });
      }
    }

    await ctx.db.patch(args.id, {
      payments: args.payments.map((payment) => ({ ...payment, amount: money.round(payment.amount) })),
      updatedAt: Date.now(),
    });

    for (const payment of addedPayments) {
      await ctx.runMutation(api.finances.recordAutomaticPayment, {
        orgId: sale.orgId,
        kind: "Cobro",
        flow: "Ingreso",
        method: payment.method,
        amount: payment.amount,
        description: `Cobro de venta #${sale.number?.toString().padStart(4, "0") ?? "—"}`,
        source: "Venta",
        sourceModule: "ventas",
        sourceId: String(sale._id),
        paymentId: payment.id,
        bankId: payment.method === "Transferencia" ? payment.bankId : undefined,
        paymentNetworkId: payment.method === "Tarjeta" ? payment.networkId : undefined,
        grossAmount: payment.method === "Tarjeta" ? payment.amount : undefined,
        confirmedAt: payment.date,
      });
    }
  },
});

export const remove = mutation({
  args: {
    id: v.id("sales"),
  },
  handler: async (ctx, args) => {
    const { doc: sale } = await requireDocAccess(ctx, "sales", args.id);
    if (!sale) throw new ConvexError("Venta no encontrada");
    const txs = await ctx.db
      .query("finance_transactions")
      .withIndex("by_org_and_sourceModule", (q) =>
        q.eq("orgId", sale.orgId).eq("sourceModule", "ventas")
      )
      .filter((q) =>
        q.and(
          q.eq(q.field("sourceId"), String(sale._id)),
          q.eq(q.field("status"), "Confirmada"),
        )
      )
      .collect();
    for (const tx of txs.filter(isLiveTransaction)) {
      await ctx.runMutation(api.finances.reverseTransaction, { transactionId: tx._id });
    }
    if (sale.status !== "Cancelada") {
      await applyStockDelta(ctx, sale.items ?? [], [], saleOrigin(sale));
    }
    await ctx.db.delete(args.id);
  },
});
