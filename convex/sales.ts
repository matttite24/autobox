import { purchaseTotals } from "./lib/purchaseTax";
import { itemChanges } from "./lib/orderLog";
import { logActivity } from "./lib/activity";
import { applyItemChange, itemChange, type ItemChange, type Line } from "./lib/items";
import { checkedPayment, isResend, paymentValidator, type Payment } from "./lib/payments";
import { recordMovement } from "./finances";
import { docTaxRate, generalTaxStamp } from "./lib/taxes";
import { completionDate } from "./lib/revenue";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { requireOrgAccess, requireDocAccess, requireManagerDoc, isManager } from "./access";
import { publicPerson } from "./lib/people";
import * as money from "./lib/money";
import { isLiveTransaction } from "./lib/transactions";
import { applyStockDelta, checkStock, type StockItem } from "./lib/stock";
import { searchMatcher } from "./lib/searchText";
import { docLabel } from "./lib/stockMovement";

const saleOrigin = (sale: { _id: string; number?: number }) => ({ source: "venta" as const, sourceId: String(sale._id), sourceLabel: docLabel("VTA", sale.number) });
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";

/** Subtotal, IVA, total, pagado y saldo de una venta. El IVA sale de la configuración de la organización. */
export async function getSaleTotals(
  ctx: Pick<QueryCtx, "db">,
  sale: Pick<Doc<"sales">, "orgId" | "taxRate">,
  items: { total: number; vat?: "iva" | "cero" }[],
  payments: { amount: number }[],
) {
  const settings = await ctx.db
    .query("organization_settings")
    .withIndex("by_org", (q) => q.eq("orgId", sale.orgId))
    .first();
  const { subtotal, tax, total } = purchaseTotals(items, docTaxRate(sale, settings));
  const paid = money.sum(payments.map((payment) => payment.amount));
  return { subtotal, tax, total, paid, balance: money.sub(total, paid) };
}

const HISTORY_SCAN = 4000;

const logSale = (ctx: MutationCtx, sale: Pick<Doc<"sales">, "_id" | "orgId" | "number">, text: string, by?: Id<"users">) =>
  logActivity(ctx, { orgId: sale.orgId, area: "ventas", refId: String(sale._id), label: saleNumber(sale), text }, by);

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
    const rows = await Promise.all(
      sales.slice((page - 1) * size, page * size).map(async (sale) => {
        const { total } = purchaseTotals(sale.items ?? [], docTaxRate(sale, settings));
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
    await logSale(ctx, sale, "Se cambió el cliente");
  },
});

export const getById = query({
  args: { id: v.id("sales") },
  handler: async (ctx, args) => {
    // Una venta que se acaba de eliminar mientras su panel seguía abierto no es un error: simplemente ya no existe
    if (!(await ctx.db.get(args.id))) return null;
    const { doc: sale, access } = await requireDocAccess(ctx, "sales", args.id);
    if (!sale) return null;
    const client = sale.clientId ? await ctx.db.get(sale.clientId) : null;
    return {
      ...sale,
      clientData: client && publicPerson(client, isManager(access)),
    };
  },
});

export async function insertSale(ctx: MutationCtx, args: { orgId: Id<"organizations">; clientId?: Id<"clients">; clientName: string }, by?: Id<"users">) {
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

  const id = await ctx.db.insert("sales", {
    ...(await generalTaxStamp(ctx, args.orgId)),
    orgId: args.orgId,
    number: nextNumber,
    clientId: args.clientId,
    clientName,
    status: "Pendiente",
    createdAt: now,
    updatedAt: now,
  });
  await logSale(ctx, { _id: id, orgId: args.orgId, number: nextNumber }, "Venta creada", by);
  return id;
}

export const create = mutation({
  args: {
    orgId: v.id("organizations"),
    clientId: v.optional(v.id("clients")),
    clientName: v.string(),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return insertSale(ctx, args);
  },
});

