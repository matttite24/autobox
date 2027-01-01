"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex-helpers/react/cache";
import { usePeople } from "@/hooks/use-people";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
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
import { CheckIcon, CloseIcon, CopyIcon, PencilIcon, SlidersIcon } from "@/components/icons";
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

/** Un dato de precio en la cuadrícula. */
function Stat({ label, value, tone }: { label: string; value: string; tone?: "destructive" }) {
  return (
    <div className="rounded-lg border bg-muted/30 px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("text-base font-semibold tabular-nums", tone === "destructive" && "text-destructive-foreground")}>{value}</dd>
    </div>
  );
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
  const suppliers = usePeople(open && orgId, "Proveedor");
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

  const [copied, setCopied] = useState<string | null>(null);
  const copy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(text);
    setTimeout(() => setCopied(null), 2000);
  };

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

  // Categoría, marca y código ya van en el encabezado: aquí no se repiten. Lo vacío se resume en un solo aviso
  const facts = [
    { label: "Ubicación", value: item.location },
    { label: "Proveedores", value: supplierNames.join(", ") },
    { label: "Unidad de medida", value: item.unit },
    { label: "Código interno", value: item.sku && item.code !== item.sku ? item.code : undefined },
    { label: "N° de parte", value: item.partNumber },
    { label: "N° alternos", value: item.altPartNumbers },
  ];
  const filled = facts.filter((fact) => fact.value);
  const missing = [!item.location && "ubicación", !supplierNames.length && "proveedor", !item.partNumber && "número de parte"].filter(Boolean);
  const lots = stock?.lots.filter((lot) => lot.remaining > 0) ?? [];
  const code = item.sku || item.code;

  return (
    <Drawer position="right" open={open} onOpenChange={onOpenChange}>
      <DrawerPopup variant="straight" className="w-full sm:max-w-md">
        <DrawerHeader className="shrink-0 gap-1 px-5 pb-3 pt-4 text-left">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <DrawerTitle className="flex flex-wrap items-center gap-2 break-words text-lg">
                {item.name}
                {item.status === "Inactivo" && <Badge variant="secondary" size="sm">Inactivo</Badge>}
              </DrawerTitle>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {code && (
                  <button
                    type="button"
                    aria-label={`Copiar código ${code}`}
                    onClick={() => copy(code)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-secondary px-2 py-0.5 font-mono outline-none transition-colors hover:bg-secondary/80 focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    {code}
                    {copied === code ? <CheckIcon className="size-3 text-success-foreground" /> : <CopyIcon className="size-3 opacity-50" />}
                  </button>
                )}
                <span>{[category, item.brand].filter(Boolean).join(" · ")}</span>
              </div>
            </div>
            <DrawerClose render={<Button type="button" variant="ghost" size="icon" aria-label="Cerrar panel" className="text-muted-foreground" />}>
              <CloseIcon className="size-5" />
            </DrawerClose>
          </div>
        </DrawerHeader>

        <DrawerPanel className="space-y-4 overflow-y-auto !pt-2">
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
            {onAdjust && (
              <Button type="button" variant="outline" size="sm" className="mt-3 w-full gap-1.5" onClick={() => onAdjust(item)}>
                <SlidersIcon className="size-4" />
                Ajustar stock
              </Button>
            )}
            {pending && (
              <p className="mt-2 border-t border-foreground/10 pt-2 text-xs text-muted-foreground">
                {pending.quantity} {pending.quantity === 1 ? "unidad pedida" : "unidades pedidas"} en {pending.orders} {pending.orders === 1 ? "orden" : "órdenes"} en
                Recepción: todavía no se descuentan.
              </p>
            )}
          </section>

          {/* Precio */}
          <dl className="grid grid-cols-3 gap-2">
            <Stat label="Venta sin IVA" value={money.format(item.salePrice)} />
            <Stat label="Costo" value={cost > 0 ? money.format(cost) : "—"} />
            <Stat
              label={marginPct !== null ? `Margen ${marginPct}%` : "Margen"}
              value={cost > 0 ? money.format(margin) : "—"}
              tone={cost > 0 && margin < 0 ? "destructive" : undefined}
            />
          </dl>

          <Tabs key={item._id} defaultValue="datos" className="gap-3">
            <TabsList variant="underline" className="w-full justify-start border-b *:data-active:font-semibold">
              <TabsTab value="datos" className="grow-0">Datos</TabsTab>
              <TabsTab value="movimientos" className="grow-0">Movimientos</TabsTab>
            </TabsList>

            <TabsPanel value="datos" className="space-y-4">
              {item.description && <p className="whitespace-pre-wrap break-words text-sm">{item.description}</p>}
              {filled.length > 0 && (
                <dl className="divide-y divide-border/60 text-sm">
                  {filled.map((fact) => (
                    <div key={fact.label} className="flex justify-between gap-4 py-2">
                      <dt className="shrink-0 text-muted-foreground">{fact.label}</dt>
                      <dd className="min-w-0 break-words text-right">{fact.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {missing.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  Falta {missing.join(", ")}.
                  {onEdit && (
                    <Button type="button" variant="link" size="xs" onClick={() => onEdit(item)}>Completar</Button>
                  )}
                </p>
              )}
              {stock && lots.length > 0 && (
                <section className="space-y-1.5">
                  <h3 className="text-xs text-muted-foreground">Lotes (sale primero el de arriba)</h3>
                  <ul className="divide-y rounded-lg border text-xs tabular-nums">
                    {stock.untracked > 0 && <li className="px-3 py-2">Stock anterior, sin lote · quedan {stock.untracked}</li>}
                    {lots.map((lot) => (
                      <li key={lot._id} className="px-3 py-2">{lotLabel(lot)}</li>
                    ))}
                  </ul>
                </section>
              )}
            </TabsPanel>

            <TabsPanel value="movimientos" className="space-y-2">
              {movements === undefined ? (
                <div className="space-y-2">
                  {[1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-11 w-full rounded-lg" />
                  ))}
                </div>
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
            </TabsPanel>
          </Tabs>
        </DrawerPanel>

        {(onEdit || onAdjust) && (
          <DrawerFooter className="shrink-0 flex-row flex-wrap items-center justify-between gap-2 border-t py-3">
            {orgId && (
              <div className="w-40">
                <PrintTemplateButton kind="etiqueta" id={String(item._id)} label="Imprimir etiqueta" variant="ghost" />
              </div>
            )}
            {onEdit && (
              <Button type="button" className="ml-auto gap-1.5" onClick={() => onEdit(item)}>
                <PencilIcon className="size-4" />
                Editar
              </Button>
            )}
          </DrawerFooter>
        )}
      </DrawerPopup>
    </Drawer>
  );
}
