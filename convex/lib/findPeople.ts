import { hasRole, type ClientRole } from "./roles";
import { searchMatcher } from "./searchText";

type Person = {
  _id: string;
  type?: ClientRole;
  roles?: ClientRole[];
  name: string;
  documentId?: string;
  phone?: string;
  email?: string;
  company?: string;
};

export type PeopleFilter = {
  role?: ClientRole;
  term?: string;
  /** Con las placas, la búsqueda también encuentra al propietario de un vehículo. */
  plates?: { clientId: string; plate: string }[];
};

/** Filtra en el navegador la lista de personas ya cargada: nombre, RUC/CI, teléfono, correo, empresa y placa. */
export function findPeople<T extends Person>(people: T[], { role, term, plates = [] }: PeopleFilter): T[] {
  const matches = searchMatcher(term);
  const owned = new Map<string, string[]>();
  for (const { clientId, plate } of plates) owned.set(clientId, [...(owned.get(clientId) ?? []), plate]);
  return people.filter(
    (p) => (!role || hasRole(p, role)) && matches(p.name, p.documentId, p.phone, p.email, p.company, ...(owned.get(p._id) ?? [])),
  );
}
