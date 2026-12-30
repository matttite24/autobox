import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { v, ConvexError, type ObjectType } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { requireOrgAccess, requireDocAccess, requireManagerDoc } from "./access";
import { internal } from "./_generated/api";
import { buildSearchText, searchMatcher, normalizeSearch } from "./lib/searchText";
import * as money from "./lib/money";

export const serviceSearchText = (service: { name: string; description?: string; billingType?: string }) =>
  buildSearchText([service.name, service.description, service.billingType === "hour" ? "hora" : "unidad"]);


const MAX_SERVICES = 1000;

/** Nombre obligatorio y precios no negativos (lo que llega puede venir de cualquier cliente). */
function assertValidService(data: { name?: string; salePrice?: number; costPrice?: number }) {
  if (data.name !== undefined && !data.name.trim()) throw new ConvexError("El nombre del servicio es obligatorio.");
  for (const price of [data.salePrice, data.costPrice]) {
    if (price !== undefined && (!Number.isFinite(price) || price < 0)) throw new ConvexError("Los precios no pueden ser negativos.");
  }
}

export const get = query({
  args: {
    orgId: v.id("organizations"),
    billingType: v.optional(v.union(v.literal("unit"), v.literal("hour"))),
    status: v.optional(v.union(v.literal("Activo"), v.literal("Inactivo"))),
    searchTerm: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const term = normalizeSearch(args.searchTerm);

    let services: Doc<"services">[];
    if (term) {
      const matches = searchMatcher(term);
      services = (await ctx.db.query("services").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).order("desc").take(MAX_SERVICES))
        .filter((service) => matches(serviceSearchText(service)));
    } else {
      services = await ctx.db
        .query("services")
        .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
        .order("desc")
        .take(MAX_SERVICES);
    }

    return services.filter(
      (service) =>
        (!args.billingType || service.billingType === args.billingType) && (!args.status || service.status === args.status),
    );
  },
});

/** Dos servicios con el mismo nombre no se distinguen al añadirlos a una orden. */
async function assertUniqueName(ctx: Pick<QueryCtx, "db">, orgId: Id<"organizations">, name: string, selfId?: Id<"services">) {
  const wanted = normalizeSearch(name);
  const all = await ctx.db.query("services").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(MAX_SERVICES);
  if (all.some((service) => service._id !== selfId && normalizeSearch(service.name) === wanted)) {
    throw new ConvexError(`Ya existe un servicio llamado «${name.trim()}».`);
  }
}

/** Búsqueda de servicios activos: índice de texto y, si faltan resultados, subcadena en medio de palabra. */
export const searchActive = query({
  args: {
    orgId: v.id("organizations"),
    term: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const term = normalizeSearch(args.term);
    const limit = Math.min(Math.max(args.limit ?? 20, 1), 200);
    if (!term) return { items: [], hasMore: false, partial: false };

    const matches = searchMatcher(term);
    // Primero los que empiezan por lo escrito, luego los que lo llevan en el nombre y al final en la descripción
    const rank = (name: string) => (normalizeSearch(name).startsWith(term) ? 0 : matches(name) ? 1 : 2);
    const found = (await ctx.db.query("services").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).order("desc").take(MAX_SERVICES))
      .filter((service) => service.status === "Activo" && matches(serviceSearchText(service)))
      .sort((a, b) => rank(a.name) - rank(b.name));

    return { items: found.slice(0, limit), hasMore: found.length > limit, partial: false };
  },
});

/** Rellena `searchText` en servicios existentes. */
export const backfillSearchText = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args) => {
    const page = await ctx.db.query("services").paginate({ numItems: 200, cursor: args.cursor ?? null });
    let updated = 0;
    for (const service of page.page) {
      const searchText = serviceSearchText(service);
      if (service.searchText !== searchText) {
        await ctx.db.patch(service._id, { searchText });
        updated++;
      }
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.services.backfillSearchText, { cursor: page.continueCursor });
    }
    return { updated, isDone: page.isDone };
  },
});

const serviceArgs = {
  orgId: v.id("organizations"),
  name: v.string(),
  description: v.optional(v.string()),
  billingType: v.union(v.literal("unit"), v.literal("hour")),
  salePrice: v.number(),
  costPrice: v.number(),
  status: v.union(v.literal("Activo"), v.literal("Inactivo")),
};

/** Alta de un servicio. La usan la app y el asistente. */
export async function insertService(ctx: MutationCtx, args: ObjectType<typeof serviceArgs>) {
  assertValidService(args);
  await assertUniqueName(ctx, args.orgId, args.name);
  const now = Date.now();
  return await ctx.db.insert("services", {
    ...args,
    name: args.name.trim(),
    description: args.description?.trim() || undefined,
    salePrice: money.round(args.salePrice),
    costPrice: money.round(args.costPrice),
    searchText: serviceSearchText(args),
    createdAt: now,
    updatedAt: now,
  });
}

export const create = mutation({
  args: serviceArgs,
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return insertService(ctx, args);
  },
});

const serviceChanges = {
  id: v.id("services"),
  name: v.optional(v.string()),
  description: v.optional(v.string()),
  billingType: v.optional(v.union(v.literal("unit"), v.literal("hour"))),
  salePrice: v.optional(v.number()),
  costPrice: v.optional(v.number()),
  status: v.optional(v.union(v.literal("Activo"), v.literal("Inactivo"))),
};

/** Cambia un servicio del catálogo. La usan la app y el asistente. */
export async function patchService(ctx: MutationCtx, current: Doc<"services">, args: ObjectType<typeof serviceChanges>) {
  const { id, ...updates } = args;
  assertValidService(updates);
  // Solo si cambia: un repetido antiguo se puede seguir editando
  if (updates.name !== undefined && normalizeSearch(updates.name) !== normalizeSearch(current.name)) {
    await assertUniqueName(ctx, current.orgId, updates.name, id);
  }
  // Una descripción vacía la borra
  if (updates.description !== undefined) updates.description = updates.description.trim() || undefined;
  return await ctx.db.patch(id, {
    ...updates,
    ...(updates.name !== undefined ? { name: updates.name.trim() } : {}),
    ...(updates.salePrice !== undefined ? { salePrice: money.round(updates.salePrice) } : {}),
    ...(updates.costPrice !== undefined ? { costPrice: money.round(updates.costPrice) } : {}),
    searchText: serviceSearchText({ ...current, ...updates }),
    updatedAt: Date.now(),
  });
}

export const update = mutation({
  args: serviceChanges,
  handler: async (ctx, args) => patchService(ctx, (await requireDocAccess(ctx, "services", args.id)).doc, args),
});

export const remove = mutation({
  args: {
    id: v.id("services"),
  },
  handler: async (ctx, args) => {
    await requireManagerDoc(ctx, "services", args.id, "Solo el propietario o un administrador puede eliminar servicios.");
    return await ctx.db.delete(args.id);
  },
});
