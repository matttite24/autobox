"use client";

import { useEffect, useRef } from "react";
import { useParams } from "next/navigation";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import * as money from "@convex/lib/money";
import { AppHeader } from "@/components/app-header";

function formatAdjustmentNumber(n: number) {
  return `AJ-${String(n).padStart(4, "0")}`;
}

const formatCurrency = (n: number) => money.format(n);

// Reporte de auditoría de un ajuste de inventario, listo para imprimir/archivar.
export default function AdjustmentPrintPage() {
  const params = useParams<{ id: string }>();
  const adjustment = useQuery(api.inventory_adjustments.getById, { id: params.id });
  const settings = useQuery(
    api.organizations.settings,
    adjustment ? { orgId: adjustment.orgId } : "skip"
  );
  const printedRef = useRef(false);

  useEffect(() => {
    document.title = adjustment ? `Ajuste ${formatAdjustmentNumber(adjustment.number)}` : "Reporte de ajuste";
  }, [adjustment]);

  useEffect(() => {
    if (!adjustment || settings === undefined || printedRef.current) return;
    printedRef.current = true;
    const timer = window.setTimeout(() => window.print(), 300);
    return () => window.clearTimeout(timer);
  }, [adjustment, settings]);

  // El título y la vuelta van en la barra superior, que no se imprime
  const header = <AppHeader title="Reporte de ajuste" mobileTitle="Reporte" back={{ href: "/inventario/ajustes", label: "Volver a ajustes" }} />;

  if (adjustment === undefined) {
    return <>{header}<div className="p-6 text-sm text-muted-foreground">Cargando reporte...</div></>;
  }
  if (adjustment === null) {
    return <>{header}<div className="p-6 text-sm text-destructive-foreground">Ajuste no encontrado.</div></>;
  }

  return (
    <>
    {header}
    <div className="print-root min-h-screen bg-[#e9e9e6] p-2 text-zinc-900 sm:p-6">
      <style jsx global>{`
        @page { size: A4; margin: 14mm; }
        @media print {
          html, body { background: #ffffff !important; }
          body * { visibility: hidden; }
          .print-root, .print-root * { visibility: visible; }
          .print-root { position: absolute; inset: 0; padding: 0; background: white; display: block; }
          .report-shell { box-shadow: none !important; }
        }
      `}</style>

      <div className="report-shell mx-auto max-w-[210mm] bg-white p-4 shadow-lg sm:p-10">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-300 pb-4">
          <div>
            <h1 className="text-lg font-bold">{settings?.commercialName ?? ""}</h1>
            {settings?.fiscalName && <p className="text-xs text-zinc-500">{settings.fiscalName}</p>}
          </div>
          <div className="text-right">
            <h2 className="text-base font-semibold">Reporte de ajuste de inventario</h2>
            <p className="font-mono text-sm font-bold">{formatAdjustmentNumber(adjustment.number)}</p>
          </div>
        </header>

        <section className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1 text-sm">
          <p><span className="font-medium">Fecha:</span> {new Date(adjustment.createdAt).toLocaleString()}</p>
          <p><span className="font-medium">Realizado por:</span> {adjustment.userName}</p>
          <p><span className="font-medium">Motivo:</span> {adjustment.reason}</p>
          <p><span className="font-medium">Productos ajustados:</span> {adjustment.items.length}</p>
          {adjustment.note && (
            <p className="sm:col-span-2"><span className="font-medium">Observaciones:</span> {adjustment.note}</p>
          )}
        </section>

        <div className="mt-6 overflow-x-auto print:overflow-visible">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b-2 border-zinc-800 text-left">
              <th className="py-2 pr-2">Producto</th>
              <th className="py-2 pr-2">SKU / Código</th>
              <th className="py-2 pr-2 text-right">Cant. anterior</th>
              <th className="py-2 pr-2 text-right">Cant. nueva</th>
              <th className="py-2 pr-2 text-right">Diferencia</th>
              <th className="py-2 text-right">Impacto costo</th>
            </tr>
          </thead>
          <tbody>
            {adjustment.items.map((item) => (
              <tr key={item.inventoryId} className="border-b border-zinc-200">
                <td className="py-2 pr-2 font-medium">{item.name}</td>
                <td className="py-2 pr-2 font-mono">{item.sku ?? item.code}</td>
                <td className="py-2 pr-2 text-right tabular-nums">{item.previousQuantity}</td>
                <td className="py-2 pr-2 text-right tabular-nums">{item.newQuantity}</td>
                <td className="py-2 pr-2 text-right font-semibold tabular-nums">
                  {item.delta > 0 ? `+${item.delta}` : item.delta}
                </td>
                <td className="py-2 text-right tabular-nums">
                  {item.costPrice !== undefined ? formatCurrency(item.delta * item.costPrice) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-zinc-800 font-semibold">
              <td className="py-2 pr-2" colSpan={4}>Totales</td>
              <td className="py-2 pr-2 text-right tabular-nums">
                {adjustment.totalDelta > 0 ? `+${adjustment.totalDelta}` : adjustment.totalDelta}
              </td>
              <td className="py-2 text-right tabular-nums">{formatCurrency(adjustment.totalCostImpact)}</td>
            </tr>
          </tfoot>
        </table>
        </div>

        <p className="mt-6 text-3xs leading-relaxed text-zinc-500">
          Este documento es un registro de auditoría generado automáticamente. Las cantidades
          &quot;anterior&quot; corresponden al stock registrado en el sistema al momento exacto del ajuste
          y no pueden modificarse después de emitido.
        </p>

        <section className="mt-14 grid grid-cols-2 gap-16">
          <div className="border-t border-zinc-400 pt-2 text-center text-xs">
            <p className="font-medium">{adjustment.userName}</p>
            <p className="text-zinc-500">Responsable del ajuste</p>
          </div>
          <div className="border-t border-zinc-400 pt-2 text-center text-xs">
            <p className="font-medium">&nbsp;</p>
            <p className="text-zinc-500">Supervisor / Aprobado por</p>
          </div>
        </section>
      </div>
    </div>
    </>
  );
}
