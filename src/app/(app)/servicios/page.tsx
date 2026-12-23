"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { cn } from "@/lib/utils";
import { AppHeader } from "@/components/app-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toastManager } from "@/components/ui/toast";
import { useOrg } from "@/components/providers/org-provider";
import { useNewShortcut } from "@/hooks/use-new-shortcut";
import { useDebounce } from "@/hooks/use-debounce";
import { useStableQuery } from "@/hooks/use-stable-query";
import { ServiceForm, type ServiceDoc } from "@/components/servicios/service-form";
import { ServiceCard } from "@/components/servicios/service-card";
import { FilterChips, ToolbarDivider, ViewToggle, useStoredView, type ChipOption } from "@/components/list-toolbar";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { usePagination } from "@/hooks/use-pagination";
import { PaginationBar } from "@/components/pagination-bar";
import { Briefcase01Icon, Delete02Icon } from "hugeicons-react";
import { HoverIcon } from "@/components/icons/hover-icon";
import { Add01Icon as AnimatedAddIcon } from "@/components/icons/add-0-1";
import * as money from "@convex/lib/money";

type BillingFilter = "all" | "unit" | "hour";
type StatusFilter = "all" | "Activo" | "Inactivo";

const BILLING_OPTIONS: ChipOption<BillingFilter>[] = [
  { value: "unit", label: "Por unidad" },
  { value: "hour", label: "Por hora" },
];
const STATUS_OPTIONS: ChipOption<StatusFilter>[] = [
  { value: "Activo", label: "Activos" },
  { value: "Inactivo", label: "Inactivos" },
];

