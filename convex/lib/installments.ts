/**
 * Plan de crédito de una compra: cuotas con fecha y monto. No se enlaza cada pago a una cuota: los pagos
 * se aplican en orden, de la cuota que vence primero a la que vence después, y el estado de cada una se calcula.
 * Vive en `convex/lib` para que lo usen igual el servidor y la interfaz (`@convex/lib/installments`).
 */
import * as money from "./money";

export type Installment = {
  id: string;
  dueDate: number;
  amount: number;
  /** Método programado: es una intención, el pago real puede hacerse con otro. */
  method: "Efectivo" | "Tarjeta" | "Transferencia" | "Cheque";
  bankId?: string;
  networkId?: string;
};

export type InstallmentStatus = "Pagada" | "Parcial" | "Pendiente" | "Vencida";

export type InstallmentState<T extends Installment = Installment> = T & {
  paid: number;
  balance: number;
  status: InstallmentStatus;
  /** Posición (1 = primera) en el orden de vencimiento. */
  index: number;
};

/** Vence al terminar su día: `dueDate` es la medianoche con la que empieza. */
export const isOverdue = (dueDate: number, now: number) => now >= dueDate + 86_400_000;

const byDueDate = (a: { dueDate: number }, b: { dueDate: number }) => a.dueDate - b.dueDate;

/** Reparte lo pagado entre las cuotas por orden de vencimiento y calcula el estado de cada una. */
export function allocateInstallments<T extends Installment>(installments: readonly T[], paid: number, now: number): InstallmentState<T>[] {
  let remaining = money.round(paid);
  return [...installments].sort(byDueDate).map((installment, i) => {
    const applied = money.compare(remaining, installment.amount) < 0 ? Math.max(0, remaining) : installment.amount;
    remaining = money.sub(remaining, applied);
    const balance = money.sub(installment.amount, applied);
    const status: InstallmentStatus =
      money.compare(balance, 0) <= 0 ? "Pagada" : isOverdue(installment.dueDate, now) ? "Vencida" : money.isZero(applied) ? "Pendiente" : "Parcial";
    return { ...installment, paid: applied, balance, status, index: i + 1 };
  });
}

/** Próxima cuota por pagar (la primera con saldo), o undefined si todas están pagadas. */
export function nextInstallment<T extends Installment>(states: readonly InstallmentState<T>[]) {
  return states.find((state) => money.compare(state.balance, 0) > 0);
}

/** Fecha de vencimiento de la compra: la de la próxima cuota con saldo (o la última si ya se pagó todo). */
export function planDueDate(installments: readonly Installment[] | undefined, paid: number): number | undefined {
  if (!installments || installments.length === 0) return undefined;
  const states = allocateInstallments(installments, paid, 0);
  return (nextInstallment(states) ?? states[states.length - 1]).dueDate;
}

/** Reparte el total en `count` cuotas iguales (los centavos sobrantes se reparten de a 1 desde la primera), una cada `everyDays` días. */
export function equalPlan(total: number, count: number, firstDue: number, everyDays: number, method: Installment["method"] = "Transferencia"): Installment[] {
  return money.allocate(total, count).map((amount, i) => {
    const due = new Date(firstDue);
    due.setDate(due.getDate() + i * everyDays);
    return { id: `${i}-${Math.random().toString(36).slice(2, 8)}`, dueDate: due.getTime(), amount, method };
  });
}

/** Qué falta para que el plan cubra la compra (undefined si cuadra). */
export function planIssue(installments: readonly Installment[] | undefined, total: number): string | undefined {
  if (!installments || installments.length === 0) return "Define el plan de cuotas.";
  const planned = money.sum(installments.map((i) => i.amount));
  if (!money.eq(planned, total)) {
    const diff = money.sub(total, planned);
    return `Las cuotas ${diff > 0 ? "no llegan al" : "superan el"} total de la compra por ${money.format(Math.abs(diff))}.`;
  }
  return undefined;
}
