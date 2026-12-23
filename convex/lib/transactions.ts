import type { Doc } from "../_generated/dataModel";

/** Comienzo de la descripción de una devolución (contrapartida de un movimiento de una caja ya cerrada). */
export const REVERSAL_PREFIX = "Reversa de: ";

/**
 * Cobro o pago que sigue vigente: confirmado, sin devolución registrada y que no es él mismo una devolución.
 * Las filas antiguas no tienen `reversalOfId`, por eso también se reconocen por la descripción.
 */
export function isLiveTransaction(tx: Doc<"finance_transactions">) {
  return (
    tx.status === "Confirmada" &&
    !tx.reversedById &&
    !tx.reversalOfId &&
    !tx.description.startsWith(REVERSAL_PREFIX)
  );
}
