"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex-helpers/react/cache";
import { usePeople } from "@/hooks/use-people";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Drawer,
  DrawerClose,
  DrawerFooter,
  DrawerHeader,
  DrawerPanel,
  DrawerPopup,
  DrawerTitle,
} from "@/components/ui/drawer";
import { PrintTemplateButton } from "@/components/documentos/print-template-button";
import { useOrg } from "@/components/providers/org-provider";
import { CloseIcon, PencilIcon, SlidersIcon } from "@/components/icons";
import { stockLevel } from "@convex/lib/stockLevel";
import { cn } from "@/lib/utils";
import * as money from "@convex/lib/money";
import { lotLabel } from "@/components/inventario/lot-label";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import type { InventoryDoc } from "./inventory-form";

const SOURCE_LABELS: Record<string, string> = {
  alta: "Alta del producto",
  importacion: "Importación",
  orden: "Orden de trabajo",
  venta: "Venta",
  compra: "Compra",
  ajuste: "Ajuste de inventario",
};

/** «ORD-0012» (como se guardó) se muestra como el resto de la app: «Orden #12». */
function movementLabel(m: { source: string; sourceLabel?: string }) {
  const order = m.sourceLabel?.match(/^ORD-0*(\d+)$/);
  return order ? `Orden #${order[1]}` : (m.sourceLabel ?? SOURCE_LABELS[m.source]);
}

function sourceHref(m: { source: string; sourceId?: string }) {
  const id = encodeURIComponent(m.sourceId ?? "");
  if (m.source === "orden") return `/ordenes?orderId=${id}`;
  if (m.source === "venta") return `/ventas?saleId=${id}`;
  if (m.source === "compra") return `/compras/${id}`;
  return "/inventario/ajustes";
}

/**
 * Ficha de un producto: lo que se consulta de un vistazo (stock, precio, margen, quién lo surte, dónde está) y las
 * acciones que siguen (editar, ajustar el stock, imprimir la etiqueta). El formulario queda solo para crear y editar.
 */
