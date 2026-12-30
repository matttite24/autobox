import { logActivity } from "./lib/activity";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { isManager, requireDocAccess, requireManager, requireManagerDoc, requireOrgAccess } from "./access";
import { getAuthUserId } from "@convex-dev/auth/server";
import { loadAdvanceIntoDraft, recalcPayment } from "./payroll";
import { assertCashAvailable, assertCashCurrent, cashBalance, cashMovements, collectionTotals, sessionCollections, sessionMovements, unassignedSinceLastClosing } from "./lib/cash";
import { hasRole } from "./lib/roles";
import * as money from "./lib/money";
import { isLiveTransaction, REVERSAL_PREFIX } from "./lib/transactions";

type PaymentMethod = "Efectivo" | "Tarjeta" | "Transferencia" | "Cheque" | "Banco";

async function getOpenSessionId(ctx: MutationCtx, orgId: Id<"organizations">) {
  const session = await ctx.db
    .query("cash_sessions")
    .withIndex("by_org_and_status", (q) => q.eq("orgId", orgId).eq("status", "open"))
    .first();
  return session?._id ?? null;
}

async function adjustBankBalance(
  ctx: MutationCtx,
  bankId: Id<"banks">,
  delta: number,
) {
  const bank = await ctx.db.get(bankId);
  if (!bank) throw new ConvexError("La cuenta bancaria no existe.");
  await ctx.db.patch(bankId, {
    currentBalance: money.add(bank.currentBalance ?? bank.initialBalance ?? 0, delta),
    updatedAt: Date.now(),
  });
}

/** Fondo de apertura y retiro de cierre: los únicos movimientos de caja que llevan la sesión como origen. */
function isCashBookkeeping(tx: { source: string; sourceId?: string }) {
  return tx.source === "Caja diaria" && tx.sourceId !== undefined;
}

async function adjustPaymentNetworkBalance(
  ctx: MutationCtx,
  networkId: Id<"payment_networks">,
  delta: number,
) {
  const network = await ctx.db.get(networkId);
  if (!network) throw new ConvexError("La red de cobro no existe.");
  await ctx.db.patch(networkId, {
    currentBalance: money.add(network.currentBalance ?? 0, delta),
    updatedAt: Date.now(),
  });
}

export async function recordMovement(
  ctx: MutationCtx,
  args: {
    orgId: Id<"organizations">;
    kind: "Cobro" | "Egreso" | "Liquidación";
    flow: "Ingreso" | "Salida";
    method: PaymentMethod;
    amount: number;
    description: string;
    source: string;
    sourceModule: "ordenes" | "ventas" | "compras";
    sourceId: string;
    paymentId: string;
    workerId?: Id<"clients">;
    bankId?: Id<"banks">;
    paymentNetworkId?: Id<"payment_networks">;
    grossAmount?: number;
    commissionRate?: number;
    commissionAmount?: number;
    netAmount?: number;
    groupId?: string;
    reference?: string;
    confirmedAt: number;
  },
) {
  const session = await ctx.db
    .query("cash_sessions")
    .withIndex("by_org_and_status", (q) => q.eq("orgId", args.orgId).eq("status", "open"))
    .first();

  if (args.method === "Efectivo" && !session) {
    throw new ConvexError("No hay una caja diaria abierta para registrar movimientos en efectivo.");
  }

  if (args.method === "Efectivo") {
    if (!session) {
      throw new ConvexError("No hay caja diaria abierta para registrar cobros en efectivo.");
    }
  }

  if (args.bankId && (await ctx.db.get(args.bankId))?.orgId !== args.orgId) {
    throw new ConvexError("La cuenta bancaria no pertenece a este taller.");
  }
  // La red de cobro es para recibir: un pago con tarjeta a un proveedor no pasa por ella ni paga comisión
  const paymentNetworkId = args.flow === "Ingreso" ? args.paymentNetworkId : undefined;

  let grossAmount = args.grossAmount ?? args.amount;
  let commissionRate = args.commissionRate ?? 0;
  let commissionAmount = args.commissionAmount ?? 0;
  let netAmount = args.netAmount ?? args.amount;
  let storedAmount = args.amount;

  if (args.method === "Tarjeta" && args.flow === "Ingreso") {
    if (!paymentNetworkId) {
      throw new ConvexError("Debes seleccionar una red de cobro para registrar tarjeta.");
    }
    const network = await ctx.db.get(paymentNetworkId);
    if (!network || network.orgId !== args.orgId) {
      throw new ConvexError("La red de cobro no existe.");
    }
    commissionRate = network.commissionRate;
    grossAmount = args.grossAmount ?? args.amount;
    commissionAmount = args.commissionAmount ?? money.percent(grossAmount, commissionRate);
    netAmount = args.netAmount ?? money.sub(grossAmount, commissionAmount);
    storedAmount = netAmount;
  }

  const duplicate = await ctx.db
    .query("finance_transactions")
    .withIndex("by_org_and_sourceId_and_paymentId", (q) => q.eq("orgId", args.orgId).eq("sourceId", args.sourceId).eq("paymentId", args.paymentId))
    .collect()
    .then((rows) =>
      rows.find(
        (row) =>
          row.sourceModule === args.sourceModule &&
          row.status === "Confirmada" &&
          row.description === args.description &&
          row.amount === storedAmount &&
          row.confirmedAt === args.confirmedAt &&
          row.source === args.source &&
          isLiveTransaction(row),
      ),
    );

  if (duplicate) {
    return duplicate._id;
  }

  if (args.method === "Efectivo" && session) await assertCashCurrent(ctx, session._id);
  if (args.method === "Efectivo" && args.flow === "Salida" && session) {
    await assertCashAvailable(ctx, args.orgId, session._id, storedAmount);
  }

  const sessionId = session?._id ?? null;
  const now = Date.now();
  const txId = await ctx.db.insert("finance_transactions", {
    orgId: args.orgId,
    sessionId: sessionId ?? undefined,
    kind: args.kind,
    flow: args.flow,
    method: args.method === "Cheque" ? "Banco" : args.method,
    bankId: args.bankId,
    paymentNetworkId,
    paymentId: args.paymentId,
    grossAmount,
    commissionRate,
    commissionAmount,
    netAmount,
    groupId: args.groupId ?? args.paymentId,
    reference: args.reference?.trim() || undefined,
    amount: storedAmount,
    description: args.description,
    source: args.source,
    sourceModule: args.sourceModule,
    sourceId: args.sourceId,
    workerId: args.workerId,
    confirmedAt: args.confirmedAt,
    createdAt: now,
    updatedAt: now,
    status: "Confirmada",
  });

  if (args.bankId) {
    const delta = args.flow === "Ingreso" ? storedAmount : -storedAmount;
    await adjustBankBalance(ctx, args.bankId, delta);
  }

  if (paymentNetworkId && args.method === "Tarjeta") {
    await adjustPaymentNetworkBalance(ctx, paymentNetworkId, netAmount);
  }

  return txId;
}

