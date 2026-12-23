"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { InvoiceCard, invoiceLabel } from "@/components/facturacion/invoice-card";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { toastManager } from "@/components/ui/toast";

type Props = {
  orgId: Id<"organizations">;
  sourceType: "orden" | "venta";
  sourceId: string;
  /** Nombre del documento, p. ej. «Venta #8». */
  label: string;
  summary: { label: string; value: string }[];
  /** Si no, solo se muestra cuando ya hay factura (para su nota de crédito). */
  canEmit: boolean;
};

export function FacturarButton({ orgId, sourceType, sourceId, label, summary, canEmit }: Props) {
  const config = useQuery(api.countelseg.publico.config, { orgId });
  const factura = useQuery(api.countelseg.publico.deDocumento, { orgId, sourceId });
  const notas = useQuery(api.countelseg.notas.deFactura, factura ? { invoiceId: factura._id } : "skip");
  const porRevisar = notas?.some((n) => n.porRevisar);
  const emitir = useMutation(api.countelseg.publico.emitir);
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const canIssue = canEmit && (!factura || factura.estado === "RECHAZADA");
  if (!config || (!canEmit && !factura)) return null;
  const { isOwner, hasToken } = config;

  const send = async () => {
    setSending(true);
    try {
      await emitir({ sourceType, sourceId });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo facturar", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <Button variant={canIssue ? "default" : "outline"} onClick={() => setOpen(true)}>
        {porRevisar ? "Revisar devolución" : factura && !canIssue ? invoiceLabel(factura.estado) : "Facturar"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Factura · {label}</DialogTitle>
          </DialogHeader>
          <DialogPanel className="space-y-3 text-sm">
            {canIssue && (
              <dl className="space-y-1">
                {summary.map((row) => (
                  <div key={row.label} className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">{row.label}</dt>
                    <dd className="text-right font-medium">{row.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {canIssue && <p className="text-xs text-muted-foreground">Una factura a consumidor final no se puede anular ni corregir. Revisa los datos antes de emitir.</p>}
            {factura && <InvoiceCard factura={factura} isOwner={isOwner} />}
            {!hasToken && <p className="text-warning-foreground">Falta el token en Ajustes → Facturación.</p>}
          </DialogPanel>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cerrar</Button>
            {canIssue && <Button loading={sending} disabled={!hasToken} onClick={send}>Emitir factura</Button>}
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  );
}
