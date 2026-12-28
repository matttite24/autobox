"use client";

import { formatDay, formatDayTime } from "@/lib/format-day";
import { useOrg } from "@/components/providers/org-provider";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { type Id } from "@convex/_generated/dataModel";
import { useState } from "react";
import {
  Sheet,
  SheetPopup,
  SheetPanel,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetFooter,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { ConfirmDeleteButton } from "@/components/ui/confirm-delete-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import * as money from "@convex/lib/money";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";

type FinanceTransaction = {
  id: string;
  kind: "Cobro" | "Pago" | "Gasto" | "Egreso" | "Anticipo" | "Liquidación" | "Movimiento bancario" | "Ajuste";
  flow: "Ingreso" | "Salida";
  method: "Efectivo" | "Tarjeta" | "Transferencia" | "Banco";
  bankName?: string;
  bankAccountNumber?: string;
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
  reference?: string;
  confirmedAt: number;
  status: "Confirmada" | "Anulada";
  reversed?: boolean;
  reversal?: boolean;
  color: string;
};

type TransactionDetailsSheetProps = {
  transaction: FinanceTransaction | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function formatMoney(value: number) {
  return money.format(value);
}

export function TransactionDetailsSheet({
  transaction,
  open,
  onOpenChange,
}: TransactionDetailsSheetProps) {
  const { isManager } = useOrg();
  const detail = useQuery(api.finances.movementDetail, open && transaction ? { id: transaction.id as Id<"finance_transactions"> } : "skip");
  const reference = detail?.reference ?? transaction?.reference;
  // Por banco o tarjeta siempre se espera un comprobante: si falta, se dice
  const expectsReference = transaction && transaction.method !== "Efectivo";
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetPopup side="right" className="sm:max-w-md">
        {transaction ? (
          <>
            <SheetHeader>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">{transaction.kind}</Badge>
                  <Badge variant="outline">{transaction.reversed ? "Anulado" : transaction.status}</Badge>
                  <span className="rounded-full px-2 py-0.5 text-xs font-medium bg-muted">
                    {transaction.method}
                    {transaction.bankName ? ` · ${transaction.bankName}` : ""}
                  </span>
                </div>
                <SheetTitle>{transaction.description}</SheetTitle>
                <SheetDescription>
                  {transaction.source} · {formatDayTime(transaction.confirmedAt)}
                </SheetDescription>
              </div>
            </SheetHeader>

            <SheetPanel className="space-y-6">
              <div className="grid gap-3 rounded-2xl border bg-muted/20 p-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm text-muted-foreground">Monto</span>
                  <span className="text-xl font-semibold">
                    {transaction.flow === "Ingreso" ? "+" : "-"}
                    {formatMoney(transaction.amount)}
                  </span>
                </div>
                {transaction.method === "Tarjeta" || transaction.kind === "Liquidación" ? (
                  <>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm text-muted-foreground">Red de cobro</span>
                      <span className="text-sm font-medium">{transaction.paymentNetworkName ?? "Sin red"}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm text-muted-foreground">Bruto</span>
                      <span className="text-sm font-medium">{formatMoney(transaction.grossAmount ?? transaction.amount)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm text-muted-foreground">Comisión</span>
                      <span className="text-sm font-medium">
                        {formatMoney(transaction.commissionAmount ?? 0)}
                        {transaction.commissionRate !== undefined ? ` (${transaction.commissionRate.toFixed(2)}%)` : ""}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm text-muted-foreground">Neto</span>
                      <span className="text-sm font-medium">{formatMoney(transaction.netAmount ?? transaction.amount)}</span>
                    </div>
                  </>
                ) : null}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm text-muted-foreground">Naturaleza</span>
                  <span className="text-sm font-medium">{transaction.flow}</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm text-muted-foreground">Origen</span>
                  <span className="text-sm font-medium">
                    {transaction.source}
                  </span>
                </div>
                {detail?.party && <Row label={detail.party.label} value={detail.party.name} />}
                {transaction.bankName && <Row label="Banco" value={[transaction.bankName, transaction.bankAccountNumber].filter(Boolean).join(" · ")} />}
                {reference ? <Row label="Comprobante" value={reference} /> : expectsReference && detail !== undefined ? <Row label="Comprobante" value="Sin registrar" /> : null}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm text-muted-foreground">Fecha</span>
                  <span className="text-sm font-medium">
                    {formatDay(transaction.confirmedAt)}
                  </span>
                </div>
              </div>

              {sourceHref(transaction) && (
                <Link href={sourceHref(transaction)!} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "w-full")}>
                  Ver documento origen
                </Link>
              )}
            </SheetPanel>

            <SheetFooter variant="bare">
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                  Cerrar
                </Button>
                {isManager && canAnnul(transaction) ? (
                  <ReversalButton transactionId={transaction.id} />
                ) : null}
              </div>
            </SheetFooter>
          </>
        ) : null}
      </SheetPopup>
    </Sheet>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="shrink-0 text-sm text-muted-foreground">{label}</span>
      <span className="min-w-0 break-words text-right text-sm font-medium">{value}</span>
    </div>
  );
}

/** Pantalla del documento que generó el movimiento. La caja y las liquidaciones no tienen una. */
function sourceHref(tx: FinanceTransaction) {
  if (tx.sourceModule === "gastos") return "/gastos";
  if (tx.sourceModule === "nomina") return tx.sourceId ? "/nomina" : null;
  if (!tx.sourceId) return null;
  const id = encodeURIComponent(tx.sourceId);
  if (tx.sourceModule === "ordenes") return `/ordenes?orderId=${id}`;
  if (tx.sourceModule === "ventas") return `/ventas?saleId=${id}`;
  if (tx.sourceModule === "compras") return `/compras/${id}`;
  return null;
}

/** Solo lo registrado en Caja o Bancos: lo demás se anula desde su documento. */
function canAnnul(tx: FinanceTransaction) {
  if (tx.status === "Anulada" || tx.reversed || tx.reversal) return false;
  if (tx.sourceModule && ["ordenes", "ventas", "compras"].includes(tx.sourceModule)) return false;
  // Pagos de nómina y apertura/cierre de caja llevan referencia; los movimientos manuales y anticipos, no
  return tx.kind === "Liquidación" || !tx.sourceId;
}

function ReversalButton({ transactionId }: { transactionId: string }) {
  const reverseTransaction = useMutation(api.finances.annulMovement);
  const [reversing, setReversing] = useState(false);

  const handleReverse = async () => {
    if (reversing) return;
    setReversing(true);
    try {
      await reverseTransaction({ transactionId: transactionId as Id<"finance_transactions"> });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo anular", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setReversing(false);
    }
  };

  return (
    <ConfirmDeleteButton
      label="Anular movimiento"
      hint="Toca otra vez para anular"
      variant="destructive"
      size="default"
      className="text-white hover:text-white"
      disabled={reversing}
      onConfirm={handleReverse}
      armedChildren="Confirmar anulación"
    >
      {reversing ? "Anulando..." : "Anular"}
    </ConfirmDeleteButton>
  );
}
