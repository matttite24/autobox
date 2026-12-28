"use client";

import { formatDay } from "@/lib/format-day";
import Link from "next/link";
import { useConvexAuth } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { useOrg } from "@/components/providers/org-provider";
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

  // Día local del navegador
  const todayStart = new Date().setHours(0, 0, 0, 0);
  const todayEnd = new Date().setHours(23, 59, 59, 999);

  const dashboard = useQuery(
    api.finances.getDashboard,
    isAuthenticated && orgId ? { orgId, from: todayStart, to: todayEnd } : "skip",
  );

  const isOpen = dashboard?.session?.status === "open";
  const stale = isOpen && isStaleCash(dashboard!.session!.openedAt);
  const openingDate = dashboard?.session?.openingDate;
  const openedBy = dashboard?.session?.openedBy;
  const entradas = dashboard?.totals?.sessionIn ?? 0;
  const closing = dashboard?.totals?.closing ?? 0;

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
            {isOpen && openingDate
              ? `Abierta el ${formatDay(openingDate)}${openedBy ? ` por ${openedBy}` : ""}`
              : "La caja está cerrada"}
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium">
          <span className={cn("size-1.5 rounded-full", isOpen ? "bg-success" : "bg-muted-foreground")} aria-hidden="true" />
          {isOpen ? "Abierta" : "Cerrada"}
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-4">
        <div>
          <dt className="text-xs text-muted-foreground">Entradas</dt>
          <dd className="mt-0.5 text-xl font-semibold tabular-nums">{money.format(entradas)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Saldo en caja</dt>
          <dd className="mt-0.5 text-xl font-semibold tabular-nums">{money.format(closing)}</dd>
        </div>
      </dl>

      <span className="mt-auto flex items-center gap-1.5 text-xs text-muted-foreground transition-colors group-hover:text-foreground">
        {stale ? "Caja de un día anterior: ciérrala para operar" : isOpen ? "Gestionar la caja en Caja diaria" : "Abrir la caja en Caja diaria"}
        <ChevronRightIcon className="size-3.5" aria-hidden="true" />
      </span>
    </Link>
  );
}
