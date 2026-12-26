"use client";

import { searchMatcher } from "@convex/lib/searchText";
import { useState } from "react";
import Link from "next/link";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { useOrg } from "@/components/providers/org-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { emptyPaymentDraft, paymentDraftArgs, paymentDraftInvalid, PaymentMethodFields } from "@/components/compras/payment-method-fields";
import { ChevronDownIcon, ChevronRightIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { documentLabel } from "@/lib/purchase-document";
import * as money from "@convex/lib/money";
import { isOverdue } from "@convex/lib/installments";

type Debt = FunctionReturnType<typeof api.purchases.debtBySupplier>;
type SupplierDebt = Debt["suppliers"][number];

const day = (timestamp: number) => new Date(timestamp).toLocaleDateString("es-EC", { day: "2-digit", month: "short" });

/** Cómo se repartiría un abono entre las facturas (la que vence primero, primero). */
function allocate(invoices: SupplierDebt["invoices"], amount: number) {
  let remaining = money.round(amount);
  return invoices.map((invoice) => {
    const share = money.isZero(remaining) || remaining < 0 ? 0 : money.compare(remaining, invoice.balance) < 0 ? remaining : invoice.balance;
    remaining = money.sub(remaining, share);
    return { invoice, share };
  });
}

function SupplierPaymentDialog({ supplier, onClose }: { supplier: SupplierDebt | null; onClose: () => void }) {
  const { orgId } = useOrg();
  const payToSupplier = useMutation(api.purchases.payToSupplier);
  const [draft, setDraft] = useState(() => emptyPaymentDraft());
  const [saving, setSaving] = useState(false);
  const [lastId, setLastId] = useState<string | null>(null);

  // Al abrir con otro proveedor, el monto parte de su deuda completa (ajuste de estado durante el render)
  if (supplier && lastId !== supplier.supplierId) {
    setLastId(supplier.supplierId);
    setDraft(emptyPaymentDraft(supplier.balance));
  }
  if (!supplier && lastId !== null) setLastId(null);

  const amount = Number(draft.amount) || 0;
  const overpay = supplier ? money.compare(amount, supplier.balance) > 0 : false;
  const split = supplier ? allocate(supplier.invoices, amount).filter((row) => row.share > 0) : [];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !supplier || paymentDraftInvalid(draft) || overpay) return;
    setSaving(true);
    try {
      const { invoices } = await payToSupplier({ orgId, supplierId: supplier.supplierId, ...paymentDraftArgs(draft) });
      toastManager.add({ type: "success", title: "Abono registrado", description: `${money.format(amount)} repartido en ${invoices} ${invoices === 1 ? "factura" : "facturas"}.` });
      onClose();
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo registrar el abono", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={supplier !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogPopup className="max-w-lg">
        <form onSubmit={submit} className="flex min-h-0 flex-col">
          <DialogHeader>
            <DialogTitle>Abonar a {supplier?.supplierName}</DialogTitle>
            <DialogDescription>El abono se reparte entre sus facturas, empezando por la que vence primero.</DialogDescription>
          </DialogHeader>
          <DialogPanel className="grid gap-5">
            <div className="flex items-center justify-between rounded-lg bg-muted p-3">
              <span className="text-sm font-medium text-muted-foreground">Deuda total</span>
              <span className="text-lg font-bold tabular-nums">{money.format(supplier?.balance ?? 0)}</span>
            </div>
            <PaymentMethodFields value={draft} onChange={setDraft} />
            {overpay && <p className="text-sm text-destructive-foreground">El abono supera la deuda con el proveedor.</p>}
            {split.length > 0 && !overpay && (
              <div className="space-y-1 rounded-lg border p-3">
                <p className="text-xs font-medium text-muted-foreground">Se aplicará así</p>
                {split.map(({ invoice, share }) => (
                  <div key={invoice._id} className="flex justify-between text-sm">
                    <span>{documentLabel(invoice.documentType, invoice.number)}{share >= invoice.balance ? " · saldada" : ""}</span>
                    <span className="tabular-nums">{money.format(share)}</span>
                  </div>
                ))}
              </div>
            )}
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>Cancelar</DialogClose>
            <Button type="submit" disabled={saving || overpay || paymentDraftInvalid(draft)}>{saving ? "Guardando..." : "Registrar abono"}</Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

/** Cuentas por pagar: una fila por proveedor con su deuda, que se abre para ver y abonar sus facturas. */
export function SupplierDebtView({ debt, search }: { debt: Debt | undefined; search: string }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [paying, setPaying] = useState<SupplierDebt | null>(null);
  const term = search.trim().toLowerCase();
  const suppliers = (debt?.suppliers ?? []).filter((s) => searchMatcher(term)(s.supplierName));

  if (debt === undefined) return <p className="py-12 text-center text-sm text-muted-foreground">Cargando deudas...</p>;
  if (suppliers.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-card py-12 text-muted-foreground">
        <p>{term ? "Ningún proveedor coincide con la búsqueda." : "No hay deudas con proveedores."}</p>
      </div>
    );
  }

  return (
    <>
      <div className="divide-y rounded-xl border bg-card">
        {suppliers.map((supplier) => {
          const open = openId === supplier.supplierId;
          return (
            <div key={supplier.supplierId}>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? null : supplier.supplierId)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                  {open ? <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" /> : <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />}
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">{supplier.supplierName}</span>
                    <span className="block text-xs text-muted-foreground">{supplier.invoices.length} {supplier.invoices.length === 1 ? "factura" : "facturas"} con saldo</span>
                  </span>
                </button>
                <div className="flex items-center gap-5 text-right">
                  {supplier.overdue > 0 && (
                    <div><p className="text-2xs text-muted-foreground">Vencido</p><p className="text-sm font-semibold tabular-nums text-destructive-foreground">{money.format(supplier.overdue)}</p></div>
                  )}
                  {supplier.dueSoon > 0 && (
                    <div><p className="text-2xs text-muted-foreground">Vence en 7 días</p><p className="text-sm font-semibold tabular-nums text-warning-foreground">{money.format(supplier.dueSoon)}</p></div>
                  )}
                  <div><p className="text-2xs text-muted-foreground">Deuda</p><p className="text-base font-bold tabular-nums">{money.format(supplier.balance)}</p></div>
                </div>
                <Button size="sm" onClick={() => setPaying(supplier)}>Abonar</Button>
              </div>
              {open && (
                <ul className="border-t bg-muted/20 px-4 py-2">
                  {supplier.invoices.map((invoice) => {
                    const late = invoice.dueDate !== undefined && isOverdue(invoice.dueDate, Date.now());
                    return (
                      <li key={invoice._id}>
                        <Link href={`/compras/${invoice._id}`} className="flex items-center justify-between gap-3 rounded-md px-2 py-2 text-sm hover:bg-accent">
                          <span>{documentLabel(invoice.documentType, invoice.number)} <span className="text-xs text-muted-foreground">· emitida {day(invoice.issueDate)}</span></span>
                          <span className="flex items-center gap-4">
                            <span className={cn("text-xs", late ? "font-medium text-destructive-foreground" : "text-muted-foreground")}>
                              {invoice.dueDate !== undefined ? `${late ? "venció" : "vence"} ${day(invoice.dueDate)}` : "sin vencimiento"}
                            </span>
                            <span className="font-medium tabular-nums">{money.format(invoice.balance)}</span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      <SupplierPaymentDialog supplier={paying} onClose={() => setPaying(null)} />
    </>
  );
}
