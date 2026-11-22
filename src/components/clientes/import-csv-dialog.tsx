"use client";

import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { CsvImportDialog, type CsvPreviewColumn } from "@/components/csv/csv-import-dialog";
import { EMAIL_RE, mapHeaderColumns, parseCsvText, type ParsedCsvRow } from "@/lib/csv";

const CSV_TEMPLATE = `tipo,nombre,documento,correo,telefono,empresa
Cliente,Juan Pérez,1234567890,juan@email.com,0991234567,
Proveedor,Distribuidora XYZ,0987654321,ventas@xyz.com,022345678,Distribuidora XYZ S.A.
Cliente/Proveedor,Repuestos Andina,1791234567001,info@andina.com,023456789,Repuestos Andina Cía.
Trabajador,María García,0912345678,maria@email.com,0998765432,`;

type PersonRole = "Cliente" | "Proveedor" | "Trabajador";

type PersonRow = {
  roles: PersonRole[];
  name: string;
  documentId?: string;
  email?: string;
  phone?: string;
  company?: string;
};

const HEADER_ALIASES = {
  roles: ["tipo", "tipos", "rol", "roles", "type"],
  name: ["nombre", "razon_social", "name"],
  documentId: ["documento", "cedula", "ruc", "identificacion", "document_id", "dni"],
  email: ["correo", "email", "correo_electronico", "e_mail"],
  phone: ["telefono", "celular", "phone", "movil"],
  company: ["empresa", "compania", "company"],
};

const POSITIONAL_ORDER: (keyof typeof HEADER_ALIASES)[] = [
  "roles", "name", "documentId", "email", "phone", "company",
];

const VALID_ROLES: PersonRole[] = ["Cliente", "Proveedor", "Trabajador"];

// Acepta "Cliente", "cliente/proveedor", "Cliente + Trabajador", etc.
function parseRoles(raw: string | undefined): { roles: PersonRole[]; invalid: string[] } {
  if (!raw?.trim()) return { roles: ["Cliente"], invalid: [] };
  const roles: PersonRole[] = [];
  const invalid: string[] = [];
  for (const part of raw.split(/[/+|,]/)) {
    const token = part.trim();
    if (!token) continue;
    const match = VALID_ROLES.find((r) => r.toLowerCase() === token.toLowerCase());
    if (!match) invalid.push(token);
    else if (!roles.includes(match)) roles.push(match);
  }
  return { roles: roles.length > 0 ? roles : ["Cliente"], invalid };
}

function parsePersonas(text: string): ParsedCsvRow<PersonRow>[] {
  const rows = parseCsvText(text);
  if (rows.length < 2) return [];

  const [header, ...dataRows] = rows;
  const mapped = mapHeaderColumns(header.cells, HEADER_ALIASES);
  const col = (cells: string[], field: keyof typeof HEADER_ALIASES): string | undefined => {
    const idx = mapped ? mapped[field] : POSITIONAL_ORDER.indexOf(field);
    const value = idx >= 0 ? cells[idx] : undefined;
    return value || undefined;
  };

  const seenDocs = new Set<string>();

  return dataRows.map(({ line, cells }) => {
    const errors: string[] = [];

    const { roles, invalid } = parseRoles(col(cells, "roles"));
    if (invalid.length > 0) {
      errors.push(`Tipo inválido "${invalid[0]}" (usa Cliente, Proveedor o Trabajador)`);
    }

    const name = col(cells, "name") ?? "";
    const documentId = col(cells, "documentId");
    const email = col(cells, "email");

    if (!name) errors.push("Nombre requerido");
    if (email && !EMAIL_RE.test(email)) errors.push("Correo inválido");
    if (documentId) {
      if (seenDocs.has(documentId)) errors.push("Documento repetido en el archivo");
      seenDocs.add(documentId);
    }

    return {
      line,
      valid: errors.length === 0,
      errors,
      data: {
        roles,
        name,
        documentId,
        email,
        phone: col(cells, "phone"),
        company: col(cells, "company"),
      },
    };
  });
}

const COLUMNS: CsvPreviewColumn<PersonRow>[] = [
  { header: "Tipo", render: (d) => d.roles.join(" / ") },
  {
    header: "Nombre",
    className: "max-w-[160px] truncate font-medium",
    render: (d) => d.name || <span className="text-destructive-foreground">—</span>,
  },
  { header: "Documento", className: "text-muted-foreground", render: (d) => d.documentId ?? "—" },
  { header: "Correo", className: "max-w-[140px] truncate text-muted-foreground", render: (d) => d.email ?? "—" },
];

export function ImportPersonasCSVDialog({ orgId }: { orgId: Id<"organizations"> }) {
  const bulkCreate = useMutation(api.clients.bulkCreate);

  return (
    <CsvImportDialog<PersonRow>
      title="Importar personas desde CSV"
      description={
        <>
          Sube un archivo <code className="rounded bg-muted px-1 py-0.5 text-xs">.csv</code> para crear múltiples clientes, proveedores o trabajadores de una sola vez. Puedes combinar tipos con <code className="rounded bg-muted px-1 py-0.5 text-xs">/</code>, por ejemplo <strong>Cliente/Proveedor</strong>.
        </>
      }
      templateCsv={CSV_TEMPLATE}
      templateFilename="plantilla_personas.csv"
      parse={parsePersonas}
      columns={COLUMNS}
      onImport={(items) => bulkCreate({ orgId, items })}
      createdLabel="personas creadas"
      skippedLabel="omitidas por documento duplicado"
      importLabel={(n) => `Importar ${n} personas`}
    />
  );
}
