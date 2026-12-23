"use client";

import { useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import * as money from "@convex/lib/money";
import { AppHeader } from "@/components/app-header";
import { PrintTemplateButton } from "@/components/documentos/print-template-button";
import { useOrg } from "@/components/providers/org-provider";
import { Dialog, DialogDescription, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const when = (at?: number) => (at ? new Date(at).toLocaleString("es-EC", { dateStyle: "medium", timeStyle: "short" }) : "—");

function Difference({ value }: { value?: number }) {
  if (value === undefined) return <span className="text-muted-foreground">—</span>;
  if (value === 0) return <span className="text-muted-foreground">Cuadrada</span>;
  return (
    <span className={value > 0 ? "text-warning-foreground" : "text-destructive-foreground"}>
      {value > 0 ? "Sobran" : "Faltan"} {money.format(Math.abs(value))}
    </span>
  );
}

function SessionDialog({ id, onClose }: { id: Id<"cash_sessions">; onClose: () => void }) {
  const session = useQuery(api.cashSessions.get, { id });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPopup className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Cierre de caja</DialogTitle>
          <DialogDescription>{session ? `${when(session.closedAt)}${session.closedBy ? ` · ${session.closedBy}` : ""}` : "Cargando…"}</DialogDescription>
        </DialogHeader>
        <DialogPanel className="grid gap-4 text-sm">
          {!session ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <>
              <dl className="grid gap-1.5">
                {[
                  ["Fondo inicial", money.format(session.openingAmount)],
                  ["Entradas", money.format(session.entradas)],
                  ["Salidas", money.format(-session.salidas)],
                  ["Saldo esperado", money.format(session.expectedAmount ?? session.closingAmount)],
                  ["Efectivo contado", money.format(session.closingAmount)],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="font-medium tabular-nums">{value}</dd>
                  </div>
                ))}
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Arqueo</dt>
                  <dd className="font-medium tabular-nums"><Difference value={session.difference} /></dd>
                </div>
              </dl>
              {session.closingNotes && <p className="text-muted-foreground">{session.closingNotes}</p>}
              <ul className="divide-y border-t">
                {session.movements.length === 0 && <li className="py-2 text-muted-foreground">Sin movimientos.</li>}
                {session.movements.map((m) => (
                  <li key={m.id} className="flex justify-between gap-3 py-2">
                    <span className="min-w-0 truncate">{m.description}</span>
                    <span className="shrink-0 tabular-nums">{m.flow === "Ingreso" ? "+" : "-"}{money.format(m.amount)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </DialogPanel>
        <DialogFooter>
          <PrintTemplateButton kind="caja" id={id} />
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export default function CajasPage() {
  const { orgId } = useOrg();
  const [selected, setSelected] = useState<Id<"cash_sessions"> | null>(null);
  const rows = useQuery(api.cashSessions.list, orgId ? { orgId } : "skip");

  return (
    <div className="flex h-[100dvh] w-full min-w-0 flex-col overflow-hidden">
      <AppHeader title="Cierres de caja" mobileTitle="Cierres" />
      <main className="min-h-0 flex-1 overflow-auto p-4 sm:p-6">
        {rows === undefined ? (
          <Skeleton className="h-40 w-full rounded-xl" />
        ) : rows.length === 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">Todavía no hay cajas cerradas.</p>
        ) : (
          <div className="rounded-xl border bg-background">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cierre</TableHead>
                  <TableHead className="hidden sm:table-cell">Cerró</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Fondo inicial</TableHead>
                  <TableHead className="text-right">Contado</TableHead>
                  <TableHead className="text-right">Arqueo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row._id} className="cursor-pointer" onClick={() => setSelected(row._id)}>
                    <TableCell className="font-medium">
                      <button type="button" className="text-left">{when(row.closedAt)}</button>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">{row.closedBy ?? "—"}</TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">{money.format(row.openingAmount)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money.format(row.closingAmount)}</TableCell>
                    <TableCell className="text-right tabular-nums"><Difference value={row.difference} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </main>
      {selected && <SessionDialog id={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
