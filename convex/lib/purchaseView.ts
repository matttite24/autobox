import type { Doc } from "../_generated/dataModel";
import { allocateInstallments, nextInstallment, type InstallmentState } from "./installments";
import * as money from "./money";
import { purchaseTotals } from "./purchaseTax";
import { isOverdue } from "./installments";

const DAY = 24 * 60 * 60 * 1000;

export type PayState = "Pagada" | "Parcial" | "Pendiente" | "Vencida";

/** Una compra con lo que las pantallas necesitan para mostrarla: importes, próxima fecha de pago y urgencia. */
export type PurchaseRow = {
  purchase: Doc<"purchases">;
  total: number;
  paid: number;
  balance: number;
  /** Compra cargada con saldo por pagar. */
  owes: boolean;
  schedule: InstallmentState[];
  next?: InstallmentState;
  /** Próxima fecha de pago: la de la próxima cuota, o el vencimiento de las compras anteriores al plan de crédito. */
  dueDate?: number;
  overdue: boolean;
  overdueAmount: number;
  dueSoon: boolean;
  payState: PayState | null;
  /** Menor = más urgente. */
  rank: number;
};

export function buildPurchaseRow(purchase: Doc<"purchases">, taxRate: number, zeroTaxRate: number, now: number): PurchaseRow {
  const { total } = purchaseTotals(purchase.items ?? [], purchase.taxRate ?? taxRate, purchase.zeroTaxRate ?? zeroTaxRate);
  const paid = money.sum((purchase.payments ?? []).map((payment) => payment.amount));
  const balance = money.sub(total, paid);
  const received = purchase.status === "Recibida";
  const owes = received && money.compare(balance, 0) > 0;
  const schedule = purchase.paymentTerms === "Credito" && purchase.installments?.length ? allocateInstallments(purchase.installments, paid, now) : [];
  const next = nextInstallment(schedule);
  const dueDate = owes ? (next ? next.dueDate : purchase.dueDate) : undefined;
  const overdueAmount = !owes ? 0 : schedule.length ? money.sum(schedule.filter((i) => i.status === "Vencida").map((i) => i.balance)) : dueDate !== undefined && isOverdue(dueDate, now) ? balance : 0;
  const overdue = overdueAmount > 0;
  const dueSoon = owes && !overdue && dueDate !== undefined && dueDate <= now + 7 * DAY;
  const payState: PayState | null = !received ? null : !owes ? "Pagada" : overdue ? "Vencida" : paid > 0 ? "Parcial" : "Pendiente";
  const rank = purchase.status === "Cancelada" ? 5 : overdue ? 0 : dueSoon ? 1 : owes ? 2 : purchase.status === "Borrador" ? 3 : 4;
  return { purchase, total, paid, balance, owes, schedule, next, dueDate, overdue, overdueAmount, dueSoon, payState, rank };
}

/** Lo que vence en los próximos 7 días y todavía no está vencido: cuota por cuota si hay plan. */
export function dueWithinWeek(row: PurchaseRow, now: number) {
  const limit = now + 7 * DAY;
  if (row.schedule.length) {
    return money.sum(row.schedule.filter((i) => money.compare(i.balance, 0) > 0 && !isOverdue(i.dueDate, now) && i.dueDate <= limit).map((i) => i.balance));
  }
  return !row.overdue && row.dueDate !== undefined && row.dueDate <= limit ? row.balance : 0;
}

/** «en 5 días», «hoy», «hace 3 días». */
export function daysText(timestamp: number, now: number) {
  const days = Math.ceil((timestamp - now) / DAY);
  const unit = (n: number) => (n === 1 ? "día" : "días");
  return days > 0 ? `en ${days} ${unit(days)}` : days === 0 ? "hoy" : `hace ${Math.abs(days)} ${unit(Math.abs(days))}`;
}

export type StatusFilter = "todas" | "borradores" | "porpagar" | "porvencer" | "vencidas" | "pagadas";
export type SortKey = "fecha" | "vence" | "total" | "saldo";

export function matchesPurchaseStatus(row: PurchaseRow, status: StatusFilter) {
  switch (status) {
    case "borradores": return row.purchase.status === "Borrador";
    case "porpagar": return row.owes;
    case "porvencer": return row.dueSoon;
    case "vencidas": return row.overdue;
    case "pagadas": return row.payState === "Pagada";
    default: return true;
  }
}

const sortValue = (row: PurchaseRow, key: SortKey) =>
  key === "fecha" ? row.purchase.issueDate : key === "vence" ? (row.dueDate ?? Infinity) : key === "total" ? row.total : row.balance;

export function sortPurchaseRows(rows: PurchaseRow[], key: SortKey, dir: "asc" | "desc") {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = sortValue(a, key);
    const y = sortValue(b, key);
    // Los que no tienen valor (sin fecha de pago) van siempre al final; los empates, por fecha de compra
    if (x === y) return b.purchase.issueDate - a.purchase.issueDate;
    if (x === Infinity) return 1;
    if (y === Infinity) return -1;
    return (x - y) * sign;
  });
}
