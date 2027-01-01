"use client";

import Image from "next/image";
import { docTaxRate } from "@convex/lib/taxes";
import { useOrg } from "@/components/providers/org-provider";
import { TourButton } from "@/components/help/tour-button";
import { ORDER_TOUR } from "@/lib/tours";
import { useEffect, useRef, useState } from "react";
import { useDeferredOpen } from "@/hooks/use-deferred-open";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { Id, type Doc } from "@convex/_generated/dataModel";
import { VehicleDetailsSheet } from "../vehiculos/vehicle-details-sheet";
import { ClientDetailsSheet } from "../clientes/client-details-sheet";
import { OrderPaymentsPanel } from "./order-payments-drawer";
import { ItemSearchBar } from "./add-item/item-search-bar";
import { ItemKindIcon, itemKind } from "./add-item/item-kind";
import type { OrderItem } from "./add-item/types";
import { InventoryItemEditor } from "./edit-item/inventory-item-editor";
import { CustomItemEditor } from "./edit-item/custom-item-editor";
import { OrderMileagePanel } from "./order-mileage-panel";
import { OrderHistoryPanel } from "./order-history-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { useAssetConfig } from "@/hooks/use-asset-config";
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
import { toastManager } from "@/components/ui/toast";
import { FacturarButton } from "@/components/facturacion/facturar-button";
import { PrintTemplateButton } from "@/components/documentos/print-template-button";
import { AlertCircleIcon, CloseIcon, MoreHorizontalIcon, TrashIcon, SaveIcon, StickyNoteIcon, EditIcon, PencilIcon, PlusIcon, ArrowLeftRightIcon, UserIcon, UserSettingsIcon, UndoIcon } from "@/components/icons";
import { InsetPanel } from "@/components/ordenes/inset-panel";
import { ORDER_STATUS_ACCENT, ORDER_STATUS_ACTION } from "@/components/ordenes/order-status-badge";
import { OrderStatusProgress } from "./order-status-progress";
import { useOrderStatusFlow } from "./use-order-status-flow";
import { CreditDialog } from "./credit-dialog";
import { CreditLabel } from "./credit-label";
import { OrderAssignment } from "./order-assignment";
import { formatDelivery } from "@/lib/format-delivery";
import * as money from "@convex/lib/money";
import { listSymptoms } from "@convex/lib/symptoms";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { Tooltip, TooltipPopup, TooltipTrigger } from "@/components/ui/tooltip";
import { OrdenForm } from "@/components/ordenes/orden-form";
import { useStableQuery } from "@/hooks/use-stable-query";
import { LineItemsTable } from "@/components/ui/line-items-table";
import { InventoryDetails } from "@/components/inventario/inventory-details";
import { AdjustmentDialog, type AdjustableItem } from "@/components/inventario/adjustment-dialog";
import { InventoryForm, type InventoryDoc } from "@/components/inventario/inventory-form";
import { VatToggle, useShowVat } from "@/components/ui/vat-toggle";

type OrderPayment = {
  id: string;
  amount: number;
  method: "Efectivo" | "Tarjeta" | "Transferencia";
  date: number;
  reference?: string;
};

type VehicleSummary = {
  make?: string;
  model?: string;
};

type OrderDetails = {
  legacyNumber?: string;
  _id: Id<"work_orders">;
  orgId: Id<"organizations">;
  taxRate?: number;
  number?: number;
  status: "Pendiente" | "En Progreso" | "Listo" | "Entregado" | "Completada" | "Cancelada";
  clientId: Id<"clients">;
  clientName: string;
  clientData?: Doc<"clients"> | null;
  vehicleId?: Id<"vehicles">;
  vehicle?: string;
  vehicleData?: Doc<"vehicles"> | null;
  symptoms?: string;
  symptomsChecked?: number[];
  symptomsVoided?: number[];
  issue?: string;
  inspection?: string;
  mileage?: number;
  nextMileage?: number;
  items?: OrderItem[];
  payments?: OrderPayment[];
  facturacionStatus?: "pendiente" | "enviando" | "enviada" | "error";
  facturacionLabel?: string;
  credit?: Doc<"work_orders">["credit"];
  assignedWorkerId?: Id<"clients">;
  assignedWorkerData?: { name: string; jobTitle?: string } | null;
  estimatedDeliveryDate?: number;
  shortages?: { inventoryId: Id<"inventory">; name: string; available: number; required: number }[];
};

