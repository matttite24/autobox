import { indexPerson } from "./lib/peopleIndex";
import { logActivity } from "./lib/activity";
import { convertAppointment } from "./appointments";
import { applyItemChange, itemChange, type Line } from "./lib/items";
import { checkedPayment, isResend, paymentValidator, type Payment } from "./lib/payments";
import { recordMovement } from "./finances";
import { docTaxRate, taxStamp, generalTaxStamp } from "./lib/taxes";
import { getAuthUserId } from "@convex-dev/auth/server";
import { creditDay } from "./lib/credit";
import { ecuadorDayStart } from "./lib/dates";
import { v, ConvexError, type ObjectType } from "convex/values";
import { listSymptoms, remapMarks } from "./lib/symptoms";
import { searchMatcher } from "./lib/searchText";
import { itemChanges, logOrder, reasonChanges, STATUS_NAMES, type LogEntry } from "./lib/orderLog";
import { mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { requireOrgAccess, requireDocAccess, requireManagerDoc, isManager } from "./access";
import { publicPerson } from "./lib/people";
import * as money from "./lib/money";
import { isLiveTransaction } from "./lib/transactions";
import { MAX_ORDERS_PER_STATUS } from "./lib/limits";
import { applyStockDelta, checkStock, type StockItem } from "./lib/stock";
import { docLabel } from "./lib/stockMovement";

const orderOrigin = (order: { _id: string; number?: number }) => ({ source: "orden" as const, sourceId: String(order._id), sourceLabel: docLabel("ORD", order.number) });
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx, MutationCtx } from "./_generated/server";


// Estados en los que el stock YA fue descontado
const ACTIVE_STATUSES = new Set(["En Progreso", "Listo", "Entregado", "Completada"]);

function isStockActive(status: string) {
  return ACTIVE_STATUSES.has(status);
}

async function assertOrgRefs(
  ctx: QueryCtx | MutationCtx,
  orgId: Id<"organizations">,
  refs: { clientId?: Id<"clients">; vehicleId?: Id<"vehicles"> }
) {
  if (refs.clientId) {
    const client = await ctx.db.get(refs.clientId);
    if (!client || client.orgId !== orgId) throw new ConvexError("Cliente no válido para este taller.");
  }
  if (refs.vehicleId) {
    const vehicle = await ctx.db.get(refs.vehicleId);
    if (!vehicle || vehicle.orgId !== orgId) throw new ConvexError("Vehículo no válido para este taller.");
  }
}

/** Un vehículo sin propietario queda a nombre del cliente de la orden. */
async function claimVehicle(ctx: MutationCtx, vehicleId: Id<"vehicles"> | undefined, clientId: Id<"clients">) {
  const vehicle = vehicleId ? await ctx.db.get(vehicleId) : null;
  if (!vehicle || vehicle.clientId) return;
  await ctx.db.patch(vehicle._id, { clientId, pendingOwner: undefined });
  await indexPerson(ctx, clientId);
}

/** Factura emitida o en camino: la orden ya no cambia de ítems ni de cliente. */
const invoiced = (order: Pick<Doc<"work_orders">, "facturacionStatus">) =>
  order.facturacionStatus === "enviada" || order.facturacionStatus === "enviando";

/** Subtotal, IVA, total, pagado y saldo de una orden. El IVA sale de la configuración de la organización. */
async function getOrderTotals(
  ctx: Pick<QueryCtx, "db">,
  order: Pick<Doc<"work_orders">, "orgId" | "taxRate">,
  items: { total: number }[],
  payments: { amount: number }[],
) {
  const settings = await ctx.db
    .query("organization_settings")
    .withIndex("by_org", (q) => q.eq("orgId", order.orgId))
    .first();
  const { subtotal, tax, total } = money.withTax(money.sum(items.map((item) => item.total)), docTaxRate(order, settings));
  const paid = money.sum(payments.map((payment) => payment.amount));
  return { subtotal, tax, total, paid, balance: money.sub(total, paid) };
}

/** Marca un crédito como pagado al quedar sin saldo, y lo reabre si el saldo vuelve. */
async function syncCredit(ctx: MutationCtx, order: Doc<"work_orders">, items: { total: number }[], payments: { amount: number }[]) {
  if (!order.credit) return;
  const { balance } = await getOrderTotals(ctx, order, items, payments);
  const paidAt = money.compare(balance, 0) > 0 ? undefined : (order.credit.paidAt ?? Date.now());
  if (paidAt !== order.credit.paidAt) await ctx.db.patch(order._id, { credit: { ...order.credit, paidAt } });
}

type VehicleUpdate = {
  mileage?: number;
  nextMileage?: number;
};

/**
 * Añade cliente, vehículo y técnico a cada orden. Los datos repetidos (el mismo cliente en varias órdenes)
 * se leen una sola vez por consulta.
 */
async function withDetails(ctx: QueryCtx, orders: Doc<"work_orders">[], manager: boolean) {
  const clients = new Map<Id<"clients">, Promise<Doc<"clients"> | null>>();
  const vehicles = new Map<Id<"vehicles">, Promise<Doc<"vehicles"> | null>>();
  const cached = <K, V>(cache: Map<K, Promise<V>>, key: K, load: () => Promise<V>) => {
    if (!cache.has(key)) cache.set(key, load());
    return cache.get(key)!;
  };

  return await Promise.all(
    orders.map(async (order) => {
      const [client, vehicle, worker] = await Promise.all([
        cached(clients, order.clientId, () => ctx.db.get(order.clientId)),
        order.vehicleId ? cached(vehicles, order.vehicleId, () => ctx.db.get(order.vehicleId!)) : null,
        order.assignedWorkerId ? cached(clients, order.assignedWorkerId, () => ctx.db.get(order.assignedWorkerId!)) : null,
      ]);
      return {
        ...order,
        clientName: client?.name || "Cliente Desconocido",
        clientPhone: client?.phone,
        clientData: client && publicPerson(client, manager),
        vehicleData: vehicle,
        assignedWorkerData: worker ? { name: worker.name, jobTitle: worker.jobTitle } : null,
      };
    }),
  );
}

