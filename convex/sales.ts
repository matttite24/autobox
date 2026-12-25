import { completionDate } from "./lib/revenue";
import { mutation, query } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { requireOrgAccess, requireDocAccess } from "./access";
import * as money from "./lib/money";
import { isLiveTransaction } from "./lib/transactions";
import { applyStockDelta, checkStock, type StockItem } from "./lib/stock";
import { searchMatcher } from "./lib/searchText";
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

const HISTORY_SCAN = 4000;

/** Factura emitida o en camino: la venta ya no se reabre, no cambia ni se elimina. */
const invoiced = (sale: Pick<Doc<"sales">, "facturacionStatus">) =>
  sale.facturacionStatus === "enviada" || sale.facturacionStatus === "enviando";

const saleNumber = (sale: { number?: number }) => docLabel("VTA", sale.number);

/**
 * Lista de ventas por páginas. Revisa todas, sin ocultar las antiguas, pero solo completa y envía las filas que se ven.
 */
export const history = query({
  args: {
    orgId: v.id("organizations"),
    status: v.union(v.literal("Todas"), v.literal("Pendiente"), v.literal("Completada"), v.literal("SinFacturar"), v.literal("Cancelada")),
    search: v.string(),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
    page: v.number(),
    size: v.number(),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const all = await ctx.db
      .query("sales")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .order("desc")
      .take(HISTORY_SCAN);

    const wanted = args.status === "SinFacturar" ? "Completada" : args.status;
    let sales = wanted === "Todas" ? all : all.filter((sale) => sale.status === wanted);
    if (args.status === "SinFacturar") sales = sales.filter((sale) => !invoiced(sale));
    const { from, to } = args;
    if (from !== undefined) sales = sales.filter((sale) => sale._creationTime >= from);
    if (to !== undefined) sales = sales.filter((sale) => sale._creationTime < to);

    if (args.search.trim()) {
      const matches = searchMatcher(args.search);
      sales = sales.filter((sale) =>
        matches(saleNumber(sale), `#${sale.number ?? ""}`, sale.clientName, ...(sale.items ?? []).map((item) => item.description)),
      );
      // «5» también coincide con 50 o 500: la venta con ese número exacto va primero
      const exact = Number(args.search.trim().replace(/^(#|vta-?)/i, ""));
      sales.sort((a, b) => Number(b.number === exact) - Number(a.number === exact));
    }

    const size = Math.min(Math.max(1, Math.floor(args.size)), 200);
    const page = Math.min(Math.max(1, Math.floor(args.page)), Math.max(1, Math.ceil(sales.length / size)));
    const settings = await ctx.db
      .query("organization_settings")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .first();
    const taxRate = settings?.taxRate ?? 15;
    const rows = await Promise.all(
      sales.slice((page - 1) * size, page * size).map(async (sale) => {
        const { total } = money.withTax(money.sum((sale.items ?? []).map((item) => item.total)), taxRate);
        const paid = money.sum((sale.payments ?? []).map((payment) => payment.amount));
        return {
          _id: sale._id,
          _creationTime: sale._creationTime,
          number: sale.number,
          clientName: sale.clientName,
          // Un teléfono por fila, para llamar desde la lista
          clientPhone: sale.clientId ? (await ctx.db.get(sale.clientId))?.phone : undefined,
          status: sale.status,
          facturacionStatus: sale.facturacionStatus,
          facturacionLabel: sale.facturacionLabel,
          total,
          balance: money.sub(total, paid),
        };
      }),
    );
    return { rows, total: sales.length, page, capped: all.length === HISTORY_SCAN };
  },
});

/** Cambia a nombre de quién está la venta, p. ej. para facturar una que salió como Consumidor Final. */
export const updateClient = mutation({
  args: { id: v.id("sales"), clientId: v.optional(v.id("clients")), clientName: v.string() },
  handler: async (ctx, args) => {
    const { doc: sale } = await requireDocAccess(ctx, "sales", args.id);
    if (sale.status === "Cancelada") throw new ConvexError("La venta está anulada.");
    if (invoiced(sale)) throw new ConvexError("La venta ya tiene factura: no se puede cambiar el cliente.");
    let clientName = args.clientName.trim();
    if (args.clientId) {
      const client = await ctx.db.get(args.clientId);
      if (!client || client.orgId !== sale.orgId) throw new ConvexError("El cliente no pertenece a esta organización.");
      clientName = client.name;
    }
    if (!clientName) throw new ConvexError("Ingresa el nombre del cliente.");
    await ctx.db.patch(args.id, { clientId: args.clientId, clientName, updatedAt: Date.now() });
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
    if (args.status === "Pendiente" && invoiced(sale)) {
      throw new ConvexError("La venta ya tiene factura: no se puede reabrir.");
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
    const now = Date.now();
    // El día del ingreso se conserva aunque la venta se reabra y se vuelva a completar
    const completedAt = sale.completedAt
      ?? (sale.status === "Completada" ? completionDate(sale) : args.status === "Completada" ? now : undefined);
    return await ctx.db.patch(args.id, { status: args.status, completedAt, updatedAt: now });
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
    if (sale.status !== "Pendiente") throw new ConvexError("Solo se pueden cambiar los productos de una venta pendiente.");
    if (invoiced(sale)) throw new ConvexError("La venta ya tiene factura: no se pueden cambiar sus productos.");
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
    if (sale.status === "Cancelada") {
      throw new ConvexError("Venta anulada: sus pagos quedan como constancia. Registra la devolución en Finanzas.");
    }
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
        await ctx.runMutation(internal.finances.reverseTransaction, { transactionId: tx._id });
      }
    }

    await ctx.db.patch(args.id, {
      payments: args.payments.map((payment) => ({ ...payment, amount: money.round(payment.amount) })),
      updatedAt: Date.now(),
    });

    for (const payment of addedPayments) {
      await ctx.runMutation(internal.finances.recordAutomaticPayment, {
        orgId: sale.orgId,
        kind: "Cobro",
        flow: "Ingreso",
        method: payment.method,
        amount: payment.amount,
        description: `Cobro de venta ${saleNumber(sale)}`,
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
    if (invoiced(sale)) throw new ConvexError("La venta tiene factura: no se puede eliminar, solo anular.");
    if (sale.status === "Cancelada" && (sale.payments ?? []).length > 0) {
      throw new ConvexError("Venta anulada con cobros: se conserva como constancia.");
    }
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
      await ctx.runMutation(internal.finances.reverseTransaction, { transactionId: tx._id });
    }
    if (sale.status !== "Cancelada") {
      await applyStockDelta(ctx, sale.items ?? [], [], saleOrigin(sale));
    }
    await ctx.db.delete(args.id);
  },
});
