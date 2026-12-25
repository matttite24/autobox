import { query, mutation } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import { requireManager, requireOrgAccess } from "./access";
import { hashInvitationToken, INVITATION_DAYS, newInvitationToken, normalizeEmail } from "./lib/invitations";

const roleValidator = v.union(v.literal("admin"), v.literal("member"));

const TEAM_ONLY = "No tienes permisos para administrar el equipo";

export const listMembers = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    const { userId } = await requireOrgAccess(ctx, args.orgId);
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .collect();

    return await Promise.all(
      memberships.map(async (m) => {
        const user = await ctx.db.get(m.userId);
        return {
          membershipId: m._id,
          userId: m.userId,
          name: user?.name ?? null,
          email: user?.email ?? null,
          role: m.role,
          isMe: m.userId === userId,
        };
      })
    );
  },
});

export const listInvitations = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireManager(ctx, args.orgId, TEAM_ONLY);
    const rows = await ctx.db
      .query("invitations")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .collect();
    return rows.map((i) => ({ _id: i._id, email: i.email, role: i.role, createdAt: i.createdAt, expiresAt: i.tokenHash ? i.expiresAt : undefined }));
  },
});

/**
 * Crea una invitación y devuelve la clave de su enlace, que solo se entrega aquí. Nadie entra al taller sin ese
 * enlace y sin iniciar sesión con el correo invitado. Volver a invitar el mismo correo cambia el enlace.
 */
export const invite = mutation({
  args: { orgId: v.id("organizations"), email: v.string(), role: roleValidator },
  handler: async (ctx, args) => {
    const { userId, membership } = await requireManager(ctx, args.orgId, TEAM_ONLY);
    if (args.role === "admin" && membership.role !== "owner") {
      throw new ConvexError("Solo el propietario puede invitar administradores");
    }

    const email = normalizeEmail(args.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new ConvexError("Correo no válido");
    }

    const user = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", email))
      .first();
    if (user) {
      const existing = await ctx.db
        .query("memberships")
        .withIndex("by_user_org", (q) => q.eq("userId", user._id).eq("orgId", args.orgId))
        .first();
      if (existing) throw new ConvexError("Esa persona ya es parte del taller");
    }

    const token = newInvitationToken();
    const now = Date.now();
    const invitation = {
      role: args.role,
      invitedBy: userId,
      tokenHash: await hashInvitationToken(token),
      expiresAt: now + INVITATION_DAYS * 24 * 60 * 60 * 1000,
    };
    const pending = await ctx.db
      .query("invitations")
      .withIndex("by_org_and_email", (q) => q.eq("orgId", args.orgId).eq("email", email))
      .first();
    // Un administrador no puede sustituir la invitación de administrador que creó el propietario
    if (pending?.role === "admin" && membership.role !== "owner") {
      throw new ConvexError("Solo el propietario puede cambiar esta invitación");
    }
    if (pending) await ctx.db.patch(pending._id, invitation);
    else await ctx.db.insert("invitations", { orgId: args.orgId, email, createdAt: now, ...invitation });
    return { token };
  },
});

export const revokeInvitation = mutation({
  args: { invitationId: v.id("invitations") },
  handler: async (ctx, args) => {
    const inv = await ctx.db.get(args.invitationId);
    if (!inv) return;
    await requireManager(ctx, inv.orgId, TEAM_ONLY);
    await ctx.db.delete(inv._id);
  },
});

export const updateMemberRole = mutation({
  args: { membershipId: v.id("memberships"), role: roleValidator },
  handler: async (ctx, args) => {
    const target = await ctx.db.get(args.membershipId);
    if (!target) throw new ConvexError("Miembro no encontrado");
    const { membership } = await requireOrgAccess(ctx, target.orgId);
    if (membership.role !== "owner") {
      throw new ConvexError("Solo el propietario puede cambiar roles");
    }
    if (target.role === "owner") {
      throw new ConvexError("No se puede cambiar el rol de un propietario");
    }
    await ctx.db.patch(target._id, { role: args.role });
  },
});

/** Quita a un miembro, o permite que cualquiera salga del taller. El último propietario no puede salir. */
export const removeMember = mutation({
  args: { membershipId: v.id("memberships") },
  handler: async (ctx, args) => {
    const target = await ctx.db.get(args.membershipId);
    if (!target) return;
    const { userId, membership } = await requireOrgAccess(ctx, target.orgId);
    const isSelf = target.userId === userId;

    if (!isSelf) {
      if (membership.role === "member") throw new ConvexError("No tienes permisos para quitar miembros");
      if (target.role === "owner") throw new ConvexError("No se puede quitar a un propietario");
      if (target.role === "admin" && membership.role !== "owner") {
        throw new ConvexError("Solo el propietario puede quitar administradores");
      }
    } else if (target.role === "owner") {
      const owners = (
        await ctx.db
          .query("memberships")
          .withIndex("by_org", (q) => q.eq("orgId", target.orgId))
          .collect()
      ).filter((m) => m.role === "owner");
      if (owners.length <= 1) {
        throw new ConvexError("Eres el único propietario: asigna a otro antes de salir");
      }
    }

    await ctx.db.delete(target._id);
  },
});
