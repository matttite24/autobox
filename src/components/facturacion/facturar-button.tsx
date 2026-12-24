"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { InvoiceCard, invoiceLabel } from "@/components/facturacion/invoice-card";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { Badge } from "@/components/ui/badge";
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
  const config = useQuery(api.countelseg.publico.cuentas, { orgId });
  const factura = useQuery(api.countelseg.publico.deDocumento, { orgId, sourceId });
  const notas = useQuery(api.countelseg.notas.deFactura, factura ? { invoiceId: factura._id } : "skip");
  const porRevisar = notas?.some((n) => n.porRevisar);
  const emitir = useMutation(api.countelseg.publico.emitir);
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [elegida, setElegida] = useState<string | null>(null);
  if (!config || (!canEmit && !factura)) return null;
  const { isOwner, cuentas } = config;
  // Una factura de pruebas no cierra el documento: todavía se puede emitir la real
  const soloPrueba = factura?.ambiente === "PRUEBAS" && factura.estado !== "RECHAZADA";
  const disponibles = soloPrueba ? cuentas.filter((c) => c.ambiente === "PRODUCCION") : cuentas;
  const canIssue = canEmit && (!factura || factura.estado === "RECHAZADA" || (soloPrueba && disponibles.length > 0));
  // Con varias cuentas hay que escoger: nunca se factura por un RUC que nadie eligió
  const cuenta = disponibles.length === 1 ? disponibles[0] : disponibles.find((c) => c._id === elegida);

  const send = async () => {
    if (!cuenta) return;
    setSending(true);
    try {
      await emitir({ sourceType, sourceId, cuentaId: cuenta._id });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo facturar", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <Button variant={canIssue ? "default" : "outline"} onClick={() => { setElegida(null); setOpen(true); }}>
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
            {canIssue && disponibles.length > 0 && (
              <div role="radiogroup" aria-label="Facturar con" className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">Facturar con</p>
                {disponibles.map((opcion) => (
                  <button
                    key={opcion._id}
                    type="button"
                    role="radio"
                    aria-checked={cuenta?._id === opcion._id}
                    onClick={() => setElegida(opcion._id)}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${cuenta?._id === opcion._id ? "border-foreground bg-muted/60" : "hover:bg-muted/40"}`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{opcion.nombre}</span>
                      <span className="block text-xs text-muted-foreground">RUC {opcion.ruc}</span>
                    </span>
                    {opcion.ambiente === "PRUEBAS" && <Badge variant="warning" size="sm">Pruebas</Badge>}
                  </button>
                ))}
              </div>
            )}
            {factura && <InvoiceCard factura={factura} isOwner={isOwner} />}
            {cuentas.length === 0 && <p className="text-warning-foreground">Añade una cuenta en Ajustes → Facturación.</p>}
          </DialogPanel>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cerrar</Button>
            {canIssue && <Button loading={sending} disabled={!cuenta?.hasToken} onClick={send}>Emitir factura</Button>}
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  );
}