export function OrderDetailsDrawer({
  order,
  trigger,
  initialOpen = false,
  open: controlledOpen,
  onOpenChange: onControlledOpenChange,
}: {
  order: OrderDetails;
  trigger?: React.ReactElement;
  initialOpen?: boolean;
  /** Modo controlado: permite abrir el panel desde fuera sin envolver la tarjeta en un trigger. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const { isManager } = useOrg();
  const changeItems = useMutation(api.work_orders.changeItems);
  const updateSymptoms = useMutation(api.work_orders.updateSymptoms);
  const updateInspection = useMutation(api.work_orders.updateInspection);
  const updateSymptomsChecked = useMutation(api.work_orders.updateSymptomsChecked);
  const setSymptomVoided = useMutation(api.work_orders.setSymptomVoided);
  const updateStatus = useMutation(api.work_orders.updateStatus);
  const removeWorkOrder = useMutation(api.work_orders.remove);
  const settings = useQuery(api.organizations.settings, order?.orgId ? { orgId: order.orgId } : "skip");
  const config = useAssetConfig();
  // Productos que no alcanzan con el stock actual: vienen con la orden desde el tablero (solo en Recepción)
  const requestMissingParts = useMutation(api.work_orders.requestMissingParts);
  const [requestingParts, setRequestingParts] = useState(false);
  // Los productos de los repuestos, para mostrar su código y abrir su ficha
  const productIds = [...new Set((order?.items ?? []).flatMap((item) => (item.inventoryId ? [item.inventoryId] : [])))];
  const productRows = useStableQuery(api.inventory.byIds, order && productIds.length ? { orgId: order.orgId, ids: productIds } : "skip");
  const products = new Map((productRows ?? []).map((product) => [product._id, product] as const));
  // El id se conserva al cerrar para que la ficha anime su salida
  const [viewedProductId, setViewedProductId] = useState<Id<"inventory"> | null>(null);
  const [viewingProduct, setViewingProduct] = useState(false);
  const [editingProductId, setEditingProductId] = useState<Id<"inventory"> | null>(null);
  const [adjustTarget, setAdjustTarget] = useState<AdjustableItem[] | null>(null);
  const editedProduct = editingProductId ? (products.get(editingProductId) as InventoryDoc | undefined) : undefined;
  const shortages = new Map((order?.shortages ?? []).map((row) => [row.inventoryId, row] as const));
  const handleRequestParts = async () => {
    setRequestingParts(true);
    try {
      const { created, withoutSupplier } = await requestMissingParts({ id: order._id });
      const summary = created.map((c) => `${c.supplierName} (${c.items} ${c.items === 1 ? "producto" : "productos"})`).join(", ");
      toastManager.add({
        type: created.length > 0 ? "success" : "warning",
        title: created.length > 0 ? "Compras en borrador creadas" : "No se pudo crear ninguna compra",
        description: [
          created.length > 0 ? `${summary}. Revísalas en Compras.` : "",
          withoutSupplier.length > 0 ? `Sin proveedor asignado: ${withoutSupplier.join(", ")}.` : "",
        ].filter(Boolean).join(" "),
      });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo pedir", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setRequestingParts(false);
    }
  };
  const [internalOpen, setInternalOpen] = useState(initialOpen);
  // En modo controlado, la instancia puede montarse ya abierta (un solo panel para todo el tablero): se difiere para que anime
  const deferredOpen = useDeferredOpen(controlledOpen);
  const mainOpen = deferredOpen ?? internalOpen;
  const setMainOpen = (next: boolean) => {
    if (!next) {
      setTab("trabajos");
      setEditingItemId(null);
      setIsAddingSymptom(false);
      setNewSymptomText("");
      setIsEditingInspection(false);
    }
    setInternalOpen(next);
    onControlledOpenChange?.(next);
  };
  const [vehicleSheetOpen, setVehicleSheetOpen] = useState(false);
  const [clientSheetOpen, setClientSheetOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isAddingSymptom, setIsAddingSymptom] = useState(false);
  const [newSymptomText, setNewSymptomText] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [tab, setTab] = useState("trabajos");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [creditOpen, setCreditOpen] = useState(false);
  const [editingClient, setEditingClient] = useState(false);
  const [isEditingInspection, setIsEditingInspection] = useState(false);
  const [inspectionText, setInspectionText] = useState(order.inspection || "");

  const items = order.items || [];
  const payments = order.payments || [];

  // Keyboard shortcut to open the "Add Item" nested drawer
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger if user is typing in an input
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      
      if (mainOpen && tab === "trabajos" && (e.key === 'a' || e.key === 'A') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [mainOpen, tab]);

  const handleAddSymptom = async () => {
    if (!newSymptomText.trim()) return;
    const currentSymptoms = order.symptoms || "";
    const newSymptoms = currentSymptoms 
      ? `${currentSymptoms}\n- ${newSymptomText.trim()}`
      : `- ${newSymptomText.trim()}`;
      
    try {
      await updateSymptoms({
        id: order._id,
        symptoms: newSymptoms
      });
      setNewSymptomText("");
      setIsAddingSymptom(false);
      toastManager.add({ type: "success", title: "Motivo añadido", description: "Se ha registrado el nuevo motivo de ingreso." });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo añadir el motivo", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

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

  // La línea puede llevar el nombre del producto o su descripción: la que se lea mejor. Sale así al imprimir y facturar
  const handleLineText = async (itemId: string, description: string) => {
    try {
      await changeItems({ id: order._id, change: { op: "update", id: itemId, description } });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo cambiar el texto", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  // Repuestos (inventario y manuales) por un lado; servicios y mano de obra por el otro, cada uno con su subtotal
  const itemGroups = [
    { key: "parts", title: "Repuestos", list: items.filter((item) => item.type === "part") },
    { key: "services", title: "Servicios y mano de obra", list: items.filter((item) => item.type !== "part") },
  ];
  const taxRate = docTaxRate(order, settings);
  const [showsVat, setShowsVat] = useShowVat();
  const { subtotal, tax: iva, total } = money.withTax(money.sum(items.map((item) => item.total)), taxRate);
  const balance = money.sub(total, money.sum(payments.map((payment) => payment.amount)));
  const isFacturada = order.facturacionStatus === "enviada";
  const hasInvoice = isFacturada || order.facturacionStatus === "enviando";
  // Completada, anulada o facturada: sus ítems ya no cambian (igual que en el servidor)
  const itemsLocked = order.status === "Completada" || order.status === "Cancelada" || hasInvoice;
  // Solo se borra lo que no movió nada; lo demás queda anulado como constancia
  const canDelete =
    !hasInvoice &&
    ((items.length === 0 && payments.length === 0) ||
      // Una orden migrada sin cobros propios se puede deshacer
      Boolean(order.legacyNumber && payments.every((payment) => payment.reference === "Cobrado en el sistema anterior")));
  const paid = money.sum(payments.map((payment) => payment.amount));
  const flow = useOrderStatusFlow({ orderId: order._id, status: order.status, assetLabel: config.assetLabel, balance });
  const credit = order.status === "Completada" && balance > 0 ? order.credit : undefined;
  const symptoms = listSymptoms(order);
  const activeSymptoms = symptoms.filter((symptom) => !symptom.voided);
  const editingItem = items.find((i) => i.id === editingItemId) ?? null;
  const totalSymptoms = activeSymptoms.length;
  const completedSymptoms = activeSymptoms.filter((symptom) => symptom.checked).length;

  return (
    <>
      <Drawer
        position="right"
        open={mainOpen}
        // Durante el recorrido de ayuda, pulsar sus botones (fuera del panel) no lo cierra
        onOpenChange={(next) => { if (next || !document.body.classList.contains("driver-active")) setMainOpen(next); }}
      >
        {trigger && <DrawerTrigger render={trigger} nativeButton={false} />}
        <DrawerPopup variant="straight" className={`w-full border-s-0 sm:max-w-3xl ${editingClient ? "pointer-events-none !opacity-0" : ""}`}>
        {/* Franja del color del estado actual */}
        <div className={`absolute inset-x-0 top-0 z-10 h-1 ${ORDER_STATUS_ACCENT[order.status] ?? "bg-muted-foreground"}`} aria-hidden="true" />

        
        {/* Main Drawer Header */}
        <DrawerHeader className="gap-1 px-6 pb-3 pt-4">
          <div className="flex items-center gap-3">
            <div data-tour="orden-fases" className="flex min-w-0 flex-1"><OrderStatusProgress status={order.status} className="flex-1" onStepClick={flow.canRevert ? (step) => flow.revertTo(step as Parameters<typeof flow.revertTo>[0]) : undefined} /></div>
            <div className="flex items-center">
              <TourButton steps={ORDER_TOUR} label="Ayuda del detalle de la orden" onStart={() => { setTab("trabajos"); setEditingItemId(null); }} />
              <DrawerClose
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Cerrar panel"
                    className="text-muted-foreground"
                  />
                }
              >
                <CloseIcon className="size-5" />
              </DrawerClose>
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <DrawerTitle className="flex items-center gap-2 text-lg">
                Orden de Trabajo #{order.number || "?"}
                {isFacturada && (
                  <Badge variant="success">{order.facturacionLabel || "Facturado"}</Badge>
                )}
              </DrawerTitle>
              
              <div className="flex grow flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <Button variant="ghost" size="xs"
                  type="button"
                  onClick={() => { if (order.vehicleData) setVehicleSheetOpen(true); }}
                  className="h-auto px-1 py-0.5 text-xs text-muted-foreground" disabled={!order.vehicleData}
                >
                  <config.AssetIcon className="h-3.5 w-3.5" />
                  <span className="font-medium text-foreground">
                    {order.vehicleData ? `${order.vehicleData.make} ${order.vehicleData.model}` : order.vehicle}
                  </span>
                  {config.useIdentifier && order.vehicleData?.plate && (
                    <span className="font-mono bg-muted/50 px-1 rounded border uppercase">{order.vehicleData.plate}</span>
                  )}
                </Button>
                <Button variant="ghost" size="xs"
                  type="button"
                  onClick={() => { if (order.clientData) setClientSheetOpen(true); }}
                  className="h-auto px-1 py-0.5 text-xs text-muted-foreground" disabled={!order.clientData}
                >
                  <UserIcon className="h-3.5 w-3.5" />
                  <span className="font-medium text-foreground">{order.clientName}</span>
                </Button>
                {order.status !== "Cancelada" && (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="Editar orden"
                          data-tour="orden-editar"
                          className="-my-1.5 ml-auto text-muted-foreground"
                          onClick={() => { setMainOpen(false); setIsEditing(true); }}
                        />
                      }
                    >
                      <PencilIcon className="size-5" />
                    </TooltipTrigger>
                    <TooltipPopup>Editar orden</TooltipPopup>
                  </Tooltip>
                )}
              </div>

            </div>
          </div>
        </DrawerHeader>

        {order.status === "Cancelada" && (paid > 0 || hasInvoice) && (
          <div className="shrink-0 px-6 pb-3">
            <Alert variant="warning">
              <AlertTitle>Pendiente por la anulación</AlertTitle>
              <AlertDescription>
                {paid > 0 && <span>Devolver {money.format(paid)} a mano y registrarlo en Caja diaria o Bancos como egreso.</span>}
                {hasInvoice && <span>Anular la factura en el SRI o emitir una nota de crédito.</span>}
              </AlertDescription>
            </Alert>
          </div>
        )}

        {/* Main Drawer Content */}
        <Tabs value={tab} onValueChange={(value) => setTab(value as string)} className="flex min-h-0 flex-1 flex-col gap-0">
          <TabsList data-tour="orden-pestanas" variant="underline" className="w-full shrink-0 justify-start bg-muted/72 px-4 *:data-active:font-semibold max-md:gap-x-0 max-md:overflow-x-auto max-md:px-0.5 max-md:[scrollbar-width:none] max-md:*:shrink-0 max-md:*:gap-1 max-md:*:px-1 max-md:*:text-xs">
            <TabsTab value="trabajos" className="grow-0">
              Trabajos
              <Badge variant={shortages.size > 0 ? "warning" : "secondary"} size="sm" className="tabular-nums" title={shortages.size > 0 ? "Hay repuestos que no alcanzan" : undefined}>
                {shortages.size > 0 ? `${items.length} · !` : items.length}
              </Badge>
            </TabsTab>
            <TabsTab value="ingreso" className="grow-0">
              Ingreso
              <Badge variant={totalSymptoms > 0 && completedSymptoms === totalSymptoms ? "success" : "secondary"} size="sm" className="tabular-nums">
                {completedSymptoms}/{totalSymptoms}
              </Badge>
            </TabsTab>
            <TabsTab value="aceite" className="grow-0">
              Kilometraje
              {order.nextMileage !== undefined && (
                <Badge variant="warning" size="sm" className="tabular-nums">
                  {order.nextMileage.toLocaleString("en-US")} km
                </Badge>
              )}
            </TabsTab>
            <TabsTab value="pagos" className="grow-0" data-tour="orden-cobros">
              Cobros
              <Badge variant={balance <= 0 && total > 0 ? "success" : "secondary"} size="sm" className="tabular-nums">
                {payments.length}
              </Badge>
            </TabsTab>
            <TabsTab value="historial" className="grow-0">
              Historial
            </TabsTab>
          </TabsList>

          <TabsPanel value="historial" className="flex min-h-0 flex-col">
            <DrawerPanel className="w-0 min-w-full !pt-4">
              <OrderHistoryPanel orderId={order._id} />
            </DrawerPanel>
          </TabsPanel>

          <TabsPanel value="trabajos" className="flex min-h-0 flex-col">
            <DrawerPanel scrollFade={false} className="w-0 min-w-full space-y-6 !pt-4">

          {/* Items List */}
          <div className="space-y-4">
            {shortages.size > 0 && order.status !== "Cancelada" && (
              <Alert variant="warning">
                <AlertTitle>Esperando repuestos</AlertTitle>
                <AlertDescription>
                  {[...shortages.values()].map((row) => (
                    <span key={row.inventoryId}>
                      {row.name}: disponible {row.available}, requerido {row.required}
                    </span>
                  ))}
                </AlertDescription>
                <AlertAction>
                  <Button type="button" size="sm" variant="outline" disabled={requestingParts} onClick={handleRequestParts}>
                    {requestingParts ? "Creando..." : "Pedir a proveedor"}
                  </Button>
                </AlertAction>
              </Alert>
            )}
            <div data-tour="orden-items">
            <ItemSearchBar
              target={{ entityId: order._id, entityType: "order", orgId: order.orgId, items, orderStatus: order.status, taxRate: order.taxRate }}
              disabled={itemsLocked || editingItem !== null}
              inputRef={searchInputRef}
            >
            {editingItem ? (
              editingItem.inventoryId ? (
                <InventoryItemEditor
                  key={editingItem.id}
                  target={{ entityId: order._id, entityType: "order", orgId: order.orgId, items, orderStatus: order.status, taxRate: order.taxRate }}
                  item={editingItem}
                  onClose={() => setEditingItemId(null)}
                  onRemove={!itemsLocked ? handleRemoveItem : undefined}
                />
              ) : (
                <CustomItemEditor
                  key={editingItem.id}
                  target={{ entityId: order._id, entityType: "order", orgId: order.orgId, items, orderStatus: order.status, taxRate: order.taxRate }}
                  item={editingItem}
                  onClose={() => setEditingItemId(null)}
                  onRemove={!itemsLocked ? handleRemoveItem : undefined}
                />
              )
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed bg-muted/20 px-4 py-8 text-center">
                <Image src="/Dummies/Car%20Breakdown.avif" alt="" width={96} height={96} unoptimized />
                <p className="text-sm text-muted-foreground">No hay repuestos ni mano de obra agregados a esta orden.</p>
              </div>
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
                        editable={!itemsLocked}
                        onItemClick={(item) => {
                          if (itemsLocked) return;
                          // Todos los ítems se editan en línea, en lugar de la lista
                          setEditingItemId(item.id);
                        }}
                        onRemoveItem={!itemsLocked ? handleRemoveItem : undefined}
                        onQuantitySubmit={!itemsLocked ? handleQuantitySubmit : undefined}
                        onUnitPriceSubmit={!itemsLocked ? handleUnitPriceSubmit : undefined}
                        getPricePrefix={(item) => <ItemKindIcon kind={itemKind(item)} />}
                        getDescriptionBadge={(item) => {
                          const shortage = item.inventoryId ? shortages.get(item.inventoryId) : undefined;
                          const product = item.inventoryId ? products.get(item.inventoryId) : undefined;
                          const name = product?.name.trim();
                          const detail = product?.description?.trim();
                          // Cambiar el texto también sirve en una completada que aún no se factura
                          const other = order.status !== "Cancelada" && !hasInvoice && name && detail && name !== detail ? (item.description === name ? detail : name) : undefined;
                          return (
                            <>
                              {shortage && (
                                <Badge variant="warning" size="sm" title={`Disponible ${shortage.available} · requerido ${shortage.required}`}>
                                  Esperando repuesto
                                </Badge>
                              )}
                              {product && (
                                <span className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    className="rounded-sm text-left font-mono text-xs font-normal text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                    aria-label={`Ver ficha de ${item.description}`}
                                    onClick={(event) => {
                                      // La fila abre el editor; el código solo la ficha
                                      event.stopPropagation();
                                      setViewedProductId(product._id);
                                      setViewingProduct(true);
                                    }}
                                  >
                                    {product.sku || product.code}
                                  </button>
                                  {other && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-xs"
                                      // Sin alto propio: la fila no crece por el botón
                                      className="-my-1 text-muted-foreground"
                                      aria-label={other === name ? `Usar el nombre: ${other}` : `Usar la descripción: ${other}`}
                                      title={other === name ? `Usar el nombre: ${other}` : `Usar la descripción: ${other}`}
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        void handleLineText(item.id, other);
                                      }}
                                    >
                                      <ArrowLeftRightIcon />
                                    </Button>
                                  )}
                                </span>
                              )}
                            </>
                          );
                        }}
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
            </div>
          </div>
          
                    </DrawerPanel>
          </TabsPanel>

          <TabsPanel value="ingreso" className="flex min-h-0 flex-col">
            <DrawerPanel className="overflow-y-auto space-y-6 !pt-4">

              <section aria-labelledby="orden-recepcion" className="space-y-4 rounded-xl border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 id="orden-recepcion" className="text-sm font-semibold">Recepción del {config.assetLabel.toLowerCase()}</h4>
                  <PrintTemplateButton kind="ingreso" id={String(order._id)} label="Imprimir ticket" variant="outline" compact />
                </div>

                {/* Motivos */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      <StickyNoteIcon className="h-3.5 w-3.5" /> Motivos de ingreso
                    </p>
                    {order.status !== "Cancelada" && !isAddingSymptom && (
                      <Button type="button" variant="ghost" size="xs" className="text-muted-foreground" onClick={() => setIsAddingSymptom(true)}>
                        <PlusIcon className="h-3.5 w-3.5" /> Añadir
                      </Button>
                    )}
                  </div>

                  <div className="space-y-2">
                    {symptoms.length > 0 ? (
                      symptoms.map(({ index, text, checked, voided }) => (
                        <div
                          key={`${index}-${text}`}
                          className={`flex items-center gap-3 rounded-lg border py-1.5 pl-3 pr-1.5 text-sm transition-colors ${voided ? "border-dashed" : checked ? "bg-muted/60 border-muted" : "bg-muted/30"}`}
                        >
                          <Checkbox
                            checked={checked}
                            disabled={voided}
                            aria-label={`Marcar motivo: ${text}`}
                            onCheckedChange={async () => {
                              const current = order.symptomsChecked ?? [];
                              const next = checked ? current.filter((n) => n !== index) : [...current, index];
                              try {
                                await updateSymptomsChecked({ id: order._id, symptomsChecked: next });
                              } catch (error) {
                                toastManager.add({ type: "error", title: "No se pudo marcar el motivo", description: errorMessage(error, "Inténtalo de nuevo.") });
                              }
                            }}
                          />
                          <span className={`min-w-0 flex-1 break-words leading-snug ${checked || voided ? "line-through text-muted-foreground" : ""}`}>
                            {text}
                          </span>
                          {voided && <Badge variant="secondary" size="sm">Anulado</Badge>}
                          {order.status !== "Cancelada" && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="shrink-0 text-muted-foreground"
                              aria-label={`${voided ? "Restaurar" : "Anular"} motivo: ${text}`}
                              onClick={async () => {
                                try {
                                  await setSymptomVoided({ id: order._id, index, voided: !voided });
                                } catch (error) {
                                  toastManager.add({ type: "error", title: "No se pudo cambiar el motivo", description: errorMessage(error, "Inténtalo de nuevo.") });
                                }
                              }}
                            >
                              {voided ? "Restaurar" : "Anular"}
                            </Button>
                          )}
                        </div>
                      ))
                    ) : (
                      <div className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
                        Sin motivos registrados.
                      </div>
                    )}
                  </div>

                  {order.status !== "Cancelada" && (
                    isAddingSymptom ? (
                      <div className="flex gap-2 items-center mt-3">
                        <Input
                          value={newSymptomText}
                          onChange={(e) => setNewSymptomText(e.target.value)}
                          placeholder="Escribe el motivo..."
                          className="h-8 text-sm"
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') { e.preventDefault(); handleAddSymptom(); }
                            if (e.key === 'Escape') { setIsAddingSymptom(false); setNewSymptomText(""); }
                          }}
                          autoFocus
                        />
                        <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={() => { setIsAddingSymptom(false); setNewSymptomText(""); }}>
                          <CloseIcon className="h-4 w-4" />
                        </Button>
                        <Button size="sm" className="h-8 shrink-0" onClick={handleAddSymptom}>OK</Button>
                      </div>
                    ) : null
                  )}
                </div>

                {/* Inspección */}
                <div className="border-t pt-4">
                  <div className="flex items-center justify-between mb-3">
                    <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      <EditIcon className="h-3.5 w-3.5" /> Inspección inicial
                    </p>
                    {order.status !== "Cancelada" && !isEditingInspection && (
                      <Button type="button" variant="ghost" size="xs" className="text-muted-foreground" onClick={() => { setInspectionText(order.inspection || ""); setIsEditingInspection(true); }}>
                        <PencilIcon className="h-3.5 w-3.5" /> Editar
                      </Button>
                    )}
                  </div>

                  {isEditingInspection ? (
                    <div className="space-y-2">
                      <Textarea
                        value={inspectionText}
                        onChange={(e) => setInspectionText(e.target.value)}
                        placeholder={`Describe la inspección inicial del ${config.assetLabel.toLowerCase()}...`}
                        rows={5}
                        className="[&_textarea]:resize-none"
                        autoFocus
                      />
                      <div className="flex justify-end gap-2">
                        <Button variant="ghost" size="sm" onClick={() => setIsEditingInspection(false)}>
                          Cancelar
                        </Button>
                        <Button size="sm" className="gap-1.5" onClick={async () => {
                          try {
                            await updateInspection({ id: order._id, inspection: inspectionText.trim() });
                            toastManager.add({ type: "success", title: "Inspección guardada" });
                            setIsEditingInspection(false);
                          } catch (error) {
                            toastManager.add({ type: "error", title: "No se pudo guardar la inspección", description: errorMessage(error, "Inténtalo de nuevo.") });
                          }
                        }}>
                          <SaveIcon className="h-3.5 w-3.5" /> Guardar
                        </Button>
                      </div>
                    </div>
                  ) : order.inspection ? (
                    <InsetPanel className="px-3 py-3 text-sm leading-relaxed whitespace-pre-line">
                      {order.inspection}
                    </InsetPanel>
                  ) : (
                    <div className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
                      Sin inspección registrada.{" "}
                      {order.status !== "Cancelada" && (
                        <Button type="button" variant="link" size="xs" onClick={() => { setInspectionText(""); setIsEditingInspection(true); }}>Añadir</Button>
                      )}
                    </div>
                  )}
                </div>
              </section>

              <section aria-labelledby="orden-asignacion" className="space-y-3 rounded-xl border bg-card p-4">
                <h4 id="orden-asignacion" className="flex items-center gap-2 text-sm font-semibold">
                  <UserSettingsIcon className="size-4 text-muted-foreground" /> Asignación y entrega
                </h4>
                <OrderAssignment
                  orderId={order._id}
                  orgId={order.orgId}
                  assignedWorkerId={order.assignedWorkerId}
                  estimatedDeliveryDate={order.estimatedDeliveryDate}
                  disabled={order.status === "Cancelada"}
                />
              </section>

                        </DrawerPanel>
          </TabsPanel>

          <TabsPanel value="aceite" className="flex min-h-0 flex-col">
            <DrawerPanel className="overflow-y-auto !pt-4">
              <OrderMileagePanel
                orderId={order._id}
                currentMileage={order.mileage}
                nextMileage={order.nextMileage}
                disabled={order.status === "Cancelada"}
              />
            </DrawerPanel>
          </TabsPanel>

          <TabsPanel value="pagos" className="flex min-h-0 flex-col">
            <DrawerPanel className="overflow-y-auto !pt-4">
              <OrderPaymentsPanel
                entityId={order._id}
                entityType="order"
                payments={payments}
                saldo={balance}
                readOnly={order.status === "Cancelada"}
              />
            </DrawerPanel>
          </TabsPanel>
        </Tabs>

        {credit && (
          <div className="shrink-0 flex flex-wrap items-center gap-x-3 gap-y-1 border-t bg-muted/72 px-4 py-2">
            <CreditLabel credit={credit} />
            {credit.note && <span className="min-w-0 truncate text-xs text-muted-foreground">{credit.note}</span>}
            <Button type="button" variant="ghost" size="xs" className="ml-auto text-muted-foreground" onClick={() => setCreditOpen(true)}>
              Cambiar fecha
            </Button>
          </div>
        )}
        {credit && creditOpen && (
          <CreditDialog
            balance={balance}
            current={credit}
            onOpenChange={setCreditOpen}
            onConfirm={async (next) => {
              try {
                await updateStatus({ id: order._id, status: "Completada", credit: next });
              } catch (error) {
                toastManager.add({ type: "error", title: "No se pudo cambiar la fecha", description: errorMessage(error, "Inténtalo de nuevo.") });
              }
            }}
          />
        )}

        {/* Resumen de asignación siempre visible; se edita en la pestaña Ingreso */}
        {(order.assignedWorkerData || order.estimatedDeliveryDate) && (
          <div className="shrink-0 flex flex-wrap items-center gap-x-4 gap-y-1 border-t bg-muted/72 px-4 py-2 text-xs">
            {order.assignedWorkerData && (
              <span className="flex items-center gap-1 text-muted-foreground">
                <UserSettingsIcon className="h-3.5 w-3.5 shrink-0" />
                <span>Técnico:</span>
                <span className="font-medium text-foreground">{order.assignedWorkerData.name}</span>
              </span>
            )}
            {order.estimatedDeliveryDate && (
              <span className="flex items-center gap-1 text-warning-foreground">
                <span className="font-medium">Entrega:</span>
                <span>{formatDelivery(order.estimatedDeliveryDate)}</span>
              </span>
            )}
            {order.status !== "Cancelada" && (
              <Button type="button" variant="ghost" size="xs" className="ml-auto text-muted-foreground" onClick={() => setTab("ingreso")}>
                Editar
              </Button>
            )}
          </div>
        )}

        {order.status === "Entregado" && (
          <div role="status" className="flex shrink-0 items-start gap-2 border-t border-warning/32 bg-warning/8 px-4 py-2.5 text-xs">
            <AlertCircleIcon className="mt-0.5 size-4 shrink-0 text-warning-foreground" />
            <p>
              <span className="font-semibold">Entregada, pero sin cerrar.</span>{" "}
              {balance > 0
                ? `Registra el cobro de ${money.format(balance)} y pulsa «Cerrar orden». Si el cliente paga después, «Cerrar orden» permite dejarla a crédito.`
                : "Pulsa «Cerrar orden» para pasarla al historial."}
              {" "}Para facturarla también debe estar cerrada.
            </p>
          </div>
        )}

        {/* Main Drawer Footer */}
        <DrawerFooter className="border-t py-3" data-tour="orden-pie">
          <FinancialSummaryFooter
            layout="inline"
            showTax
            subtotal={subtotal}
            iva={iva}
            balance={balance}
            taxRate={taxRate}
          >
            <Menu>
              <MenuTrigger
                render={
                  <Button type="button" variant="ghost" size="icon" aria-label="Más acciones" className="text-muted-foreground" />
                }
              >
                <MoreHorizontalIcon className="size-5" />
              </MenuTrigger>
              <MenuPopup align="start" side="top">
                {order.status === "Completada" && order.facturacionStatus !== "enviada" && order.facturacionStatus !== "enviando" && (
                  <MenuItem onClick={() => setReopenOpen(true)}><UndoIcon /> Devolver al tablero</MenuItem>
                )}
                {(order.status !== "Cancelada" || (isManager && canDelete)) && (
                <MenuItem variant="destructive" onClick={() => setConfirmOpen(true)}>
                  {order.status === "Cancelada" ? (
                    <><TrashIcon /> Eliminar orden</>
                  ) : (
                    <><CloseIcon /> Anular orden</>
                  )}
                </MenuItem>
                )}
              </MenuPopup>
            </Menu>

            <div className="w-28">
              <PrintTemplateButton kind="orden" id={String(order._id)} label="Imprimir" variant={flow.primary || order.status === "Completada" ? "outline" : "default"} />
            </div>

            <FacturarButton
                  canEmit={order.status === "Completada"}
                  orgId={order.orgId}
                  sourceType="orden"
                  sourceId={String(order._id)}
                  label={`Orden #${order.number || "?"}`}
                  summary={[
                    { label: config.assetLabel, value: order.vehicleData ? `${(order.vehicleData as VehicleSummary).make ?? ""} ${(order.vehicleData as VehicleSummary).model ?? ""}`.trim() : order.vehicle || "N/A" },
                    { label: "Total", value: money.format(total) },
                  ]}
                  payments={payments}
                  balance={balance}
                  creditDue={credit?.dueDate}
                  onEditingClient={setEditingClient}
                />

            {flow.primary && (
              <Button type="button" className={ORDER_STATUS_ACTION[flow.primary.target]} onClick={flow.primary.run}>
                {flow.primary.label} →
              </Button>
            )}
          </FinancialSummaryFooter>
        </DrawerFooter>

        <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <AlertDialogPopup>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{order.status === "Cancelada" ? "¿Eliminar orden de trabajo?" : "¿Anular Orden?"}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {order.status === "Cancelada" 
                        ? "Esta acción es irreversible. Se eliminará el registro, junto con todos sus repuestos y servicios cotizados." 
                        : "Esta acción marcará la orden de trabajo como anulada. Ya no se podrán hacer modificaciones. ¿Estás seguro de continuar?"}
                    </AlertDialogDescription>
                    {order.status !== "Cancelada" && (
                      <ul className="list-disc space-y-1 pl-4 text-sm text-warning-foreground">
                        {order.status !== "Pendiente" && <li>Los repuestos vuelven al inventario.</li>}
                        {paid > 0 && <li>Los {money.format(paid)} cobrados no se devuelven solos: entrégalos a mano y regístralo en Caja diaria o Bancos como egreso.</li>}
                        {hasInvoice && <li>La factura sigue vigente: anúlala en el SRI o emite una nota de crédito.</li>}
                      </ul>
                    )}
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogClose render={<Button variant="ghost" type="button">Regresar</Button>} />
                    <AlertDialogClose
                      render={<Button variant="destructive" type="button">{order.status === "Cancelada" ? "Sí, eliminar" : "Sí, anular"}</Button>}
                      onClick={async () => {
                        try {
                          if (order.status === "Cancelada") {
                            await removeWorkOrder({ id: order._id });
                            toastManager.add({ type: "success", title: "Orden eliminada", description: "La orden se eliminó correctamente." });
                            setMainOpen(false);
                          } else {
                            await updateStatus({ id: order._id, status: "Cancelada" });
                            toastManager.add({ type: "success", title: "Orden anulada" });
                          }
                        } catch (error) {
                          toastManager.add({ type: "error", title: order.status === "Cancelada" ? "No se pudo eliminar la orden" : "No se pudo anular la orden", description: errorMessage(error, "Inténtalo de nuevo.") });
                        }
                        setConfirmOpen(false);
                      }}
                    />
                  </AlertDialogFooter>
                </AlertDialogPopup>
        </AlertDialog>
        <AlertDialog open={reopenOpen} onOpenChange={setReopenOpen}>
          <AlertDialogPopup>
            <AlertDialogHeader>
              <AlertDialogTitle>¿Devolver al tablero?</AlertDialogTitle>
              <AlertDialogDescription>La orden vuelve a «Entregado» y se puede editar. Sus pagos y el inventario no cambian.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogClose render={<Button variant="ghost" type="button">Cancelar</Button>} />
              <AlertDialogClose
                render={<Button type="button">Sí, devolver</Button>}
                onClick={async () => {
                  try {
                    await updateStatus({ id: order._id, status: "Entregado" });
                    toastManager.add({ type: "success", title: "La orden volvió al tablero", description: "Disponible en Tablero → Entregado." });
                    setMainOpen(false);
                  } catch (error) {
                    toastManager.add({ type: "error", title: "No se pudo devolver", description: errorMessage(error, "Inténtalo de nuevo.") });
                  }
                }}
              />
            </AlertDialogFooter>
          </AlertDialogPopup>
        </AlertDialog>
        {flow.dialogs}
          <InventoryDetails
            item={(viewedProductId && (products.get(viewedProductId) as InventoryDoc | undefined)) || null}
            open={viewingProduct}
            onOpenChange={setViewingProduct}
            // Desde la orden se completa rápido lo que le falte al producto, como la descripción
            onEdit={(product) => { setViewingProduct(false); setEditingProductId(product._id); }}
            onAdjust={(product) => {
              setViewingProduct(false);
              setAdjustTarget([{ _id: product._id, name: product.name, sku: product.sku, code: product.code ?? "", quantity: product.quantity }]);
            }}
          />
          <AdjustmentDialog
            orgId={order.orgId}
            items={adjustTarget ?? []}
            open={adjustTarget !== null}
            onOpenChange={(open) => !open && setAdjustTarget(null)}
            onDone={() => setAdjustTarget(null)}
          />
          {editedProduct && (
            <InventoryForm key={editedProduct._id} item={editedProduct} mode="edit" open onOpenChange={(open) => !open && setEditingProductId(null)} />
          )}
        </DrawerPopup>

        {/* Sub-drawer: Datos de ingreso */}




      </Drawer>

      <OrdenForm 
        trigger={null}
        open={isEditing} 
        onOpenChange={(val) => {
          setIsEditing(val);
          if (!val) setMainOpen(true);
        }} 
        orderToEdit={order} 
      />

      <VehicleDetailsSheet 
        vehicle={order.vehicleData ?? null} 
        client={order.clientData ?? null}
        open={vehicleSheetOpen} 
        onOpenChange={setVehicleSheetOpen} 
      />

      <ClientDetailsSheet 
        client={order.clientData ?? null}
        open={clientSheetOpen} 
        onOpenChange={setClientSheetOpen} 
      />
    </>
  );
}