async function recordPaymentNetworkLiquidation(
  ctx: MutationCtx,
  args: {
    orgId: Id<"organizations">;
    paymentNetworkId: Id<"payment_networks">;
    bankId: Id<"banks">;
    amount: number;
    description: string;
    confirmedAt: number;
    reference?: string;
  },
) {
  const network = await ctx.db.get(args.paymentNetworkId);
  if (!network || network.orgId !== args.orgId) {
    throw new ConvexError("La red de cobro no existe.");
  }
  if (network.status !== "Activo") {
    throw new ConvexError("La red de cobro está inactiva.");
  }

  const bank = await ctx.db.get(args.bankId);
  if (!bank || bank.orgId !== args.orgId) {
    throw new ConvexError("La cuenta bancaria no existe.");
  }
  if (bank.status === "Inactivo") throw new ConvexError("La cuenta bancaria está inactiva.");

  const netAmount = Number(args.amount || 0);
  if (netAmount <= 0) {
    throw new ConvexError("El monto a liquidar debe ser mayor a cero.");
  }

  const currentNetworkBalance = network.currentBalance ?? 0;
  if (netAmount > currentNetworkBalance) {
    throw new ConvexError("No hay saldo suficiente en la red para liquidar ese monto.");
  }

  const now = Date.now();
  const paymentId = `liquidacion-${String(args.paymentNetworkId)}-${now}`;
  const commissionAmount = 0;
  const grossAmount = netAmount;

  const sessionId = await getOpenSessionId(ctx, args.orgId);
  const txId = await ctx.db.insert("finance_transactions", {
    orgId: args.orgId,
    sessionId: sessionId ?? undefined,
    kind: "Liquidación",
    flow: "Ingreso",
    method: "Banco",
    bankId: args.bankId,
    paymentNetworkId: args.paymentNetworkId,
    paymentId,
    grossAmount,
    commissionRate: network.commissionRate,
    commissionAmount,
    netAmount,
    groupId: paymentId,
    amount: netAmount,
    description: args.description,
    reference: args.reference?.trim() || undefined,
    source: "Red de cobro",
    sourceModule: "manual",
    sourceId: String(args.paymentNetworkId),
    confirmedAt: args.confirmedAt,
    createdAt: now,
    updatedAt: now,
    status: "Confirmada",
  });

  await adjustPaymentNetworkBalance(ctx, args.paymentNetworkId, -netAmount);
  await adjustBankBalance(ctx, args.bankId, netAmount);

  return txId;
}

/**
 * Lo que la lista no trae y se pide al abrir un movimiento: a quién se cobró o pagó y el comprobante, que en los
 * movimientos antiguos solo está en el cobro o pago de su documento.
 */
export const movementDetail = query({
  args: { id: v.id("finance_transactions") },
  handler: async (ctx, args) => {
    if (!(await ctx.db.get(args.id))) return null;
    const { doc: tx } = await requireDocAccess(ctx, "finance_transactions", args.id);
    const payment = <T extends { id: string }>(list: T[] | undefined) => list?.find((item) => item.id === tx.paymentId);
    let party: { label: "Cliente" | "Proveedor"; name: string } | undefined;
    let reference = tx.reference;

    if (tx.sourceId && tx.sourceModule === "ordenes") {
      const id = ctx.db.normalizeId("work_orders", tx.sourceId);
      const order = id ? await ctx.db.get(id) : null;
      if (order?.orgId === tx.orgId) {
        const client = await ctx.db.get(order.clientId);
        if (client) party = { label: "Cliente", name: client.name };
        reference ??= payment(order.payments)?.reference;
      }
    } else if (tx.sourceId && tx.sourceModule === "ventas") {
      const id = ctx.db.normalizeId("sales", tx.sourceId);
      const sale = id ? await ctx.db.get(id) : null;
      if (sale?.orgId === tx.orgId) {
        party = { label: "Cliente", name: sale.clientName };
        reference ??= payment(sale.payments)?.reference;
      }
    } else if (tx.sourceId && tx.sourceModule === "compras") {
      const id = ctx.db.normalizeId("purchases", tx.sourceId);
      const purchase = id ? await ctx.db.get(id) : null;
      if (purchase?.orgId === tx.orgId) {
        party = { label: "Proveedor", name: purchase.supplierName };
        reference ??= payment(purchase.payments)?.reference;
      }
    }
    return { party, reference };
  },
});

