"use client";

import { useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";

/**
 * Como `useQuery`, pero al cambiar la búsqueda o los filtros conserva el resultado anterior mientras llega el nuevo,
 * en lugar de volver al skeleton. Nunca muestra datos de otro taller.
 */
export function useStableQuery<Query extends FunctionReference<"query">>(
  query: Query,
  args: FunctionArgs<Query> | "skip",
): FunctionReturnType<Query> | undefined {
  const result = useQuery(query, args);
  const orgId = args === "skip" ? undefined : (args as { orgId?: string }).orgId;
  const [last, setLast] = useState<{ orgId?: string; data: FunctionReturnType<Query> }>();
  if (result !== undefined && (last?.data !== result || last.orgId !== orgId)) setLast({ orgId, data: result });
  return result ?? (last && last.orgId === orgId ? last.data : undefined);
}
