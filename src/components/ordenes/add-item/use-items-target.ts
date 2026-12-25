"use client";

import { docTaxRate } from "@convex/lib/taxes";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { ConvexError } from "convex/values";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { toastManager } from "@/components/ui/toast";
import { calculatePriceFromPlan } from "./pricing";
import type { InventoryItem, ItemsTarget, OrderItem, ProfitPlan } from "./types";

/** Un cambio sobre un ítem; el servidor lo aplica a la lista tal como esté en ese momento. */
export type ItemChange =
  | { op: "add"; item: OrderItem; merge?: boolean }
  | { op: "update"; id: string; description?: string; quantity?: number; unitPrice?: number; vat?: "iva" | "cero"; lotId?: Id<"inventory_lots"> | null }
  | { op: "increment"; id: string; delta: number }
  | { op: "remove"; id: string };

/** Guarda un cambio de ítem en el documento destino (orden o venta). */
export function useChangeItems({ entityId, entityType }: Pick<ItemsTarget, "entityId" | "entityType">) {
  const changeOrderItems = useMutation(api.work_orders.changeItems);
  const changeSaleItems = useMutation(api.sales.changeItems);

  return async (change: ItemChange) => {
    let payload = change;
    if (change.op === "add") {
      // El total lo calcula el servidor
      const { total: _total, ...item } = change.item;
      payload = { ...change, item: item as OrderItem };
    }
    if (entityType === "sale") {
      await changeSaleItems({ id: entityId as Id<"sales">, change: payload });
    } else {
      await changeOrderItems({ id: entityId as Id<"work_orders">, change: payload });
    }
  };
}

/** Planes de ganancia, IVA y regla de stock de la organización. */
export function useItemPricing(target: Pick<ItemsTarget, "orgId" | "entityType" | "orderStatus" | "taxRate">) {
  const settings = useQuery(api.organizations.settings, target.orgId ? { orgId: target.orgId } : "skip");
  const plans = (settings?.profitPlans || []) as ProfitPlan[];
  const defaultPlanId = settings?.defaultProfitPlanId || plans[0]?.id || "";
  const defaultPlan = plans.find((p) => p.id === defaultPlanId) || plans[0] || null;
  const stockMode = getStockMode(target.entityType, target.orderStatus, settings?.allowNegativeStock);

  return {
    plans,
    taxRate: docTaxRate(target, settings),
    defaultPlanId,
    defaultPlan,
    stockMode,
    isStockRestricted: stockMode !== "none",
    priceFor: (item: InventoryItem, plan: ProfitPlan | null = defaultPlan) =>
      plan ? calculatePriceFromPlan(item.costPrice ?? 0, plan.percentage, plan.rounding) : item.salePrice,
  };
}

/**
 * Cómo se controla el stock al añadir ítems:
 * - "none": sin restricción (ventas o stock negativo permitido).
 * - "reserve": orden Pendiente; el inventario aún no se descuenta, así que lo ya añadido a la orden cuenta como reservado.
 * - "live": orden en reparación o posterior; el inventario ya fue descontado y solo importa lo que queda en almacén.
 * Debe coincidir con `checkStock` del servidor (work_orders.ts).
 */
export type StockMode = "none" | "reserve" | "live";

const ACTIVE_ORDER_STATUSES = new Set(["En Progreso", "Listo", "Entregado", "Completada"]);

export function getStockMode(
  entityType: "order" | "sale",
  orderStatus: string | undefined,
  allowNegativeStock: boolean | undefined,
): StockMode {
  if (entityType !== "order" || allowNegativeStock) return "none";
  if (orderStatus === "Pendiente") return "reserve";
  return orderStatus && ACTIVE_ORDER_STATUSES.has(orderStatus) ? "live" : "none";
}

/** Unidades aún disponibles de un producto para añadir al documento. */
export function getAvailableStock(
  items: OrderItem[],
  mode: StockMode,
  inventoryId: Id<"inventory">,
  inventoryQty: number,
) {
  if (mode === "none") return Infinity;
  if (mode === "live") return inventoryQty;
  const inDocument = items.filter((i) => i.inventoryId === inventoryId).reduce((sum, i) => sum + i.quantity, 0);
  return inventoryQty - inDocument;
}

/** Mensaje legible de un error del servidor (los ConvexError traen el motivo, p. ej. "Stock insuficiente…"). */
export function errorMessage(error: unknown, fallback: string) {
  return error instanceof ConvexError && typeof error.data === "string" ? error.data : fallback;
}

export const notifyError = (description: string, title = "Error") =>
  toastManager.add({ type: "error", title, description });
export const notifySuccess = (title: string, description?: string) =>
  toastManager.add({ type: "success", title, description });

/** Cantidad de cada producto comprometida en OTRAS órdenes en Recepción (informativo). */
export function useCommittedStock(
  target: Pick<ItemsTarget, "orgId" | "entityId" | "entityType">,
  inventoryIds: Id<"inventory">[],
) {
  const rows = useQuery(
    api.inventory.committedInPendingOrders,
    target.entityType === "order" && inventoryIds.length > 0
      ? { orgId: target.orgId, inventoryIds, excludeOrderId: target.entityId as Id<"work_orders"> }
      : "skip",
  );
  return new Map((rows ?? []).map((row) => [row.inventoryId, row] as const));
}
