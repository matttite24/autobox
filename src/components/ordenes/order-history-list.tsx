"use client";

import { HISTORY_TOUR, QUOTES_TOUR } from "@/lib/tours";
import { docTaxRate } from "@convex/lib/taxes";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { useOrg } from "@/components/providers/org-provider";
import { AppHeader } from "@/components/app-header";
import { Skeleton } from "@/components/ui/skeleton";
import { OrderDetailsDrawer } from "@/components/ordenes/order-details-drawer";
import { CotizacionDetailsDrawer } from "@/components/ordenes/cotizacion-details-drawer";
import { type Doc, type Id } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { CalendarIcon, CloseIcon, FilePenIcon, PlusIcon, ClipboardListIcon, CheckCircleIcon, ReceiptIcon, CreditCardIcon } from "@/components/icons";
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
import { InvoiceStatus } from "@/components/facturacion/invoice-status";
import { cn } from "@/lib/utils";
import { OrdenForm } from "@/components/ordenes/orden-form";
import { useSearchParams, useRouter } from "next/navigation";
import { useNewShortcut } from "@/hooks/use-new-shortcut";
import { usePageSize } from "@/hooks/use-page-size";
import { useStableQuery } from "@/hooks/use-stable-query";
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

type WorkOrderDoc = Doc<"work_orders">;
type WorkOrderItem = NonNullable<WorkOrderDoc["items"]>[number];
type WorkOrderHistoryView = WorkOrderDoc & {
  clientName: string;
  clientData?: Doc<"clients"> | null;
  vehicleData?: Doc<"vehicles"> | null;
};

/** Fecha que muestra el historial: cuándo se cerró la orden (las cotizaciones, cuándo se crearon). */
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

type StatusFilter = "Todas" | "Completada" | "SinFacturar" | "Credito" | "Cancelada";

const STATUS_OPTIONS: ChipOption<StatusFilter>[] = [
  { value: "Todas", label: "Todas", icon: ClipboardListIcon },
  { value: "Completada", label: "Completadas", icon: CheckCircleIcon, iconClass: "text-success-foreground" },
  { value: "SinFacturar", label: "Sin facturar", icon: ReceiptIcon },
  { value: "Credito", label: "A crédito", icon: CreditCardIcon, iconClass: "text-warning-foreground" },
  { value: "Cancelada", label: "Canceladas", icon: CloseIcon, iconClass: "text-destructive-foreground" },
];

export type HistoryView = "historial" | "cotizaciones";

