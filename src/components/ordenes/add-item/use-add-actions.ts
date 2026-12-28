"use client";

import { errorMessage, getAvailableStock, notifyError, notifySuccess, useItemPricing, useChangeItems } from "./use-items-target";
import type { InventoryItem, ItemsTarget, OrderItem, ServiceItem } from "./types";

/** Acciones de "un clic" para añadir productos y servicios; las comparten el diálogo y la barra de búsqueda. */
export function useAddActions(target: ItemsTarget) {
  const { items } = target;
  const changeItems = useChangeItems(target);
  const pricing = useItemPricing(target);

  const availableOf = (item: InventoryItem) =>
    getAvailableStock(items, pricing.stockMode, item._id, item.quantity);

  /** Añade 1 unidad; si el producto ya está en el documento, acumula la cantidad. */
  const addInventoryItem = async (item: InventoryItem) => {
    const available = availableOf(item);
    if (pricing.isStockRestricted && available <= 0) {
      return notifyError(`"${item.name}" no tiene stock disponible.`, "Sin stock");
    }
    const existing = items.find((i) => i.type === "part" && i.inventoryId === item._id);
    try {
      await changeItems({
        op: "add",
        merge: true,
        item: {
          id: crypto.randomUUID(),
          type: "part",
          description: item.description?.trim() || item.name,
          // Si queda menos de 1 (medio litro), se añade lo que hay
          quantity: Math.min(1, available),
          unitPrice: item.salePrice,
          total: item.salePrice,
          inventoryId: item._id,
        },
      });
      if (existing) notifySuccess("Producto acumulado", `${item.name} aumentó su cantidad en la orden.`);
      else notifySuccess("Producto agregado", `${item.name} se añadió a la orden.`);
    } catch (error) {
      notifyError(errorMessage(error, "No se pudo agregar el producto."));
    }
  };

  /** Añade 1 unidad; si el servicio ya está en el documento, acumula la cantidad. */
  const addService = async (service: ServiceItem) => {
    const existing = items.find((i) => i.type !== "part" && !i.inventoryId && i.description === service.name);
    if (existing) {
      await changeQuantity(existing, 1);
      return;
    }
    const orderItem: OrderItem = {
      id: crypto.randomUUID(),
      type: "service",
      description: service.name,
      quantity: 1,
      unitPrice: service.salePrice,
      total: service.salePrice,
    };
    try {
      await changeItems({ op: "add", item: orderItem, merge: true });
      notifySuccess("Servicio agregado", `${service.name} se añadió a la orden.`);
    } catch (error) {
      notifyError(errorMessage(error, "No se pudo agregar el servicio."));
    }
  };

  /** Suma o resta unidades de una línea existente; al llegar a 0 la elimina. */
  const changeQuantity = async (orderItem: OrderItem, delta: number, inventoryItem?: InventoryItem) => {
    if (delta > 0 && inventoryItem && pricing.isStockRestricted && availableOf(inventoryItem) <= 0) {
      return notifyError(`"${inventoryItem.name}" no tiene más stock disponible.`, "Sin stock");
    }
    try {
      await changeItems({ op: "increment", id: orderItem.id, delta });
    } catch (error) {
      notifyError(errorMessage(error, "No se pudo actualizar la cantidad."));
    }
  };

  return { changeItems, pricing, availableOf, addInventoryItem, addService, changeQuantity };
}
