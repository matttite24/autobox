import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import { requireOrgAccess, requireDocAccess } from "./access";

const kindValidator = v.union(
  v.literal("orden"),
  v.literal("cotizacion"),
  v.literal("venta"),
  v.literal("etiqueta"),
  v.literal("ticket"),
  v.literal("custom")
);

const VALID_KINDS = ["orden", "cotizacion", "venta", "etiqueta", "ticket", "custom"];

export const list = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return await ctx.db
      .query("document_templates")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .collect();
  },
});

export const getById = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    // El id viene de la URL: puede no ser un id válido de esta tabla.
    const id = ctx.db.normalizeId("document_templates", args.id);
    if (!id) return null;
    const doc = await ctx.db.get(id);
    if (!doc) return null;
    await requireOrgAccess(ctx, doc.orgId);
    return doc;
  },
});

export const create = mutation({
  args: {
    orgId: v.id("organizations"),
    name: v.string(),
    kind: kindValidator,
    blocks: v.string(),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const now = Date.now();
    return await ctx.db.insert("document_templates", {
      orgId: args.orgId,
      name: args.name.trim() || "Plantilla nueva",
      kind: args.kind,
      blocks: args.blocks,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("document_templates"),
    name: v.optional(v.string()),
    kind: v.optional(kindValidator),
    blocks: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireDocAccess(ctx, "document_templates", args.id);
    await ctx.db.patch(args.id, {
      ...(args.name !== undefined ? { name: args.name.trim() || "Plantilla" } : {}),
      ...(args.kind !== undefined ? { kind: args.kind } : {}),
      ...(args.blocks !== undefined ? { blocks: args.blocks } : {}),
      updatedAt: Date.now(),
    });
  },
});

export const duplicate = mutation({
  args: { id: v.id("document_templates") },
  handler: async (ctx, args) => {
    const { doc } = await requireDocAccess(ctx, "document_templates", args.id);
    const now = Date.now();
    return await ctx.db.insert("document_templates", {
      orgId: doc.orgId,
      name: `${doc.name} (copia)`,
      kind: doc.kind,
      blocks: doc.blocks,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const remove = mutation({
  args: { id: v.id("document_templates") },
  handler: async (ctx, args) => {
    await requireDocAccess(ctx, "document_templates", args.id);
    await ctx.db.delete(args.id);
  },
});

// Migra las plantillas guardadas en organization_settings.blockTemplates (string
// JSON legacy) a la tabla document_templates. Idempotente: no hace nada si la
// tabla ya tiene plantillas, y limpia el campo legacy al terminar.
export const migrateLegacy = mutation({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);

    const existing = await ctx.db
      .query("document_templates")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .first();
    if (existing) return { migrated: 0 };

    const settings = await ctx.db
      .query("organization_settings")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .first();
    if (!settings?.blockTemplates) return { migrated: 0 };

    let parsed: unknown;
    try {
      parsed = JSON.parse(settings.blockTemplates);
    } catch {
      return { migrated: 0 };
    }
    if (!Array.isArray(parsed)) return { migrated: 0 };

    const now = Date.now();
    let migrated = 0;
    for (const tpl of parsed) {
      if (!tpl || typeof tpl !== "object") continue;
      const { name, kind, blocks } = tpl as { name?: unknown; kind?: unknown; blocks?: unknown };
      if (typeof name !== "string" || !Array.isArray(blocks)) continue;
      await ctx.db.insert("document_templates", {
        orgId: args.orgId,
        name,
        kind: (typeof kind === "string" && VALID_KINDS.includes(kind) ? kind : "custom") as
          | "orden" | "cotizacion" | "venta" | "etiqueta" | "ticket" | "custom",
        blocks: JSON.stringify(blocks),
        createdAt: now,
        updatedAt: now,
      });
      migrated++;
    }

    await ctx.db.patch(settings._id, { blockTemplates: undefined });
    return { migrated };
  },
});
