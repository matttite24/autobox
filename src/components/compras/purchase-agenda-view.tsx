"use client";

import { searchMatcher } from "@convex/lib/searchText";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PurchasePaymentDialog } from "@/components/compras/purchase-payment-dialog";
import { emptyPaymentDraft } from "@/components/compras/payment-method-fields";
import { documentLabel } from "@/lib/purchase-document";
import { daysText, type PurchaseRow } from "@/lib/purchase-view";
import * as money from "@convex/lib/money";
import { isOverdue } from "@convex/lib/installments";

const DAY = 24 * 60 * 60 * 1000;

type Entry = {
  key: string;
  row: PurchaseRow;
  dueDate?: number;
  amount: number;
  /** «Cuota 2 de 3» o vacío si la compra no tiene plan. */
  detail: string;
  method?: "Efectivo" | "Tarjeta" | "Transferencia" | "Cheque";
  overdue: boolean;
};

const GROUPS = [
  { id: "overdue", title: "Vencidas", tone: "text-destructive-foreground" },
  { id: "week", title: "Esta semana", tone: "text-warning-foreground" },
  { id: "month", title: "Próximos 30 días", tone: "text-foreground" },
  { id: "later", title: "Más adelante", tone: "text-foreground" },
  { id: "none", title: "Sin fecha de pago", tone: "text-muted-foreground" },
] as const;

const day = (timestamp: number) => new Date(timestamp).toLocaleDateString("es-EC", { weekday: "short", day: "2-digit", month: "short" });

/** Cada cuota (o saldo) pendiente de todas las compras, agrupada por cuándo toca pagarla. */
export function PurchaseAgendaView({ rows, search, now }: { rows: PurchaseRow[]; search: string; now: number }) {
  const [paying, setPaying] = useState<Entry | null>(null);
  const [open, setOpen] = useState(false);

  const groups = useMemo(() => {
    const term = search.trim().toLowerCase();
    const entries: Entry[] = [];
    for (const row of rows) {
      if (!row.owes) continue;
      const { purchase } = row;
      if (!searchMatcher(term)(purchase.supplierName, purchase.number)) continue;
      if (row.schedule.length) {
        for (const installment of row.schedule) {
          if (money.compare(installment.balance, 0) <= 0) continue;
          entries.push({ key: `${purchase._id}-${installment.id}`, row, dueDate: installment.dueDate, amount: installment.balance, detail: `Cuota ${installment.index} de ${row.schedule.length}`, method: installment.method, overdue: installment.status === "Vencida" });
        }
      } else {
        entries.push({ key: String(purchase._id), row, dueDate: purchase.dueDate, amount: row.balance, detail: "", overdue: row.overdue });
      }
    }
    const bucket = (entry: Entry) =>
      entry.dueDate === undefined ? "none" : isOverdue(entry.dueDate, now) ? "overdue" : entry.dueDate <= now + 7 * DAY ? "week" : entry.dueDate <= now + 30 * DAY ? "month" : "later";
    return GROUPS.map((group) => {
      const items = entries.filter((entry) => bucket(entry) === group.id).sort((a, b) => (a.dueDate ?? 0) - (b.dueDate ?? 0));
      return { ...group, items, total: money.sum(items.map((item) => item.amount)) };
    }).filter((group) => group.items.length > 0);
  }, [rows, search, now]);

  const pay = (entry: Entry) => {
    setPaying(entry);
    setOpen(true);
  };

  if (groups.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-card py-12 text-muted-foreground">
        <p>{search.trim() ? "Ningún pago pendiente coincide con la búsqueda." : "No hay pagos pendientes a proveedores."}</p>
      </div>
    );
  }

  return (
    <>
      <div className="space-y-6">
        {groups.map((group) => (
          <section key={group.id} aria-label={group.title}>
            <header className="mb-2 flex items-baseline justify-between px-1">
              <h2 className={`text-sm font-semibold ${group.tone}`}>
                {group.title} <span className="font-normal text-muted-foreground">· {group.items.length}</span>
              </h2>
              <span className="text-sm font-semibold tabular-nums">{money.format(group.total)}</span>
            </header>
            <ul className="divide-y rounded-xl border bg-card">
              {group.items.map((entry) => {
                const { purchase } = entry.row;
                return (
                  <li key={entry.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                    <div className="w-28 shrink-0 text-sm">
                      <p className="font-medium capitalize">{entry.dueDate !== undefined ? day(entry.dueDate) : "—"}</p>
                      {entry.dueDate !== undefined && <p className={`text-xs ${entry.overdue ? "text-destructive-foreground" : "text-muted-foreground"}`}>{daysText(entry.dueDate, now)}</p>}
                    </div>
                    <Link href={`/compras/${purchase._id}`} className="min-w-0 flex-1 rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50">
                      <span className="block truncate text-sm font-semibold">{purchase.supplierName}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {documentLabel(purchase.documentType, purchase.number)}
                        {entry.detail && ` · ${entry.detail}`}
                        {entry.method && ` · ${entry.method}`}
                      </span>
                    </Link>
                    {entry.overdue && <Badge variant="error" size="sm">Vencida</Badge>}
                    <span className="w-24 shrink-0 text-right text-sm font-semibold tabular-nums">{money.format(entry.amount)}</span>
                    <Button size="sm" variant={entry.overdue ? "destructive" : "outline"} onClick={() => pay(entry)}>Pagar</Button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      {paying && (
        <PurchasePaymentDialog
          purchase={paying.row.purchase}
          balance={paying.row.balance}
          open={open}
          onOpenChange={setOpen}
          initial={{ ...emptyPaymentDraft(paying.amount), method: paying.method ?? "Efectivo" }}
          title={paying.detail ? `Pagar ${paying.detail.toLowerCase()}` : "Registrar pago"}
        />
      )}
    </>
  );
}
