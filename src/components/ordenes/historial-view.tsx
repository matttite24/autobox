"use client";

import { useContext } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { FiltersInSheet } from "@/components/list-toolbar";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { LegacyOrderList } from "@/components/ordenes/legacy-order-list";
import { OrderHistoryList } from "@/components/ordenes/order-history-list";

type Origin = "actuales" | "historicas";

/** Elige entre dos listas distintas, no filtra: por eso es un interruptor y no más chips junto a los de estado. */
function OriginSwitch({ value, onChange }: { value: Origin; onChange: (value: Origin) => void }) {
  const inSheet = useContext(FiltersInSheet);
  return (
    <div className="flex shrink-0 flex-col gap-2">
      {inSheet && <span className="text-sm font-medium">Origen</span>}
      <ToggleGroup variant="outline" size="sm" value={[value]} onValueChange={(next) => next[0] && onChange(next[0] as Origin)} aria-label="Origen de las órdenes">
        <ToggleGroupItem value="actuales">Actuales</ToggleGroupItem>
        <ToggleGroupItem value="historicas">Históricas</ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
}

/** El historial lee las órdenes actuales o las del sistema anterior, con la misma vista. */
export function HistorialView() {
  const router = useRouter();
  const origin: Origin = useSearchParams().get("origen") === "historicas" ? "historicas" : "actuales";
  const chips = (
    <OriginSwitch
      value={origin}
      onChange={(next) => router.replace(next === "historicas" ? "/ordenes/historial?origen=historicas" : "/ordenes/historial", { scroll: false })}
    />
  );
  return origin === "historicas" ? <LegacyOrderList origin={chips} /> : <OrderHistoryList view="historial" originFilter={chips} />;
}