// Interna: los cobros y pagos entran por su documento, nunca directo desde el navegador
export const recordAutomaticPayment = internalMutation({
  args: {
    orgId: v.id("organizations"),
    kind: v.union(v.literal("Cobro"), v.literal("Egreso")),
    flow: v.union(v.literal("Ingreso"), v.literal("Salida")),
    method: v.union(
      v.literal("Efectivo"),
      v.literal("Tarjeta"),
      v.literal("Transferencia"),
      v.literal("Cheque"),
    ),
    amount: v.number(),
    description: v.string(),
    source: v.string(),
    sourceModule: v.union(v.literal("ordenes"), v.literal("ventas"), v.literal("compras")),
    sourceId: v.string(),
    paymentId: v.string(),
    bankId: v.optional(v.id("banks")),
    paymentNetworkId: v.optional(v.id("payment_networks")),
    grossAmount: v.optional(v.number()),
    commissionRate: v.optional(v.number()),
    commissionAmount: v.optional(v.number()),
    netAmount: v.optional(v.number()),
    groupId: v.optional(v.string()),
    reference: v.optional(v.string()),
    confirmedAt: v.number(),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return await recordMovement(ctx, args);
  },
});

export const liquidatePaymentNetwork = mutation({
  args: {
    orgId: v.id("organizations"),
    paymentNetworkId: v.id("payment_networks"),
    bankId: v.id("banks"),
    amount: v.number(),
    description: v.string(),
    confirmedAt: v.number(),
    reference: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireManager(ctx, args.orgId, "Solo el propietario o un administrador puede liquidar una red de cobro.");
    await logActivity(ctx, { orgId: args.orgId, area: "caja", text: `Liquidación de red de cobro por ${money.format(args.amount)}` });
    return await recordPaymentNetworkLiquidation(ctx, args);
  },
});

export const getOpenCashSession = query({
  args: {
    orgId: v.id("organizations"),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const session = await ctx.db
      .query("cash_sessions")
      .withIndex("by_org_and_status", (q) => q.eq("orgId", args.orgId).eq("status", "open"))
      .first();
    return session
      ? {
          _id: session._id,
          openingAmount: session.openingAmount,
          openingDate: session.openingDate,
          openedBy: session.openedBy,
          openedAt: session.openedAt,
          status: session.status,
        }
      : null;
  },
});

/**
 * Deja sin efecto un movimiento y devuelve el saldo del banco o de la red.
 * - Lo normal: el movimiento pasa a "Anulada" (deja de sumar). No se crea contrapartida: restaría dos veces.
 * - Efectivo de una caja ya cerrada: ese cierre no se toca; la devolución sale de la caja actual como
 *   contrapartida, y ambos quedan enlazados.
 */
export const reverseTransaction = internalMutation({
  args: {
    transactionId: v.id("finance_transactions"),
  },
  handler: async (ctx, args) => {
    const { doc: tx } = await requireDocAccess(ctx, "finance_transactions", args.transactionId);
    if (!tx) throw new ConvexError("Movimiento no encontrado.");
    if (tx.status === "Anulada" || tx.reversedById || tx.reversalOfId) {
      throw new ConvexError("El movimiento ya fue anulado.");
    }
    const reconciliation = tx.reconciliationId ? await ctx.db.get(tx.reconciliationId) : null;
    if (reconciliation?.status === "Cerrada") {
      throw new ConvexError("El movimiento está en una conciliación cerrada. Reábrela antes de anularlo.");
    }

    const now = Date.now();
    const openSessionId = await getOpenSessionId(ctx, tx.orgId);
    const fromClosedSession = tx.method === "Efectivo" && tx.sessionId !== undefined && tx.sessionId !== openSessionId;
    let resultId = tx._id;

    // La devolución sale de la caja actual: sin una abierta, el dinero no quedaría en ningún arqueo
    if (fromClosedSession && !openSessionId) throw new ConvexError("Abre la caja para anular un pago en efectivo.");

    // Corregir la propia caja antes de cerrarla sí se puede; sacar o meter una devolución de otra, no
    if (fromClosedSession) await assertCashCurrent(ctx, openSessionId!);
    if (fromClosedSession && tx.flow === "Ingreso") await assertCashAvailable(ctx, tx.orgId, openSessionId!, tx.amount);

    if (fromClosedSession) {
      resultId = await ctx.db.insert("finance_transactions", {
        orgId: tx.orgId,
        sessionId: openSessionId ?? undefined,
        kind: tx.kind,
        flow: tx.flow === "Ingreso" ? "Salida" : "Ingreso",
        method: tx.method,
        paymentId: tx.paymentId,
        amount: tx.amount,
        grossAmount: tx.grossAmount,
        netAmount: tx.netAmount,
        description: `${REVERSAL_PREFIX}${tx.description}`,
        source: tx.source,
        sourceModule: tx.sourceModule,
        sourceId: tx.sourceId,
        workerId: tx.workerId,
        confirmedAt: now,
        createdAt: now,
        updatedAt: now,
        status: "Confirmada",
        reversalOfId: tx._id,
      });
      await ctx.db.patch(tx._id, { reversedById: resultId, updatedAt: now });
    } else {
      await ctx.db.patch(tx._id, { status: "Anulada", updatedAt: now });
    }

    if (tx.bankId) {
      const delta = tx.flow === "Ingreso" ? -tx.amount : tx.amount;
      await adjustBankBalance(ctx, tx.bankId, delta);
    }

    // Una liquidación anulada devuelve el dinero a la red de cobro
    if (tx.paymentNetworkId && tx.kind === "Liquidación") {
      await adjustPaymentNetworkBalance(ctx, tx.paymentNetworkId, tx.amount);
    }

    if (tx.paymentNetworkId && tx.method === "Tarjeta") {
      const networkDelta = tx.flow === "Ingreso" ? -(tx.netAmount ?? tx.amount) : (tx.netAmount ?? tx.amount);
      await adjustPaymentNetworkBalance(ctx, tx.paymentNetworkId, networkDelta);
    }

    return resultId;
  },
});

