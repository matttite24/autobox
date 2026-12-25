import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
/**
 * Cada orden, venta y compra guarda el IVA con el que se creó: cambiar la tasa en Ajustes no altera lo ya hecho.
 * Los documentos anteriores sin tasa usan la de Ajustes hasta que `maintenance` se la escribe.
 */
type Rates = { taxRate?: number; zeroTaxRate?: number };

export const docTaxRate = (doc: Rates | null | undefined, settings: Rates | null | undefined) => doc?.taxRate ?? settings?.taxRate ?? 15;
export const docZeroTaxRate = (doc: Rates | null | undefined, settings: Rates | null | undefined) => doc?.zeroTaxRate ?? settings?.zeroTaxRate ?? 0;

/** Las tasas de hoy, para guardarlas en un documento nuevo. */
export async function taxStamp(ctx: Pick<QueryCtx, "db">, orgId: Id<"organizations">) {
  const settings = await ctx.db.query("organization_settings").withIndex("by_org", (q) => q.eq("orgId", orgId)).first();
  return { taxRate: docTaxRate(null, settings), zeroTaxRate: docZeroTaxRate(null, settings) };
}

export async function generalTaxStamp(ctx: Pick<QueryCtx, "db">, orgId: Id<"organizations">) {
  return { taxRate: (await taxStamp(ctx, orgId)).taxRate };
}
