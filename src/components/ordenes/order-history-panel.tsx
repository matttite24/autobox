"use client";

import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { Skeleton } from "@/components/ui/skeleton";

const dayOf = (at: number) => new Date(at).toLocaleDateString("es-EC", { day: "numeric", month: "long", year: "numeric" });
const timeOf = (at: number) => new Date(at).toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" });

/** Lo que le ha pasado a la orden, del cambio más reciente al más antiguo, agrupado por día. */
export function OrderHistoryPanel({ orderId }: { orderId: Id<"work_orders"> }) {
  const history = useQuery(api.orderHistory.list, { id: orderId });
  if (!history) return <Skeleton className="h-24 w-full" />;

  const days = new Map<string, typeof history.rows>();
  for (const row of history.rows) days.set(dayOf(row.at), [...(days.get(dayOf(row.at)) ?? []), row]);

  return (
    <div className="space-y-5">
      {[...days].map(([day, rows]) => (
        <section key={day} className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{day}</p>
          <ol className="ml-1 border-l">
            {rows.map((row) => (
              <li key={row.key} className="relative pb-3 pl-4 last:pb-0">
                <span aria-hidden="true" className="absolute -left-[4.5px] top-1.5 size-2 rounded-full bg-muted-foreground/60" />
                <p className="break-words text-sm leading-snug">
                  {row.text}
                  {row.when ? `: ${dayOf(row.when)}, ${timeOf(row.when)}` : ""}
                </p>
                <p className="text-xs text-muted-foreground">
                  {timeOf(row.at)}
                  {row.user ? ` · ${row.user}` : ""}
                </p>
              </li>
            ))}
          </ol>
        </section>
      ))}
      {!history.complete && (
        <p className="text-xs text-muted-foreground">
          Esta orden es anterior al historial: de antes solo aparecen la creación, los cobros, el almacén, las facturas y el último cambio de estado.
        </p>
      )}
    </div>
  );
}
