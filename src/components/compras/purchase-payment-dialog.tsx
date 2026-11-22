"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Doc } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { paymentDraftArgs, paymentDraftInvalid, PaymentMethodFields, type PaymentDraft } from "@/components/compras/payment-method-fields";
import { documentLabel } from "@/lib/purchase-document";
import * as money from "@convex/lib/money";

/** Modal para registrar un pago de la factura. `initial` lo precarga (p. ej. con el monto y método de una cuota). */
export function PurchasePaymentDialog({
  purchase,
  balance,
  open,
  onOpenChange,
  initial,
  title = "Registrar pago",
}: {
  purchase: Doc<"purchases">;
  balance: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: PaymentDraft;
  title?: string;
}) {
  const addPayment = useMutation(api.purchases.addPayment);
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);

  // Cada vez que se abre parte del borrador que pide quien la abre (ajuste de estado durante el render)
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setDraft(initial);
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (paymentDraftInvalid(draft)) return;
    setSaving(true);
    try {
      await addPayment({ id: purchase._id, ...paymentDraftArgs(draft) });
      toastManager.add({ type: "success", title: "Pago registrado", description: money.format(Number(draft.amount)) });
      onOpenChange(false);
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo registrar el pago", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-lg">
        <form onSubmit={submit} className="flex min-h-0 flex-col">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{purchase.supplierName} · {documentLabel(purchase.documentType, purchase.number)}</DialogDescription>
          </DialogHeader>
          <DialogPanel className="grid gap-5">
            <div className="flex items-center justify-between rounded-lg bg-muted p-3">
              <span className="text-sm font-medium text-muted-foreground">Saldo pendiente</span>
              <span className="text-lg font-bold tabular-nums">{money.format(Math.max(0, balance))}</span>
            </div>
            <PaymentMethodFields value={draft} onChange={setDraft} />
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>Cancelar</DialogClose>
            <Button type="submit" disabled={saving || paymentDraftInvalid(draft)}>{saving ? "Guardando..." : "Registrar pago"}</Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
