import { recordMovement } from "./finances";
import { logActivity } from "./lib/activity";
import { buildPurchaseRow, matchesPurchaseStatus, sortPurchaseRows } from "./lib/purchaseView";
import { searchMatcher } from "./lib/searchText";
import { docTaxRate, docZeroTaxRate, taxStamp } from "./lib/taxes";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { v, ConvexError, type ObjectType } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { requireOrgAccess, requireDocAccess, requireManagerDoc } from "./access";
import * as money from "./lib/money";
import { purchaseTotals } from "./lib/purchaseTax";
import { allocateInstallments, isOverdue, planDueDate, planIssue } from "./lib/installments";
import { checkStock } from "./lib/stock";
import { createLineProducts, productFinder } from "./lib/purchaseProducts";
import { linkSuppliers } from "./lib/inventorySearch";
import { saveLineServices } from "./lib/purchaseServices";
import { inventorySearchText } from "./inventory";
import { moveStock, purchaseMovementLabel } from "./lib/stockMovement";
import { openLot, removePurchaseLots, syncPurchaseLots, trimLots } from "./lib/lots";
import { isLiveTransaction } from "./lib/transactions";

type PurchaseItemInput = {
  id: string;
  inventoryId?: Id<"inventory">;
  code?: string;
  description: string;
  quantity: number;
  unitCost: number;
  total: number;
  vat?: "iva" | "cero";
};

/** Valida las líneas y recalcula cada total en el servidor (nunca se confía en el total que manda el navegador). */
async function normalizeItems(
  ctx: Pick<QueryCtx, "db">,
  orgId: Id<"organizations">,
  items: PurchaseItemInput[],
  previous: { id: string; inventoryId?: Id<"inventory"> }[] = [],
) {
  for (const item of items) {
    if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
      throw new ConvexError(`Cantidad inválida en "${item.description}".`);
    }
    if (!Number.isFinite(item.unitCost) || item.unitCost < 0) {
      throw new ConvexError(`Costo inválido en "${item.description}".`);
    }
    if (item.inventoryId) {
      const inv = await ctx.db.get(item.inventoryId);
      // Un enlace antiguo a un producto ya borrado no impide arreglar las demás líneas; la carga sí lo exige
      const kept = !inv && previous.some((line) => line.id === item.id && line.inventoryId === item.inventoryId);
      if (!kept && (!inv || inv.orgId !== orgId)) throw new ConvexError(`El producto "${item.description}" no existe en este taller.`);
    }
  }
  return items.map((item) => ({
    ...item,
    unitCost: money.round(item.unitCost),
    total: lineTotal(item),
  }));
}

/**
 * Total de la línea. En una factura el costo unitario redondeado no siempre reproduce el total
 * (3 × 3.33 ≠ 10.00): se respeta el recibido si la diferencia cabe en ese redondeo; si no, se recalcula.
 */
function lineTotal({ unitCost, quantity, total }: PurchaseItemInput) {
  const computed = money.mul(unitCost, quantity);
  const slack = Math.ceil(quantity * 0.5);
  return Math.abs(money.toCents(total) - money.toCents(computed)) <= slack ? money.round(total) : computed;
}

const taxSettings = (ctx: Pick<QueryCtx, "db">, orgId: Id<"organizations">) =>
  ctx.db.query("organization_settings").withIndex("by_org", (q) => q.eq("orgId", orgId)).first();

/** Subtotal, IVA, total, pagado y saldo de una compra. El IVA sale de la configuración de la organización. */
async function getPurchaseTotals(
  ctx: Pick<QueryCtx, "db">,
  purchase: Pick<Doc<"purchases">, "orgId" | "taxRate" | "zeroTaxRate">,
  items: { total: number; vat?: "iva" | "cero" }[],
  payments: { amount: number }[],
  taxes?: Doc<"organization_settings"> | null,
) {
  const settings = taxes === undefined ? await taxSettings(ctx, purchase.orgId) : taxes;
  const { subtotal, tax, total } = purchaseTotals(items, docTaxRate(purchase, settings), docZeroTaxRate(purchase, settings));
  const paid = money.sum(payments.map((payment) => payment.amount));
  return { subtotal, tax, total, paid, balance: money.sub(total, paid) };
}

/** Compras de un proveedor para su perfil: cuánto se le compró y cuánto se le debe. */
export const bySupplier = query({
  args: { supplierId: v.id("clients") },
  handler: async (ctx, { supplierId }) => {
    if (!(await ctx.db.get(supplierId))) return null;
    const { doc: supplier } = await requireDocAccess(ctx, "clients", supplierId);
    const purchases = (await ctx.db.query("purchases").withIndex("by_supplier", (q) => q.eq("supplierId", supplierId)).collect())
      .filter((p) => p.orgId === supplier.orgId)
      .sort((a, b) => b.issueDate - a.issueDate);
    const taxes = await taxSettings(ctx, supplier.orgId);
    const rows = await Promise.all(
      purchases.map(async (p) => {
        const { total, balance } = await getPurchaseTotals(ctx, p, p.items, p.payments ?? [], taxes);
        return { _id: p._id, number: p.number, issueDate: p.issueDate, status: p.status, total, balance };
      }),
    );
    // Solo lo recibido es una compra hecha y una deuda real
    const received = rows.filter((row) => row.status === "Recibida");
    return {
      total: money.sum(received.map((row) => row.total)),
      balance: money.sum(received.map((row) => (money.compare(row.balance, 0) > 0 ? row.balance : 0))),
      count: received.length,
      recent: rows.slice(0, 30),
    };
  },
});

