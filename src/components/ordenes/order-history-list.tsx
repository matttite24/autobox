"use client";

import { useEffect, useMemo, useCallback, useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { useOrg } from "@/components/providers/org-provider";
import { AppHeader } from "@/components/app-header";
import { Skeleton } from "@/components/ui/skeleton";
import { OrderDetailsDrawer } from "@/components/ordenes/order-details-drawer";
import { CotizacionDetailsDrawer } from "@/components/ordenes/cotizacion-details-drawer";
import { type Doc } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Calendar01Icon, Cancel01Icon, FileEditIcon, PlusSignIcon, Task01Icon } from "hugeicons-react";
import { useAssetConfig } from "@/hooks/use-asset-config";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import PresetCalendar from "@/components/p-calendar-21";
import { DateRange } from "react-day-picker";
import { FilterChips, type ChipOption } from "@/components/list-toolbar";
import { ContactActions, MobileCard, MobileList } from "@/components/mobile-list";
import { ORDER_STATUS_LABELS } from "@/components/ordenes/order-status-badge";
import { CreditLabel } from "./credit-label";
import { invoiceLabel, type Invoice } from "@/components/facturacion/invoice-card";
import { cn } from "@/lib/utils";
import { OrdenForm } from "@/components/ordenes/orden-form";
import { useSearchParams, useRouter } from "next/navigation";
import { useNewShortcut } from "@/hooks/use-new-shortcut";
import { usePagination } from "@/hooks/use-pagination";
import { PaginationBar } from "@/components/pagination-bar";
import { useDebounce } from "@/hooks/use-debounce";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import * as money from "@convex/lib/money";
import { searchMatcher } from "@convex/lib/searchText";

type WorkOrderDoc = Doc<"work_orders">;
type WorkOrderItem = NonNullable<WorkOrderDoc["items"]>[number];
type WorkOrderHistoryView = WorkOrderDoc & {
  clientName: string;
  clientData?: Doc<"clients"> | null;
  vehicleData?: Doc<"vehicles"> | null;
};

/** Fecha que ordena el historial: cuándo se cerró la orden (las cotizaciones, cuándo se crearon). */
const docDate = (o: WorkOrderDoc) =>
  o.kind === "cotizacion" ? o._creationTime : (o.statusChangedAt ?? o.updatedAt ?? o._creationTime);

/** Estado como punto de color y texto: en una lista larga una pastilla rellena por fila domina más que el dato. */
function StatusLabel({ status, label }: { status: string; label?: string }) {
  const dot = status === "Cancelada" ? "bg-destructive" : status === "Completada" ? "bg-success" : "bg-warning";
  return (
    <span className={cn("inline-flex items-center gap-2 text-sm", status === "Cancelada" ? "text-muted-foreground" : "text-foreground")}>
      <span className={cn("size-1.5 shrink-0 rounded-full", dot)} aria-hidden="true" />
      {label ?? ORDER_STATUS_LABELS[status] ?? status}
    </span>
  );
}

const HISTORY_STATUSES = new Set(["Completada", "Cancelada"]);

type StatusFilter = "Todas" | "Completada" | "SinFacturar" | "Credito" | "Cancelada";

const STATUS_OPTIONS: ChipOption<StatusFilter>[] = [
  { value: "Todas", label: "Todas" },
  { value: "Completada", label: "Completadas", dot: "bg-success" },
  { value: "SinFacturar", label: "Sin facturar", dot: "bg-muted-foreground" },
  { value: "Credito", label: "A crédito", dot: "bg-warning" },
  { value: "Cancelada", label: "Canceladas", dot: "bg-destructive" },
];

/** Cerrada a crédito y todavía con saldo. */
const owesOnCredit = (o: WorkOrderDoc, taxRate: number) => {
  if (o.status !== "Completada" || !o.credit) return false;
  const total = money.withTax(money.sum((o.items ?? []).map((item) => item.total)), taxRate).total;
  return money.compare(total, money.sum((o.payments ?? []).map((p) => p.amount))) > 0;
};

/** Cerrada y sin factura en trámite ni emitida (una rechazada hay que volver a enviarla). */
const needsInvoice = (o: WorkOrderDoc) => o.status === "Completada" && o.facturacionStatus !== "enviada" && o.facturacionStatus !== "enviando";

