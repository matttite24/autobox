"use client";

import { useState } from "react";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ordenes/number-input";
import { errorMessage, notifyError, notifySuccess, useSaveItems } from "@/components/ordenes/add-item/use-items-target";
import type { ItemsTarget, OrderItem } from "@/components/ordenes/add-item/types";
import { EditorFooter, ItemSummaryRow } from "./editor-parts";

interface CustomItemEditorProps {
  target: ItemsTarget;
  item: OrderItem;
  onClose: () => void;
  onRemove?: (itemId: string) => void;
}

/** Editor en línea de un ítem sin inventario: servicio / mano de obra o ítem manual. */
export function CustomItemEditor({ target, item, onClose, onRemove }: CustomItemEditorProps) {
  const isService = item.type === "service" || item.type === "labor";
  const noun = isService ? "Servicio" : "Ítem";
  const saveItems = useSaveItems(target);

  const [description, setDescription] = useState(item.description);
  const [quantity, setQuantity] = useState<number | string>(item.quantity);
  const [unitPrice, setUnitPrice] = useState<number | string>(item.unitPrice);
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = description.trim();
    const qty = Number(quantity) || 0;
    const price = Number(unitPrice);
    if (!text) return notifyError("La descripción es requerida.");
    if (qty <= 0) return notifyError("La cantidad debe ser mayor a 0.");
    if (!Number.isFinite(price) || price < 0) return notifyError("El precio no puede ser negativo.");

    setSaving(true);
    try {
      await saveItems(
        target.items.map((i) =>
          i.id === item.id ? { ...item, description: text, quantity: qty, unitPrice: price, total: qty * price } : i,
        ),
      );
      notifySuccess(`${noun} actualizado`, `"${text}" se guardó correctamente.`);
      onClose();
    } catch (error) {
      notifyError(errorMessage(error, `No se pudo actualizar el ${noun.toLowerCase()}.`));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <ItemSummaryRow item={item} info={isService ? "Servicio / Mano de obra" : "Ítem manual"} />

      <div className="grid gap-3 sm:grid-cols-[8rem_1fr_9rem]">
        <Field>
          <FieldLabel>{isService ? "Cantidad / Horas" : "Cantidad"}</FieldLabel>
          <NumberInput autoFocus min={isService ? 0.25 : 1} step={isService ? 0.25 : 1} value={quantity} onValueChange={setQuantity} />
        </Field>
        <Field>
          <FieldLabel>{isService ? "Descripción / Detalle" : "Descripción"}</FieldLabel>
          <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder={isService ? "Nombre o detalle del trabajo" : "Descripción del ítem"} />
        </Field>
        <Field>
          <FieldLabel>Precio (sin IVA)</FieldLabel>
          <NumberInput controls={false} min={0} step={0.01} value={unitPrice} onValueChange={setUnitPrice} />
        </Field>
      </div>

      <EditorFooter
        quantity={quantity}
        unitPrice={unitPrice}
        saving={saving}
        onClose={onClose}
        onRemove={
          onRemove
            ? () => {
                onRemove(item.id);
                onClose();
              }
            : undefined
        }
      />
    </form>
  );
}
