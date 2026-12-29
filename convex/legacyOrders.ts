/** Órdenes del sistema anterior. Solo se consultan: nada aquí toca stock, caja, numeración ni facturación. */
import { normalizeSearch, searchMatcher } from "./lib/searchText";
import { internal } from "./_generated/api";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type QueryCtx } from "./_generated/server";
import { requireDocAccess, requireOrgAccess } from "./access";
import { applyChanges, updateLegacySummary } from "./lib/legacySummary";

const MAX = 6000;
// Coincidencias que se leen del índice antes de decidir si hay que recorrer todo el historial
const INDEX_SCAN = 200;

async function requireOwner(ctx: QueryCtx, orgId: Id<"organizations">) {
  const { membership } = await requireOrgAccess(ctx, orgId);
  if (membership.role !== "owner") throw new ConvexError("Solo el propietario puede hacer esto.");
}

/** Lo que necesita una fila; el detalle se pide al abrirla. */
const row = (o: Doc<"legacy_orders">) => ({
  _id: o._id,
  number: o.number,
  date: o.date,
  status: o.status,
  closed: o.closed,
  customerName: o.customerName,
  vehicleName: o.vehicleName,
  plate: o.plate,
  total: o.total,
  paid: o.paid,
  replacedBy: o.replacedBy,
});

export type LegacyRow = ReturnType<typeof row>;

/** Una página de la lista: lee solo hasta la página pedida. Los totales salen de `summary`. */
export const page = query({
  args: {
    orgId: v.id("organizations"),
    closed: v.optional(v.boolean()),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
    page: v.number(),
    size: v.number(),
  },
  handler: async (ctx, { orgId, closed, from, to, page, size }) => {
    await requireOrgAccess(ctx, orgId);
    const start = from ?? 0;
    const end = to ?? Number.MAX_SAFE_INTEGER;
    const pageSize = Math.min(Math.max(Math.floor(size), 1), 100);
    const skip = (Math.max(Math.floor(page), 1) - 1) * pageSize;
    const source =
      closed === undefined
        ? ctx.db.query("legacy_orders").withIndex("by_org_date", (q) => q.eq("orgId", orgId).gte("date", start).lt("date", end))
        : ctx.db.query("legacy_orders").withIndex("by_org_closed_date", (q) => q.eq("orgId", orgId).eq("closed", closed).gte("date", start).lt("date", end));
    const orders = await source.order("desc").take(Math.min(skip + pageSize, MAX));
    return orders.slice(skip).map(row);
  },
});

/** Conteo por día; `null` mientras no se haya armado (ver `buildSummary`). */
export const summary = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireOrgAccess(ctx, orgId);
    return (await ctx.db.query("legacy_summaries").withIndex("by_org", (q) => q.eq("orgId", orgId)).first())?.days ?? null;
  },
});

/** Lee todo el historial una sola vez para armar el conteo. */
export const buildSummary = mutation({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireOrgAccess(ctx, orgId);
    if (await ctx.db.query("legacy_summaries").withIndex("by_org", (q) => q.eq("orgId", orgId)).first()) return;
    const orders = await ctx.db.query("legacy_orders").withIndex("by_org_date", (q) => q.eq("orgId", orgId)).take(MAX);
    const days = applyChanges([], orders.map((o) => ({ date: o.date, closed: o.closed, by: 1 as const })));
    await ctx.db.insert("legacy_summaries", { orgId, days });
  },
});

/** Anota una sola vez en cada vehículo su última visita del sistema anterior (lo ya importado). */
export const dateVehicles = mutation({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireOrgAccess(ctx, orgId);
    const summary = await ctx.db.query("legacy_summaries").withIndex("by_org", (q) => q.eq("orgId", orgId)).first();
    if (summary?.vehiclesDated) return;
    const orders = await ctx.db.query("legacy_orders").withIndex("by_org_date", (q) => q.eq("orgId", orgId)).take(MAX);
    const last = new Map<Id<"vehicles">, number>();
    for (const o of orders) if (o.vehicleId) last.set(o.vehicleId, Math.max(last.get(o.vehicleId) ?? 0, o.date));
    for (const [vehicleId, date] of last) {
      if (await ctx.db.get(vehicleId)) await ctx.db.patch(vehicleId, { legacyVisit: date });
    }
    if (summary) await ctx.db.patch(summary._id, { vehiclesDated: true });
    else {
      const days = applyChanges([], orders.map((o) => ({ date: o.date, closed: o.closed, by: 1 as const })));
      await ctx.db.insert("legacy_summaries", { orgId, days, vehiclesDated: true });
    }
  },
});

type Searchable = Pick<Doc<"legacy_orders">, "number" | "customerName" | "vehicleName" | "plate" | "items" | "reason" | "notes">;

