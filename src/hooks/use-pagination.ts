import { useState } from "react";
import { usePageSize } from "@/hooks/use-page-size";

/**
 * `resetKey` son la búsqueda y los filtros: al cambiar se vuelve a la primera página. Que los datos se actualicen
 * (un ajuste, un cobro, otra persona editando) no mueve de página.
 */
export function usePagination<T>(items: T[] | undefined, defaultPageSize = 20, resetKey: unknown = "") {
  const [pageSize] = usePageSize(defaultPageSize);
  const key = JSON.stringify([resetKey, pageSize]);
  const [state, setState] = useState({ key, page: 1 });
  if (state.key !== key) setState({ key, page: 1 });
  const setPage = (page: number) => setState({ key, page });

  const totalPages = items ? Math.max(1, Math.ceil(items.length / pageSize)) : 1;
  const safePage = Math.min(state.key === key ? state.page : 1, totalPages);
  const paginatedItems = items?.slice((safePage - 1) * pageSize, safePage * pageSize);

  return {
    page: safePage,
    setPage,
    totalPages,
    paginatedItems,
    /** Sin definir mientras carga. */
    total: items?.length,
  };
}