/** Compras recibidas que aún se deben. */
async function unpaidPurchases(ctx: Pick<QueryCtx, "db">, orgId: Id<"organizations">) {
  const lists = await Promise.all(
    (["Pendiente", "Parcial"] as const).map((paymentStatus) =>
      ctx.db
        .query("purchases")
        .withIndex("by_org_and_status_and_paymentStatus_and_dueDate", (q) => q.eq("orgId", orgId).eq("status", "Recibida").eq("paymentStatus", paymentStatus))
        .collect(),
    ),
  );
  return lists.flat();
}

/** Lo que sigue pendiente (borradores y compras con saldo): alimenta las tarjetas y la agenda de pagos. */
async function openPurchases(ctx: Pick<QueryCtx, "db">, orgId: Id<"organizations">) {
  const drafts = await ctx.db
    .query("purchases")
    .withIndex("by_org_and_status_and_paymentStatus_and_dueDate", (q) => q.eq("orgId", orgId).eq("status", "Borrador"))
    .collect();
  return [...drafts, ...(await unpaidPurchases(ctx, orgId))];
}

export const open = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return await openPurchases(ctx, args.orgId);
  },
});

const PURCHASE_SCAN = 4000;

/** La lista de compras, por páginas: filtra y ordena en el servidor y envía solo las que se ven. */
export const page = query({
  args: {
    orgId: v.id("organizations"),
    status: v.union(v.literal("todas"), v.literal("borradores"), v.literal("porpagar"), v.literal("porvencer"), v.literal("vencidas"), v.literal("pagadas")),
    search: v.string(),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
    sort: v.union(v.literal("fecha"), v.literal("vence"), v.literal("total"), v.literal("saldo")),
    dir: v.union(v.literal("asc"), v.literal("desc")),
    page: v.number(),
    size: v.number(),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const { from, to } = args;
    // Los estados con algo pendiente salen solo de lo abierto; el resto recorre las compras del rango de fechas
    const onlyOpen = args.status !== "todas" && args.status !== "pagadas";
    const purchases = onlyOpen
      ? await openPurchases(ctx, args.orgId)
      : await ctx.db
          .query("purchases")
          .withIndex("by_org_and_issueDate", (q) =>
            q.eq("orgId", args.orgId).gte("issueDate", from ?? 0).lt("issueDate", to ?? Number.MAX_SAFE_INTEGER),
          )
          .order("desc")
          .take(PURCHASE_SCAN);

    const taxes = await taxSettings(ctx, args.orgId);
    const now = Date.now();
    const matches = searchMatcher(args.search);
    const rows = purchases
      .filter((p) => (from === undefined || p.issueDate >= from) && (to === undefined || p.issueDate < to))
      .filter((p) => matches(p.number, p.supplierName, ...(p.items ?? []).flatMap((item) => [item.description, item.code])))
      .map((p) => buildPurchaseRow(p, docTaxRate(p, taxes), docZeroTaxRate(p, taxes), now))
      .filter((row) => matchesPurchaseStatus(row, args.status));

    const sorted = sortPurchaseRows(rows, args.sort, args.dir);
    const size = Math.min(Math.max(1, Math.floor(args.size)), 200);
    const page = Math.min(Math.max(1, Math.floor(args.page)), Math.max(1, Math.ceil(sorted.length / size)));
    return {
      rows: sorted.slice((page - 1) * size, page * size).map((row) => row.purchase),
      total: sorted.length,
      page,
      capped: !onlyOpen && purchases.length === PURCHASE_SCAN,
    };
  },
});

export const getById = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    // El id viene de la URL. Mal copiado, recién eliminada o enlace viejo: no es un error, la pantalla dice que no existe
    const id = ctx.db.normalizeId("purchases", args.id);
    if (!id || !(await ctx.db.get(id))) return null;
    const { doc: purchase } = await requireDocAccess(ctx, "purchases", id);
    if (!purchase) return null;
    const supplier = await ctx.db.get(purchase.supplierId);
    return {
      ...purchase,
      supplierData: supplier,
    };
  },
});

const documentType = v.union(
  v.literal("Factura"),
  v.literal("Nota de venta"),
  v.literal("Liquidación de compra"),
  v.literal("Otro"),
);

/** El proveedor debe ser de este taller; el nombre que se guarda es el de su ficha. */
async function requireSupplier(ctx: Pick<QueryCtx, "db">, orgId: Id<"organizations">, supplierId: Id<"clients">) {
  const supplier = await ctx.db.get(supplierId);
  if (!supplier || supplier.orgId !== orgId) throw new ConvexError("El proveedor no existe en este taller.");
  return supplier;
}