const searchText = (o: Searchable) =>
  // Permite buscar por repuesto, servicio o nota sin mandar el detalle completo
  [o.number, o.customerName, o.vehicleName, o.plate, ...o.items.map((i) => i.name), o.reason, o.notes].filter(Boolean).join(" ");

/** Lo que se guarda para el índice: cada palabra una vez y la placa también sin guion. */
const indexText = (o: Searchable) =>
  [...new Set(normalizeSearch(`${searchText(o)} ${o.plate.replace(/[^a-zA-Z0-9]/g, "")}`).split(" "))].join(" ");

/** Una sola vez tras publicar: llena el texto de búsqueda de lo ya importado. Se encadena hasta terminar. */
export const backfillSearchText = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args) => {
    const result = await ctx.db.query("legacy_orders").paginate({ numItems: 200, cursor: args.cursor ?? null });
    for (const o of result.page) {
      if (o.searchText === undefined) await ctx.db.patch(o._id, { searchText: indexText(o) });
    }
    if (!result.isDone) await ctx.scheduler.runAfter(0, internal.legacyOrders.backfillSearchText, { cursor: result.continueCursor });
  },
});

/**
 * Búsqueda por texto; envía solo la página que se ve. Primero el índice; recorre todo el historial solo si
 * no encuentra nada o se pide con `deep` (trozos de palabra). `partial` avisa de que pueden faltar.
 */
export const search = query({
  args: {
    orgId: v.id("organizations"),
    term: v.string(),
    closed: v.optional(v.boolean()),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
    page: v.number(),
    size: v.number(),
    deep: v.optional(v.boolean()),
  },
  handler: async (ctx, { orgId, term, closed, from, to, page, size, deep }) => {
    await requireOrgAccess(ctx, orgId);
    const matches = searchMatcher(term);
    const select = (orders: Doc<"legacy_orders">[]) =>
      orders.filter((o) => (closed === undefined || o.closed === closed) && o.date >= (from ?? 0) && o.date < (to ?? Number.MAX_SAFE_INTEGER) && matches(searchText(o), o.plate));
    let found: Doc<"legacy_orders">[] = [];
    if (!deep) {
      const indexed = await ctx.db
        .query("legacy_orders")
        .withSearchIndex("search_text", (q) => q.search("searchText", normalizeSearch(term)).eq("orgId", orgId))
        .take(INDEX_SCAN);
      // El índice ordena por parecido; la lista va de la más reciente a la más antigua
      found = select(indexed).sort((a, b) => b.date - a.date);
    }
    const partial = found.length > 0;
    if (!partial) {
      found = select(
        await ctx.db
          .query("legacy_orders")
          .withIndex("by_org_date", (q) => q.eq("orgId", orgId).gte("date", from ?? 0).lt("date", to ?? Number.MAX_SAFE_INTEGER))
          .order("desc")
          .take(MAX),
      );
    }
    const pageSize = Math.min(Math.max(Math.floor(size), 1), 100);
    const skip = (Math.max(Math.floor(page), 1) - 1) * pageSize;
    return { rows: found.slice(skip, skip + pageSize).map(row), total: found.length, partial };
  },
});

/** Todo el historial: solo se pide al importar, para no repetir órdenes. */
export const list = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireOrgAccess(ctx, orgId);
    const orders = await ctx.db.query("legacy_orders").withIndex("by_org_date", (q) => q.eq("orgId", orgId)).order("desc").take(MAX);
    return orders.map(row);
  },
});

export const byClient = query({
  args: { clientId: v.id("clients") },
  handler: async (ctx, { clientId }) => {
    if (!(await ctx.db.get(clientId))) return [];
    await requireDocAccess(ctx, "clients", clientId);
    return (await ctx.db.query("legacy_orders").withIndex("by_client", (q) => q.eq("clientId", clientId)).order("desc").take(300)).map(row);
  },
});

export const byVehicle = query({
  args: { vehicleId: v.id("vehicles") },
  handler: async (ctx, { vehicleId }) => {
    if (!(await ctx.db.get(vehicleId))) return [];
    await requireDocAccess(ctx, "vehicles", vehicleId);
    return (await ctx.db.query("legacy_orders").withIndex("by_vehicle", (q) => q.eq("vehicleId", vehicleId)).order("desc").take(300)).map(row);
  },
});

export const get = query({
  args: { id: v.id("legacy_orders") },
  handler: async (ctx, { id }) => (await requireDocAccess(ctx, "legacy_orders", id)).doc,
});

