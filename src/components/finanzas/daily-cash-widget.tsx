"use client";

import { formatDay } from "@/lib/format-day";
import Link from "next/link";
import { useConvexAuth } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { useOrg } from "@/components/providers/org-provider";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { ChevronRightIcon } from "@/components/icons";
import * as money from "@convex/lib/money";
import { isStaleCash } from "@convex/lib/dates";

/**
 * Caja del día en una línea de lectura: estado, efectivo y saldo. Toda la tarjeta lleva a la Caja.
 * Con la caja abierta se tiñe de verde suave (es lo que importa saber al entrar); cerrada, queda neutra.
 */
export function DailyCashWidget() {
  const { orgId } = useOrg();
  const { isAuthenticated } = useConvexAuth();

  const cash = useQuery(api.finances.cashSummary, isAuthenticated && orgId ? { orgId } : "skip");

  const loading = cash === undefined;
  const isOpen = !!cash;
  const stale = !!cash && isStaleCash(cash.openedAt);
  const openingDate = cash?.openingDate;
  const openedBy = cash?.openedBy;
  const entradas = cash?.sessionIn ?? 0;
  const closing = cash?.closing ?? 0;

  return (
    <Link
      href="/caja"
      className={cn(
        "group flex h-full flex-col gap-5 rounded-xl border p-5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
        isOpen ? "border-success/25 bg-success/5 hover:border-success/40" : "bg-card hover:border-foreground/20",
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">Caja diaria</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {loading
              ? "Consultando la caja…"
              : isOpen && openingDate
              ? `Abierta el ${formatDay(openingDate)}${openedBy ? ` por ${openedBy}` : ""}`
              : "La caja está cerrada"}
          </p>
        </div>
        {!loading && (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium">
            <span className={cn("size-1.5 rounded-full", isOpen ? "bg-success" : "bg-muted-foreground")} aria-hidden="true" />
            {isOpen ? "Abierta" : "Cerrada"}
          </span>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-4">
        <div>
          <dt className="text-xs text-muted-foreground">Entradas</dt>
          <dd className="mt-0.5 text-xl font-semibold tabular-nums">{loading ? <Skeleton className="h-7 w-20" /> : money.format(entradas)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Saldo en caja</dt>
          <dd className="mt-0.5 text-xl font-semibold tabular-nums">{loading ? <Skeleton className="h-7 w-20" /> : money.format(closing)}</dd>
        </div>
      </dl>

      <span className="mt-auto flex items-center gap-1.5 text-xs text-muted-foreground transition-colors group-hover:text-foreground">
        {loading ? "Ir a Caja diaria" : stale ? "Caja de un día anterior: ciérrala para operar" : isOpen ? "Gestionar la caja en Caja diaria" : "Abrir la caja en Caja diaria"}
        <ChevronRightIcon className="size-3.5" aria-hidden="true" />
      </span>
    </Link>
  );
}
