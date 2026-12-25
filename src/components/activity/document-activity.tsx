"use client";

import { useQuery } from "convex-helpers/react/cache";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { Skeleton } from "@/components/ui/skeleton";

type Row = { _id: string; at: number; text: string; user?: string; label?: string };

export function ActivityRows({ rows }: { rows: Row[] }) {
  return (
    <ul className="divide-y">
      {rows.map((row) => (
        <li key={row._id} className="py-2">
          <p className="text-sm">
            {row.label && <span className="mr-1.5 font-medium">{row.label}</span>}
            {row.text}
          </p>
          <p className="text-xs text-muted-foreground">
            {format(row.at, "d MMM yyyy, HH:mm", { locale: es })}
            {row.user ? ` · ${row.user}` : ""}
          </p>
        </li>
      ))}
    </ul>
  );
}

/** Quién hizo qué en una venta o compra. */
export function DocumentActivity({ orgId, refId }: { orgId: Id<"organizations">; refId: string }) {
  const rows = useQuery(api.activity.forDocument, { orgId, refId });
  if (rows === undefined) return <Skeleton className="h-16 w-full" />;
  if (rows.length === 0) return <p className="py-4 text-center text-sm text-muted-foreground">Sin movimientos anotados.</p>;
  return <ActivityRows rows={rows} />;
}
