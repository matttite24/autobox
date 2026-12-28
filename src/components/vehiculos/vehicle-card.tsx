"use client";

import type { FunctionReturnType } from "convex/server";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { TrashIcon, MoreHorizontalIcon, PencilIcon } from "@/components/icons";
import { useAssetConfig } from "@/hooks/use-asset-config";
import { ORDER_STATUS_ACCENT, ORDER_STATUS_LABELS } from "@/components/ordenes/order-status-badge";
import { daysSince, formatDelivery } from "@/lib/format-delivery";
import { cn } from "@/lib/utils";
import { VEHICLE_COLORS } from "@/lib/vehicle-colors";
import * as money from "@convex/lib/money";

/**
 * Criterio de color de esta tarjeta: el color significa algo y solo aparece donde hay una decisión que tomar.
 * - El color real del vehículo (su avatar) es identidad.
 * - El estado de la orden activa (info / éxito) tiñe su franja con un fondo suave.
 * - Ámbar y rojo se reservan para lo que pide atención: servicio próximo o vencido y saldo por cobrar.
 * Todo lo demás (propietario, kilometraje, visita, placa) queda neutro.
 */
const ACTIVE_TINT: Record<string, string> = {
  Pendiente: "bg-muted/60",
  "En Progreso": "bg-info/10",
  Listo: "bg-success/10",
  Entregado: "bg-primary/8",
};

export type VehicleSummary = FunctionReturnType<typeof api.vehicles.page>["rows"][number];

/** Kilómetros que faltan para el próximo servicio; negativo si ya se pasó. */
export function kmToService(vehicle: Pick<VehicleSummary, "mileage" | "nextMileage">) {
  if (vehicle.mileage === undefined || vehicle.nextMileage === undefined) return null;
  return vehicle.nextMileage - vehicle.mileage;
}

function lastVisitLabel(lastVisit: number | null) {
  if (lastVisit === null) return "Sin visitas";
  const days = daysSince(lastVisit);
  if (days < 1) return "Hoy";
  if (days < 30) return `Hace ${days} d`;
  const months = Math.floor(days / 30);
  return `Hace ${months} ${months === 1 ? "mes" : "meses"}`;
}