/**
 * Anular desde la pantalla de Finanzas: solo lo que se registró ahí. Los cobros y pagos de órdenes, ventas,
 * compras y nómina se anulan desde su documento, para que no quede como pagado sin dinero.
 */
export const annulMovement = mutation({
  args: { transactionId: v.id("finance_transactions") },
  handler: async (ctx, args): Promise<Id<"finance_transactions">> => {
    const { doc: tx } = await requireManagerDoc(ctx, "finance_transactions", args.transactionId, "Solo el propietario o un administrador puede anular movimientos.");
    if (tx.sourceModule && ["ordenes", "ventas", "compras"].includes(tx.sourceModule)) {
      throw new ConvexError(`Este movimiento viene de ${tx.sourceModule}: quita el pago desde ese documento.`);
    }
    if (tx.sourceModule === "nomina" && tx.sourceId) throw new ConvexError("Este pago se anula desde Nómina.");
    if ((tx.source === "Caja diaria" || tx.source === "Arqueo de caja") && tx.sourceId) {
      throw new ConvexError("La apertura, el arqueo y el cierre de caja no se anulan.");
    }
    // Un traspaso son dos movimientos: se anulan juntos o ninguno
    const legs = tx.groupId?.startsWith(TRANSFER_PREFIX)
      ? await ctx.db
          .query("finance_transactions")
          .withIndex("by_org_and_sourceId_and_paymentId", (q) => q.eq("orgId", tx.orgId).eq("sourceId", tx.groupId))
          .collect()
          .then((rows) => rows.filter((row) => isLiveTransaction(row)))
      : [tx];
    if (legs.some((leg) => leg.method === "Efectivo") && !(await getOpenSessionId(ctx, tx.orgId))) {
      throw new ConvexError("Abre la caja para anular un movimiento en efectivo.");
    }
    if (tx.kind === "Anticipo") {
      const advance = (await ctx.db.query("salary_advances").withIndex("by_org_and_status", (q) => q.eq("orgId", tx.orgId)).collect())
        .find((a) => a.financeTransactionId === tx._id);
      if (advance && advance.status !== "Pendiente" && advance.status !== "Anulado") {
        throw new ConvexError("El anticipo ya está en una nómina: quítalo de ahí primero.");
      }
      if (advance) {
        await ctx.db.patch(advance._id, { status: "Anulado", updatedAt: Date.now() });
        // Si estaba cargado en una nómina en borrador, deja de descontarse
        const links = await ctx.db.query("payroll_payment_advances").withIndex("by_advanceId", (q) => q.eq("advanceId", advance._id)).collect();
        for (const link of links) {
          await ctx.db.delete(link._id);
          await recalcPayment(ctx, link.paymentId);
        }
      }
    }
    await logActivity(ctx, {
      orgId: tx.orgId, area: tx.kind === "Anticipo" ? "nomina" : "caja", refId: String(tx._id),
      text: `Movimiento anulado: ${tx.description} (${money.format(tx.amount)})`,
    });
    for (const id of tx.cashSessionIds ?? []) await ctx.db.patch(id, { depositId: undefined });
    for (const leg of legs) {
      if (leg._id !== tx._id) await ctx.runMutation(internal.finances.reverseTransaction, { transactionId: leg._id });
    }
    return await ctx.runMutation(internal.finances.reverseTransaction, args);
  },
});

const TRANSFER_PREFIX = "traspaso-";

/** Mueve dinero entre dos cuentas propias. */
export const createTransfer = mutation({
  args: {
    orgId: v.id("organizations"),
    fromBankId: v.id("banks"),
    toBankId: v.id("banks"),
    amount: v.number(),
    description: v.optional(v.string()),
    reference: v.optional(v.string()),
    confirmedAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    if (!(args.amount > 0)) throw new ConvexError("El monto debe ser mayor a cero.");
    if (args.fromBankId === args.toBankId) throw new ConvexError("Elige dos cuentas distintas.");
    const amount = money.round(args.amount);
    const account = async (id: Id<"banks">) => {
      const bank = await ctx.db.get(id);
      if (!bank || bank.orgId !== args.orgId) throw new ConvexError("Cuenta bancaria no válida para este taller.");
      if (bank.status === "Inactivo") throw new ConvexError("La cuenta bancaria está inactiva.");
      return bank;
    };
    const from = await account(args.fromBankId);
    const to = await account(args.toBankId);

    const now = Date.now();
    const groupId = `${TRANSFER_PREFIX}${args.toBankId}-${now}`;
    const note = args.description?.trim();
    const description = `De ${from.name} a ${to.name}${note ? `: ${note}` : ""}`;
    const base = {
      orgId: args.orgId,
      sessionId: (await getOpenSessionId(ctx, args.orgId)) ?? undefined,
      kind: "Movimiento bancario" as const,
      method: "Banco" as const,
      amount,
      description,
      reference: args.reference?.trim() || undefined,
      source: "Entre cuentas",
      sourceModule: "manual" as const,
      sourceId: groupId,
      groupId,
      confirmedAt: args.confirmedAt ?? now,
      createdAt: now,
      updatedAt: now,
      status: "Confirmada" as const,
    };
    await ctx.db.insert("finance_transactions", { ...base, flow: "Salida", bankId: args.fromBankId });
    await ctx.db.insert("finance_transactions", { ...base, flow: "Ingreso", bankId: args.toBankId });
    await adjustBankBalance(ctx, args.fromBankId, -amount);
    await adjustBankBalance(ctx, args.toBankId, amount);
    await logActivity(ctx, { orgId: args.orgId, area: "caja", text: `${description} (${money.format(amount)})` });
    return groupId;
  },
});

