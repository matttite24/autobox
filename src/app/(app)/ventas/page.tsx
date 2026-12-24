"use client";

import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { useOrg } from "@/components/providers/org-provider";
import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Id } from "@convex/_generated/dataModel";
import { SaleForm } from "@/components/ventas/sale-form";
import { SaleDetailsDrawer } from "@/components/ventas/sale-details-drawer";
import { useNewShortcut } from "@/hooks/use-new-shortcut";
import { useState, useEffect, useMemo } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import PresetCalendar from "@/components/p-calendar-21";
import { DateRange } from "react-day-picker";
import { FilterChips, type ChipOption } from "@/components/list-toolbar";
import { ContactActions, MobileCard, MobileList } from "@/components/mobile-list";
import { usePagination } from "@/hooks/use-pagination";
import { PaginationBar } from "@/components/pagination-bar";
import { useDebounce } from "@/hooks/use-debounce";
import { Calendar01Icon, Cancel01Icon, PlusSignIcon, ReceiptDollarIcon } from "hugeicons-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { searchMatcher } from "@convex/lib/searchText";
import * as money from "@convex/lib/money";

type StatusFilter = "Todas" | "Pendiente" | "Completada" | "Cancelada";

const STATUS_OPTIONS: ChipOption<StatusFilter>[] = [
  { value: "Todas", label: "Todas" },
  { value: "Pendiente", label: "Pendientes", dot: "bg-muted-foreground" },
  { value: "Completada", label: "Completadas", dot: "bg-success" },
  { value: "Cancelada", label: "Anuladas", dot: "bg-destructive" },
];

