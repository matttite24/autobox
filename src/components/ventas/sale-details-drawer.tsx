"use client";

import { DocumentActivity } from "@/components/activity/document-activity";
import { purchaseTotals } from "@convex/lib/purchaseTax";
import { docTaxRate } from "@convex/lib/taxes";
import { useOrg } from "@/components/providers/org-provider";
import { useEffect, useRef, useState } from "react";
import { format } from "date-fns";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { type Doc } from "@convex/_generated/dataModel";
import { docLabel } from "@convex/lib/stockMovement";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { ClientPicker, type ClientChoice } from "@/components/ventas/client-picker";
import {
  Drawer,
  DrawerClose,
  DrawerPanel,
  DrawerPopup,
  DrawerHeader,
  DrawerTitle,
  DrawerFooter,
} from "@/components/ui/drawer";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CloseIcon, CheckCircleIcon, TrashIcon, MoreHorizontalIcon, PencilIcon, UserIcon } from "@/components/icons";
import { toastManager } from "@/components/ui/toast";
import { FinancialSummaryFooter } from "@/components/ui/financial-summary-footer";
import { OrderPaymentsPanel } from "@/components/ordenes/order-payments-drawer";
import { ItemSearchBar } from "@/components/ordenes/add-item/item-search-bar";
import { ItemKindIcon, itemKind } from "@/components/ordenes/add-item/item-kind";
import { InventoryItemEditor } from "@/components/ordenes/edit-item/inventory-item-editor";
import { CustomItemEditor } from "@/components/ordenes/edit-item/custom-item-editor";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { ORDER_STATUS_ACCENT } from "@/components/ordenes/order-status-badge";
import { OrderStatusProgress } from "@/components/ordenes/order-status-progress";

const SALE_STEPS = ["Pendiente", "Completada"];
// Una venta completada es el estado final feliz: va en verde
const SALE_ACCENT: Record<string, string> = { ...ORDER_STATUS_ACCENT, Completada: "bg-success" };
const COMPLETE_ACTION = "bg-success text-white border-transparent hover:bg-success/90";
import { FacturarButton } from "@/components/facturacion/facturar-button";
import { LineItemsTable } from "@/components/ui/line-items-table";
import { VatToggle, useShowVat } from "@/components/ui/vat-toggle";
import { PrintTemplateButton } from "@/components/documentos/print-template-button";
import * as money from "@convex/lib/money";

type SaleDoc = Doc<"sales">;

