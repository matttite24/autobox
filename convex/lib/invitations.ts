import { MutationCtx } from "../_generated/server";
import { Id } from "../_generated/dataModel";

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

/**
 * Convierte en membresías las invitaciones pendientes al correo del usuario y las borra.
 * Devuelve cuántas membresías nuevas se crearon.
 */
export async function acceptInvitationsForUser(ctx: MutationCtx, userId: Id<"users">) {
  const user = await ctx.db.get(userId);
  if (!user?.email) return 0;

  const invitations = await ctx.db
    .query("invitations")
    .withIndex("by_email", (q) => q.eq("email", normalizeEmail(user.email!)))
    .collect();

  let joined = 0;
  for (const inv of invitations) {
    const existing = await ctx.db
      .query("memberships")
      .withIndex("by_user_org", (q) => q.eq("userId", userId).eq("orgId", inv.orgId))
      .first();
    if (!existing && (await ctx.db.get(inv.orgId))) {
      await ctx.db.insert("memberships", { userId, orgId: inv.orgId, role: inv.role });
      joined++;
    }
    await ctx.db.delete(inv._id);
  }
  return joined;
}
