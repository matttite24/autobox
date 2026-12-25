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
  DrawerPopup,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
  DrawerFooter,
} from "@/components/ui/drawer";
import {
  UserCircleIcon,
  Task01Icon,
  ArrowRight01Icon,
  ArrowDown01Icon,
  Copy01Icon,
  DashboardSpeed01Icon,
  Tick02Icon,
  ToolsIcon,
  Delete02Icon,
  PencilEdit01Icon,
  PlusSignIcon,
} from "hugeicons-react";
import { Button } from "@/components/ui/button";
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

/** Una visita del vehículo: fila plana (sin tarjeta dentro del panel) que se expande para ver sus ítems. */
function OrderRow({ order, onNavigate }: { order: HistoryOrder; onNavigate: (id: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const isCancelled = order.status === "Cancelada";
  const isCotizacion = order.kind === "cotizacion";
  const balance = money.sub(order.itemsTotal, order.paymentsTotal);

  return (
    <li className={cn(isCancelled && "opacity-60")}>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-start gap-3 px-1 py-3 text-left outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/40"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
            <span className="text-sm font-semibold">
              {isCotizacion ? docLabel("COT", order.number) : `#${order.number ?? "?"}`}
            </span>
            {isCotizacion ? <span className="text-xs text-muted-foreground">Cotización</span> : <StatusDot status={order.status} />}
            <span className="text-xs text-muted-foreground">{format(order.createdAt, "d MMM yyyy", { locale: es })}</span>
          </div>
          <p className="mt-0.5 line-clamp-1 text-sm text-muted-foreground">{order.symptoms || "Sin descripción"}</p>
          {(order.mileage !== undefined || order.workerName) && (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
              {order.mileage !== undefined && (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <DashboardSpeed01Icon className="size-3" aria-hidden="true" />
                  {order.mileage.toLocaleString()} km
                </span>
              )}
              {order.workerName && (
                <span className="inline-flex items-center gap-1">
                  <ToolsIcon className="size-3" aria-hidden="true" />
                  {order.workerName}
                </span>
              )}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-start gap-2">
          <div className="text-right">
            {order.itemsTotal > 0 && <p className="text-sm font-semibold tabular-nums">{money.format(order.itemsTotal)}</p>}
            {!isCotizacion && !isCancelled && order.itemsTotal > 0 && (
              <p className={cn("text-xs tabular-nums", balance > 0 ? "text-warning-foreground" : "text-success-foreground")}>
                {balance > 0 ? `Saldo ${money.format(balance)}` : "Pagado"}
              </p>
            )}
          </div>
          <ArrowDown01Icon className={cn("mt-0.5 size-4 text-muted-foreground transition-transform", expanded && "rotate-180")} aria-hidden="true" />
        </div>
      </button>

      {expanded && (
        <div className="space-y-2 pb-3 pl-1 pr-1">
          {(order.items ?? []).length > 0 ? (
            <ul className="space-y-1">
              {(order.items ?? []).map((item) => (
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
          ) : (
            <p className="text-xs italic text-muted-foreground">Sin ítems registrados</p>
          )}
          <Button size="sm" variant="ghost" className="gap-1.5 text-xs text-muted-foreground" onClick={() => onNavigate(order._id)}>
            Ver orden completa
            <ArrowRight01Icon className="size-3.5" />
          </Button>
        </div>
      )}
    </li>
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
  const activeOrders = visits.filter((o) => o.status !== "Completada");

  return (
    <Drawer position="right" open={open} onOpenChange={onOpenChange}>
      <DrawerPopup variant="straight" className={cn("w-full sm:max-w-xl", (editing || newOrder) && "pointer-events-none !opacity-0")}>
        {vehicle && (
          <>
            {/* Header */}
            <DrawerHeader className="shrink-0 pt-6 pb-4 px-5 text-left border-b">
              <div className="flex items-center gap-3">
                <div className="min-w-0">
                  <DrawerTitle className="text-xl leading-tight">
                    {vehicle.make} {vehicle.model} {vehicle.version}
                    {config.useYear && vehicle.year && <span className="text-muted-foreground font-normal"> · {vehicle.year}</span>}
                  </DrawerTitle>
                  <DrawerDescription className="flex items-center gap-2 mt-0.5 flex-wrap">
                    {config.useIdentifier && !vehicle.plate && <span className="text-xs text-warning-foreground">Sin {config.identifierLabel.toLowerCase()}</span>}
                    {config.useIdentifier && vehicle.plate && (
                      <button
                        type="button"
                        aria-label={`Copiar ${config.identifierLabel.toLowerCase()} ${vehicle.plate}`}
                        onClick={() => copyToClipboard(vehicle.plate, "plate")}
                        className="inline-flex items-center rounded-md bg-secondary px-2 py-0.5 font-mono text-sm tracking-widest outline-none transition-colors hover:bg-secondary/80 focus-visible:ring-2 focus-visible:ring-ring/50"
                      >
                        {vehicle.plate}
                        {copiedField === "plate" ? <Tick02Icon className="size-3 ml-1.5 text-success-foreground" /> : <Copy01Icon className="size-3 ml-1.5 opacity-50" />}
                      </button>
                    )}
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
              </div>
            </DrawerHeader>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-6">

              {/* Propietario */}
              {client && (
                <div className="flex items-center gap-3 p-3 bg-muted/30 rounded-xl border">
                  <div className="h-9 w-9 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                    <UserCircleIcon className="size-5 text-primary" />
                  </div>
                  <div>
                    <p className="font-medium text-sm">{client.name}</p>
                    {client.phone && <p className="text-xs text-muted-foreground">{client.phone}</p>}
                    {client.email && <p className="text-xs text-muted-foreground">{client.email}</p>}
                  </div>
                </div>
              )}

              {vehicle.pin && (
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">PIN</h3>
                  <p className="select-all font-mono text-sm">{vehicle.pin}</p>
                </div>
              )}

              {vehicle.notes && (
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">Notas</h3>
                  <p className="whitespace-pre-wrap text-sm">{vehicle.notes}</p>
                </div>
              )}

              {/* Título + Stats + KM */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-2">
                  <Task01Icon className="size-4" />
                  Historial del {config.assetLabel.toLowerCase()}
                </h3>

                {history !== undefined && (
                  <p className="text-sm text-muted-foreground">
                    <span className="font-semibold text-foreground tabular-nums">{visits.length}</span> {visits.length === 1 ? "visita" : "visitas"}
                    {activeOrders.length > 0 && (
                      <> · <span className="font-semibold text-foreground tabular-nums">{activeOrders.length}</span> en curso</>
                    )}
                    {" · "}
                    total <span className="font-semibold text-foreground tabular-nums">{money.format(totalSpent)}</span>
                  </p>
                )}
                {config.useMileage && vehicle.mileage !== undefined && (
                  <div className="flex items-center justify-between p-3 bg-muted/40 rounded-xl border">
                    <div className="flex items-center gap-2">
                      <DashboardSpeed01Icon className="size-4 text-muted-foreground" />
                      <div>
                        <p className="text-xs text-muted-foreground">Kilometraje actual</p>
                        <p className="text-sm font-semibold tabular-nums">{vehicle.mileage.toLocaleString()} km</p>
                      </div>
                    </div>
                    {vehicle.nextMileage !== undefined && (
                      <div className="text-right">
                        <p className="text-xs text-warning-foreground">Próximo servicio</p>
                        <p className="text-sm font-semibold tabular-nums text-warning-foreground">
                          {vehicle.nextMileage.toLocaleString()} km
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Órdenes */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                  Órdenes de trabajo
                </h3>

                {history === undefined ? (
                  <div className="space-y-2">
                    {[1, 2, 3].map((i) => (
                      <Skeleton key={i} className="h-16 w-full rounded-xl" />
                    ))}
                  </div>
                ) : history.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-10 border border-dashed rounded-xl bg-muted/20 text-center">
                    <config.AssetIcon className="size-10 text-muted-foreground/30 mb-3" />
                    <p className="text-sm text-muted-foreground font-medium">Sin órdenes en Autobox</p>
                    <p className="text-xs text-muted-foreground mt-1">Las órdenes de trabajo aparecerán aquí</p>
                  </div>
                ) : (
                  <ul className="divide-y divide-border/60">
                    {history.map((order) => (
                      <OrderRow key={order._id} order={order} onNavigate={handleNavigate} />
                    ))}
                  </ul>
                )}
              </div>

              <LegacyOrdersSection vehicleId={vehicle._id} />

            </div>

            {actions && (
              <DrawerFooter className="shrink-0 flex-row items-center justify-between gap-2 border-t px-5 py-3">
                {isManager && (
                <Button type="button" variant="ghost" size="icon" aria-label={`Eliminar ${config.assetLabel.toLowerCase()}`} className="text-destructive-foreground" onClick={() => setConfirmDelete(true)}>
                  <Delete02Icon className="size-4" />
                </Button>
                )}
                <div className="flex flex-wrap justify-end gap-2">
                  <VehiculoForm
                    vehicle={vehicle}
                    onOpenChange={setEditing}
                    trigger={
                      <Button type="button" variant="outline" className="gap-1.5">
                        <PencilEdit01Icon className="size-4" />
                        {vehicle.clientId ? "Editar" : "Asignar propietario"}
                      </Button>
                    }
                  />
                  {vehicle.clientId && (
                    <Button type="button" className="gap-1.5" onClick={() => setNewOrder(true)}>
                      <PlusSignIcon className="size-4" />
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
