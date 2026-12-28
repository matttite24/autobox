"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { NumberInput } from "@/components/ordenes/number-input";
import { lineTotal } from "./pricing";
import { errorMessage, notifyError, notifySuccess, useChangeItems } from "./use-items-target";
import type { ItemDraft, ItemsTarget, OrderItem } from "./types";
import * as money from "@convex/lib/money";

/** Ítem libre: descripción, cantidad y precio escritos a mano. */
export function ManualItemForm({
  target,
  onDone,
  initialDescription = "",
}: {
  target: ItemsTarget;
  onDone: () => void;
  initialDescription?: string;
}) {
  const changeItems = useChangeItems(target);
  const [draft, setDraft] = useState<ItemDraft>({ description: initialDescription, quantity: 1, unitPrice: 0 });
  // Un ítem manual es un repuesto o un servicio / mano de obra; de eso depende en qué subtotal cae
  const [kind, setKind] = useState<"part" | "service">("part");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.description.trim()) return notifyError("La descripción es requerida.");
    const quantity = Number(draft.quantity) || 0;
    const unitPrice = Number(draft.unitPrice) || 0;
    if (quantity <= 0) return notifyError("La cantidad debe ser mayor a 0.");
    if (unitPrice <= 0) return notifyError("El precio debe ser mayor a 0.");

    const item: OrderItem = {
      id: crypto.randomUUID(),
      type: kind,
      description: draft.description,
      quantity,
      unitPrice,
      total: quantity * unitPrice,
    };
    try {
      await changeItems({ op: "add", item });
      notifySuccess("Item añadido", "El registro se guardó correctamente.");
      onDone();
    } catch (error) {
      notifyError(errorMessage(error, "No se pudo guardar el item."));
    }
  };

  return (
    <form onSubmit={handleSubmit} className="grid gap-3">
      <div className="space-y-1.5">
        <Label className="text-xs">Tipo de ítem</Label>
        <ToggleGroup
          variant="outline"
          value={[kind]}
          onValueChange={(value) => {
            const next = value[0];
            if (next === "part" || next === "service") setKind(next);
          }}
        >
          <ToggleGroupItem value="part" aria-label="Repuesto">Repuesto</ToggleGroupItem>
          <ToggleGroupItem value="service" aria-label="Servicio o mano de obra">Servicio / mano de obra</ToggleGroupItem>
        </ToggleGroup>
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_8rem_9rem]">
        <div className="space-y-1.5">
          <Label htmlFor="manualDesc" className="text-xs">Descripción</Label>
          <Input
            id="manualDesc"
            autoFocus
            placeholder={kind === "part" ? "Ej. Filtro de aceite" : "Ej. Limpieza de inyectores"}
            value={draft.description}
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Cantidad</Label>
          <NumberInput min={0} step="any" value={draft.quantity} onValueChange={(v) => setDraft({ ...draft, quantity: v })} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Precio unitario ($)</Label>
          <NumberInput min={0} step={0.01} value={draft.unitPrice} onValueChange={(v) => setDraft({ ...draft, unitPrice: v })} />
        </div>
      </div>

      <div className="flex items-center justify-end gap-4">
        <span className="text-sm text-muted-foreground">
          Total línea <span className="ml-1 text-base font-bold text-foreground tabular-nums">{money.format(lineTotal(draft.quantity, draft.unitPrice))}</span>
        </span>
        <Button type="submit" size="sm">Guardar ítem</Button>
      </div>
    </form>
  );
}
