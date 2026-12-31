"use client";

import { VEHICLES_TOUR } from "@/lib/tours";
import { useMutation } from "convex/react";
import { PlusIcon } from "@/components/icons";
import { useQuery } from "convex-helpers/react/cache";
import type { OrderPrefill } from "@/components/ordenes/orden-form";
import { api } from "@convex/_generated/api";
import { useOrg } from "@/components/providers/org-provider";
import { VehiculoForm } from "@/components/vehiculos/vehiculo-form";
import { ImportVehiclesDialog } from "@/components/vehiculos/import-vehicles-dialog";
import { VehicleDetailsSheet } from "@/components/vehiculos/vehicle-details-sheet";
import { VehicleCard, type VehicleSummary } from "@/components/vehiculos/vehicle-card";
import { OrdenForm } from "@/components/ordenes/orden-form";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { FilterChips, ViewToggle, useStoredView } from "@/components/list-toolbar";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AppHeader } from "@/components/app-header";
import { useNewShortcut } from "@/hooks/use-new-shortcut";
import { usePageSize } from "@/hooks/use-page-size";
import { useStableQuery } from "@/hooks/use-stable-query";
import { useDebounce } from "@/hooks/use-debounce";
import { PaginationBar } from "@/components/pagination-bar";
import { toastManager } from "@/components/ui/toast";
import { Suspense, useState, useEffect } from "react";
import { useAssetConfig } from "@/hooks/use-asset-config";
import { useSearchParams, useRouter } from "next/navigation";
import { Id } from "@convex/_generated/dataModel";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { ORDER_STATUS_ACCENT, ORDER_STATUS_LABELS } from "@/components/ordenes/order-status-badge";
import { cn } from "@/lib/utils";
import * as money from "@convex/lib/money";

type Chip = "taller" | "servicio" | "saldo" | "inactivo" | "incompleto";

const CHIPS: { value: Chip; label: string; dot: string }[] = [
  { value: "incompleto", label: "Por completar", dot: "bg-warning" },
  { value: "taller", label: "En taller ahora", dot: "bg-info" },
  { value: "servicio", label: "Servicio próximo", dot: "bg-warning" },
  { value: "saldo", label: "Con saldo", dot: "bg-warning" },
  { value: "inactivo", label: "Sin visita en 6 meses", dot: "bg-muted-foreground" },
];

export default function VehiculosPage() {
  return (
    <Suspense fallback={null}>
      <VehiculosPageContent />
    </Suspense>
  );
}

