"use client";

import { formatDayTime } from "@/lib/format-day";
import { useState } from "react";
import { usePagination } from "@/hooks/use-pagination";
import { PaginationBar } from "@/components/pagination-bar";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { ArrowDownLeftIcon, ArrowLeftRightIcon, ArrowUpRightIcon, BanknoteIcon, CreditCardIcon, ReceiptIcon, ShoppingCartIcon, TagIcon, WalletIcon, WrenchIcon } from "@/components/icons";
import { TransactionDetailsSheet } from "@/components/finanzas/transaction-details-sheet";
import { cn } from "@/lib/utils";
import * as money from "@convex/lib/money";

export type PaymentMethod = "Efectivo" | "Tarjeta" | "Transferencia" | "Banco";
export type TransactionKind = "Cobro" | "Egreso" | "Anticipo" | "Liquidación" | "Movimiento bancario" | "Ajuste" | "Pago" | "Gasto";


export type FinanceTransaction = {
  id: string;
  kind: TransactionKind;
  flow: "Ingreso" | "Salida";
  method: "Efectivo" | "Tarjeta" | "Transferencia" | "Banco";
  bankId?: string;
  bankName?: string;
  bankAccountNumber?: string;
  paymentNetworkId?: string;
  paymentNetworkName?: string;
  grossAmount?: number;
  commissionRate?: number;
  commissionAmount?: number;
  netAmount?: number;
  amount: number;
  description: string;
  source: string;
  sourceModule?: "ordenes" | "ventas" | "compras" | "nomina" | "gastos" | "manual";
  sourceId?: string;
  confirmedAt: number;
  status: "Confirmada" | "Anulada";
  bookkeeping: boolean;
  reference?: string;
  createdAt: number;
  bankBalance?: number;
  totalBalance?: number;
  networkBalance?: number;
  cashBalance?: number;
  reversed: boolean;
  reversal: boolean;
  color: string;
};

const KIND_COLORS: Record<TransactionKind, string> = {
  Cobro: "border-success/30 bg-success/8",
  Egreso: "border-destructive/30 bg-destructive/8",
  Anticipo: "border-warning/30 bg-warning/8",
  Pago: "border-destructive/30 bg-destructive/8",
  Gasto: "border-destructive/30 bg-destructive/8",
  "Liquidación": "border-info/30 bg-info/8",
  "Movimiento bancario": "border-warning/30 bg-warning/8",
  Ajuste: "border-border bg-muted",
};

const formatMoney = (value: number) => money.format(value);
const methodLabel = (method: PaymentMethod) => method;

const TONES = {
  in: "bg-success/10 text-success-foreground",
  out: "bg-destructive/10 text-destructive-foreground",
  move: "bg-muted text-foreground",
};

/** De dónde viene el movimiento, en una palabra. */
function originLabel(tx: FinanceTransaction) {
  if (tx.kind === "Liquidación") return "Tarjeta";
  if (tx.source === "Entre cuentas") return "Traspaso";
  if (tx.source === "Depósito de caja" || tx.source === "Depósito") return "Depósito";
  if (tx.sourceModule === "ordenes") return "Orden";
  if (tx.sourceModule === "ventas") return "Venta";
  if (tx.sourceModule === "compras") return "Compra";
  if (tx.sourceModule === "gastos") return "Gasto";
  if (tx.sourceModule === "nomina" || tx.kind === "Anticipo") return "Nómina";
  return tx.method === "Efectivo" ? "Caja" : "Banco";
}

