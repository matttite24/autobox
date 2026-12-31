"use client";

import { BANK_TOUR } from "@/lib/tours";
import { useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import * as money from "@convex/lib/money";
import { useOrg } from "@/components/providers/org-provider";
import { useNewShortcut } from "@/hooks/use-new-shortcut";
import { AppHeader } from "@/components/app-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CheckIcon, PlusIcon } from "@/components/icons";
import { MovementDrawer } from "@/components/finanzas/movement-drawer";
import { MovementsList, periodTotals } from "@/components/finanzas/movements-list";
import { BANK_TABS, ModuleTabs } from "@/components/finanzas/module-tabs";
import { useMovements } from "@/components/finanzas/use-movements";
import { cn } from "@/lib/utils";

const formatMoney = (value: number) => money.format(value);
/** La cuenta que filtra la lista: relleno sólido, además del check. */
const ACTIVE = "border-transparent bg-foreground text-background hover:border-transparent hover:bg-foreground [&_*]:text-background [&_.bg-muted]:bg-background/20";

export default function BancosPage() {
  const { orgId } = useOrg();
  const { dashboard, loading, rows, query, dateRange, dateLabel, searchField, calendar } = useMovements();
  const [selectedBankId, setSelectedBankId] = useState<string | null>(null);
  const [selectedPaymentNetworkId, setSelectedPaymentNetworkId] = useState<string | null>(null);
  const [movementDrawer, setMovementDrawer] = useState(false);
  const banks = useQuery(api.banks.get, orgId ? { orgId } : "skip");
  const paymentNetworks = useQuery(api.payment_networks.get, orgId ? { orgId } : "skip");

  useNewShortcut(() => setMovementDrawer(true));

  const bankRows = rows.filter((tx) => {
    if (selectedBankId) return tx.bankId === selectedBankId;
    if (selectedPaymentNetworkId) return tx.paymentNetworkId === selectedPaymentNetworkId;
    return tx.method !== "Efectivo";
  });
  // Viendo todo, ni los traspasos entre cuentas propias ni las liquidaciones son dinero nuevo
  const totals = periodTotals(selectedBankId ? bankRows : bankRows.filter((tx) => tx.source !== "Entre cuentas" && tx.kind !== "Liquidación"));
  const title =
    banks?.find((bank) => bank._id === selectedBankId)?.name ??
    paymentNetworks?.find((network) => network._id === selectedPaymentNetworkId)?.name ??
    "Todos los movimientos";
  const totalBalance = money.sum((banks ?? []).map((bank) => bank.currentBalance ?? bank.initialBalance ?? 0));

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
      <AppHeader tour={BANK_TOUR} title="Bancos" mobileTitle="Bancos" stacked search={searchField} />
      <ModuleTabs tabs={BANK_TABS}>
        <Button data-tour="banco-movimiento" onClick={() => setMovementDrawer(true)} size="sm" aria-label="Nuevo movimiento">
          <PlusIcon className="size-4" />
          <span className="hidden sm:inline">Movimiento</span>
        </Button>
      </ModuleTabs>

      <main className="flex min-w-0 flex-1 flex-col gap-5 overflow-y-auto p-4 sm:p-6 xl:flex-row xl:overflow-hidden">
        {/* En pantallas chicas las cuentas son una fila que se desliza, para dejar el alto a los movimientos */}
        <aside data-tour="banco-cuentas" className="-mx-4 flex shrink-0 items-stretch gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:-mx-6 sm:px-6 xl:mx-0 xl:w-[25%] xl:flex-col xl:gap-5 xl:overflow-x-visible xl:overflow-y-auto xl:px-0">
          <button
            type="button"
            aria-pressed={!selectedBankId && !selectedPaymentNetworkId}
            onClick={() => { setSelectedBankId(null); setSelectedPaymentNetworkId(null); }}
            className={cn("flex w-48 shrink-0 flex-col items-start justify-center gap-1 rounded-lg border bg-background px-3 py-2 text-left text-sm font-semibold xl:w-auto xl:flex-row xl:items-center xl:justify-between xl:gap-2", !selectedBankId && !selectedPaymentNetworkId && ACTIVE)}
          >
            <span className="flex items-center gap-1.5">
              {!selectedBankId && !selectedPaymentNetworkId && <CheckIcon className="size-4" aria-hidden="true" />}
              Todas las cuentas
            </span>
            {banks === undefined ? <Skeleton className="h-5 w-20" /> : <span className="tabular-nums">{formatMoney(totalBalance)}</span>}
          </button>
          <section className="contents xl:block xl:space-y-3">
            <h2 className="sr-only text-base font-semibold xl:not-sr-only">Cuentas bancarias</h2>
            <div className="contents xl:grid xl:grid-cols-1 xl:gap-2">
              {(banks ?? []).map((bank) => (
                <button
                  key={bank._id}
                  type="button"
                  aria-pressed={selectedBankId === bank._id}
                  onClick={() => {
                    setSelectedPaymentNetworkId(null);
                    setSelectedBankId((current) => (current === bank._id ? null : bank._id));
                  }}
                  className={cn(
                    "w-56 shrink-0 rounded-lg border bg-background px-2.5 py-2 text-left transition-colors xl:w-auto hover:border-primary/30 hover:bg-accent/20",
                    selectedBankId === bank._id && ACTIVE,
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge
                      variant={bank.status === "Activo" ? "default" : "secondary"}
                      className={cn(
                        "h-4.5 px-1.5 text-3xs",
                        bank.status === "Activo"
                          ? "border-success/30 bg-success/10 text-success-foreground"
                          : "border-border bg-muted text-foreground",
                      )}
                    >
                      {bank.status}
                    </Badge>
                    <span className="text-3xs uppercase tracking-wide text-muted-foreground">Saldo</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1 text-[12px] font-semibold leading-tight">
                        {selectedBankId === bank._id && <CheckIcon className="size-3.5 shrink-0" aria-hidden="true" />}
                        <span className="truncate">{bank.name}</span>
                      </p>
                      <p className="mt-0.5 truncate text-3xs text-muted-foreground">
                        {[bank.bankName, bank.accountNumber].filter(Boolean).join(" · ") || "Cuenta bancaria"}
                      </p>
                    </div>
                    <p className="shrink-0 text-[13px] font-semibold leading-none">
                      {formatMoney(bank.currentBalance ?? bank.initialBalance ?? 0)}
                    </p>
                  </div>
                </button>
              ))}
              {banks === undefined && [0, 1].map((i) => <Skeleton key={i} className="h-16 w-56 shrink-0 rounded-lg xl:w-auto" />)}
              {banks?.length === 0 ? (
                <div className="w-56 shrink-0 rounded-2xl border border-dashed bg-muted/10 p-4 text-sm text-muted-foreground xl:w-auto">
                  Todavía no hay cuentas bancarias creadas.
                </div>
              ) : null}
            </div>
          </section>

          <section className="contents xl:block xl:space-y-3">
            <h2 className="sr-only text-base font-semibold xl:not-sr-only">Redes de cobro</h2>
            <div className="contents xl:grid xl:grid-cols-1 xl:gap-2">
              {(paymentNetworks ?? []).map((network) => (
                <button
                  key={network._id}
                  type="button"
                  aria-pressed={selectedPaymentNetworkId === network._id}
                  onClick={() => {
                    setSelectedBankId(null);
                    setSelectedPaymentNetworkId((current) => (current === network._id ? null : network._id));
                  }}
                  className={cn(
                    "w-56 shrink-0 rounded-lg border bg-background px-2.5 py-2 text-left transition-colors xl:w-auto hover:border-primary/30 hover:bg-accent/20",
                    selectedPaymentNetworkId === network._id && ACTIVE,
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1 text-[12px] font-semibold leading-tight">
                        {selectedPaymentNetworkId === network._id && <CheckIcon className="size-3.5 shrink-0" aria-hidden="true" />}
                        <span className="truncate">{network.name}</span>
                      </p>
                      <p className="mt-0.5 truncate text-3xs text-muted-foreground">
                        {network.alias || "Sin alias"} · Comisión {network.commissionRate.toFixed(2)}%
                      </p>
                    </div>
                    <p className="shrink-0 text-[13px] font-semibold leading-none">
                      {formatMoney(network.currentBalance ?? 0)}
                    </p>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-3xs text-muted-foreground">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-3xs font-medium",
                        network.status === "Activo"
                          ? "bg-success/10 text-success-foreground"
                          : "bg-muted text-foreground",
                      )}
                    >
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          network.status === "Activo" ? "bg-success" : "bg-muted-foreground/50",
                        )}
                      />
                      {network.status}
                    </span>
                    <span>Saldo pendiente</span>
                  </div>
                </button>
              ))}
              {paymentNetworks === undefined && [0, 1].map((i) => <Skeleton key={i} className="h-16 w-56 shrink-0 rounded-lg xl:w-auto" />)}
              {paymentNetworks?.length === 0 ? (
                <div className="w-56 shrink-0 rounded-2xl border border-dashed bg-muted/10 p-4 text-sm text-muted-foreground xl:w-auto">
                  Todavía no hay redes de cobro creadas.
                </div>
              ) : null}
            </div>
          </section>
        </aside>
        <MovementsList
          title={title}
          onClearFilter={selectedBankId || selectedPaymentNetworkId ? () => { setSelectedBankId(null); setSelectedPaymentNetworkId(null); } : undefined}
          dateLabel={dateLabel}
          calendar={calendar}
          rows={bankRows}
          loading={loading}
          totals={[["Ingresos", totals.ingresos], ["Egresos", totals.gastos], ["Neto", money.sub(totals.ingresos, totals.gastos)]]}
          balanceOf={(tx) => (selectedBankId ? tx.bankBalance : selectedPaymentNetworkId ? tx.networkBalance : tx.totalBalance)}
          resetKey={[query, dateRange, selectedBankId, selectedPaymentNetworkId]}
        />
      </main>

      <MovementDrawer scope="banco" cashOpen={loading || !!dashboard?.session} open={movementDrawer} onClose={() => setMovementDrawer(false)} />
    </div>
  );
}