function VehiculosPageContent() {
  const { orgId, isManager } = useOrg();
  const removeVehicle = useMutation(api.vehicles.remove);
  const dateVehicles = useMutation(api.legacyOrders.dateVehicles);
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearchTerm = useDebounce(searchTerm);
  const [chips, setChips] = useState<Chip[]>([]);
  const [view, setView] = useStoredView("autobox:vehiculos-view");
  const searchParams = useSearchParams();
  const router = useRouter();
  const vehicleId = searchParams.get("vehicleId") as Id<"vehicles"> | null;
  const isNew = searchParams.get("new") === "1";
  const [selectedId, setSelectedId] = useState<Id<"vehicles"> | null>(() => vehicleId);
  const [detailsOpen, setDetailsOpen] = useState(() => Boolean(vehicleId));
  const [vehicleToDelete, setVehicleToDelete] = useState<VehicleSummary | null>(null);
  const [vehicleToEdit, setVehicleToEdit] = useState<VehicleSummary | null>(null);
  const [newOrder, setNewOrder] = useState<{ open: boolean; prefill?: OrderPrefill }>({ open: false });
  const [newFormOpen, setNewFormOpen] = useState(() => isNew);
  const config = useAssetConfig();

  const basePageSize = view === "cards" ? 12 : 20;
  const [pageSize] = usePageSize(basePageSize);
  const [pageState, setPageState] = useState({ key: "", page: 1 });
  // Cambiar la búsqueda o un filtro vuelve a la primera página
  const key = JSON.stringify([debouncedSearchTerm, chips, pageSize]);
  if (pageState.key !== key) setPageState({ key, page: 1 });
  // «Seis meses» se cuenta desde el inicio de hoy, para no cambiar la consulta a cada momento
  const [inactiveBefore] = useState(() => new Date().setHours(0, 0, 0, 0) - 180 * 24 * 60 * 60 * 1000);
  const result = useStableQuery(
    api.vehicles.page,
    orgId ? { orgId, search: debouncedSearchTerm, chips, inactiveBefore, page: pageState.key === key ? pageState.page : 1, size: pageSize } : "skip",
  );
  const rows = result?.rows;
  const total = result?.total ?? 0;
  const page = result?.page ?? 1;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const setPage = (next: number) => setPageState({ key, page: next });

  const selectedVehicle = useQuery(api.vehicles.getById, selectedId ? { id: selectedId } : "skip");
  const openDetails = (id: Id<"vehicles">) => { setSelectedId(id); setDetailsOpen(true); };

  // Lo importado antes de este cambio se anota una sola vez
  const needsLegacy = result?.needsLegacy;
  useEffect(() => {
    if (needsLegacy && orgId) void dateVehicles({ orgId });
  }, [needsLegacy, orgId, dateVehicles]);

  useEffect(() => {
    if (isNew) {
      queueMicrotask(() => setNewFormOpen(true));
      router.replace("/vehiculos", { scroll: false });
    } else if (vehicleId) {
      // El enlace puede llegar con la lista ya abierta
      queueMicrotask(() => { setSelectedId(vehicleId); setDetailsOpen(true); });
      router.replace("/vehiculos", { scroll: false });
    }
  }, [vehicleId, isNew, router]);

  useNewShortcut(() => setNewFormOpen(true));

  const handleDelete = async (id: Id<"vehicles">) => {
    try {
      await removeVehicle({ id });
      toastManager.add({ type: "success", title: `${config.assetLabel} eliminado`, description: `El registro de ${config.assetLabel.toLowerCase()} se eliminó correctamente.` });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo eliminar", description: errorMessage(error, `No se pudo eliminar el ${config.assetLabel.toLowerCase()}.`) });
    }
  };

  const filtering = Boolean(debouncedSearchTerm.trim() || chips.length > 0);
  const clearFilters = () => {
    setSearchTerm("");
    setChips([]);
  };
  const openOrder = (orderId: string) => router.push(`/ordenes?orderId=${orderId}`);
  const startOrder = (v: VehicleSummary) => {
    if (v.clientId) setNewOrder({ open: true, prefill: { clientId: v.clientId, clientName: v.clientName, vehicleId: v._id, mileage: v.mileage } });
  };

  const emptyState = (
    <div className="col-span-full flex flex-col items-center justify-center gap-2 py-16 text-center text-muted-foreground">
      {filtering ? (
        <>
          <p>Sin coincidencias con los filtros actuales.</p>
          <Button variant="outline" size="sm" onClick={clearFilters}>Limpiar filtros</Button>
        </>
      ) : (
        <>
          <config.AssetIcon className="size-8 opacity-30" />
          <p>No hay {config.assetLabelPlural.toLowerCase()} registrados.</p>
          <Button variant="outline" size="sm" onClick={() => setNewFormOpen(true)}>Registrar {config.assetLabel.toLowerCase()}</Button>
        </>
      )}
    </div>
  );

  return (
    <>
      <div className="flex flex-col h-full w-full min-w-0 overflow-hidden">
        <AppHeader tour={VEHICLES_TOUR}
          title={config.assetLabelPlural}
          mobileTitle={config.assetLabelPlural}
          stacked
          search={{ value: searchTerm, onChange: setSearchTerm, placeholder: `Buscar ${config.assetLabelPlural.toLowerCase()}...` }}
          filtersActive={filtering}
          onClearFilters={clearFilters}
          filters={
            <FilterChips
              mode="multi"
              label="Filtros de vehículos"
              value={chips}
              onChange={setChips}
              options={CHIPS.map((chip) => ({ ...chip, count: result?.counts[chip.value] }))}
            />
          }
          view={
            <>
              <ViewToggle value={view} onChange={setView} />
              {orgId && <ImportVehiclesDialog orgId={orgId} />}
              <Button data-tour="vehiculo-nuevo" size="sm" className="shrink-0" onClick={() => setNewFormOpen(true)} aria-label={`Nuevo ${config.assetLabel}`}>
                <PlusIcon className="size-4" />
                <span className="hidden sm:inline">Nuevo {config.assetLabel}</span>
              </Button>
            </>
          }
        >
          <VehiculoForm open={newFormOpen} onOpenChange={setNewFormOpen} />
        </AppHeader>

        <main data-tour="lista" className="@container flex-1 min-w-0 flex flex-col overflow-hidden">
          <div className={cn("flex-1 overflow-y-auto pb-6", view === "cards" && "pt-4")}>
            {view === "cards" ? (
              <div className="grid grid-cols-1 gap-4 px-6 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {rows === undefined ? (
                  Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-56 rounded-xl" />)
                ) : (rows ?? []).length === 0 ? (
                  emptyState
                ) : (
                  (rows ?? []).map((v) => (
                    <VehicleCard
                      key={v._id}
                      vehicle={v}
                      onOpen={(vehicle) => openDetails(vehicle._id)}
                      onNewOrder={startOrder}
                      onOpenOrder={openOrder}
                      onEdit={setVehicleToEdit}
                      onDelete={isManager ? setVehicleToDelete : undefined}
                    />
                  ))
                )}
              </div>
            ) : (
              <Table>
                <TableHeader className="[&_th]:bg-muted/72 [&_th]:font-semibold [&_th]:text-foreground/80 [&_th:first-child]:pl-6 [&_th:last-child]:pr-6">
                  <TableRow>
                    <TableHead>{config.assetLabel}</TableHead>
                    {config.useIdentifier && <TableHead>{config.identifierLabel}</TableHead>}
                    <TableHead>Propietario</TableHead>
                    <TableHead className="hidden @3xl:table-cell">Estado</TableHead>
                    {config.useVIN && <TableHead className="hidden @5xl:table-cell">VIN</TableHead>}
                    <TableHead className="hidden text-right @2xl:table-cell">Por cobrar</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="[&_td]:py-3.5 [&_td:first-child]:pl-6 [&_td:last-child]:pr-6">
                  {rows === undefined ? (
                    Array.from({ length: 8 }, (_, i) => (
                      <TableRow key={i}><TableCell colSpan={6}><Skeleton className="h-4 w-full max-w-md" /></TableCell></TableRow>
                    ))
                  ) : (rows ?? []).length === 0 ? (
                    <TableRow><TableCell colSpan={6}>{emptyState}</TableCell></TableRow>
                  ) : (
                    (rows ?? []).map((v) => (
                      <TableRow key={v._id} className="cursor-pointer hover:bg-muted/50">
                        <TableCell className="min-w-32 whitespace-normal break-words leading-snug font-medium">
                          <button
                            type="button"
                            onClick={() => openDetails(v._id)}
                            aria-haspopup="dialog"
                            className="rounded-sm text-left outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
                          >
                            {v.make} {v.model} {v.version} {config.useYear && v.year ? `· ${v.year}` : ""}
                          </button>
                        </TableCell>
                        {config.useIdentifier && (
                          <TableCell><span className="rounded border bg-muted px-2 py-0.5 font-mono text-xs uppercase tracking-widest">{v.plate || "Sin placa"}</span></TableCell>
                        )}
                        <TableCell className={cn("min-w-32 whitespace-normal break-words leading-snug", !v.clientId && "text-warning-foreground")}>
                          {v.clientId ? v.clientName : `Pendiente${v.pendingOwner ? `: ${v.pendingOwner}` : ""}`}
                          {v.active && <span className="block text-xs text-muted-foreground @3xl:hidden">{ORDER_STATUS_LABELS[v.active.status] ?? v.active.status} #{v.active.number ?? "?"}</span>}
                          {v.balance > 0 && <span className="block text-xs tabular-nums text-warning-foreground @2xl:hidden">Por cobrar {money.format(v.balance)}</span>}
                        </TableCell>
                        <TableCell className="hidden whitespace-normal break-words leading-snug @3xl:table-cell">
                          {v.active ? (
                            <span className="inline-flex items-center gap-2 text-sm">
                              <span className={cn("size-1.5 shrink-0 rounded-full", ORDER_STATUS_ACCENT[v.active.status] ?? "bg-muted-foreground")} aria-hidden="true" />
                              {ORDER_STATUS_LABELS[v.active.status] ?? v.active.status}
                              <span className="text-muted-foreground">#{v.active.number ?? "?"}</span>
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        {config.useVIN && (
                          <TableCell className="hidden @5xl:table-cell">{v.vin ? <span className="font-mono text-xs">{v.vin}</span> : "—"}</TableCell>
                        )}
                        <TableCell className={cn("hidden text-right tabular-nums @2xl:table-cell", v.balance > 0 ? "text-warning-foreground" : "text-muted-foreground")}>
                          {v.balance > 0 ? money.format(v.balance) : "—"}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}
          </div>
          <div className="border-t bg-background px-6 py-4 shrink-0">
            {result?.capped && <p className="pb-2 text-xs text-muted-foreground">Hay más registros de los que se pueden revisar a la vez.</p>}
            <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} total={result?.total} pageSize={basePageSize} />
          </div>
        </main>
      </div>

      <AlertDialog open={vehicleToDelete !== null} onOpenChange={(open) => !open && setVehicleToDelete(null)}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar {config.assetLabel.toLowerCase()}?</AlertDialogTitle>
            <AlertDialogDescription>
              Se eliminará {vehicleToDelete ? `${vehicleToDelete.make} ${vehicleToDelete.model}` : ""}. Si tiene órdenes de trabajo asociadas no se podrá eliminar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost" type="button">Cancelar</Button>} />
            <AlertDialogClose
              render={<Button variant="destructive" type="button">Sí, eliminar</Button>}
              onClick={() => vehicleToDelete && handleDelete(vehicleToDelete._id)}
            />
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>

      {/* Una sola instancia de edición para todas las tarjetas */}
      {vehicleToEdit && (
        <VehiculoForm key={vehicleToEdit._id} vehicle={vehicleToEdit} open onOpenChange={(open) => !open && setVehicleToEdit(null)} />
      )}

      <VehicleDetailsSheet
        vehicle={selectedVehicle ?? null}
        client={selectedVehicle?.clientId ? { _id: selectedVehicle.clientId, name: selectedVehicle.clientName, phone: selectedVehicle.clientPhone } : null}
        open={detailsOpen && selectedVehicle !== null}
        onOpenChange={setDetailsOpen}
        actions
      />

      <OrdenForm trigger={null} open={newOrder.open} prefill={newOrder.prefill} onOpenChange={(open) => setNewOrder((current) => ({ ...current, open }))} />
    </>
  );
}
