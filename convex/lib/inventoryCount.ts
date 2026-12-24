/**
 * Cuántos productos tiene cada taller, para paginar el almacén sin leerlo entero. Si todavía no se ha contado
 * no hace nada: la pantalla pide contarlo una vez (`inventory.ensureCount`) y desde entonces se mantiene al día.
 */
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export const productCount = (ctx: Pick<QueryCtx, "db">, orgId: Id<"organizations">) =>
  ctx.db.query("inventory_counts").withIndex("by_org", (q) => q.eq("orgId", orgId)).unique();

export async function bumpProductCount(ctx: Pick<MutationCtx, "db">, orgId: Id<"organizations">, delta: number) {
  const counter = await productCount(ctx, orgId);
  if (counter && delta !== 0) await ctx.db.patch(counter._id, { total: counter.total + delta });
}
