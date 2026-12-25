import { getAuthUserId } from "@convex-dev/auth/server";
import { creditDay } from "./lib/credit";
import { ecuadorDayStart } from "./lib/dates";
import { v, ConvexError } from "convex/values";
import { listSymptoms, remapMarks } from "./lib/symptoms";
import { searchMatcher } from "./lib/searchText";
import { itemChanges, logOrder, reasonChanges, STATUS_NAMES, type LogEntry } from "./lib/orderLog";
import { mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { requireOrgAccess, requireDocAccess } from "./access";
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
  if (vehicle && !vehicle.clientId) await ctx.db.patch(vehicle._id, { clientId, pendingOwner: undefined });
}

/** Subtotal, IVA, total, pagado y saldo de una orden. El IVA sale de la configuración de la organización. */
async function getOrderTotals(
  ctx: Pick<QueryCtx, "db">,
  order: Pick<Doc<"work_orders">, "orgId">,
  items: { total: number }[],
  payments: { amount: number }[],
) {
  const settings = await ctx.db
    .query("organization_settings")
    .withIndex("by_org", (q) => q.eq("orgId", order.orgId))
    .first();
  const { subtotal, tax, total } = money.withTax(money.sum(items.map((item) => item.total)), settings?.taxRate ?? 15);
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
async function withDetails(ctx: QueryCtx, orders: Doc<"work_orders">[]) {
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
        clientData: client,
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
    await requireOrgAccess(ctx, args.orgId);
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
    const detailed = await withDetails(ctx, orders);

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
    status: v.union(v.literal("Todas"), v.literal("Completada"), v.literal("SinFacturar"), v.literal("Credito"), v.literal("Cancelada")),
    search: v.string(),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
    page: v.number(),
    size: v.number(),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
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
      if (args.status === "SinFacturar") {
        orders = orders.filter((order) => order.facturacionStatus !== "enviada" && order.facturacionStatus !== "enviando");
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
      const found = await withDetails(ctx, orders);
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
      rows: await withDetails(ctx, orders.slice((page - 1) * size, page * size)),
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
    const { doc: order } = await requireDocAccess(ctx, "work_orders", args.id);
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
      clientData: client,
      vehicleData: vehicle,
      assignedWorkerData,
    };
  },
});

export const create = mutation({
  args: {
    orgId: v.id("organizations"),
    clientId: v.id("clients"),
    vehicleId: v.id("vehicles"),
    symptoms: v.string(),
    inspection: v.string(),
    mileage: v.optional(v.number()),
    nextMileage: v.optional(v.number()),
    assignedWorkerId: v.optional(v.id("clients")),
    estimatedDeliveryDate: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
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

    await logOrder(ctx, { _id: orderId, orgId: args.orgId }, [{ kind: "creada", text: "Orden creada" }]);
    return orderId;
  },
});

