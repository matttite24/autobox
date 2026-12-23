"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import * as money from "@convex/lib/money";
import { normalizeSearch } from "@convex/lib/searchText";
import { AppHeader } from "@/components/app-header";
import { FilterChips, type ChipOption } from "@/components/list-toolbar";
import { ImportLegacyDialog } from "@/components/ordenes/import-legacy-dialog";
import { LegacyOrderSheet } from "@/components/ordenes/legacy-order-sheet";
import { PaginationBar } from "@/components/pagination-bar";
import { useOrg } from "@/components/providers/org-provider";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAssetConfig } from "@/hooks/use-asset-config";
import { useDebounce } from "@/hooks/use-debounce";
import { usePagination } from "@/hooks/use-pagination";

type State = "Todas" | "cerradas" | "abiertas";

const STATES: ChipOption<State>[] = [
  { value: "Todas", label: "Todas" },
  { value: "cerradas", label: "Cerradas", dot: "bg-success" },
  { value: "abiertas", label: "Sin cerrar", dot: "bg-warning" },
];

/** Órdenes del sistema anterior, con la misma vista del historial. */
export function LegacyOrderList({ origin }: { origin: ReactNode }) {
  const { orgId } = useOrg();
  const assetConfig = useAssetConfig();
  const orders = useQuery(api.legacyOrders.list, orgId ? { orgId } : "skip");
  const [search, setSearch] = useState("");
  const [state, setState] = useState<State>("Todas");
  const [openId, setOpenId] = useState<Id<"legacy_orders"> | null>(null);
  const term = normalizeSearch(useDebounce(search));

  const indexed = useMemo(() => orders?.map((o) => ({ ...o, search: normalizeSearch(`${o.search} ${o.plate.replace(/-/g, "")}`) })), [orders]);
  const visible = useMemo(
    () => indexed?.filter((o) => (state === "Todas" || o.closed === (state === "cerradas")) && (!term || o.search.includes(term))),
    [indexed, state, term],
  );
  const { page, setPage, totalPages, paginatedItems, total } = usePagination(visible, 20);
  const filtering = Boolean(term || state !== "Todas");
  const clear = () => { setSearch(""); setState("Todas"); };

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
            <FilterChips label="Estado de la orden" caption="Estado:" value={state} onChange={setState} options={STATES} />
          </>
        }
        view={orgId ? <ImportLegacyDialog orgId={orgId} hasOrders={Boolean(orders?.length)} /> : null}
      />

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex-1 overflow-auto">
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
        <div className="shrink-0 border-t bg-background px-6 py-4">
          <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} total={total} pageSize={20} />
        </div>
      </main>

      <LegacyOrderSheet id={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}
