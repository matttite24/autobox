import { internalMutation, mutation, query } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { requireOrgAccess, requireDocAccess } from "./access";
import { internal } from "./_generated/api";
import { buildSearchText, searchMatcher, normalizeSearch } from "./lib/searchText";
import * as money from "./lib/money";

const serviceSearchText = (service: { name: string; description?: string; billingType?: string }) =>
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
    const found = (await ctx.db.query("services").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).order("desc").take(MAX_SERVICES))
      .filter((service) => service.status === "Activo" && matches(serviceSearchText(service)));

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

export const create = mutation({
  args: {
    orgId: v.id("organizations"),
    name: v.string(),
    description: v.optional(v.string()),
    billingType: v.union(v.literal("unit"), v.literal("hour")),
    salePrice: v.number(),
    costPrice: v.number(),
    status: v.union(v.literal("Activo"), v.literal("Inactivo")),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    assertValidService(args);
    const now = Date.now();
    return await ctx.db.insert("services", {
      ...args,
      name: args.name.trim(),
      salePrice: money.round(args.salePrice),
      costPrice: money.round(args.costPrice),
      searchText: serviceSearchText(args),
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("services"),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    billingType: v.optional(v.union(v.literal("unit"), v.literal("hour"))),
    salePrice: v.optional(v.number()),
    costPrice: v.optional(v.number()),
    status: v.optional(v.union(v.literal("Activo"), v.literal("Inactivo"))),
  },
  handler: async (ctx, args) => {
    const { doc: current } = await requireDocAccess(ctx, "services", args.id);
    const { id, ...updates } = args;
    assertValidService(updates);
    return await ctx.db.patch(id, {
      ...updates,
      ...(updates.name !== undefined ? { name: updates.name.trim() } : {}),
      ...(updates.salePrice !== undefined ? { salePrice: money.round(updates.salePrice) } : {}),
      ...(updates.costPrice !== undefined ? { costPrice: money.round(updates.costPrice) } : {}),
      searchText: serviceSearchText({ ...current, ...updates }),
      updatedAt: Date.now(),
    });
  },
});

export const remove = mutation({
  args: {
    id: v.id("services"),
  },
  handler: async (ctx, args) => {
    await requireDocAccess(ctx, "services", args.id);
    return await ctx.db.delete(args.id);
  },
});