function isTruthy(value: unknown): boolean {
  return value !== undefined && value !== null;
}

const BALANCE_WINDOW = 62 * 24 * 60 * 60 * 1000;

type Balances = { bankBalance?: number; totalBalance?: number; networkBalance?: number; cashBalance?: number };

/**
 * Saldo que quedó tras cada movimiento del periodo. Bancos y redes se reconstruyen hacia atrás desde su saldo
 * actual; la caja se acumula desde la apertura de cada sesión, aunque haya empezado antes del periodo.
 */
async function runningBalances(
  ctx: QueryCtx,
  args: { orgId: Id<"organizations">; to?: number; openCash?: boolean },
  inRange: Doc<"finance_transactions">[],
  banks: Doc<"banks">[],
  networks: Doc<"payment_networks">[],
) {
  // Para un periodo antiguo habría que leer todo lo posterior: ahí no se calculan saldos de banco
  const to = args.to;
  const tooOld = to !== undefined && Date.now() - to > BALANCE_WINDOW;
  if (tooOld) banks = [];
  if (tooOld) networks = [];
  const later = to && !tooOld
    ? await ctx.db.query("finance_transactions").withIndex("by_org_and_confirmedAt", (q) => q.eq("orgId", args.orgId).gt("confirmedAt", to)).collect()
    : [];
  const newestFirst = [...later, ...inRange]
    .filter((tx) => tx.status === "Confirmada")
    .sort((a, b) => b.confirmedAt - a.confirmedAt || b.createdAt - a.createdAt);

  const bank = new Map(banks.map((b) => [b._id, b.currentBalance ?? b.initialBalance ?? 0]));
  const network = new Map(networks.map((n) => [n._id, n.currentBalance ?? 0]));
  let total = money.sum([...bank.values()]);
  const result = new Map<Id<"finance_transactions">, Balances>();
  for (const tx of newestFirst) {
    const row: Balances = {};
    const sign = tx.flow === "Ingreso" ? 1 : -1;
    if (tx.bankId && bank.has(tx.bankId)) {
      const after = bank.get(tx.bankId)!;
      row.bankBalance = after;
      row.totalBalance = total;
      bank.set(tx.bankId, money.sub(after, sign * tx.amount));
      total = money.sub(total, sign * tx.amount);
    }
    if (tx.paymentNetworkId && network.has(tx.paymentNetworkId) && (tx.method === "Tarjeta" || tx.kind === "Liquidación")) {
      const after = network.get(tx.paymentNetworkId)!;
      row.networkBalance = after;
      const delta = tx.kind === "Liquidación" ? -tx.amount : sign * (tx.netAmount ?? tx.amount);
      network.set(tx.paymentNetworkId, money.sub(after, delta));
    }
    result.set(tx._id, row);
  }

  // La caja solo se ve con sus propias filas, que ya están leídas: se acumula desde la apertura
  if (args.openCash) {
    let balance = 0;
    const cash = inRange.filter((tx) => tx.status === "Confirmada" && tx.method === "Efectivo" && tx.sessionId).sort((a, b) => a.createdAt - b.createdAt);
    for (const tx of cash) {
      balance = money.add(balance, tx.flow === "Ingreso" ? tx.amount : -tx.amount);
      result.set(tx._id, { ...result.get(tx._id), cashBalance: balance });
    }
  }
  return result;
}

