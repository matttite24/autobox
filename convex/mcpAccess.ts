import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { components } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";

/** Pueden conectar el asistente el propietario y los administradores; los permisos de dinero y facturar, solo el propietario. */
async function managerMembership(ctx: QueryCtx, userId: Id<"users">, orgId: Id<"organizations">) {
  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_user_org", (q) => q.eq("userId", userId).eq("orgId", orgId))
    .first();
  return membership && membership.role !== "member" ? membership : null;
}

async function isOwner(ctx: QueryCtx, userId: Id<"users">, orgId: Id<"organizations">) {
  return (await managerMembership(ctx, userId, orgId))?.role === "owner";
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
    if (!(await managerMembership(ctx, userId, args.orgId))) {
      throw new ConvexError("Solo el propietario o un administrador puede conectar el asistente.");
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
export async function connectionWorkshop(ctx: QueryCtx, userId: Id<"users">, clientId: string | undefined) {
  if (!clientId) return null;
  const connection = await byConnection(ctx, userId, clientId);
  if (!connection) return null;
  const membership = await managerMembership(ctx, userId, connection.orgId);
  const org = membership && (await ctx.db.get(connection.orgId));
  return org ? { orgId: org._id, name: org.name, role: membership.role } : null;
}

export const NO_WORKSHOP = "Esta conexión no tiene un taller autorizado. Vuelve a conectar Autobox y elige el taller.";

/** Qué conexiones (por cliente OAuth) de la persona apuntan a este taller. */
export const workshopClients = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId || !(await managerMembership(ctx, userId, orgId))) return [];
    const rows = await ctx.db.query("mcpWorkshops").withIndex("by_user_and_client", (q) => q.eq("userId", userId)).take(100);
    return rows.filter((r) => r.orgId === orgId).map((r) => r.clientId);
  },
});

export const settingsOf = (ctx: QueryCtx, orgId: Id<"organizations">) =>
  ctx.db.query("mcpSettings").withIndex("by_org", (q) => q.eq("orgId", orgId)).unique();

/** Facturar desde el asistente está apagado hasta que el propietario lo active. */
export const invoicing = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId || !(await managerMembership(ctx, userId, orgId))) return false;
    return (await settingsOf(ctx, orgId))?.invoicing ?? false;
  },
});

export const setInvoicing = mutation({
  args: { orgId: v.id("organizations"), enabled: v.boolean() },
  handler: async (ctx, { orgId, enabled }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId || !(await isOwner(ctx, userId, orgId))) throw new ConvexError("Solo el propietario puede cambiar esto.");
    const current = await settingsOf(ctx, orgId);
    if (current) await ctx.db.patch(current._id, { invoicing: enabled });
    else await ctx.db.insert("mcpSettings", { orgId, invoicing: enabled });
  },
});

/** Registrar cobros y gastos desde el asistente está apagado hasta que el propietario lo active. */
export const moneyAllowed = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId || !(await managerMembership(ctx, userId, orgId))) return false;
    return (await settingsOf(ctx, orgId))?.money ?? false;
  },
});

export const setMoney = mutation({
  args: { orgId: v.id("organizations"), enabled: v.boolean() },
  handler: async (ctx, { orgId, enabled }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId || !(await isOwner(ctx, userId, orgId))) throw new ConvexError("Solo el propietario puede cambiar esto.");
    const current = await settingsOf(ctx, orgId);
    if (current) await ctx.db.patch(current._id, { money: enabled });
    else await ctx.db.insert("mcpSettings", { orgId, invoicing: false, money: enabled });
  },
});
