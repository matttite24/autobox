/** Registro y límite de las consultas del asistente. */
import { MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { ConvexError, v } from "convex/values";
import { components } from "./_generated/api";
import { internalMutation, query } from "./_generated/server";
import { requireOrgAccess } from "./access";
import { connectionWorkshop, NO_WORKSHOP } from "./mcpAccess";

export const limiter = new RateLimiter(components.rateLimiter, {
  mcpTool: { kind: "token bucket", rate: 60, period: MINUTE, capacity: 60 },
});

export const record = internalMutation({
  args: { userId: v.id("users"), clientId: v.optional(v.string()), tool: v.string(), ref: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const workshop = await connectionWorkshop(ctx, args.userId, args.clientId);
    if (!workshop) throw new ConvexError(NO_WORKSHOP);
    const { ok } = await limiter.limit(ctx, "mcpTool", { key: `${args.userId}:${args.clientId}` });
    if (!ok) throw new ConvexError("Demasiadas consultas seguidas. Espera un minuto y vuelve a intentarlo.");
    await ctx.db.insert("mcpLog", { orgId: workshop.orgId, userId: args.userId, tool: args.tool, ref: args.ref?.slice(0, 80) || undefined, at: Date.now() });
  },
});

/** Las últimas consultas al taller, para Ajustes → Claude. */
export const recent = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    const { membership } = await requireOrgAccess(ctx, orgId);
    if (membership.role === "member") return [];
    const rows = await ctx.db.query("mcpLog").withIndex("by_org_and_at", (q) => q.eq("orgId", orgId)).order("desc").take(30);
    return rows.map((r) => ({ id: r._id, tool: r.tool, ref: r.ref, at: r.at }));
  },
});