/** En qué va la factura de una orden cerrada. Una de prueba se indica como tal: la real sigue pendiente. */
function InvoiceStatus({ order, test }: { order: WorkOrderDoc; test?: Invoice["estado"] }) {
  if (order.status !== "Completada") return <span className="text-sm text-muted-foreground">—</span>;
  const { facturacionStatus: status, facturacionLabel: label } = order;
  const [dot, text] =
    status === "error"
      ? ["bg-destructive", "Rechazada"]
      : status === "enviando"
        ? ["bg-warning", label ?? "Factura en proceso"]
        : status === "enviada"
          ? [label?.startsWith("Facturado") ? "bg-success" : "bg-warning", label ?? "Facturada"]
          : test
            ? [test === "RECHAZADA" ? "bg-destructive" : "bg-info", `Prueba · ${invoiceLabel(test)}`]
            : ["bg-muted-foreground/50", "Sin facturar"];
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <span className={cn("size-1.5 shrink-0 rounded-full", dot)} aria-hidden="true" />
      {text}
    </span>
  );
}

export type HistoryView = "historial" | "cotizaciones";

/** Lista del historial: órdenes cerradas o anuladas, o cotizaciones, según la vista. */
export function OrderHistoryList({ view, originFilter }: { view: HistoryView; originFilter?: React.ReactNode }) {
  const { orgId } = useOrg();
  const assetConfig = useAssetConfig();
  const searchParams = useSearchParams();
  const router = useRouter();
  const orders = useQuery(api.work_orders.getHistory, orgId ? { orgId } : "skip") as WorkOrderHistoryView[] | undefined;
  const settings = useQuery(api.organizations.settings, orgId ? { orgId } : "skip");
  const taxRate = settings?.taxRate ?? 15;
  const [search, setSearch] = useState(() => searchParams.get("q") ?? "");
  // Un solo drawer para toda la lista: abre la fila elegida
  const [openId, setOpenId] = useState<string | null>(null);
  const [lastOpenedId, setLastOpenedId] = useState<string | null>(null);
  const openRow = (id: string) => { setLastOpenedId(id); setOpenId(id); };
  const debouncedSearch = useDebounce(search);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("Todas");
  const [dateRange, setDateRange] = useState<DateRange | undefined>(undefined);
  const [newFormOpen, setNewFormOpen] = useState(false);
  const [newCotizacionOpen, setNewCotizacionOpen] = useState(false);
  const activeTab = view;
  const basePath = view === "historial" ? "/ordenes/historial" : "/ordenes/cotizaciones";

  const today = useMemo(() => new Date(), []);

  const applyFilters = useCallback((list: WorkOrderHistoryView[]) => {
    let result = list.toSorted((a, b) => docDate(b) - docDate(a));

    if (dateRange?.from) {
      result = result.filter((o) => {
        const orderDate = new Date(docDate(o));
        if (dateRange.from && orderDate < dateRange.from) return false;
        if (dateRange.to) {
          const toDate = new Date(dateRange.to);
          toDate.setDate(toDate.getDate() + 1);
          if (orderDate >= toDate) return false;
        }
        return true;
      });
    }

    if (debouncedSearch.trim()) {
      const matches = searchMatcher(debouncedSearch);
      result = result.filter((o) =>
        matches(
          `${o.kind === "cotizacion" ? "COT" : "ORD"}-${o.number?.toString().padStart(4, "0")}`,
          o.clientName,
          o.vehicleData?.make,
          o.vehicleData?.model,
          o.vehicleData?.plate,
          o.vehicleData ? undefined : o.vehicle,
          o.symptoms || o.issue,
          ...(o.items ?? []).map((item) => item.description),
        ),
      );
    }
    return result;
  }, [debouncedSearch, dateRange]);

  const sortedOrders = useMemo(() => {
    if (!orders) return undefined;
    const historial = orders.filter((o) => o.kind !== "cotizacion" && HISTORY_STATUSES.has(o.status) && (statusFilter === "Todas" || (statusFilter === "Credito" ? owesOnCredit(o, taxRate) : statusFilter === "SinFacturar" ? needsInvoice(o) : o.status === statusFilter)));
    return applyFilters(historial);
  }, [orders, applyFilters, statusFilter, taxRate]);

  const sortedCotizaciones = useMemo(() => {
    if (!orders) return undefined;
    const cots = orders.filter((o) => o.kind === "cotizacion");
    return applyFilters(cots);
  }, [orders, applyFilters]);

  const filtering = Boolean(debouncedSearch.trim() || dateRange?.from || statusFilter !== "Todas");
  const clearFilters = () => { setSearch(""); setDateRange(undefined); setStatusFilter("Todas"); };
  const colCount = activeTab === "historial" ? 8 : 6;
  // Se conserva la última fila abierta mientras el panel anima su cierre
  const drawerOrder = orders?.find((o) => o._id === lastOpenedId) ?? null;
  const activeList = activeTab === "historial" ? sortedOrders : sortedCotizaciones;
  const { page, setPage, totalPages, paginatedItems: pagedOrders, total } = usePagination(activeList, 20, [debouncedSearch, statusFilter, dateRange, activeTab]);
  const sourceIds = view === "historial" ? (pagedOrders ?? []).filter((o) => o.status === "Completada").map((o) => String(o._id)) : [];
  const testRows = useQuery(api.countelseg.publico.pruebas, orgId && sourceIds.length ? { orgId, sourceIds } : "skip");
  const tests = new Map(testRows?.map((row) => [row.sourceId, row.estado]));

  useEffect(() => {
    const orderParam = searchParams.get("orderId");
    if (orderParam && orders?.some((o) => o._id === orderParam)) {
      queueMicrotask(() => openRow(orderParam));
      router.replace(basePath, { scroll: false });
      return;
    }
    const param = searchParams.get("new");
    if (param === "1") {
      queueMicrotask(() => setNewFormOpen(true));
      router.replace(basePath, { scroll: false });
    } else if (param === "cotizacion") {
      queueMicrotask(() => setNewCotizacionOpen(true));
      router.replace(basePath, { scroll: false });
    }
  }, [searchParams, router, orders, basePath]);

  useNewShortcut(() => {
    if (activeTab === "cotizaciones") setNewCotizacionOpen(true);
    else setNewFormOpen(true);
  });

  return (
    <div className="flex flex-col h-full w-full min-w-0 overflow-hidden">
      <AppHeader
        title={view === "historial" ? "Historial de Órdenes" : "Cotizaciones"}
        mobileTitle={view === "historial" ? "Historial" : "Cotizaciones"}
        stacked
        search={{ value: search, onChange: setSearch, placeholder: activeTab === "cotizaciones" ? "Buscar cotizaciones..." : "Buscar órdenes..." }}
        filtersActive={filtering}
        onClearFilters={clearFilters}
        filters={
          <>
            {originFilter}
            {activeTab === "historial" && <FilterChips label="Estado de la orden" caption="Estado:" value={statusFilter} onChange={setStatusFilter} options={STATUS_OPTIONS} />}
            <div className="flex shrink-0 items-center gap-1">
              <Popover>
                <PopoverTrigger
                  render={
                    <Button variant={dateRange?.from ? "secondary" : "outline"} size="sm" className="gap-1.5 rounded-full px-3 before:rounded-full" aria-label="Filtrar por fecha">
                      <Calendar01Icon className="size-4" />
                      {dateRange?.from ? (
                        <span className="text-xs tabular-nums">
                          {format(dateRange.from, "d MMM", { locale: es })}
                          {dateRange.to ? ` – ${format(dateRange.to, "d MMM", { locale: es })}` : ""}
                        </span>
                      ) : (
                        <span className="text-sm font-normal">Fecha</span>
                      )}
                    </Button>
                  }
                />
                <PopoverContent className="w-auto p-2">
                  <PresetCalendar selected={dateRange} onSelect={setDateRange} disabled={[{ after: today }]} />
                </PopoverContent>
              </Popover>
              {dateRange?.from && (
                <Button type="button" variant="ghost" size="icon-sm" aria-label="Quitar filtro de fecha" className="text-muted-foreground" onClick={() => setDateRange(undefined)}>
                  <Cancel01Icon className="size-4" />
                </Button>
              )}
            </div>
          </>
        }
        view={
          activeTab === "cotizaciones" ? (
            <Button size="sm" className="shrink-0 gap-1.5" onClick={() => setNewCotizacionOpen(true)}>
              <FileEditIcon className="size-4" />
              <span className="hidden sm:inline">Nueva Cotización</span>
            </Button>
          ) : (
            <Button size="sm" className="shrink-0 gap-1.5" onClick={() => setNewFormOpen(true)}>
              <PlusSignIcon className="size-4" />
              <span className="hidden sm:inline">Nueva Orden</span>
            </Button>
          )
        }
      >
        <OrdenForm open={newFormOpen} onOpenChange={setNewFormOpen} />
        <OrdenForm open={newCotizacionOpen} onOpenChange={setNewCotizacionOpen} kind="cotizacion" />
      </AppHeader>

      <main className="flex-1 min-w-0 flex flex-col overflow-hidden">

        <div className="flex-1 overflow-y-auto">
          <MobileList
            loading={activeList === undefined}
            empty={activeList?.length === 0 ? (
              <>
                <p>{filtering ? "Sin coincidencias con los filtros actuales." : activeTab === "cotizaciones" ? "No hay cotizaciones." : "No hay órdenes en el historial."}</p>
                {filtering && <Button variant="outline" size="sm" onClick={clearFilters}>Limpiar filtros</Button>}
              </>
            ) : undefined}
          >
            {(pagedOrders ?? []).map((order) => {
              const isCot = order.kind === "cotizacion";
              const view = order as WorkOrderHistoryView;
              const total = money.withTax(money.sum((order.items ?? []).map((item: WorkOrderItem) => item.total)), taxRate).total;
              const balance = money.sub(total, money.sum((order.payments ?? []).map((p) => p.amount)));
              const docNum = `${isCot ? "COT" : "ORD"}-${order.number?.toString().padStart(4, "0")}`;
              const vehicle = view.vehicleData
                ? [view.vehicleData.make, view.vehicleData.model, view.vehicleData.plate].filter(Boolean).join(" ")
                : order.vehicle;
              const owes = !isCot && balance > 0 && order.status !== "Cancelada";
              const phone = view.clientData?.phone;
              return (
                <MobileCard
                  key={order._id}
                  label={`Abrir ${docNum}`}
                  onOpen={() => openRow(order._id)}
                  actions={phone ? <ContactActions phone={phone} name={view.clientName ?? "cliente"} /> : undefined}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-semibold">{docNum}</span>
                    {isCot ? <StatusLabel status="Pendiente" label="Cotización" /> : <StatusLabel status={order.status} />}
                  </div>
                  {order.credit && owes && <CreditLabel credit={order.credit} />}
                  {!isCot && order.status === "Completada" && <div className="mt-1"><InvoiceStatus order={order} test={tests.get(order._id)} /></div>}
                  <p className="mt-1">{view.clientName || "Sin cliente"}</p>
                  {vehicle && <p className="text-sm text-muted-foreground">{vehicle}</p>}
                  <div className="mt-2 flex items-end justify-between gap-3 text-sm">
                    <span className="text-muted-foreground">{format(new Date(docDate(order)), "d MMM yyyy", { locale: es })}</span>
                    <span className="text-right tabular-nums">
                      <span className="font-semibold">{money.format(total)}</span>
                      {owes && <span className="block text-xs text-warning-foreground">Saldo {money.format(balance)}</span>}
                    </span>
                  </div>
                </MobileCard>
              );
            })}
          </MobileList>
          <div className="hidden overflow-auto md:block">
            <Table>
              <TableHeader className="[&_th]:bg-muted/72 [&_th:first-child]:pl-6 [&_th:last-child]:pr-6">
                <TableRow>
                  <TableHead className="w-[110px] h-9 text-xs font-semibold text-foreground/80">{activeTab === "cotizaciones" ? "Cotización #" : "Orden #"}</TableHead>
                  <TableHead className="h-9 text-xs font-semibold text-foreground/80">{activeTab === "cotizaciones" ? "Creada" : "Cierre"}</TableHead>
                  <TableHead className="h-9 text-xs font-semibold text-foreground/80">Cliente</TableHead>
                  <TableHead className="hidden md:table-cell h-9 text-xs font-semibold text-foreground/80">{assetConfig.assetLabel}</TableHead>
                  <TableHead className="h-9 text-xs font-semibold text-foreground/80">Estado</TableHead>
                  {activeTab === "historial" && <TableHead className="h-9 text-xs font-semibold text-foreground/80">Factura</TableHead>}
                  <TableHead className="text-right h-9 text-xs font-semibold text-foreground/80">Total</TableHead>
                  {activeTab === "historial" && <TableHead className="hidden text-right sm:table-cell h-9 text-xs font-semibold text-foreground/80">Saldo</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody className="[&_td]:py-3.5 [&_td:first-child]:pl-6 [&_td:last-child]:pr-6">
                {activeList === undefined ? (
                  Array.from({ length: 6 }, (_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={colCount}><Skeleton className="h-4 w-full max-w-md" /></TableCell>
                    </TableRow>
                  ))
                ) : activeList.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={colCount} className="h-24 text-center text-muted-foreground">
                      <div className="flex flex-col items-center justify-center gap-2 py-4">
                        {filtering ? (
                          <>
                            <p>Sin coincidencias con los filtros actuales.</p>
                            <Button variant="outline" size="sm" onClick={clearFilters}>
                              Limpiar filtros
                            </Button>
                          </>
                        ) : activeTab === "cotizaciones" ? (
                          <>
                            <FileEditIcon className="size-8 text-muted-foreground" />
                            <p>No hay cotizaciones.</p>
                            <Button variant="outline" size="sm" onClick={() => setNewCotizacionOpen(true)}>
                              Crear primera cotización
                            </Button>
                          </>
                        ) : (
                          <>
                            <Task01Icon className="size-8 text-muted-foreground" />
                            <p>No hay órdenes en el historial.</p>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  (pagedOrders ?? []).map((order) => {
                    const isCot = order.kind === "cotizacion";
                    const view = order as WorkOrderHistoryView;
                    const total = money.withTax(money.sum((order.items ?? []).map((item: WorkOrderItem) => item.total)), taxRate).total;
                    const balance = money.sub(total, money.sum((order.payments ?? []).map((p) => p.amount)));
                    const docNum = `${isCot ? "COT" : "ORD"}-${order.number?.toString().padStart(4, "0")}`;
                    const vehicleLabel = view.vehicleData
                      ? `${view.vehicleData.make ?? ""} ${view.vehicleData.model ?? ""}`.trim()
                      : order.vehicle || `Sin ${assetConfig.assetLabel.toLowerCase()}`;

                    return (
                      // El botón del número se estira sobre la fila (after:inset-0): toda la fila abre el detalle con semántica de tabla intacta
                      <TableRow key={order._id} className="cursor-pointer border-border/60 hover:bg-muted/40">
                        <TableCell className="font-medium">
                          <button
                            type="button"
                            onClick={() => openRow(order._id)}
                            aria-haspopup="dialog"
                            className="rounded-sm outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
                          >
                            {docNum}
                          </button>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {format(new Date(docDate(order)), "d MMM, yyyy", { locale: es })}
                        </TableCell>
                        <TableCell>{view.clientName || "Sin cliente"}</TableCell>
                        <TableCell className="hidden text-muted-foreground md:table-cell">{vehicleLabel}</TableCell>
                        <TableCell>
                          {isCot ? <StatusLabel status="Pendiente" label="Cotización" /> : <StatusLabel status={order.status} />}
                          {order.credit && balance > 0 && order.status === "Completada" && <CreditLabel credit={order.credit} className="block" />}
                        </TableCell>
                        {activeTab === "historial" && (
                          <TableCell>
                            <InvoiceStatus order={order} test={tests.get(order._id)} />
                          </TableCell>
                        )}
                        <TableCell className="text-right font-medium tabular-nums">{money.format(total)}</TableCell>
                        {!isCot && (
                          <TableCell className={`hidden text-right tabular-nums sm:table-cell ${balance > 0 && order.status !== "Cancelada" ? "text-warning-foreground" : "text-muted-foreground"}`}>
                            {balance > 0 && order.status !== "Cancelada" ? money.format(balance) : "—"}
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </div>

        <div className="border-t bg-background px-6 py-4 shrink-0">
          <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} total={total} pageSize={20} />
        </div>
      </main>

      {drawerOrder &&
        (drawerOrder.kind === "cotizacion" ? (
          <CotizacionDetailsDrawer
            key={drawerOrder._id}
            order={drawerOrder as WorkOrderHistoryView}
            open={openId !== null}
            onOpenChange={(next) => !next && setOpenId(null)}
          />
        ) : (
          <OrderDetailsDrawer
            key={drawerOrder._id}
            order={drawerOrder}
            open={openId !== null}
            onOpenChange={(next) => !next && setOpenId(null)}
          />
        ))}
    </div>
  );
}
