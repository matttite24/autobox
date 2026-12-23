"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertDialog, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { LineItemsTable } from "@/components/ui/line-items-table";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { PurchaseCreditDialog } from "@/components/compras/purchase-credit-dialog";
import { PurchasePaymentDialog } from "@/components/compras/purchase-payment-dialog";
import { emptyPaymentDraft, type PaymentDraft } from "@/components/compras/payment-method-fields";
import { allocateInstallments, nextInstallment, planIssue, type InstallmentState } from "@convex/lib/installments";
import { PurchaseDetailsDialog } from "@/components/compras/purchase-details-dialog";
import { documentLabel } from "@/lib/purchase-document";
import { PurchaseLoadDialog } from "@/components/compras/purchase-load-dialog";
import { InventoryForm } from "@/components/inventario/inventory-form";
import { PurchaseItemAdder } from "@/components/compras/purchase-item-adder";
import { PurchasePaymentsPanel } from "@/components/compras/purchase-payments-panel";
import { useOrg } from "@/components/providers/org-provider";
import { ArrowLeft01Icon, Delete01Icon, PackageAddIcon, PackageReceiveIcon, CreditCardIcon, PencilEdit01Icon } from "hugeicons-react";
import { cn } from "@/lib/utils";
import * as money from "@convex/lib/money";
import { purchaseTotals } from "@convex/lib/purchaseTax";

const DAY = 24 * 60 * 60 * 1000;
const date = (timestamp: number) => new Date(timestamp).toLocaleDateString("es-EC", { day: "2-digit", month: "short", year: "numeric" });

function Row({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={strong ? "font-semibold tabular-nums" : "tabular-nums"}>{value}</dd>
    </div>
  );
}

