"use client";

import { useState } from "react";
import { usePaginatedQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { useOrg } from "@/components/providers/org-provider";
import { ActivityRows } from "@/components/activity/document-activity";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

const AREAS = [
  { value: undefined, label: "Todo" },
  { value: "ventas", label: "Ventas" },
  { value: "compras", label: "Compras" },
  { value: "caja", label: "Caja" },
  { value: "nomina", label: "Nómina" },
  { value: "ordenes", label: "Órdenes eliminadas" },
] as const;

export function BitacoraSettingsSection({ visible }: { visible: boolean }) {
  return visible ? <Bitacora /> : null;
}

function Bitacora() {
  const { orgId, isManager } = useOrg();
  const [area, setArea] = useState<(typeof AREAS)[number]["value"]>(undefined);
  const { results, status, loadMore } = usePaginatedQuery(api.activity.list, orgId && isManager ? { orgId, area } : "skip", { initialNumItems: 30 });

  if (orgId && !isManager) {
    return <p className="mx-auto w-full max-w-3xl py-10 text-center text-sm text-muted-foreground">Solo el propietario o un administrador puede ver la bitácora.</p>;
  }

  return (
    <section className="mx-auto w-full max-w-3xl space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Bitácora</h2>
        <p className="text-sm text-muted-foreground">Quién hizo qué en ventas, compras, caja y nómina. El detalle de cada orden está en la propia orden.</p>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar la bitácora">
        {AREAS.map((option) => (
          <Button key={option.label} type="button" size="sm" variant={area === option.value ? "default" : "outline"} aria-pressed={area === option.value} onClick={() => setArea(option.value)}>
            {option.label}
          </Button>
        ))}
      </div>
      <div className="rounded-xl border bg-card px-4 py-2">
        {status === "LoadingFirstPage" ? (
          <Skeleton className="my-2 h-40 w-full" />
        ) : results.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Aún no hay movimientos anotados.</p>
        ) : (
          <ActivityRows rows={results} />
        )}
      </div>
      {(status === "CanLoadMore" || status === "LoadingMore") && (
        <Button type="button" variant="outline" className="w-full" disabled={status === "LoadingMore"} onClick={() => loadMore(30)}>
          {status === "LoadingMore" ? "Cargando..." : "Ver más"}
        </Button>
      )}
    </section>
  );
}
