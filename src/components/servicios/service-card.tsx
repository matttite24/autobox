"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { Clock01Icon, Briefcase01Icon, Delete02Icon, MoreHorizontalIcon, Tag01Icon } from "hugeicons-react";
import { cn } from "@/lib/utils";
import * as money from "@convex/lib/money";
import type { ServiceDoc } from "./service-form";

/** Salud del margen sobre el costo: lo que el taller quiere saber de un vistazo al fijar precios. */
function marginTone(margin: number, pct: number | null) {
  if (margin < 0) return "bg-destructive/10 text-destructive-foreground";
  if (pct !== null && pct < 20) return "bg-warning/10 text-warning-foreground";
  if (pct !== null && pct >= 50) return "bg-success/10 text-success-foreground";
  return "text-muted-foreground";
}

/**
 * Tarjeta de servicio: el precio manda; el costo y el margen son datos de apoyo.
 * Color con significado: el ícono del servicio (identidad) y el margen (rojo si pierde, ámbar si es bajo, verde si es holgado).
 */
export function ServiceCard({
  service,
  onEdit,
  onDelete,
}: {
  service: ServiceDoc;
  onEdit: (service: ServiceDoc) => void;
  onDelete?: (service: ServiceDoc) => void;
}) {
  const margin = money.sub(service.salePrice, service.costPrice);
  const marginPct = service.costPrice > 0 ? Math.round((margin / service.costPrice) * 100) : null;
  const inactive = service.status === "Inactivo";

  return (
    <article className={cn("relative flex flex-col gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-foreground/20", inactive && "opacity-75")}>
      <header className="flex items-start gap-3">
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-full",
            inactive ? "bg-muted text-muted-foreground" : "bg-info/10 text-info-foreground",
          )}
          aria-hidden="true"
        >
          <Briefcase01Icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">
            {/* El botón se estira sobre la tarjeta: toda ella abre la edición y es operable con teclado */}
            <button
              type="button"
              onClick={() => onEdit(service)}
              aria-haspopup="dialog"
              className="max-w-full truncate rounded-sm text-left outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
            >
              {service.name}
            </button>
          </h3>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            {service.billingType === "unit" ? <Tag01Icon className="size-3.5" aria-hidden="true" /> : <Clock01Icon className="size-3.5" aria-hidden="true" />}
            {service.billingType === "unit" ? "Por unidad" : "Por hora"}
          </p>
        </div>
        <div className="relative z-10 -mr-1.5 -mt-1 flex shrink-0 items-center gap-1">
          {inactive && <Badge variant="secondary" size="sm">Inactivo</Badge>}
          <Menu>
            <MenuTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label={`Más acciones de ${service.name}`} className="text-muted-foreground" />}>
              <MoreHorizontalIcon className="size-4" />
            </MenuTrigger>
            <MenuPopup align="end" side="bottom">
              <MenuItem onClick={() => onEdit(service)}>Editar</MenuItem>
              {onDelete && (
                <MenuItem variant="destructive" onClick={() => onDelete(service)}>
                  <Delete02Icon /> Eliminar
                </MenuItem>
              )}
            </MenuPopup>
          </Menu>
        </div>
      </header>

      <p className="line-clamp-2 min-h-10 text-sm text-muted-foreground">{service.description || "Sin descripción"}</p>

      <div className="mt-auto flex items-end justify-between gap-3">
        <div>
          <p className="text-2xs text-muted-foreground">Precio de venta</p>
          <p className="text-xl font-semibold tabular-nums">{money.format(service.salePrice)}</p>
        </div>
        <div className="text-right text-xs tabular-nums text-muted-foreground">
          <p>Costo {money.format(service.costPrice)}</p>
          <p className={cn("mt-1 inline-block rounded-md px-1.5 py-0.5", marginTone(margin, marginPct))}>
            Margen {money.format(margin)}
            {marginPct !== null && ` (${marginPct}%)`}
          </p>
        </div>
      </div>
    </article>
  );
}