/** Un proveedor no puede repetir el número de documento en compras vigentes. */
async function assertUniqueNumber(
  ctx: Pick<QueryCtx, "db">,
  orgId: Id<"organizations">,
  supplierId: Id<"clients">,
  number: string | undefined,
  excludeId?: Id<"purchases">,
) {
  if (!number) return;
  const sameSupplier = await ctx.db
    .query("purchases")
    .withIndex("by_supplier", (q) => q.eq("supplierId", supplierId))
    .collect();
  const clash = sameSupplier.some(
    (p) => p._id !== excludeId && p.orgId === orgId && p.status !== "Cancelada" && p.number?.trim().toLowerCase() === number.toLowerCase(),
  );
  if (clash) throw new ConvexError(`Ya existe un documento ${number} de este proveedor.`);
}

const purchaseArgs = {
  orgId: v.id("organizations"),
  number: v.optional(v.string()),
  documentType: v.optional(documentType),
  supplierId: v.id("clients"),
  supplierName: v.string(),
  issueDate: v.number(),
  dueDate: v.optional(v.number()),
  xmlInfo: v.optional(
    v.object({
      fileName: v.string(),
      accessKey: v.string(),
      authorization: v.string(),
      authorizedAt: v.string(),
      buyerRuc: v.string(),
      buyerName: v.string(),
      subtotal: v.number(),
      total: v.number(),
    }),
  ),
  items: v.array(
    v.object({
      id: v.string(),
      inventoryId: v.optional(v.id("inventory")),
      code: v.optional(v.string()),
      description: v.string(),
      quantity: v.number(),
      unitCost: v.number(),
      total: v.number(),
      vat: v.optional(v.union(v.literal("iva"), v.literal("cero"))),
    })
  ),
};

/** Registra una compra como borrador. La usan la app y el asistente (`by` es quien lo pide desde el asistente). */
export async function insertPurchase(ctx: MutationCtx, args: ObjectType<typeof purchaseArgs>, by?: Id<"users">) {
  const now = Date.now();
  const number = args.number?.trim() || undefined;
  const supplier = await requireSupplier(ctx, args.orgId, args.supplierId);
  await assertUniqueNumber(ctx, args.orgId, args.supplierId, number);
  const items = await normalizeItems(ctx, args.orgId, args.items);

  const purchaseId = await ctx.db.insert("purchases", {
    ...(await taxStamp(ctx, args.orgId)),
    orgId: args.orgId,
    number,
    documentType: args.documentType,
    supplierId: args.supplierId,
    supplierName: supplier.name,
    status: "Borrador",
    paymentStatus: "Pendiente",
    receivedAt: undefined,
    issueDate: args.issueDate,
    dueDate: args.dueDate,
    xmlInfo: args.xmlInfo,
    items,
    payments: [],
    createdAt: now,
    updatedAt: now,
  });
  await logPurchase(ctx, { _id: purchaseId, orgId: args.orgId, number: args.number, supplierName: args.supplierName }, "Compra registrada", by);

  return purchaseId;
}

export const create = mutation({
  args: purchaseArgs,
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return insertPurchase(ctx, args);
  },
});

/** Proveedor y datos del documento (tipo, número y fecha). Solo mientras la compra no se haya cargado al inventario. */
const detailsArgs = {
  id: v.id("purchases"),
  supplierId: v.optional(v.id("clients")),
  documentType,
  number: v.optional(v.string()),
  issueDate: v.number(),
};

/** Proveedor y datos del documento de un borrador. La usan la app y el asistente (`by` es quien lo pide desde el asistente). */
export async function changePurchaseDetails(ctx: MutationCtx, purchase: Doc<"purchases">, args: ObjectType<typeof detailsArgs>, by?: Id<"users">) {
  if (purchase.status !== "Borrador") throw new ConvexError("Solo se pueden editar los datos de una compra que aún no se ha cargado.");
  if (!Number.isFinite(args.issueDate)) throw new ConvexError("La fecha de compra no es válida.");
  const number = args.number?.trim() || undefined;
  const changed = args.supplierId && args.supplierId !== purchase.supplierId ? await requireSupplier(ctx, purchase.orgId, args.supplierId) : undefined;
  await assertUniqueNumber(ctx, purchase.orgId, changed?._id ?? purchase.supplierId, number, purchase._id);
  if (changed) await logPurchase(ctx, { ...purchase, number, supplierName: changed.name }, `Proveedor cambiado: antes ${purchase.supplierName}`, by);
  await ctx.db.patch(purchase._id, {
    ...(changed ? { supplierId: changed._id, supplierName: changed.name } : {}),
    documentType: args.documentType,
    number,
    issueDate: args.issueDate,
    updatedAt: Date.now(),
  });
}

export const updateDetails = mutation({
  args: detailsArgs,
  handler: async (ctx, args) => {
    const { doc } = await requireDocAccess(ctx, "purchases", args.id);
    return changePurchaseDetails(ctx, doc, args);
  },
});

const paymentMethod = v.union(
  v.literal("Efectivo"),
  v.literal("Tarjeta"),
  v.literal("Transferencia"),
  v.literal("Cheque"),
);

type PurchasePayment = NonNullable<Doc<"purchases">["payments"]>[number];

const paymentStatusFor = (paid: number, balance: number) =>
  money.isZero(paid) ? ("Pendiente" as const) : money.compare(balance, 0) <= 0 ? ("Pagado" as const) : ("Parcial" as const);