/** Un dibujo por tipo de movimiento; el color dice si entra, sale o solo cambia de sitio. */
function MovementIcon({ tx }: { tx: FinanceTransaction }) {
  const moved = tx.source === "Entre cuentas" || tx.source === "Depósito de caja" || tx.kind === "Liquidación";
  const Icon =
    tx.kind === "Liquidación" ? CreditCardIcon
    : moved ? ArrowLeftRightIcon
    : tx.bookkeeping ? WalletIcon
    : tx.sourceModule === "ordenes" ? WrenchIcon
    : tx.sourceModule === "ventas" ? ReceiptIcon
    : tx.sourceModule === "compras" ? ShoppingCartIcon
    : tx.sourceModule === "gastos" ? TagIcon
    : tx.sourceModule === "nomina" || tx.kind === "Anticipo" ? BanknoteIcon
    : tx.flow === "Ingreso" ? ArrowDownLeftIcon
    : ArrowUpRightIcon;
  return (
    <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full", TONES[moved ? "move" : tx.flow === "Ingreso" ? "in" : "out"])} aria-hidden="true">
      <Icon size={13} />
    </span>
  );
}

const COLUMNS = "sm:grid-cols-[6.5rem_minmax(0,1fr)_7rem_7rem]";

/** Ingresos y egresos de lo que se ve. El fondo y el retiro de caja no cuentan; una devolución resta de su lado. */
export function periodTotals(rows: FinanceTransaction[]) {
  return rows.reduce(
    (acc, tx) => {
      if (tx.bookkeeping) return acc;
      if (tx.reversal) {
        if (tx.flow === "Salida") acc.ingresos = money.sub(acc.ingresos, tx.amount);
        else acc.gastos = money.sub(acc.gastos, tx.amount);
      } else if (tx.flow === "Ingreso") acc.ingresos = money.add(acc.ingresos, tx.amount);
      else acc.gastos = money.add(acc.gastos, tx.amount);
      return acc;
    },
    { ingresos: 0, gastos: 0 },
  );
}

type Props = {
  title: string;
  /** Presente cuando la lista muestra solo una cuenta o red: el título se resalta y permite quitarlo. */
  onClearFilter?: () => void;
  dateLabel: string;
  /** Botón para elegir las fechas, junto a ellas. */
  calendar?: React.ReactNode;
  emptyText?: string;
  rows: FinanceTransaction[];
  /** Aún no llegan los datos: ni ceros ni «no hay movimientos». */
  loading?: boolean;
  /** Resumen sobre la lista; la Caja lo muestra en su columna izquierda. */
  totals?: [string, number][];
  /** Saldo que quedó tras el movimiento en lo que se está viendo (una cuenta, todas o la caja). */
  balanceOf: (tx: FinanceTransaction) => number | undefined;
  /** Al cambiar (búsqueda, cuenta, fechas) la lista vuelve a la primera página. */
  resetKey: unknown[];
};

