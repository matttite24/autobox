"use client";

import { useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { lotLabel } from "@/components/inventario/lot-label";
import { SelectField } from "@/components/ui/select-field";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NumberInput } from "@/components/ordenes/number-input";
import { calculatePriceFromPlan } from "@/components/ordenes/add-item/pricing";
import { errorMessage, notifyError, notifySuccess, useCommittedStock, useItemPricing, useSaveItems } from "@/components/ordenes/add-item/use-items-target";
import type { ItemsTarget, OrderItem } from "@/components/ordenes/add-item/types";
import { EditorFooter, ItemSummaryRow } from "./editor-parts";
import * as money from "@convex/lib/money";

interface InventoryItemEditorProps {
  target: ItemsTarget;
  item: OrderItem;
  onClose: () => void;
  onRemove?: (itemId: string) => void;
}

/** Editor en línea de un producto de inventario: cantidad, precio y plan de ganancia. */
export function InventoryItemEditor({ target, item, onClose, onRemove }: InventoryItemEditorProps) {
  const saveItems = useSaveItems(target);
  const pricing = useItemPricing(target);
  const inventoryDoc = useQuery(api.inventory.getById, item.inventoryId ? { id: item.inventoryId } : "skip");
  const committed = useCommittedStock(target, item.inventoryId ? [item.inventoryId] : []);
  const other = item.inventoryId ? committed.get(item.inventoryId) : undefined;

  const [quantity, setQuantity] = useState<number | string>(item.quantity);
  const [unitPrice, setUnitPrice] = useState<number | string>(item.unitPrice);
  const [saving, setSaving] = useState(false);
  const [lotId, setLotId] = useState<string>(item.lotId ?? "");
  const stock = useQuery(api.inventory.lots, item.inventoryId ? { id: item.inventoryId } : "skip");
  // Los agotados no se ofrecen, salvo el que esta línea ya usa
  const lots = (stock?.lots ?? []).filter((lot) => lot.remaining > 0 || lot._id === item.lotId);
  const chosenLot = lots.find((lot) => lot._id === lotId);

  // Stock máximo para esta línea según el estado de la orden
  const maxQuantity = !inventoryDoc || pricing.stockMode === "none"
    ? Infinity
    : pricing.stockMode === "live"
      ? // El inventario ya descontó lo de esta línea: puede crecer hasta lo guardado + lo que queda en almacén
        item.quantity + inventoryDoc.quantity
      : inventoryDoc.quantity -
        target.items
          .filter((i) => i.inventoryId === item.inventoryId && i.id !== item.id)
          .reduce((sum, i) => sum + i.quantity, 0);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(quantity) || 0;
    const price = Number(unitPrice);
    if (qty <= 0) return notifyError("La cantidad debe ser mayor a 0.");
    if (!Number.isFinite(price) || price < 0) return notifyError("El precio no puede ser negativo.");
    if (qty > maxQuantity) return notifyError(`Solo hay ${maxQuantity} unidad(es) disponibles.`, "Stock insuficiente");

    setSaving(true);
    try {
      await saveItems(
        target.items.map((i) =>
          i.id === item.id ? { ...item, quantity: qty, unitPrice: price, total: qty * price, lotId: (lotId || undefined) as Id<"inventory_lots"> | undefined } : i,
        ),
      );
      notifySuccess("Ítem actualizado", `"${item.description}" se guardó correctamente.`);
      onClose();
    } catch (error) {
      notifyError(errorMessage(error, "No se pudo actualizar el ítem."));
    } finally {
      setSaving(false);
    }
  };

  const disponible = Number.isFinite(maxQuantity) ? maxQuantity : null;
  const planOptions = inventoryDoc
    ? pricing.plans.map((plan) => ({
        plan,
        base: calculatePriceFromPlan(chosenLot?.unitCost ?? inventoryDoc.costPrice ?? 0, plan.percentage, plan.rounding),
      }))
    : [];
  const activePlan = planOptions.find((option) => Math.abs(Number(unitPrice) - option.base) < 0.005);

  const stockInfo = [
    inventoryDoc ? inventoryDoc.code || inventoryDoc.sku || "Sin código" : null,
    inventoryDoc ? `Stock actual ${inventoryDoc.quantity}` : null,
    disponible !== null ? `Máx. esta orden ${disponible}` : null,
    other ? `${other.quantity} pedidas en ${other.orders === 1 ? "otra orden" : `${other.orders} órdenes`} en Recepción` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <ItemSummaryRow item={item} info={stockInfo} />

      {/* Cantidad + plan + precio */}
      <div className="grid gap-3 sm:grid-cols-[8rem_1fr_9rem]">
        <Field>
          <FieldLabel>Cantidad</FieldLabel>
          <NumberInput
            autoFocus
            min={1}
            max={Number.isFinite(maxQuantity) ? maxQuantity : undefined}
            value={quantity}
            onValueChange={setQuantity}
          />
        </Field>

        <Field>
          <FieldLabel>Plan de ganancia (IVA {pricing.taxRate}%)</FieldLabel>
          <Select
            value={activePlan?.plan.id ?? null}
            onValueChange={(planId) => {
              const selected = planOptions.find((option) => option.plan.id === planId);
              if (selected) setUnitPrice(selected.base);
            }}
            items={planOptions.map(({ plan, base }) => ({
              value: plan.id,
              label: `${plan.name} · ${plan.percentage}% · ${money.format(money.withTax(base, pricing.taxRate).total)}`,
            }))}
            disabled={planOptions.length === 0}
          >
            <SelectTrigger>
              <SelectValue placeholder="Precio personalizado" />
            </SelectTrigger>
            <SelectContent>
              {planOptions.map(({ plan, base }) => (
                <SelectItem key={plan.id} value={plan.id}>
                  {plan.name} · {plan.percentage}% · {money.format(money.withTax(base, pricing.taxRate).total)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field>
          <FieldLabel>Precio (sin IVA)</FieldLabel>
          <NumberInput controls={false} min={0} step={0.01} value={unitPrice} onValueChange={setUnitPrice} />
        </Field>
      </div>

      {lots.length > 0 && (
        <Field>
          <FieldLabel>Lote</FieldLabel>
          <SelectField
            label="Lote"
            value={lotId}
            options={[{ value: "", label: "Automático (el más antiguo)" }, ...lots.map((lot) => ({ value: lot._id as string, label: lotLabel(lot) }))]}
            onChange={setLotId}
          />
        </Field>
      )}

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
