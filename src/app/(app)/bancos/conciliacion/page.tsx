"use client";

import { RECONCILIATION_TOUR } from "@/lib/tours";
import { useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import * as money from "@convex/lib/money";
import { PlusIcon } from "@/components/icons";
import { AppHeader } from "@/components/app-header";
import { BANK_TABS, ModuleTabs } from "@/components/finanzas/module-tabs";
import { useOrg } from "@/components/providers/org-provider";
import { NewReconciliationDialog } from "@/components/finanzas/new-reconciliation-dialog";
import { monthLabel, ReconciliationView } from "@/components/finanzas/reconciliation-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export default function ConciliacionPage() {
  const { orgId } = useOrg();
  const [selected, setSelected] = useState<Id<"bank_reconciliations"> | null>(null);
  const [creating, setCreating] = useState(false);
  const rows = useQuery(api.reconciliations.list, orgId ? { orgId } : "skip");

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
      <AppHeader tour={RECONCILIATION_TOUR} title="Conciliación" mobileTitle="Conciliación" stacked />
      <ModuleTabs tabs={BANK_TABS}>
        <Button data-tour="conciliacion-nueva" size="sm" onClick={() => setCreating(true)} aria-label="Nueva conciliación">
          <PlusIcon className="size-4" />
          <span className="hidden sm:inline">Nueva conciliación</span>
        </Button>
      </ModuleTabs>

      <main data-tour="conciliacion-lista" className="min-h-0 flex-1 overflow-auto p-4 sm:p-6 @container">
        {selected ? (
          <ReconciliationView id={selected} onBack={() => setSelected(null)} />
        ) : rows === undefined ? (
          <Skeleton className="h-40 w-full rounded-xl" />
        ) : rows.length === 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">
            Todavía no hay conciliaciones. Crea una a partir del estado de cuenta.
          </p>
        ) : (
          <div className="rounded-xl border bg-background">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Mes</TableHead>
                  <TableHead className="hidden @2xl:table-cell">Cuenta</TableHead>
                  <TableHead className="text-right">Saldo del estado</TableHead>
                  <TableHead className="hidden text-right @2xl:table-cell">Diferencia</TableHead>
                  <TableHead className="text-right">Estado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row._id} className="cursor-pointer" onClick={() => setSelected(row._id)}>
                    <TableCell className="whitespace-normal break-words leading-snug font-medium">
                      <button type="button" className="text-left">{monthLabel(row.year, row.month)}</button>
                      <span className="block text-xs font-normal text-muted-foreground @2xl:hidden">{row.bankName}</span>
                    </TableCell>
                    <TableCell className="hidden min-w-32 whitespace-normal @2xl:table-cell break-words leading-snug">{row.bankName}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {money.format(row.closingBalance)}
                      {money.compare(row.difference, 0) !== 0 && <span className="block text-xs text-warning-foreground @2xl:hidden">Dif. {money.format(row.difference)}</span>}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums @2xl:table-cell">{money.format(row.difference)}</TableCell>
                    <TableCell className="text-right">
                      <Badge variant={row.status === "Cerrada" ? "default" : "outline"}>{row.status}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </main>

      {creating && orgId && (
        <NewReconciliationDialog
          orgId={orgId}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            setSelected(id);
          }}
        />
      )}
    </div>
  );
}
