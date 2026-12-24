"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteButton } from "@/components/ui/confirm-delete-button";
import { Field, FieldLabel } from "@/components/ui/field";
import { NumberInput } from "@/components/ordenes/number-input";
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

/** Precio sin IVA. Si se escribe el precio final, un toque le quita el IVA; la orden lo vuelve a sumar. */
export function NetPriceField({ value, onChange, taxRate }: { value: number | string; onChange: (value: number | string) => void; taxRate: number }) {
  const [applied, setApplied] = useState<{ gross: number; net: number } | null>(null);
  // Recién desglosado: se ofrece deshacer en lugar de quitar el IVA otra vez
  const done = applied !== null && Number(value) === applied.net;

  const toggle = () => {
    if (done) {
      onChange(applied.gross);
      setApplied(null);
      return;
    }
    const gross = Number(value);
    const net = money.withoutTax(gross, taxRate);
    setApplied({ gross, net });
    onChange(net);
  };

  return (
    <Field>
      <FieldLabel>Precio (sin IVA)</FieldLabel>
      <NumberInput controls={false} min={0} step={0.01} value={value} onValueChange={onChange} />
      <Button type="button" variant="outline" size="xs" className="self-stretch" disabled={!(Number(value) > 0)} onClick={toggle}>
        {done ? `Deshacer (${money.format(applied.gross)})` : `Quitar IVA ${taxRate}%`}
      </Button>
    </Field>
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
          <ConfirmDeleteButton
            size="sm"
            label="Eliminar ítem"
            onConfirm={onRemove}
            armedChildren={<><Delete02Icon className="size-4" /> ¿Eliminar?</>}
          >
            <Delete02Icon className="size-4" /> Eliminar
          </ConfirmDeleteButton>
        )}
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>Cancelar</Button>
        <Button type="submit" size="sm" disabled={saving}>{saving ? "Guardando..." : "Guardar cambios"}</Button>
      </div>
    </div>
  );
}
