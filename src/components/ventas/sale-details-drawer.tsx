"use client";

import { useEffect, useRef, useState } from "react";
import { format } from "date-fns";
import { useMutation, useQuery } from "convex/react";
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
import {
  Cancel01Icon,
  CheckmarkCircle01Icon,
  Delete02Icon,
  MoreHorizontalIcon,
  UserIcon,
} from "hugeicons-react";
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
import { DatilInvoiceModal } from "@/components/facturacion/datil-invoice-modal";
import { LineItemsTable } from "@/components/ui/line-items-table";
import { PrintTemplateButton } from "@/components/documentos/print-template-button";
import * as money from "@convex/lib/money";

type SaleDoc = Doc<"sales">;

interface SaleDetailsDrawerProps {
  sale: SaleDoc | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SaleDetailsDrawer({ sale, open, onOpenChange }: SaleDetailsDrawerProps) {
  const updateStatus  = useMutation(api.sales.updateStatus);
  const updateItems   = useMutation(api.sales.updateItems);
  const removeSale    = useMutation(api.sales.remove);
  const settings = useQuery(api.organizations.settings, sale?.orgId ? { orgId: sale.orgId } : "skip");

  const [tab, setTab] = useState("productos");
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"cancel" | "delete" | "reopen" | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Atajo "A": enfoca el buscador de productos
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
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
  const taxRate  = settings?.taxRate ?? 15;
  const { subtotal, tax: iva, total } = money.withTax(money.sum(items.map((item) => item.total)), taxRate);
  const pagado   = money.sum(payments.map((pay) => pay.amount));
  const balance  = money.sub(total, pagado);
  const createdAtLabel = sale ? format(new Date(sale._creationTime), "dd/MM/yyyy") : "";
  const isFacturada = sale?.facturacionStatus === "enviada";
  const editable = sale?.status === "Pendiente";
  const editingItem = items.find((i) => i.id === editingItemId) ?? null;
  const target = sale ? { entityId: sale._id, entityType: "sale" as const, orgId: sale.orgId, items } : null;

  const handleStatusChange = async (newStatus: "Pendiente" | "Completada" | "Cancelada") => {
    if (!sale) return;
    try {
      await updateStatus({ id: sale._id, status: newStatus });
      toastManager.add({ type: "success", title: "Estado actualizado", description: `Venta marcada como ${newStatus}.` });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo actualizar el estado", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  const handleRemoveItem = async (itemId: string) => {
    if (!sale) return;
    const updatedItems = items.filter((i) => i.id !== itemId);
    try {
      await updateItems({ id: sale._id, items: updatedItems });
    } catch {
      toastManager.add({ type: "error", title: "Error", description: "No se pudo eliminar el item." });
    }
  };

  const handleQuantitySubmit = async (itemId: string, quantity: number) => {
    if (!sale) return;
    const updatedItems = items.map((item) =>
      item.id === itemId ? { ...item, quantity, total: quantity * item.unitPrice } : item,
    );
    try {
      await updateItems({ id: sale._id, items: updatedItems });
    } catch {
      toastManager.add({ type: "error", title: "Error", description: "No se pudo actualizar la cantidad." });
    }
  };

  const handleUnitPriceSubmit = async (itemId: string, unitPrice: number) => {
    if (!sale) return;
    const updatedItems = items.map((item) =>
      item.id === itemId ? { ...item, unitPrice, total: item.quantity * unitPrice } : item,
    );
    try {
      await updateItems({ id: sale._id, items: updatedItems });
    } catch {
      toastManager.add({ type: "error", title: "Error", description: "No se pudo actualizar el precio." });
    }
  };

  return (
    <Drawer position="right" open={open} onOpenChange={handleOpenChange}>
      <DrawerPopup variant="straight" className="w-full sm:max-w-3xl">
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
              <Cancel01Icon className="size-5" />
            </DrawerClose>
          </div>
          {sale && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <DrawerTitle className="flex items-center gap-2 text-lg text-foreground">
                Venta #{sale.number}
                {isFacturada && <Badge variant="success">{sale.facturacionLabel ?? "Facturado"}</Badge>}
              </DrawerTitle>
              <span className="flex items-center gap-1">
                <UserIcon className="h-3.5 w-3.5" />
                <span className="font-medium text-foreground">{sale.clientName}</span>
              </span>
              <span>Creada el {createdAtLabel}</span>
            </div>
          )}
        </DrawerHeader>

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
            </TabsList>

            <TabsPanel value="productos" className="flex min-h-0 flex-col">
              <DrawerPanel className="space-y-4 overflow-y-auto !pt-4">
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
                    <LineItemsTable
                      className="[&_th]:font-semibold [&_th]:text-foreground/80"
                      items={items}
                      editable={editable}
                      onItemClick={editable ? (item) => setEditingItemId(item.id) : undefined}
                      onRemoveItem={editable ? handleRemoveItem : undefined}
                      onQuantitySubmit={editable ? handleQuantitySubmit : undefined}
                      onUnitPriceSubmit={editable ? handleUnitPriceSubmit : undefined}
                      getPricePrefix={(item) => <ItemKindIcon kind={itemKind(item)} />}
                      getUnitPrice={(item) => item.unitPrice}
                      getTotal={(item) => item.total}
                    />
                  )}
                </ItemSearchBar>
              </DrawerPanel>
            </TabsPanel>

