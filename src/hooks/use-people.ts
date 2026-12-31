import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";

type OrgId = Id<"organizations"> | false | null | undefined;

/** Los proveedores o los trabajadores del taller, que son pocos. A un cliente se le busca con `usePeopleSearch`. */
export function usePeople(orgId: OrgId, type: "Proveedor" | "Trabajador") {
  return useQuery(api.clients.get, orgId ? { orgId, type } : "skip");
}

/** Personas que coinciden con lo escrito (también por placa), buscadas en el servidor. Sin texto no carga nada. */
export function usePeopleSearch(orgId: OrgId, term: string, type?: "Cliente") {
  return useQuery(api.clients.search, orgId && term.trim() ? { orgId, type, query: term } : "skip");
}

/** Todas las personas. Lee la lista entera: solo para comparar con un archivo que se importa. */
export function useAllPeople(orgId: OrgId) {
  return useQuery(api.clients.get, orgId ? { orgId } : "skip");
}
