import { mutation, query } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { requireOrgAccess, requireDocAccess, requireManager } from "./access";

function validNetwork(name: string, commissionRate: number) {
  if (!name.trim()) throw new ConvexError("El nombre es obligatorio.");
  if (!(commissionRate >= 0 && commissionRate < 100)) throw new ConvexError("La comisión debe estar entre 0 y 100.");
  return name.trim();
}

export const get = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return await ctx.db
      .query("payment_networks")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .order("desc")
      .collect();
  },
});

export const create = mutation({
  args: {
    orgId: v.id("organizations"),
    name: v.string(),
    alias: v.optional(v.string()),
    commissionRate: v.number(),
  },
  handler: async (ctx, args) => {
    await requireManager(ctx, args.orgId);
    const now = Date.now();
    return await ctx.db.insert("payment_networks", {
      orgId: args.orgId,
      name: validNetwork(args.name, args.commissionRate),
      alias: args.alias,
      commissionRate: args.commissionRate,
      status: "Activo",
      currentBalance: 0,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("payment_networks"),
    name: v.string(),
    alias: v.optional(v.string()),
    commissionRate: v.number(),
  },
  handler: async (ctx, args) => {
    const { access } = await requireDocAccess(ctx, "payment_networks", args.id);
    await requireManager(ctx, access.membership.orgId);
    return await ctx.db.patch(args.id, {
      name: validNetwork(args.name, args.commissionRate),
      alias: args.alias,
      commissionRate: args.commissionRate,
      updatedAt: Date.now(),
    });
  },
});

export const updateStatus = mutation({
  args: {
    id: v.id("payment_networks"),
    status: v.union(v.literal("Activo"), v.literal("Inactivo")),
  },
  handler: async (ctx, args) => {
    const { doc, access } = await requireDocAccess(ctx, "payment_networks", args.id);
    await requireManager(ctx, access.membership.orgId);
    // Inactiva no se puede liquidar: el saldo quedaría atrapado
    if (args.status === "Inactivo" && (doc.currentBalance ?? 0) !== 0) throw new ConvexError("Liquida el saldo pendiente antes de desactivarla.");
    return await ctx.db.patch(args.id, {
      status: args.status,
      updatedAt: Date.now(),
    });
  },
});
