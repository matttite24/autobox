/**
 * Cuántas órdenes históricas hay por día, cerradas y sin cerrar, en un documento por taller. Con esto la lista
 * sabe el total, las páginas y los años sin leer todo el historial.
 */
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { ecuadorDayStart } from "./dates";

/** [inicio del día en Ecuador, cerradas, sin cerrar] */
export type Day = number[];
type Change = { date: number; closed: boolean; by: 1 | -1 };

export function applyChanges(days: Day[], changes: Change[]): Day[] {
  const map = new Map(days.map(([day, closed, open]) => [day, [closed, open]]));
  for (const { date, closed, by } of changes) {
    const day = ecuadorDayStart(date);
    const counts = map.get(day) ?? [0, 0];
    counts[closed ? 0 : 1] += by;
    map.set(day, counts);
  }
  return [...map]
    .filter(([, [closed, open]]) => closed > 0 || open > 0)
    .sort(([a], [b]) => b - a)
    .map(([day, [closed, open]]) => [day, closed, open]);
}

/** Mantiene el resumen al día. Si todavía no existe no hace nada: se arma completo al abrir la lista. */
export async function updateLegacySummary(ctx: MutationCtx, orgId: Id<"organizations">, changes: Change[]) {
  if (changes.length === 0) return;
  const summary = await ctx.db.query("legacy_summaries").withIndex("by_org", (q) => q.eq("orgId", orgId)).first();
  if (summary) await ctx.db.patch(summary._id, { days: applyChanges(summary.days, changes) });
}