/** Tope de órdenes por estado en el tablero y de registros en el historial. */
const MAX_PER_STATUS = MAX_ORDERS_PER_STATUS;
/** Tope de seguridad por lectura del historial: muy por encima de lo que acumula un taller en años. */
const HISTORY_SCAN = 4000;

/** Tablero kanban: órdenes activas, acotadas por estado y de más reciente a más antigua. */
export const getActive = query({
  args: {
    orgId: v.id("organizations"),
  },
  handler: async (ctx, args) => {
    const access = await requireOrgAccess(ctx, args.orgId);
    const activeStatuses = ["Pendiente", "En Progreso", "Listo", "Entregado"] as const;

    const results = await Promise.all(
      activeStatuses.map((status) =>
        ctx.db
          .query("work_orders")
          .withIndex("by_org_and_status", (q) => q.eq("orgId", args.orgId).eq("status", status))
          .order("desc")
          .take(MAX_PER_STATUS),
      ),
    );

    // Las cotizaciones tienen su propia pantalla: no se mandan al tablero
    const orders = results
      .flat()
      .filter((order) => order.kind !== "cotizacion")
      .sort((a, b) => b._creationTime - a._creationTime);
    const detailed = await withDetails(ctx, orders, isManager(access));

    // Productos de cada orden en Recepción que no alcanzan: alimentan la señal "Faltan repuestos" del tablero y el
    // detalle del drawer, así ninguna tarjeta tiene que preguntarlo por su cuenta.
    const allowNegative = await allowsNegativeStock(ctx, args.orgId);
    const inventoryCache = new Map<Id<"inventory">, Promise<Doc<"inventory"> | null>>();
    return await Promise.all(
      detailed.map(async (order) => ({
        ...order,
        shortages: await findShortages(ctx, order, allowNegative, inventoryCache),
      })),
    );
  },
});

/** Cuándo se cerró la orden (las cotizaciones, cuándo se crearon): ordena y filtra el historial. */
const historyDate = (order: Doc<"work_orders">) =>
  order.kind === "cotizacion" ? order._creationTime : (order.statusChangedAt ?? order.updatedAt ?? order._creationTime);

/**
 * Historial de órdenes (cerradas o anuladas) o cotizaciones. Revisa todas, sin ocultar las antiguas, pero solo
 * completa con cliente y vehículo, y envía, la página que se ve.
 */
