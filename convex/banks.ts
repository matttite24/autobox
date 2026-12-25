import { mutation, query } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { requireOrgAccess, requireDocAccess, requireManager } from "./access";

function requireName(name: string) {
  const clean = name.trim();
  if (!clean) throw new ConvexError("El nombre es obligatorio.");
  return clean;
}

export const get = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return await ctx.db
      .query("banks")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .order("desc")
      .collect();
  },
});

export const create = mutation({
  args: {
    orgId: v.id("organizations"),
    name: v.string(),
    bankName: v.optional(v.string()),
    accountNumber: v.optional(v.string()),
    initialBalance: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireManager(ctx, args.orgId);
    const now = Date.now();
    const initialBalance = args.initialBalance ?? 0;
    if (!Number.isFinite(initialBalance)) throw new ConvexError("El saldo inicial no es válido.");
    return await ctx.db.insert("banks", {
      orgId: args.orgId,
      name: requireName(args.name),
      bankName: args.bankName,
      accountNumber: args.accountNumber,
      initialBalance,
      currentBalance: initialBalance,
      status: "Activo",
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const updateStatus = mutation({
  args: {
    id: v.id("banks"),
    status: v.union(v.literal("Activo"), v.literal("Inactivo")),
  },
  handler: async (ctx, args) => {
    const { access } = await requireDocAccess(ctx, "banks", args.id);
    await requireManager(ctx, access.membership.orgId);
    return await ctx.db.patch(args.id, {
      status: args.status,
      updatedAt: Date.now(),
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("banks"),
    name: v.string(),
    bankName: v.optional(v.string()),
    accountNumber: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { access } = await requireDocAccess(ctx, "banks", args.id);
    await requireManager(ctx, access.membership.orgId);
    return await ctx.db.patch(args.id, {
      name: requireName(args.name),
      ...(args.bankName !== undefined ? { bankName: args.bankName.trim() || undefined } : {}),
      accountNumber: args.accountNumber,
      updatedAt: Date.now(),
    });
  },
});
