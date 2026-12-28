"use client";

import { formatDay } from "@/lib/format-day";
import { useState } from "react";
import type { DateRange } from "react-day-picker";
import { searchMatcher } from "@convex/lib/searchText";
import { api } from "@convex/_generated/api";
import { useOrg } from "@/components/providers/org-provider";
import { useDebounce } from "@/hooks/use-debounce";
import { useStableQuery } from "@/hooks/use-stable-query";
import { SearchFilterBar } from "@/components/search-filter-bar";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CalendarIcon } from "@/components/icons";
import PresetCalendar from "@/components/p-calendar-21";
import type { FinanceTransaction } from "@/components/finanzas/movements-list";

const lastWeek = (): DateRange => {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - 7);
  return { from, to };
};

/**
 * Movimientos con su búsqueda. Bancos elige las fechas; la Caja (`openCash`) trae solo los de la caja abierta.
 */
export function useMovements({ openCash = false }: { openCash?: boolean } = {}) {
  const { orgId } = useOrg();
  const [search, setSearch] = useState("");
  const query = useDebounce(search).trim().toLowerCase();
  const [dateRange, setDateRange] = useState<DateRange | undefined>(lastWeek);
  // Mientras se elige el rango solo hay fecha inicial: se toma ese día, nunca todo el historial
  const from = dateRange?.from ?? lastWeek().from!;
  const to = dateRange?.to ?? dateRange?.from ?? new Date();
  const dashboard = useStableQuery(
    api.finances.getDashboard,
    !orgId
      ? "skip"
      : openCash
        ? { orgId, openCash: true }
        : { orgId, from: new Date(from).setHours(0, 0, 0, 0), to: new Date(to).setHours(23, 59, 59, 999) },
  );
  const matches = searchMatcher(query);
  const rows = ((dashboard?.transactions ?? []) as FinanceTransaction[]).filter((tx) =>
    matches(tx.description, tx.source, tx.kind, tx.method, tx.sourceModule),
  );
  const opened = dashboard?.session?.openedAt;
  const dateLabel = openCash
    ? opened
      ? `Desde la apertura del ${formatDay(opened)}`
      : "Caja cerrada"
    : `${formatDay(from)} - ${formatDay(to)}`;

  const toolbar = (
    <SearchFilterBar
      value={search}
      onValueChange={setSearch}
      onClear={() => {
        setSearch("");
        setDateRange(lastWeek());
      }}
      placeholder="Buscar transacciones, origen o medio"
    />
  );
  const calendar = (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="outline" size="sm" className="px-3">
            <CalendarIcon className="size-4" />
            Filtrar fechas
          </Button>
        }
      />
      <PopoverContent className="w-auto p-2">
        <PresetCalendar selected={dateRange} onSelect={setDateRange} disabled={[{ after: new Date() }]} />
      </PopoverContent>
    </Popover>
  );
  return { dashboard, rows, query, dateRange, dateLabel, toolbar, calendar };
}