export const history = query({
  args: {
    orgId: v.id("organizations"),
    view: v.union(v.literal("historial"), v.literal("cotizaciones")),
    status: v.union(v.literal("Todas"), v.literal("Completada"), v.literal("Facturada"), v.literal("SinFacturar"), v.literal("Credito"), v.literal("Cancelada")),
    search: v.string(),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
    page: v.number(),
    size: v.number(),
  },
  handler: async (ctx, args) => {
    const access = await requireOrgAccess(ctx, args.orgId);
    const byStatus = (status: "Completada" | "Cancelada") =>
      ctx.db
        .query("work_orders")
        .withIndex("by_org_and_status", (q) => q.eq("orgId", args.orgId).eq("status", status))
        .order("desc")
        .take(HISTORY_SCAN);

    let lists: Doc<"work_orders">[][];
    if (args.view === "cotizaciones") {
      lists = [
        await ctx.db
          .query("work_orders")
          .withIndex("by_org_and_kind", (q) => q.eq("orgId", args.orgId).eq("kind", "cotizacion"))
          .order("desc")
          .take(HISTORY_SCAN),
      ];
    } else if (args.status === "Credito") {
      // Las deudas a crédito sin pagar tienen su propio índice: se encuentran aunque sean muy antiguas
      lists = [
        await ctx.db
          .query("work_orders")
          .withIndex("by_org_credit", (q) => q.eq("orgId", args.orgId).eq("credit.paidAt", undefined).gte("credit.dueDate", 0))
          .take(HISTORY_SCAN),
      ];
    } else {
      const statuses =
        args.status === "Todas" ? (["Completada", "Cancelada"] as const)
        : args.status === "Cancelada" ? (["Cancelada"] as const)
        : (["Completada"] as const);
      lists = await Promise.all(statuses.map(byStatus));
    }

    let orders = lists.flat();
    if (args.view === "historial") {
      orders = orders.filter((order) => order.kind !== "cotizacion" && (order.status === "Completada" || order.status === "Cancelada"));
      if (args.status === "Facturada" || args.status === "SinFacturar") {
        // Una factura en camino cuenta como facturada: ya no se puede volver a emitir
        const wantInvoiced = args.status === "Facturada";
        orders = orders.filter((order) => (order.facturacionStatus === "enviada" || order.facturacionStatus === "enviando") === wantInvoiced);
      }
    }
    const { from, to } = args;
    if (from !== undefined) orders = orders.filter((order) => historyDate(order) >= from);
    if (to !== undefined) orders = orders.filter((order) => historyDate(order) < to);
    orders.sort((a, b) => historyDate(b) - historyDate(a));

    if (args.search.trim()) {
      const matches = searchMatcher(args.search);
      const prefix = args.view === "cotizaciones" ? "COT" : "ORD";
      // La búsqueda mira el cliente y el vehículo, así que aquí sí se leen los de todas
      const found = await withDetails(ctx, orders, isManager(access));
      orders = orders.filter((_, i) => {
        const order = found[i];
        return matches(
          `#${order.number ?? ""}`,
          `${prefix}-${String(order.number ?? 0).padStart(4, "0")}`,
          order.clientName,
          order.vehicleData?.make,
          order.vehicleData?.model,
          order.vehicleData?.plate,
          order.vehicleData ? undefined : order.vehicle,
          order.symptoms || order.issue,
          ...(order.items ?? []).map((item) => item.description),
        );
      });
      // «#5» también coincide con #50 o #500: la orden con ese número exacto va primero
      const exact = Number(args.search.trim().replace(/^#/, ""));
      orders.sort((a, b) => Number(b.number === exact) - Number(a.number === exact));
    }

    const size = Math.min(Math.max(1, Math.floor(args.size)), 200);
    const page = Math.min(Math.max(1, Math.floor(args.page)), Math.max(1, Math.ceil(orders.length / size)));
    return {
      rows: await withDetails(ctx, orders.slice((page - 1) * size, page * size), isManager(access)),
      total: orders.length,
      page,
      capped: lists.some((list) => list.length === HISTORY_SCAN),
    };
  },
});

type Shortage = { inventoryId: Id<"inventory">; name: string; available: number; required: number };

/**
 * Productos de la orden que no alcanzan con el stock actual. Solo tiene sentido mientras la orden no descontó
 * inventario (Recepción); `inventoryCache` evita leer dos veces el mismo producto al revisar varias órdenes.
 */
async function findShortages(
  ctx: Pick<QueryCtx, "db">,
  order: Doc<"work_orders">,
  allowNegativeStock: boolean,
  inventoryCache: Map<Id<"inventory">, Promise<Doc<"inventory"> | null>> = new Map(),
): Promise<Shortage[]> {
  if (allowNegativeStock || order.kind === "cotizacion" || isStockActive(order.status) || order.status === "Cancelada") {
    return [];
  }
  const required = new Map<Id<"inventory">, number>();
  for (const item of order.items ?? []) {
    if (item.inventoryId) required.set(item.inventoryId, (required.get(item.inventoryId) ?? 0) + item.quantity);
  }
  const shortages: Shortage[] = [];
  for (const [inventoryId, need] of required) {
    if (!inventoryCache.has(inventoryId)) inventoryCache.set(inventoryId, ctx.db.get(inventoryId));
    const inv = await inventoryCache.get(inventoryId)!;
    if (inv && inv.quantity < need) shortages.push({ inventoryId, name: inv.name, available: inv.quantity, required: need });
  }
  return shortages;
}

async function allowsNegativeStock(ctx: Pick<QueryCtx, "db">, orgId: Id<"organizations">) {
  const settings = await ctx.db
    .query("organization_settings")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .first();
  return Boolean(settings?.allowNegativeStock);
}

/** Permite avisar en pantalla antes de que el servidor rechace "iniciar reparación" por falta de stock. */
export const stockShortages = query({
  args: { id: v.id("work_orders") },
  handler: async (ctx, args) => {
    const { doc: order } = await requireDocAccess(ctx, "work_orders", args.id);
    return await findShortages(ctx, order, await allowsNegativeStock(ctx, order.orgId));
  },
});

/**
 * "Pedir a proveedor": crea compras en borrador con lo que falta, una por proveedor (el primero ligado al
 * producto). Los productos sin proveedor no se pueden pedir solos y se devuelven para que se atiendan a mano.
 */
export const requestMissingParts = mutation({
  args: { id: v.id("work_orders") },
  handler: async (ctx, args) => {
    const { doc: order } = await requireDocAccess(ctx, "work_orders", args.id);
    const shortages = await findShortages(ctx, order, await allowsNegativeStock(ctx, order.orgId));
    if (shortages.length === 0) throw new ConvexError("Esta orden no tiene repuestos pendientes por pedir.");

    const bySupplier = new Map<Id<"clients">, { name: string; items: Doc<"purchases">["items"] }>();
    const withoutSupplier: string[] = [];
    for (const shortage of shortages) {
      const inv = await ctx.db.get(shortage.inventoryId);
      const supplierId = inv?.supplierIds?.[0];
      const supplier = supplierId ? await ctx.db.get(supplierId) : null;
      if (!inv || !supplierId || !supplier || supplier.orgId !== order.orgId) {
        withoutSupplier.push(shortage.name);
        continue;
      }
      const quantity = shortage.required - shortage.available;
      const unitCost = money.round(inv.costPrice ?? 0);
      const entry = bySupplier.get(supplierId) ?? { name: supplier.name, items: [] };
      entry.items.push({
        id: crypto.randomUUID(),
        inventoryId: inv._id,
        description: inv.name,
        quantity,
        unitCost,
        total: money.mul(unitCost, quantity),
      });
      bySupplier.set(supplierId, entry);
    }

    const now = Date.now();
    const created: { supplierName: string; items: number }[] = [];
    for (const [supplierId, entry] of bySupplier) {
      await ctx.db.insert("purchases", {
        ...(await taxStamp(ctx, order.orgId)),
        orgId: order.orgId,
        supplierId,
        supplierName: entry.name,
        status: "Borrador",
        paymentStatus: "Pendiente",
        issueDate: now,
        items: entry.items,
        payments: [],
        createdAt: now,
        updatedAt: now,
      });
      created.push({ supplierName: entry.name, items: entry.items.length });
    }
    return { created, withoutSupplier };
  },
});

export const getById = query({
  args: { id: v.id("work_orders") },
  handler: async (ctx, args) => {
    // Recién eliminada o enlace viejo: no es un error, la pantalla dice que no existe
    if (!(await ctx.db.get(args.id))) return null;
    const { doc: order, access } = await requireDocAccess(ctx, "work_orders", args.id);
    if (!order) return null;

    const client = await ctx.db.get(order.clientId);
    const vehicle = order.vehicleId ? await ctx.db.get(order.vehicleId) : null;

    let assignedWorkerData = null;
    if (order.assignedWorkerId) {
      const w = await ctx.db.get(order.assignedWorkerId);
      if (w) assignedWorkerData = { name: w.name, jobTitle: w.jobTitle };
    }

    return {
      ...order,
      clientName: client?.name || "Cliente Desconocido",
      clientData: client && publicPerson(client, isManager(access)),
      vehicleData: vehicle,
      assignedWorkerData,
    };
  },
});

const orderArgs = {
  orgId: v.id("organizations"),
  clientId: v.id("clients"),
  vehicleId: v.id("vehicles"),
  symptoms: v.string(),
  inspection: v.string(),
  mileage: v.optional(v.number()),
  nextMileage: v.optional(v.number()),
  assignedWorkerId: v.optional(v.id("clients")),
  estimatedDeliveryDate: v.optional(v.number()),
  // Cita de la que sale la orden
  appointmentId: v.optional(v.id("appointments")),
};

/** Alta de una orden; la usan la app y el asistente (`by` es quien la pide desde el asistente). */
export async function insertOrder(ctx: MutationCtx, args: ObjectType<typeof orderArgs>, by?: Id<"users">) {
  await assertOrgRefs(ctx, args.orgId, { clientId: args.clientId, vehicleId: args.vehicleId });
  await claimVehicle(ctx, args.vehicleId, args.clientId);
  if (args.assignedWorkerId) await assertOrgRefs(ctx, args.orgId, { clientId: args.assignedWorkerId });
  const now = Date.now();

  // Obtener el último número de orden para esta organización
  const lastOrder = await ctx.db
    .query("work_orders")
    .withIndex("by_org_number", (q) => q.eq("orgId", args.orgId))
    .order("desc")
    .first();
    
  const nextNumber = lastOrder?.number ? lastOrder.number + 1 : 1;

  const orderId = await ctx.db.insert("work_orders", {
    ...(await generalTaxStamp(ctx, args.orgId)),
    orgId: args.orgId,
    number: nextNumber,
    clientId: args.clientId,
    vehicleId: args.vehicleId,
    symptoms: args.symptoms,
    inspection: args.inspection,
    mileage: args.mileage,
    nextMileage: args.nextMileage,
    assignedWorkerId: args.assignedWorkerId,
    estimatedDeliveryDate: args.estimatedDeliveryDate,
    status: "Pendiente",
    createdAt: now,
    updatedAt: now,
  });

  // Update the vehicle's master mileage
  if (args.mileage !== undefined || args.nextMileage !== undefined) {
    const vehicleUpdates: VehicleUpdate = {};
    if (args.mileage !== undefined) vehicleUpdates.mileage = args.mileage;
    if (args.nextMileage !== undefined) vehicleUpdates.nextMileage = args.nextMileage;
    await ctx.db.patch(args.vehicleId, vehicleUpdates);
  }

  await logOrder(ctx, { _id: orderId, orgId: args.orgId }, [{ kind: "creada", text: by ? "Orden creada con Claude" : "Orden creada" }], by);
  if (args.appointmentId) await convertAppointment(ctx, args.orgId, args.appointmentId, orderId);

  return orderId;
}

export const create = mutation({
  args: orderArgs,
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return insertOrder(ctx, args);
  },
});

const changeStatusArgs = {
  id: v.id("work_orders"),
  status: v.union(
    v.literal("Pendiente"),
    v.literal("En Progreso"),
    v.literal("Listo"),
    v.literal("Entregado"),
    v.literal("Completada"),
    v.literal("Cancelada")
  ),
  assignedWorkerId: v.optional(v.id("clients")),
  estimatedDeliveryDate: v.optional(v.number()),
  /** Cerrar con saldo pendiente, o cambiar el vencimiento de una orden ya a crédito. */
  credit: v.optional(v.object({ dueDate: v.number(), note: v.optional(v.string()) })),
};

/** Cambia el estado, con su efecto en stock y crédito. La usan la app y el asistente (`by` es quien lo pide desde el asistente). */
export async function changeStatus(ctx: MutationCtx, order: Doc<"work_orders">, args: ObjectType<typeof changeStatusArgs>, by?: Id<"users">) {
  if (order.status === "Cancelada" && args.status !== "Cancelada") throw new ConvexError("La orden está anulada: no se puede reactivar.");
  if (order.kind === "cotizacion" && args.status !== "Pendiente" && args.status !== "Cancelada") {
    throw new ConvexError("Convierte la cotización en orden antes de avanzarla.");
  }
  const wasActive = isStockActive(order.status);
  const willBeActive = isStockActive(args.status);
  const reopening = order.status === "Completada" && args.status !== "Completada" && args.status !== "Cancelada";
  if (reopening && (order.facturacionStatus === "enviada" || order.facturacionStatus === "enviando")) {
    throw new ConvexError("No se puede devolver al tablero una orden facturada.");
  }
  const items = (order.items ?? []) as StockItem[];

  let credit: Doc<"work_orders">["credit"];
  let creditLog: string | undefined;
  if (args.status === "Completada") {
    const { balance } = await getOrderTotals(ctx, order, order.items ?? [], order.payments ?? []);
    const owes = money.compare(balance, 0) > 0;
    const current = order.status === "Completada" ? order.credit : undefined;
    if (args.credit) {
      if (!owes) throw new ConvexError("La orden no tiene saldo pendiente: no necesita crédito.");
      if (!Number.isFinite(args.credit.dueDate) || ecuadorDayStart(args.credit.dueDate) < ecuadorDayStart(Date.now())) {
        throw new ConvexError("La fecha límite del crédito no puede ser anterior a hoy.");
      }
      const dueDate = ecuadorDayStart(args.credit.dueDate);
      credit = {
        dueDate,
        grantedAt: current?.grantedAt ?? Date.now(),
        grantedBy: current?.grantedBy ?? by ?? (await getAuthUserId(ctx)) ?? undefined,
        note: args.credit.note?.trim() || undefined,
      };
      creditLog = current
        ? `Crédito: nuevo vencimiento ${creditDay(dueDate)}`
        : `Cerrada a crédito: ${money.format(balance)} hasta el ${creditDay(dueDate)}`;
    } else if (current) {
      credit = current;
    } else if (owes) {
      throw new ConvexError(`No se puede cerrar la orden: saldo pendiente de ${money.format(balance)}. Cóbralo o ciérrala a crédito.`);
    }
  }

  if (!wasActive && willBeActive) {
    await checkStock(ctx, order.orgId, [], items);
    await applyStockDelta(ctx, [], items, orderOrigin(order));
  } else if (wasActive && !willBeActive) {
    await applyStockDelta(ctx, items, [], orderOrigin(order));
  }

  const patch: Partial<Doc<"work_orders">> = { status: args.status, updatedAt: Date.now() };
  if (args.status !== order.status) patch.statusChangedAt = patch.updatedAt;
  // El día del ingreso no se mueve al cobrar, editar, cerrar o devolver al tablero después
  const delivered = (status: string) => status === "Entregado" || status === "Completada";
  if (!order.completedAt && (delivered(order.status) || delivered(args.status))) {
    patch.completedAt = delivered(order.status) ? (order.statusChangedAt ?? order.updatedAt) : patch.updatedAt;
  }
  // Al devolverla al tablero o anularla, el crédito deja de existir
  if (credit || order.credit) patch.credit = credit;
  if (args.assignedWorkerId !== undefined) patch.assignedWorkerId = args.assignedWorkerId;
  if (args.estimatedDeliveryDate !== undefined) patch.estimatedDeliveryDate = args.estimatedDeliveryDate;

  await ctx.db.patch(order._id, patch);
  const pending: LogEntry[] = [];
  if (args.status === "Cancelada" && order.status !== "Cancelada") {
    const paid = money.sum((order.payments ?? []).map((payment) => payment.amount));
    if (money.compare(paid, 0) > 0) {
      pending.push({ kind: "dato", text: `Anulada con cobros por ${money.format(paid)}: registra la devolución en Caja o Bancos` });
    }
    if (order.facturacionStatus === "enviada" || order.facturacionStatus === "enviando") {
      pending.push({ kind: "dato", text: "Anulada estando facturada: falta anular la factura en el SRI o emitir una nota de crédito" });
    }
  }
  await logOrder(ctx, order, [
    ...(args.status !== order.status ? [{ kind: "estado" as const, text: `Estado: ${STATUS_NAMES[order.status]} → ${STATUS_NAMES[args.status]}` }] : []),
    ...(creditLog ? [{ kind: "dato" as const, text: creditLog }] : []),
    ...(await assignmentChanges(ctx, order, args)),
    ...pending,
  ], by);
}

export const updateStatus = mutation({
  args: changeStatusArgs,
  handler: async (ctx, args) => changeStatus(ctx, (await requireDocAccess(ctx, "work_orders", args.id)).doc, args),
});

/** Cambios de técnico y de fecha de entrega respecto a la orden guardada. */
async function assignmentChanges(
  ctx: MutationCtx,
  order: Doc<"work_orders">,
  next: { assignedWorkerId?: Id<"clients"> | null; estimatedDeliveryDate?: number | null },
): Promise<LogEntry[]> {
  const entries: LogEntry[] = [];
  if (next.assignedWorkerId !== undefined && (next.assignedWorkerId ?? undefined) !== order.assignedWorkerId) {
    const worker = next.assignedWorkerId ? await ctx.db.get(next.assignedWorkerId) : null;
    entries.push({ kind: "dato", text: worker ? `Técnico asignado: ${worker.name}` : "Se quitó el técnico" });
  }
  if (next.estimatedDeliveryDate !== undefined && (next.estimatedDeliveryDate ?? undefined) !== order.estimatedDeliveryDate) {
    entries.push(next.estimatedDeliveryDate
      ? { kind: "dato", text: "Entrega estimada", when: next.estimatedDeliveryDate }
      : { kind: "dato", text: "Se quitó la fecha de entrega" });
  }
  return entries;
}

/** Asigna técnico y fecha estimada de entrega. `null` los quita; omitir un campo lo deja como está. */
const assignOrderArgs = {
  id: v.id("work_orders"),
  assignedWorkerId: v.optional(v.union(v.id("clients"), v.null())),
  estimatedDeliveryDate: v.optional(v.union(v.number(), v.null())),
};

/** Técnico y fecha de entrega. La usan la app y el asistente (`by` es quien lo pide desde el asistente). */
export async function assignOrder(ctx: MutationCtx, order: Doc<"work_orders">, args: ObjectType<typeof assignOrderArgs>, by?: Id<"users">) {
  if (order.status === "Cancelada") throw new ConvexError("Una orden anulada no admite cambios.");
  if (args.assignedWorkerId) await assertOrgRefs(ctx, order.orgId, { clientId: args.assignedWorkerId });

  const patch: Partial<Doc<"work_orders">> = { updatedAt: Date.now() };
  if (args.assignedWorkerId !== undefined) patch.assignedWorkerId = args.assignedWorkerId ?? undefined;
  if (args.estimatedDeliveryDate !== undefined) patch.estimatedDeliveryDate = args.estimatedDeliveryDate ?? undefined;
  await ctx.db.patch(order._id, patch);
  await logOrder(ctx, order, await assignmentChanges(ctx, order, args), by);
}

export const assignWorker = mutation({
  args: assignOrderArgs,
  handler: async (ctx, args) => assignOrder(ctx, (await requireDocAccess(ctx, "work_orders", args.id)).doc, args),
});

const movedMarks = (order: Doc<"work_orders">, symptoms: string) => {
  const before = order.symptoms || order.issue || "";
  return {
    symptomsChecked: remapMarks(before, symptoms, order.symptomsChecked ?? []),
    symptomsVoided: remapMarks(before, symptoms, order.symptomsVoided ?? []),
  };
};

/** Cambia la lista de motivos. La usan la app y el asistente (`by` es quien lo pide desde el asistente). */
export async function setSymptoms(ctx: MutationCtx, order: Doc<"work_orders">, symptoms: string, by?: Id<"users">) {
  await ctx.db.patch(order._id, {
    symptoms,
    ...movedMarks(order, symptoms),
    updatedAt: Date.now(),
  });
  await logOrder(ctx, order, reasonChanges(order.symptoms || order.issue || "", symptoms), by);
}

export const updateSymptoms = mutation({
  args: {
    id: v.id("work_orders"),
    symptoms: v.string(),
  },
  handler: async (ctx, args) => {
    const { doc } = await requireDocAccess(ctx, "work_orders", args.id);
    return setSymptoms(ctx, doc, args.symptoms);
  },
});

/** Marca qué motivos ya se atendieron. La usan la app y el asistente (`by` es quien lo pide desde el asistente). */
export async function setCheckedSymptoms(ctx: MutationCtx, order: Doc<"work_orders">, symptomsChecked: number[], by?: Id<"users">) {
  await ctx.db.patch(order._id, { symptomsChecked });
  const before = new Set(order.symptomsChecked ?? []);
  const after = new Set(symptomsChecked);
  await logOrder(ctx, order, listSymptoms(order)
    .filter((s) => before.has(s.index) !== after.has(s.index))
    .map((s) => ({ kind: "motivo", text: `${after.has(s.index) ? "Motivo completado" : "Motivo pendiente otra vez"}: ${s.text}` })), by);
}

export const updateSymptomsChecked = mutation({
  args: {
    id: v.id("work_orders"),
    symptomsChecked: v.array(v.number()),
  },
  handler: async (ctx, args) => {
    const { doc } = await requireDocAccess(ctx, "work_orders", args.id);
    return setCheckedSymptoms(ctx, doc, args.symptomsChecked);
  },
});

/** Anula un motivo de ingreso (no aplica) o lo restaura. */
export const setSymptomVoided = mutation({
  args: { id: v.id("work_orders"), index: v.number(), voided: v.boolean() },
  handler: async (ctx, args) => {
    const { doc: order } = await requireDocAccess(ctx, "work_orders", args.id);
    if (order.status === "Cancelada") throw new ConvexError("La orden está anulada.");
    const voided = new Set(order.symptomsVoided ?? []);
    if (args.voided) voided.add(args.index);
    else voided.delete(args.index);
    await ctx.db.patch(args.id, {
      symptomsVoided: [...voided],
      symptomsChecked: (order.symptomsChecked ?? []).filter((index) => !voided.has(index)),
      updatedAt: Date.now(),
    });
    const symptom = listSymptoms(order).find((s) => s.index === args.index);
    if (symptom && symptom.voided !== args.voided) {
      await logOrder(ctx, order, [{ kind: "motivo", text: `${args.voided ? "Motivo anulado" : "Motivo restaurado"}: ${symptom.text}` }]);
    }
  },
});

/** Guarda la inspección inicial. La usan la app y el asistente (`by` es quien lo pide desde el asistente). */
export async function setInspection(ctx: MutationCtx, order: Doc<"work_orders">, inspection: string, by?: Id<"users">) {
  await ctx.db.patch(order._id, {
    inspection,
    updatedAt: Date.now(),
  });
  if (inspection !== (order.inspection ?? "")) await logOrder(ctx, order, [{ kind: "dato", text: "Se editó la inspección inicial" }], by);
}

export const updateInspection = mutation({
  args: {
    id: v.id("work_orders"),
    inspection: v.string(),
  },
  handler: async (ctx, args) => {
    const { doc } = await requireDocAccess(ctx, "work_orders", args.id);
    return setInspection(ctx, doc, args.inspection);
  },
});

export const updateDetails = mutation({
  args: {
    id: v.id("work_orders"),
    clientId: v.id("clients"),
    vehicleId: v.optional(v.id("vehicles")),
    symptoms: v.string(),
    inspection: v.string(),
    mileage: v.optional(v.number()),
    nextMileage: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { doc: order } = await requireDocAccess(ctx, "work_orders", args.id);
    if (order.status === "Cancelada") throw new ConvexError("La orden está anulada.");
    if (invoiced(order) && (args.clientId !== order.clientId || args.vehicleId !== order.vehicleId)) {
      throw new ConvexError("La orden ya tiene factura: no se puede cambiar el cliente ni el vehículo.");
    }
    if (!args.vehicleId && order.kind !== "cotizacion") throw new ConvexError("La orden necesita un vehículo.");
    await assertOrgRefs(ctx, order.orgId, { clientId: args.clientId, vehicleId: args.vehicleId });
    await claimVehicle(ctx, args.vehicleId, args.clientId);
    const { id, ...data } = args;
    
    await ctx.db.patch(id, {
      ...data,
      vehicleId: data.vehicleId,
      ...movedMarks(order, data.symptoms),
      updatedAt: Date.now(),
    });

    if (data.vehicleId && (data.mileage !== undefined || data.nextMileage !== undefined)) {
      const vehicleUpdates: VehicleUpdate = {};
      if (data.mileage !== undefined) vehicleUpdates.mileage = data.mileage;
      if (data.nextMileage !== undefined) vehicleUpdates.nextMileage = data.nextMileage;
      await ctx.db.patch(data.vehicleId, vehicleUpdates);
    }

    const changes: LogEntry[] = [];
    if (data.clientId !== order.clientId) changes.push({ kind: "dato", text: `Cliente cambiado a ${(await ctx.db.get(data.clientId))?.name}` });
    if (data.vehicleId !== order.vehicleId) {
      const vehicle = data.vehicleId ? await ctx.db.get(data.vehicleId) : null;
      changes.push({ kind: "dato", text: vehicle ? `Vehículo cambiado a ${[vehicle.make, vehicle.model, vehicle.plate].filter(Boolean).join(" ")}` : "Se quitó el vehículo" });
    }
    changes.push(...reasonChanges(order.symptoms || order.issue || "", data.symptoms));
    if (data.inspection !== (order.inspection ?? "")) changes.push({ kind: "dato", text: "Se editó la inspección inicial" });
    changes.push(...mileageChanges(order, data));
    await logOrder(ctx, order, changes);
  },
});

const mileageChanges = (order: Doc<"work_orders">, next: { mileage?: number; nextMileage?: number }): LogEntry[] => [
  ...(next.mileage !== undefined && next.mileage !== order.mileage ? [{ kind: "dato" as const, text: `Kilometraje: ${next.mileage} km` }] : []),
  ...(next.nextMileage !== undefined && next.nextMileage !== order.nextMileage ? [{ kind: "dato" as const, text: `Próximo cambio: ${next.nextMileage} km` }] : []),
];

/** Kilometraje de la orden y del vehículo. La usan la app y el asistente (`by` es quien lo pide desde el asistente). */
export async function setMileage(ctx: MutationCtx, order: Doc<"work_orders">, args: { mileage?: number; nextMileage?: number; clearNextMileage?: boolean }, by?: Id<"users">) {
  const orderUpdates: VehicleUpdate = {};
  if (args.mileage !== undefined) orderUpdates.mileage = args.mileage;
  if (args.nextMileage !== undefined) orderUpdates.nextMileage = args.nextMileage;
  await ctx.db.patch(order._id, {
    ...orderUpdates,
    ...(args.clearNextMileage ? { nextMileage: undefined } : {}),
    updatedAt: Date.now(),
  });
  await logOrder(ctx, order, [
    ...mileageChanges(order, args),
    ...(args.clearNextMileage && order.nextMileage !== undefined ? [{ kind: "dato" as const, text: "Se quitó el próximo cambio" }] : []),
  ], by);

  if (order.vehicleId && (args.mileage !== undefined || args.nextMileage !== undefined)) {
    const vehicleUpdates: VehicleUpdate = {};
    if (args.mileage !== undefined) vehicleUpdates.mileage = args.mileage;
    if (args.nextMileage !== undefined) vehicleUpdates.nextMileage = args.nextMileage;
    await ctx.db.patch(order.vehicleId, vehicleUpdates);
  }
}

export const updateMileage = mutation({
  args: {
    id: v.id("work_orders"),
    mileage: v.optional(v.number()),
    nextMileage: v.optional(v.number()),
    // Elimina el recordatorio de próximo cambio (un valor undefined ya no limpia el campo)
    clearNextMileage: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { doc } = await requireDocAccess(ctx, "work_orders", args.id);
    return setMileage(ctx, doc, args);
  },
});

/** Cambia un ítem. Las órdenes completadas, anuladas o facturadas ya no se tocan. */
const changeOrderItemsArgs = { id: v.id("work_orders"), change: itemChange };

/** Cambia un ítem, con su efecto en stock. La usan la app y el asistente (`by` es quien lo pide desde el asistente). */
export async function changeOrderItems(ctx: MutationCtx, order: Doc<"work_orders">, args: ObjectType<typeof changeOrderItemsArgs>, by?: Id<"users">) {
  if (invoiced(order)) throw new ConvexError("La orden ya tiene factura: no se pueden cambiar sus ítems.");
  if (order.status === "Cancelada") throw new ConvexError("La orden está anulada.");
  // Completada y sin facturar todavía se puede corregir el texto de una línea: no mueve stock ni dinero
  const textOnly = args.change.op === "update" && Object.keys(args.change).every((key) => ["op", "id", "description"].includes(key));
  if (order.status === "Completada" && !textOnly) throw new ConvexError("La orden está completada: devuélvela al tablero para cambiar sus ítems.");

  if ((args.change.op === "add" && args.change.item.vat) || (args.change.op === "update" && args.change.vat)) {
    throw new ConvexError("El IVA por ítem solo se elige en las ventas.");
  }
  const prev = (order.items ?? []) as Line[];
  const items = applyItemChange(prev, args.change);
  if (order.status === "Completada") {
    // Solo cambia el texto: el resto de la línea queda como estaba
    const renamed = prev.map((item, i) => ({ ...item, description: items[i].description }));
    await ctx.db.patch(order._id, { items: renamed, updatedAt: Date.now() });
    await logOrder(ctx, order, itemChanges(prev, renamed), by);
    return;
  }
  const added = items.find((item) => item.inventoryId && !prev.some((other) => other.inventoryId === item.inventoryId));
  if (added?.inventoryId) {
    const product = await ctx.db.get(added.inventoryId);
    if (!product || product.orgId !== order.orgId) throw new ConvexError(`El producto "${added.description}" no existe en este taller.`);
  }
  const before = await getOrderTotals(ctx, order, prev, order.payments ?? []);
  const after = await getOrderTotals(ctx, order, items, order.payments ?? []);
  if (money.compare(after.total, before.total) < 0 && money.compare(after.balance, 0) < 0) {
    throw new ConvexError(`El total quedaría por debajo de lo cobrado (${money.format(after.paid)}). Quita antes el cobro.`);
  }

  if (isStockActive(order.status)) {
    await checkStock(ctx, order.orgId, prev, items);
    await ctx.db.patch(order._id, { items, updatedAt: Date.now() });
    await applyStockDelta(ctx, prev, items, orderOrigin(order));
  } else {
    await ctx.db.patch(order._id, { items, updatedAt: Date.now() });
  }
  await syncCredit(ctx, order, items, order.payments ?? []);
  await logOrder(ctx, order, itemChanges(prev, items), by);
}

export const changeItems = mutation({
  args: changeOrderItemsArgs,
  handler: async (ctx, args) => changeOrderItems(ctx, (await requireDocAccess(ctx, "work_orders", args.id)).doc, args),
});

/** Registra un cobro de la orden y su movimiento de dinero. `by`: quién actúa cuando no hay sesión (el asistente). */
export async function addOrderPayment(ctx: MutationCtx, order: Doc<"work_orders">, input: Payment, by?: Id<"users">) {
  if (order.status === "Cancelada") throw new ConvexError("La orden está anulada: no admite cobros.");
  const previous = order.payments ?? [];
  const existing = previous.find((payment) => payment.id === input.id);
  if (existing && isResend(existing, input)) return;

  const payment = checkedPayment(input);
  const payments = [...previous, payment];
  const { total, paid } = await getOrderTotals(ctx, order, order.items ?? [], payments);
  if (money.compare(paid, total) > 0) {
    throw new ConvexError(`Los pagos (${money.format(paid)}) superan el total de la orden (${money.format(total)}).`);
  }
  await ctx.db.patch(order._id, { payments, updatedAt: Date.now() });
  await syncCredit(ctx, order, order.items ?? [], payments);
  await recordMovement(ctx, {
    orgId: order.orgId,
    kind: "Cobro",
    flow: "Ingreso",
    method: payment.method,
    amount: payment.amount,
    description: `Cobro de orden #${order.number?.toString().padStart(4, "0") ?? "—"}`,
    source: "Orden de trabajo",
    sourceModule: "ordenes",
    sourceId: String(order._id),
    paymentId: payment.id,
    reference: payment.reference,
    bankId: payment.method === "Transferencia" ? payment.bankId : undefined,
    paymentNetworkId: payment.method === "Tarjeta" ? payment.networkId : undefined,
    grossAmount: payment.method === "Tarjeta" ? payment.amount : undefined,
    confirmedAt: payment.date,
  });
  await logOrder(ctx, order, [{ kind: "pago" as const, text: `Cobro de ${money.format(payment.amount)} (${payment.method})`, ref: payment.id }], by);
}

export const addPayment = mutation({
  args: { id: v.id("work_orders"), payment: paymentValidator },
  handler: async (ctx, args) => addOrderPayment(ctx, (await requireDocAccess(ctx, "work_orders", args.id)).doc, args.payment),
});

export const removePayment = mutation({
  args: { id: v.id("work_orders"), paymentId: v.string() },
  handler: async (ctx, args) => {
    const { doc: order, access } = await requireDocAccess(ctx, "work_orders", args.id);
    if (order.status === "Cancelada") {
      throw new ConvexError("La orden está anulada: sus cobros quedan como constancia. Registra la devolución en Caja o Bancos.");
    }
    const previous = order.payments ?? [];
    const payment = previous.find((item) => item.id === args.paymentId);
    if (!payment) return;
    // Cerrada y sin crédito, quitar un cobro dejaría una deuda que nadie ve
    if (order.status === "Completada" && !order.credit) {
      if (!invoiced(order)) throw new ConvexError("La orden está completada: devuélvela al tablero para corregir sus cobros.");
      if (!isManager(access)) throw new ConvexError("Solo el propietario o un administrador puede corregir los cobros de una orden facturada.");
    }

    const tx = await ctx.db
      .query("finance_transactions")
      .withIndex("by_org_and_sourceId_and_paymentId", (q) => q.eq("orgId", order.orgId).eq("sourceId", String(order._id)).eq("paymentId", payment.id))
      .collect()
      .then((rows) => rows.find((row) => row.sourceModule === "ordenes" && row.status === "Confirmada" && isLiveTransaction(row)));
    if (tx) await ctx.runMutation(internal.finances.reverseTransaction, { transactionId: tx._id });

    const payments = previous.filter((item) => item.id !== payment.id);
    await ctx.db.patch(args.id, { payments, updatedAt: Date.now() });
    await syncCredit(ctx, order, order.items ?? [], payments);
    await logOrder(ctx, order, [{ kind: "pago" as const, text: `Se quitó el cobro de ${money.format(payment.amount)} (${payment.method})`, ref: payment.id }]);
  },
});

const quoteArgs = {
  orgId: v.id("organizations"),
  clientId: v.id("clients"),
  vehicleId: v.optional(v.id("vehicles")),
  symptoms: v.optional(v.string()),
  inspection: v.optional(v.string()),
  mileage: v.optional(v.number()),
};

/** Alta de una cotización; la usan la app y el asistente (`by` es quien la pide desde el asistente). */
export async function insertQuote(ctx: MutationCtx, args: ObjectType<typeof quoteArgs>, by?: Id<"users">) {
  await assertOrgRefs(ctx, args.orgId, { clientId: args.clientId, vehicleId: args.vehicleId });
  await claimVehicle(ctx, args.vehicleId, args.clientId);
  const now = Date.now();

  const lastOrder = await ctx.db
    .query("work_orders")
    .withIndex("by_org_number", (q) => q.eq("orgId", args.orgId))
    .order("desc")
    .first();
  const nextNumber = lastOrder?.number ? lastOrder.number + 1 : 1;

  const orderId = await ctx.db.insert("work_orders", {
    ...(await generalTaxStamp(ctx, args.orgId)),
    orgId: args.orgId,
    number: nextNumber,
    clientId: args.clientId,
    vehicleId: args.vehicleId,
    symptoms: args.symptoms ?? "",
    inspection: args.inspection ?? "",
    mileage: args.mileage,
    status: "Pendiente",
    kind: "cotizacion",
    createdAt: now,
    updatedAt: now,
  });
  await logOrder(ctx, { _id: orderId, orgId: args.orgId }, [{ kind: "creada", text: by ? "Cotización creada con Claude" : "Cotización creada" }], by);
  return orderId;
}

export const createCotizacion = mutation({
  args: quoteArgs,
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return insertQuote(ctx, args);
  },
});