/** Reglas de un pago nuevo: monto positivo y destino según el método. */
function validatePayment(payment: Pick<PurchasePayment, "amount" | "method" | "bankId" | "networkId">) {
  if (money.toCents(payment.amount) <= 0) throw new ConvexError("El monto del pago debe ser mayor a cero.");
  if ((payment.method === "Transferencia" || payment.method === "Cheque") && !payment.bankId) {
    throw new ConvexError("La transferencia o cheque requiere un banco destino.");
  }
}

/** Egreso en finanzas por un pago a proveedor. */
const purchaseLabel = (purchase: { number?: string; supplierName: string }) =>
  [purchase.number || "Sin número", purchase.supplierName].join(" · ");

const logPurchase = (ctx: MutationCtx, purchase: Pick<Doc<"purchases">, "_id" | "orgId" | "number" | "supplierName">, text: string, by?: Id<"users">) =>
  logActivity(ctx, { orgId: purchase.orgId, area: "compras", refId: String(purchase._id), label: purchaseLabel(purchase), text }, by);

async function recordPurchasePayment(ctx: MutationCtx, purchase: Doc<"purchases">, payment: PurchasePayment, by?: Id<"users">) {
  await logPurchase(ctx, purchase, `Pago de ${money.format(payment.amount)} (${payment.method})`, by);
  await recordMovement(ctx, {
    orgId: purchase.orgId,
    kind: "Egreso",
    flow: "Salida",
    method: payment.method,
    amount: payment.amount,
    description: `Pago a proveedor compra ${purchase.number ?? ""}`.trim(),
    source: "Compra",
    sourceModule: "compras",
    sourceId: String(purchase._id),
    paymentId: payment.id,
    reference: payment.reference,
    bankId: payment.method !== "Efectivo" ? payment.bankId : undefined,
    grossAmount: payment.method === "Tarjeta" ? payment.amount : undefined,
    confirmedAt: payment.date,
  });
}

/** Agrega un pago a la factura (valida que no supere el saldo), actualiza el estado de pago y registra el egreso. */
export async function applyPayment(ctx: MutationCtx, purchase: Doc<"purchases">, input: Omit<PurchasePayment, "id" | "amount"> & { amount: number }, by?: Id<"users">) {
  validatePayment(input);
  const payment: PurchasePayment = {
    ...input,
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    amount: money.round(input.amount),
  };
  const payments = [...(purchase.payments ?? []), payment];
  const totals = await getPurchaseTotals(ctx, purchase, purchase.items ?? [], payments);
  if (money.compare(totals.paid, totals.total) > 0) {
    throw new ConvexError(`Los pagos (${money.format(totals.paid)}) superan el total de la compra (${money.format(totals.total)}).`);
  }
  await ctx.db.patch(purchase._id, {
    payments,
    paymentStatus: paymentStatusFor(totals.paid, totals.balance),
    ...(purchase.installments?.length ? { dueDate: planDueDate(purchase.installments, totals.paid) } : {}),
    updatedAt: Date.now(),
  });
  await recordPurchasePayment(ctx, purchase, payment, by);
  return payment;
}

/** Egreso(s) confirmados de una compra (todos, o solo los de un pago). */
async function confirmedTransactions(ctx: Pick<MutationCtx, "db">, purchase: Doc<"purchases">, paymentId?: string) {
  const rows = await ctx.db
    .query("finance_transactions")
    .withIndex("by_org_and_sourceId_and_paymentId", (q) => {
      const ofDocument = q.eq("orgId", purchase.orgId).eq("sourceId", String(purchase._id));
      return paymentId ? ofDocument.eq("paymentId", paymentId) : ofDocument;
    })
    .collect();
  return rows.filter((row) => row.sourceModule === "compras" && row.status === "Confirmada" && isLiveTransaction(row));
}

export const addPayment = mutation({
  args: {
    id: v.id("purchases"),
    amount: v.number(),
    method: paymentMethod,
    bankId: v.optional(v.id("banks")),
    networkId: v.optional(v.id("payment_networks")),
    date: v.optional(v.number()),
    reference: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { doc: purchase } = await requireDocAccess(ctx, "purchases", args.id);
    if (!purchase) throw new ConvexError("Compra no encontrada");
    if (purchase.status === "Cancelada") throw new ConvexError("No se pueden registrar pagos en una compra cancelada.");
    return await applyPayment(ctx, purchase, {
      amount: args.amount,
      method: args.method,
      bankId: args.bankId,
      networkId: args.networkId,
      date: args.date ?? Date.now(),
      reference: args.reference?.trim() || undefined,
    });
  },
});

