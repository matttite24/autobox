"use client";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipPopup, TooltipTrigger } from "@/components/ui/tooltip";
import { BALANCE_TONE_CLASS, getBalanceDisplay } from "@/lib/balance-display";
import * as money from "@convex/lib/money";

type FinancialSummaryFooterProps = {
  subtotal: number;
  iva: number;
  balance: number;
  taxRate?: number;
  className?: string;
  /** "stacked": botones apilados a la derecha (ventas, cotizaciones). "inline": acciones en una fila bajo los totales. */
  layout?: "stacked" | "inline";
  /** Documentos sin cobro (cotizaciones): solo se muestra el total. */
  totalOnly?: boolean;
  /** En "inline": muestra Subtotal e IVA a la vista en lugar de dejarlos en el tooltip del total. */
  showTax?: boolean;
  children: ReactNode;
};

export function FinancialSummaryFooter({
  subtotal,
  iva,
  balance,
  taxRate = 15,
  className,
  layout = "stacked",
  totalOnly = false,
  showTax = false,
  children,
}: FinancialSummaryFooterProps) {
  const total = money.add(subtotal, iva);
  const paid = money.sub(total, balance);
  const display = getBalanceDisplay(balance);

  if (layout === "inline") {
    const stat = (label: string, value: string) => (
      <div className="flex flex-col leading-tight">
        <span className="text-2xs text-muted-foreground">{label}</span>
        <span className="text-sm font-medium tabular-nums text-foreground">{value}</span>
      </div>
    );
    // Una sola fila: Total (con el desglose en un tooltip, o Subtotal e IVA a la vista con showTax), Pagado, Saldo y las acciones
    return (
      <div className={cn("flex w-full flex-wrap items-center gap-x-5 gap-y-2", showTax && "gap-x-4", className)}>
        {showTax && stat("Subtotal", money.format(subtotal))}
        {showTax && stat(`IVA ${taxRate}%`, money.format(iva))}
        {showTax ? (
          stat("Total", money.format(total))
        ) : (
          <Tooltip>
            <TooltipTrigger
              render={
                <div className="flex cursor-help flex-col leading-tight">
                  <span className="text-2xs text-muted-foreground">Total</span>
                  <span className={cn("tabular-nums text-foreground", totalOnly ? "text-lg font-bold" : "text-sm font-medium")}>{money.format(total)}</span>
                </div>
              }
            />
            <TooltipPopup side="top">
              <div className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 tabular-nums">
                <span>Subtotal</span>
                <span className="text-right">{money.format(subtotal)}</span>
                <span>IVA ({taxRate}%)</span>
                <span className="text-right">{money.format(iva)}</span>
              </div>
            </TooltipPopup>
          </Tooltip>
        )}
        {!totalOnly && stat("Pagado", money.format(paid))}
        {!totalOnly && (
          <div className="flex flex-col border-l pl-5 leading-tight">
            <span className="text-2xs text-muted-foreground">{display.label}</span>
            <span className={cn("text-lg font-bold tabular-nums", BALANCE_TONE_CLASS[display.tone])}>
              {money.format(display.value)}
            </span>
          </div>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2">{children}</div>
      </div>
    );
  }

  return (
    <div className={cn("flex w-full flex-col gap-4", layout === "stacked" && "sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm">
        <div className="flex items-center justify-between text-muted-foreground">
          <span>Subtotal</span>
          <span>{money.format(subtotal)}</span>
        </div>
        <div className="flex items-center justify-between text-muted-foreground">
          <span>IVA ({taxRate}%)</span>
          <span>{money.format(iva)}</span>
        </div>
        <div className="flex items-center justify-between font-medium text-foreground">
          <span>Total</span>
          <span>{money.format(total)}</span>
        </div>
        {paid > 0 && (
          <div className="flex items-center justify-between text-muted-foreground">
            <span>Pagado</span>
            <span>{money.format(paid)}</span>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-dashed pt-2">
          <span className="font-medium text-muted-foreground">{display.label}</span>
          <span className={cn("text-xl font-bold tabular-nums", BALANCE_TONE_CLASS[display.tone])}>
            {money.format(display.value)}
          </span>
        </div>
      </div>

      <div className={layout === "stacked" ? "grid w-full gap-2 sm:w-44" : "flex w-full items-center justify-end gap-2"}>
        {children}
      </div>
    </div>
  );
}
