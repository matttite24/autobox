"use client";

import { PURCHASES_TOUR } from "@/lib/tours";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "convex-helpers/react/cache";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import type { DateRange } from "react-day-picker";
import { api } from "@convex/_generated/api";
import { useOrg } from "@/components/providers/org-provider";
import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import PresetCalendar from "@/components/p-calendar-21";
import { FilterChips, ViewToggle, useStoredView, type ChipOption } from "@/components/list-toolbar";
import { PaginationBar } from "@/components/pagination-bar";
import { PurchaseAgendaView } from "@/components/compras/purchase-agenda-view";
import { PurchaseDetailsDialog } from "@/components/compras/purchase-details-dialog";
import { SupplierDebtView } from "@/components/compras/supplier-debt-view";
import { useStableQuery } from "@/hooks/use-stable-query";
import { useNewShortcut } from "@/hooks/use-new-shortcut";
import { useDebounce } from "@/hooks/use-debounce";
import { documentLabel } from "@/lib/purchase-document";
import { buildPurchaseRow, daysText, dueWithinWeek, type PurchaseRow, type SortKey, type StatusFilter } from "@/lib/purchase-view";
import { cn } from "@/lib/utils";
import { AlertCircleIcon, ChevronDownIcon, ChevronUpIcon, CalendarIcon, CloseIcon, ClockIcon, FileIcon, MoneyBagIcon, PackageDownIcon, PlusIcon, ShoppingCartIcon } from "@/components/icons";
import * as money from "@convex/lib/money";

type Section = "compras" | "proveedores" | "agenda";
type Sort = { key: SortKey; dir: "asc" | "desc" };

const STATUS_LABELS: Record<StatusFilter, string> = {
  todas: "Todas",
  borradores: "Borradores por cargar",
  porpagar: "Con saldo por pagar",
  porvencer: "Por vencer en 7 días",
  vencidas: "Vencidas",
  pagadas: "Pagadas",
};

const SECTION_OPTIONS: ChipOption<Section>[] = [
  { value: "compras", label: "Compras" },
  { value: "proveedores", label: "Por proveedor" },
  { value: "agenda", label: "Agenda de pagos" },
];

const shortDate = (timestamp: number) => format(new Date(timestamp), "d MMM, yyyy", { locale: es });

/** Estado como punto de color y texto: en una lista larga una pastilla por fila domina más que el dato. */
function StateDot({ tone, children }: { tone: "success" | "warning" | "destructive" | "muted"; children: React.ReactNode }) {
  const dot = { success: "bg-success", warning: "bg-warning", destructive: "bg-destructive", muted: "bg-muted-foreground" }[tone];
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <span className={cn("size-1.5 shrink-0 rounded-full", dot)} aria-hidden="true" />
      {children}
    </span>
  );
}

const payTone = (row: PurchaseRow) => (row.payState === "Pagada" ? "success" : row.payState === "Vencida" ? "destructive" : row.payState === "Parcial" ? "warning" : "muted");

/** Dónde está la compra: borrador, cargada o anulada. */
const statusLabel = (row: PurchaseRow) => (row.purchase.status === "Recibida" ? "Cargada" : row.purchase.status === "Cancelada" ? "Anulada" : "Borrador");

function SortHead({ label, k, sort, onSort, align, className }: { label: string; k: SortKey; sort: Sort; onSort: (key: SortKey) => void; align?: "right"; className?: string }) {
  const active = sort.key === k;
  return (
    <TableHead className={cn(align === "right" && "text-right", className)} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={() => onSort(k)}
        className={cn("inline-flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50", align === "right" && "flex-row-reverse")}
      >
        {label}
        {active && (sort.dir === "asc" ? <ChevronUpIcon className="size-3.5" /> : <ChevronDownIcon className="size-3.5" />)}
      </button>
    </TableHead>
  );
}

const PAGE_SIZE = 20;