export const removePayment = mutation({
  args: { id: v.id("purchases"), paymentId: v.string() },
  handler: async (ctx, args) => {
    const { doc: purchase } = await requireDocAccess(ctx, "purchases", args.id);
    if (!purchase) throw new ConvexError("Compra no encontrada");
    const payments = purchase.payments ?? [];
    if (!payments.some((payment) => payment.id === args.paymentId)) throw new ConvexError("Pago no encontrado.");

    for (const tx of await confirmedTransactions(ctx, purchase, args.paymentId)) {
      await ctx.runMutation(internal.finances.reverseTransaction, { transactionId: tx._id });
    }
    const removed = payments.find((payment) => payment.id === args.paymentId)!;
    await logPurchase(ctx, purchase, `Se quitó el pago de ${money.format(removed.amount)} (${removed.method})`);
    const remaining = payments.filter((payment) => payment.id !== args.paymentId);
    const totals = await getPurchaseTotals(ctx, purchase, purchase.items ?? [], remaining);
    await ctx.db.patch(args.id, {
      payments: remaining,
      paymentStatus: paymentStatusFor(totals.paid, totals.balance),
      ...(purchase.installments?.length ? { dueDate: planDueDate(purchase.installments, totals.paid) } : {}),
      updatedAt: Date.now(),
    });
  },
});

/** Tipo de compra y plan de crédito. Contado borra el plan; crédito exige cuotas que sumen exactamente el total. */
export const setCreditPlan = mutation({
  args: {
    id: v.id("purchases"),
    terms: v.union(v.literal("Contado"), v.literal("Credito")),
    installments: v.optional(
      v.array(
        v.object({
          id: v.string(),
          dueDate: v.number(),
          amount: v.number(),
          method: paymentMethod,
          bankId: v.optional(v.id("banks")),
          networkId: v.optional(v.id("payment_networks")),
        }),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const { doc: purchase } = await requireDocAccess(ctx, "purchases", args.id);
    if (!purchase) throw new ConvexError("Compra no encontrada");
    if (purchase.status === "Cancelada") throw new ConvexError("No se puede cambiar una compra cancelada.");
    if (purchase.paymentStatus === "Pagado") throw new ConvexError("La compra ya está pagada por completo.");

    if (args.terms === "Contado") {
      await ctx.db.patch(args.id, { paymentTerms: "Contado", installments: undefined, dueDate: undefined, updatedAt: Date.now() });
      return;
    }

    const installments = (args.installments ?? []).map((installment) => ({ ...installment, amount: money.round(installment.amount) }));
    for (const installment of installments) {
      if (money.toCents(installment.amount) <= 0) throw new ConvexError("Cada cuota debe tener un monto mayor a cero.");
      if (!Number.isFinite(installment.dueDate)) throw new ConvexError("Cada cuota necesita una fecha.");
    }
    const totals = await getPurchaseTotals(ctx, purchase, purchase.items ?? [], purchase.payments ?? []);
    const issue = planIssue(installments, totals.total);
    if (issue) throw new ConvexError(issue);

    await ctx.db.patch(args.id, {
      paymentTerms: "Credito",
      installments,
      dueDate: planDueDate(installments, totals.paid),
      updatedAt: Date.now(),
    });
  },
});

/**
 * Abono a un proveedor: el monto se reparte entre sus facturas recibidas con saldo, de la que vence primero a la
 * que vence después (sin vencimiento al final, por fecha de emisión). Cada reparto es un pago normal de esa factura.
 */
export const payToSupplier = mutation({
  args: {
    orgId: v.id("organizations"),
    supplierId: v.id("clients"),
    amount: v.number(),
    method: paymentMethod,
    bankId: v.optional(v.id("banks")),
    networkId: v.optional(v.id("payment_networks")),
    reference: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    validatePayment(args);
    const open = await openInvoices(ctx, args.orgId, args.supplierId);
    const debt = money.sum(open.map((invoice) => invoice.balance));
    if (money.compare(args.amount, debt) > 0) {
      throw new ConvexError(`El abono (${money.format(args.amount)}) supera la deuda con el proveedor (${money.format(debt)}).`);
    }
    const date = Date.now();
    let remaining = money.round(args.amount);
    let applied = 0;
    for (const invoice of open) {
      if (money.isZero(remaining)) break;
      const share = money.compare(remaining, invoice.balance) < 0 ? remaining : invoice.balance;
      await applyPayment(ctx, invoice.purchase, {
        amount: share,
        method: args.method,
        bankId: args.bankId,
        networkId: args.networkId,
        date,
        reference: args.reference?.trim() || undefined,
      });
      remaining = money.sub(remaining, share);
      applied += 1;
    }
    return { invoices: applied, amount: money.round(args.amount) };
  },
});

/** Facturas recibidas con saldo de un proveedor, ordenadas por vencimiento (sin vencimiento al final). */
async function openInvoices(ctx: Pick<QueryCtx, "db">, orgId: Id<"organizations">, supplierId: Id<"clients">) {
  const purchases = await ctx.db
    .query("purchases")
    .withIndex("by_supplier", (q) => q.eq("supplierId", supplierId))
    .collect();
  const out = [];
  const taxes = await taxSettings(ctx, orgId);
  for (const purchase of purchases) {
    if (purchase.orgId !== orgId || purchase.status !== "Recibida" || purchase.paymentStatus === "Pagado") continue;
    const totals = await getPurchaseTotals(ctx, purchase, purchase.items ?? [], purchase.payments ?? [], taxes);
    if (money.compare(totals.balance, 0) <= 0) continue;
    out.push({ purchase, total: totals.total, paid: totals.paid, balance: totals.balance });
  }
  return out.sort(
    (a, b) =>
      (a.purchase.dueDate ?? Number.MAX_SAFE_INTEGER) - (b.purchase.dueDate ?? Number.MAX_SAFE_INTEGER) ||
      a.purchase.issueDate - b.purchase.issueDate,
  );
}

/** Cuentas por pagar: deuda de las facturas recibidas, agrupada por proveedor. */
export const debtBySupplier = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const now = Date.now();
    const soon = now + 7 * 24 * 60 * 60 * 1000;
    const purchases = await unpaidPurchases(ctx, args.orgId);

    const bySupplier = new Map<
      Id<"clients">,
      {
        supplierId: Id<"clients">;
        supplierName: string;
        balance: number;
        overdue: number;
        dueSoon: number;
        invoices: { _id: Id<"purchases">; number?: string; documentType?: string; issueDate: number; dueDate?: number; total: number; paid: number; balance: number }[];
      }
    >();
    const taxes = await taxSettings(ctx, args.orgId);
    for (const purchase of purchases) {
      if (purchase.status !== "Recibida" || purchase.paymentStatus === "Pagado") continue;
      const totals = await getPurchaseTotals(ctx, purchase, purchase.items ?? [], purchase.payments ?? [], taxes);
      if (money.compare(totals.balance, 0) <= 0) continue;
      const entry = bySupplier.get(purchase.supplierId) ?? {
        supplierId: purchase.supplierId,
        supplierName: purchase.supplierName,
        balance: 0,
        overdue: 0,
        dueSoon: 0,
        invoices: [],
      };
      entry.balance = money.add(entry.balance, totals.balance);
      if (purchase.installments?.length) {
        // Con plan de crédito cada cuota vence por su cuenta: solo lo vencido de cada una cuenta como vencido
        for (const installment of allocateInstallments(purchase.installments, totals.paid, now)) {
          if (money.compare(installment.balance, 0) <= 0) continue;
          if (isOverdue(installment.dueDate, now)) entry.overdue = money.add(entry.overdue, installment.balance);
          else if (installment.dueDate <= soon) entry.dueSoon = money.add(entry.dueSoon, installment.balance);
        }
      } else if (purchase.dueDate !== undefined && isOverdue(purchase.dueDate, now)) entry.overdue = money.add(entry.overdue, totals.balance);
      else if (purchase.dueDate !== undefined && purchase.dueDate <= soon) entry.dueSoon = money.add(entry.dueSoon, totals.balance);
      entry.invoices.push({
        _id: purchase._id,
        number: purchase.number,
        documentType: purchase.documentType,
        issueDate: purchase.issueDate,
        dueDate: purchase.dueDate,
        total: totals.total,
        paid: totals.paid,
        balance: totals.balance,
      });
      bySupplier.set(purchase.supplierId, entry);
    }

    const suppliers = [...bySupplier.values()].map((entry) => ({
      ...entry,
      invoices: entry.invoices.sort(
        (a, b) => (a.dueDate ?? Number.MAX_SAFE_INTEGER) - (b.dueDate ?? Number.MAX_SAFE_INTEGER) || a.issueDate - b.issueDate,
      ),
    }));
    // Primero a quien más se le debe vencido, luego por saldo
    suppliers.sort((a, b) => b.overdue - a.overdue || b.balance - a.balance);

    return {
      suppliers,
      totals: {
        balance: money.sum(suppliers.map((s) => s.balance)),
        overdue: money.sum(suppliers.map((s) => s.overdue)),
        dueSoon: money.sum(suppliers.map((s) => s.dueSoon)),
      },
    };
  },
});