export function VehicleCard({
  vehicle,
  onOpen,
  onOpenOrder,
  onNewOrder,
  onEdit,
  onDelete,
}: {
  vehicle: VehicleSummary;
  onOpen: (vehicle: VehicleSummary) => void;
  onOpenOrder: (orderId: string) => void;
  onNewOrder: (vehicle: VehicleSummary) => void;
  onEdit: (vehicle: VehicleSummary) => void;
  onDelete?: (vehicle: VehicleSummary) => void;
}) {
  const config = useAssetConfig();
  const toService = kmToService(vehicle);
  const title = [vehicle.make, vehicle.model, vehicle.version].filter(Boolean).join(" ");
  const paint = VEHICLE_COLORS.find((c) => c.label === vehicle.color);

  return (
    <article className="relative flex flex-col gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-foreground/20">
      {/* Cabecera: el vehículo y su identificador (lo que se busca y se dice en el mostrador) */}
      <header className="flex items-start gap-3">
        <span
          className={cn("flex size-10 shrink-0 items-center justify-center rounded-full", paint ? "text-white" : "bg-muted text-muted-foreground", paint?.border && "border text-foreground/70")}
          style={paint ? { backgroundColor: paint.hex } : undefined}
          title={paint ? `Color ${paint.label}` : undefined}
        >
          <config.AssetIcon className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">
            {/* El botón se estira sobre la tarjeta: toda ella abre el detalle y es operable con teclado */}
            <button
              type="button"
              onClick={() => onOpen(vehicle)}
              aria-haspopup="dialog"
              className="max-w-full truncate rounded-sm text-left outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
            >
              {title}
              {config.useYear && vehicle.year ? <span className="font-normal text-muted-foreground"> · {vehicle.year}</span> : null}
            </button>
          </h3>
          {vehicle.clientId ? (
            <p className="mt-0.5 truncate text-sm text-muted-foreground">{vehicle.clientName}</p>
          ) : (
            <button type="button" onClick={() => onEdit(vehicle)} className="relative z-10 mt-0.5 block max-w-full truncate rounded-sm text-left text-sm text-warning-foreground underline underline-offset-2">
              Asignar propietario{vehicle.pendingOwner ? `: ${vehicle.pendingOwner}` : ""}
            </button>
          )}
        </div>
        {config.useIdentifier && (
          <span className="shrink-0 rounded-md border bg-muted px-2 py-1 font-mono text-sm font-semibold uppercase tracking-widest">
            {vehicle.plate || <span className="text-warning-foreground">Sin placa</span>}
          </span>
        )}
      </header>

      {/* Estado en el taller */}
      <div className={cn("flex min-h-9 items-center rounded-lg px-3 text-sm", vehicle.active ? (ACTIVE_TINT[vehicle.active.status] ?? "bg-muted/60") : "bg-muted/40")}>
        {vehicle.active ? (
          <button
            type="button"
            onClick={() => onOpenOrder(vehicle.active!._id)}
            className="relative z-10 flex w-full items-center gap-2 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <span className={cn("size-2 shrink-0 rounded-full", ORDER_STATUS_ACCENT[vehicle.active.status] ?? "bg-muted-foreground")} aria-hidden="true" />
            <span className="font-medium">{ORDER_STATUS_LABELS[vehicle.active.status] ?? vehicle.active.status}</span>
            <span className="text-muted-foreground">#{vehicle.active.number ?? "?"}</span>
            {vehicle.active.estimatedDeliveryDate && (
              <span className="ml-auto truncate text-xs text-muted-foreground">Entrega {formatDelivery(vehicle.active.estimatedDeliveryDate)}</span>
            )}
          </button>
        ) : (
          <span className="flex w-full items-center justify-between gap-2">
            <span className="text-muted-foreground">Sin orden activa</span>
            {vehicle.clientId && (
              <Button type="button" size="xs" variant="outline" className="relative z-10 bg-card" onClick={() => onNewOrder(vehicle)}>
                Nueva orden
              </Button>
            )}
          </span>
        )}
      </div>

      {/* Datos: etiqueta pequeña y valor, en dos columnas fijas (sin íconos: el orden los distingue) */}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        {config.useMileage && (
          <div>
            <dt className="text-2xs text-muted-foreground">Kilometraje</dt>
            <dd className="mt-0.5 tabular-nums">{vehicle.mileage !== undefined ? `${vehicle.mileage.toLocaleString("en-US")} km` : "—"}</dd>
          </div>
        )}
        {config.useMileage && (
          <div>
            <dt className="text-2xs text-muted-foreground">Próximo servicio</dt>
            <dd className="mt-0.5">
              <span
                className={cn(
                  "tabular-nums",
                  toService !== null && toService <= 0 && "rounded-md bg-destructive/10 px-1.5 py-0.5 font-medium text-destructive-foreground",
                  toService !== null && toService > 0 && toService <= 1000 && "rounded-md bg-warning/10 px-1.5 py-0.5 font-medium text-warning-foreground",
                  (toService === null || toService > 1000) && "text-muted-foreground",
                )}
              >
                {toService === null ? "—" : toService <= 0 ? `Vencido (${Math.abs(toService).toLocaleString("en-US")} km)` : `En ${toService.toLocaleString("en-US")} km`}
              </span>
            </dd>
          </div>
        )}
        <div>
          <dt className="text-2xs text-muted-foreground">Última visita</dt>
          <dd className="mt-0.5">{lastVisitLabel(vehicle.lastVisit)}</dd>
        </div>
        <div>
          <dt className="text-2xs text-muted-foreground">Por cobrar</dt>
          <dd className="mt-0.5">
            <span className={cn("tabular-nums", vehicle.balance > 0 ? "rounded-md bg-warning/10 px-1.5 py-0.5 font-medium text-warning-foreground" : "text-muted-foreground")}>
              {vehicle.balance > 0 ? money.format(vehicle.balance) : "—"}
            </span>
          </dd>
        </div>
      </dl>

      {/* Acciones */}
      <footer className="relative z-10 mt-auto flex items-center justify-between gap-2 border-t pt-3">
        <Button type="button" size="sm" variant="outline" onClick={() => onOpen(vehicle)}>
          Ver historial
        </Button>
        <Menu>
          <MenuTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label={`Más acciones de ${title}`} className="text-muted-foreground" />}>
            <MoreHorizontalIcon className="size-4" />
          </MenuTrigger>
          <MenuPopup align="end" side="top">
            <MenuItem onClick={() => onEdit(vehicle)}>
              <PencilIcon /> Editar
            </MenuItem>
            {onDelete && (
              <MenuItem variant="destructive" onClick={() => onDelete(vehicle)}>
                <TrashIcon /> Eliminar
              </MenuItem>
            )}
          </MenuPopup>
        </Menu>
      </footer>
    </article>
  );
}