interface SaleDetailsDrawerProps {
  sale: SaleDoc | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SaleDetailsDrawer({ sale, open, onOpenChange }: SaleDetailsDrawerProps) {
  const { isManager } = useOrg();
  const updateStatus  = useMutation(api.sales.updateStatus);
  const changeItems = useMutation(api.sales.changeItems);
  const removeSale    = useMutation(api.sales.remove);
  const settings = useQuery(api.organizations.settings, sale?.orgId ? { orgId: sale.orgId } : "skip");

  const [tab, setTab] = useState("productos");
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editingClient, setEditingClient] = useState(false);
  const [changingClient, setChangingClient] = useState(false);
  const [creatingClient, setCreatingClient] = useState(false);
  const updateClient = useMutation(api.sales.updateClient);
  const [confirm, setConfirm] = useState<"cancel" | "delete" | "reopen" | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Atajo "A": enfoca el buscador de productos
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (open && tab === "productos" && (e.key === "a" || e.key === "A")) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, tab]);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setTab("productos");
      setEditingItemId(null);
    }
    onOpenChange(next);
  };

  const items    = sale?.items    || [];
  const payments = sale?.payments || [];
  const taxRate  = docTaxRate(sale, settings);
  const [showsVat, setShowsVat] = useShowVat();
  const showVat = showsVat("sale");
  const { subtotal, tax: iva, total } = purchaseTotals(items, taxRate);
  const pagado   = money.sum(payments.map((pay) => pay.amount));
  const balance  = money.sub(total, pagado);
  const createdAtLabel = sale ? format(new Date(sale._creationTime), "dd/MM/yyyy") : "";
  const number = docLabel("VTA", sale?.number);
  // Factura emitida o en camino: la venta ya no se reabre, no cambia ni se elimina
  const isFacturada = sale?.facturacionStatus === "enviada" || sale?.facturacionStatus === "enviando";
  const isCancelled = sale?.status === "Cancelada";
  const editable = sale?.status === "Pendiente" && !isFacturada;
  // Solo se borra lo que no movió nada; lo demás se anula y queda como constancia
  const canDelete = !isFacturada && items.length === 0 && payments.length === 0;
  const canChangeClient = !isCancelled && !isFacturada;
  const editingItem = items.find((i) => i.id === editingItemId) ?? null;
  const target = sale ? { entityId: sale._id, entityType: "sale" as const, orgId: sale.orgId, items, taxRate: sale.taxRate } : null;

  const handleStatusChange = async (newStatus: "Pendiente" | "Completada" | "Cancelada") => {
    if (!sale) return;
    try {
      await updateStatus({ id: sale._id, status: newStatus });
      toastManager.add({ type: "success", title: "Estado actualizado", description: `Venta marcada como ${newStatus}.` });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo actualizar el estado", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  const saveChange = async (change: Parameters<typeof changeItems>[0]["change"]) => {
    if (!sale) return;
    try {
      await changeItems({ id: sale._id, change });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo guardar el cambio", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  const handleRemoveItem = (itemId: string) => saveChange({ op: "remove", id: itemId });
  const handleQuantitySubmit = (itemId: string, quantity: number) => saveChange({ op: "update", id: itemId, quantity });
  const handleUnitPriceSubmit = (itemId: string, unitPrice: number) => saveChange({ op: "update", id: itemId, unitPrice });

  const handleClientChange = async (choice: ClientChoice) => {
    if (!sale) return;
    try {
      await updateClient({ id: sale._id, ...choice });
      setChangingClient(false);
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo cambiar el cliente", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  // Lo que queda por hacer a mano al anular, y lo que sigue pendiente después
  const pending = [
    pagado > 0 ? `Devuelve ${money.format(pagado)} al cliente y registra la salida en Caja diaria o Bancos. El sistema no registra la devolución automáticamente.` : null,
    isFacturada ? "Anula la factura en el SRI o emite una nota de crédito: sigue vigente." : null,
  ].filter((text): text is string => text !== null);

  return (
    <Drawer position="right" open={open} onOpenChange={handleOpenChange}>
      <DrawerPopup variant="straight" className={`w-full border-s-0 sm:max-w-3xl ${editingClient || creatingClient ? "pointer-events-none !opacity-0" : ""}`}>
        {/* Franja del color del estado actual */}
        <div className={`absolute inset-x-0 top-0 z-10 h-1 ${SALE_ACCENT[sale?.status ?? "Pendiente"] ?? "bg-muted-foreground"}`} aria-hidden="true" />

        <DrawerHeader className="gap-1 px-6 pb-3 pt-4">
          <div className="flex items-center gap-3">
            <OrderStatusProgress
              status={sale?.status ?? "Pendiente"}
              steps={SALE_STEPS}
              labels={{ Pendiente: "Pendiente", Completada: "Completada" }}
              cancelledText="Venta anulada: ya no admite cambios."
              accents={SALE_ACCENT}
              className="flex-1"
              onStepClick={sale?.status === "Completada" && !isFacturada ? () => setConfirm("reopen") : undefined}
            />
            <DrawerClose render={<Button type="button" variant="ghost" size="icon" aria-label="Cerrar panel" className="text-muted-foreground" />}>
              <CloseIcon className="size-5" />
            </DrawerClose>
          </div>
          {sale && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <DrawerTitle className="flex items-center gap-2 text-lg text-foreground">
                {number}
                {isFacturada && <Badge variant="success">{sale.facturacionLabel ?? "Facturado"}</Badge>}
              </DrawerTitle>
              {canChangeClient ? (
                <Button type="button" variant="outline" size="xs" className="gap-1.5" onClick={() => setChangingClient(true)} aria-label={`Cambiar cliente: ${sale.clientName}`}>
                  <UserIcon className="size-3.5" />
                  <span className="max-w-48 truncate font-medium text-foreground">{sale.clientName}</span>
                  <PencilIcon className="size-3.5" />
                </Button>
              ) : (
                <span className="flex items-center gap-1">
                  <UserIcon className="h-3.5 w-3.5" />
                  <span className="font-medium text-foreground">{sale.clientName}</span>
                </span>
              )}
              <span>Creada el {createdAtLabel}</span>
            </div>
          )}
        </DrawerHeader>

        {isCancelled && pending.length > 0 && (
          <div className="px-6 pb-3">
            <Alert variant="warning">
              <AlertDescription>{pending.map((text) => <p key={text}>{text}</p>)}</AlertDescription>
            </Alert>
          </div>
        )}

        {sale && target ? (
          <Tabs value={tab} onValueChange={(value) => setTab(value as string)} className="flex min-h-0 flex-1 flex-col gap-0">
            <TabsList variant="underline" className="w-full shrink-0 justify-start bg-muted/72 px-4 *:data-active:font-semibold">
              <TabsTab value="productos" className="grow-0">
                Productos
                <Badge variant="secondary" size="sm" className="tabular-nums">{items.length}</Badge>
              </TabsTab>
              <TabsTab value="pagos" className="grow-0">
                Pagos
                <Badge variant={balance <= 0 && total > 0 ? "success" : "secondary"} size="sm" className="tabular-nums">
                  {payments.length}
                </Badge>
              </TabsTab>
              <TabsTab value="historial" className="grow-0">Historial</TabsTab>
            </TabsList>

            <TabsPanel value="productos" className="flex min-h-0 flex-col">
              <DrawerPanel scrollFade={false} className="w-0 min-w-full space-y-4 !pt-4">
                <ItemSearchBar target={target} disabled={!editable || editingItem !== null} inputRef={searchInputRef}>
                  {editingItem ? (
                    editingItem.inventoryId ? (
                      <InventoryItemEditor
                        key={editingItem.id}
                        target={target}
                        item={editingItem}
                        onClose={() => setEditingItemId(null)}
                        onRemove={handleRemoveItem}
                      />
                    ) : (
                      <CustomItemEditor
                        key={editingItem.id}
                        target={target}
                        item={editingItem}
                        onClose={() => setEditingItemId(null)}
                        onRemove={handleRemoveItem}
                      />
                    )
                  ) : items.length === 0 ? (
                    <p className="rounded-lg border border-dashed bg-muted/20 py-8 text-center text-sm text-muted-foreground">
                      Aún no hay productos en esta venta.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex justify-end">
                        <VatToggle pressed={showVat} onPressedChange={(next) => setShowsVat("sale", next)} />
                      </div>
                      <LineItemsTable
                        className="[&_th]:font-semibold [&_th]:text-foreground/80"
                        items={items}
                        editable={editable}
                        onItemClick={editable ? (item) => setEditingItemId(item.id) : undefined}
                        onRemoveItem={editable ? handleRemoveItem : undefined}
                        onQuantitySubmit={editable ? handleQuantitySubmit : undefined}
                        onUnitPriceSubmit={editable ? handleUnitPriceSubmit : undefined}
                        getPricePrefix={(item) => <ItemKindIcon kind={itemKind(item)} />}
                        getDescriptionBadge={(item) => {
                          const zero = item.vat === "cero";
                          const label = `IVA ${zero ? 0 : taxRate}%`;
                          if (!editable) return zero ? <Badge variant="outline" size="sm">{label}</Badge> : null;
                          return (
                            <Badge
                              size="sm"
                              variant={zero ? "warning" : "outline"}
                              className="cursor-pointer"
                              render={<button type="button" />}
                              title={zero ? `Cambiar a IVA ${taxRate}%` : "Cambiar a IVA 0%"}
                              onClick={(event) => {
                                // La fila abre el editor: este toque solo cambia el IVA
                                event.stopPropagation();
                                void saveChange({ op: "update", id: item.id, vat: zero ? "iva" : "cero" });
                              }}
                            >
                              {label}
                            </Badge>
                          );
                        }}
                        getUnitPrice={(item) => item.unitPrice}
                        getTotal={(item) => item.total}
                        vatRateOf={showVat ? (item) => (item.vat === "cero" ? 0 : taxRate) : undefined}
                      />
                    </div>
                  )}
                </ItemSearchBar>
              </DrawerPanel>
            </TabsPanel>

            <TabsPanel value="historial" className="flex min-h-0 flex-col">
              <DrawerPanel className="overflow-y-auto !pt-4">
                <DocumentActivity orgId={sale.orgId} refId={sale._id} />
              </DrawerPanel>
            </TabsPanel>

            <TabsPanel value="pagos" className="flex min-h-0 flex-col">
              <DrawerPanel className="overflow-y-auto !pt-4">
                <OrderPaymentsPanel entityId={sale._id} entityType="sale" payments={payments} saldo={balance} readOnly={isCancelled} />
              </DrawerPanel>
            </TabsPanel>
          </Tabs>
        ) : (
          <div className="flex flex-1 items-center justify-center py-16 text-sm text-muted-foreground">Cargando venta...</div>
        )}

        {sale && (
          <DrawerFooter className="border-t py-3">
            <FinancialSummaryFooter layout="inline" showTax subtotal={subtotal} iva={iva} balance={balance} taxRate={taxRate}>
              {(!isCancelled || canDelete) && (
                <Menu>
                  <MenuTrigger render={<Button type="button" variant="ghost" size="icon" aria-label="Más acciones" className="text-muted-foreground" />}>
                    <MoreHorizontalIcon className="size-5" />
                  </MenuTrigger>
                  <MenuPopup align="start" side="top">
                    {!isCancelled && (
                      <MenuItem onClick={() => setConfirm("cancel")}>
                        <CloseIcon /> Anular venta
                      </MenuItem>
                    )}
                    {canDelete && isManager && (
                      <MenuItem variant="destructive" onClick={() => setConfirm("delete")}>
                        <TrashIcon /> Eliminar venta
                      </MenuItem>
                    )}
                  </MenuPopup>
                </Menu>
              )}

              <div className="w-28">
                {/* Un solo botón: el menú ofrece A4 y ticket */}
                <PrintTemplateButton kind="venta" id={String(sale._id)} label="Imprimir" variant={editable ? "outline" : "default"} />
              </div>

              <FacturarButton
                  canEmit={sale.status === "Completada"}
                  orgId={sale.orgId}
                  sourceType="venta"
                  sourceId={sale._id}
                  label={`Venta ${number}`}
                  summary={[
                    { label: "Total", value: money.format(total) },
                  ]}
                  payments={payments}
                  balance={balance}
                  onEditingClient={setEditingClient}
                />

              {editable && (
                <Button
                  type="button"
                  className={COMPLETE_ACTION}
                  onClick={() => handleStatusChange("Completada")}
                  disabled={money.compare(balance, 0) > 0 || items.length === 0}
                  title={items.length === 0 ? "Añade al menos un producto o servicio" : money.compare(balance, 0) > 0 ? "Registra el pago completo para completar la venta" : undefined}
                >
                  <CheckCircleIcon className="h-4 w-4" />
                  Completar →
                </Button>
              )}
            </FinancialSummaryFooter>
          </DrawerFooter>
        )}

        <Dialog open={changingClient} onOpenChange={setChangingClient}>
          <DialogPopup className={`sm:max-w-md ${creatingClient ? "pointer-events-none !opacity-0" : ""}`}>
            <DialogHeader>
              <DialogTitle>Cambiar cliente</DialogTitle>
            </DialogHeader>
            <DialogPanel>
              {changingClient && <ClientPicker onPick={handleClientChange} onCreating={setCreatingClient} />}
            </DialogPanel>
          </DialogPopup>
        </Dialog>

        <AlertDialog open={confirm !== null} onOpenChange={(next) => !next && setConfirm(null)}>
          <AlertDialogPopup>
            <AlertDialogHeader>
              <AlertDialogTitle>{confirm === "delete" ? "¿Eliminar venta?" : confirm === "reopen" ? "¿Regresar a Pendiente?" : "¿Anular venta?"}</AlertDialogTitle>
              <AlertDialogDescription>
                {confirm === "delete"
                  ? "Esta acción es irreversible. Se eliminará el registro junto con todos sus ítems y pagos."
                  : confirm === "reopen"
                    ? "La venta volverá a «Pendiente» y se podrá editar de nuevo."
                    : ["La venta quedará anulada y los productos de inventario volverán al almacén.", ...pending].join(" ")}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogClose render={<Button variant="ghost" type="button">Regresar</Button>} />
              <AlertDialogClose
                render={<Button variant={confirm === "reopen" ? "default" : "destructive"} type="button">{confirm === "delete" ? "Sí, eliminar" : confirm === "reopen" ? "Sí, regresar" : "Sí, anular"}</Button>}
                onClick={async () => {
                  if (!sale) return;
                  try {
                    if (confirm === "delete") {
                      await removeSale({ id: sale._id });
                      toastManager.add({ type: "success", title: "Venta eliminada", description: "La venta se eliminó correctamente." });
                      handleOpenChange(false);
                    } else if (confirm === "reopen") {
                      await updateStatus({ id: sale._id, status: "Pendiente" });
                    } else {
                      await updateStatus({ id: sale._id, status: "Cancelada" });
                      toastManager.add({ type: "success", title: "Venta anulada" });
                    }
                  } catch (error) {
                    toastManager.add({ type: "error", title: "Error", description: errorMessage(error, "No se pudo completar la acción.") });
                  }
                  setConfirm(null);
                }}
              />
            </AlertDialogFooter>
          </AlertDialogPopup>
        </AlertDialog>
      </DrawerPopup>
    </Drawer>
  );
}
