"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { calculatePriceFromPlan } from "@/components/ordenes/add-item/pricing";
import type { OrderItem, ProfitPlan } from "@/components/ordenes/add-item/types";
import { NumberInput } from "@/components/ordenes/number-input";
import { Input } from "@/components/ui/input";
import { InsetPanel } from "@/components/ordenes/inset-panel";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogClose,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@/components/ui/dialog";
import { toastManager } from "@/components/ui/toast";
import { Briefcase01Icon, Delete02Icon, PencilEdit01Icon, Settings01Icon } from "hugeicons-react";
import * as money from "@convex/lib/money";

export type { OrderItem };

interface OrderEditItemDrawerProps {
  entityId: Id<"work_orders"> | Id<"sales">;
  entityType?: "order" | "sale";
  orgId: Id<"organizations">;
  items: OrderItem[];
  item: OrderItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orderStatus?: string;
  onRemoveItem?: (itemId: string) => void;
}

export function OrderEditItemDrawer(props: OrderEditItemDrawerProps) {
  // Se remonta al abrir / cambiar de ítem para reiniciar el formulario sin efectos
  return <OrderEditItemForm key={props.open ? (props.item?.id ?? "none") : "closed"} {...props} />;
}

function OrderEditItemForm({
  entityId,
  entityType = "order",
  orgId,
  items,
  item,
  open,
  onOpenChange,
  orderStatus,
  onRemoveItem,
}: OrderEditItemDrawerProps) {
  const updateOrderItems = useMutation(api.work_orders.updateItems);
  const updateSaleItems = useMutation(api.sales.updateItems);

  const settings = useQuery(api.organizations.settings, orgId ? { orgId } : "skip");
  const plans = (settings?.profitPlans || []) as ProfitPlan[];
  const taxRate = settings?.taxRate ?? 15;
  const isStockRestricted = entityType === "order" && orderStatus === "Pendiente" && !settings?.allowNegativeStock;

  // Consultar producto de inventario si el ítem está enlazado a uno
  const inventoryDoc = useQuery(
    api.inventory.getById,
    item?.inventoryId ? { id: item.inventoryId } : "skip"
  );

  const [description, setDescription] = useState(item?.description ?? "");
  const [quantity, setQuantity] = useState<number | string>(item?.quantity ?? 1);
  const [unitPrice, setUnitPrice] = useState<number | string>(item?.unitPrice ?? 0);
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [saving, setSaving] = useState(false);

  if (!item) return null;

  const isInventory = !!item.inventoryId;
  const isService = item.type === "service" || item.type === "labor";

  // Stock disponible (considerando el stock actual del inventario + lo que ya tiene asignado este item en la orden)
  const availableStock = inventoryDoc
    ? isStockRestricted
      ? inventoryDoc.quantity -
        items
          .filter((i) => i.inventoryId === item.inventoryId && i.id !== item.id)
          .reduce((sum, i) => sum + i.quantity, 0)
      : Infinity
    : Infinity;

  const totalCalculated = (Number(quantity) || 0) * (Number(unitPrice) || 0);

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!description.trim()) {
      return toastManager.add({ type: "error", title: "Error", description: "La descripción es requerida." });
    }

    const qty = Number(quantity) || 1;
    const price = Number(unitPrice) || 0;

    if (qty <= 0) {
      return toastManager.add({ type: "error", title: "Error", description: "La cantidad debe ser mayor a 0." });
    }
    if (price < 0) {
      return toastManager.add({ type: "error", title: "Error", description: "El precio no puede ser negativo." });
    }

    if (isInventory && isStockRestricted && qty > availableStock) {
      return toastManager.add({
        type: "error",
        title: "Stock insuficiente",
        description: `Solo hay ${availableStock} unidad(es) disponibles.`,
      });
    }

    setSaving(true);
    const updatedItem: OrderItem = {
      ...item,
      description: description.trim(),
      quantity: qty,
      unitPrice: price,
      total: qty * price,
      inventoryId: item.inventoryId,
    };

    const nextItems = items.map((i) => (i.id === item.id ? updatedItem : i));

    try {
      if (entityType === "sale") {
        await updateSaleItems({ id: entityId as Id<"sales">, items: nextItems });
      } else {
        await updateOrderItems({ id: entityId as Id<"work_orders">, items: nextItems });
      }

      toastManager.add({
        type: "success",
        title: "Ítem actualizado",
        description: `"${updatedItem.description}" se guardó correctamente.`,
      });
      onOpenChange(false);
    } catch {
      toastManager.add({ type: "error", title: "Error", description: "No se pudo actualizar el ítem." });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => {
    if (onRemoveItem) {
      onRemoveItem(item.id);
      onOpenChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-md">
        <DialogHeader className="border-b pb-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                {isInventory ? (
                  <Settings01Icon className="h-4 w-4" />
                ) : isService ? (
                  <Briefcase01Icon className="h-4 w-4" />
                ) : (
                  <PencilEdit01Icon className="h-4 w-4" />
                )}
              </div>
              <div>
                <DialogTitle className="text-base font-semibold">Editar Ítem</DialogTitle>
                <p className="text-xs text-muted-foreground">
                  {isInventory
                    ? "Producto de inventario vinculado"
                    : isService
                    ? "Servicio / Mano de obra"
                    : "Ítem personalizado manual"}
                </p>
              </div>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0">
          <DialogPanel className="space-y-5 p-4 overflow-y-auto">

            {/* Ficha informativa si es inventario */}
            {isInventory && inventoryDoc && (
              <InsetPanel className="p-3 space-y-1.5">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-muted-foreground">Código / SKU:</span>
                  <span className="font-mono font-medium">{inventoryDoc.code || inventoryDoc.sku || "N/A"}</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-muted-foreground">Stock actual en inventario:</span>
                  <span className="font-semibold text-foreground">
                    {inventoryDoc.quantity} uds
                    {isStockRestricted && (
                      <span className="text-muted-foreground font-normal ml-1">
                        (máx {availableStock} para esta orden)
                      </span>
                    )}
                  </span>
                </div>
              </InsetPanel>
            )}

            {/* Campo Descripción */}
            <div className="space-y-1.5">
              <Label htmlFor="edit-desc">
                {isInventory ? "Nombre en orden" : "Descripción del trabajo / repuesto"}
              </Label>
              <Input
                id="edit-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Descripción"
                disabled={isInventory} // Si es inventario el nombre viene del catálogo para proteger trazabilidad
              />
              {isInventory && (
                <p className="text-2xs text-muted-foreground">
                  El nombre está sincronizado con el inventario.
                </p>
              )}
            </div>

            {/* Cantidad y Precio */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="edit-qty">
                  {isService ? "Horas / Cantidad" : "Cantidad"}
                </Label>
                <NumberInput id="edit-qty" min={isService ? 0.25 : 1} step={isService ? 0.25 : 1} max={isInventory && isStockRestricted ? availableStock : undefined} value={quantity} onValueChange={setQuantity} />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-price">Precio Unitario ($)</Label>
                <NumberInput
                  id="edit-price"
                  min={0}
                  step={0.01}
                  value={unitPrice}
                  onValueChange={(v) => {
                    setUnitPrice(v);
                    setSelectedPlanId("");
                  }}
                />
              </div>
            </div>

            {/* Planes de ganancia (si es producto de inventario) */}
            {isInventory && inventoryDoc && plans.length > 0 && (
              <div className="space-y-2 border-t pt-3">
                <div className="flex justify-between items-center text-xs">
                  <Label className="text-xs font-semibold">Aplicar plan de ganancia</Label>
                  <span className="text-muted-foreground">IVA {taxRate}%</span>
                </div>
                <div className="grid gap-2">
                  {plans.map((plan) => {
                    const basePrice = calculatePriceFromPlan(
                      inventoryDoc.costPrice ?? 0,
                      plan.percentage,
                      plan.rounding
                    );
                    const totalPrice = money.withTax(basePrice, taxRate).total;
                    const active = plan.id === selectedPlanId;
                    return (
                      <Button variant="outline"
                        key={plan.id}
                        type="button"
                        onClick={() => {
                          setSelectedPlanId(plan.id);
                          setUnitPrice(basePrice);
                        }}
                        className={`h-auto justify-between rounded-lg px-3 py-2 text-left text-xs font-normal ${
                          active ? "border-primary bg-primary/5" : ""
                        }`}
                      >
                        <div>
                          <p className="font-medium text-foreground">{plan.name}</p>
                          <p className="text-2xs text-muted-foreground">{plan.percentage}% margen</p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold text-foreground">{money.format(totalPrice)}</p>
                          <p className="text-3xs text-muted-foreground">Base {money.format(basePrice)}</p>
                        </div>
                      </Button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Resumen total */}
            <div className="rounded-xl bg-muted/40 p-4 border flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground font-medium">Subtotal de esta línea</p>
                <p className="text-xs text-muted-foreground">
                  {quantity || 0} × {money.format(Number(unitPrice || 0))}
                </p>
              </div>
              <p className="text-2xl font-bold tracking-tight">{money.format(totalCalculated)}</p>
            </div>
          </DialogPanel>

          <DialogFooter className="border-t p-4 flex flex-row items-center justify-between gap-2">
            {onRemoveItem && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-destructive-foreground hover:bg-destructive/10 hover:text-destructive-foreground gap-1 px-2.5"
                onClick={handleDelete}
              >
                <Delete02Icon className="h-4 w-4" />
                Eliminar
              </Button>
            )}

            <div className="flex items-center gap-2 ml-auto">
              <DialogClose render={<Button type="button" variant="ghost" size="sm" />}>
                Cancelar
              </DialogClose>
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Guardando..." : "Guardar cambios"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
