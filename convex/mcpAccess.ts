import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { components } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalQuery, mutation, type QueryCtx } from "./_generated/server";

/** Por ahora solo el propietario puede conectar el asistente. */
async function ownerMembership(ctx: QueryCtx, userId: Id<"users">, orgId: Id<"organizations">) {
  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_user_org", (q) => q.eq("userId", userId).eq("orgId", orgId))
    .first();
  return membership?.role === "owner" ? membership : null;
}

const byConnection = (ctx: QueryCtx, userId: Id<"users">, clientId: string) =>
  ctx.db
    .query("mcpWorkshops")
    .withIndex("by_user_and_client", (q) => q.eq("userId", userId).eq("clientId", clientId))
    .unique();

/**
 * Fija el taller de una conexión antes de autorizarla. El cliente OAuth se lee de la
 * solicitud en el servidor: la página solo indica cuál solicitud y cuál taller.
 */
export const chooseWorkshop = mutation({
  args: { requestId: v.string(), orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Inicia sesión para continuar.");
    if (!(await ownerMembership(ctx, userId, args.orgId))) {
      throw new ConvexError("Solo el propietario del taller puede conectar el asistente.");
    }
    const request = await ctx.runQuery(components.mcp.oauth.getAuthRequest, { requestId: args.requestId });
    if (!request || request.status !== "pending") {
      throw new ConvexError("La solicitud caducó. Vuelve a empezar desde Claude.");
    }
    const existing = await byConnection(ctx, userId, request.clientId);
    if (existing) await ctx.db.patch(existing._id, { orgId: args.orgId });
    else await ctx.db.insert("mcpWorkshops", { userId, clientId: request.clientId, orgId: args.orgId });
  },
});

/** Taller de una conexión. El rol se comprueba en cada llamada: perderlo corta el acceso. */
export const miTaller = internalQuery({
  args: { userId: v.id("users"), clientId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (!args.clientId) return null;
    const connection = await byConnection(ctx, args.userId, args.clientId);
    if (!connection) return null;
    const membership = await ownerMembership(ctx, args.userId, connection.orgId);
    const org = membership && (await ctx.db.get(connection.orgId));
    return org ? { taller: org.name, rol: membership.role } : null;
  },
});