/** La cotización aprobada pasa al tablero. La usan la app y el asistente. */
export async function convertQuote(ctx: MutationCtx, quote: Doc<"work_orders">, by?: Id<"users">) {
  if (quote.kind !== "cotizacion") throw new ConvexError("Este documento ya es una ODT");
  if (!quote.vehicleId) throw new ConvexError("Añade el vehículo antes de convertirla en orden de trabajo.");
  const now = Date.now();
  await ctx.db.patch(quote._id, { kind: "orden", statusChangedAt: now, updatedAt: now });
  await logOrder(ctx, quote, [{ kind: "estado", text: "La cotización pasó a orden de trabajo" }], by);
  return quote._id;
}

export const convertToOrden = mutation({
  args: { id: v.id("work_orders") },
  handler: async (ctx, args) => convertQuote(ctx, (await requireDocAccess(ctx, "work_orders", args.id)).doc),
});

export const remove = mutation({
  args: {
    id: v.id("work_orders"),
  },
  handler: async (ctx, args) => {
    const { doc: order } = await requireManagerDoc(ctx, "work_orders", args.id, "Solo el propietario o un administrador puede eliminar órdenes.");
    if (!order) throw new ConvexError("Orden no encontrada");
    if (order.facturacionStatus === "enviada" || order.facturacionStatus === "enviando") {
      throw new ConvexError("No se puede eliminar una orden facturada o en proceso de facturación.");
    }
    // Lo que movió dinero o stock queda como constancia; una cotización no mueve ninguno
    // Excepción: deshacer una orden recién migrada del sistema anterior, que no ha pasado dinero por Finanzas
    const undoMigration =
      Boolean(order.legacyNumber) &&
      !(await ctx.db
        .query("finance_transactions")
        .withIndex("by_org_and_sourceId_and_paymentId", (q) => q.eq("orgId", order.orgId).eq("sourceId", String(order._id)))
        .first());
    const used = (order.payments?.length ?? 0) > 0 || (order.kind !== "cotizacion" && (order.items?.length ?? 0) > 0);
    if (used && !undoMigration) {
      throw new ConvexError("La orden tiene ítems o cobros: anúlala para que quede constancia.");
    }
    // Solo una orden migrada llega aquí con ítems: su stock vuelve al almacén
    if (isStockActive(order.status)) {
      await applyStockDelta(ctx, order.items ?? [], [], orderOrigin(order));
    }
    for (const event of await ctx.db.query("work_order_events").withIndex("by_order", (q) => q.eq("orderId", args.id)).collect()) {
      await ctx.db.delete(event._id);
    }
    await logActivity(ctx, {
      orgId: order.orgId, area: "ordenes", label: docLabel(order.kind === "cotizacion" ? "COT" : "ORD", order.number),
      text: order.kind === "cotizacion" ? "Cotización eliminada" : "Orden eliminada",
    });
    await ctx.db.delete(args.id);
    // La orden histórica vuelve a quedar sin reemplazo (el número puede reutilizarse)
    if (order.legacyNumber) {
      const legacy = await ctx.db.query("legacy_orders").withIndex("by_org_number", (q) => q.eq("orgId", order.orgId).eq("number", order.legacyNumber!)).first();
      if (legacy) await ctx.db.patch(legacy._id, { replacedBy: undefined });
    }
  },
});