export const getDashboard = query({
  args: {
    orgId: v.id("organizations"),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
    // La pantalla de Caja: solo lo de la caja abierta, sin leer el resto del historial
    openCash: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const access = await requireOrgAccess(ctx, args.orgId);
    const manager = isManager(access);
    const session = await ctx.db
      .query("cash_sessions")
      .withIndex("by_org_and_status", (q) => q.eq("orgId", args.orgId).eq("status", "open"))
      .first();

    const periodRows = () =>
      ctx.db
        .query("finance_transactions")
        .withIndex("by_org_and_confirmedAt", (q) => {
          if (args.from && args.to) return q.eq("orgId", args.orgId).gte("confirmedAt", args.from).lte("confirmedAt", args.to);
          if (args.from) return q.eq("orgId", args.orgId).gte("confirmedAt", args.from);
          if (args.to) return q.eq("orgId", args.orgId).lte("confirmedAt", args.to);
          return q.eq("orgId", args.orgId);
        })
        .order("desc")
        .collect();
    const ownRows = session
      ? await ctx.db
          .query("finance_transactions")
          .withIndex("by_org_and_sessionId", (q) => q.eq("orgId", args.orgId).eq("sessionId", session._id))
          .collect()
      : [];
    const openCashRows = async () => (session ? [...ownRows, ...(await unassignedSinceLastClosing(ctx, session))] : []);

    const [manualTransactions, banks, paymentNetworks] = await Promise.all([
      args.openCash ? openCashRows() : periodRows(),
      ctx.db.query("banks").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).collect(),
      ctx.db.query("payment_networks").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).collect(),
    ]);

    // Saldo real de caja: todas las transacciones de la sesión activa, sin filtro de fecha
    let sessionClosing = 0;
    let sessionIn = 0;
    let sessionOut = 0;
    if (session) {
      const cash = ownRows.filter((tx) => tx.status === "Confirmada" && tx.method === "Efectivo");
      sessionClosing = cashBalance(cash);
      // Lo que entró y salió durante la sesión, sin contar el fondo inicial
      sessionIn = money.sum(cash.filter((tx) => tx.flow === "Ingreso" && !isCashBookkeeping(tx)).map((tx) => tx.amount));
      sessionOut = money.sum(cash.filter((tx) => tx.flow === "Salida" && !isCashBookkeeping(tx)).map((tx) => tx.amount));
    }

    // Con solo la caja no se pueden reconstruir los saldos de banco: no se calculan
    const saldos = await runningBalances(ctx, args, manualTransactions, args.openCash ? [] : banks, args.openCash ? [] : paymentNetworks);

    const bankNameById = new Map(banks.map((bank) => [String(bank._id), bank] as const));
    const paymentNetworkById = new Map(paymentNetworks.map((network) => [String(network._id), network] as const));

    const sourceTransactions = [
      ...manualTransactions
        .filter((tx) => tx.status === "Confirmada")
        .map((tx) => ({
          id: String(tx._id),
          kind: tx.kind,
          flow: tx.flow,
          method: tx.method,
          amount: tx.amount,
          // Un miembro ve que salió dinero para el personal (la caja debe cuadrar), no para quién
          description: !manager && (tx.sourceModule === "nomina" || tx.kind === "Anticipo" || tx.workerId) ? "Pago al personal" : tx.description,
          source: tx.source,
          sourceModule: tx.sourceModule ?? "manual",
          sourceId: !manager && tx.sourceModule === "nomina" ? undefined : tx.sourceId,
          // Fondo de apertura o retiro de cierre: mueve la caja, pero no es ingreso ni gasto del taller
          bookkeeping: isCashBookkeeping(tx),
          bankId: tx.bankId ? String(tx.bankId) : undefined,
          bankName: tx.bankId ? bankNameById.get(String(tx.bankId))?.name : undefined,
          bankAccountNumber: tx.bankId ? bankNameById.get(String(tx.bankId))?.accountNumber : undefined,
          paymentNetworkId: tx.paymentNetworkId ? String(tx.paymentNetworkId) : undefined,
          paymentNetworkName: tx.paymentNetworkId ? paymentNetworkById.get(String(tx.paymentNetworkId))?.name : undefined,
          grossAmount: tx.grossAmount,
          commissionRate: tx.commissionRate,
          commissionAmount: tx.commissionAmount,
          netAmount: tx.netAmount,
          confirmedAt: tx.confirmedAt,
          createdAt: tx.createdAt,
          updatedAt: tx.updatedAt,
          status: tx.status,
          reference: tx.reference,
          // Cómo quedó cada saldo justo después de este movimiento
          ...saldos.get(tx._id),
          // Devolución de una caja ya cerrada: el original y su contrapartida quedan sin botón de anular
          reversed: Boolean(tx.reversedById),
          reversal: Boolean(tx.reversalOfId) || tx.description.startsWith(REVERSAL_PREFIX),
          color: "",
        })),
    ].filter(isTruthy);

    const transactions = sourceTransactions
      .sort((a, b) => b.confirmedAt - a.confirmedAt)
      .map((tx) => ({
        ...tx,
        color:
          tx.method === "Efectivo"
            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            : tx.method === "Tarjeta"
              ? "bg-blue-500/10 text-blue-700 dark:text-blue-300"
              : tx.method === "Transferencia"
                ? "bg-violet-500/10 text-violet-700 dark:text-violet-300"
                : "bg-amber-500/10 text-amber-700 dark:text-amber-300",
      }));

    const totals = transactions.reduce(
      (acc, tx) => {
        if (tx.flow === "Ingreso" && !tx.bookkeeping) acc.ingresos = money.add(acc.ingresos, tx.amount);
        if (tx.flow === "Salida" && !tx.bookkeeping) acc.gastos = money.add(acc.gastos, tx.amount);
        if (tx.method === "Efectivo") acc.efectivo += tx.flow === "Ingreso" ? tx.amount : -tx.amount;
        if (tx.method === "Tarjeta") acc.tarjeta += tx.flow === "Ingreso" ? tx.amount : -tx.amount;
        if (tx.method === "Transferencia") acc.transferencia += tx.flow === "Ingreso" ? tx.amount : -tx.amount;
        if (tx.method === "Banco") acc.banco += tx.flow === "Ingreso" ? tx.amount : -tx.amount;
        return acc;
      },
      { efectivo: 0, tarjeta: 0, transferencia: 0, banco: 0, gastos: 0, ingresos: 0 },
    );

    const openingAmount = session?.openingAmount ?? 0;
    // closing usa el saldo real de la sesión (sin filtro de fecha) para que el widget
    // en inicio muestre el valor correcto aunque la caja haya abierto en un día anterior.
    const closing = session ? sessionClosing : 0;

    return {
      session: session
        ? {
            _id: session._id,
            openingAmount: session.openingAmount,
            openingDate: session.openingDate,
            openedBy: session.openedBy,
            openedAt: session.openedAt,
            status: session.status,
          }
        : null,
      transactions,
      totals: {
        ...totals,
        closing,
        openingAmount,
        sessionIn,
        sessionOut,
      },
    };
  },
});

/** Lo que muestra la tarjeta de Inicio: solo la caja abierta, sin bancos ni historial. */
export const cashSummary = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireOrgAccess(ctx, orgId);
    const session = await ctx.db
      .query("cash_sessions")
      .withIndex("by_org_and_status", (q) => q.eq("orgId", orgId).eq("status", "open"))
      .first();
    if (!session) return null;
    const cash = await sessionMovements(ctx, orgId, session._id);
    return {
      openingDate: session.openingDate,
      openedBy: session.openedBy,
      openedAt: session.openedAt,
      sessionIn: money.sum(cash.filter((tx) => tx.flow === "Ingreso" && !isCashBookkeeping(tx)).map((tx) => tx.amount)),
      closing: cashBalance(cash),
    };
  },
});

