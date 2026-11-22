"use client";

import { Button } from "@/components/ui/button";
import { lineTotal } from "@/components/ordenes/add-item/pricing";
import type { OrderItem } from "@/components/ordenes/add-item/types";
import { Delete02Icon } from "hugeicons-react";
import * as money from "@convex/lib/money";

/** El ítem tal como está guardado en la orden, con una línea de información pequeña debajo. */
export function ItemSummaryRow({ item, info }: { item: OrderItem; info?: string }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-3 rounded-lg border border-foreground/10 bg-foreground/10 px-3 py-2.5">
        <span className="w-8 shrink-0 text-right font-medium tabular-nums text-foreground/80">{item.quantity}</span>
        <span className="min-w-0 flex-1 truncate font-medium">{item.description}</span>
        <span className="shrink-0 tabular-nums text-foreground/80">{money.format(item.unitPrice)}</span>
        <span className="w-20 shrink-0 text-right font-semibold tabular-nums">{money.format(item.total)}</span>
      </div>
      {info && <p className="px-1 text-xs text-muted-foreground">{info}</p>}
    </div>
  );
}

/** Total de la línea a la izquierda; Eliminar, Cancelar y Guardar a la derecha. */
export function EditorFooter({
  quantity,
  unitPrice,
  saving,
  onClose,
  onRemove,
}: {
  quantity: number | string;
  unitPrice: number | string;
  saving: boolean;
  onClose: () => void;
  onRemove?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
      <div className="leading-tight">
        <span className="text-xs text-muted-foreground">Total de la línea</span>
        <p className="text-xl font-bold tabular-nums">{money.format(lineTotal(quantity, unitPrice))}</p>
      </div>
      <div className="flex items-center gap-2">
        {onRemove && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-destructive-foreground hover:bg-destructive/10 hover:text-destructive-foreground"
            onClick={onRemove}
          >
            <Delete02Icon className="size-4" /> Eliminar
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>Cancelar</Button>
        <Button type="submit" size="sm" disabled={saving}>{saving ? "Guardando..." : "Guardar cambios"}</Button>
      </div>
    </div>
  );
}
