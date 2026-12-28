"use client";

import { memo } from "react";
import type { Doc } from "@convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardDescription, CardFooter, CardHeader, CardPanel, CardTitle } from "@/components/ui/card";
import { ORDER_STATUS_ACCENT } from "@/components/ordenes/order-status-badge";
import { useAssetConfig } from "@/hooks/use-asset-config";
import { BALANCE_TONE_CLASS, getBalanceDisplay } from "@/lib/balance-display";
import { daysSince, deliveryUrgency, formatDelivery } from "@/lib/format-delivery";
import { listSymptoms } from "@convex/lib/symptoms";
import * as money from "@convex/lib/money";
import { AlertCircleIcon, CalendarIcon, CalendarXIcon, ClockIcon, UserIcon, UserSettingsIcon, CheckCircleIcon } from "@/components/icons";

export type OrderCardOrder = Doc<"work_orders"> & {
  clientName: string;
  clientPhone?: string;
  vehicleData?: Doc<"vehicles"> | null;
  assignedWorkerData?: { name: string; jobTitle?: string } | null;
  /** Productos de la orden (en Recepción) que no alcanzan con el stock actual. */
  shortages?: unknown[];
};

const COLOR_MAP: Record<string, string> = {
  Blanco: "#e5e7eb", // gris claro para que se vea en ambos temas
  Negro: "#1a1a1a",
  Gris: "#6b7280",
  Plata: "#c0c0c0",
  Rojo: "#dc2626",
  Azul: "#2563eb",
  Verde: "#16a34a",
  Amarillo: "#ca8a04",
  Naranja: "#ea580c",
  "Café": "#78350f",
  Beige: "#d4b483",
};

/** Icono oscuro o claro según la luminosidad del color de fondo, para que siempre se lea. */
function contrastColor(hex: string) {
  const value = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#1f2937" : "#ffffff";
}

/** Motivos de ingreso que aún faltan por atender (sin guiones iniciales). */
function pendingSymptoms(order: Doc<"work_orders">) {
  const active = listSymptoms(order).filter((symptom) => !symptom.voided);
  const pending = active.filter((symptom) => !symptom.checked);
  return {
    total: active.length,
    done: active.length - pending.length,
    text: pending.map((symptom) => symptom.text).join(", "),
  };
}

/**
 * Tarjeta del tablero. Todo el cuerpo es pulsable: el título es el botón real y se estira sobre la tarjeta
 * (`after:absolute after:inset-0`); lo demás es informativo.
 */
