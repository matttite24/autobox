/** Bitácora de ventas, compras, caja y nómina: qué se hizo, quién y cuándo. Las órdenes tienen la suya (`orderLog`). */
import { getAuthUserId } from "@convex-dev/auth/server";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export type ActivityArea = "ordenes" | "ventas" | "compras" | "caja" | "nomina";

export async function logActivity(
  ctx: MutationCtx,
  entry: {
    orgId: Id<"organizations">;
    area: ActivityArea;
    /** Documento al que pertenece, para ver su historial. */
    refId?: string;
    /** Cómo se llama ese documento, p. ej. «VTA-0003». Se guarda por si luego se elimina. */
    label?: string;
    text: string;
  },
  /** Quién actúa cuando no hay sesión de la app (el asistente). */
  by?: Id<"users">,
) {
  const userId = by ?? (await getAuthUserId(ctx)) ?? undefined;
  await ctx.db.insert("activity_events", { ...entry, userId, at: Date.now() });
}
