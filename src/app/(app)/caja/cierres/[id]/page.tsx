"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import * as money from "@convex/lib/money";
import { AppHeader } from "@/components/app-header";
import { PrintTemplateButton } from "@/components/documentos/print-template-button";
import { CollectionTotals } from "@/components/finanzas/collection-totals";
import { Difference, when } from "@/components/finanzas/closing-format";
import { Button } from "@/components/ui/button";
import { ChevronLeftIcon } from "@/components/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

const hour = (at: number) => new Date(at).toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" });

export default function CierrePage() {
  const { id } = useParams<{ id: Id<"cash_sessions"> }>();
  const session = useQuery(api.cashSessions.get, { id });

  const stats = session
    ? [
        ["Fondo inicial", session.openingAmount],
        ["Entradas", session.entradas],
        ["Salidas", session.salidas],
      ] as const
    : [];

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
      <AppHeader
        title="Cierre de caja"
        mobileTitle="Cierre"
        stacked
        actions={
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" render={<Link href="/caja/cierres" />}>
              <ChevronLeftIcon className="size-4" />
              Volver
            </Button>
            {session && <PrintTemplateButton kind="caja" id={id} variant="outline" compact />}
          </div>
        }
      />

      <main className="min-h-0 flex-1 overflow-auto p-4 sm:p-6">
        {!session ? (
          <Skeleton className="mx-auto h-60 w-full max-w-6xl rounded-xl" />
        ) : (
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 text-sm">
            <div>
              <h2 className="text-lg font-semibold">{when(session.closedAt)}</h2>
              <p className="text-muted-foreground">
                Abierta {when(session.openedAt)}{session.openedBy ? ` por ${session.openedBy}` : ""}
                {session.closedBy ? ` · Cerrada por ${session.closedBy}` : ""}
              </p>
            </div>

            <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
              {stats.map(([label, value]) => (
                <div key={label} className="rounded-xl border bg-card p-3">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">{money.format(value)}</dd>
                </div>
              ))}
              <div className="rounded-xl border bg-card p-3">
                <dt className="text-xs text-muted-foreground">Efectivo contado</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">{money.format(session.closingAmount)}</dd>
                <dd className="text-xs text-muted-foreground">Esperado {money.format(session.expectedAmount ?? session.closingAmount)}</dd>
              </div>
              <div
                className={cn(
                  "col-span-2 rounded-xl border p-3 md:col-span-1",
                  !session.difference ? "bg-card" : session.difference > 0 ? "border-warning/30 bg-warning/10" : "border-destructive/30 bg-destructive/10",
                )}
              >
                <dt className="text-xs text-muted-foreground">Arqueo</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums"><Difference value={session.difference} /></dd>
              </div>
            </dl>

            {session.closingNotes && <p className="rounded-xl border bg-muted/40 p-3">Observaciones: {session.closingNotes}</p>}

            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
              <div className="grid min-w-0 gap-4">
                <section className="overflow-hidden rounded-xl border bg-card">
                  <h3 className="border-b px-4 py-3 font-semibold">Efectivo</h3>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-20">Hora</TableHead>
                        <TableHead>Movimiento</TableHead>
                        <TableHead className="text-right">Monto</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {session.movements.length === 0 && (
                        <TableRow><TableCell colSpan={3} className="text-muted-foreground">Sin movimientos.</TableCell></TableRow>
                      )}
                      {session.movements.map((m) => (
                        <TableRow key={m.id}>
                          <TableCell className="text-muted-foreground tabular-nums">{hour(m.at)}</TableCell>
                          <TableCell className="whitespace-normal">{m.description}</TableCell>
                          <TableCell className={cn("text-right font-medium tabular-nums", m.flow === "Ingreso" ? "text-success-foreground" : "text-destructive-foreground")}>
                            {m.flow === "Ingreso" ? "+" : "-"}{money.format(m.amount)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </section>

                {!!session.collections?.length && (
                  <section className="overflow-hidden rounded-xl border bg-card">
                    <h3 className="border-b px-4 py-3 font-semibold">Cobros por banco</h3>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-20">Hora</TableHead>
                          <TableHead>Movimiento</TableHead>
                          <TableHead className="hidden sm:table-cell">Cuenta o red</TableHead>
                          <TableHead className="text-right">Monto</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {session.collections.map((c) => (
                          <TableRow key={c.id}>
                            <TableCell className="text-muted-foreground tabular-nums">{hour(c.at)}</TableCell>
                            <TableCell className="whitespace-normal">{c.description}</TableCell>
                            <TableCell className="hidden sm:table-cell">{c.target ?? c.method}</TableCell>
                            <TableCell className="text-right font-medium tabular-nums">{money.format(c.amount)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </section>
                )}
              </div>

              <aside className="grid gap-2">
                <h3 className="font-semibold">Cobrado por banco</h3>
                {session.collections ? (
                  <>
                    <CollectionTotals transferencias={session.transferencias} tarjetas={session.tarjetas} cuentas={session.cuentas} redes={session.redes} />
                    {!!session.comisiones && <p className="text-xs text-muted-foreground">Comisión de tarjetas: {money.format(session.comisiones)}</p>}
                  </>
                ) : (
                  <p className="text-muted-foreground">Este cierre no guardó transferencias ni tarjetas.</p>
                )}
              </aside>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