export const OrderCard = memo(function OrderCard({
  order,
  taxRate,
  onOpen,
}: {
  order: OrderCardOrder;
  taxRate: number;
  onOpen: (orderId: string) => void;
}) {
  const config = useAssetConfig();

  const { total } = money.withTax(money.sum((order.items ?? []).map((item) => item.total)), taxRate);
  const balance = money.sub(total, money.sum((order.payments ?? []).map((payment) => payment.amount)));
  const display = getBalanceDisplay(balance);

  const vehicleColor = config.useColor && order.vehicleData?.color ? COLOR_MAP[order.vehicleData.color] : undefined;
  // Antigüedad en el estado actual; las órdenes anteriores a este campo caen a su última modificación
  const ageDays = daysSince(order.statusChangedAt ?? (order.status === "Pendiente" ? order._creationTime : order.updatedAt));
  const symptoms = pendingSymptoms(order);
  const vehicleName = order.vehicleData ? `${order.vehicleData.make} ${order.vehicleData.model}` : order.vehicle;
  const delivery = order.estimatedDeliveryDate ? formatDelivery(order.estimatedDeliveryDate) : null;
  // Una entrega ya cumplida (Entregado) no corre prisa: solo se colorea mientras la orden sigue en el taller
  const stillInShop = order.status === "Pendiente" || order.status === "En Progreso" || order.status === "Listo";
  const urgency = order.estimatedDeliveryDate && stillInShop ? deliveryUrgency(order.estimatedDeliveryDate) : "later";
  const deliveryTone =
    urgency === "overdue" ? "text-destructive-foreground" : urgency === "today" ? "text-warning-foreground" : "text-muted-foreground";

  return (
    <Card className="group/order transition-shadow duration-150 hover:shadow-md has-[button[data-card-open]:focus-visible]:ring-1 has-[button[data-card-open]:focus-visible]:ring-ring/50">
      <CardHeader className="gap-2 px-4 pb-0 pt-4">
        <CardTitle className="flex min-w-0 items-center gap-2.5 text-sm">
          <span
            className="flex size-9 shrink-0 items-center justify-center rounded-full border border-foreground/10 bg-muted text-muted-foreground"
            style={vehicleColor ? { backgroundColor: vehicleColor, color: contrastColor(vehicleColor) } : undefined}
            title={config.useColor ? order.vehicleData?.color : undefined}
          >
            <config.AssetIcon className="size-5.5" />
          </span>
          {/* El nombre tiene la línea para él: la placa va debajo */}
          <span className="flex min-w-0 flex-col items-start gap-1">
            <button
              type="button"
              data-card-open
              onClick={() => onOpen(order._id)}
              className="line-clamp-2 cursor-pointer break-words text-left leading-tight outline-none after:absolute after:inset-0 after:rounded-[inherit]"
              aria-label={`Abrir orden #${order.number ?? ""}: ${vehicleName ?? ""}`}
            >
              {vehicleName}
            </button>
            {config.useIdentifier && order.vehicleData?.plate && (
              <Badge variant="outline" className="shrink-0 font-mono uppercase tracking-widest">
                {order.vehicleData.plate}
              </Badge>
            )}
          </span>
        </CardTitle>
        <CardAction>
          <Badge variant="secondary" className="font-semibold tabular-nums">
            #{order.number ?? "?"}
          </Badge>
        </CardAction>
        <CardDescription className="col-span-2 flex items-start gap-1.5 text-xs leading-relaxed">
          {symptoms.total > 0 && symptoms.done === symptoms.total ? (
            <CheckCircleIcon className="mt-0.5 size-3.5 shrink-0 text-success-foreground" />
          ) : (
            <AlertCircleIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="line-clamp-2">
            {symptoms.total > 0 && symptoms.done === symptoms.total ? "Todos los motivos completados" : symptoms.text || "—"}
          </span>
        </CardDescription>
      </CardHeader>

      {(order.assignedWorkerData || delivery || (order.shortages?.length ?? 0) > 0 || ageDays >= 1) && (
        // Orden de prioridad: lo que bloquea el trabajo, lo que corre prisa, y al final lo informativo
        <CardPanel className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-0 pt-2 text-xs text-muted-foreground">
          {(order.shortages?.length ?? 0) > 0 && (
            <Badge variant="warning" size="sm" title="Hay productos que no alcanzan con el stock actual">
              {order.shortages?.length === 1 ? "Falta 1 repuesto" : `Faltan ${order.shortages?.length} repuestos`}
            </Badge>
          )}
          {delivery && (
            <span
              className={`flex items-center gap-1 ${deliveryTone} ${urgency === "overdue" ? "font-medium" : ""}`}
              title={urgency === "overdue" ? "Entrega vencida" : urgency === "today" ? "Entrega hoy" : "Fecha de entrega"}
            >
              {urgency === "overdue" ? <CalendarXIcon className="size-3.5" /> : <CalendarIcon className="size-3.5" />}
              {urgency === "overdue" ? `Vencida · ${delivery}` : delivery}
            </span>
          )}
          {order.assignedWorkerData && (
            <span className="flex items-center gap-1">
              <UserSettingsIcon className="size-3.5" />
              {order.assignedWorkerData.name}
            </span>
          )}
          {ageDays >= 1 && stillInShop && (
            <span
              className={`ml-auto flex items-center gap-1 ${ageDays >= 7 ? "font-medium text-destructive-foreground" : ageDays >= 3 ? "text-warning-foreground" : ""}`}
              title={`Lleva ${ageDays} ${ageDays === 1 ? "día" : "días"} en este estado`}
            >
              <ClockIcon className="size-3.5" />
              {ageDays} d
            </span>
          )}
        </CardPanel>
      )}

      {/* Entregada y sin cerrar: se dice qué falta para que salga del tablero */}
      {order.status === "Entregado" && (
        <p className="mx-4 mt-3 rounded-lg border border-warning/32 bg-warning/8 px-2.5 py-1.5 text-xs">
          <span className="font-semibold text-warning-foreground">Falta cerrar.</span>{" "}
          {money.compare(balance, 0) > 0 ? `Cobra ${money.format(balance)} o ciérrala a crédito.` : "Ábrela y pulsa «Cerrar orden»."}
        </p>
      )}

      <CardFooter className="mt-3 items-center justify-between gap-2 border-t px-4 py-3">
        <div className="flex min-h-10 min-w-0 flex-col justify-center">
          <span className="flex items-center gap-1.5 text-sm">
            <UserIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate font-medium">{order.clientName}</span>
          </span>
          {order.clientPhone && <span className="truncate pl-5 text-xs text-muted-foreground">{order.clientPhone}</span>}
        </div>

        {total > 0 && (
          <div className="flex shrink-0 flex-col items-end gap-0.5 text-right">
            <span className={`text-sm font-bold leading-none tabular-nums ${BALANCE_TONE_CLASS[display.tone]}`}>
              {money.format(display.value)}
            </span>
            <span className="text-3xs font-semibold uppercase leading-none tracking-widest text-muted-foreground">
              {display.label}
            </span>
          </div>
        )}
      </CardFooter>
      {/* Color de la fase, suave, al pie de la tarjeta */}
      <span className={`pointer-events-none absolute inset-x-5 bottom-0 h-[3px] rounded-t-full opacity-40 transition-opacity duration-150 group-hover/order:opacity-100 group-has-[button[data-card-open]:focus-visible]/order:opacity-100 ${ORDER_STATUS_ACCENT[order.status]}`} aria-hidden="true" />
    </Card>
  );
});
