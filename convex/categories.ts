import { query, mutation, type MutationCtx } from "./_generated/server";
import { v, ConvexError, type ObjectType } from "convex/values";
import { requireOrgAccess, requireDocAccess, requireManagerDoc } from "./access";

/** Si algún producto usa la categoría (basta con encontrar uno). */
export const inUse = query({
  args: { id: v.id("categories") },
  handler: async (ctx, args) => {
    const { doc } = await requireDocAccess(ctx, "categories", args.id);
    const product = await ctx.db.query("inventory").withIndex("by_category", (q) => q.eq("orgId", doc.orgId).eq("categoryId", doc._id)).first();
    return product !== null;
  },
});

export const list = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return await ctx.db
      .query("categories")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .collect();
  },
});

const categoryArgs = {
  orgId: v.id("organizations"),
  name: v.string(),
  parentId: v.optional(v.id("categories")),
};

/** Alta de una categoría. La usan la app y el asistente. */
export async function insertCategory(ctx: MutationCtx, args: ObjectType<typeof categoryArgs>) {
  const name = args.name.trim();
  if (!name) throw new ConvexError("El nombre de la categoría es obligatorio.");
  if (args.parentId) {
    const parent = await ctx.db.get(args.parentId);
    if (!parent || parent.orgId !== args.orgId) throw new ConvexError("La categoría padre no pertenece a esta organización.");
    if (parent.parentId) throw new ConvexError("Solo se admiten dos niveles de categorías.");
  }
  return await ctx.db.insert("categories", { ...args, name });
}

export const create = mutation({
  args: categoryArgs,
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return insertCategory(ctx, args);
  },
});

export const update = mutation({
  args: {
    id: v.id("categories"),
    name: v.string(),
    // `null` la convierte en categoría principal
    parentId: v.optional(v.union(v.id("categories"), v.null())),
  },
  handler: async (ctx, args) => {
    const { doc: current } = await requireDocAccess(ctx, "categories", args.id);
    const name = args.name.trim();
    if (!name) throw new ConvexError("El nombre de la categoría es obligatorio.");
    if (args.parentId) {
      if (args.parentId === args.id) throw new ConvexError("Una categoría no puede ser su propia subcategoría.");
      const parent = await ctx.db.get(args.parentId);
      if (!parent || parent.orgId !== current.orgId) throw new ConvexError("La categoría padre no pertenece a esta organización.");
      if (parent.parentId) throw new ConvexError("Solo se admiten dos niveles de categorías.");
      // Una categoría que ya tiene subcategorías no puede pasar a ser hija de otra (serían tres niveles)
      const child = await ctx.db.query("categories").withIndex("by_parent", (q) => q.eq("orgId", current.orgId).eq("parentId", args.id)).first();
      if (child) throw new ConvexError("Esta categoría tiene subcategorías: no puede ser subcategoría de otra.");
    }
    const { id, parentId } = args;
    return await ctx.db.patch(id, { name, ...(parentId !== undefined ? { parentId: parentId ?? undefined } : {}) });
  },
});

export const remove = mutation({
  args: {
    id: v.id("categories"),
  },
  handler: async (ctx, args) => {
    const { doc: category } = await requireManagerDoc(ctx, "categories", args.id, "Solo el propietario o un administrador puede eliminar categorías.");
    if (!category) {
      throw new ConvexError("Categoría no encontrada.");
    }

    // Check if there are inventory items using this category
    const items = await ctx.db
      .query("inventory")
      .withIndex("by_category", (q) => q.eq("orgId", category.orgId).eq("categoryId", args.id))
      .first();

    if (items) {
      throw new ConvexError("No puedes eliminar una categoría en uso por el inventario.");
    }
    const child = await ctx.db.query("categories").withIndex("by_parent", (q) => q.eq("orgId", category.orgId).eq("parentId", args.id)).first();
    if (child) throw new ConvexError("No puedes eliminar una categoría que tiene subcategorías.");

    return await ctx.db.delete(args.id);
  },
});