export function InventoryDetails({
  item,
  open,
  onOpenChange,
  onEdit,
  onAdjust,
}: {
  item: InventoryDoc | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Sin `onEdit` ni `onAdjust` la ficha es de solo lectura. */
  onEdit?: (item: InventoryDoc) => void;
  /** Sin esto no se ofrece ajustar el stock (p. ej. al consultar desde una compra). */
  onAdjust?: (item: InventoryDoc) => void;
}) {
  const { orgId } = useOrg();
  const categories = useQuery(api.categories.list, open && orgId ? { orgId } : "skip");
  const suppliers = usePeople(open && orgId, { role: "Proveedor" });
  const stock = useQuery(api.inventory.lots, open && item ? { id: item._id } : "skip");
  // Otras órdenes en Recepción ya cuentan con este producto aunque todavía no se descuente
  const committed = useQuery(
    api.inventory.committedInPendingOrders,
    open && orgId && item ? { orgId, inventoryIds: [item._id] } : "skip",
  );

  // Cuántos movimientos se piden; al cambiar de producto vuelve a los últimos 10
  const [more, setMore] = useState<string | null>(null);
  const limit = item && more === item._id ? 100 : 10;
  const movements = useQuery(api.inventory.movements, open && item ? { inventoryId: item._id, limit } : "skip");

  if (!item) {
    return (
      <Drawer position="right" open={open} onOpenChange={onOpenChange}>
        <DrawerPopup variant="straight" className="w-full sm:max-w-md" />
      </Drawer>
    );
  }

  const level = stockLevel(item);
  const cost = item.costPrice ?? 0;
  const margin = money.sub(item.salePrice, cost);
  const marginPct = cost > 0 ? Math.round((margin / cost) * 100) : null;
  const category = categories?.find((c) => c._id === item.categoryId)?.name;
  const supplierNames = (item.supplierIds ?? []).map((id) => suppliers?.find((s) => s._id === id)?.name ?? "Proveedor eliminado");
  const pending = committed?.[0];

  const facts = [
    { label: "Categoría", value: category ?? "Sin categoría" },
    { label: "Marca", value: item.brand || "—" },
    { label: "Unidad de medida", value: item.unit || "—" },
    { label: "Código", value: item.sku || item.code },
    { label: "N° de parte", value: item.partNumber || "—" },
    { label: "N° alternos", value: item.altPartNumbers || "—" },
    { label: "Ubicación", value: item.location || "—" },
    { label: "Proveedores", value: supplierNames.length ? supplierNames.join(", ") : "Sin proveedor" },
  ];

  return (
    <Drawer position="right" open={open} onOpenChange={onOpenChange}>
      <DrawerPopup variant="straight" className="w-full sm:max-w-md">
        <DrawerHeader className="shrink-0 gap-1 px-6 pb-3 pt-4 text-left">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <DrawerTitle className="flex flex-wrap items-center gap-2 text-lg">
                {item.name}
                {item.status === "Inactivo" && <Badge variant="secondary" size="sm">Inactivo</Badge>}
              </DrawerTitle>
              <p className="mt-0.5 font-mono text-xs text-muted-foreground">{item.sku || item.code}</p>
            </div>
            <DrawerClose render={<Button type="button" variant="ghost" size="icon" aria-label="Cerrar panel" className="text-muted-foreground" />}>
              <CloseIcon className="size-5" />
            </DrawerClose>
          </div>
        </DrawerHeader>

        <DrawerPanel className="space-y-6 overflow-y-auto !pt-2">
          {item.description && <p className="text-sm text-muted-foreground">{item.description}</p>}

          {/* Stock: lo primero que se pregunta de un producto */}
          <section
            className={cn(
              "rounded-lg px-4 py-3",
              level === "out" ? "bg-destructive/10" : level === "low" ? "bg-warning/10" : "bg-muted/50",
            )}
          >
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-xs text-muted-foreground">En stock</p>
                <p
                  className={cn(
                    "text-3xl font-semibold tabular-nums",
                    level === "out" && "text-destructive-foreground",
                    level === "low" && "text-warning-foreground",
                  )}
                >
                  {item.quantity}
                </p>
              </div>
              <div className="text-right text-xs text-muted-foreground">
                <p className={cn(level === "out" && "font-medium text-destructive-foreground", level === "low" && "font-medium text-warning-foreground")}>
                  {level === "out" ? "Sin stock" : level === "low" ? "Bajo el mínimo" : "Stock normal"}
                </p>
                <p className="tabular-nums">{item.minQuantity ? `Mínimo ${item.minQuantity}` : "Sin mínimo definido"}</p>
              </div>
            </div>
            {pending && (
              <p className="mt-2 border-t border-foreground/10 pt-2 text-xs text-muted-foreground">
                {pending.quantity} {pending.quantity === 1 ? "unidad pedida" : "unidades pedidas"} en {pending.orders} {pending.orders === 1 ? "orden" : "órdenes"} en
                Recepción: todavía no se descuentan.
              </p>
            )}
          </section>

          {stock && stock.lots.some((lot) => lot.remaining > 0) && (
            <section className="space-y-1.5">
              <h3 className="text-2xs text-muted-foreground">Lotes (sale primero el de arriba)</h3>
              <ul className="divide-y rounded-lg border text-xs tabular-nums">
                {stock.untracked > 0 && <li className="px-3 py-2">Stock anterior, sin lote · quedan {stock.untracked}</li>}
                {stock.lots
                  .filter((lot) => lot.remaining > 0)
                  .map((lot) => (
                    <li key={lot._id} className="px-3 py-2">{lotLabel(lot)}</li>
                  ))}
              </ul>
            </section>
          )}

          {/* Precio */}
          <section className="grid grid-cols-3 gap-4">
            <div>
              <p className="text-2xs text-muted-foreground">Precio de venta</p>
              <p className="mt-0.5 text-lg font-semibold tabular-nums">{money.format(item.salePrice)}</p>
            </div>
            <div>
              <p className="text-2xs text-muted-foreground">Costo</p>
              <p className="mt-0.5 text-lg tabular-nums text-muted-foreground">{cost > 0 ? money.format(cost) : "—"}</p>
            </div>
            <div>
              <p className="text-2xs text-muted-foreground">Margen</p>
              <p
                className={cn(
                  "mt-0.5 text-lg tabular-nums",
                  margin < 0 ? "text-destructive-foreground" : "text-muted-foreground",
                )}
              >
                {cost > 0 ? (marginPct !== null ? `${marginPct}%` : money.format(margin)) : "—"}
              </p>
            </div>
          </section>

          <dl className="space-y-3 border-t pt-4 text-sm">
            {facts.map((fact) => (
              <div key={fact.label} className="flex justify-between gap-4">
                <dt className="shrink-0 text-muted-foreground">{fact.label}</dt>
                <dd className="text-right">{fact.value}</dd>
              </div>
            ))}
          </dl>

          {/* Kardex: de dónde vino y a dónde fue cada unidad */}
          <section className="space-y-2 border-t pt-4">
            <h3 className="text-sm font-semibold">Movimientos recientes</h3>
            {movements === undefined ? (
              <p className="text-xs text-muted-foreground">Cargando…</p>
            ) : movements.length === 0 ? (
              <p className="text-xs text-muted-foreground">Sin movimientos registrados todavía. Los cambios de stock anteriores no aparecen aquí.</p>
            ) : (
              <ul className="divide-y divide-border/60">
                {movements.map((m) => (
                  <li key={m._id} className="flex items-center gap-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="truncate">
                        {m.linked ? (
                          <Link href={sourceHref(m)} className="font-medium underline-offset-4 hover:underline">{movementLabel(m)}</Link>
                        ) : (
                          movementLabel(m)
                        )}
                        {m.note && <span className="text-muted-foreground"> · {m.note}</span>}
                      </p>
                      <p className="text-xs text-muted-foreground">{format(m.createdAt, "d MMM yyyy, HH:mm", { locale: es })}</p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className={cn("font-medium", m.delta > 0 && "text-success-foreground")}>{m.delta > 0 ? `+${m.delta}` : m.delta}</p>
                      <p className="text-xs text-muted-foreground">saldo {m.quantityAfter}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {limit === 10 && movements?.length === 10 && (
              <Button type="button" variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={() => setMore(item._id)}>Ver más</Button>
            )}
          </section>
        </DrawerPanel>

        {(onEdit || onAdjust) && (
          <DrawerFooter className="shrink-0 flex-row flex-wrap items-center justify-between gap-2 border-t py-3">
            {orgId && (
              <div className="w-40">
                <PrintTemplateButton kind="etiqueta" id={String(item._id)} label="Imprimir etiqueta" variant="ghost" />
              </div>
            )}
            <div className="flex items-center gap-2">
              {onAdjust && (
                <Button type="button" variant="outline" className="gap-1.5" onClick={() => onAdjust(item)}>
                  <SlidersIcon className="size-4" />
                  Ajustar stock
                </Button>
              )}
              {onEdit && (
                <Button type="button" className="gap-1.5" onClick={() => onEdit(item)}>
                  <PencilIcon className="size-4" />
                  Editar
                </Button>
              )}
            </div>
          </DrawerFooter>
        )}
      </DrawerPopup>
    </Drawer>
  );
}
