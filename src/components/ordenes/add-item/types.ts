import type { Id } from "@convex/_generated/dataModel";

export type OrderItem = {
  id: string;
  type: "part" | "labor" | "service";
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
  inventoryId?: Id<"inventory">;
  /** Solo ventas: «cero» = IVA 0 %. */
  vat?: "iva" | "cero";
  /** Lote elegido; sin valor sale del más antiguo. */
  lotId?: Id<"inventory_lots">;
};

export type InventoryItem = {
  _id: Id<"inventory">;
  name: string;
  sku: string;
  code: string;
  description?: string;
  brand?: string;
  partNumber?: string;
  altPartNumbers?: string;
  quantity: number;
  minQuantity?: number;
  costPrice?: number;
  salePrice: number;
  status: "Activo" | "Inactivo";
};

export type ServiceItem = {
  _id: Id<"services">;
  name: string;
  description?: string;
  billingType: "unit" | "hour";
  salePrice: number;
  costPrice: number;
  status: "Activo" | "Inactivo";
};

export type ProfitPlan = {
  id: string;
  name: string;
  percentage: number;
  rounding: "none" | "nearest" | "up" | "down";
};

/** Documento al que se añaden los ítems (orden de trabajo o venta). */
export type ItemsTarget = {
  entityId: Id<"work_orders"> | Id<"sales">;
  entityType: "order" | "sale";
  orgId: Id<"organizations">;
  items: OrderItem[];
  orderStatus?: string;
  /** IVA con el que se creó el documento. */
  taxRate?: number;
};

/** Borrador numérico: acepta "" mientras el usuario edita el campo. */
export type ItemDraft = {
  description: string;
  quantity: number | string;
  unitPrice: number | string;
};
