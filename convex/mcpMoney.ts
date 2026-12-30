/**
 * Lo del asistente que mueve dinero o vende: cobros, pagos a proveedores, ventas de mostrador y caja.
 * Comparte las reglas de la app. El dinero exige que el propietario lo active y, salvo abrir caja, dos pasos:
 * primero se revisa y solo con esa revisión se registra.
 */
import { ConvexError, v } from "convex/values";
import { internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { finishCashSession, insertCashSession } from "./finances";
import { applyPayment } from "./purchases";
import { addSalePayment, changeSaleItems, changeSaleStatus, getSaleTotals, insertSale } from "./sales";
import { addOrderPayment } from "./work_orders";
import { assertCashAvailable, cashBalance, sessionMovements } from "./lib/cash";
import { ecuadorDayStart } from "./lib/dates";
import { STATUS_NAMES } from "./lib/orderLog";
import { purchaseTotals } from "./lib/purchaseTax";
import { docLabel } from "./lib/stockMovement";
import { docTaxRate, docZeroTaxRate } from "./lib/taxes";
import { normalizeSearch } from "./lib/searchText";
import * as money from "./lib/money";
import { orderCode } from "./mcpRead";
import {
  activeBanks, assertMoneyOn, findOrder, openCash, orderBalance, own, pick, saveReview, takeReview, text, who, write, type Ctx,
} from "./mcpWrite";

const NOT_YET = "Todavía NO se ha registrado nada. Muestra esto a la persona y registra solo si lo confirma.";

const saleCode = (sale: { number?: number }) => docLabel("VTA", sale.number);

async function findSale(ctx: Ctx, orgId: Id<"organizations">, ref: string) {
  const number = /^VTA[\s-]*0*(\d{1,7})$/i.exec(ref.trim())?.[1];
  const sale = number
    ? await ctx.db.query("sales").withIndex("by_org_number", (q) => q.eq("orgId", orgId).eq("number", Number(number))).first()
    : null;
  if (!sale) throw new ConvexError(`La venta ${ref} no existe en este taller.`);
  return sale;
}

async function networks(ctx: Ctx, orgId: Id<"organizations">) {
  return (await ctx.db.query("payment_networks").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect()).filter((n) => n.status === "Activo");
}

// --- Venta de mostrador ---

export const createSale = internalMutation({
  args: {
    ...who,
    clientRef: v.optional(v.string()),
    lines: v.array(v.object({ productId: v.optional(v.string()), serviceId: v.optional(v.string()), description: v.optional(v.string()), quantity: v.number(), price: v.optional(v.number()) })),
    again: v.optional(v.boolean()),
  },
  handler: async (ctx, { userId, clientId, again, ...data }) =>
    write(ctx, { userId, clientId }, "crear_venta", data, true, async (session) => {
      const { orgId } = session;
      if (!data.lines.length || data.lines.length > 30) throw new ConvexError("Indica de 1 a 30 líneas.");
      const client = data.clientRef ? await own(ctx, "clients", data.clientRef, orgId, "El cliente") : null;
      // Todo o nada: si una línea falla (p. ej. sin stock), no queda ni la venta
      const id = await insertSale(ctx, { orgId, clientId: client?._id, clientName: client?.name ?? "Consumidor Final" }, session.userId);
      for (const line of data.lines) {
        if (line.productId && line.serviceId) throw new ConvexError("Una línea es un producto o un servicio, no ambos.");
        const product = line.productId ? await own(ctx, "inventory", line.productId, orgId, "El producto") : null;
        const service = line.serviceId ? await own(ctx, "services", line.serviceId, orgId, "El servicio") : null;
        const description = text(line.description) ?? (product ? (text(product.description) ?? product.name) : service?.name);
        if (!description) throw new ConvexError("Cada línea necesita un producto, un servicio o una descripción.");
        const unitPrice = line.price ?? product?.salePrice ?? service?.salePrice;
        if (unitPrice === undefined) throw new ConvexError(`Falta el precio sin IVA de «${description}».`);
        await changeSaleItems(
          ctx,
          (await ctx.db.get(id))!,
          {
            change: {
              op: "add",
              merge: Boolean(product || service),
              item: { id: crypto.randomUUID(), type: product ? "part" : service ? "service" : "labor", description, quantity: line.quantity, unitPrice, inventoryId: product?._id },
            },
          },
          session.userId,
        );
      }
      const sale = (await ctx.db.get(id))!;
      const { subtotal, total } = await getSaleTotals(ctx, sale, sale.items ?? [], []);
      return {
        hecho: true,
        id,
        orden: saleCode(sale),
        cliente: sale.clientName,
        lineas: (sale.items ?? []).map((i) => ({ descripcion: i.description, cantidad: i.quantity, precioSinIva: i.unitPrice })),
        sinIva: subtotal,
        total,
        aviso: "Venta pendiente de cobro: los repuestos ya salieron del almacén. Cóbrala con revisar_cobro.",
      };
    }, again),
});

// --- Cobros de órdenes y ventas ---

type Method = "Efectivo" | "Tarjeta" | "Transferencia";
type Collection = {
  orgId: Id<"organizations">;
  sale: boolean;
  docId: string;
  amount: number;
  method: Method;
  bankId?: Id<"banks">;
  networkId?: Id<"payment_networks">;
  reference?: string;
  balance: number;
};

/** La orden (ORD-0012) o la venta (VTA-0003) que se cobra, con su saldo. */
async function collectable(ctx: Ctx, orgId: Id<"organizations">, ref: string) {
  if (/^VTA/i.test(ref.trim())) {
    const sale = await findSale(ctx, orgId, ref);
    if (sale.status === "Cancelada") throw new ConvexError(`${saleCode(sale)} está anulada: no admite cobros.`);
    const { total, balance } = await getSaleTotals(ctx, sale, sale.items ?? [], sale.payments ?? []);
    return { sale, order: null, code: saleCode(sale), total, saldo: balance, client: sale.clientName, estado: sale.status as string };
  }
  const order = await findOrder(ctx, orgId, ref);
  const code = orderCode(order);
  if (order.kind === "cotizacion") throw new ConvexError(`${code} es una cotización: conviértela en orden antes de cobrar.`);
  if (order.status === "Cancelada") throw new ConvexError(`${code} está anulada: no admite cobros.`);
  const { total, saldo } = await orderBalance(ctx, orgId, order);
  return { sale: null, order, code, total, saldo, client: (await ctx.db.get(order.clientId))?.name, estado: STATUS_NAMES[order.status] };
}

export const reviewCollection = internalMutation({
  args: {
    ...who,
    document: v.string(),
    amount: v.optional(v.number()),
    method: v.union(v.literal("Efectivo"), v.literal("Tarjeta"), v.literal("Transferencia")),
    account: v.optional(v.string()),
    network: v.optional(v.string()),
    reference: v.optional(v.string()),
  },
  handler: async (ctx, { userId, clientId, ...data }) =>
    write(ctx, { userId, clientId }, "revisar_cobro", {}, false, async ({ orgId }) => {
      await assertMoneyOn(ctx, orgId);
      const doc = await collectable(ctx, orgId, data.document);
      if (money.compare(doc.saldo, 0) <= 0) return { hecho: false, motivo: `${doc.code} no tiene saldo pendiente.` };
      const amount = money.round(data.amount ?? doc.saldo);
      if (!(amount > 0)) throw new ConvexError("El monto debe ser mayor a cero.");
      if (money.compare(amount, doc.saldo) > 0) throw new ConvexError(`El cobro (${money.format(amount)}) supera el saldo de ${doc.code} (${money.format(doc.saldo)}).`);

      const review: Collection = { orgId, sale: Boolean(doc.sale), docId: String((doc.sale ?? doc.order)!._id), amount, method: data.method, balance: doc.saldo };
      let destino = "Caja del día";
      if (data.method === "Efectivo") {
        await openCash(ctx, orgId);
      } else {
        review.reference = text(data.reference);
        if (!review.reference) return { hecho: false, motivo: "Pide el número de comprobante y repite." };
        if (data.method === "Transferencia") {
          const banks = await activeBanks(ctx, orgId);
          const bank = pick(banks, data.account);
          if (!bank) return { hecho: false, motivo: "Pregunta a qué cuenta llegó y repite con «cuenta».", cuentas: banks.map((b) => b.name) };
          review.bankId = bank._id;
          destino = bank.name;
        } else {
          const active = await networks(ctx, orgId);
          const network = pick(active, data.network);
          if (!network) return { hecho: false, motivo: "Pregunta con qué red de tarjeta se cobró y repite con «red».", redes: active.map((n) => n.name) };
          review.networkId = network._id;
          destino = `${network.name} (comisión ${network.commissionRate}%, neto ${money.format(money.sub(amount, money.percent(amount, network.commissionRate)))})`;
        }
      }
      const after = money.sub(doc.saldo, amount);
      return {
        hecho: true,
        aviso: NOT_YET,
        revision: await saveReview(ctx, { userId, clientId }, "cobro", review),
        documento: doc.code,
        cliente: doc.client,
        estado: doc.estado,
        total: doc.total,
        saldo: doc.saldo,
        cobro: amount,
        saldoDespues: after,
        alRegistrar: doc.sale && doc.sale.status === "Pendiente" && money.isZero(after) ? "La venta quedará completada." : undefined,
        metodo: data.method,
        destino,
        comprobante: review.reference,
      };
    }),
});

export const collect = internalMutation({
  args: { ...who, review: v.string() },
  handler: async (ctx, { userId, clientId, review }) =>
    write(ctx, { userId, clientId }, "registrar_cobro", {}, false, async ({ orgId }) => {
      await assertMoneyOn(ctx, orgId);
      const saved = await takeReview<Collection>(ctx, { userId, clientId }, "cobro", review, orgId);
      const sale = saved.sale ? await own(ctx, "sales", saved.docId, orgId, "La venta") : null;
      const order = saved.sale ? null : await own(ctx, "work_orders", saved.docId, orgId, "La orden");
      const balance = sale
        ? (await getSaleTotals(ctx, sale, sale.items ?? [], sale.payments ?? [])).balance
        : (await orderBalance(ctx, orgId, order!)).saldo;
      if (money.compare(balance, saved.balance) !== 0) return { hecho: false, motivo: "El saldo cambió desde la revisión. Vuelve a usar revisar_cobro." };
      if (saved.method === "Efectivo") await openCash(ctx, orgId);
      const payment = { id: saved.code, amount: saved.amount, method: saved.method, bankId: saved.bankId, networkId: saved.networkId, reference: saved.reference, date: Date.now() };
      if (sale) await addSalePayment(ctx, sale, payment, userId);
      else await addOrderPayment(ctx, order!, payment, userId);
      const saldo = money.sub(balance, saved.amount);
      // Una venta de mostrador pagada queda cerrada, como al venderla en la app
      const completes = sale?.status === "Pendiente" && money.isZero(saldo);
      if (completes) await changeSaleStatus(ctx, (await ctx.db.get(sale._id))!, { status: "Completada" }, userId);
      return {
        hecho: true,
        id: saved.docId,
        orden: sale ? saleCode(sale) : orderCode(order!),
        cobrado: saved.amount,
        saldo,
        venta: completes ? "Completada" : undefined,
      };
    }),
});

// --- Pagos a proveedores ---

type SupplierPayment = {
  orgId: Id<"organizations">;
  purchaseId: Id<"purchases">;
  amount: number;
  method: "Efectivo" | "Transferencia" | "Cheque";
  bankId?: Id<"banks">;
  reference?: string;
  balance: number;
};

async function purchaseBalance(ctx: Ctx, purchase: { orgId: Id<"organizations">; items: { total: number; vat?: "iva" | "cero" }[]; payments?: { amount: number }[]; taxRate?: number; zeroTaxRate?: number }) {
  const settings = await ctx.db.query("organization_settings").withIndex("by_org", (q) => q.eq("orgId", purchase.orgId)).first();
  const { total } = purchaseTotals(purchase.items, docTaxRate(purchase, settings), docZeroTaxRate(purchase, settings));
  return { total, saldo: money.sub(total, money.sum((purchase.payments ?? []).map((p) => p.amount))) };
}

export const reviewSupplierPayment = internalMutation({
  args: {
    ...who,
    purchase: v.string(),
    amount: v.optional(v.number()),
    method: v.union(v.literal("Efectivo"), v.literal("Transferencia"), v.literal("Cheque")),
    account: v.optional(v.string()),
    reference: v.optional(v.string()),
  },
  handler: async (ctx, { userId, clientId, ...data }) =>
    write(ctx, { userId, clientId }, "revisar_pago", {}, false, async ({ orgId }) => {
      await assertMoneyOn(ctx, orgId);
      // Por id o por número de factura
      const byId = ctx.db.normalizeId("purchases", data.purchase);
      let purchase = byId ? await ctx.db.get(byId) : null;
      if (!purchase) {
        const wanted = normalizeSearch(data.purchase);
        const matches = (await ctx.db.query("purchases").withIndex("by_org_and_issueDate", (q) => q.eq("orgId", orgId)).order("desc").take(3000))
          .filter((p) => p.status !== "Cancelada" && p.number && normalizeSearch(p.number) === wanted);
        if (matches.length > 1) {
          return { hecho: false, motivo: "Hay varias compras con ese número. Pregunta cuál y repite con su id.", compras: matches.map((p) => ({ id: p._id, proveedor: p.supplierName, numero: p.number })) };
        }
        purchase = matches[0] ?? null;
      }
      if (!purchase || purchase.orgId !== orgId) throw new ConvexError("La compra no existe en este taller. Búscala con ver_compras.");
      if (purchase.status === "Cancelada") throw new ConvexError("La compra está anulada: no admite pagos.");
      const label = [purchase.number || "Sin número", purchase.supplierName].join(" · ");
      const { total, saldo } = await purchaseBalance(ctx, purchase);
      if (money.compare(saldo, 0) <= 0) return { hecho: false, motivo: `${label} no tiene saldo pendiente.` };
      const amount = money.round(data.amount ?? saldo);
      if (!(amount > 0)) throw new ConvexError("El monto debe ser mayor a cero.");
      if (money.compare(amount, saldo) > 0) throw new ConvexError(`El pago (${money.format(amount)}) supera el saldo de la compra (${money.format(saldo)}).`);

      const review: SupplierPayment = { orgId, purchaseId: purchase._id, amount, method: data.method, reference: text(data.reference), balance: saldo };
      let origen = "Caja del día";
      if (data.method === "Efectivo") {
        const session = await openCash(ctx, orgId);
        await assertCashAvailable(ctx, orgId, session._id, amount);
      } else {
        const banks = await activeBanks(ctx, orgId);
        const bank = pick(banks, data.account);
        if (!bank) return { hecho: false, motivo: "Pregunta de qué cuenta sale y repite con «cuenta».", cuentas: banks.map((b) => b.name) };
        if (!review.reference) return { hecho: false, motivo: "Pide el número de comprobante o de cheque y repite." };
        review.bankId = bank._id;
        origen = bank.name;
      }
      return {
        hecho: true,
        aviso: NOT_YET,
        revision: await saveReview(ctx, { userId, clientId }, "pago", review),
        compra: label,
        total,
        saldo,
        pago: amount,
        saldoDespues: money.sub(saldo, amount),
        metodo: data.method,
        saleDe: origen,
        comprobante: review.reference,
        nota: purchase.status === "Borrador" ? "La compra aún no está cargada al almacén." : undefined,
      };
    }),
});

export const paySupplier = internalMutation({
  args: { ...who, review: v.string() },
  handler: async (ctx, { userId, clientId, review }) =>
    write(ctx, { userId, clientId }, "registrar_pago", {}, false, async ({ orgId }) => {
      await assertMoneyOn(ctx, orgId);
      const saved = await takeReview<SupplierPayment>(ctx, { userId, clientId }, "pago", review, orgId);
      const purchase = await own(ctx, "purchases", saved.purchaseId, orgId, "La compra");
      if (purchase.status === "Cancelada") throw new ConvexError("La compra está anulada: no admite pagos.");
      const { saldo } = await purchaseBalance(ctx, purchase);
      if (money.compare(saldo, saved.balance) !== 0) return { hecho: false, motivo: "El saldo cambió desde la revisión. Vuelve a usar revisar_pago." };
      if (saved.method === "Efectivo") await openCash(ctx, orgId);
      await applyPayment(ctx, purchase, { amount: saved.amount, method: saved.method, bankId: saved.bankId, reference: saved.reference, date: Date.now() }, userId);
      return { hecho: true, id: purchase._id, orden: purchase.number ?? undefined, nombre: purchase.supplierName, pagado: saved.amount, saldo: money.sub(saldo, saved.amount) };
    }),
});

// --- Caja ---

const openSession = (ctx: Ctx, orgId: Id<"organizations">) =>
  ctx.db.query("cash_sessions").withIndex("by_org_and_status", (q) => q.eq("orgId", orgId).eq("status", "open")).first();

export const openRegister = internalMutation({
  args: { ...who, amount: v.number() },
  handler: async (ctx, { userId, clientId, amount }) =>
    write(ctx, { userId, clientId }, "abrir_caja", {}, false, async ({ orgId }) => {
      await assertMoneyOn(ctx, orgId);
      if (await openSession(ctx, orgId)) return { hecho: false, motivo: "Ya hay una caja abierta." };
      const user = await ctx.db.get(userId);
      const openingAmount = money.round(amount);
      const id = await insertCashSession(ctx, { orgId, openingAmount, openingDate: ecuadorDayStart(Date.now()), openedBy: user?.name ?? "Propietario" }, userId);
      return { hecho: true, id, montoInicial: openingAmount };
    }),
});

type Closing = { orgId: Id<"organizations">; sessionId: Id<"cash_sessions">; expected: number; counted: number; notes?: string };

export const reviewClosing = internalMutation({
  args: { ...who, counted: v.number(), notes: v.optional(v.string()) },
  handler: async (ctx, { userId, clientId, counted, notes }) =>
    write(ctx, { userId, clientId }, "revisar_cierre", {}, false, async ({ orgId }) => {
      await assertMoneyOn(ctx, orgId);
      const session = await openSession(ctx, orgId);
      if (!session) return { hecho: false, motivo: "No hay una caja abierta." };
      if (!(counted >= 0)) throw new ConvexError("El efectivo contado no puede ser negativo.");
      const expected = cashBalance(await sessionMovements(ctx, orgId, session._id));
      const contado = money.round(counted);
      const difference = money.sub(contado, expected);
      const review: Closing = { orgId, sessionId: session._id, expected, counted: contado, notes: text(notes) };
      return {
        hecho: true,
        aviso: "Todavía NO se ha cerrado. Muestra esto a la persona y cierra solo si lo confirma: un cierre no se deshace.",
        revision: await saveReview(ctx, { userId, clientId }, "cierre", review),
        abiertaPor: session.openedBy,
        montoInicial: session.openingAmount,
        esperado: expected,
        contado,
        diferencia: money.isZero(difference) ? "Cuadra" : `${difference > 0 ? "Sobrante" : "Faltante"} de ${money.format(Math.abs(difference))}`,
      };
    }),
});

export const closeRegister = internalMutation({
  args: { ...who, review: v.string() },
  handler: async (ctx, { userId, clientId, review }) =>
    write(ctx, { userId, clientId }, "cerrar_caja", {}, false, async ({ orgId }) => {
      await assertMoneyOn(ctx, orgId);
      const saved = await takeReview<Closing>(ctx, { userId, clientId }, "cierre", review, orgId);
      const session = await openSession(ctx, orgId);
      if (!session || session._id !== saved.sessionId) return { hecho: false, motivo: "Esa caja ya no está abierta." };
      const expected = cashBalance(await sessionMovements(ctx, orgId, session._id));
      if (money.compare(expected, saved.expected) !== 0) return { hecho: false, motivo: "Hubo movimientos desde la revisión. Vuelve a usar revisar_cierre." };
      const id = await finishCashSession(ctx, { orgId, countedAmount: saved.counted, notes: saved.notes }, userId);
      return { hecho: true, id, contado: saved.counted, esperado: saved.expected };
    }),
});