export const updateStatus = mutation({
  args: {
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
  },
  handler: async (ctx, args) => {
    const { doc: order } = await requireDocAccess(ctx, "work_orders", args.id);
    if (!order) throw new ConvexError("Orden no encontrada");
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
          grantedBy: current?.grantedBy ?? (await getAuthUserId(ctx)) ?? undefined,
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

    await ctx.db.patch(args.id, patch);
    const pending: LogEntry[] = [];
    if (args.status === "Cancelada" && order.status !== "Cancelada") {
      const paid = money.sum((order.payments ?? []).map((payment) => payment.amount));
      if (money.compare(paid, 0) > 0) {
        pending.push({ kind: "dato", text: `Anulada con cobros por ${money.format(paid)}: la devolución se hace a mano y se registra en Finanzas` });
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
    ]);
  },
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
export const assignWorker = mutation({
  args: {
    id: v.id("work_orders"),
    assignedWorkerId: v.optional(v.union(v.id("clients"), v.null())),
    estimatedDeliveryDate: v.optional(v.union(v.number(), v.null())),
  },
  handler: async (ctx, args) => {
    const { doc: order } = await requireDocAccess(ctx, "work_orders", args.id);
    if (order.status === "Cancelada") throw new ConvexError("Una orden anulada no admite cambios.");
    if (args.assignedWorkerId) await assertOrgRefs(ctx, order.orgId, { clientId: args.assignedWorkerId });

    const patch: Partial<Doc<"work_orders">> = { updatedAt: Date.now() };
    if (args.assignedWorkerId !== undefined) patch.assignedWorkerId = args.assignedWorkerId ?? undefined;
    if (args.estimatedDeliveryDate !== undefined) patch.estimatedDeliveryDate = args.estimatedDeliveryDate ?? undefined;
    await ctx.db.patch(args.id, patch);
    await logOrder(ctx, order, await assignmentChanges(ctx, order, args));
  },
});

const movedMarks = (order: Doc<"work_orders">, symptoms: string) => {
  const before = order.symptoms || order.issue || "";
  return {
    symptomsChecked: remapMarks(before, symptoms, order.symptomsChecked ?? []),
    symptomsVoided: remapMarks(before, symptoms, order.symptomsVoided ?? []),
  };
};

export const updateSymptoms = mutation({
  args: {
    id: v.id("work_orders"),
    symptoms: v.string(),
  },
  handler: async (ctx, args) => {
    const { doc: order } = await requireDocAccess(ctx, "work_orders", args.id);
    await ctx.db.patch(args.id, {
      symptoms: args.symptoms,
      ...movedMarks(order, args.symptoms),
      updatedAt: Date.now(),
    });
    await logOrder(ctx, order, reasonChanges(order.symptoms || order.issue || "", args.symptoms));
  },
});

export const updateSymptomsChecked = mutation({
  args: {
    id: v.id("work_orders"),
    symptomsChecked: v.array(v.number()),
  },
  handler: async (ctx, args) => {
    const { doc: order } = await requireDocAccess(ctx, "work_orders", args.id);
    await ctx.db.patch(args.id, { symptomsChecked: args.symptomsChecked });
    const before = new Set(order.symptomsChecked ?? []);
    const after = new Set(args.symptomsChecked);
    await logOrder(ctx, order, listSymptoms(order)
      .filter((s) => before.has(s.index) !== after.has(s.index))
      .map((s) => ({ kind: "motivo", text: `${after.has(s.index) ? "Motivo completado" : "Motivo pendiente otra vez"}: ${s.text}` })));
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

export const updateInspection = mutation({
  args: {
    id: v.id("work_orders"),
    inspection: v.string(),
  },
  handler: async (ctx, args) => {
    const { doc: order } = await requireDocAccess(ctx, "work_orders", args.id);
    await ctx.db.patch(args.id, {
      inspection: args.inspection,
      updatedAt: Date.now(),
    });
    if (args.inspection !== (order.inspection ?? "")) await logOrder(ctx, order, [{ kind: "dato", text: "Se editó la inspección inicial" }]);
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

export const updateMileage = mutation({
  args: {
    id: v.id("work_orders"),
    mileage: v.optional(v.number()),
    nextMileage: v.optional(v.number()),
    // Elimina el recordatorio de próximo cambio (un valor undefined ya no limpia el campo)
    clearNextMileage: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { doc: order } = await requireDocAccess(ctx, "work_orders", args.id);
    if (!order) throw new ConvexError("Order not found");

    const orderUpdates: VehicleUpdate = {};
    if (args.mileage !== undefined) orderUpdates.mileage = args.mileage;
    if (args.nextMileage !== undefined) orderUpdates.nextMileage = args.nextMileage;
    await ctx.db.patch(args.id, {
      ...orderUpdates,
      ...(args.clearNextMileage ? { nextMileage: undefined } : {}),
      updatedAt: Date.now(),
    });
    await logOrder(ctx, order, [
      ...mileageChanges(order, args),
      ...(args.clearNextMileage && order.nextMileage !== undefined ? [{ kind: "dato" as const, text: "Se quitó el próximo cambio" }] : []),
    ]);

    if (order.vehicleId && (args.mileage !== undefined || args.nextMileage !== undefined)) {
      const vehicleUpdates: VehicleUpdate = {};
      if (args.mileage !== undefined) vehicleUpdates.mileage = args.mileage;
      if (args.nextMileage !== undefined) vehicleUpdates.nextMileage = args.nextMileage;
      await ctx.db.patch(order.vehicleId, vehicleUpdates);
    }
  },
});

export const updateItems = mutation({
  args: {
    id: v.id("work_orders"),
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
    const { doc: order } = await requireDocAccess(ctx, "work_orders", args.id);
    if (!order) throw new ConvexError("Orden no encontrada");
    for (const item of args.items) {
      if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
        throw new ConvexError(`Cantidad inválida en "${item.description}".`);
      }
      if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
        throw new ConvexError(`Precio inválido en "${item.description}".`);
      }
      if (item.inventoryId) {
        const inv = await ctx.db.get(item.inventoryId);
        if (!inv || inv.orgId !== order.orgId) {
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
    const prevItems = (order.items ?? []) as StockItem[];
    const nextItems = items as StockItem[];
    if (isStockActive(order.status)) {
      await checkStock(ctx, order.orgId, prevItems, nextItems);
      await ctx.db.patch(args.id, { items, updatedAt: Date.now() });
      await applyStockDelta(ctx, prevItems, nextItems, orderOrigin(order));
    } else {
      await ctx.db.patch(args.id, { items, updatedAt: Date.now() });
    }
    await syncCredit(ctx, order, items, order.payments ?? []);
    await logOrder(ctx, order, itemChanges(order.items ?? [], items));
  },
});

export const updatePayments = mutation({
  args: {
    id: v.id("work_orders"),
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
    const { doc: order } = await requireDocAccess(ctx, "work_orders", args.id);
    if (!order) throw new ConvexError("Orden no encontrada");
    if (order.status === "Cancelada") {
      throw new ConvexError("La orden está anulada: sus cobros quedan como constancia. Registra la devolución en Finanzas.");
    }
    const previousPayments = order.payments ?? [];
    const nextPayments = args.payments;
    const previousById = new Map(previousPayments.map((payment) => [payment.id, payment]));
    const nextById = new Map(nextPayments.map((payment) => [payment.id, payment]));
    // Un pago editado (mismo id, otros datos) se trata como quitado + agregado
    const isChanged = (a: (typeof previousPayments)[number], b: (typeof previousPayments)[number]) =>
      a.amount !== b.amount || a.method !== b.method || a.bankId !== b.bankId ||
      a.networkId !== b.networkId || a.date !== b.date;
    const addedPayments = nextPayments.filter((payment) => {
      const prev = previousById.get(payment.id);
      return !prev || isChanged(prev, payment);
    });
    const removedPayments = previousPayments.filter((payment) => {
      const next = nextById.get(payment.id);
      return !next || isChanged(payment, next);
    });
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
      const { total, paid } = await getOrderTotals(ctx, order, order.items ?? [], nextPayments);
      if (money.compare(paid, total) > 0) {
        throw new ConvexError(`Los pagos (${money.format(paid)}) superan el total de la orden (${money.format(total)}).`);
      }
    }

    // Reverse finance transactions for removed payments
    for (const payment of removedPayments) {
      const tx = await ctx.db
        .query("finance_transactions")
        .withIndex("by_org_and_sourceModule", (q) =>
          q.eq("orgId", order.orgId).eq("sourceModule", "ordenes")
        )
        .filter((q) =>
          q.and(
            q.eq(q.field("paymentId"), payment.id),
            q.eq(q.field("sourceId"), String(order._id)),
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
    await syncCredit(ctx, order, order.items ?? [], nextPayments);
    // auto finance movements
    for (const payment of addedPayments) {
      await ctx.runMutation(internal.finances.recordAutomaticPayment, {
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
        bankId: payment.method === "Transferencia" ? payment.bankId : undefined,
        paymentNetworkId: payment.method === "Tarjeta" ? payment.networkId : undefined,
        grossAmount: payment.method === "Tarjeta" ? payment.amount : undefined,
        confirmedAt: payment.date,
      });
    }

    await logOrder(ctx, order, [
      ...removedPayments.map((payment) => ({ kind: "pago" as const, text: `Se quitó el cobro de ${money.format(payment.amount)} (${payment.method})`, ref: payment.id })),
      ...addedPayments.map((payment) => ({ kind: "pago" as const, text: `Cobro de ${money.format(payment.amount)} (${payment.method})`, ref: payment.id })),
    ]);
  },
});

export const createCotizacion = mutation({
  args: {
    orgId: v.id("organizations"),
    clientId: v.id("clients"),
    vehicleId: v.optional(v.id("vehicles")),
    symptoms: v.optional(v.string()),
    inspection: v.optional(v.string()),
    mileage: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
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
    await logOrder(ctx, { _id: orderId, orgId: args.orgId }, [{ kind: "creada", text: "Cotización creada" }]);
    return orderId;
  },
});

export const convertToOrden = mutation({
  args: { id: v.id("work_orders") },
  handler: async (ctx, args) => {
    const { doc: cotizacion } = await requireDocAccess(ctx, "work_orders", args.id);
    if (!cotizacion) throw new ConvexError("Cotización no encontrada");
    if (cotizacion.kind !== "cotizacion") throw new ConvexError("Este documento ya es una ODT");
    if (!cotizacion.vehicleId) throw new ConvexError("Añade el vehículo antes de convertirla en orden de trabajo.");
    const now = Date.now();
    await ctx.db.patch(args.id, { kind: "orden", statusChangedAt: now, updatedAt: now });
    await logOrder(ctx, cotizacion, [{ kind: "estado", text: "La cotización pasó a orden de trabajo" }]);
    return args.id;
  },
});

export const remove = mutation({
  args: {
    id: v.id("work_orders"),
  },
  handler: async (ctx, args) => {
    const { doc: order } = await requireDocAccess(ctx, "work_orders", args.id);
    if (!order) throw new ConvexError("Orden no encontrada");
    if (order.facturacionStatus === "enviada" || order.facturacionStatus === "enviando") {
      throw new ConvexError("No se puede eliminar una orden facturada o en proceso de facturación.");
    }
    // Eliminarla reversaría los cobros: si la devolución ya se registró a mano, saldría dos veces
    if (order.status === "Cancelada" && (order.payments?.length ?? 0) > 0) {
      throw new ConvexError("La orden anulada tiene cobros: se conserva como constancia y no se puede eliminar.");
    }
    const txs = await ctx.db
      .query("finance_transactions")
      .withIndex("by_org_and_sourceModule", (q) =>
        q.eq("orgId", order.orgId).eq("sourceModule", "ordenes")
      )
      .filter((q) =>
        q.and(
          q.eq(q.field("sourceId"), String(order._id)),
          q.eq(q.field("status"), "Confirmada"),
        )
      )
      .collect();
    for (const tx of txs.filter(isLiveTransaction)) {
      await ctx.runMutation(internal.finances.reverseTransaction, { transactionId: tx._id });
    }
    // Restaurar stock solo si estaba en fase activa (no Pendiente ni Cancelada)
    if (isStockActive(order.status)) {
      await applyStockDelta(ctx, order.items ?? [], [], orderOrigin(order));
    }
    for (const event of await ctx.db.query("work_order_events").withIndex("by_order", (q) => q.eq("orderId", args.id)).collect()) {
      await ctx.db.delete(event._id);
    }
    await ctx.db.delete(args.id);
    // La orden histórica vuelve a quedar sin reemplazo (el número puede reutilizarse)
    if (order.legacyNumber) {
      const legacy = await ctx.db.query("legacy_orders").withIndex("by_org_number", (q) => q.eq("orgId", order.orgId).eq("number", order.legacyNumber!)).first();
      if (legacy) await ctx.db.patch(legacy._id, { replacedBy: undefined });
    }
  },
});
