"use client";

import { errorMessage, getAvailableStock, notifyError, notifySuccess, useItemPricing, useSaveItems } from "./use-items-target";
import type { InventoryItem, ItemsTarget, OrderItem, ServiceItem } from "./types";

/** Acciones de "un clic" para añadir productos y servicios; las comparten el diálogo y la barra de búsqueda. */
export function useAddActions(target: ItemsTarget) {
  const { items } = target;
  const saveItems = useSaveItems(target);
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
      if (existing) {
        const quantity = existing.quantity + 1;
        await saveItems(
          items.map((i) => (i.id === existing.id ? { ...existing, quantity, total: quantity * existing.unitPrice } : i)),
        );
        notifySuccess("Producto acumulado", `${item.name} aumentó su cantidad en la orden.`);
      } else {
        const orderItem: OrderItem = {
          id: crypto.randomUUID(),
          type: "part",
          description: item.description?.trim() || item.name,
          quantity: 1,
          unitPrice: item.salePrice,
          total: item.salePrice,
          inventoryId: item._id,
        };
        await saveItems([...items, orderItem]);
        notifySuccess("Producto agregado", `${item.name} se añadió a la orden.`);
      }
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
      await saveItems([...items, orderItem]);
      notifySuccess("Servicio agregado", `${service.name} se añadió a la orden.`);
    } catch (error) {
      notifyError(errorMessage(error, "No se pudo agregar el servicio."));
    }
  };

  /** Suma o resta unidades de una línea existente; al llegar a 0 la elimina. */
  const changeQuantity = async (orderItem: OrderItem, delta: number, inventoryItem?: InventoryItem) => {
    const quantity = orderItem.quantity + delta;
    if (delta > 0 && inventoryItem && pricing.isStockRestricted && availableOf(inventoryItem) <= 0) {
      return notifyError(`"${inventoryItem.name}" no tiene más stock disponible.`, "Sin stock");
    }
    try {
      await saveItems(
        quantity <= 0
          ? items.filter((i) => i.id !== orderItem.id)
          : items.map((i) => (i.id === orderItem.id ? { ...orderItem, quantity, total: quantity * orderItem.unitPrice } : i)),
      );
    } catch (error) {
      notifyError(errorMessage(error, "No se pudo actualizar la cantidad."));
    }
  };

  return { saveItems, pricing, availableOf, addInventoryItem, addService, changeQuantity };
}
