"use client";

import { docTaxRate } from "@convex/lib/taxes";
import { useOrg } from "@/components/providers/org-provider";
import { useEffect, useRef, useState } from "react";
import { useDeferredOpen } from "@/hooks/use-deferred-open";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { Doc } from "@convex/_generated/dataModel";
import { ProformaBadge } from "@/components/ordenes/order-status-badge";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerClose,
  DrawerFooter,
  DrawerHeader,
  DrawerPanel,
  DrawerPopup,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { FinancialSummaryFooter } from "@/components/ui/financial-summary-footer";
import { LineItemsTable } from "@/components/ui/line-items-table";
import { VatToggle, useShowVat } from "@/components/ui/vat-toggle";
import { ItemSearchBar } from "./add-item/item-search-bar";
import { ItemKindIcon, itemKind } from "./add-item/item-kind";
import { InventoryItemEditor } from "./edit-item/inventory-item-editor";
import { CustomItemEditor } from "./edit-item/custom-item-editor";
import { errorMessage } from "./add-item/use-items-target";
import type { OrderItem } from "./add-item/types";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { toastManager } from "@/components/ui/toast";
import { AlertCircleIcon, ChevronRightIcon, CloseIcon, TrashIcon, MoreHorizontalIcon, PencilIcon, UserIcon } from "@/components/icons";
import { OrdenForm } from "@/components/ordenes/orden-form";
import { PrintTemplateButton } from "@/components/documentos/print-template-button";
import { useAssetConfig } from "@/hooks/use-asset-config";
import * as money from "@convex/lib/money";

type WorkOrderDoc = Doc<"work_orders"> & {
  clientName?: string;
  clientData?: { name?: string; phone?: string; email?: string } | null;
  vehicleData?: { make?: string; model?: string; plate?: string; mileage?: number } | null;
};

