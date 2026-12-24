"use client";

import { useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { useQuery as useLiveQuery } from "convex/react";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";

type Args<Query extends FunctionReference<"query">> = FunctionArgs<Query> | "skip";

function useKeepPrevious<Query extends FunctionReference<"query">>(
  result: FunctionReturnType<Query> | undefined,
  args: Args<Query>,
): FunctionReturnType<Query> | undefined {
  const orgId = args === "skip" ? undefined : (args as { orgId?: string }).orgId;
  const [last, setLast] = useState<{ orgId?: string; data: FunctionReturnType<Query> }>();
  if (result !== undefined && (last?.data !== result || last.orgId !== orgId)) setLast({ orgId, data: result });
  return result ?? (last && last.orgId === orgId ? last.data : undefined);
}

/**
 * Como `useQuery`, pero al cambiar la búsqueda o los filtros conserva el resultado anterior mientras llega el nuevo,
 * en lugar de volver al skeleton. Nunca muestra datos de otro taller.
 */
export function useStableQuery<Query extends FunctionReference<"query">>(query: Query, args: Args<Query>) {
  return useKeepPrevious<Query>(useQuery(query, args), args);
}

/**
 * Igual, para consultas que leen el catálogo entero: al salir de la pantalla se cancelan. Con la caché seguirían
 * vivas y el servidor las repetiría con cada cambio del almacén.
 */
export function useHeavyQuery<Query extends FunctionReference<"query">>(query: Query, args: Args<Query>) {
  return useKeepPrevious<Query>(useLiveQuery(query, args), args);
}
