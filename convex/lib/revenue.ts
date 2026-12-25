import type { Doc } from "../_generated/dataModel";

/**
 * Día en que un documento cuenta como ingreso.
 * Lo anterior a `completedAt` se estima: en ventas, con el último cobro; en órdenes, con el último cambio de estado.
 * `updatedAt` no sirve porque se mueve al editar o cobrar después.
 */
export function completionDate(doc: Doc<"sales"> | Doc<"work_orders">): number {
  if (doc.completedAt) return doc.completedAt;
  if ("statusChangedAt" in doc && doc.statusChangedAt) return doc.statusChangedAt;
  if (!("clientName" in doc)) return doc.updatedAt;
  const payments = doc.payments ?? [];
  return payments.length ? Math.max(...payments.map((payment) => payment.date)) : doc.updatedAt;
}