export function MovementsList({ title, onClearFilter, dateLabel, calendar, rows, loading = false, totals, balanceOf, resetKey, emptyText = "No hay movimientos en este periodo." }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { page, setPage, totalPages, paginatedItems, total } = usePagination(loading ? undefined : rows, 30, resetKey);
  const selected = rows.find((tx) => tx.id === selectedId) ?? null;

  return (
    <section data-tour="lista" className="flex shrink-0 flex-col rounded-3xl border bg-background xl:min-h-0 xl:flex-1 xl:shrink">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-5">
        {onClearFilter ? (
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate rounded-full bg-foreground px-3 py-1 text-sm font-semibold text-background">{title}</h2>
            <Button variant="ghost" size="sm" className="shrink-0" onClick={onClearFilter}>Ver todo</Button>
          </div>
        ) : (
          <h2 className="text-sm font-semibold">{title}</h2>
        )}
        <div data-tour="fechas" className="flex min-w-0 flex-wrap items-center gap-2">
          <p className="text-sm text-muted-foreground">{dateLabel}</p>
          {calendar}
        </div>
      </div>
      {totals && (
        <dl className={"grid shrink-0 grid-cols-3 gap-3 border-b px-4 py-2 sm:px-5"}>
          {totals.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-base font-semibold tabular-nums">{loading ? <Skeleton className="mt-1 h-5 w-20 max-w-full" /> : formatMoney(value)}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="xl:min-h-0 xl:flex-1 xl:overflow-auto">
        <div className="divide-y">
          {!!rows.length && (
            <div className={cn("sticky top-0 z-10 hidden gap-3 border-b bg-background px-4 py-2 text-xs font-medium text-muted-foreground sm:grid sm:px-5", COLUMNS)} aria-hidden="true">
              <span>Origen</span>
              <span>Movimiento</span>
              <span className="text-right">Monto</span>
              <span className="text-right">Saldo</span>
            </div>
          )}
              {(paginatedItems ?? []).map((tx) => (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => setSelectedId(tx.id)}
                  className={cn(
                    "grid w-full grid-cols-[auto_minmax(0,1fr)] items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-accent/30 sm:items-center sm:px-5",
                    COLUMNS,
                    KIND_COLORS[tx.kind],
                  )}
                >
                  <span className="flex items-center gap-2">
                    <MovementIcon tx={tx} />
                    <span className="text-sm font-medium max-sm:sr-only">{originLabel(tx)}</span>
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">{tx.kind}</Badge>
                      {tx.reversed && <Badge variant="outline">Anulado</Badge>}
                      <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", tx.color)}>
                        {methodLabel(tx.method)}
                        {tx.method === "Banco" && tx.bankId ? ` · ${tx.bankName ?? "Cuenta"}` : ""}
                        {tx.method === "Tarjeta" && tx.paymentNetworkId
                          ? ` · ${tx.paymentNetworkName ?? "Red"} · ${formatMoney(tx.grossAmount ?? tx.amount)} · ${((tx.commissionRate ?? 0)).toFixed(2)}% · ${formatMoney(tx.netAmount ?? tx.amount)} neto`
                          : tx.kind === "Liquidación" && tx.paymentNetworkId
                            ? ` · ${tx.paymentNetworkName ?? "Red"} · ${formatMoney(tx.grossAmount ?? tx.amount)} · ${((tx.commissionRate ?? 0)).toFixed(2)}% · ${formatMoney(tx.netAmount ?? tx.amount)} al banco`
                          : ""}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {formatDayTime(tx.confirmedAt)}
                        {tx.reference ? ` · Comp. ${tx.reference}` : ""}
                      </span>
                    </div>
                    <p className="mt-2 truncate font-medium">{tx.description}</p>
                    <p className="text-sm text-muted-foreground sm:hidden">
                      {tx.source}
                    </p>
                  </div>
                  <div className="col-start-2 flex items-baseline justify-between gap-3 sm:col-start-auto sm:block sm:text-right">
                    <p className={cn("text-lg font-semibold tabular-nums", tx.flow === "Ingreso" ? "text-success-foreground" : "text-destructive-foreground")}>
                      {tx.flow === "Ingreso" ? "+" : "-"}
                      {formatMoney(tx.amount)}
                    </p>
                    <p className="text-xs text-muted-foreground">{tx.flow}</p>
                  </div>
                  <p className="col-start-2 text-sm tabular-nums sm:col-start-auto sm:text-right sm:font-semibold">
                    <span className="text-muted-foreground sm:sr-only">Saldo: </span>
                    {balanceOf(tx) === undefined ? "—" : formatMoney(balanceOf(tx)!)}
                  </p>
                </button>
              ))}
          {loading ? (
            <div className="space-y-3 p-4 sm:px-5">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12 w-full rounded-lg" />)}</div>
          ) : !rows.length ? (
            <div className="px-4 py-12 text-center text-sm text-muted-foreground">{emptyText}</div>
          ) : null}
        </div>
      </div>
      <div className="shrink-0 rounded-b-3xl border-t bg-background px-4 py-3">
        <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} total={total} pageSize={30} />
      </div>
      <TransactionDetailsSheet transaction={selected} open={selected !== null} onOpenChange={(open) => !open && setSelectedId(null)} />
    </section>
  );
}