export default function ComprasPage() {
  const { orgId } = useOrg();
  const searchParams = useSearchParams();
  const router = useRouter();
  const purchases = useQuery(api.purchases.open, orgId ? { orgId } : "skip");
  const [section, setSection] = useState<Section>("compras");
  // Las tarjetas y la agenda salen de lo pendiente (borradores y compras con saldo); la deuda por proveedor solo se pide en su pestaña
  const debt = useQuery(api.purchases.debtBySupplier, orgId && section === "proveedores" ? { orgId } : "skip");
  const settings = useQuery(api.organizations.settings, orgId ? { orgId } : "skip");
  const [view, setView] = useStoredView("compras-vista", "table");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search);
  const [dateRange, setDateRange] = useState<DateRange | undefined>(undefined);
  const [status, setStatus] = useState<StatusFilter>("todas");
  // Por defecto, las más recientes primero (por fecha de compra)
  const [sort, setSort] = useState<Sort>({ key: "fecha", dir: "desc" });
  const [newOpen, setNewOpen] = useState(false);
  const [now] = useState(() => Date.now());

  // Enlaces antiguos: ?new=1 y ?purchaseId=… llevan a sus pantallas
  useEffect(() => {
    if (searchParams.get("new") === "1") {
      router.replace("/compras");
      queueMicrotask(() => setNewOpen(true));
    } else if (searchParams.get("purchaseId")) router.replace(`/compras/${searchParams.get("purchaseId")}`);
  }, [searchParams, router]);

  useNewShortcut(() => setNewOpen(true));

  const taxRate = settings?.taxRate ?? 15;
  const zeroTaxRate = settings?.zeroTaxRate ?? 0;
  const toRows = (list: typeof purchases) => list?.map((purchase) => buildPurchaseRow(purchase, taxRate, zeroTaxRate, now));
  const rows = useMemo(() => toRows(purchases), [purchases, taxRate, zeroTaxRate, now]); // eslint-disable-line react-hooks/exhaustive-deps

  // La lista llega ya filtrada, ordenada y por páginas
  const from = dateRange?.from?.getTime();
  const last = dateRange?.to;
  // El último día entra completo
  const to = last ? new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1).getTime() : undefined;
  const pageKey = JSON.stringify([debouncedSearch, status, sort, from, to]);
  const [pageState, setPageState] = useState({ key: "", page: 1 });
  const wanted = pageState.key === pageKey ? pageState.page : 1;
  const listed = useStableQuery(
    api.purchases.page,
    orgId ? { orgId, status, search: debouncedSearch.trim(), from, to, sort: sort.key, dir: sort.dir, page: wanted, size: PAGE_SIZE } : "skip",
  );
  const paginatedItems = toRows(listed?.rows);
  const total = listed?.total ?? 0;
  const page = listed?.page ?? wanted;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const setPage = (next: number) => setPageState({ key: pageKey, page: next });

  const filtering = Boolean(debouncedSearch.trim() || dateRange?.from || (section === "compras" && status !== "todas"));
  const clearFilters = () => { setSearch(""); setDateRange(undefined); setStatus("todas"); };
  /** Otra columna: de mayor a menor; la misma columna: invierte el sentido. */
  const cycleSort = (key: SortKey) => setSort((current) => (current.key !== key ? { key, dir: "desc" } : { key, dir: current.dir === "desc" ? "asc" : "desc" }));
  const pick = (next: StatusFilter) => { setSection("compras"); setStatus(status === next ? "todas" : next); };

  if (!orgId) return null;

  const drafts = rows?.filter((row) => row.purchase.status === "Borrador").length ?? 0;
  const owed = rows?.filter((row) => row.owes) ?? [];
  const suppliersOwed = new Set(owed.map((row) => row.purchase.supplierId)).size;
  const totals = {
    balance: money.sum(owed.map((row) => row.balance)),
    overdue: money.sum(owed.map((row) => row.overdueAmount)),
    dueSoon: money.sum(owed.map((row) => dueWithinWeek(row, now))),
  };
  const cards: { id: StatusFilter; label: string; value: string; hint?: string; icon: React.ReactNode; tone?: "danger" }[] = [
    { id: "borradores", label: "Por cargar", value: String(drafts), hint: !rows ? undefined : drafts === 1 ? "borrador sin cargar" : "borradores sin cargar", icon: <PackageDownIcon className="size-5" /> },
    { id: "porpagar", label: "Deuda con proveedores", value: money.format(totals.balance), hint: rows ? `${suppliersOwed} ${suppliersOwed === 1 ? "proveedor" : "proveedores"}` : undefined, icon: <MoneyBagIcon className="size-5" /> },
    { id: "porvencer", label: "Vence en 7 días", value: money.format(totals.dueSoon), icon: <ClockIcon className="size-5 text-warning-foreground" /> },
    { id: "vencidas", label: "Deuda vencida", value: money.format(totals.overdue), icon: <AlertCircleIcon className="size-5" />, tone: "danger" },
  ];

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
      <AppHeader tour={PURCHASES_TOUR}
        title="Compras"
        mobileTitle="Compras"
        stacked
        search={{ value: search, onChange: setSearch, placeholder: "Buscar por proveedor o documento..." }}
        filtersActive={filtering}
        onClearFilters={clearFilters}
        filters={
          <>
            <FilterChips label="Vista de compras" caption="Ver:" value={section} onChange={setSection} options={SECTION_OPTIONS} />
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
                  <PresetCalendar selected={dateRange} onSelect={setDateRange} disabled={[{ after: new Date() }]} />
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
          <>
            {/* En el teléfono siempre son tarjetas */}
            {section === "compras" && <div className="hidden md:contents"><ViewToggle value={view} onChange={setView} /></div>}
            <Button data-tour="compra-xml" size="sm" variant="outline" className="shrink-0" render={<Link href="/compras/importar" />} aria-label="Importar factura XML">
              <FileIcon className="size-4" />
              <span className="hidden sm:inline">Importar XML</span>
            </Button>
            <Button data-tour="compra-nueva" size="sm" className="shrink-0" onClick={() => setNewOpen(true)} aria-label="Nueva compra">
              <PlusIcon className="size-4" />
              <span className="hidden sm:inline">Nueva Compra</span>
            </Button>
          </>
        }
      />

      <main className="@container flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex-1 overflow-y-auto">
          {/* Resumen que también filtra: pulsar una tarjeta lleva a las compras que la componen */}
          <div data-tour="compra-resumen" className="grid grid-cols-2 gap-3 px-4 pt-4 sm:px-6 lg:grid-cols-4">
            {cards.map((card) => {
              const active = section === "compras" && status === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => pick(card.id)}
                  className={cn(
                    "flex flex-col justify-between rounded-xl border bg-card p-4 text-left shadow-sm outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring",
                    card.tone === "danger" && "border-destructive/25",
                    active && "border-primary ring-1 ring-primary",
                  )}
                >
                  <span className={cn("mb-2 flex items-center justify-between gap-2 text-sm font-medium", card.tone === "danger" ? "text-destructive-foreground" : "text-muted-foreground")}>
                    {card.label}
                    {card.icon}
                  </span>
                  <span className={cn("text-2xl font-bold tabular-nums", card.tone === "danger" && "text-destructive-foreground")}>{rows ? card.value : <Skeleton className="h-8 w-24 max-w-full" />}</span>
                  <span className="mt-0.5 min-h-4 text-xs text-muted-foreground">{card.hint ?? " "}</span>
                </button>
              );
            })}
          </div>

          <div className="px-4 py-4 sm:px-6">
            {section === "compras" && status !== "todas" && (
              <p className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
                Mostrando: <span className="font-medium text-foreground">{STATUS_LABELS[status]}</span>
                <Button type="button" variant="ghost" size="xs" onClick={() => setStatus("todas")}>Quitar filtro</Button>
              </p>
            )}
            {section === "proveedores" && <SupplierDebtView debt={debt} search={debouncedSearch} />}
            {section === "agenda" && (rows ? <PurchaseAgendaView rows={rows} search={debouncedSearch} now={now} /> : <Skeleton className="h-40 w-full" />)}

            {section === "compras" && view === "table" && (
              <div className="hidden overflow-hidden rounded-xl border bg-card md:block">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader className="[&_th]:bg-muted/72 [&_th]:font-semibold [&_th]:text-foreground/80">
                      <TableRow>
                        <TableHead>Documento</TableHead>
                        <TableHead>Proveedor</TableHead>
                        <SortHead className="hidden @4xl:table-cell" label="Fecha" k="fecha" sort={sort} onSort={cycleSort} />
                        <TableHead className="hidden @3xl:table-cell">Estado</TableHead>
                        <TableHead>Pago</TableHead>
                        <SortHead className="hidden @5xl:table-cell" label="Vence" k="vence" sort={sort} onSort={cycleSort} />
                        <SortHead label="Total" k="total" sort={sort} onSort={cycleSort} align="right" />
                        <SortHead label="Saldo" k="saldo" sort={sort} onSort={cycleSort} align="right" />
                      </TableRow>
                    </TableHeader>
                    <TableBody className="[&_td]:py-3">
                      {paginatedItems === undefined ? (
                        Array.from({ length: 6 }, (_, i) => (
                          <TableRow key={i}><TableCell colSpan={8}><Skeleton className="h-4 w-full max-w-md" /></TableCell></TableRow>
                        ))
                      ) : paginatedItems.length > 0 ? (
                        paginatedItems.map((row) => {
                          const { purchase } = row;
                          const canceled = purchase.status === "Cancelada";
                          return (
                            <TableRow key={purchase._id} className={cn("relative cursor-pointer hover:bg-muted/50", canceled && "text-muted-foreground")}>
                              <TableCell className="whitespace-normal break-words leading-snug font-medium">
                                {/* El enlace se estira sobre la fila: toda la fila abre la compra y es operable con teclado */}
                                <Link href={`/compras/${purchase._id}`} className="rounded-sm outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50">
                                  {documentLabel(purchase.documentType, purchase.number)}
                                </Link>
                                <span className="block text-xs font-normal text-muted-foreground @4xl:hidden">{shortDate(purchase.issueDate)}</span>
                              </TableCell>
                              <TableCell className="min-w-32 whitespace-normal break-words leading-snug">
                                {purchase.supplierName}
                                <span className="mt-1 block @3xl:hidden">
                                  <StateDot tone={purchase.status === "Recibida" ? "success" : canceled ? "destructive" : "muted"}>{statusLabel(row)}</StateDot>
                                </span>
                              </TableCell>
                              <TableCell className="hidden text-muted-foreground @4xl:table-cell">{shortDate(purchase.issueDate)}</TableCell>
                              <TableCell className="hidden whitespace-normal break-words leading-snug @3xl:table-cell">
                                <StateDot tone={purchase.status === "Recibida" ? "success" : canceled ? "destructive" : "muted"}>{statusLabel(row)}</StateDot>
                              </TableCell>
                              <TableCell className="whitespace-normal break-words leading-snug">
                                {row.payState ? <StateDot tone={payTone(row)}>{row.payState}</StateDot> : <span className="text-muted-foreground">—</span>}
                                {row.dueDate !== undefined && (
                                  <span className={cn("block text-xs @5xl:hidden", row.overdue ? "font-medium text-destructive-foreground" : row.dueSoon ? "text-warning-foreground" : "text-muted-foreground")}>
                                    Vence {shortDate(row.dueDate)}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="hidden whitespace-nowrap @5xl:table-cell">
                                {row.dueDate !== undefined ? (
                                  <span className={cn("text-sm", row.overdue ? "font-medium text-destructive-foreground" : row.dueSoon ? "text-warning-foreground" : "")}>
                                    {shortDate(row.dueDate)}
                                    <span className="ml-1 text-xs font-normal">({daysText(row.dueDate, now)})</span>
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </TableCell>
                              <TableCell className="text-right font-medium tabular-nums">{money.format(row.total)}</TableCell>
                              <TableCell className={cn("text-right tabular-nums", row.overdue ? "font-medium text-destructive-foreground" : row.owes ? "text-warning-foreground" : "text-muted-foreground")}>
                                {row.owes ? money.format(row.balance) : "—"}
                              </TableCell>
                            </TableRow>
                          );
                        })
                      ) : (
                        <TableRow>
                          <TableCell colSpan={8} className="py-12 text-center text-muted-foreground">
                            {filtering ? "No hay compras con estos filtros." : "Aún no hay compras. Crea la primera con «Nueva Compra»."}
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}

            {section === "compras" && (
              <div className={cn("grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4", view === "table" && "md:hidden")}>
                {paginatedItems === undefined ? (
                  Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-32 w-full rounded-xl" />)
                ) : paginatedItems.length > 0 ? (
                  paginatedItems.map((row) => {
                    const { purchase } = row;
                    return (
                      <Link
                        key={purchase._id}
                        href={`/compras/${purchase._id}`}
                        className={cn("relative flex flex-col gap-3 overflow-hidden rounded-xl border bg-card p-4 transition-all hover:border-primary/50 hover:shadow-sm", purchase.status === "Cancelada" && "opacity-80")}
                      >
                        {row.overdue && <div className="absolute left-0 top-0 h-1 w-full bg-destructive" />}
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold">{documentLabel(purchase.documentType, purchase.number)}</p>
                            <p className="truncate text-xs text-muted-foreground" title={purchase.supplierName}>{purchase.supplierName}</p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <StateDot tone={purchase.status === "Recibida" ? "success" : purchase.status === "Cancelada" ? "destructive" : "muted"}>{statusLabel(row)}</StateDot>
                            {row.payState && <StateDot tone={payTone(row)}>{row.payState}</StateDot>}
                          </div>
                        </div>
                        {row.dueDate !== undefined && (
                          <p className={cn("text-xs", row.overdue ? "font-medium text-destructive-foreground" : row.dueSoon ? "text-warning-foreground" : "text-muted-foreground")}>
                            Vence {shortDate(row.dueDate)} ({daysText(row.dueDate, now)})
                          </p>
                        )}
                        <div className="mt-auto flex items-end justify-between border-t pt-3">
                          <span className="flex items-center gap-1 text-xs text-muted-foreground">
                            <ShoppingCartIcon className="size-3" />
                            {(purchase.items ?? []).length} {(purchase.items ?? []).length === 1 ? "ítem" : "ítems"}
                          </span>
                          <span className="text-right">
                            {row.owes && <span className="block text-xs text-warning-foreground tabular-nums">Saldo {money.format(row.balance)}</span>}
                            <span className="text-lg font-bold leading-none tabular-nums">{money.format(row.total)}</span>
                          </span>
                        </div>
                      </Link>
                    );
                  })
                ) : (
                  <div className="col-span-full flex flex-col items-center justify-center rounded-xl border border-dashed bg-card px-6 py-12 text-center text-muted-foreground">
                    <ShoppingCartIcon className="mb-3 size-12 opacity-20" />
                    <p>{filtering ? "No hay compras con estos filtros." : "Aún no hay compras. Crea la primera con «Nueva compra»."}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        {section === "compras" && (
          <div className="shrink-0 border-t bg-background px-4 py-3 sm:px-6 sm:py-4">
            <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} total={listed?.total} pageSize={PAGE_SIZE} />
          </div>
        )}
      </main>

      <PurchaseDetailsDialog open={newOpen} onOpenChange={setNewOpen} />
    </div>
  );
}
