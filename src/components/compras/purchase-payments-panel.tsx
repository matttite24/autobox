"use client";

import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Doc } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { Calendar01Icon, Delete02Icon, PlusSignIcon, Tag01Icon } from "hugeicons-react";
import * as money from "@convex/lib/money";

/** Lista de pagos de la factura; «Añadir pago» pide al padre abrir el modal de pago. */
export function PurchasePaymentsPanel({ purchase, balance, disabledReason, onAdd }: { purchase: Doc<"purchases">; balance: number; disabledReason?: string; onAdd: () => void }) {
  const removePayment = useMutation(api.purchases.removePayment);
  const payments = purchase.payments ?? [];

  const remove = async (paymentId: string) => {
    try {
      await removePayment({ id: purchase._id, paymentId });
      toastManager.add({ type: "success", title: "Pago eliminado", description: "El egreso se revirtió en finanzas." });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo eliminar el pago", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  return (
    <div className="space-y-4">
      {payments.length === 0 ? (
        <p className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
          {disabledReason ?? "Aún no hay pagos registrados."}
        </p>
      ) : (
        <div className="space-y-2">
          {payments.map((payment) => (
            <div key={payment.id} className="flex items-center justify-between rounded-md border bg-muted/30 p-2.5">
              <div className="flex flex-col">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium tabular-nums">{money.format(payment.amount)}</span>
                  <span className="rounded-sm bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{payment.method}</span>
                </div>
                <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1"><Calendar01Icon className="size-3" /> {new Date(payment.date).toLocaleDateString("es-EC")}</span>
                  {payment.reference && <span className="flex max-w-[120px] items-center gap-1 truncate" title={payment.reference}><Tag01Icon className="size-3" /> {payment.reference}</span>}
                </div>
              </div>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Eliminar pago" className="shrink-0 text-destructive-foreground hover:bg-destructive/10" onClick={() => remove(payment.id)}>
                <Delete02Icon className="size-4" />
              </Button>
            </div>
          ))}
        </div>
      )}

      <Button type="button" variant="outline" className="w-full" disabled={Boolean(disabledReason) || balance <= 0} onClick={onAdd}>
        <PlusSignIcon className="size-4" />
        {balance <= 0 && !disabledReason ? "Factura pagada" : "Añadir pago"}
      </Button>
      {disabledReason && payments.length > 0 && <p className="text-center text-xs text-muted-foreground">{disabledReason}</p>}
    </div>
  );
}
