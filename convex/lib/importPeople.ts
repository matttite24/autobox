/** Reglas de la importación de personas: conciliar columnas y validar filas. */
import { isDamagedNumber, mapColumns, normalize, restoreZero } from "./importShared";

export type Role = "Cliente" | "Proveedor" | "Trabajador";

export const PERSON_FIELDS = [
  { key: "name", label: "Nombre o razón social", required: true, aliases: ["nombre", "nombres", "razon social", "nombre completo", "cliente", "proveedor", "name"] },
  { key: "lastName", label: "Apellidos (se unen al nombre)", aliases: ["apellido", "apellidos", "last name"] },
  { key: "documentId", label: "CI / RUC", aliases: ["documento", "cedula", "ruc", "ci", "identificacion", "cedula ruc", "ci ruc", "numero de identificacion", "dni"] },
  { key: "roles", label: "Tipo", aliases: ["tipo", "tipos", "rol", "roles", "type"] },
  { key: "phone", label: "Teléfono", aliases: ["telefono", "celular", "movil", "phone", "telefono celular", "contacto"] },
  { key: "email", label: "Correo", aliases: ["correo", "email", "e mail", "correo electronico", "mail"] },
  { key: "company", label: "Empresa", aliases: ["empresa", "compania", "company", "nombre comercial"] },
  { key: "address", label: "Dirección", aliases: ["direccion", "domicilio", "address"] },
  { key: "notes", label: "Notas", aliases: ["notas", "nota", "observaciones", "comentarios", "notes"] },
] as const;

export type FieldKey = (typeof PERSON_FIELDS)[number]["key"];
/** Columna de origen de cada campo; -1 = no se importa. */
export type Mapping = Record<FieldKey, number>;

export type Person = {
  /** Solo cuando el archivo trae el tipo; si no, se usa `type` para las personas nuevas. */
  roles?: Role[];
  type: Role;
  name: string;
  documentId?: string;
  email?: string;
  phone?: string;
  company?: string;
  address?: string;
  notes?: string;
};

export type PersonRow = { line: number; data: Person; errors: string[]; duplicateOf?: string };

export const autoMap = (headers: string[]): Mapping => mapColumns(PERSON_FIELDS, headers);

export { restoreZero };

const ROLE_WORDS: Record<string, Role> = {
  cliente: "Cliente", clientes: "Cliente",
  proveedor: "Proveedor", proveedores: "Proveedor",
  trabajador: "Trabajador", trabajadores: "Trabajador", empleado: "Trabajador", tecnico: "Trabajador",
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function buildPeople(
  rows: { line: number; cells: string[] }[],
  mapping: Mapping,
  options: { defaultRole: Role; fixZeros: boolean; existing: { name: string; documentId?: string }[] },
): PersonRow[] {
  const byDocument = new Map(options.existing.flatMap((p) => (p.documentId ? [[p.documentId.trim(), p.name] as const] : [])));
  const seen = new Set<string>();

  return rows.map(({ line, cells }) => {
    const value = (key: FieldKey) => (mapping[key] >= 0 ? (cells[mapping[key]] ?? "").trim() : "");
    const errors: string[] = [];

    const roles: Role[] = [];
    for (const part of value("roles").split(/[/+|,;]/)) {
      const word = normalize(part);
      if (!word) continue;
      const role = ROLE_WORDS[word];
      if (!role) errors.push(`Tipo no reconocido: ${part.trim()}`);
      else if (!roles.includes(role)) roles.push(role);
    }

    const name = [value("name"), value("lastName")].filter(Boolean).join(" ");
    if (!name) errors.push("Falta el nombre");

    let documentId = value("documentId");
    let phone = value("phone");
    if (options.fixZeros) {
      documentId = restoreZero("documentId", documentId);
      phone = restoreZero("phone", phone);
    }
    if (isDamagedNumber(documentId)) errors.push("CI/RUC dañado: formatea la columna como texto");
    if (documentId) {
      if (seen.has(documentId)) errors.push("CI/RUC repetido en el archivo");
      seen.add(documentId);
    }

    const email = value("email").toLowerCase();
    if (email && !EMAIL.test(email)) errors.push("Correo no válido");

    return {
      line,
      errors,
      duplicateOf: documentId ? byDocument.get(documentId) : undefined,
      data: {
        roles: roles.length ? roles : undefined,
        type: options.defaultRole,
        name,
        documentId: documentId || undefined,
        email: email || undefined,
        phone: phone || undefined,
        company: value("company") || undefined,
        address: value("address") || undefined,
        notes: value("notes") || undefined,
      },
    };
  });
}
