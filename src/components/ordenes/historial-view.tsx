"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { FilterChips, type ChipOption } from "@/components/list-toolbar";
import { LegacyOrderList } from "@/components/ordenes/legacy-order-list";
import { OrderHistoryList } from "@/components/ordenes/order-history-list";

type Origin = "actuales" | "historicas";

const ORIGINS: ChipOption<Origin>[] = [
  { value: "actuales", label: "Actuales" },
  { value: "historicas", label: "Históricas" },
];

/** El historial lee las órdenes actuales o las del sistema anterior, con la misma vista. */
export function HistorialView() {
  const router = useRouter();
  const origin: Origin = useSearchParams().get("origen") === "historicas" ? "historicas" : "actuales";
  const chips = (
    <FilterChips
      label="Origen de las órdenes"
      caption="Origen:"
      value={origin}
      onChange={(next) => router.replace(next === "historicas" ? "/ordenes/historial?origen=historicas" : "/ordenes/historial", { scroll: false })}
      options={ORIGINS}
    />
  );
  return origin === "historicas" ? <LegacyOrderList origin={chips} /> : <OrderHistoryList view="historial" originFilter={chips} />;
}
