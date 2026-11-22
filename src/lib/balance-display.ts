/**
 * Saldo de un documento (orden, venta), explicado igual en la tarjeta del tablero y en el pie del drawer.
 *
 * Total − Pagado = Saldo. Nunca se muestran signos negativos: el estado se dice con palabras.
 *   - due:     queda por cobrar  → "Saldo pendiente $X"
 *   - settled: todo pagado       → "Saldo al día"
 *   - credit:  se pagó de más    → "Saldo a favor $X" (positivo, a favor del cliente)
 */
import * as money from "@convex/lib/money";

export type BalanceTone = "due" | "settled" | "credit";

export function getBalanceDisplay(rawBalance: number) {
  // A centavos: evita que un residuo de ±0.00000000000001 se lea como "pendiente" o "a favor"
  const balance = money.round(rawBalance);
  const tone: BalanceTone = balance > 0 ? "due" : balance < 0 ? "credit" : "settled";
  return {
    tone,
    label: tone === "due" ? "Saldo pendiente" : tone === "credit" ? "Saldo a favor" : "Saldo al día",
    value: Math.abs(balance),
  };
}

/** Color del texto del saldo según su estado. */
export const BALANCE_TONE_CLASS: Record<BalanceTone, string> = {
  due: "text-foreground",
  settled: "text-success-foreground",
  credit: "text-warning-foreground",
};