export default function VentasPage() {
  const { orgId } = useOrg();
  const searchParams = useSearchParams();
  const router = useRouter();
  const sales = useQuery(api.sales.list, orgId ? { orgId } : "skip");
  const [selectedSaleId, setSelectedSaleId] = useState<Id<"sales"> | null>(null);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [newFormOpen, setNewFormOpen] = useState(() => searchParams.get("new") === "1");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("Todas");
  const [dateRange, setDateRange] = useState<DateRange | undefined>(undefined);

  const filteredSales = useMemo(() => {
    if (!sales) return undefined;

    let result = statusFilter === "Todas" ? sales : sales.filter((s) => s.status === statusFilter);

    if (dateRange?.from) {
      result = result.filter(s => {
        const saleDate = new Date(s._creationTime);
        if (dateRange.from && saleDate < dateRange.from) return false;
        if (dateRange.to) {
          const toDate = new Date(dateRange.to);
          toDate.setDate(toDate.getDate() + 1);
          if (saleDate >= toDate) return false;
        }
        return true;
      });
    }

    // Sin tildes ni mayúsculas; acepta "5" o "VTA-0005"
    const matches = searchMatcher(debouncedSearch);
    if (debouncedSearch.trim()) {
      result = result.filter((s) =>
        matches(`VTA-${String(s.number ?? 0).padStart(4, "0")}`, s.clientName),
      );
    }

    return result;
  }, [sales, debouncedSearch, dateRange, statusFilter]);

  useEffect(() => {
    const saleId = searchParams.get("saleId");
    const isNew = searchParams.get("new") === "1";

    if (saleId && sales) {
      const target = sales.find((s) => s._id === saleId);
      if (target) {
        const timer = window.setTimeout(() => {
          setSelectedSaleId(target._id);
          setIsDetailsOpen(true);
        }, 0);
        router.replace("/ventas", { scroll: false });
        return () => window.clearTimeout(timer);
      }
    }

    if (isNew) {
      queueMicrotask(() => setNewFormOpen(true));
      router.replace("/ventas", { scroll: false });
      return;
    }

    if (saleId) {
      if (!sales) return; // wait for sales to load before clearing URL
      router.replace("/ventas", { scroll: false });
    }
  }, [searchParams, sales, router]);

  useNewShortcut(() => setNewFormOpen(true));

  const filtering = Boolean(debouncedSearch.trim() || dateRange?.from || statusFilter !== "Todas");
  const clearFilters = () => { setSearch(""); setDateRange(undefined); setStatusFilter("Todas"); };
  const openSale = (id: Id<"sales">) => { setSelectedSaleId(id); setIsDetailsOpen(true); };
  // El detalle completo se pide solo para la venta abierta; la lista lleva únicamente el resumen
  const selectedSale = useQuery(api.sales.getById, selectedSaleId ? { id: selectedSaleId } : "skip") ?? null;
  const { page, setPage, totalPages, paginatedItems: pagedSales, total } = usePagination(filteredSales, 20, [debouncedSearch, statusFilter, dateRange]);

  if (!orgId) return null;

  return (
    <div className="flex flex-col h-full w-full min-w-0 overflow-hidden">
      <AppHeader
        title="Ventas"
        mobileTitle="Ventas"
        stacked
        search={{ value: search, onChange: setSearch, placeholder: "Buscar ventas..." }}
        filtersActive={filtering}
        onClearFilters={clearFilters}
        filters={
          <>
            <FilterChips label="Estado de la venta" caption="Estado:" value={statusFilter} onChange={setStatusFilter} options={STATUS_OPTIONS} />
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
                  <PresetCalendar selected={dateRange} onSelect={setDateRange} disabled={[{ after: new Date() }]} />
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
          <Button size="sm" className="shrink-0" onClick={() => setNewFormOpen(true)} aria-label="Nueva venta">
            <PlusSignIcon className="size-4" />
            <span className="hidden sm:inline">Nueva Venta</span>
          </Button>
        }
      >
        <SaleForm
          open={newFormOpen}
          onOpenChange={setNewFormOpen}
          onSaleCreated={(saleId) => {
            setSelectedSaleId(saleId);
            setIsDetailsOpen(true);
          }}
        />
      </AppHeader>

      <main className="flex-1 min-w-0 flex flex-col overflow-hidden">
        <div className="flex-1 overflow-y-auto pb-6">
          <MobileList
            loading={filteredSales === undefined}
            empty={pagedSales && pagedSales.length === 0 ? (
              <>
                <p>{filtering ? "Sin coincidencias con los filtros actuales." : "Aún no hay ventas."}</p>
                {filtering && <Button variant="outline" size="sm" onClick={clearFilters}>Limpiar filtros</Button>}
              </>
            ) : undefined}
          >
            {(pagedSales ?? []).map((sale) => {
              const number = `VTA-${String(sale.number ?? 0).padStart(4, "0")}`;
              const owes = sale.balance > 0 && sale.status !== "Cancelada";
              return (
                <MobileCard
                  key={sale._id}
                  label={`Abrir ${number}`}
                  onOpen={() => openSale(sale._id)}
                  actions={sale.clientPhone ? <ContactActions phone={sale.clientPhone} name={sale.clientName || "cliente"} /> : undefined}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-semibold">{number}</span>
                    <span className="text-sm text-muted-foreground">{sale.status === "Cancelada" ? "Anulada" : sale.status}</span>
                  </div>
                  <p className="mt-1">{sale.clientName || "Sin cliente"}</p>
                  <div className="mt-2 flex items-end justify-between gap-3 text-sm">
                    <span className="text-muted-foreground">{format(new Date(sale._creationTime), "d MMM yyyy", { locale: es })}</span>
                    <span className="text-right tabular-nums">
                      <span className="font-semibold">{money.format(sale.total)}</span>
                      {owes && <span className="block text-xs text-warning-foreground">Saldo {money.format(sale.balance)}</span>}
                    </span>
                  </div>
                </MobileCard>
              );
            })}
          </MobileList>
          <div className="hidden md:block overflow-auto">
            <Table>
              <TableHeader className="[&_th]:bg-muted/72 [&_th]:font-semibold [&_th]:text-foreground/80 [&_th:first-child]:pl-6 [&_th:last-child]:pr-6">
                <TableRow>
                  <TableHead className="w-[110px]">Venta #</TableHead>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Cliente</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Saldo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="[&_td]:py-3.5 [&_td:first-child]:pl-6 [&_td:last-child]:pr-6">
                {filteredSales === undefined ? (
                  Array.from({ length: 6 }, (_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={6}><Skeleton className="h-4 w-full max-w-md" /></TableCell>
                    </TableRow>
                  ))
                ) : pagedSales && pagedSales.length > 0 ? (
                  pagedSales.map((sale) => {
                    const { total, balance } = sale;
                    const owes = balance > 0 && sale.status !== "Cancelada";
                    return (
                      <TableRow key={sale._id} className="cursor-pointer hover:bg-muted/50">
                        <TableCell className="font-medium">
                          {/* El botón se estira sobre la fila: toda la fila abre el detalle y es operable con teclado */}
                          <button
                            type="button"
                            onClick={() => openSale(sale._id)}
                            aria-haspopup="dialog"
                            className="rounded-sm outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
                          >
                            VTA-{String(sale.number ?? 0).padStart(4, "0")}
                          </button>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {format(new Date(sale._creationTime), "d MMM, yyyy", { locale: es })}
                        </TableCell>
                        <TableCell>{sale.clientName || "Sin cliente"}</TableCell>
                        <TableCell>
                          {/* Estado como punto de color y texto: en una lista larga una pastilla por fila domina más que el dato */}
                          <span className={`inline-flex items-center gap-2 text-sm ${sale.status === "Cancelada" ? "text-muted-foreground" : ""}`}>
                            <span
                              className={`size-1.5 shrink-0 rounded-full ${sale.status === "Completada" ? "bg-success" : sale.status === "Cancelada" ? "bg-destructive" : "bg-muted-foreground"}`}
                              aria-hidden="true"
                            />
                            {sale.status === "Cancelada" ? "Anulada" : sale.status}
                            {sale.facturacionStatus === "enviada" && <span className="text-xs text-muted-foreground">· Facturada</span>}
                          </span>
                        </TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{money.format(total)}</TableCell>
                        <TableCell className={`hidden text-right tabular-nums sm:table-cell ${owes ? "text-warning-foreground" : "text-muted-foreground"}`}>
                          {owes ? money.format(balance) : "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })
                ) : (
                  <TableRow>
                    <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                      <div className="flex flex-col items-center justify-center gap-2 py-6">
                        {filtering ? (
                          <>
                            <p>Sin coincidencias con los filtros actuales.</p>
                            <Button variant="outline" size="sm" onClick={clearFilters}>Limpiar filtros</Button>
                          </>
                        ) : (
                          <>
                            <ReceiptDollarIcon className="size-8 text-muted-foreground/50" />
                            <p>Aún no hay ventas.</p>
                            <Button variant="outline" size="sm" onClick={() => setNewFormOpen(true)}>Crear la primera venta</Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </div>
        <div className="border-t bg-background px-6 py-4 shrink-0">
          <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} total={total} pageSize={20} />
        </div>
      </main>

      <SaleDetailsDrawer
        open={isDetailsOpen}
        onOpenChange={(open) => {
          setIsDetailsOpen(open);
          if (!open) {
            setTimeout(() => setSelectedSaleId(null), 300); // clear after animation
          }
        }}
        sale={selectedSale}
      />
    </div>
  );
}
