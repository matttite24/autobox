"use client";

import { CLOSINGS_TOUR } from "@/lib/tours";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import * as money from "@convex/lib/money";
import { AppHeader } from "@/components/app-header";
import { Difference, when } from "@/components/finanzas/closing-format";
import { CASH_TABS, ModuleTabs } from "@/components/finanzas/module-tabs";
import { useOrg } from "@/components/providers/org-provider";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export default function CajasPage() {
  const { orgId } = useOrg();
  const router = useRouter();
  const rows = useQuery(api.cashSessions.list, orgId ? { orgId } : "skip");

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
      <AppHeader tour={CLOSINGS_TOUR} title="Cierres de caja" mobileTitle="Cierres" stacked />
      <ModuleTabs tabs={CASH_TABS} />
      <main data-tour="cierres-lista" className="@container min-h-0 flex-1 overflow-auto p-4 sm:p-6">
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
                  <TableHead className="hidden @xl:table-cell">Cerró</TableHead>
                  <TableHead className="hidden text-right @3xl:table-cell">Fondo inicial</TableHead>
                  <TableHead className="hidden text-right @4xl:table-cell">Transferencias</TableHead>
                  <TableHead className="hidden text-right @4xl:table-cell">Tarjetas</TableHead>
                  <TableHead className="text-right">Contado</TableHead>
                  <TableHead className="text-right">Arqueo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row._id} className="cursor-pointer" onClick={() => router.push(`/caja/cierres/${row._id}`)}>
                    <TableCell className="whitespace-normal break-words leading-snug font-medium">
                      <Link href={`/caja/cierres/${row._id}`} onClick={(e) => e.stopPropagation()}>{when(row.closedAt)}</Link>
                      {row.deposited && <span className="ml-2 rounded-full bg-success/10 px-2 py-0.5 text-xs text-success-foreground">Depositado</span>}
                    </TableCell>
                    <TableCell className="hidden whitespace-normal break-words leading-snug @xl:table-cell">{row.closedBy ?? "—"}</TableCell>
                    <TableCell className="hidden text-right tabular-nums @3xl:table-cell">{money.format(row.openingAmount)}</TableCell>
                    <TableCell className="hidden text-right tabular-nums @4xl:table-cell">{row.transferencias === undefined ? "—" : money.format(row.transferencias)}</TableCell>
                    <TableCell className="hidden text-right tabular-nums @4xl:table-cell">{row.tarjetas === undefined ? "—" : money.format(row.tarjetas)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money.format(row.closingAmount)}</TableCell>
                    <TableCell className="text-right tabular-nums"><Difference value={row.difference} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </main>
    </div>
  );
}
