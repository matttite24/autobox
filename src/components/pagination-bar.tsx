"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { usePageSize } from "@/hooks/use-page-size";

type PaginationBarProps = {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  /** Sin definir mientras carga: no se dice «0 resultados» hasta saberlo. */
  total: number | undefined;
  /** Cantidad por página de partida de la lista; la persona puede cambiarla. */
  pageSize?: number;
};

/** Primera, última y las vecinas de la actual; `null` marca un salto. Siempre ocupa lo mismo (hasta 7). */
function pageNumbers(page: number, total: number): (number | null)[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  if (page <= 4) return [1, 2, 3, 4, 5, null, total];
  if (page >= total - 3) return [1, null, total - 4, total - 3, total - 2, total - 1, total];
  return [1, null, page - 1, page, page + 1, null, total];
}

export function PaginationBar({ page, totalPages, onPageChange, total, pageSize = 20 }: PaginationBarProps) {
  const [size, setSize] = usePageSize(pageSize);
  const options = (pageSize === 12 ? [12, 24, 48, 96] : pageSize === 10 ? [10, 20, 50] : [pageSize, 50, 100]).map((value) => ({ value, label: String(value) }));
  const pages = Math.max(1, totalPages);

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex items-center gap-2 whitespace-nowrap text-xs text-muted-foreground sm:text-sm">
        <span className="hidden sm:inline">Por página</span>
        <Select items={options} value={size} onValueChange={(value) => setSize(value as number)}>
          <SelectTrigger aria-label="Cantidad por página" className="w-18 min-w-none" size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectPopup popupClassName="min-w-20">
            {options.map(({ label, value }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        {total === undefined ? (
          <Skeleton className="h-4 w-20" />
        ) : (
          <span>
            <strong className="font-medium tabular-nums text-foreground">{total.toLocaleString("en-US")}</strong> {total === 1 ? "resultado" : "resultados"}
          </span>
        )}
      </div>

      <nav aria-label="Paginación" className="ml-auto flex items-center gap-1">
        <Button size="icon-sm" variant="outline" aria-label="Página anterior" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
          <ChevronLeftIcon className="size-4" />
        </Button>
        {pageNumbers(page, pages).map((number, i) =>
          number === null ? (
            <span key={`salto-${i}`} className="hidden w-7 text-center text-sm text-muted-foreground sm:inline">…</span>
          ) : (
            <Button
              key={number}
              size="sm"
              variant={number === page ? "default" : "ghost"}
              aria-label={`Página ${number}`}
              aria-current={number === page ? "page" : undefined}
              className="hidden min-w-8 tabular-nums sm:inline-flex"
              onClick={() => onPageChange(number)}
            >
              {number}
            </Button>
          ),
        )}
        <span className="px-2 text-sm tabular-nums text-muted-foreground sm:hidden">{page} / {pages}</span>
        <Button size="icon-sm" variant="outline" aria-label="Página siguiente" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>
          <ChevronRightIcon className="size-4" />
        </Button>
      </nav>
    </div>
  );
}