export async function insertCashSession(ctx: MutationCtx, args: { orgId: Id<"organizations">; openingAmount: number; openingDate: number; openedBy: string }, by?: Id<"users">) {
  const existing = await ctx.db
    .query("cash_sessions")
    .withIndex("by_org_and_status", (q) => q.eq("orgId", args.orgId).eq("status", "open"))
    .first();
  if (existing) throw new ConvexError("Ya existe una caja abierta.");
  if (!(args.openingAmount >= 0)) throw new ConvexError("El monto inicial no puede ser negativo.");
  const openingAmount = money.round(args.openingAmount);

  const now = Date.now();
  const sessionId = await ctx.db.insert("cash_sessions", {
    orgId: args.orgId,
    openingAmount,
    openingDate: args.openingDate,
    openedBy: args.openedBy,
    openedAt: now,
    status: "open",
  });

  if (openingAmount > 0) {
    await ctx.db.insert("finance_transactions", {
      orgId: args.orgId,
      sessionId,
      kind: "Ajuste",
      flow: "Ingreso",
      method: "Efectivo",
      amount: openingAmount,
      description: "Apertura de caja",
      source: "Caja diaria",
      sourceModule: "manual",
      sourceId: String(sessionId),
      confirmedAt: now,
      createdAt: now,
      updatedAt: now,
      status: "Confirmada",
    });
  }

  await logActivity(ctx, { orgId: args.orgId, area: "caja", refId: String(sessionId), text: `Caja abierta con ${money.format(openingAmount)}` }, by);
  return sessionId;
}

export const openCashSession = mutation({
  args: {
    orgId: v.id("organizations"),
    openingAmount: v.number(),
    openingDate: v.number(),
    openedBy: v.string(),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return insertCashSession(ctx, args);
  },
});

export async function finishCashSession(ctx: MutationCtx, args: { orgId: Id<"organizations">; countedAmount?: number; notes?: string }, by?: Id<"users">) {
  const session = await ctx.db
    .query("cash_sessions")
    .withIndex("by_org_and_status", (q) => q.eq("orgId", args.orgId).eq("status", "open"))
    .first();
  if (!session) throw new ConvexError("No hay una caja abierta.");

  const now = Date.now();
  if (args.countedAmount !== undefined && !(args.countedAmount >= 0)) throw new ConvexError("El efectivo contado no puede ser negativo.");
  const expectedAmount = cashBalance(await sessionMovements(ctx, args.orgId, session._id));
  const closingAmount = money.round(args.countedAmount ?? Math.max(expectedAmount, 0));
  const difference = args.countedAmount === undefined ? undefined : money.sub(closingAmount, expectedAmount);
  const userId = by ?? (await getAuthUserId(ctx));
  const closedBy = userId ? (await ctx.db.get(userId))?.name : undefined;

  // Faltante o sobrante: queda como movimiento, para que la caja cierre en cero y se vea en gastos o ingresos
  if (difference) {
    await ctx.db.insert("finance_transactions", {
      orgId: args.orgId,
      sessionId: session._id,
      kind: "Ajuste",
      flow: difference > 0 ? "Ingreso" : "Salida",
      method: "Efectivo",
      amount: Math.abs(difference),
      description: difference > 0 ? "Sobrante de caja" : "Faltante de caja",
      source: "Arqueo de caja",
      sourceModule: "manual",
      sourceId: String(session._id),
      confirmedAt: now,
      createdAt: now,
      updatedAt: now,
      status: "Confirmada",
    });
  }

  // Registrar retiro del saldo final como egreso de efectivo
  if (closingAmount > 0) {
    await ctx.db.insert("finance_transactions", {
      orgId: args.orgId,
      sessionId: session._id,
      kind: "Egreso",
      flow: "Salida",
      method: "Efectivo",
      amount: closingAmount,
      description: "Retiro de caja al cierre",
      source: "Caja diaria",
      sourceModule: "manual",
      sourceId: String(session._id),
      confirmedAt: now,
      createdAt: now,
      updatedAt: now,
      status: "Confirmada",
    });
  }

  // Antes de marcarla cerrada: la función busca el cierre anterior
  const { collections, orphanIds } = await sessionCollections(ctx, session);
  for (const id of orphanIds) await ctx.db.patch(id, { sessionId: session._id });

  // Las listas van aparte: así el listado de cierres no las lee
  await ctx.db.insert("cash_closing_details", {
    orgId: args.orgId,
    sessionId: session._id,
    movements: await cashMovements(ctx, args.orgId, session._id),
    collections,
  });
  await ctx.db.patch(session._id, {
    totals: collectionTotals(collections),
    closedAt: now,
    closingAmount,
    expectedAmount,
    difference,
    closedBy,
    closingNotes: args.notes?.trim() || undefined,
    status: "closed",
  });
  await logActivity(ctx, {
    orgId: args.orgId, area: "caja", refId: String(session._id),
    text: `Caja cerrada con ${money.format(closingAmount)}${difference ? ` (${difference > 0 ? "sobrante" : "faltante"} de ${money.format(Math.abs(difference))})` : ""}`,
  }, by);
  return session._id;
}

