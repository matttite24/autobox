"use client";

import { LegacyOrdersSection } from "@/components/ordenes/legacy-orders-section";
import { VehiculoForm, type VehicleDoc } from "./vehiculo-form";
import { useMutation } from "convex/react";
import { docLabel } from "@convex/lib/stockMovement";
import { OrdenForm } from "@/components/ordenes/orden-form";
import { ORDER_STATUS_ACCENT, ORDER_STATUS_LABELS } from "@/components/ordenes/order-status-badge";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { toastManager } from "@/components/ui/toast";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Drawer,
  DrawerClose,
  DrawerPopup,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
  DrawerFooter,
} from "@/components/ui/drawer";
import { ChevronRightIcon, ChevronDownIcon, CopyIcon, CheckIcon, CloseIcon, TrashIcon, PencilIcon, PlusIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ContactActions } from "@/components/mobile-list";
import { useState } from "react";
import { ClientDoc } from "../clientes/cliente-form";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { useOrg } from "@/components/providers/org-provider";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { useAssetConfig } from "@/hooks/use-asset-config";
import { ItemKindIcon, itemKind } from "@/components/ordenes/add-item/item-kind";
import * as money from "@convex/lib/money";

const COLOR_HEX: Record<string, string> = {
  Blanco:   "#FFFFFF",
  Negro:    "#1a1a1a",
  Gris:     "#6b7280",
  Plata:    "#c0c0c0",
  Rojo:     "#dc2626",
  Azul:     "#2563eb",
  Verde:    "#16a34a",
  Amarillo: "#ca8a04",
  Naranja:  "#ea580c",
  Café:     "#78350f",
  Beige:    "#d4b483",
};

interface VehicleDetailsSheetProps {
  vehicle: VehicleDoc | null;
  client?: ClientDoc | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Editar, eliminar y crear orden. No se ofrecen cuando el panel se abre desde una orden. */
  actions?: boolean;
}

type HistoryOrder = {
  _id: string;
  number?: number;
  status: string;
  kind?: string;
  symptoms?: string;
  mileage?: number;
  workerName?: string | null;
  itemsTotal: number;
  paymentsTotal: number;
  partsCount: number;
  laborCount: number;
  isPaid: boolean;
  createdAt: number;
  updatedAt: number;
  items?: Array<{ id: string; type: string; description: string; quantity: number; unitPrice: number; total: number }>;
};

/** Estado como punto de color y texto (los mismos nombres que en el Tablero). */
function StatusDot({ status }: { status: string }) {
  const dot = status === "Cancelada" ? "bg-destructive" : status === "Completada" ? "bg-success" : (ORDER_STATUS_ACCENT[status] ?? "bg-muted-foreground");
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span className={cn("size-1.5 shrink-0 rounded-full", dot)} aria-hidden="true" />
      {status === "Cancelada" ? "Anulada" : (ORDER_STATUS_LABELS[status] ?? status)}
    </span>
  );
}