interface CotizacionDetailsDrawerProps {
  order: WorkOrderDoc;
  trigger?: React.ReactElement;
  onConverted?: () => void;
  /** Modo controlado: permite abrir el panel desde fuera (una sola instancia para toda una lista). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function CotizacionDetailsDrawer({ order, trigger, onConverted, open: controlledOpen, onOpenChange }: CotizacionDetailsDrawerProps) {
  const { isManager } = useOrg();
  const [internalOpen, setInternalOpen] = useState(false);
  const deferredOpen = useDeferredOpen(controlledOpen);
  const mainOpen = deferredOpen ?? internalOpen;
  const setMainOpen = (next: boolean) => {
    setInternalOpen(next);
    onOpenChange?.(next);
  };
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [convertDialogOpen, setConvertDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  // El panel se cierra mientras se edita y vuelve al terminar
  const edit = () => { setMainOpen(false); setIsEditing(true); };

  const changeItems = useMutation(api.work_orders.changeItems);
  const convertToOrden = useMutation(api.work_orders.convertToOrden);
  const removeOrder = useMutation(api.work_orders.remove);
  const settings = useQuery(api.organizations.settings, order?.orgId ? { orgId: order.orgId } : "skip");
  const config = useAssetConfig();

  const items = (order.items ?? []) as OrderItem[];
  const taxRate = docTaxRate(order, settings);
  const [showsVat, setShowsVat] = useShowVat();
  const { subtotal, tax: iva, total } = money.withTax(money.sum(items.map((i) => i.total)), taxRate);

  // Atajo "A": enfoca el buscador de ítems
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (mainOpen && (e.key === "a" || e.key === "A") && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mainOpen]);

  const target = { entityId: order._id, entityType: "order" as const, orgId: order.orgId, items, taxRate: order.taxRate };
  const editingItem = items.find((i) => i.id === editingItemId) ?? null;
  const itemGroups = [
    { key: "parts", title: "Repuestos", list: items.filter((item) => item.type === "part") },
    { key: "services", title: "Servicios y mano de obra", list: items.filter((item) => item.type !== "part") },
  ];

  const handleRemoveItem = async (itemId: string) => {
    try {
      await changeItems({ id: order._id, change: { op: "remove", id: itemId } });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo eliminar el ítem", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  const handleQuantitySubmit = async (itemId: string, quantity: number) => {
    try {
      await changeItems({ id: order._id, change: { op: "update", id: itemId, quantity } });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo actualizar la cantidad", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  const handleUnitPriceSubmit = async (itemId: string, unitPrice: number) => {
    try {
      await changeItems({ id: order._id, change: { op: "update", id: itemId, unitPrice } });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo actualizar el precio", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  const handleConvert = async () => {
    try {
      await convertToOrden({ id: order._id });
      toastManager.add({ type: "success", title: "Convertida a ODT", description: "La cotización ahora es una orden de trabajo activa." });
      setConvertDialogOpen(false);
      setMainOpen(false);
      onConverted?.();
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo convertir", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  const handleDelete = async () => {
    try {
      await removeOrder({ id: order._id });
      toastManager.add({ type: "success", title: "Cotización eliminada", description: "" });
      setDeleteDialogOpen(false);
      setMainOpen(false);
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo eliminar la cotización", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  const cotNum = order.number ?? "?";
  const clientName = order.clientName ?? order.clientData?.name ?? "Sin cliente";
  const vehicleLabel = order.vehicleData
    ? `${order.vehicleData.make ?? ""} ${order.vehicleData.model ?? ""}`.trim()
    : (order.vehicle ?? `Sin ${config.assetLabel.toLowerCase()}`);

  return (
    <>
      <Drawer position="right" open={mainOpen} onOpenChange={setMainOpen}>
        {trigger && <DrawerTrigger render={trigger} nativeButton={false} />}
        <DrawerPopup variant="straight" className="w-full sm:max-w-3xl">
          <div className="absolute inset-x-0 top-0 z-10 h-1 bg-warning" aria-hidden="true" />

          {/* Header */}
          <DrawerHeader className="px-6 pb-3 pt-4">
            <div className="flex justify-between items-start">
              <div className="flex flex-col gap-1.5">
                <DrawerTitle className="flex items-center gap-2 text-lg">
                  Cotización #{cotNum}
                  <ProformaBadge />
                </DrawerTitle>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <config.AssetIcon className="h-3.5 w-3.5" />
                    <span className="font-medium text-foreground">{vehicleLabel}</span>
                    {order.vehicleData?.plate && (
                      <span className="font-mono bg-muted/50 px-1 rounded border uppercase">
                        {order.vehicleData.plate}
                      </span>
                    )}
                  </span>
                  <span className="flex items-center gap-1">
                    <UserIcon className="h-3.5 w-3.5" />
                    <span className="font-medium text-foreground">{clientName}</span>
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <Button type="button" variant="ghost" size="icon" aria-label="Editar cotización" title="Editar cotización" className="text-muted-foreground" onClick={edit}>
                  <PencilIcon className="size-5" />
                </Button>
                <DrawerClose
                  render={<Button type="button" variant="ghost" size="icon" aria-label="Cerrar panel" className="text-muted-foreground" />}
                >
                  <CloseIcon className="size-5" />
                </DrawerClose>
              </div>
            </div>
          </DrawerHeader>

          {/* Content */}
          <DrawerPanel scrollFade={false} className="w-0 min-w-full space-y-4 !pt-4">
            {(order.symptoms || order.inspection) && (
              <div className="rounded-lg border bg-muted/30 p-3 text-sm">
                <p className="mb-2 flex items-center gap-1 font-medium">
                  <AlertCircleIcon className="h-4 w-4" /> Motivo / descripción
                </p>
                <div className="space-y-1.5 text-muted-foreground">
                  {order.symptoms?.split("\n").map((s, i) => {
                    const text = s.trim();
                    if (!text) return null;
                    return <p key={i}>{text.startsWith("-") ? text : `- ${text}`}</p>;
                  })}
                </div>
                {order.inspection && <p className="mt-2 text-muted-foreground">{order.inspection}</p>}
              </div>
            )}

            <ItemSearchBar target={target} disabled={editingItem !== null} inputRef={searchInputRef}>
              {editingItem ? (
                editingItem.inventoryId ? (
                  <InventoryItemEditor key={editingItem.id} target={target} item={editingItem} onClose={() => setEditingItemId(null)} onRemove={handleRemoveItem} />
                ) : (
                  <CustomItemEditor key={editingItem.id} target={target} item={editingItem} onClose={() => setEditingItemId(null)} onRemove={handleRemoveItem} />
                )
              ) : items.length === 0 ? (
                <p className="rounded-lg border border-dashed bg-muted/20 py-8 text-center text-sm text-muted-foreground">
                  No hay repuestos ni servicios en esta cotización.
                </p>
              ) : (
                <div className="space-y-6">
                  {itemGroups.map(({ key, title, list }) =>
                    list.length === 0 ? null : (
                      <section key={key} className="space-y-2">
                        <div className="flex items-center justify-between gap-3 px-1">
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <h4 className="text-sm font-semibold">{title}</h4>
                            <VatToggle pressed={showsVat(key)} onPressedChange={(next) => setShowsVat(key, next)} />
                          </div>
                          <span className="text-xs text-muted-foreground">
                            {showsVat(key) ? "Total con IVA" : "Subtotal"} <span className="ml-1 text-sm font-semibold tabular-nums text-foreground">{money.format(money.withTax(money.sum(list.map((i) => i.total)), showsVat(key) ? taxRate : 0).total)}</span>
                          </span>
                        </div>
                        <LineItemsTable
                          className="[&_th]:font-semibold [&_th]:text-foreground/80"
                          items={list}
                          editable
                          onItemClick={(item) => setEditingItemId(item.id)}
                          onRemoveItem={handleRemoveItem}
                          onQuantitySubmit={handleQuantitySubmit}
                          onUnitPriceSubmit={handleUnitPriceSubmit}
                          getPricePrefix={(item) => <ItemKindIcon kind={itemKind(item)} />}
                          getUnitPrice={(item) => item.unitPrice}
                          getTotal={(item) => item.total}
                          vatRateOf={showsVat(key) ? () => taxRate : undefined}
                        />
                      </section>
                    ),
                  )}
                </div>
              )}
            </ItemSearchBar>
          </DrawerPanel>

          {/* Footer */}
          <DrawerFooter className="border-t py-3">
            <FinancialSummaryFooter layout="inline" totalOnly showTax subtotal={subtotal} iva={iva} balance={total} taxRate={taxRate}>
              {isManager && <Menu>
                <MenuTrigger render={<Button type="button" variant="ghost" size="icon" aria-label="Más acciones" className="text-muted-foreground" />}>
                  <MoreHorizontalIcon className="size-5" />
                </MenuTrigger>
                <MenuPopup align="start" side="top">
                  <MenuItem variant="destructive" onClick={() => setDeleteDialogOpen(true)}>
                    <TrashIcon /> Eliminar cotización
                  </MenuItem>
                </MenuPopup>
              </Menu>}
              <div className="w-28">
                <PrintTemplateButton kind="cotizacion" id={String(order._id)} label="Imprimir" variant="outline" />
              </div>
              <Button type="button" className="gap-1.5" onClick={() => setConvertDialogOpen(true)}>
                Convertir a ODT <ChevronRightIcon className="h-4 w-4" />
              </Button>
            </FinancialSummaryFooter>
          </DrawerFooter>

          <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
            <AlertDialogPopup>
              <AlertDialogHeader>
                <AlertDialogTitle>¿Eliminar cotización?</AlertDialogTitle>
                <AlertDialogDescription>
                  Se eliminará #{cotNum} permanentemente. Esta acción no se puede deshacer.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogClose render={<Button variant="ghost" type="button">Cancelar</Button>} />
                <Button variant="destructive" onClick={handleDelete}>Sí, eliminar</Button>
              </AlertDialogFooter>
            </AlertDialogPopup>
          </AlertDialog>
        </DrawerPopup>

      </Drawer>

      <OrdenForm
        trigger={null}
        kind="cotizacion"
        open={isEditing}
        onOpenChange={(next) => {
          setIsEditing(next);
          if (!next) setMainOpen(true);
        }}
        orderToEdit={{ ...order, clientName: order.clientName ?? order.clientData?.name }}
      />

      {/* Convert confirmation — outside Drawer so it doesn't get zoomed */}
      <AlertDialog open={convertDialogOpen} onOpenChange={setConvertDialogOpen}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>{order.vehicleId ? "¿Convertir a Orden de Trabajo?" : `Falta el ${config.assetLabel.toLowerCase()}`}</AlertDialogTitle>
            <AlertDialogDescription>
              {order.vehicleId
                ? <>La cotización <strong>#{cotNum}</strong> se convertirá en una ODT activa. Esta acción no se puede deshacer.</>
                : `Añade el ${config.assetLabel.toLowerCase()} a la cotización para convertirla en orden de trabajo.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost">Cancelar</Button>} />
            {order.vehicleId
              ? <Button onClick={handleConvert}>Convertir a ODT</Button>
              : <Button onClick={() => { setConvertDialogOpen(false); edit(); }}>Añadir {config.assetLabel.toLowerCase()}</Button>}
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}
