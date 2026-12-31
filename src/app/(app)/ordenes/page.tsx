"use client";

import { docTaxRate } from "@convex/lib/taxes";
import { searchMatcher } from "@convex/lib/searchText";
import { Suspense, useCallback, useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";

import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { useOrg } from "@/components/providers/org-provider";
import { AppHeader } from "@/components/app-header";
import { TourButton } from "@/components/help/tour-button";
import { BOARD_TOUR } from "@/lib/tours";
import { OrdenForm } from "@/components/ordenes/orden-form";
import { ORDER_STATUS_ACCENT } from "@/components/ordenes/order-status-badge";
import { MAX_ORDERS_PER_STATUS } from "@convex/lib/limits";
import { OrderCard } from "@/components/ordenes/order-card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { type Doc, type Id } from "@convex/_generated/dataModel";
import { ArrowDownIcon, ArrowUpIcon, CalendarIcon, ClockIcon, HourglassIcon, PlusIcon } from "@/components/icons";
import { OrderDetailsDrawer } from "@/components/ordenes/order-details-drawer";
import { FilterChips } from "@/components/list-toolbar";
import { useNewShortcut } from "@/hooks/use-new-shortcut";
import { useDebounce } from "@/hooks/use-debounce";
import * as money from "@convex/lib/money";



type WorkOrderDoc = Doc<"work_orders">;

type WorkOrderView = WorkOrderDoc & {
  clientName: string;
  clientPhone?: string;
  clientData?: Doc<"clients"> | null;
  vehicleData?: Doc<"vehicles"> | null;
  shortages?: { inventoryId: Id<"inventory">; name: string; available: number; required: number }[];
};

type WorkOrderItem = NonNullable<WorkOrderDoc["items"]>[number];

const STATUSES = [
  { id: "Pendiente", label: "Recepción" },
  { id: "En Progreso", label: "En Reparación" },
  { id: "Listo", label: "Terminado" },
  { id: "Entregado", label: "Entregado" }
] as const;

const SORT_OPTIONS = [
  { value: "Recientes", label: "Recientes", icon: ClockIcon },
  { value: "Antiguas", label: "Antiguas", icon: HourglassIcon },
  { value: "Entrega", label: "Entrega", icon: CalendarIcon },
  { value: "Mayor Monto", label: "Mayor monto", icon: ArrowUpIcon },
  { value: "Menor Monto", label: "Menor monto", icon: ArrowDownIcon },
] as const;

const ACTIVE_STATUSES = new Set(["Pendiente", "En Progreso", "Listo", "Entregado"]);

function OrdenesPage() {
  const { orgId } = useOrg();
  const searchParams = useSearchParams();
  const router = useRouter();
  const orders = useQuery(api.work_orders.getActive, orgId ? { orgId } : "skip") as WorkOrderView[] | undefined;
  const settings = useQuery(api.organizations.settings, orgId ? { orgId } : "skip");
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get("q") ?? "");
  const debouncedSearchTerm = useDebounce(searchTerm);
  const [sortBy, setSortBy] = useState<string>(() => {
    const value = searchParams.get("orden");
    return SORT_OPTIONS.some((option) => option.value === value) ? (value as string) : "Recientes";
  });
  const [isFormOpen, setIsFormOpen] = useState(() => searchParams.get("new") === "1");
  const [openOrderId, setOpenOrderId] = useState<string | null>(() => searchParams.get("orderId"));
  // La última orden abierta se conserva mientras el drawer anima su cierre
  const [lastOpenedId, setLastOpenedId] = useState<string | null>(openOrderId);
  const openOrder = useCallback((id: string) => {
    setLastOpenedId(id);
    setOpenOrderId(id);
  }, []);
  const [linkedId] = useState(openOrderId);
  const targetId = openOrderId ?? lastOpenedId;
  const boardOrder = orders?.find((order) => order._id === targetId);
  const linkedOrder = useQuery(
    api.work_orders.getById,
    linkedId && targetId === linkedId && orders && !boardOrder ? { id: linkedId as Id<"work_orders"> } : "skip",
  ) as WorkOrderView | null | undefined;
  const drawerOrder = boardOrder ?? linkedOrder;

  useEffect(() => {
    const isNew = searchParams.get("new") === "1";
    const hasOrderId = Boolean(searchParams.get("orderId"));
    if (isNew) {
      queueMicrotask(() => setIsFormOpen(true));
      router.replace("/ordenes", { scroll: false });
    } else if (hasOrderId) {
      router.replace("/ordenes", { scroll: false });
    }
  }, [searchParams, router]);

  useNewShortcut(() => setIsFormOpen(true));

  // Búsqueda, estado y orden viven en la URL: sobreviven a recargar y se pueden compartir
  useEffect(() => {
    const url = new URL(window.location.href);
    const sync = (key: string, value: string, defaultValue: string) =>
      value && value !== defaultValue ? url.searchParams.set(key, value) : url.searchParams.delete(key);
    sync("q", debouncedSearchTerm.trim(), "");
    sync("orden", sortBy, "Recientes");
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [debouncedSearchTerm, sortBy]);

  const filteredOrders = useMemo(() => {
    if (!orders) return orders;
    const matches = searchMatcher(debouncedSearchTerm);
    const filtered = orders.filter((order) => {
      if (!ACTIVE_STATUSES.has(order.status)) return false;
      if (order.kind === "cotizacion") return false;
      const vehicle = order.vehicleData;
      return matches(
        `ORD-${String(order.number ?? 0).padStart(4, "0")}`,
        `#${order.number ?? ""}`,
        order.clientName,
        order.clientPhone,
        vehicle?.plate,
        vehicle?.make,
        vehicle?.model,
        vehicle?.version,
        vehicle ? undefined : order.vehicle,
        order.symptoms || order.issue,
        ...(order.items ?? []).map((item: WorkOrderItem) => item.description),
      );
    });

    return filtered.sort((a, b) => {
      if (sortBy === "Recientes") return (b._creationTime || 0) - (a._creationTime || 0);
      if (sortBy === "Antiguas") return (a._creationTime || 0) - (b._creationTime || 0);
      if (sortBy === "Entrega") {
        // Entrega más próxima primero (las vencidas arriba); sin fecha, al final
        const da = a.estimatedDeliveryDate ?? Number.POSITIVE_INFINITY;
        const db = b.estimatedDeliveryDate ?? Number.POSITIVE_INFINITY;
        return da === db ? 0 : da < db ? -1 : 1;
      }
      
      const getOrderTotal = (order: WorkOrderView) => {
        const items = (order.items || []) as WorkOrderItem[];
        return money.withTax(money.sum(items.map((item) => item.total)), docTaxRate(order, settings)).total;
      };
      
      if (sortBy === "Mayor Monto") return getOrderTotal(b) - getOrderTotal(a);
      if (sortBy === "Menor Monto") return getOrderTotal(a) - getOrderTotal(b);
      
      return 0;
    });
  }, [orders, debouncedSearchTerm, sortBy, settings]);

  // Agrupa por columna una sola vez: órdenes, total y lo que falta por cobrar
  const columns = useMemo(
    () =>
      STATUSES.map((status) => {
        const list = (filteredOrders ?? []).filter((order) => order.status === status.id);
        const amounts = list.map((order) => {
          const { total } = money.withTax(money.sum((order.items ?? []).map((item) => item.total)), docTaxRate(order, settings));
          const balance = money.sub(total, money.sum((order.payments ?? []).map((payment) => payment.amount)));
          return { total, due: Math.max(balance, 0) };
        });
        return {
          status,
          // Si la columna llegó al tope que trae el servidor, puede haber órdenes más antiguas sin mostrar
          capped: (orders ?? []).filter((order) => order.status === status.id).length >= MAX_ORDERS_PER_STATUS,
          orders: list,
          total: money.sum(amounts.map((amount) => amount.total)),
          due: money.sum(amounts.map((amount) => amount.due)),
        };
      }),
    [orders, filteredOrders, settings],
  );

  return (
    <div className="flex flex-col h-full w-full min-w-0 overflow-hidden">
      <AppHeader
        title="Tablero"
        mobileTitle="Tablero"
        stacked
        search={{
          value: searchTerm,
          onChange: setSearchTerm,
          placeholder: "Buscar órdenes...",
        }}
        filtersActive={!!searchTerm.trim()}
        filtersLabel="Ordenar"
        onClearFilters={() => setSearchTerm("")}
        filters={<div data-tour="ordenar" className="flex shrink-0"><FilterChips label="Ordenar órdenes" caption="Ordenar:" value={sortBy} onChange={setSortBy} options={[...SORT_OPTIONS]} /></div>}
        actions={<TourButton steps={BOARD_TOUR} />}
        view={
          <Button size="sm" className="shrink-0" onClick={() => setIsFormOpen(true)} aria-label="Nueva orden" data-tour="nueva-orden">
            <PlusIcon className="size-4" />
            <span className="hidden sm:inline">Nueva Orden</span>
          </Button>
        }
      >
        <OrdenForm open={isFormOpen} onOpenChange={setIsFormOpen} />
      </AppHeader>
      <main className="flex-1 px-3 sm:px-6 pt-4 pb-0 flex flex-col gap-4 overflow-hidden min-w-0">
        {debouncedSearchTerm.trim() && (
          <p className="text-sm text-muted-foreground">
            El tablero solo muestra órdenes activas.{" "}
            <Link className="font-medium text-foreground underline underline-offset-4" href={`/ordenes/historial?q=${encodeURIComponent(debouncedSearchTerm.trim())}`}>
              Buscar en el historial
            </Link>
          </p>
        )}
        <div className="flex-1 min-w-0 snap-x snap-mandatory overflow-x-auto md:snap-none">
          <div data-tour="columnas" className="flex gap-4 h-full pb-0">
            {columns.map(({ status, orders: columnOrders, total: columnTotal, due: columnDue, capped }) => {
              return (
                // En el teléfono, una columna ocupa todo el ancho; en pantallas grandes se reparten por igual, sin que un texto largo las ensanche
                <div key={status.id} className="flex w-full shrink-0 snap-start flex-col gap-3 sm:w-auto sm:min-w-[270px] sm:flex-1 sm:shrink sm:basis-0">
                  
                  <div className="flex flex-col gap-1.5 pb-2 relative mb-1">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className={`size-2.5 rounded-full ${ORDER_STATUS_ACCENT[status.id]}`} />
                        <h2 className="font-semibold text-foreground tracking-tight">{status.label}</h2>
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                          {orders === undefined ? "…" : columnOrders.length}
                        </span>
                      </div>
                      {columnTotal > 0 && (
                        <span
                          className="text-sm font-bold text-muted-foreground tracking-tight"
                          title={`Total de las órdenes: ${money.format(columnTotal)} · Por cobrar: ${money.format(columnDue)}`}
                        >
                          {money.format(columnTotal)}
                        </span>
                      )}
                    </div>
                    {/* Línea decorativa delgada para la columna */}
                    <div className="absolute bottom-0 left-0 right-0 h-[3px] rounded-full bg-muted/40 overflow-hidden">
                      <div className={`h-full ${ORDER_STATUS_ACCENT[status.id]} opacity-80 w-full`} />
                    </div>
                  </div>
                  
                  <div className="flex flex-col gap-3 overflow-y-auto flex-1 px-1 pb-6 pt-1 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                    {orders === undefined ? (
                      <>
                        <Skeleton className="h-36 w-full rounded-2xl" />
                        <Skeleton className="h-36 w-full rounded-2xl opacity-60" />
                        <Skeleton className="h-36 w-full rounded-2xl opacity-30" />
                      </>
                    ) : columnOrders.length === 0 ? (
                      <div className="rounded-xl border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
                        {debouncedSearchTerm.trim() ? "Sin coincidencias" : "Sin órdenes"}
                      </div>
                    ) : (
                      <>
                      {columnOrders.map((order) => {
                        return (
                          <div
                            key={order._id}
                            className="soft-in"
                            data-tour="tarjeta"
                          >
                            <OrderCard order={order} taxRate={docTaxRate(order, settings)} onOpen={openOrder} />
                          </div>
                        );
                      })}
                      {capped && (
                        <p className="px-1 text-center text-2xs text-muted-foreground">
                          Se muestran las {MAX_ORDERS_PER_STATUS} más recientes de esta columna.
                        </p>
                      )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </main>

      {/* Un único drawer para todo el tablero (antes había uno montado por tarjeta, con sus consultas y suscripciones) */}
      {drawerOrder && (
        <OrderDetailsDrawer
          key={drawerOrder._id}
          order={drawerOrder}
          open={openOrderId !== null}
          onOpenChange={(next) => {
            setOpenOrderId(next ? drawerOrder._id : null);
          }}
        />
      )}
    </div>
  );
}

export default function OrdenesPageWrapper() {
  return (
    <Suspense>
      <OrdenesPage />
    </Suspense>
  );
}