const purchaseOrigin = (purchase: { _id: string; number?: string }, note?: string) => ({
  source: "compra" as const,
  sourceId: String(purchase._id),
  sourceLabel: purchaseMovementLabel(purchase),
  note,
});

/**
 * Deshace la entrada de stock de una compra recibida. Si parte de esas unidades ya se vendió o se usó en órdenes,
 * revertir dejaría el stock negativo: se rechaza en lugar de ocultar el descuadre (salvo que la organización permita stock negativo).
 */
const lotLabel = (purchase: { number?: string }) => (purchase.number ? `Compra ${purchase.number}` : "Compra");

async function revertReceipt(
  ctx: MutationCtx,
  purchase: { _id: string; number?: string; orgId: Id<"organizations">; items: { inventoryId?: Id<"inventory">; quantity: number }[] },
) {
  const lines = purchase.items.filter((item): item is typeof item & { inventoryId: Id<"inventory"> } => Boolean(item.inventoryId));
  await checkStock(ctx, purchase.orgId, [], lines);
  await removePurchaseLots(ctx, purchase._id as Id<"purchases">);
  for (const item of lines) {
    await moveStock(ctx, item.inventoryId, -item.quantity, purchaseOrigin(purchase, "Reversión de la recepción"));
    await trimLots(ctx, item.inventoryId);
  }
}

const receiveArgs = {
  id: v.id("purchases"),
  newProducts: v.optional(
    v.array(v.object({ lineId: v.string(), name: v.string(), salePrice: v.number(), categoryId: v.optional(v.id("categories")) })),
  ),
  newServices: v.optional(v.array(v.object({ lineId: v.string(), name: v.string(), salePrice: v.number() }))),
};

