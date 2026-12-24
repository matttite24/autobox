"use client";

import { MobileCard, MobileList } from "@/components/mobile-list";
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import type { DateRange } from "react-day-picker";
import { Calendar01Icon, Cancel01Icon } from "hugeicons-react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import * as money from "@convex/lib/money";
import { searchMatcher } from "@convex/lib/searchText";
import { AppHeader } from "@/components/app-header";
import { ImportLegacyDialog } from "@/components/ordenes/import-legacy-dialog";
import { LegacyOrderSheet } from "@/components/ordenes/legacy-order-sheet";
import { PaginationBar } from "@/components/pagination-bar";
import PresetCalendar from "@/components/p-calendar-21";
import { useOrg } from "@/components/providers/org-provider";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SelectField } from "@/components/ui/select-field";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAssetConfig } from "@/hooks/use-asset-config";
import { useDebounce } from "@/hooks/use-debounce";
import { usePagination } from "@/hooks/use-pagination";

type State = "Todas" | "cerradas" | "abiertas";

const STATES: { value: State; label: string }[] = [
  { value: "Todas", label: "Todas" },
  { value: "cerradas", label: "Cerradas" },
  { value: "abiertas", label: "Sin cerrar" },
];

/** Órdenes del sistema anterior, con la misma vista del historial. */
export function LegacyOrderList({ origin }: { origin: ReactNode }) {
  const { orgId } = useOrg();
  const assetConfig = useAssetConfig();
  const orders = useQuery(api.legacyOrders.list, orgId ? { orgId } : "skip");
  const [search, setSearch] = useState("");
  const [state, setState] = useState<State>("Todas");
  const [year, setYear] = useState(0); // 0 = todos
  const [dateRange, setDateRange] = useState<DateRange | undefined>(undefined);
  const [month, setMonth] = useState(() => new Date());
  const [openId, setOpenId] = useState<Id<"legacy_orders"> | null>(null);
  const term = useDebounce(search).trim();
  const matches = useMemo(() => searchMatcher(term), [term]);

  const years = useMemo(() => [...new Set(orders?.map((o) => new Date(o.date).getFullYear()))].sort((a, b) => b - a), [orders]);
  const visible = useMemo(() => {
    const from = dateRange?.from?.getTime();
    // El último día entra completo
    const last = dateRange?.to ?? dateRange?.from;
    const to = last && new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1).getTime();
    return orders?.filter(
      (o) =>
        (state === "Todas" || o.closed === (state === "cerradas")) &&
        (!year || new Date(o.date).getFullYear() === year) &&
        (!from || (o.date >= from && o.date < to!)) &&
        matches(o.search, o.plate),
    );
  }, [orders, state, year, dateRange, term]);
  const { page, setPage, totalPages, paginatedItems, total } = usePagination(visible, 20, [term, state, year, dateRange]);
  const filtering = Boolean(term || state !== "Todas" || year || dateRange?.from);
  const clear = () => { setSearch(""); setState("Todas"); setYear(0); setDateRange(undefined); };
  // El calendario salta al año elegido, sin retroceder mes a mes
  const chooseYear = (next: number) => {
    setYear(next);
    setDateRange(undefined);
    // La lista viene de la más reciente a la más antigua: abre en el último mes con órdenes de ese año
    const latest = orders?.find((o) => !next || new Date(o.date).getFullYear() === next);
    setMonth(new Date(latest?.date ?? Date.now()));
  };

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
      <AppHeader
        title="Historial de Órdenes"
        mobileTitle="Historial"
        stacked
        search={{ value: search, onChange: setSearch, placeholder: "Número, placa, cliente o repuesto..." }}
        filtersActive={filtering}
        onClearFilters={clear}
        filters={
          <>
            {origin}
            <div className="w-36 shrink-0">
              <SelectField label="Estado de la orden" value={state} options={STATES} onChange={setState} />
            </div>
            <div className="w-44 shrink-0">
              <SelectField label="Año" value={year} options={[{ value: 0, label: "Todos los años" }, ...years.map((y) => ({ value: y, label: String(y) }))]} onChange={chooseYear} />
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Popover>
                <PopoverTrigger
                  render={
                    <Button variant={dateRange?.from ? "secondary" : "outline"} size="sm" className="gap-1.5 rounded-full px-3 before:rounded-full" aria-label="Filtrar por fecha">
                      <Calendar01Icon className="size-4" />
                      {dateRange?.from ? (
                        <span className="text-xs tabular-nums">
                          {format(dateRange.from, "d MMM yyyy", { locale: es })}
                          {dateRange.to ? ` – ${format(dateRange.to, "d MMM yyyy", { locale: es })}` : ""}
                        </span>
                      ) : (
                        <span className="text-sm font-normal">Fecha</span>
                      )}
                    </Button>
                  }
                />
                <PopoverContent className="w-auto p-2">
                  <PresetCalendar selected={dateRange} onSelect={setDateRange} month={month} onMonthChange={setMonth} disabled={[{ after: new Date() }]} />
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
        view={orgId ? <ImportLegacyDialog orgId={orgId} hasOrders={Boolean(orders?.length)} /> : null}
      />

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex-1 overflow-auto">
          <MobileList
            loading={visible === undefined}
            empty={visible?.length === 0 ? (
              <>
                <p>{filtering ? "Sin coincidencias con los filtros actuales." : "Aún no hay órdenes del sistema anterior."}</p>
                {filtering && <Button variant="outline" size="sm" onClick={clear}>Limpiar filtros</Button>}
              </>
            ) : undefined}
          >
            {(paginatedItems ?? []).map((order) => {
              const balance = money.sub(order.total, order.paid);
              return (
                <MobileCard key={order._id} label={`Abrir ${order.number}`} onOpen={() => setOpenId(order._id)}>
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-semibold">{order.number}</span>
                    <span className="inline-flex items-center gap-2 text-sm">
                      <span className={`size-1.5 shrink-0 rounded-full ${order.closed ? "bg-success" : "bg-warning"}`} aria-hidden="true" />
                      {order.replacedBy !== undefined ? `Pasó a #${order.replacedBy}` : order.status}
                    </span>
                  </div>
                  <p className="mt-1">{order.customerName || "Sin cliente"}</p>
                  <p className="text-sm text-muted-foreground">{[order.vehicleName, order.plate].filter(Boolean).join(" · ")}</p>
                  <div className="mt-2 flex items-end justify-between gap-3 text-sm">
                    <span className="text-muted-foreground">{format(order.date, "d MMM yyyy", { locale: es })}</span>
                    <span className="text-right tabular-nums">
                      <span className="font-semibold">{money.format(order.total)}</span>
                      {balance > 0 && <span className="block text-xs text-muted-foreground">Saldo {money.format(balance)}</span>}
                    </span>
                  </div>
                </MobileCard>
              );
            })}
          </MobileList>
          <div className="hidden md:block">
          <Table>
            <TableHeader className="[&_th]:bg-muted/72 [&_th:first-child]:pl-6 [&_th:last-child]:pr-6">
              <TableRow>
                {["Orden #", "Fecha", "Cliente"].map((label) => <TableHead key={label} className="h-9 text-xs font-semibold text-foreground/80">{label}</TableHead>)}
                <TableHead className="hidden h-9 text-xs font-semibold text-foreground/80 md:table-cell">{assetConfig.assetLabel}</TableHead>
                <TableHead className="h-9 text-xs font-semibold text-foreground/80">Estado</TableHead>
                <TableHead className="h-9 text-right text-xs font-semibold text-foreground/80">Total</TableHead>
                <TableHead className="hidden h-9 text-right text-xs font-semibold text-foreground/80 sm:table-cell">Saldo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="[&_td]:py-3.5 [&_td:first-child]:pl-6 [&_td:last-child]:pr-6">
              {visible === undefined ? (
                Array.from({ length: 6 }, (_, i) => (
                  <TableRow key={i}><TableCell colSpan={7}><Skeleton className="h-4 w-full max-w-md" /></TableCell></TableRow>
                ))
              ) : visible.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                    <div className="flex flex-col items-center gap-2 py-4">
                      <p>{filtering ? "Sin coincidencias con los filtros actuales." : "Aún no hay órdenes del sistema anterior."}</p>
                      {filtering && <Button variant="outline" size="sm" onClick={clear}>Limpiar filtros</Button>}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                (paginatedItems ?? []).map((order) => {
                  const balance = money.sub(order.total, order.paid);
                  return (
                    <TableRow key={order._id} className="relative cursor-pointer border-border/60 hover:bg-muted/40">
                      <TableCell className="font-medium whitespace-nowrap">
                        <button type="button" onClick={() => setOpenId(order._id)} aria-haspopup="dialog" className="rounded-sm outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50">
                          {order.number}
                        </button>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">{format(order.date, "d MMM, yyyy", { locale: es })}</TableCell>
                      <TableCell>{order.customerName || "Sin cliente"}</TableCell>
                      <TableCell className="hidden text-muted-foreground md:table-cell">{[order.vehicleName, order.plate].filter(Boolean).join(" · ")}</TableCell>
                      <TableCell>
                        <span className="inline-flex items-center gap-2 text-sm">
                          <span className={`size-1.5 shrink-0 rounded-full ${order.closed ? "bg-success" : "bg-warning"}`} aria-hidden="true" />
                          {order.replacedBy !== undefined ? `Pasó a #${order.replacedBy}` : order.status}
                        </span>
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{money.format(order.total)}</TableCell>
                      <TableCell className="hidden text-right tabular-nums text-muted-foreground sm:table-cell">{balance > 0 ? money.format(balance) : "—"}</TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
          </div>
        </div>
        <div className="shrink-0 border-t bg-background px-6 py-4">
          <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} total={total} pageSize={20} />
        </div>
      </main>

      <LegacyOrderSheet id={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}
