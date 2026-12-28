"use client";

import Link from "next/link";
import { useState } from "react";
import { useAction, useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { Disponible } from "@convex/countelseg/notas";
import * as money from "@convex/lib/money";
import { useOrg } from "@/components/providers/org-provider";
import { invoiceLabel } from "@/components/facturacion/invoice-card";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogClose, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { toastManager } from "@/components/ui/toast";
import { AlertTriangleIcon } from "@/components/icons";

/** Notas de crédito de una factura autorizada: historial y emisión. */
export function CreditNotes({ invoiceId, isOwner }: { invoiceId: Id<"countelseg_invoices">; isOwner: boolean }) {
  const { isManager } = useOrg();
  const notas = useQuery(api.countelseg.notas.deFactura, { invoiceId });
  const disponible = useAction(api.countelseg.notas.disponible);
  const emitir = useAction(api.countelseg.notas.emitir);
  const verificar = useAction(api.countelseg.notas.verificar);
  const consultar = useMutation(api.countelseg.notas.consultarAhora);
  const descartar = useMutation(api.countelseg.notas.descartar);
  const marcarRevisada = useMutation(api.countelseg.notas.marcarRevisada);
  const [revisandoId, setRevisandoId] = useState<Id<"countelseg_credit_notes"> | null>(null);
  const [saldo, setSaldo] = useState<Disponible | null>(null);
  const [cantidades, setCantidades] = useState<Record<number, string>>({});
  const [todo, setTodo] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [revision, setRevision] = useState("");
  const [busy, setBusy] = useState(false);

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

  const abrir = () => run(async () => {
    setSaldo(await disponible({ invoiceId }));
    setCantidades({});
    setTodo(false);
    setMotivo("");
  });

  const lineas = Object.entries(cantidades)
    .map(([detalleId, cantidad]) => ({ detalleId: Number(detalleId), cantidad: Number(cantidad.replace(",", ".")) }))
    .filter((l) => l.cantidad > 0);
  const listo = motivo.trim().length >= 3 && (todo || lineas.length > 0);
  const enProceso = notas?.some((n) => ["EN_COLA", "ENVIANDO", "PENDIENTE", "RECIBIDA", "INCIERTA", "ERROR"].includes(n.estado));

  const revisando = notas?.find((n) => n._id === revisandoId && n.porRevisar);

  return (
    <div className="space-y-2 border-t pt-2">
      {notas?.map((nota) => (
        <div key={nota._id} className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">Nota de crédito {nota.numero}</span>
            <Badge variant={nota.estado === "INCIERTA" || nota.estado === "ERROR" ? "warning" : "outline"}>{invoiceLabel(nota.estado)}</Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {nota.total !== undefined && `${money.format(nota.total)} · `}
            {nota.motivo}
          </p>
          {nota.mensaje && <p className="text-xs text-muted-foreground">{nota.mensaje}</p>}
          {nota.porRevisar && (
            <Alert variant="warning">
              <AlertTriangleIcon />
              <AlertTitle>Revisar inventario y pagos</AlertTitle>
              <AlertDescription>La devolución no se ha registrado en Autobox.</AlertDescription>
              {isManager && (
                <AlertAction>
                  <Button size="sm" variant="outline" onClick={() => setRevisandoId(nota._id)}>Revisar</Button>
                </AlertAction>
              )}
            </Alert>
          )}
          <div className="flex flex-wrap gap-2">
            {nota.pdfUrl && <a className={buttonVariants({ variant: "outline", size: "sm" })} href={nota.pdfUrl} target="_blank" rel="noreferrer">PDF</a>}
            {nota.xmlUrl && <a className={buttonVariants({ variant: "outline", size: "sm" })} href={nota.xmlUrl} target="_blank" rel="noreferrer">XML</a>}
            {nota.apiId !== undefined && !nota.pdfUrl && !["RECHAZADA", "ANULADA"].includes(nota.estado) && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => consultar({ id: nota._id }))}>Consultar ahora</Button>
            )}
          </div>
          {isOwner && nota.estado === "INCIERTA" && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => verificar({ id: nota._id }))}>Verificar</Button>
          )}
          {isOwner && (nota.estado === "INCIERTA" || nota.estado === "ERROR") && (
            <div className="flex gap-2">
              <Input aria-label="Detalle de la verificación" placeholder="Detalle de la verificación" value={revision} onChange={(e) => setRevision(e.target.value)} />
              <Button size="sm" variant="outline" disabled={busy || revision.trim().length < 3} onClick={() => run(() => descartar({ id: nota._id, nota: revision }))}>Descartar</Button>
            </div>
          )}
        </div>
      ))}

      {isManager && !saldo && !enProceso && (
        <Button size="sm" variant="outline" loading={busy} onClick={abrir}>Nota de crédito</Button>
      )}

      {saldo && !enProceso && (
        <div className="space-y-2">
          {!saldo.puedeEmitir ? (
            <p>Esta factura ya no admite notas de crédito.</p>
          ) : (
            <>
              <label className="flex items-center gap-2">
                <Checkbox checked={todo} onCheckedChange={(value) => setTodo(value === true)} />
                Devolver todo lo pendiente
              </label>
              {!todo && saldo.lineas.filter((l) => l.cantidad > 0).map((linea) => (
                <div key={linea.detalleId} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate">{linea.nombre} <span className="text-muted-foreground">(máx. {linea.cantidad})</span></span>
                  <Input
                    className="w-20 shrink-0"
                    aria-label={`Cantidad a devolver de ${linea.nombre}`}
                    inputMode="decimal"
                    placeholder="0"
                    value={cantidades[linea.detalleId] ?? ""}
                    onChange={(e) => setCantidades((prev) => ({ ...prev, [linea.detalleId]: e.target.value }))}
                  />
                </div>
              ))}
              <Input aria-label="Motivo" placeholder="Motivo de la devolución" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} />
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setSaldo(null)}>Cancelar</Button>
            {saldo.puedeEmitir && (
              <Button size="sm" loading={busy} disabled={!listo} onClick={() => run(async () => {
                setRevisandoId(await emitir({ invoiceId, motivo, devolucionTotal: todo, lineas: todo ? [] : lineas }));
                setSaldo(null);
              })}>Emitir nota de crédito</Button>
            )}
          </div>
        </div>
      )}

      <AlertDialog open={revisando !== undefined} onOpenChange={(open) => !open && setRevisandoId(null)}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>Revisa la devolución</AlertDialogTitle>
            <AlertDialogDescription>La nota de crédito no ajusta inventario ni devuelve dinero. Regístralos manualmente.</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3 px-6 pb-4 text-sm">
            <ul className="space-y-1 rounded-lg border p-3">
              {revisando?.devuelto.map((item, index) => (
                <li key={index} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate">{item.nombre}</span>
                  <span className="shrink-0 font-medium">× {item.cantidad}</span>
                </li>
              ))}
              {revisando?.total !== undefined && (
                <li className="flex justify-between gap-3 border-t pt-1 font-medium">
                  <span>Valor</span>
                  <span>{money.format(revisando.total)}</span>
                </li>
              )}
            </ul>
            <div className="flex gap-2">
              <Link className={buttonVariants({ variant: "outline", size: "sm" })} href="/inventario">Ir a Almacén</Link>
              <Link className={buttonVariants({ variant: "outline", size: "sm" })} href="/caja">Ir a Caja</Link>
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost" />}>Revisar después</AlertDialogClose>
            <Button loading={busy} onClick={() => run(async () => {
              await marcarRevisada({ id: revisando!._id });
              setRevisandoId(null);
            })}>Ya lo revisé</Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  );
}