/** Carga la compra al almacén. La usan la app y el asistente (`by` es quien lo pide desde el asistente). */
export async function receivePurchase(ctx: MutationCtx, purchase: Doc<"purchases">, args: ObjectType<typeof receiveArgs>, by?: Id<"users">) {

  if (purchase.status === "Cancelada") {
    throw new ConvexError("No se puede cerrar una compra cancelada.");
  }

  if (purchase.status === "Recibida") {
    return purchase._id;
  }

  if ((purchase.items || []).length === 0) {
    throw new ConvexError("No puedes cerrar una compra sin ítems.");
  }

  if (purchase.paymentTerms === "Credito") {
    const totals = await getPurchaseTotals(ctx, purchase, purchase.items, purchase.payments ?? []);
    const issue = planIssue(purchase.installments, totals.total);
    if (issue) throw new ConvexError(`Plan de crédito incompleto: ${issue}`);
  }

  for (const item of purchase.items) {
    if (item.inventoryId && !(await ctx.db.get(item.inventoryId))) {
      throw new ConvexError(`El producto de «${item.description}» ya no existe. Cámbialo o quítalo en la compra antes de cargarla.`);
    }
  }

  const now = Date.now();

  const linked = await createLineProducts(ctx, purchase.orgId, purchase.supplierId, purchase.items, args.newProducts ?? [], inventorySearchText);
  const items = purchase.items.map((item) => (linked.has(item.id) ? { ...item, inventoryId: linked.get(item.id) } : item));

  for (const item of items) {
    if (!item.inventoryId) continue;
    const inventoryItem = await ctx.db.get(item.inventoryId);
    if (!inventoryItem) continue;
    const existingSupplierIds = inventoryItem.supplierIds ?? [];
    const supplierIds = existingSupplierIds.includes(purchase.supplierId)
      ? existingSupplierIds
      : [...existingSupplierIds, purchase.supplierId];
    await ctx.db.patch(item.inventoryId, { costPrice: item.unitCost, supplierIds, updatedAt: now });
    await linkSuppliers(ctx, { ...inventoryItem, supplierIds });
    await moveStock(ctx, item.inventoryId, item.quantity, purchaseOrigin(purchase));
    await openLot(ctx, {
      inventoryId: item.inventoryId,
      quantity: item.quantity,
      unitCost: item.unitCost,
      label: lotLabel(purchase),
      supplierId: purchase.supplierId,
      purchaseId: purchase._id,
      lineId: item.id,
    });
  }

  const services = await saveLineServices(ctx, purchase.orgId, items, args.newServices ?? []);

  await logPurchase(ctx, purchase, services ? `Compra cargada al almacén; ${services} en Servicios` : "Compra cargada al almacén", by);
  return await ctx.db.patch(purchase._id, {
    status: "Recibida",
    items,
    receivedAt: now,
    updatedAt: now,
  });
}

export const closePurchase = mutation({
  args: receiveArgs,
  handler: async (ctx, args) => {
    const { doc } = await requireDocAccess(ctx, "purchases", args.id);
    return receivePurchase(ctx, doc, args);
  },
});

/** Líneas sin producto que al cargar se sumarían a uno que ya existe, por código o nombre. */
export const loadMatches = query({
  args: { id: v.id("purchases") },
  handler: async (ctx, args) => {
    if (!(await ctx.db.get(args.id))) return {};
    const { doc: purchase } = await requireDocAccess(ctx, "purchases", args.id);
    const open = purchase.items.filter((item) => !item.inventoryId);
    if (purchase.status !== "Borrador" || open.length === 0) return {};
    const { find } = await productFinder(ctx, purchase.orgId);
    const out: Record<string, { name: string; quantity: number; salePrice: number; costPrice?: number; categoryId: Id<"categories">; code: string }> = {};
    for (const line of open) {
      const id = find(line.code, line.load?.name?.trim() || line.description);
      const product = id ? await ctx.db.get(id) : null;
      if (product) out[line.id] = { name: product.name, quantity: product.quantity, salePrice: product.salePrice, costPrice: product.costPrice, categoryId: product.categoryId, code: product.sku || product.code };
    }
    return out;
  },
});

/** Guarda lo completado en la pantalla de carga, para seguir después. No toca cantidades, costos ni stock. */
export const saveLoadPlan = mutation({
  args: {
    id: v.id("purchases"),
    lines: v.array(
      v.object({ lineId: v.string(), code: v.optional(v.string()), skip: v.optional(v.boolean()), service: v.optional(v.boolean()), name: v.optional(v.string()), salePrice: v.optional(v.number()), categoryId: v.optional(v.id("categories")) }),
    ),
    margin: v.number(),
  },
  handler: async (ctx, args) => {
    const { doc: purchase } = await requireDocAccess(ctx, "purchases", args.id);
    if (purchase.status !== "Borrador") return;
    const byLine = new Map(args.lines.map(({ lineId, ...saved }) => [lineId, saved]));
    await ctx.db.patch(args.id, {
      items: purchase.items.map((item) => {
        const saved = byLine.get(item.id);
        if (!saved) return item;
        const { code, ...load } = saved;
        // Sin `code` se conserva el que había; vacío lo borra
        return { ...item, load, code: code === undefined ? item.code : code.trim() || undefined };
      }),
      loadPlan: { margin: args.margin },
    });
  },
});

