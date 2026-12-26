import { useMemo } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { ClientRole } from "@convex/lib/roles";
import { findPeople } from "@convex/lib/findPeople";

/**
 * Personas del taller, filtradas en el navegador. Todas las pantallas comparten una sola consulta: leer la lista
 * por cada rol o cada texto buscado gastaba la base de datos. Con `term` vacío no carga nada.
 */
export function usePeople(
  orgId: Id<"organizations"> | false | null | undefined,
  { role, term, withPlates }: { role?: ClientRole; term?: string; withPlates?: boolean } = {},
) {
  const active = orgId && term !== "" ? orgId : null;
  const people = useQuery(api.clients.get, active ? { orgId: active } : "skip");
  const plates = useQuery(api.vehicles.ownerPlates, active && withPlates ? { orgId: active } : "skip");
  return useMemo(
    () => (people && (!withPlates || plates) ? findPeople(people, { role, term, plates }) : undefined),
    [people, plates, role, term, withPlates],
  );
}
