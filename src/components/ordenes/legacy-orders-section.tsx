"use client";

import { useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import * as money from "@convex/lib/money";
import { LegacyOrderSheet } from "@/components/ordenes/legacy-order-sheet";

/** «Historial anterior» en la ficha de un cliente o vehículo. No ocupa espacio si no hay nada. */
export function LegacyOrdersSection(props: { clientId: Id<"clients"> } | { vehicleId: Id<"vehicles"> }) {
  const byClient = useQuery(api.legacyOrders.byClient, "clientId" in props ? { clientId: props.clientId } : "skip");
  const byVehicle = useQuery(api.legacyOrders.byVehicle, "vehicleId" in props ? { vehicleId: props.vehicleId } : "skip");
  const orders = byClient ?? byVehicle;
  const [openId, setOpenId] = useState<Id<"legacy_orders"> | null>(null);
  if (!orders?.length) return null;

  return (
    <section className="space-y-2 pt-4">
      <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">Historial anterior · {orders.length}</h3>
      <ul className="divide-y divide-border/60">
        {orders.map((order) => (
          <li key={order._id}>
            <button
              type="button"
              onClick={() => setOpenId(order._id)}
              className="flex w-full items-center gap-3 px-1 py-3 text-left outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/40"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{order.number}</span>
                <span className="block text-xs text-muted-foreground">{format(order.date, "d MMM yyyy", { locale: es })} · {order.status}</span>
              </span>
              <span className="text-sm font-medium tabular-nums">{money.format(order.total)}</span>
            </button>
          </li>
        ))}
      </ul>
      <LegacyOrderSheet id={openId} onClose={() => setOpenId(null)} />
    </section>
  );
}