const order = v.object({
  number: v.string(),
  date: v.number(),
  completedAt: v.optional(v.number()),
  status: v.string(),
  closed: v.boolean(),
  type: v.optional(v.string()),
  customerName: v.string(),
  clientId: v.optional(v.id("clients")),
  vehicleId: v.optional(v.id("vehicles")),
  plate: v.string(),
  vehicleName: v.string(),
  mileage: v.optional(v.number()),
  total: v.number(),
  paid: v.number(),
  items: v.array(v.object({ kind: v.union(v.literal("service"), v.literal("part")), name: v.string(), quantity: v.number(), unit: v.string(), unitPrice: v.number() })),
  reason: v.optional(v.string()),
  notes: v.optional(v.string()),
  contract: v.optional(v.string()),
});

/** Crea o actualiza por número: importar dos veces el mismo archivo no duplica. */
export const importBatch = mutation({
  args: { orgId: v.id("organizations"), orders: v.array(order) },
  handler: async (ctx, { orgId, orders }) => {
    await requireOwner(ctx, orgId);
    if (orders.length > 200) throw new ConvexError("Envía como máximo 200 órdenes por lote.");
    let created = 0;
    let updated = 0;
    const changes: Parameters<typeof updateLegacySummary>[2] = [];
    for (const data of orders) {
      for (const id of [data.clientId, data.vehicleId]) {
        if (id && (await ctx.db.get(id))?.orgId !== orgId) throw new ConvexError(`${data.number}: el cliente o vehículo no es de este taller.`);
      }
      const current = await ctx.db.query("legacy_orders").withIndex("by_org_number", (q) => q.eq("orgId", orgId).eq("number", data.number)).first();
      if (current) {
        // Lo que se anotó en la app (reemplazo y factura) no viene en el archivo
        const { replacedBy, facturacionStatus, facturacionLabel, facturacionCuentaId, facturacionCuenta } = current;
        await ctx.db.replace(current._id, { ...data, orgId, replacedBy, facturacionStatus, facturacionLabel, facturacionCuentaId, facturacionCuenta, searchText: indexText(data) });
        changes.push({ date: current.date, closed: current.closed, by: -1 });
        updated += 1;
      } else {
        await ctx.db.insert("legacy_orders", { ...data, orgId, searchText: indexText(data) });
        created += 1;
      }
      changes.push({ date: data.date, closed: data.closed, by: 1 });
      if (data.vehicleId) {
        const vehicle = (await ctx.db.get(data.vehicleId))!;
        if (data.date > (vehicle.legacyVisit ?? 0)) await ctx.db.patch(vehicle._id, { legacyVisit: data.date });
      }
    }
    await updateLegacySummary(ctx, orgId, changes);
    return { created, updated };
  },
});

/** Marca que el trabajo siguió en una orden nueva; sin número, quita la marca. */
export const markReplaced = mutation({
  args: { id: v.id("legacy_orders"), orderNumber: v.optional(v.number()) },
  handler: async (ctx, { id, orderNumber }) => {
    const { doc } = await requireDocAccess(ctx, "legacy_orders", id);
    if (orderNumber !== undefined) {
      const found = await ctx.db.query("work_orders").withIndex("by_org_number", (q) => q.eq("orgId", doc.orgId).eq("number", orderNumber)).first();
      if (!found) throw new ConvexError(`No existe la orden #${orderNumber}.`);
    }
    await ctx.db.patch(id, { replacedBy: orderNumber });
  },
});

/** Deshace la importación por tandas. Devuelve cuántas borró; se repite hasta que sea 0. */
export const removeBatch = mutation({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireOwner(ctx, orgId);
    const orders = await ctx.db.query("legacy_orders").withIndex("by_org_number", (q) => q.eq("orgId", orgId))
      // Las facturadas se conservan: al reimportarlas no se podrían volver a facturar por error
      .filter((q) => q.and(q.neq(q.field("facturacionStatus"), "enviada"), q.neq(q.field("facturacionStatus"), "enviando")))
      .take(300);
    for (const o of orders) {
      await ctx.db.delete(o._id);
      if (o.vehicleId && (await ctx.db.get(o.vehicleId))) await ctx.db.patch(o.vehicleId, { legacyVisit: undefined });
    }
    await updateLegacySummary(ctx, orgId, orders.map((o) => ({ date: o.date, closed: o.closed, by: -1 as const })));
    return orders.length;
  },
});

/** Las históricas a veces no quedaron enlazadas con un cliente y hace falta para facturarlas. */
export const setClient = mutation({
  args: { id: v.id("legacy_orders"), clientId: v.id("clients") },
  handler: async (ctx, { id, clientId }) => {
    const { doc } = await requireDocAccess(ctx, "legacy_orders", id);
    if ((await ctx.db.get(clientId))?.orgId !== doc.orgId) throw new ConvexError("El cliente no es de este taller.");
    if (doc.facturacionStatus === "enviada" || doc.facturacionStatus === "enviando") throw new ConvexError("La orden ya está facturada.");
    await ctx.db.patch(id, { clientId });
  },
});
