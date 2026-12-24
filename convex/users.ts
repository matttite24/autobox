import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";

export const currentUser = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    return await ctx.db.get(userId);
  },
});

/** El usuario cambia su propio nombre (el que ve el equipo y queda en el historial desde ahora). */
export const updateName = mutation({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Inicia sesión para continuar.");
    const name = args.name.trim().slice(0, 80);
    if (name.length < 2) throw new ConvexError("Escribe un nombre de al menos 2 letras.");
    await ctx.db.patch(userId, { name });
  },
});
