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
  /** Para documentos sin cobros registrados: la forma de pago elegida. */
  metodo?: "Efectivo" | "Tarjeta" | "Transferencia";
  /** Controles propios del documento en cada paso: elegir cliente, elegir forma de pago y avisos antes de emitir. */
  clienteExtra?: React.ReactNode;
  pagoExtra?: React.ReactNode;
  aviso?: React.ReactNode;
};

const STEPS = ["Cliente", "Pago", "Confirmar"];

export function FacturarButton({ orgId, sourceType, sourceId, label, summary, canEmit, payments, balance, creditDue, onEditingClient, metodo, clienteExtra, pagoExtra, aviso }: Props) {
  const config = useQuery(api.countelseg.publico.cuentas, { orgId });
  const factura = useQuery(api.countelseg.publico.deDocumento, { orgId, sourceId });
  const notas = useQuery(api.countelseg.notas.deFactura, factura ? { invoiceId: factura._id } : "skip");
  const porRevisar = notas?.some((n) => n.porRevisar);
  const emitir = useMutation(api.countelseg.publico.emitir);
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [step, setStep] = useState(0);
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

  // Sin cobrar del todo y sin crédito no se puede facturar
  const unpaid = balance > 0 && !creditDue;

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
      <Button variant={canIssue ? "default" : "outline"} onClick={() => { setElegida(null); setStep(0); setOpen(true); }}>
        {porRevisar ? "Revisar devolución" : factura && !canIssue ? invoiceLabel(factura.estado) : "Facturar"}
      </Button>
      <Dialog open={open && !editando} onOpenChange={setOpen}>
        <DialogPopup className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-xl">Factura · {label}</DialogTitle>
            {canIssue && (
              <ol aria-label="Pasos" className="flex items-center gap-2 pt-2 text-sm">
                {STEPS.map((name, i) => (
                  <li key={name} aria-current={step === i ? "step" : undefined} className={`flex min-w-0 flex-1 items-center gap-2 border-t-2 pt-2 ${i <= step ? "border-foreground" : "border-border text-muted-foreground"}`}>
                    <span className="tabular-nums">{i + 1}.</span>
                    <span className={`truncate ${step === i ? "font-semibold" : ""}`}>{name}</span>
                  </li>
                ))}
              </ol>
            )}
          </DialogHeader>
          <DialogPanel className="grid min-h-72 grid-cols-1 content-start gap-4 text-sm">
            {cuentas.length === 0 && <p className="text-warning-foreground">Añade una cuenta en Ajustes → Facturación.</p>}
            {/* Ya emitida, en proceso o dudosa: solo su estado. Un rechazo anterior se ve al empezar de nuevo */}
            {factura && (!canIssue || step === 0) && <InvoiceCard factura={factura} isOwner={isOwner} />}

            {canIssue && step === 0 && comprador !== undefined && (
              <section aria-label="Datos del comprador" className="space-y-3 rounded-xl border p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="min-w-0 break-words text-base font-semibold">{comprador?.name ?? "Consumidor final"}</p>
                  {comprador && (
                    <Button type="button" variant="outline" size="sm" className="shrink-0 gap-1.5" onClick={abrirCliente}>
                      <PencilIcon className="size-4" /> Editar datos
                    </Button>
                  )}
                </div>
                {comprador && (
                  <dl className="grid gap-3 sm:grid-cols-2">
                    {([["Cédula / RUC", comprador.documentId], ["Correo", comprador.email], ["Teléfono", comprador.phone], ["Dirección", comprador.address]] as const).map(([campo, valor]) => (
                      <div key={campo} className="min-w-0">
                        <dt className="text-xs text-muted-foreground">{campo}</dt>
                        <dd className={`break-words ${valor?.trim() ? "font-medium" : "text-warning-foreground"}`}>{valor?.trim() || "Falta"}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {comprador && !comprador.documentId?.trim() && <p className="text-warning-foreground">Sin cédula o RUC saldrá como consumidor final.</p>}
              </section>
            )}
            {canIssue && step === 0 && clienteExtra}

            {canIssue && step === 1 && (
              <>
                {pagoExtra}
                <section aria-label="Forma de pago" className="space-y-2 rounded-xl border p-4">
                  <p className="text-xs font-medium text-muted-foreground">Forma de pago</p>
                  {payments.map((pago, i) => (
                    <div key={i} className="flex justify-between gap-4 text-base">
                      <span>{pago.method}</span>
                      <span className="font-medium tabular-nums">{money.format(pago.amount)}</span>
                    </div>
                  ))}
                  {balance > 0 && (
                    <div className="flex justify-between gap-4 text-base text-warning-foreground">
                      <span>{creditDue ? `Crédito hasta ${creditDay(creditDue)}` : "Sin cobrar"}</span>
                      <span className="tabular-nums">{money.format(balance)}</span>
                    </div>
                  )}
                  {unpaid && <p className="text-warning-foreground">Registra el pago o cierra la orden a crédito antes de facturar.</p>}
                </section>
              </>
            )}

            {canIssue && step === 2 && (
              <>
                <dl className="space-y-2 rounded-xl border p-4">
                  {[{ label: "Comprador", value: comprador?.name ?? "Consumidor final" }, ...summary].map((row) => (
                    <div key={row.label} className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">{row.label}</dt>
                      <dd className="min-w-0 break-words text-right font-medium">{row.value}</dd>
                    </div>
                  ))}
                </dl>
                {disponibles.length > 0 && (
                  <div role="radiogroup" aria-label="Facturar con" className="space-y-2">
                    <p className="text-xs font-medium text-muted-foreground">Facturar con</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {disponibles.map((opcion) => (
                        <button
                          key={opcion._id}
                          type="button"
                          role="radio"
                          aria-checked={cuenta?._id === opcion._id}
                          onClick={() => setElegida(opcion._id)}
                          className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-3 text-left transition-colors ${cuenta?._id === opcion._id ? "border-foreground bg-muted/60" : "hover:bg-muted/40"}`}
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{opcion.nombre}</span>
                            <span className="block text-xs text-muted-foreground">RUC {opcion.ruc}</span>
                          </span>
                          {opcion.ambiente === "PRUEBAS" && <Badge variant="warning" size="sm">Pruebas</Badge>}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {aviso}
                <p className="text-muted-foreground">Una factura a consumidor final no se puede anular ni corregir. Revisa los datos antes de emitir.</p>
              </>
            )}
          </DialogPanel>
          <DialogFooter>
            {canIssue && step > 0 ? (
              <Button variant="outline" onClick={() => setStep(step - 1)}>Atrás</Button>
            ) : (
              <Button variant="outline" onClick={() => setOpen(false)}>Cerrar</Button>
            )}
            {canIssue && step < STEPS.length - 1 && <Button disabled={step === 1 && unpaid} onClick={() => setStep(step + 1)}>Continuar</Button>}
            {canIssue && step === STEPS.length - 1 && <Button loading={sending} disabled={!cuenta?.hasToken || unpaid} onClick={send}>Emitir factura</Button>}
          </DialogFooter>
        </DialogPopup>
      </Dialog>
      {comprador && version > 0 && <ClienteForm key={`${comprador._id}-${version}`} client={comprador} open={editando} onOpenChange={editar} />}
    </>
  );
}