export const closeCashSession = mutation({
  args: {
    orgId: v.id("organizations"),
    // Se ignora: el saldo lo calcula el servidor. Sigue aceptándose para pantallas abiertas antes de publicar.
    closingAmount: v.optional(v.number()),
    // Efectivo contado al cerrar. Sin él (pantallas antiguas) se asume que cuadra.
    countedAmount: v.optional(v.number()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireManager(ctx, args.orgId, "Solo el propietario o un administrador puede cerrar la caja.");
    return finishCashSession(ctx, args);
  },
});

export const createTransaction = mutation({
  args: {
    orgId: v.id("organizations"),
    kind: v.union(
      v.literal("Cobro"),
      v.literal("Egreso"),
      v.literal("Anticipo"),
      v.literal("Liquidación"),
      v.literal("Movimiento bancario"),
      v.literal("Ajuste")
    ),
    flow: v.union(v.literal("Ingreso"), v.literal("Salida")),
    method: v.union(
      v.literal("Efectivo"),
      v.literal("Tarjeta"),
      v.literal("Transferencia"),
      v.literal("Banco")
    ),
    amount: v.number(),
    description: v.string(),
    source: v.string(),
    bankId: v.optional(v.id("banks")),
    workerId: v.optional(v.id("clients")),
    confirmedAt: v.optional(v.number()),
    reference: v.optional(v.string()),
    cashSessionIds: v.optional(v.array(v.id("cash_sessions"))),
  },
  handler: async (ctx, args) => {
    const access = await requireOrgAccess(ctx, args.orgId);
    if (!isManager(access) && (args.kind === "Anticipo" || args.kind === "Liquidación" || args.workerId)) {
      throw new ConvexError("Solo el propietario o un administrador puede registrar anticipos y liquidaciones.");
    }
    if (!(args.amount > 0)) throw new ConvexError("El monto debe ser mayor a cero.");
    if (!args.description.trim()) throw new ConvexError("Escribe una descripción.");
    if (args.kind === "Anticipo" && !args.workerId) {
      throw new ConvexError("Selecciona el trabajador del anticipo.");
    }
    if (args.kind === "Anticipo") {
      const worker = await ctx.db.get(args.workerId!);
      if (!worker || worker.orgId !== args.orgId || !hasRole(worker, "Trabajador") || worker.employmentStatus !== "Activo") {
        throw new ConvexError("Solo trabajadores activos pueden recibir anticipos.");
      }
    }
    const session = await ctx.db
      .query("cash_sessions")
      .withIndex("by_org_and_status", (q) => q.eq("orgId", args.orgId).eq("status", "open"))
      .first();
    if (args.method === "Efectivo" && !session) {
      throw new ConvexError("No hay una caja diaria abierta para registrar movimientos en efectivo.");
    }
    if ((args.method === "Banco" || args.method === "Transferencia") && !args.bankId) {
      throw new ConvexError("Selecciona una cuenta bancaria.");
    }
    const account = args.bankId ? await ctx.db.get(args.bankId) : null;
    if (args.bankId && account?.orgId !== args.orgId) {
      throw new ConvexError("Cuenta bancaria no válida para este taller.");
    }
    // Lo que se concilia de una cuenta cerrada (comisiones, intereses) sí se puede registrar
    if (account?.status === "Inactivo" && args.kind !== "Movimiento bancario") throw new ConvexError("La cuenta bancaria está inactiva.");
    const amount = money.round(args.amount);
    const cashSessionIds = [...new Set(args.cashSessionIds ?? [])];
    if (cashSessionIds.length) {
      if (!isManager(access)) throw new ConvexError("Solo el propietario o un administrador puede depositar cierres de caja.");
      if (args.method !== "Banco" || args.flow !== "Ingreso") throw new ConvexError("Las cajas solo se registran en un depósito bancario.");
      for (const id of cashSessionIds) {
        const closing = await ctx.db.get(id);
        if (!closing || closing.orgId !== args.orgId || closing.status !== "closed") throw new ConvexError("Caja no válida.");
        if (closing.depositId) throw new ConvexError("Una de las cajas ya fue depositada.");
      }
    }
    if (args.method === "Efectivo") await assertCashCurrent(ctx, session!._id);
    if (args.method === "Efectivo" && args.flow === "Salida") await assertCashAvailable(ctx, args.orgId, session!._id, amount);
    const bankId = args.method === "Efectivo" ? undefined : args.bankId;
    const now = Date.now();
    const txId = await ctx.db.insert("finance_transactions", {
      orgId: args.orgId,
      sessionId: session?._id,
      kind: args.kind,
      flow: args.flow,
      method: args.method,
      amount,
      description: args.description.trim(),
      source: args.source,
      sourceModule: args.kind === "Anticipo" ? "nomina" : "manual",
      sourceId: undefined,
      bankId,
      workerId: args.workerId,
      reference: args.reference?.trim() || undefined,
      cashSessionIds: cashSessionIds.length ? cashSessionIds : undefined,
      confirmedAt: args.confirmedAt ?? now,
      createdAt: now,
      updatedAt: now,
      status: "Confirmada",
    });

    for (const id of cashSessionIds) await ctx.db.patch(id, { depositId: txId });

    await logActivity(ctx, {
      orgId: args.orgId, area: args.kind === "Anticipo" ? "nomina" : "caja", refId: String(txId),
      text: `${args.kind} (${args.flow === "Ingreso" ? "entrada" : "salida"}) de ${money.format(amount)} en ${args.method.toLowerCase()}: ${args.description.trim()}`,
    });

    if (args.kind === "Anticipo" && args.workerId) {
      await ctx.db.insert("salary_advances", {
        orgId: args.orgId,
        workerId: args.workerId,
        financeTransactionId: txId,
        amount,
        status: "Pendiente",
        requestedAt: args.confirmedAt ?? now,
        createdAt: now,
        updatedAt: now,
      });
      await loadAdvanceIntoDraft(ctx, args.orgId, args.workerId);
    }

    if (bankId) {
      const delta = args.flow === "Ingreso" ? amount : -amount;
      await adjustBankBalance(ctx, bankId, delta);
    }

    return txId;
  },
});