            <TabsPanel value="pagos" className="flex min-h-0 flex-col">
              <DrawerPanel className="overflow-y-auto !pt-4">
                {sale.status === "Cancelada" ? (
                  <p className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
                    Venta anulada: no se pueden registrar pagos.
                  </p>
                ) : (
                  <OrderPaymentsPanel entityId={sale._id} entityType="sale" payments={payments} saldo={balance} layout="inline" />
                )}
              </DrawerPanel>
            </TabsPanel>
          </Tabs>
        ) : (
          <div className="flex flex-1 items-center justify-center py-16 text-sm text-muted-foreground">Cargando venta...</div>
        )}

        {sale && (
          <DrawerFooter className="border-t py-3">
            <FinancialSummaryFooter layout="inline" showTax subtotal={subtotal} iva={iva} balance={balance} taxRate={taxRate}>
              <Menu>
                <MenuTrigger render={<Button type="button" variant="ghost" size="icon" aria-label="Más acciones" className="text-muted-foreground" />}>
                  <MoreHorizontalIcon className="size-5" />
                </MenuTrigger>
                <MenuPopup align="start" side="top">
                  {sale.status === "Pendiente" && (
                    <MenuItem onClick={() => setConfirm("cancel")}>
                      <Cancel01Icon /> Anular venta
                    </MenuItem>
                  )}
                  <MenuItem variant="destructive" onClick={() => setConfirm("delete")}>
                    <Delete02Icon /> Eliminar venta
                  </MenuItem>
                </MenuPopup>
              </Menu>

              <div className="w-28">
                {/* Un solo botón: el selector ofrece las plantillas de venta y de ticket */}
                <PrintTemplateButton kind="venta" alsoKinds={["ticket"]} id={String(sale._id)} orgId={String(sale.orgId)} label="Imprimir" variant={editable ? "outline" : "default"} />
              </div>

              {sale.status === "Completada" && (
                <DatilInvoiceModal
                  orgId={sale.orgId}
                  sourceType="venta"
                  sourceId={sale._id}
                  label={`Venta #${sale.number ?? "S/N"}`}
                  title="Enviar venta a facturar"
                  summary={[
                    { label: "Cliente", value: sale.clientName },
                    { label: "Total", value: money.format(total) },
                    { label: "Pagado", value: money.format(pagado) },
                    { label: "Saldo", value: money.format(balance) },
                  ]}
                  trigger={<Button>Facturar</Button>}
                />
              )}

              {editable && (
                <Button
                  type="button"
                  className={COMPLETE_ACTION}
                  onClick={() => handleStatusChange("Completada")}
                  disabled={money.compare(balance, 0) > 0 || items.length === 0}
                  title={money.compare(balance, 0) > 0 ? "Registra el pago completo para completar la venta" : undefined}
                >
                  <CheckmarkCircle01Icon className="h-4 w-4" />
                  Completar →
                </Button>
              )}
            </FinancialSummaryFooter>
          </DrawerFooter>
        )}

        <AlertDialog open={confirm !== null} onOpenChange={(next) => !next && setConfirm(null)}>
          <AlertDialogPopup>
            <AlertDialogHeader>
              <AlertDialogTitle>{confirm === "delete" ? "¿Eliminar venta?" : confirm === "reopen" ? "¿Regresar a Pendiente?" : "¿Anular venta?"}</AlertDialogTitle>
              <AlertDialogDescription>
                {confirm === "delete"
                  ? "Esta acción es irreversible. Se eliminará el registro junto con todos sus ítems y pagos."
                  : confirm === "reopen"
                    ? "La venta volverá a «Pendiente» y se podrá editar de nuevo."
                    : "La venta quedará anulada y los productos de inventario volverán al almacén."}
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
                      toastManager.add({ type: "success", title: "Venta eliminada", description: "La venta ha sido borrada exitosamente." });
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