/** Lista del historial: órdenes cerradas o anuladas, o cotizaciones, según la vista. */
export function OrderHistoryList({ view, originFilter }: { view: HistoryView; originFilter?: React.ReactNode }) {
  const { orgId } = useOrg();
  const assetConfig = useAssetConfig();
  const searchParams = useSearchParams();
  const router = useRouter();
  const settings = useQuery(api.organizations.settings, orgId ? { orgId } : "skip");
  const [search, setSearch] = useState(() => searchParams.get("q") ?? "");
  // Un solo drawer para toda la lista: abre la fila elegida (o la que trae el enlace)
  const [openId, setOpenId] = useState<string | null>(() => searchParams.get("orderId"));
  const [lastOpenedId, setLastOpenedId] = useState<string | null>(openId);
  const openRow = (id: string) => { setLastOpenedId(id); setOpenId(id); };
  const debouncedSearch = useDebounce(search);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("Todas");
  const [dateRange, setDateRange] = useState<DateRange | undefined>(undefined);
  const [newFormOpen, setNewFormOpen] = useState(false);
  const [newCotizacionOpen, setNewCotizacionOpen] = useState(false);
  const activeTab = view;
  const basePath = view === "historial" ? "/ordenes/historial" : "/ordenes/cotizaciones";

  const today = useMemo(() => new Date(), []);

  // El día final entra completo
  const from = dateRange?.from?.getTime();
  const to = dateRange?.to ? new Date(dateRange.to.getFullYear(), dateRange.to.getMonth(), dateRange.to.getDate() + 1).getTime() : undefined;
  const [pageSize] = usePageSize(20);
  const [pageState, setPageState] = useState({ key: "", page: 1 });
  // Cambiar la búsqueda o un filtro vuelve a la primera página
  const key = JSON.stringify([debouncedSearch, statusFilter, from, to, view, pageSize]);
  if (pageState.key !== key) setPageState({ key, page: 1 });
  const result = useStableQuery(
    api.work_orders.history,
    orgId ? { orgId, view, status: statusFilter, search: debouncedSearch, from, to, page: pageState.key === key ? pageState.page : 1, size: pageSize } : "skip",
  );
  const rows = result?.rows as WorkOrderHistoryView[] | undefined;
  const total = result?.total ?? 0;
  const page = result?.page ?? 1;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const setPage = (next: number) => setPageState({ key, page: next });

  const filtering = Boolean(debouncedSearch.trim() || dateRange?.from || statusFilter !== "Todas");
  const clearFilters = () => { setSearch(""); setDateRange(undefined); setStatusFilter("Todas"); };
  const colCount = activeTab === "historial" ? 8 : 6;
  // Se conserva la última abierta mientras el panel anima su cierre; si no está en la página, se pide aparte
  const rowOrder = rows?.find((o) => o._id === lastOpenedId);
  const fetched = useQuery(
    api.work_orders.getById,
    lastOpenedId && rows && !rowOrder ? { id: lastOpenedId as Id<"work_orders"> } : "skip",
  ) as WorkOrderHistoryView | null | undefined;
  const drawerOrder = rowOrder ?? fetched ?? null;
  const sourceIds = view === "historial" ? (rows ?? []).filter((o) => o.status === "Completada").map((o) => String(o._id)) : [];
  const testRows = useQuery(api.countelseg.publico.pruebas, orgId && sourceIds.length ? { orgId, sourceIds } : "skip");
  const tests = new Map(testRows?.map((row) => [row.sourceId, row.estado]));

  useEffect(() => {
    if (searchParams.get("orderId")) {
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
  }, [searchParams, router, basePath]);

  useNewShortcut(() => {
    if (activeTab === "cotizaciones") setNewCotizacionOpen(true);
    else setNewFormOpen(true);
  });

  return (
    <div className="flex flex-col h-full w-full min-w-0 overflow-hidden">
      <AppHeader
        tour={view === "historial" ? HISTORY_TOUR : QUOTES_TOUR}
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
                      <CalendarIcon className="size-4" />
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
                  <CloseIcon className="size-4" />
                </Button>
              )}
            </div>
          </>
        }
        view={
          activeTab === "cotizaciones" ? (
            <Button size="sm" className="shrink-0 gap-1.5" onClick={() => setNewCotizacionOpen(true)}>
              <FilePenIcon className="size-4" />
              <span className="hidden sm:inline">Nueva Cotización</span>
            </Button>
          ) : (
            <Button size="sm" className="shrink-0 gap-1.5" onClick={() => setNewFormOpen(true)}>
              <PlusIcon className="size-4" />
              <span className="hidden sm:inline">Nueva Orden</span>
            </Button>
          )
        }
      >
        <OrdenForm open={newFormOpen} onOpenChange={setNewFormOpen} />
        <OrdenForm open={newCotizacionOpen} onOpenChange={setNewCotizacionOpen} kind="cotizacion" />
      </AppHeader>

      <main data-tour="lista" className="@container flex-1 min-w-0 flex flex-col overflow-hidden">

        <div className="flex-1 overflow-y-auto">
          <MobileList
            loading={rows === undefined}
            empty={rows?.length === 0 ? (
              <>
                <p>{filtering ? "Sin coincidencias con los filtros actuales." : activeTab === "cotizaciones" ? "No hay cotizaciones." : "No hay órdenes en el historial."}</p>
                {filtering && <Button variant="outline" size="sm" onClick={clearFilters}>Limpiar filtros</Button>}
              </>
            ) : undefined}
          >
            {(rows ?? []).map((order) => {
              const isCot = order.kind === "cotizacion";
              const view = order as WorkOrderHistoryView;
              const total = money.withTax(money.sum((order.items ?? []).map((item: WorkOrderItem) => item.total)), docTaxRate(order, settings)).total;
              const balance = money.sub(total, money.sum((order.payments ?? []).map((p) => p.amount)));
              const docNum = `#${order.number ?? "?"}`;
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
                  {!isCot && order.status === "Completada" && <div className="mt-1"><InvoiceStatus doc={order} test={tests.get(order._id)} /></div>}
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
                  <TableHead className="hidden @2xl:table-cell h-9 text-xs font-semibold text-foreground/80">{activeTab === "cotizaciones" ? "Creada" : "Cierre"}</TableHead>
                  <TableHead className="h-9 text-xs font-semibold text-foreground/80">Cliente</TableHead>
                  <TableHead className="hidden @4xl:table-cell h-9 text-xs font-semibold text-foreground/80">{assetConfig.assetLabel}</TableHead>
                  <TableHead className="h-9 text-xs font-semibold text-foreground/80">Estado</TableHead>
                  {activeTab === "historial" && <TableHead className="hidden @3xl:table-cell h-9 text-xs font-semibold text-foreground/80">Factura</TableHead>}
                  <TableHead className="text-right h-9 text-xs font-semibold text-foreground/80">Total</TableHead>
                  {activeTab === "historial" && <TableHead className="hidden text-right sm:table-cell h-9 text-xs font-semibold text-foreground/80">Saldo</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody className="[&_td]:py-3.5 [&_td:first-child]:pl-6 [&_td:last-child]:pr-6">
                {rows === undefined ? (
                  Array.from({ length: 6 }, (_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={colCount}><Skeleton className="h-4 w-full max-w-md" /></TableCell>
                    </TableRow>
                  ))
                ) : rows.length === 0 ? (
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
                            <FilePenIcon className="size-8 text-muted-foreground" />
                            <p>No hay cotizaciones.</p>
                            <Button variant="outline" size="sm" onClick={() => setNewCotizacionOpen(true)}>
                              Crear primera cotización
                            </Button>
                          </>
                        ) : (
                          <>
                            <ClipboardListIcon className="size-8 text-muted-foreground" />
                            <p>No hay órdenes en el historial.</p>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  (rows ?? []).map((order) => {
                    const isCot = order.kind === "cotizacion";
                    const view = order as WorkOrderHistoryView;
                    const total = money.withTax(money.sum((order.items ?? []).map((item: WorkOrderItem) => item.total)), docTaxRate(order, settings)).total;
                    const balance = money.sub(total, money.sum((order.payments ?? []).map((p) => p.amount)));
                    const docNum = `#${order.number ?? "?"}`;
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
                          <span className="mt-1 block text-xs font-normal text-muted-foreground @2xl:hidden">
                            {format(new Date(docDate(order)), "d MMM yy", { locale: es })}
                          </span>
                        </TableCell>
                        <TableCell className="hidden text-muted-foreground @2xl:table-cell">
                          {format(new Date(docDate(order)), "d MMM, yyyy", { locale: es })}
                        </TableCell>
                        <TableCell className="min-w-32 whitespace-normal break-words leading-snug">
                          {view.clientName || "Sin cliente"}
                          <span className="block text-xs text-muted-foreground @4xl:hidden">{vehicleLabel}</span>
                        </TableCell>
                        <TableCell className="hidden whitespace-normal leading-snug text-muted-foreground @4xl:table-cell">{vehicleLabel}</TableCell>
                        <TableCell className="whitespace-normal leading-snug">
                          {isCot ? <StatusLabel status="Pendiente" label="Cotización" /> : <StatusLabel status={order.status} />}
                          {order.credit && balance > 0 && order.status === "Completada" && <CreditLabel credit={order.credit} className="block" />}
                          {activeTab === "historial" && (order.status === "Completada" || order.facturacionStatus === "enviada" || order.facturacionStatus === "enviando") && (
                            <span className="mt-1 block @3xl:hidden"><InvoiceStatus doc={order} test={tests.get(order._id)} /></span>
                          )}
                        </TableCell>
                        {activeTab === "historial" && (
                          <TableCell className="hidden whitespace-normal leading-snug @3xl:table-cell">
                            <InvoiceStatus doc={order} test={tests.get(order._id)} />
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
          {result?.capped && <p className="pb-2 text-xs text-muted-foreground">Hay más registros de los que se pueden revisar a la vez. Filtra por fecha o busca.</p>}
          <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} total={result?.total} pageSize={20} />
        </div>
      </main>

      {drawerOrder &&
        (drawerOrder.kind === "cotizacion" ? (
          <CotizacionDetailsDrawer
            key={drawerOrder._id}
            order={drawerOrder as WorkOrderHistoryView}
            open={openId !== null}
            onOpenChange={(next) => setOpenId(next ? drawerOrder._id : null)}
          />
        ) : (
          <OrderDetailsDrawer
            key={drawerOrder._id}
            order={drawerOrder}
            open={openId !== null}
            onOpenChange={(next) => setOpenId(next ? drawerOrder._id : null)}
          />
        ))}
    </div>
  );
}
