/** Crédito de una orden cerrada con saldo: cuándo vence y cómo se muestra. */
import { ecuadorDayStart } from "./dates";

export type Credit = { dueDate: number; paidAt?: number };

/** El día límite todavía no está vencido. */
export const isOverdue = (credit: Credit, now: number) => credit.dueDate < ecuadorDayStart(now);

/** Fecha corta del vencimiento (dd/mm/aaaa) en Ecuador, igual en el servidor y en el navegador. */
export function creditDay(at: number) {
  const local = new Date(at - 5 * 60 * 60 * 1000);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${two(local.getUTCDate())}/${two(local.getUTCMonth() + 1)}/${local.getUTCFullYear()}`;
}
