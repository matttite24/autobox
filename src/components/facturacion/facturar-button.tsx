"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { creditDay } from "@convex/lib/credit";
import * as money from "@convex/lib/money";
import { PencilIcon } from "@/components/icons";
import { ClienteForm } from "@/components/clientes/cliente-form";
import { InvoiceCard, invoiceLabel } from "@/components/facturacion/invoice-card";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { toastManager } from "@/components/ui/toast";

type Props = {
  orgId: Id<"organizations">;
  sourceType: "orden" | "venta" | "historica";
  sourceId: string;
  /** Nombre del documento, p. ej. «Venta #8». */
  label: string;
  summary: { label: string; value: string }[];
  /** Si no, solo se muestra cuando ya hay factura (para su nota de crédito). */
  canEmit: boolean;
  /** Cobros registrados y lo que falta; `creditDue` si ese saldo quedó a crédito. */
  payments: { method: string; amount: number }[];
  balance: number;
  creditDue?: number;
  /** El panel que contiene este botón se aparta mientras se edita al cliente. */
  onEditingClient: (editing: boolean) => void;
  /** Para documentos sin cobros registrados: la forma de pago elegida y los controles para elegirla. */
  metodo?: "Efectivo" | "Tarjeta" | "Transferencia";
  extra?: React.ReactNode;
};

export function FacturarButton({ orgId, sourceType, sourceId, label, summary, canEmit, payments, balance, creditDue, onEditingClient, metodo, extra }: Props) {
  const config = useQuery(api.countelseg.publico.cuentas, { orgId });
  const factura = useQuery(api.countelseg.publico.deDocumento, { orgId, sourceId });
  const notas = useQuery(api.countelseg.notas.deFactura, factura ? { invoiceId: factura._id } : "skip");
  const porRevisar = notas?.some((n) => n.porRevisar);
  const emitir = useMutation(api.countelseg.publico.emitir);
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [elegida, setElegida] = useState<string | null>(null);
  const comprador = useQuery(api.countelseg.publico.comprador, open ? { sourceType, sourceId } : "skip");
  // Mientras se edita al cliente la ventana se oculta, para que no se monten una sobre otra
  const [editando, setEditando] = useState(false);
  // El formulario se monta cerrado y se abre después, para que entre con animación; la versión lo deja limpio
  const [version, setVersion] = useState(0);
  const editar = (next: boolean) => {
    setEditando(next);
    onEditingClient(next);
  };
  const abrirCliente = () => {
    setVersion((v) => v + 1);
    requestAnimationFrame(() => editar(true));
  };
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
      await emitir({ sourceType, sourceId, cuentaId: cuenta._id, metodo });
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
      <Dialog open={open && !editando} onOpenChange={setOpen}>
        <DialogPopup className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Factura · {label}</DialogTitle>
          </DialogHeader>
          <DialogPanel className="space-y-3 text-sm">
            {canIssue && comprador !== undefined && (
              <section aria-label="Datos del comprador" className="rounded-lg border px-3 py-2">
                <div className="flex items-center justify-between gap-3">
                  <p className="min-w-0 truncate font-medium">{comprador?.name ?? "Consumidor final"}</p>
                  {comprador && (
                    <Button type="button" variant="outline" size="sm" className="shrink-0 gap-1.5" onClick={abrirCliente}>
                      <PencilIcon className="size-4" /> Editar datos
                    </Button>
                  )}
                </div>
                {comprador && (
                  <dl className="mt-1 space-y-0.5 text-xs">
                    {([["Cédula / RUC", comprador.documentId], ["Correo", comprador.email], ["Dirección", comprador.address], ["Teléfono", comprador.phone]] as const).map(([campo, valor]) => (
                      <div key={campo} className="flex justify-between gap-4">
                        <dt className="text-muted-foreground">{campo}</dt>
                        <dd className={`min-w-0 break-words text-right ${valor?.trim() ? "" : "text-warning-foreground"}`}>{valor?.trim() || "Falta"}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {comprador && !comprador.documentId?.trim() && <p className="mt-1 text-xs text-warning-foreground">Sin cédula o RUC saldrá como consumidor final.</p>}
              </section>
            )}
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
            {canIssue && extra}
            {canIssue && (
              <section aria-label="Forma de pago" className="space-y-1 rounded-lg border px-3 py-2">
                <p className="text-xs font-medium text-muted-foreground">Forma de pago</p>
                {payments.map((pago, i) => (
                  <div key={i} className="flex justify-between gap-4">
                    <span>{pago.method}</span>
                    <span className="tabular-nums">{money.format(pago.amount)}</span>
                  </div>
                ))}
                {balance > 0 && (
                  <div className="flex justify-between gap-4 text-warning-foreground">
                    <span>{creditDue ? `Crédito hasta ${creditDay(creditDue)}` : "Sin cobrar"}</span>
                    <span className="tabular-nums">{money.format(balance)}</span>
                  </div>
                )}
                {balance > 0 && !creditDue && <p className="text-xs text-warning-foreground">Registra el pago o cierra la orden a crédito antes de facturar.</p>}
              </section>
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
      {comprador && version > 0 && <ClienteForm key={`${comprador._id}-${version}`} client={comprador} open={editando} onOpenChange={editar} />}
    </>
  );
}
