import { getAuthUserId, invalidateSessions, modifyAccountCredentials } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalAction, internalQuery, type ActionCtx, type QueryCtx } from "./_generated/server";
import { normalizeEmail } from "./lib/invitations";

type Target = { userId: Id<"users">; accountId: string };

async function passwordAccount(ctx: QueryCtx, userId: Id<"users">): Promise<Target> {
  const account = await ctx.db
    .query("authAccounts")
    .withIndex("userIdAndProvider", (q) => q.eq("userId", userId).eq("provider", "password"))
    .first();
  if (!account) throw new ConvexError("Esa persona no tiene una cuenta con contraseña");
  return { userId, accountId: account.providerAccountId };
}

/** Comprueba que quien pide el cambio es el propietario y puede restablecer a esa persona. */
export const authorizeReset = internalQuery({
  args: { membershipId: v.id("memberships") },
  handler: async (ctx, args): Promise<Target> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("No autenticado");
    const target = await ctx.db.get(args.membershipId);
    const mine = target
      ? await ctx.db
          .query("memberships")
          .withIndex("by_user_org", (q) => q.eq("userId", userId).eq("orgId", target.orgId))
          .first()
      : null;
    if (!target || mine?.role !== "owner") {
      throw new ConvexError("Solo el propietario puede restablecer contraseñas");
    }
    if (target.userId === userId || target.role === "owner") {
      throw new ConvexError("No se puede restablecer la contraseña de un propietario");
    }
    // La cuenta es la misma en todos los talleres: con más de uno, el propietario de uno podría entrar a los otros
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_user_org", (q) => q.eq("userId", target.userId))
      .take(2);
    if (memberships.length > 1) {
      throw new ConvexError("Esta persona pertenece a otros talleres. Pide soporte para restablecerla.");
    }
    return await passwordAccount(ctx, target.userId);
  },
});

export const accountByEmail = internalQuery({
  args: { email: v.string() },
  handler: async (ctx, args): Promise<Target> => {
    const user = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", normalizeEmail(args.email)))
      .first();
    if (!user) throw new ConvexError("No hay una cuenta con ese correo");
    return await passwordAccount(ctx, user._id);
  },
});

/** Pone una contraseña temporal y cierra las sesiones abiertas. */
async function setTemporaryPassword(ctx: ActionCtx, target: Target) {
  // 32 símbolos sin los que se confunden al dictarlos; 256 es múltiplo de 32, así que no hay sesgo
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  const password = Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) => alphabet[n % alphabet.length]).join("");
  await modifyAccountCredentials(ctx, { provider: "password", account: { id: target.accountId, secret: password } });
  await invalidateSessions(ctx, { userId: target.userId });
  return { password };
}

export const resetMemberPassword = action({
  args: { membershipId: v.id("memberships") },
  handler: async (ctx, args): Promise<{ password: string }> => {
    const target: Target = await ctx.runQuery(internal.passwords.authorizeReset, args);
    return await setTemporaryPassword(ctx, target);
  },
});

/** Solo desde la terminal o el panel de Convex, para cuando quien olvida la clave es un propietario. */
export const resetByEmail = internalAction({
  args: { email: v.string() },
  handler: async (ctx, args): Promise<{ password: string }> => {
    const target: Target = await ctx.runQuery(internal.passwords.accountByEmail, args);
    return await setTemporaryPassword(ctx, target);
  },
});
