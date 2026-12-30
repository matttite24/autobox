"use client";

import { ADJUSTMENTS_TOUR } from "@/lib/tours";
import { useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { useOrg } from "@/components/providers/org-provider";
import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PrinterIcon, HistoryIcon, ChevronDownIcon, ChevronUpIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import * as money from "@convex/lib/money";

function formatAdjustmentNumber(n: number) {
  return `AJ-${String(n).padStart(4, "0")}`;
}

export default function AjustesInventarioPage() {
  const { orgId } = useOrg();
  const adjustments = useQuery(api.inventory_adjustments.list, orgId ? { orgId } : "skip");
  const [expandedId, setExpandedId] = useState<Id<"inventory_adjustments"> | null>(null);

  if (!orgId) return null;

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
      <AppHeader tour={ADJUSTMENTS_TOUR} title="Ajustes de inventario" mobileTitle="Ajustes" stacked back={{ href: "/inventario", label: "Volver al almacén" }} />

      <main data-tour="ajuste-lista" className="@container flex-1 min-w-0 overflow-y-auto pb-6">
        <p className="px-6 py-4 text-xs text-muted-foreground">
          Cada ajuste queda registrado de forma permanente con usuario, fecha, motivo y las cantidades
          antes y después del cambio. Los ajustes no se pueden editar ni eliminar.
        </p>

        <div className="overflow-auto">
          <Table>
            <TableHeader className="[&_th]:bg-muted/72 [&_th]:font-semibold [&_th]:text-foreground/80 [&_th:first-child]:pl-6 [&_th:last-child]:pr-6">
              <TableRow>
                <TableHead className="w-24">Nº</TableHead>
                <TableHead>Fecha</TableHead>
                <TableHead className="hidden @3xl:table-cell">Usuario</TableHead>
                <TableHead>Motivo</TableHead>
                <TableHead className="hidden text-center @2xl:table-cell">Productos</TableHead>
                <TableHead className="text-right">Δ unidades</TableHead>
                <TableHead className="text-right">Impacto costo</TableHead>
                <TableHead className="w-24"><span className="sr-only">Acciones</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="[&_td]:py-3 [&_td:first-child]:pl-6 [&_td:last-child]:pr-6">
              {adjustments === undefined ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}>
                    {Array.from({ length: 8 }).map((_, j) => (
                      <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
                    ))}
                  </TableRow>
                ))
              ) : adjustments.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="h-40 text-center text-muted-foreground">
                    <HistoryIcon className="size-12 mx-auto mb-3 opacity-20" />
                    <p>Todavía no hay ajustes registrados.</p>
                    <p className="mt-1 text-xs">Selecciona productos en el almacén y usa &quot;Ajustar inventario&quot;.</p>
                  </TableCell>
                </TableRow>
              ) : (
                adjustments.map((adj) => {
                  const expanded = expandedId === adj._id;
                  return [
                    <TableRow key={adj._id} className="cursor-pointer hover:bg-muted/40">
                      <TableCell className="font-mono text-xs font-semibold">
                        {/* El botón se estira sobre la fila: toda la fila despliega el detalle y es operable con teclado */}
                        <button
                          type="button"
                          aria-expanded={expanded}
                          onClick={() => setExpandedId(expanded ? null : adj._id)}
                          className="rounded-sm outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
                        >
                          {formatAdjustmentNumber(adj.number)}
                        </button>
                      </TableCell>
                      <TableCell className="whitespace-normal break-words leading-snug text-sm">{format(new Date(adj.createdAt), "d MMM yyyy, HH:mm", { locale: es })}</TableCell>
                      <TableCell className="hidden whitespace-normal break-words leading-snug text-sm @3xl:table-cell">{adj.userName}</TableCell>
                      <TableCell className="min-w-32 whitespace-normal break-words leading-snug text-sm">
                        {adj.reason}
                        <span className="block text-xs text-muted-foreground @3xl:hidden">{adj.userName}</span>
                      </TableCell>
                      <TableCell className="hidden text-center text-sm @2xl:table-cell">{adj.items.length}</TableCell>
                      <TableCell
                        className={cn(
                          "text-right font-medium tabular-nums",
                          adj.totalDelta > 0 ? "text-success-foreground" : adj.totalDelta < 0 ? "text-destructive-foreground" : ""
                        )}
                      >
                        {adj.totalDelta > 0 ? `+${adj.totalDelta}` : adj.totalDelta}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "text-right tabular-nums",
                          adj.totalCostImpact > 0 ? "text-success-foreground" : adj.totalCostImpact < 0 ? "text-destructive-foreground" : "text-muted-foreground"
                        )}
                      >
                        {money.format(adj.totalCostImpact)}
                      </TableCell>
                      <TableCell className="relative z-10 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="h-8 w-8 text-muted-foreground hover:text-foreground"
                            title="Imprimir reporte"
                            aria-label={`Imprimir reporte ${formatAdjustmentNumber(adj.number)}`}
                            onClick={() => window.open(`/inventario/ajustes/${adj._id}/imprimir`, "_blank")}
                          >
                            <PrinterIcon className="size-4" />
                          </Button>
                          <span className="flex size-8 items-center justify-center text-muted-foreground" aria-hidden="true">
                            {expanded ? <ChevronUpIcon className="size-4" /> : <ChevronDownIcon className="size-4" />}
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>,
                    expanded ? (
                      <TableRow key={`${adj._id}-detail`} className="bg-muted/30 hover:bg-muted/30">
                        <TableCell colSpan={8} className="px-6 py-4">
                          {adj.note && (
                            <p className="mb-3 text-xs text-muted-foreground">
                              <span className="font-medium text-foreground">Observaciones:</span> {adj.note}
                            </p>
                          )}
                          <div className="overflow-hidden">
                            <table className="w-full text-xs">
                              <thead className="border-b">
                                <tr>
                                  <th className="px-3 py-2 text-left font-medium text-muted-foreground">Producto</th>
                                  <th className="px-3 py-2 text-left font-medium text-muted-foreground">SKU</th>
                                  <th className="px-3 py-2 text-right font-medium text-muted-foreground">Anterior</th>
                                  <th className="px-3 py-2 text-right font-medium text-muted-foreground">Nueva</th>
                                  <th className="px-3 py-2 text-right font-medium text-muted-foreground">Diferencia</th>
                                  <th className="px-3 py-2 text-right font-medium text-muted-foreground">Impacto costo</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border">
                                {adj.items.map((item) => (
                                  <tr key={item.inventoryId}>
                                    <td className="px-3 py-2 font-medium">{item.name}</td>
                                    <td className="px-3 py-2 font-mono text-muted-foreground">{item.sku ?? item.code}</td>
                                    <td className="px-3 py-2 text-right tabular-nums">{item.previousQuantity}</td>
                                    <td className="px-3 py-2 text-right tabular-nums">{item.newQuantity}</td>
                                    <td
                                      className={cn(
                                        "px-3 py-2 text-right font-medium tabular-nums",
                                        item.delta > 0 ? "text-success-foreground" : "text-destructive-foreground"
                                      )}
                                    >
                                      {item.delta > 0 ? `+${item.delta}` : item.delta}
                                    </td>
                                    <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                                      {item.costPrice !== undefined
                                        ? money.format(money.mul(item.costPrice, item.delta))
                                        : "—"}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : null,
                  ];
                })
              )}
            </TableBody>
          </Table>
        </div>
      </main>
    </div>
  );
}