const itemsArgs = {
  id: v.id("purchases"),
  items: v.array(
    v.object({
      id: v.string(),
      inventoryId: v.optional(v.id("inventory")),
      code: v.optional(v.string()),
      description: v.string(),
      quantity: v.number(),
      unitCost: v.number(),
      total: v.number(),
      vat: v.optional(v.union(v.literal("iva"), v.literal("cero"))),
      load: v.optional(v.object({ skip: v.optional(v.boolean()), service: v.optional(v.boolean()), name: v.optional(v.string()), salePrice: v.optional(v.number()), categoryId: v.optional(v.id("categories")) })),
    })
  ),
};

/** Cambia las líneas; en una compra recibida, también el stock. La usan la app y el asistente (`by` es quien lo pide desde el asistente). */
export async function changePurchaseItems(ctx: MutationCtx, purchase: Doc<"purchases">, args: ObjectType<typeof itemsArgs>, by?: Id<"users">) {
  if (purchase.status === "Cancelada") {
    throw new ConvexError("No se pueden editar compras canceladas.");
  }

  const items = await normalizeItems(ctx, purchase.orgId, args.items, purchase.items);
  // Al cambiar los ítems cambia el total, y con él el estado de pago
  const { total, paid, balance } = await getPurchaseTotals(ctx, purchase, items, purchase.payments ?? []);
  if (money.compare(paid, total) > 0) {
    throw new ConvexError(`El nuevo total (${money.format(total)}) quedaría por debajo de lo ya pagado (${money.format(paid)}). Elimina un pago primero.`);
  }
  const paymentStatus = paymentStatusFor(paid, balance);

  // Una compra ya recibida movió inventario: el cambio de cantidades o costos debe reflejarse en el stock
  if (purchase.status === "Recibida") {
    const prevLines = (purchase.items ?? []).filter((item) => item.inventoryId);
    const nextLines = items.filter((item) => item.inventoryId);
    // Quitar unidades de una compra recibida puede dejar el stock negativo: se valida igual que al anularla
    await checkStock(ctx, purchase.orgId, nextLines, prevLines);
    const delta = new Map<Id<"inventory">, number>();
    for (const item of prevLines) delta.set(item.inventoryId!, (delta.get(item.inventoryId!) ?? 0) - item.quantity);
    for (const item of nextLines) delta.set(item.inventoryId!, (delta.get(item.inventoryId!) ?? 0) + item.quantity);
    for (const [inventoryId, change] of delta.entries()) {
      if (change !== 0) await moveStock(ctx, inventoryId, change, purchaseOrigin(purchase, "Ajuste de la compra"));
    }
    for (const item of nextLines) await ctx.db.patch(item.inventoryId!, { costPrice: item.unitCost, updatedAt: Date.now() });
    await syncPurchaseLots(ctx, { _id: purchase._id, supplierId: purchase.supplierId, label: lotLabel(purchase) }, nextLines);
  }

  // En la app se ve quién edita; lo del asistente queda además en la bitácora
  if (by) await logPurchase(ctx, purchase, "Líneas corregidas con Claude", by);
  return await ctx.db.patch(purchase._id, {
    items,
    paymentStatus,
    updatedAt: Date.now(),
  });
}

export const updateItems = mutation({
  args: itemsArgs,
  handler: async (ctx, args) => {
    const { doc } = await requireDocAccess(ctx, "purchases", args.id);
    return changePurchaseItems(ctx, doc, args);
  },
});

export const remove = mutation({
  args: {
    id: v.id("purchases"),
  },
  handler: async (ctx, args) => {
    const { doc: purchase } = await requireManagerDoc(ctx, "purchases", args.id, "Solo el propietario o un administrador puede eliminar compras.");
    if (!purchase) throw new ConvexError("Compra no encontrada");

    if (purchase.status !== "Borrador" || (purchase.payments ?? []).length > 0) {
      throw new ConvexError("Solo se elimina un borrador sin pagos. Anula la compra para que quede constancia.");
    }

    await logPurchase(ctx, purchase, "Borrador eliminado");
    await ctx.db.delete(args.id);
  },
});

export const cancel = mutation({
  args: { id: v.id("purchases") },
  handler: async (ctx, args) => {
    const { doc: purchase } = await requireDocAccess(ctx, "purchases", args.id);
    if (!purchase) throw new ConvexError("Compra no encontrada");

    if (purchase.status === "Cancelada") return args.id;

    if (purchase.status === "Recibida") await revertReceipt(ctx, purchase);

    // Los pagos se anulan con la compra: se revierten sus egresos y el registro queda sin saldo ni pagos
    for (const tx of await confirmedTransactions(ctx, purchase)) {
      await ctx.runMutation(internal.finances.reverseTransaction, { transactionId: tx._id });
    }

    const paid = money.sum((purchase.payments ?? []).map((payment) => payment.amount));
    await logPurchase(ctx, purchase, paid > 0 ? `Compra anulada: se revirtieron pagos por ${money.format(paid)}` : "Compra anulada");
    return await ctx.db.patch(args.id, {
      status: "Cancelada",
      payments: [],
      paymentStatus: "Pendiente",
      updatedAt: Date.now(),
    });
  },
});
