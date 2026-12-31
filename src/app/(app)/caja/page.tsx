"use client";

import { CASH_TOUR } from "@/lib/tours";
import { formatDay } from "@/lib/format-day";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { format } from "date-fns";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import * as money from "@convex/lib/money";
import { isStaleCash } from "@convex/lib/dates";
import { useOrg } from "@/components/providers/org-provider";
import { useNewShortcut } from "@/hooks/use-new-shortcut";
import { AppHeader } from "@/components/app-header";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Drawer, DrawerClose, DrawerDescription, DrawerFooter, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { toastManager } from "@/components/ui/toast";
import { ArrowLeftRightIcon, BanknoteIcon, CalendarIcon, CreditCardIcon, PlusIcon } from "@/components/icons";
import { CollectionTotals } from "@/components/finanzas/collection-totals";
import { MovementDrawer } from "@/components/finanzas/movement-drawer";
import { MovementsList, type FinanceTransaction } from "@/components/finanzas/movements-list";
import { CASH_TABS, ModuleTabs } from "@/components/finanzas/module-tabs";
import { useMovements } from "@/components/finanzas/use-movements";
import { cn } from "@/lib/utils";

const formatMoney = (value: number) => money.format(value);

export default function CajaPage() {
  const { orgId, isManager } = useOrg();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { dashboard, loading, all, rows, query, dateLabel, searchField } = useMovements({ openCash: true });
  const [cashDrawer, setCashDrawer] = useState(false);
  const [closeCashDrawer, setCloseCashDrawer] = useState(false);
  const [movementDrawer, setMovementDrawer] = useState(false);
  const [openingAmount, setOpeningAmount] = useState("0");
  const [openingDate, setOpeningDate] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [openedBy, setOpenedBy] = useState("");
  const collected = useQuery(api.cashSessions.openCollections, orgId && closeCashDrawer ? { orgId } : "skip");
  const openCashSession = useMutation(api.finances.openCashSession);
  const closeCashSession = useMutation(api.finances.closeCashSession);
  const currentUser = useQuery(api.users.currentUser);

  useNewShortcut(() => setMovementDrawer(true));

  useEffect(() => {
    if (searchParams.get("new") !== "1") return;
    queueMicrotask(() => setMovementDrawer(true));
    router.replace("/caja", { scroll: false });
  }, [router, searchParams]);

  // La caja muestra el efectivo y lo cobrado por banco desde órdenes y ventas
  const inCash = (tx: FinanceTransaction) =>
    tx.method === "Efectivo" || (tx.method !== "Banco" && tx.flow === "Ingreso" && (tx.sourceModule === "ordenes" || tx.sourceModule === "ventas"));
  const cashRows = rows.filter(inCash);
  cashRows.sort((a, b) => b.createdAt - a.createdAt);
  // Los saldos son de toda la caja: buscar en la lista no los cambia
  const collectedBy = (method: "Transferencia" | "Tarjeta") =>
    money.sum(all.filter((tx) => inCash(tx) && tx.method === method && !tx.reversal && !tx.reversed).map((tx) => tx.grossAmount ?? tx.amount));

  const summary = dashboard?.totals ?? { closing: 0, openingAmount: 0, sessionIn: 0, sessionOut: 0 };
  const cashSessionState = dashboard?.session
    ? {
        open: dashboard.session.status === "open",
        openingDate: dashboard.session.openingDate,
        openedBy: dashboard.session.openedBy,
        openedAt: dashboard.session.openedAt,
        openingAmount: dashboard.session.openingAmount,
      }
    : { open: false, openingAmount: 0 };

  const [savingCash, setSavingCash] = useState(false);
  const runCash = async (action: () => Promise<unknown>, title: string) => {
    setSavingCash(true);
    try {
      await action();
      return true;
    } catch (error) {
      toastManager.add({ type: "error", title, description: errorMessage(error, "Inténtalo de nuevo.") });
      return false;
    } finally {
      setSavingCash(false);
    }
  };

  const startOpenCash = () => {
    // Fecha local de hoy, aunque la pantalla lleve abierta desde ayer
    setOpeningDate(format(new Date(), "yyyy-MM-dd"));
    setOpenedBy((current) => current || currentUser?.name || "");
    setCashDrawer(true);
  };

  const handleOpenCash = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!orgId) return;
    if (!openingDate || !openedBy.trim()) {
      toastManager.add({ type: "error", title: "Falta quién abre la caja" });
      return;
    }
    const [year, month, day] = openingDate.split("-").map(Number);
    const ok = await runCash(
      () =>
        openCashSession({
          orgId,
          openingAmount: Number(openingAmount || "0"),
          openingDate: new Date(year, month - 1, day).getTime(),
          openedBy: openedBy.trim(),
        }),
      "No se pudo abrir la caja",
    );
    if (!ok) return;
    setCashDrawer(false);
    setOpeningAmount("0");
    setOpenedBy("");
  };

  const [counted, setCounted] = useState("");
  const [closingNotes, setClosingNotes] = useState("");
  const countedAmount = counted.trim() === "" ? null : Number(counted);
  const difference = countedAmount === null ? null : money.sub(countedAmount, summary.closing);

  const handleCloseCash = async () => {
    if (!orgId || countedAmount === null) return;
    const ok = await runCash(() => closeCashSession({ orgId, countedAmount, notes: closingNotes }), "No se pudo cerrar la caja");
    if (!ok) return;
    setCloseCashDrawer(false);
    setCounted("");
    setClosingNotes("");
    toastManager.add({ type: "success", title: "Caja cerrada", description: "Disponible en Caja diaria → Cierres." });
  };

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
      <AppHeader tour={CASH_TOUR} title="Caja diaria" mobileTitle="Caja" stacked search={searchField} />
      <ModuleTabs tabs={CASH_TABS}>
        <Button data-tour="caja-movimiento" onClick={() => setMovementDrawer(true)} size="sm" aria-label="Nuevo movimiento">
          <PlusIcon className="size-4" />
          <span className="hidden sm:inline">Movimiento</span>
        </Button>
      </ModuleTabs>

      <main className="flex min-w-0 flex-1 flex-col gap-5 overflow-y-auto p-4 sm:p-6 xl:flex-row xl:overflow-hidden">
        <aside className="flex w-full flex-col gap-5 xl:w-[25%] xl:shrink-0 xl:overflow-y-auto">
          <section data-tour="caja-estado">
            {loading ? (
              <Skeleton className="h-28 rounded-3xl" />
            ) : (
              <div
              className={cn(
                "flex flex-col gap-2 rounded-3xl border p-3 sm:p-4 transition-colors",
                cashSessionState.open
                  ? "border-success/20 bg-success/5"
                  : "border-border bg-muted/70 text-muted-foreground",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs uppercase tracking-[0.24em] text-muted-foreground">Caja diaria</p>
                {(isManager || !cashSessionState.open) && <Button
                  variant={cashSessionState.open ? "destructive" : "default"}
                  size="sm"
                  className="shrink-0"
                  onClick={() => (cashSessionState.open ? setCloseCashDrawer(true) : startOpenCash())}
                >
                  <span className="hidden sm:inline">
                    {cashSessionState.open ? "Cerrar caja" : "Abrir caja"}
                  </span>
                  <span className="sm:hidden">{cashSessionState.open ? "Cerrar" : "Abrir"}</span>
                </Button>}
              </div>
              {cashSessionState.openingDate ? (
                <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <span>Fecha {formatDay(cashSessionState.openingDate)}{cashSessionState.openedBy ? ` · ${cashSessionState.openedBy}` : ""}</span>
                </div>
              ) : null}

              {cashSessionState.open && cashSessionState.openedAt !== undefined && isStaleCash(cashSessionState.openedAt) && (
                <p role="alert" className="text-sm font-medium text-destructive-foreground">
                  Caja de un día anterior. Ciérrala y abre la de hoy para registrar efectivo.
                </p>
              )}

              {cashSessionState.open ? (
                <dl className="grid grid-cols-3 gap-2">
                  {[
                    ["Fondo inicial", summary.openingAmount],
                    ["Entradas", summary.sessionIn],
                    ["Salidas", summary.sessionOut],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-xl border bg-muted/20 px-3 py-2">
                      <dt className="text-3xs uppercase tracking-wide text-muted-foreground">{label}</dt>
                      <dd className="mt-0.5 text-base font-semibold tabular-nums">{formatMoney(value as number)}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </div>
            )}
          </section>

          <section data-tour="caja-saldos" className="space-y-2">
            <h2 className="text-base font-semibold">Saldos por método</h2>
            <dl className="divide-y rounded-2xl border bg-background">
              {([
                ["Efectivo en caja", summary.closing, BanknoteIcon],
                ["Transferencias", collectedBy("Transferencia"), ArrowLeftRightIcon],
                ["Tarjetas", collectedBy("Tarjeta"), CreditCardIcon],
              ] as const).map(([label, value, Icon]) => (
                <div key={label} className="flex items-center justify-between gap-3 px-3 py-3">
                  <dt className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Icon size={16} aria-hidden="true" />
                    {label}
                  </dt>
                  <dd className="text-base font-semibold tabular-nums">{loading ? <Skeleton className="h-5 w-16" /> : formatMoney(value)}</dd>
                </div>
              ))}
            </dl>
          </section>
        </aside>
        <MovementsList
          title="Movimientos de caja"
          dateLabel={dateLabel}
          emptyText={query ? "Ningún movimiento coincide con la búsqueda." : dashboard?.session ? "Todavía no hay movimientos en esta caja." : "Abre la caja para ver sus movimientos. Los días anteriores están en Cierres y en Bancos."}
          rows={cashRows}
          loading={loading}
          balanceOf={(tx) => tx.cashBalance}
          resetKey={[query, dashboard?.session?._id]}
        />
      </main>

      <Drawer position="right" open={cashDrawer} onOpenChange={setCashDrawer}>
        <DrawerPopup variant="inset">
          <DrawerHeader>
            <DrawerTitle>Abrir caja diaria</DrawerTitle>
            <DrawerDescription>
              Define la fecha de apertura, quién abre y el monto inicial.
            </DrawerDescription>
          </DrawerHeader>
          <form onSubmit={handleOpenCash} className="flex min-h-0 flex-1 flex-col">
            <DrawerPanel className="grid gap-4">
              <div className="space-y-2">
                <Label htmlFor="openingDate">Fecha de apertura</Label>
                <Popover>
                  <PopoverTrigger
                    render={
                      <Button variant="outline" type="button" className="w-full justify-start">
                        <CalendarIcon className="size-4" />
                        <span>{format(new Date(`${openingDate}T00:00:00`), "dd/MM/yyyy")}</span>
                      </Button>
                    }
                  />
                  <PopoverContent className="w-auto p-2">
                    <Calendar
                      mode="single"
                      selected={new Date(`${openingDate}T00:00:00`)}
                      onSelect={(date) => {
                        if (!date) return;
                        setOpeningDate(format(date, "yyyy-MM-dd"));
                      }}
                      disabled={{ after: new Date() }}
                    />
                  </PopoverContent>
                </Popover>
              </div>
              <div className="space-y-2">
                <Label htmlFor="openedBy">Abre</Label>
                <Input
                  id="openedBy"
                  value={openedBy}
                  onChange={(e) => setOpenedBy(e.target.value)}
                  placeholder="Nombre de quien abre la caja"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="openingAmount">Monto inicial</Label>
                <Input
                  id="openingAmount"
                  type="number"
                  min="0"
                  step="0.01"
                  value={openingAmount}
                  onChange={(e) => setOpeningAmount(e.target.value)}
                />
              </div>
            </DrawerPanel>
            <DrawerFooter>
              <DrawerClose render={<Button variant="outline" type="button">Cancelar</Button>} />
              <Button type="submit" loading={savingCash}>Abrir caja</Button>
            </DrawerFooter>
          </form>
        </DrawerPopup>
      </Drawer>

      <Drawer position="right" open={closeCashDrawer} onOpenChange={setCloseCashDrawer}>
        <DrawerPopup variant="inset">
          <DrawerHeader>
            <DrawerTitle>Cerrar caja diaria</DrawerTitle>
            <DrawerDescription>
              Ingresa el efectivo contado para el arqueo.
            </DrawerDescription>
          </DrawerHeader>
          <div className="flex min-h-0 flex-1 flex-col">
            <DrawerPanel className="grid content-start gap-5">
              <div className="rounded-2xl border bg-muted/40 p-4 text-center">
                <p className="text-sm text-muted-foreground">Efectivo esperado</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">{formatMoney(summary.closing)}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Fondo {formatMoney(summary.openingAmount)} + entradas {formatMoney(summary.sessionIn)} − salidas {formatMoney(summary.sessionOut)}
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="counted">Efectivo contado</Label>
                <Input id="counted" autoFocus inputMode="decimal" type="number" min="0" step="0.01" placeholder="0.00" value={counted} onChange={(e) => setCounted(e.target.value)} />
                <div
                  role="status"
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-xl border px-4 py-3",
                    difference === null ? "text-muted-foreground"
                      : difference === 0 ? "border-success/30 bg-success/10 text-success-foreground"
                      : difference > 0 ? "border-warning/30 bg-warning/10 text-warning-foreground"
                      : "border-destructive/30 bg-destructive/10 text-destructive-foreground",
                  )}
                >
                  <span className="text-sm font-medium">
                    {difference === null ? "Diferencia" : difference === 0 ? "Cuadrado" : difference > 0 ? "Sobran" : "Faltan"}
                  </span>
                  <span className="text-xl font-semibold tabular-nums">{difference === null ? "—" : formatMoney(Math.abs(difference))}</span>
                </div>
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium">Cobrado por banco <span className="font-normal text-muted-foreground">· informativo, registrado en Bancos</span></p>
                {collected === undefined ? <p className="text-sm text-muted-foreground">Cargando…</p> : <CollectionTotals {...collected} />}
              </div>
              <div className="space-y-2">
                <Label htmlFor="closingNotes">Observaciones (opcional)</Label>
                <Input id="closingNotes" value={closingNotes} onChange={(e) => setClosingNotes(e.target.value)} />
              </div>
              <p className="text-sm text-muted-foreground">Al cerrar, lo contado se registra como retiro y la caja queda en cero.</p>
            </DrawerPanel>
            <DrawerFooter>
              <DrawerClose render={<Button variant="outline" type="button">Volver</Button>} />
              <Button type="button" variant="destructive" loading={savingCash} disabled={countedAmount === null || !(countedAmount >= 0)} onClick={handleCloseCash}>
                Confirmar cierre
              </Button>
            </DrawerFooter>
          </div>
        </DrawerPopup>
      </Drawer>

      <MovementDrawer scope="caja" cashOpen={loading || cashSessionState.open} open={movementDrawer} onClose={() => setMovementDrawer(false)} />
    </div>
  );
}
