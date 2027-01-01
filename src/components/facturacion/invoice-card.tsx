"use client";

import { useState } from "react";
import { useAction, useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import * as money from "@convex/lib/money";
import { CreditNotes } from "@/components/facturacion/credit-notes";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toastManager } from "@/components/ui/toast";

export type Invoice = NonNullable<FunctionReturnType<typeof api.countelseg.publico.deDocumento>>;

export function invoiceLabel(estado: Invoice["estado"] | "ANULADA") {
  if (estado === "ANULADA") return "Anulada";
  if (estado === "AUTORIZADO" || estado === "ENVIADO") return "Autorizada";
  if (estado === "ERROR_CORREO") return "Autorizada, correo no enviado";
  if (estado === "RECHAZADA") return "Rechazada";
  if (estado === "INCIERTA" || estado === "ERROR") return "Requiere revisión";
  return "Procesando";
}

/** Estado, archivos y, para lo dudoso, las acciones del propietario. */
export function InvoiceCard({ factura, isOwner }: { factura: Invoice; isOwner: boolean }) {
  const consultar = useMutation(api.countelseg.publico.consultarAhora);
  const descartar = useMutation(api.countelseg.publico.descartar);
  const vincular = useAction(api.countelseg.publico.vincular);
  const [apiId, setApiId] = useState("");
  const [nota, setNota] = useState("");
  const [busy, setBusy] = useState(false);
  const review = factura.estado === "INCIERTA" || factura.estado === "ERROR";

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo completar", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`space-y-3 rounded-xl border p-4 text-sm ${review ? "border-warning/32" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{factura.numero ?? factura.referencia.replace(/-[a-z0-9]{6}-\d+$/i, "")}</span>
        <Badge variant={review ? "warning" : "outline"}>{invoiceLabel(factura.estado)}</Badge>
      </div>
      <p className="text-2xl font-semibold tabular-nums">{money.format(factura.total)}</p>
      <p className="text-xs text-muted-foreground">{factura.cuenta}</p>
      {factura.ambiente === "PRUEBAS" && <p className="text-xs text-warning-foreground">Ambiente de pruebas: sin validez tributaria.</p>}
      {factura.mensaje && <p className={review ? "rounded-lg bg-warning/10 px-3 py-2 text-warning-foreground" : "text-muted-foreground"}>{factura.mensaje}</p>}
      {factura.estado === "INCIERTA" && (
        <p className="font-medium">No la emitas de nuevo: pudo haberse registrado. Revísala primero en COUNTELSEG.</p>
      )}
      {factura.claveAcceso && <p className="break-all font-mono text-xs text-muted-foreground">{factura.claveAcceso}</p>}

      <div className="flex flex-wrap gap-2">
        {factura.pdfUrl && <a className={buttonVariants({ variant: "outline", size: "sm" })} href={factura.pdfUrl} target="_blank" rel="noreferrer">PDF</a>}
        {factura.xmlUrl && <a className={buttonVariants({ variant: "outline", size: "sm" })} href={factura.xmlUrl} target="_blank" rel="noreferrer">XML</a>}
        {factura.apiId !== undefined && !factura.pdfUrl && factura.estado !== "RECHAZADA" && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => consultar({ id: factura._id }))}>Consultar ahora</Button>
        )}
      </div>

      {["AUTORIZADO", "ENVIADO", "ERROR_CORREO"].includes(factura.estado) && !factura.consumidorFinal && (
        <CreditNotes invoiceId={factura._id} isOwner={isOwner} />
      )}

      {review && isOwner && (
        <div className="space-y-2 border-t pt-2">
          {factura.estado === "INCIERTA" && (
            <div className="flex gap-2">
              <Input aria-label="ID en COUNTELSEG" inputMode="numeric" placeholder="Si existe: su ID en COUNTELSEG" value={apiId} onChange={(e) => setApiId(e.target.value)} />
              <Button size="sm" variant="outline" disabled={busy || !/^\d+$/.test(apiId)} onClick={() => run(() => vincular({ id: factura._id, apiId: Number(apiId) }))}>Vincular</Button>
            </div>
          )}
          <div className="flex gap-2">
            <Input aria-label="Detalle de la verificación" placeholder="Detalle de la verificación" value={nota} onChange={(e) => setNota(e.target.value)} />
            <Button size="sm" variant="outline" disabled={busy || nota.trim().length < 3} onClick={() => run(() => descartar({ id: factura._id, nota }))}>Descartar</Button>
          </div>
        </div>
      )}
    </div>
  );
}