function Inline({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}

export default function PurchaseClientPage() {
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { orgId } = useOrg();
  const purchase = useQuery(api.purchases.getById, { id: id as Id<"purchases"> });
  const settings = useQuery(api.organizations.settings, orgId ? { orgId } : "skip");
  const closePurchase = useMutation(api.purchases.closePurchase);
  const cancelPurchase = useMutation(api.purchases.cancel);
  const removePurchase = useMutation(api.purchases.remove);
  const updateItems = useMutation(api.purchases.updateItems);
  const setCreditPlan = useMutation(api.purchases.setCreditPlan);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [creditOpen, setCreditOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [payInitial, setPayInitial] = useState<PaymentDraft>(() => emptyPaymentDraft());
  const [now] = useState(() => Date.now());

  const fail = (title: string, error: unknown) => toastManager.add({ type: "error", title, description: errorMessage(error, "Inténtalo de nuevo.") });

  const back = (
    <Button variant="ghost" size="sm" render={<Link href="/compras" />}>
      <ArrowLeft01Icon className="size-4" />
      Compras
    </Button>
  );

  if (purchase === undefined) {
    return (
      <div className="flex h-full flex-col">
        <AppHeader title="Compra" actions={back} />
        <main className="space-y-4 p-6"><Skeleton className="h-10 w-1/3" /><Skeleton className="h-64 w-full" /></main>
      </div>
    );
  }
  if (purchase === null) {
    return (
      <div className="flex h-full flex-col">
        <AppHeader title="Compra" actions={back} />
        <main className="p-6 text-sm text-muted-foreground">Esta compra no existe o fue eliminada.</main>
      </div>
    );
  }

  const supplier = purchase.supplierData;
  const items = purchase.items ?? [];
  const payments = purchase.payments ?? [];
  const taxRate = settings?.taxRate ?? 15;
  const zeroTaxRate = settings?.zeroTaxRate ?? 0;
  const { subtotal, tax, total, zeroBase } = purchaseTotals(items, taxRate, zeroTaxRate);
  const paid = money.sum(payments.map((payment) => payment.amount));
  const balance = money.sub(total, paid);
  const isDraft = purchase.status === "Borrador";
  const isCanceled = purchase.status === "Cancelada";
  const isReceived = purchase.status === "Recibida";
  const isCredit = purchase.paymentTerms === "Credito";
  const schedule = isCredit && purchase.installments ? allocateInstallments(purchase.installments, paid, now) : [];
  const next = nextInstallment(schedule);
  const overdueAmount = money.sum(schedule.filter((i) => i.status === "Vencida").map((i) => i.balance));
  const overdue = isReceived && overdueAmount > 0;
  const planProblem = isCredit ? planIssue(purchase.installments, total) : undefined;
  const termsLabel = isCredit ? "Crédito" : paid > 0 && balance > 0 ? "Pago parcial" : "Contado";
  const canEditTerms = !isCanceled && purchase.paymentStatus !== "Pagado";
  const daysUntil = (timestamp: number) => Math.ceil((timestamp - now) / DAY);
  const daysText = (timestamp: number) => {
    const days = daysUntil(timestamp);
    return days > 0 ? `en ${days} ${days === 1 ? "día" : "días"}` : days === 0 ? "hoy" : `hace ${Math.abs(days)} ${Math.abs(days) === 1 ? "día" : "días"}`;
  };

  const chooseTerms = async (terms: "Contado" | "Credito") => {
    if (terms === "Credito") return setCreditOpen(true);
    if (!isCredit) return;
    try {
      await setCreditPlan({ id: purchase._id, terms: "Contado" });
      toastManager.add({ type: "success", title: "Compra al contado", description: "Se quitó el plan de crédito." });
    } catch (error) {
      fail("No se pudo cambiar el tipo de compra", error);
    }
  };

  const openPayment = (installment?: InstallmentState) => {
    const target = installment ?? next;
    setPayInitial({
      ...emptyPaymentDraft(target ? target.balance : balance > 0 ? balance : ""),
      method: target?.method ?? "Efectivo",
    });
    setPayOpen(true);
  };

  const saveItems = async (next: typeof items, title: string) => {
    try {
      await updateItems({ id: purchase._id, items: next });
    } catch (error) {
      fail(title, error);
    }
  };

  const receive = async () => {
    try {
      await closePurchase({ id: purchase._id });
      toastManager.add({ type: "success", title: "Compra cargada", description: "El inventario se actualizó con los ítems." });
      setReceiveOpen(false);
    } catch (error) {
      fail("No se pudo cargar la compra", error);
    }
  };

  const cancel = async () => {
    try {
      await cancelPurchase({ id: purchase._id });
      toastManager.add({ type: "success", title: "Compra anulada" });
    } catch (error) {
      fail("No se pudo anular", error);
    }
    setConfirmOpen(false);
  };

  const remove = async () => {
    try {
      await removePurchase({ id: purchase._id });
      toastManager.add({ type: "success", title: "Compra eliminada" });
      router.replace("/compras");
    } catch (error) {
      fail("No se pudo eliminar", error);
      setConfirmOpen(false);
    }
  };

  const statusBadge = (
    <Badge variant={isCanceled ? "error" : isDraft ? "warning" : "success"}>{isReceived ? "Cargada" : purchase.status}</Badge>
  );
  const payBadge = isReceived && (
    <Badge variant={purchase.paymentStatus === "Pagado" ? "success" : purchase.paymentStatus === "Parcial" ? "warning" : overdue ? "error" : "secondary"}>
      {purchase.paymentStatus}
    </Badge>
  );

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
      <AppHeader
        title={`Compra · ${documentLabel(purchase.documentType, purchase.number)}`}
        mobileTitle="Compra"
        stacked
        actions={
          <div className="flex items-center gap-2">
            {back}
            {isDraft && (
              <Button variant="ghost" size="icon-sm" aria-label="Editar datos de la compra" title="Editar datos de la compra" className="text-muted-foreground" onClick={() => setEditOpen(true)}>
                <PencilEdit01Icon className="size-4" />
              </Button>
            )}
            {isDraft && (
              <Button size="sm" variant="success" disabled={items.length === 0} onClick={() => setReceiveOpen(true)}>
                <PackageReceiveIcon className="size-4" />
                Cargar compra
              </Button>
            )}
          </div>
        }
        filters={
          <div className="flex min-w-0 items-center gap-4 text-sm">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold text-muted-foreground">
              {purchase.supplierName[0]?.toUpperCase()}
            </span>
            <span className="shrink-0 font-semibold">{purchase.supplierName}</span>
            {supplier?.documentId && <span className="shrink-0 text-muted-foreground">RUC/CI {supplier.documentId}</span>}
            {supplier?.phone && <a href={`tel:${supplier.phone}`} className="shrink-0 text-muted-foreground hover:text-foreground">{supplier.phone}</a>}
            {supplier?.email && <a href={`mailto:${supplier.email}`} className="shrink-0 text-muted-foreground hover:text-foreground">{supplier.email}</a>}
            {supplier?.address && <span className="max-w-64 truncate text-muted-foreground" title={supplier.address}>{supplier.address}</span>}
            {!supplier && <span className="text-muted-foreground">Proveedor sin ficha</span>}
          </div>
        }
        view={
          isDraft ? (
            <InventoryForm
              defaults={{ supplierIds: [purchase.supplierId], supplier: purchase.supplierName, quantity: 0 }}
              trigger={
                <Button variant="outline" size="sm" className="shrink-0">
                  <PackageAddIcon className="size-4" />
                  <span className="hidden sm:inline">Nuevo producto</span>
                </Button>
              }
            />
          ) : undefined
        }
      />

      {/* Resumen de la compra (sin importes): franja de ancho completo bajo el header, como la del proveedor */}
      <section aria-label="Resumen de la compra" className="shrink-0 space-y-3 border-b bg-background px-4 py-3 sm:px-6">
        <dl className="flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
          <Inline label="Tipo de compra" value={termsLabel} />
          <Inline label="Estado" value={<span className="flex gap-1.5">{statusBadge}{payBadge}</span>} />
          <Inline label="Documento" value={documentLabel(purchase.documentType, purchase.number)} />
          <Inline label="Fecha de compra" value={date(purchase.issueDate)} />
          {purchase.receivedAt && <Inline label="Cargada" value={date(purchase.receivedAt)} />}
          <Inline label="Ítems" value={items.length} />
        </dl>

      </section>

      <main className="flex-1 overflow-y-auto bg-muted/10 p-4 sm:p-6">
        <div className="mx-auto w-full max-w-[96rem]">
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
          {/* 2 · Ítems y buscador */}
          <section className="min-w-0">
            <h2 className="mb-4 text-base font-semibold">Ítems de la compra</h2>
            {isDraft && <div className="mb-4"><PurchaseItemAdder purchase={purchase} /></div>}
            {items.length === 0 ? (
              <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
                {isDraft ? "Agrega los productos con el buscador de arriba." : "Esta compra no tiene ítems."}
              </p>
            ) : (
              <LineItemsTable
                items={items}
                editable={isDraft}
                onRemoveItem={isDraft ? (itemId) => saveItems(items.filter((item) => item.id !== itemId), "No se pudo quitar el ítem") : undefined}
                onQuantitySubmit={isDraft ? (itemId, quantity) => saveItems(items.map((item) => (item.id === itemId ? { ...item, quantity, total: money.mul(item.unitCost, quantity) } : item)), "No se pudo cambiar la cantidad") : undefined}
                onUnitPriceSubmit={isDraft ? (itemId, unitCost) => saveItems(items.map((item) => (item.id === itemId ? { ...item, unitCost, total: money.mul(unitCost, item.quantity) } : item)), "No se pudo cambiar el costo") : undefined}
                priceLabel="Costo"
                getUnitPrice={(item) => item.unitCost}
                getTotal={(item) => item.total}
              />
            )}
            {isDraft && <p className="mt-4 text-xs text-muted-foreground">Borrador: el inventario no cambia hasta que cargues la compra.</p>}
          </section>

          {/* 3 · Totales y pagos */}
          <aside className="min-w-0 space-y-6">
            <section className="rounded-xl border bg-card p-5">
              <h2 className="mb-2 text-base font-semibold">Totales</h2>
              <dl className="divide-y divide-border">
                <Row label="Subtotal" value={money.format(subtotal)} />
                {zeroBase > 0 && <Row label={`Base IVA ${zeroTaxRate}%`} value={money.format(zeroBase)} />}
                <Row label={`IVA ${taxRate}%`} value={money.format(tax)} />
                <Row label="Total" value={money.format(total)} strong />
                <Row label="Pagado" value={money.format(paid)} />
                <Row label="Saldo" value={<span className={balance > 0 ? "text-foreground" : "text-success-foreground"}>{money.format(Math.max(0, balance))}</span>} strong />
              </dl>
            </section>

            {/* Crédito: solo se muestra el detalle si se registró un plan */}
            <section className="rounded-xl border bg-card p-5">
              <h2 className="mb-1 text-base font-semibold">Crédito</h2>
              {isCredit ? (
                <div className="space-y-3">
                  {planProblem ? (
                    <div className="space-y-2 rounded-lg border border-warning/40 bg-warning/8 p-3">
                      <p className="text-xs font-medium text-warning-foreground">{planProblem}</p>
                      {canEditTerms && <Button size="sm" variant="outline" onClick={() => setCreditOpen(true)}>{purchase.installments?.length ? "Ajustar plan" : "Definir plan de cuotas"}</Button>}
                    </div>
                  ) : (
                    <>
                      <div className={cn("rounded-lg px-3 py-2.5", !isReceived ? "bg-muted" : balance <= 0 ? "bg-success/8" : overdue ? "bg-destructive/8" : "bg-success/8")}>
                        <p className={cn("text-sm font-semibold", !isReceived ? "text-foreground" : balance <= 0 ? "text-success-foreground" : overdue ? "text-destructive-foreground" : "text-success-foreground")}>
                          {!isReceived ? "Plan definido" : balance <= 0 ? "Pagada" : overdue ? `Vencida ${money.format(overdueAmount)}` : "Al día"}
                        </p>
                        {next && (
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            Próximo pago: cuota {next.index} de {schedule.length} · <span className="font-medium tabular-nums text-foreground">{money.format(next.balance)}</span> · {date(next.dueDate)} ({daysText(next.dueDate)})
                          </p>
                        )}
                      </div>
                      <ol className="space-y-2">
                        {schedule.map((installment) => (
                          <li key={installment.id} className="flex items-center justify-between gap-3 rounded-md border px-2.5 py-2 text-xs">
                            <span className="min-w-0">
                              <span className="block font-medium">Cuota {installment.index} · {date(installment.dueDate)}</span>
                              <span className="block text-muted-foreground">{installment.method}</span>
                            </span>
                            <span className="flex shrink-0 flex-col items-end gap-1">
                              <span className="font-medium tabular-nums">{money.format(installment.amount)}</span>
                              {installment.status === "Pagada" ? (
                                <Badge variant="success" size="sm">Pagada</Badge>
                              ) : isReceived && installment.id === next?.id ? (
                                <Button size="xs" variant={installment.status === "Vencida" ? "destructive" : "outline"} onClick={() => openPayment(installment)}>
                                  {installment.status === "Parcial" ? "Completar" : "Pagar"}
                                </Button>
                              ) : (
                                <Badge variant={installment.status === "Vencida" ? "error" : installment.status === "Parcial" ? "warning" : "secondary"} size="sm">{installment.status}</Badge>
                              )}
                            </span>
                          </li>
                        ))}
                      </ol>
                      {canEditTerms && <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setCreditOpen(true)}>Editar plan</Button>}
                    </>
                  )}

                  {canEditTerms && (
                    <Button size="sm" variant="ghost" className="w-full text-muted-foreground" onClick={() => chooseTerms("Contado")}>
                      Quitar crédito
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    {termsLabel === "Pago parcial"
                      ? "Esta compra tiene pagos parciales y no tiene un plan de crédito."
                      : "Esta compra es al contado. Si el proveedor da plazo, registra el crédito con sus cuotas y fechas."}
                  </p>
                  {canEditTerms && (
                    <Button variant="outline" className="w-full" onClick={() => setCreditOpen(true)}>
                      <CreditCardIcon className="size-4" />
                      Registrar crédito
                    </Button>
                  )}
                </div>
              )}
            </section>

            <section className="rounded-xl border bg-card p-5">
              <h2 className="mb-4 text-base font-semibold">Pagos</h2>
              <PurchasePaymentsPanel
                purchase={purchase}
                balance={balance}
                disabledReason={isCanceled ? "La compra está anulada." : isDraft ? "Carga la compra para poder registrar pagos." : undefined}
                onAdd={() => openPayment()}
              />
            </section>

            <Button variant="destructive-outline" className="w-full" onClick={() => setConfirmOpen(true)}>
              <Delete01Icon className="size-4" />
              {isCanceled ? "Eliminar compra" : "Anular o eliminar compra"}
            </Button>
          </aside>
          </div>
        </div>
      </main>

      <PurchaseLoadDialog purchase={purchase} open={receiveOpen} onOpenChange={setReceiveOpen} onConfirm={receive} blocker={planProblem ? `Plan de crédito incompleto: ${planProblem}` : undefined} />
      <PurchaseDetailsDialog open={editOpen} onOpenChange={setEditOpen} purchase={purchase} />
      <PurchaseCreditDialog purchase={purchase} total={total} open={creditOpen} onOpenChange={setCreditOpen} />
      <PurchasePaymentDialog purchase={purchase} balance={balance} open={payOpen} onOpenChange={setPayOpen} initial={payInitial} title={next ? `Pagar cuota ${next.index}` : "Registrar pago"} />

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Anular o eliminar la compra?</AlertDialogTitle>
            <AlertDialogDescription>
              Anular deja el registro como «Cancelada», revierte el stock si ya fue cargada y deshace sus pagos en finanzas. Eliminar borra el registro por completo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button variant="ghost" onClick={() => setConfirmOpen(false)}>Cerrar</Button>
            {!isCanceled && <Button variant="outline" className="border-destructive/30 text-destructive-foreground hover:bg-destructive/10" onClick={cancel}>Anular compra</Button>}
            <Button variant="destructive" onClick={remove}>Eliminar</Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  );
}