/** Una visita del vehículo: tocarla abre la orden; debajo, aparte, se despliega lo que se hizo. */
function OrderRow({ order, onNavigate }: { order: HistoryOrder; onNavigate: (id: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const isCancelled = order.status === "Cancelada";
  const isCotizacion = order.kind === "cotizacion";
  const balance = money.sub(order.itemsTotal, order.paymentsTotal);
  const items = order.items ?? [];
  const summary = [
    order.partsCount > 0 && `${order.partsCount} ${order.partsCount === 1 ? "repuesto" : "repuestos"}`,
    order.laborCount > 0 && `${order.laborCount} de mano de obra`,
  ].filter(Boolean).join(" · ");
  const details = [
    order.mileage !== undefined && `${order.mileage.toLocaleString("en-US")} km`,
    order.workerName,
  ].filter(Boolean).join(" · ");

  return (
    <li className={cn("overflow-hidden rounded-xl border bg-card", isCancelled && "opacity-60")}>
      <button
        type="button"
        onClick={() => onNavigate(order._id)}
        className="flex w-full items-center gap-3 p-3 text-left outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/40"
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-x-2.5">
            <span className="text-sm font-semibold">
              {isCotizacion ? docLabel("COT", order.number) : `Orden #${order.number ?? "?"}`}
            </span>
            {isCotizacion ? <span className="text-xs text-muted-foreground">Cotización</span> : <StatusDot status={order.status} />}
          </div>
          <p className="line-clamp-2 break-words text-sm">{order.symptoms || "Sin descripción"}</p>
          <p className="text-xs text-muted-foreground">
            {format(order.createdAt, "d MMM yyyy", { locale: es })}
            {details && ` · ${details}`}
          </p>
        </div>
        {order.itemsTotal > 0 && (
          <div className="shrink-0 text-right">
            <p className="text-sm font-semibold tabular-nums">{money.format(order.itemsTotal)}</p>
            {!isCotizacion && !isCancelled && (
              <p className={cn("text-xs tabular-nums", balance > 0 ? "text-warning-foreground" : "text-success-foreground")}>
                {balance > 0 ? `Saldo ${money.format(balance)}` : "Pagado"}
              </p>
            )}
          </div>
        )}
        <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>

      {items.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="flex w-full items-center justify-between gap-2 border-t px-3 py-2 text-left text-xs text-muted-foreground outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/40"
          >
            <span>{expanded ? "Ocultar detalle" : `Ver detalle · ${summary}`}</span>
            <ChevronDownIcon className={cn("size-4 transition-transform", expanded && "rotate-180")} aria-hidden="true" />
          </button>
          {expanded && (
            <ul className="space-y-1.5 px-3 pb-3">
              {items.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 text-xs">
                  <span className="flex min-w-0 items-center gap-2">
                    <ItemKindIcon kind={itemKind({ type: item.type as "part" | "labor" | "service", inventoryId: (item as { inventoryId?: never }).inventoryId })} />
                    <span className="truncate">{item.description}</span>
                  </span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {item.quantity > 1 && <span className="mr-1">{item.quantity}×</span>}
                    {money.format(item.total)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </li>
  );
}

/** Un dato del vehículo en la cuadrícula de arriba. */
function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "warning" }) {
  return (
    <div className="rounded-xl border bg-muted/30 px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("text-base font-semibold tabular-nums", tone === "warning" && "text-warning-foreground")}>{value}</dd>
    </div>
  );
}

export function VehicleDetailsSheet({ vehicle, client, open, onOpenChange, actions }: VehicleDetailsSheetProps) {
  const removeVehicle = useMutation(api.vehicles.remove);
  // Panel hijo abierto (editar u orden): este se oculta para que no se encimen
  const [editing, setEditing] = useState(false);
  const [newOrder, setNewOrder] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { orgId, isManager } = useOrg();
  const config = useAssetConfig();
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const router = useRouter();

  const history = useQuery(
    api.vehicles.getHistoryByVehicle,
    vehicle && orgId ? { orgId, vehicleId: vehicle._id } : "skip"
  ) as HistoryOrder[] | undefined;

  const copyToClipboard = (text: string, field: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleNavigate = (orderId: string) => {
    onOpenChange(false);
    // El tablero solo muestra órdenes activas; las cerradas, anuladas y cotizaciones se abren desde el historial
    const target = history?.find((o) => o._id === orderId);
    const active = target && target.kind !== "cotizacion" && ["Pendiente", "En Progreso", "Listo", "Entregado"].includes(target.status);
    const base = active ? "/ordenes" : target?.kind === "cotizacion" ? "/ordenes/cotizaciones" : "/ordenes/historial";
    router.push(`${base}?orderId=${orderId}`);
  };

  // Si se eliminó, el formulario de edición ya no existe para avisar que se cerró
  if (!vehicle && editing) setEditing(false);

  const handleDelete = async () => {
    if (!vehicle) return;
    try {
      await removeVehicle({ id: vehicle._id });
      toastManager.add({ type: "success", title: `${config.assetLabel} eliminado` });
      onOpenChange(false);
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo eliminar", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  // Una visita es una orden real: ni cotizaciones ni anuladas
  const visits = history?.filter((o) => o.kind !== "cotizacion" && o.status !== "Cancelada") ?? [];
  const totalSpent = money.sum(visits.map((o) => o.itemsTotal));
  const balanceDue = money.sum(visits.map((o) => Math.max(money.sub(o.itemsTotal, o.paymentsTotal), 0)));
  // Lo que está en el taller ahora va aparte y arriba; el resto es historial
  const activeOrders = visits.filter((o) => o.status !== "Completada");
  const pastOrders = history?.filter((o) => !activeOrders.includes(o)) ?? [];
  const lastVisit = visits[0]?.createdAt;

  return (
    <Drawer position="right" open={open} onOpenChange={onOpenChange}>
      <DrawerPopup variant="straight" className={cn("w-full sm:max-w-xl", (editing || newOrder) && "pointer-events-none !opacity-0")}>
        {vehicle && (
          <>
            <DrawerHeader className="shrink-0 border-b px-5 pb-4 pt-4 text-left">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <DrawerTitle className="text-lg leading-tight">
                    {vehicle.make} {vehicle.model} {vehicle.version}
                  </DrawerTitle>
                  <DrawerDescription className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    {config.useIdentifier && !vehicle.plate && <span className="text-xs text-warning-foreground">Sin {config.identifierLabel.toLowerCase()}</span>}
                    {config.useIdentifier && vehicle.plate && (
                      <button
                        type="button"
                        aria-label={`Copiar ${config.identifierLabel.toLowerCase()} ${vehicle.plate}`}
                        onClick={() => copyToClipboard(vehicle.plate, "plate")}
                        className="inline-flex items-center rounded-md bg-secondary px-2 py-0.5 font-mono text-sm tracking-widest outline-none transition-colors hover:bg-secondary/80 focus-visible:ring-2 focus-visible:ring-ring/50"
                      >
                        {vehicle.plate}
                        {copiedField === "plate" ? <CheckIcon className="size-3 ml-1.5 text-success-foreground" /> : <CopyIcon className="size-3 ml-1.5 opacity-50" />}
                      </button>
                    )}
                    {config.useYear && vehicle.year && <span className="text-xs text-muted-foreground">Año {vehicle.year}</span>}
                    {config.useColor && vehicle.color && (
                      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span
                          className="h-2.5 w-2.5 rounded-full border border-border/60 shrink-0"
                          style={{ backgroundColor: COLOR_HEX[vehicle.color] ?? "currentColor" }}
                        />
                        {vehicle.color}
                      </span>
                    )}
                  </DrawerDescription>
                </div>
                <DrawerClose render={<Button type="button" variant="ghost" size="icon" aria-label="Cerrar panel" className="text-muted-foreground" />}>
                  <CloseIcon className="size-5" />
                </DrawerClose>
              </div>
            </DrawerHeader>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-5">
              {client && (
                <section className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">Propietario</p>
                    <p className="break-words text-sm font-medium">{client.name}</p>
                    {client.phone && <p className="text-xs tabular-nums text-muted-foreground">{client.phone}</p>}
                  </div>
                  <div className="flex gap-2">
                    <ContactActions phone={client.phone} name={client.name} />
                  </div>
                </section>
              )}

              <dl className="grid grid-cols-2 gap-2">
                {config.useMileage && (
                  <>
                    <Stat label="Kilometraje" value={vehicle.mileage !== undefined ? `${vehicle.mileage.toLocaleString("en-US")} km` : "—"} />
                    <Stat label="Próximo servicio" tone={vehicle.nextMileage !== undefined ? "warning" : undefined} value={vehicle.nextMileage !== undefined ? `${vehicle.nextMileage.toLocaleString("en-US")} km` : "—"} />
                  </>
                )}
                {history === undefined ? (
                  <>
                    <Skeleton className="h-14 rounded-xl" />
                    <Skeleton className="h-14 rounded-xl" />
                  </>
                ) : (
                  <>
                    <Stat label={lastVisit ? `Visitas · última ${format(lastVisit, "d MMM yyyy", { locale: es })}` : "Visitas"} value={visits.length} />
                    {balanceDue > 0
                      ? <Stat label={`Por cobrar · de ${money.format(totalSpent)}`} tone="warning" value={money.format(balanceDue)} />
                      : <Stat label="Total facturado en órdenes" value={money.format(totalSpent)} />}
                  </>
                )}
              </dl>

              {(vehicle.notes || vehicle.pin) && (
                <dl className="space-y-2 rounded-xl border px-3 py-2 text-sm">
                  {vehicle.notes && (
                    <div>
                      <dt className="text-xs text-muted-foreground">Notas</dt>
                      <dd className="whitespace-pre-wrap break-words">{vehicle.notes}</dd>
                    </div>
                  )}
                  {vehicle.pin && (
                    <div>
                      <dt className="text-xs text-muted-foreground">PIN</dt>
                      <dd className="select-all font-mono">{vehicle.pin}</dd>
                    </div>
                  )}
                </dl>
              )}

              {history === undefined ? (
                <div className="space-y-2">
                  {[1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-20 w-full rounded-xl" />
                  ))}
                </div>
              ) : history.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 border border-dashed rounded-xl bg-muted/20 text-center">
                  <config.AssetIcon className="size-10 text-muted-foreground/30 mb-3" />
                  <p className="text-sm text-muted-foreground font-medium">Sin órdenes en Autobox</p>
                  <p className="text-xs text-muted-foreground mt-1">Las órdenes de trabajo aparecerán aquí</p>
                </div>
              ) : (
                <>
                  {[
                    { title: "En el taller ahora", list: activeOrders },
                    { title: `Historial · ${pastOrders.length}`, list: pastOrders },
                  ].map(({ title, list }) =>
                    list.length === 0 ? null : (
                      <section key={title.split(" ·")[0]} className="space-y-2">
                        <h3 className="text-sm font-semibold">{title}</h3>
                        <ul className="space-y-2">
                          {list.map((order) => (
                            <OrderRow key={order._id} order={order} onNavigate={handleNavigate} />
                          ))}
                        </ul>
                      </section>
                    ),
                  )}
                </>
              )}

              <LegacyOrdersSection vehicleId={vehicle._id} />
            </div>

            {actions && (
              <DrawerFooter className="shrink-0 flex-row items-center justify-between gap-2 border-t px-5 py-3">
                {isManager && (
                <Button type="button" variant="ghost" size="icon" aria-label={`Eliminar ${config.assetLabel.toLowerCase()}`} className="text-destructive-foreground" onClick={() => setConfirmDelete(true)}>
                  <TrashIcon className="size-4" />
                </Button>
                )}
                <div className="flex flex-wrap justify-end gap-2">
                  <VehiculoForm
                    vehicle={vehicle}
                    onOpenChange={setEditing}
                    trigger={
                      <Button type="button" variant="outline" className="gap-1.5">
                        <PencilIcon className="size-4" />
                        {vehicle.clientId ? "Editar" : "Asignar propietario"}
                      </Button>
                    }
                  />
                  {vehicle.clientId && (
                    <Button type="button" className="gap-1.5" onClick={() => setNewOrder(true)}>
                      <PlusIcon className="size-4" />
                      Nueva orden
                    </Button>
                  )}
                </div>
              </DrawerFooter>
            )}
          </>
        )}
        {actions && (
          <OrdenForm
            trigger={null}
            open={newOrder}
            onOpenChange={setNewOrder}
            prefill={vehicle?.clientId ? { clientId: vehicle.clientId, clientName: client?.name ?? "", vehicleId: vehicle._id, mileage: vehicle.mileage } : undefined}
          />
        )}
        <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
          <AlertDialogPopup>
            <AlertDialogHeader>
              <AlertDialogTitle>¿Eliminar {config.assetLabel.toLowerCase()}?</AlertDialogTitle>
              <AlertDialogDescription>Si tiene órdenes asociadas no se podrá eliminar.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogClose render={<Button variant="ghost" type="button">Cancelar</Button>} />
              <AlertDialogClose render={<Button variant="destructive" type="button">Sí, eliminar</Button>} onClick={handleDelete} />
            </AlertDialogFooter>
          </AlertDialogPopup>
        </AlertDialog>
      </DrawerPopup>
    </Drawer>
  );
}