export default function ServiciosPage() {
  const { orgId } = useOrg();
  const settings = useQuery(api.organizations.settings, orgId ? { orgId } : "skip");
  const removeService = useMutation(api.services.remove);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300);
  const [billing, setBilling] = useState<BillingFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [newFormOpen, setNewFormOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceDoc | null>(null);
  const [toDelete, setToDelete] = useState<ServiceDoc | null>(null);
  const [view, setView] = useStoredView("autobox:servicios-view");

  useNewShortcut(() => setNewFormOpen(true));

  // Búsqueda y filtros se resuelven en el servidor
  const services = useStableQuery(
    api.services.get,
    orgId
      ? {
          orgId,
          searchTerm: debouncedSearch.trim() || undefined,
          billingType: billing === "all" ? undefined : billing,
          status: status === "all" ? undefined : status,
        }
      : "skip",
  );

  const currency = settings?.currency ?? "USD";
  const { page, setPage, totalPages, paginatedItems: pagedServices, total } = usePagination(services, view === "cards" ? 12 : 20, [debouncedSearch, billing, status]);
  const filtering = Boolean(debouncedSearch.trim() || billing !== "all" || status !== "all");
  const clearFilters = () => {
    setSearch("");
    setBilling("all");
    setStatus("all");
  };

  const handleDelete = async (service: ServiceDoc) => {
    try {
      await removeService({ id: service._id });
      toastManager.add({ type: "success", title: "Servicio eliminado", description: service.name });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo eliminar", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  if (!orgId) return null;

  return (
    <div className="flex flex-col h-full w-full min-w-0 overflow-hidden">
      <AppHeader
        title="Servicios"
        mobileTitle="Servicios"
        stacked
        search={{ value: search, onChange: setSearch, placeholder: "Buscar servicios..." }}
        filtersActive={filtering}
        onClearFilters={clearFilters}
        filters={
          <>
            <FilterChips label="Forma de cobro" value={billing} clearValue="all" onChange={(next) => { setBilling(next); setPage(1); }} options={BILLING_OPTIONS} />
            <ToolbarDivider />
            <FilterChips label="Estado" value={status} clearValue="all" onChange={(next) => { setStatus(next); setPage(1); }} options={STATUS_OPTIONS} />
          </>
        }
        view={
          <>
            <ViewToggle value={view} onChange={setView} />
            <Button size="sm" className="shrink-0" onClick={() => setNewFormOpen(true)} aria-label="Nuevo servicio">
              <HoverIcon icon={AnimatedAddIcon} size={16} />
              <span className="hidden sm:inline">Nuevo Servicio</span>
            </Button>
          </>
        }
      >
      </AppHeader>

      <main className="flex-1 min-w-0 flex flex-col overflow-hidden">
        <div className={cn("flex-1 overflow-y-auto pb-6", view === "cards" && "pt-4")}>
          {view === "cards" ? (
            <div className="grid grid-cols-1 gap-4 px-6 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {services === undefined ? (
                Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-44 rounded-xl" />)
              ) : (pagedServices ?? []).length === 0 ? (
                <div className="col-span-full flex flex-col items-center justify-center gap-2 py-16 text-center text-muted-foreground">
                  {filtering ? (
                    <>
                      <p>Sin coincidencias con los filtros actuales.</p>
                      <Button variant="outline" size="sm" onClick={clearFilters}>Limpiar filtros</Button>
                    </>
                  ) : (
                    <>
                      <Briefcase01Icon className="size-8 opacity-30" />
                      <p>Aún no hay servicios registrados.</p>
                      <Button variant="outline" size="sm" onClick={() => setNewFormOpen(true)}>Crear el primer servicio</Button>
                    </>
                  )}
                </div>
              ) : (
                (pagedServices ?? []).map((service) => (
                  <ServiceCard key={service._id} service={service} onEdit={setEditing} onDelete={setToDelete} />
                ))
              )}
            </div>
          ) : (

          <div className="overflow-auto">
            <Table>
              <TableHeader className="[&_th]:bg-muted/72 [&_th]:font-semibold [&_th]:text-foreground/80 [&_th:first-child]:pl-6 [&_th:last-child]:pr-6">
                <TableRow>
                  <TableHead>Servicio</TableHead>
                  <TableHead className="hidden sm:table-cell">Cobro</TableHead>
                  <TableHead className="text-right">Venta</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Costo</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Margen</TableHead>
                  <TableHead className="w-24"><span className="sr-only">Acciones</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="[&_td]:py-3.5 [&_td:first-child]:pl-6 [&_td:last-child]:pr-6">
                {services === undefined ? (
                  Array.from({ length: 6 }, (_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={6}><Skeleton className="h-4 w-full max-w-md" /></TableCell>
                    </TableRow>
                  ))
                ) : pagedServices && pagedServices.length > 0 ? (
                  pagedServices.map((service) => {
                    const margin = money.sub(service.salePrice, service.costPrice);
                    const marginPct = service.costPrice > 0 ? Math.round((margin / service.costPrice) * 100) : null;
                    return (
                      <TableRow key={service._id} className="cursor-pointer hover:bg-muted/50">
                        <TableCell>
                          <div className="flex min-w-0 flex-col">
                            {/* El botón se estira sobre la fila: toda la fila abre la edición y es operable con teclado */}
                            <button
                              type="button"
                              onClick={() => setEditing(service)}
                              aria-haspopup="dialog"
                              className="flex w-fit items-center gap-2 rounded-sm text-left font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
                            >
                              {service.name}
                              {service.status === "Inactivo" && <Badge variant="secondary" size="sm">Inactivo</Badge>}
                            </button>
                            {service.description && (
                              <span className="max-w-xs truncate text-xs text-muted-foreground">{service.description}</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="hidden text-muted-foreground sm:table-cell">
                          {service.billingType === "unit" ? "Por unidad" : "Por hora"}
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">{money.format(service.salePrice)}</TableCell>
                        <TableCell className="hidden text-right tabular-nums text-muted-foreground md:table-cell">{money.format(service.costPrice)}</TableCell>
                        <TableCell className={`hidden text-right tabular-nums md:table-cell ${margin < 0 ? "text-warning-foreground" : "text-muted-foreground"}`}>
                          {money.format(margin)}
                          {marginPct !== null && <span className="ml-1 text-xs">({marginPct}%)</span>}
                        </TableCell>
                        <TableCell className="relative z-10 text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="h-8 w-8 text-destructive-foreground hover:bg-destructive/10"
                            aria-label={`Eliminar ${service.name}`}
                            onClick={() => setToDelete(service)}
                          >
                            <Delete02Icon className="size-4" />
                          </Button>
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
                            <Briefcase01Icon className="size-8 opacity-30" />
                            <p>Aún no hay servicios registrados.</p>
                            <Button variant="outline" size="sm" onClick={() => setNewFormOpen(true)}>Crear el primer servicio</Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          )}
        </div>
        <div className="border-t bg-background px-6 py-4 shrink-0">
          <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} total={total} pageSize={view === "cards" ? 12 : 20} />
        </div>
      </main>

      <ServiceForm open={newFormOpen} onOpenChange={setNewFormOpen} currency={currency} />
      {/* Una sola instancia de edición; la clave reinicia el formulario al cambiar de servicio */}
      {editing && (
        <ServiceForm
          key={editing._id}
          service={editing}
          open
          onOpenChange={(open) => !open && setEditing(null)}
          currency={currency}
        />
      )}

      <AlertDialog open={toDelete !== null} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar servicio?</AlertDialogTitle>
            <AlertDialogDescription>
              Se eliminará <strong>{toDelete?.name}</strong> del catálogo. Las órdenes y ventas que ya lo usan conservan su línea con el precio cobrado.
              Si solo quieres dejar de ofrecerlo, márcalo como inactivo desde su edición.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost" type="button">Cancelar</Button>} />
            <AlertDialogClose
              render={<Button variant="destructive" type="button">Sí, eliminar</Button>}
              onClick={() => toDelete && handleDelete(toDelete)}
            />
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  );
}