export async function changeSaleStatus(ctx: MutationCtx, sale: Doc<"sales">, args: { status: "Pendiente" | "Completada" | "Cancelada" }, by?: Id<"users">) {
  if (sale.status === "Cancelada" && args.status !== "Cancelada") throw new ConvexError("La venta está anulada: no se puede reactivar.");
  if (args.status === "Completada") {
    if (!sale.items?.length) throw new ConvexError("La venta está vacía: añade al menos un producto o servicio.");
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
  await ctx.db.patch(sale._id, { status: args.status, completedAt, updatedAt: now });
  if (args.status !== sale.status) await logSale(ctx, sale, args.status === "Cancelada" ? "Venta anulada" : `Estado: ${sale.status} → ${args.status}`, by);
}

export const updateStatus = mutation({
  args: {
    id: v.id("sales"),
    status: v.union(
      v.literal("Pendiente"),
      v.literal("Completada"),
      v.literal("Cancelada")
    ),
  },
  handler: async (ctx, args) => changeSaleStatus(ctx, (await requireDocAccess(ctx, "sales", args.id)).doc, args),
});

/** Cambia un ítem de una venta pendiente y sin factura. */
export async function changeSaleItems(ctx: MutationCtx, sale: Doc<"sales">, args: { change: ItemChange }, by?: Id<"users">) {
  if (sale.status !== "Pendiente") throw new ConvexError("Solo se pueden cambiar los productos de una venta pendiente.");
  if (invoiced(sale)) throw new ConvexError("La venta ya tiene factura: no se pueden cambiar sus productos.");

  const prev = (sale.items ?? []) as Line[];
  const items = applyItemChange(prev, args.change);
  const added = items.find((item) => item.inventoryId && !prev.some((other) => other.inventoryId === item.inventoryId));
  if (added?.inventoryId) {
    const product = await ctx.db.get(added.inventoryId);
    if (!product || product.orgId !== sale.orgId) throw new ConvexError(`El producto "${added.description}" no existe en este taller.`);
  }
  const before = await getSaleTotals(ctx, sale, prev, sale.payments ?? []);
  const after = await getSaleTotals(ctx, sale, items, sale.payments ?? []);
  if (money.compare(after.total, before.total) < 0 && money.compare(after.balance, 0) < 0) {
    throw new ConvexError(`El total quedaría por debajo de lo cobrado (${money.format(after.paid)}). Quita antes el cobro.`);
  }
  await checkStock(ctx, sale.orgId, prev, items);
  await ctx.db.patch(sale._id, { items, updatedAt: Date.now() });
  await applyStockDelta(ctx, prev, items, saleOrigin(sale));
  for (const entry of itemChanges(prev, items)) await logSale(ctx, sale, entry.text, by);
}

export const changeItems = mutation({
  args: { id: v.id("sales"), change: itemChange },
  handler: async (ctx, args) => changeSaleItems(ctx, (await requireDocAccess(ctx, "sales", args.id)).doc, args),
});

export async function addSalePayment(ctx: MutationCtx, sale: Doc<"sales">, input: Payment, by?: Id<"users">) {
  if (sale.status === "Cancelada") throw new ConvexError("Venta anulada: no admite cobros.");
  const previous = sale.payments ?? [];
  const existing = previous.find((payment) => payment.id === input.id);
  if (existing && isResend(existing, input)) return;

  const payment = checkedPayment(input);
  const payments = [...previous, payment];
  const { total, paid } = await getSaleTotals(ctx, sale, sale.items ?? [], payments);
  if (money.compare(paid, total) > 0) {
    throw new ConvexError(`Los pagos (${money.format(paid)}) superan el total de la venta (${money.format(total)}).`);
  }
  await ctx.db.patch(sale._id, { payments, updatedAt: Date.now() });
  await recordMovement(ctx, {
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
    reference: payment.reference,
    bankId: payment.method === "Transferencia" ? payment.bankId : undefined,
    paymentNetworkId: payment.method === "Tarjeta" ? payment.networkId : undefined,
    grossAmount: payment.method === "Tarjeta" ? payment.amount : undefined,
    confirmedAt: payment.date,
  });
  await logSale(ctx, sale, `Cobro de ${money.format(payment.amount)} (${payment.method})`, by);
}

export const addPayment = mutation({
  args: { id: v.id("sales"), payment: paymentValidator },
  handler: async (ctx, args) => addSalePayment(ctx, (await requireDocAccess(ctx, "sales", args.id)).doc, args.payment),
});

export const removePayment = mutation({
  args: { id: v.id("sales"), paymentId: v.string() },
  handler: async (ctx, args) => {
    const { doc: sale, access } = await requireDocAccess(ctx, "sales", args.id);
    if (sale.status === "Cancelada") {
      throw new ConvexError("Venta anulada: sus pagos quedan como constancia. Registra la devolución en Caja o Bancos.");
    }
    const previous = sale.payments ?? [];
    const payment = previous.find((item) => item.id === args.paymentId);
    if (!payment) return;
    // Cerrada, quitar un cobro dejaría una deuda que nadie ve
    if (sale.status === "Completada") {
      if (!invoiced(sale)) throw new ConvexError("La venta está completada: regrésala a Pendiente para corregir sus cobros.");
      if (!isManager(access)) throw new ConvexError("Solo el propietario o un administrador puede corregir los cobros de una venta facturada.");
    }

    const tx = await ctx.db
      .query("finance_transactions")
      .withIndex("by_org_and_sourceId_and_paymentId", (q) => q.eq("orgId", sale.orgId).eq("sourceId", String(sale._id)).eq("paymentId", payment.id))
      .collect()
      .then((rows) => rows.find((row) => row.sourceModule === "ventas" && row.status === "Confirmada" && isLiveTransaction(row)));
    if (tx) await ctx.runMutation(internal.finances.reverseTransaction, { transactionId: tx._id });
    await ctx.db.patch(args.id, { payments: previous.filter((item) => item.id !== payment.id), updatedAt: Date.now() });
    await logSale(ctx, sale, `Se quitó el cobro de ${money.format(payment.amount)} (${payment.method})`);
  },
});

export const remove = mutation({
  args: {
    id: v.id("sales"),
  },
  handler: async (ctx, args) => {
    const { doc: sale } = await requireManagerDoc(ctx, "sales", args.id, "Solo el propietario o un administrador puede eliminar ventas.");
    if (!sale) throw new ConvexError("Venta no encontrada");
    if (invoiced(sale)) throw new ConvexError("La venta tiene factura: no se puede eliminar, solo anular.");
    // Lo que movió dinero o stock queda como constancia: solo se borra una venta que se abrió y no se usó
    if ((sale.items ?? []).length > 0 || (sale.payments ?? []).length > 0) {
      throw new ConvexError("La venta tiene productos o cobros: anúlala para que quede constancia.");
    }
    await logSale(ctx, sale, "Venta eliminada");
    await ctx.db.delete(args.id);
  },
});
