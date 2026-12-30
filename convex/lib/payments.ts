import { ConvexError, v, type Infer } from "convex/values";
import * as money from "./money";

/** Un cobro de una orden o de una venta. Se registran y se quitan de uno en uno. */
export const paymentValidator = v.object({
  id: v.string(),
  amount: v.number(),
  method: v.union(v.literal("Efectivo"), v.literal("Tarjeta"), v.literal("Transferencia")),
  bankId: v.optional(v.id("banks")),
  networkId: v.optional(v.id("payment_networks")),
  date: v.number(),
  reference: v.optional(v.string()),
});
export type Payment = Infer<typeof paymentValidator>;

export function checkedPayment(payment: Payment): Payment {
  if (money.toCents(payment.amount) <= 0) throw new ConvexError("El monto del pago debe ser mayor a cero.");
  if (payment.method === "Tarjeta" && !payment.networkId) throw new ConvexError("La tarjeta requiere una red de cobro.");
  if (payment.method === "Transferencia" && !payment.bankId) throw new ConvexError("La transferencia requiere un banco destino.");
  if (payment.method !== "Efectivo" && !payment.reference?.trim()) throw new ConvexError("Escribe el número de comprobante del pago.");
  return { ...payment, amount: money.round(payment.amount) };
}

/** El mismo cobro reenviado (reintento) no se registra dos veces. */
export function isResend(existing: Payment, next: Payment) {
  if (money.eq(existing.amount, next.amount) && existing.method === next.method) return true;
  throw new ConvexError("Ya existe otro cobro con ese identificador.");
}
