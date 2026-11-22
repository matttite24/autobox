"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { CsvImportDialog, type CsvPreviewColumn } from "@/components/csv/csv-import-dialog";
import {
  mapHeaderColumns,
  parseCsvNumber,
  parseCsvText,
  type ParsedCsvRow,
} from "@/lib/csv";
import * as money from "@convex/lib/money";

// ─── CSV template ────────────────────────────────────────────────────────────
// El campo "proveedor" debe coincidir exactamente con el nombre de un Proveedor registrado en Personas.
// Si coincide, se vincula automáticamente; si no, se guarda solo como texto de referencia.
const CSV_TEMPLATE = `nombre,sku,descripcion,categoria,cantidad,cantidad_minima,precio_costo,precio_venta,proveedor,ubicacion,estado
Aceite Motor 5W30,ACE001,Aceite sintético para motor,Lubricantes,10,2,8.50,14.99,Distribuidora X,A1,Activo
Filtro de Aire,FIL001,Filtro de aire universal,Filtros,5,1,3.20,7.99,,B2,Activo`;

type ProductRow = {
  name: string;
  sku?: string;
  description?: string;
  categoryName: string;
  quantity: number;
  minQuantity?: number;
  costPrice?: number;
  salePrice: number;
  supplier?: string;
  location?: string;
  status: "Activo" | "Inactivo";
};

// Alias aceptados por campo (se normalizan acentos, mayúsculas y separadores).
const HEADER_ALIASES = {
  name: ["nombre", "producto", "name"],
  sku: ["sku", "codigo_sku"],
  description: ["descripcion", "detalle", "description"],
  categoryName: ["categoria", "category"],
  quantity: ["cantidad", "stock", "existencias", "quantity", "qty"],
  minQuantity: ["cantidad_minima", "minimo", "stock_minimo", "min_quantity"],
  costPrice: ["precio_costo", "costo", "cost", "cost_price"],
  salePrice: ["precio_venta", "precio", "pvp", "price", "sale_price"],
  supplier: ["proveedor", "supplier"],
  location: ["ubicacion", "location"],
  status: ["estado", "status"],
};

// Orden posicional de respaldo cuando las cabeceras no coinciden (mismo orden de la plantilla).
const POSITIONAL_ORDER: (keyof typeof HEADER_ALIASES)[] = [
  "name", "sku", "description", "categoryName", "quantity", "minQuantity",
  "costPrice", "salePrice", "supplier", "location", "status",
];

function parseProducts(text: string): ParsedCsvRow<ProductRow>[] {
  const rows = parseCsvText(text);
  if (rows.length < 2) return [];

  const [header, ...dataRows] = rows;
  const mapped = mapHeaderColumns(header.cells, HEADER_ALIASES);
  const col = (cells: string[], field: keyof typeof HEADER_ALIASES): string | undefined => {
    const idx = mapped ? mapped[field] : POSITIONAL_ORDER.indexOf(field);
    const value = idx >= 0 ? cells[idx] : undefined;
    return value || undefined;
  };

  const seenSkus = new Set<string>();

  return dataRows.map(({ line, cells }) => {
    const errors: string[] = [];

    const name = col(cells, "name") ?? "";
    const sku = col(cells, "sku");
    const categoryName = col(cells, "categoryName") ?? "";
    const quantity = parseCsvNumber(col(cells, "quantity"));
    const minQuantity = parseCsvNumber(col(cells, "minQuantity"));
    const costPrice = parseCsvNumber(col(cells, "costPrice"));
    const salePrice = parseCsvNumber(col(cells, "salePrice"));
    const status = col(cells, "status")?.toLowerCase() === "inactivo" ? "Inactivo" : "Activo";

    if (!name) errors.push("Nombre requerido");
    if (!categoryName) errors.push("Categoría requerida");
    if (quantity === undefined || quantity < 0) errors.push("Cantidad inválida");
    if (salePrice === undefined || salePrice < 0) errors.push("Precio de venta inválido");
    if (sku) {
      const key = sku.toLowerCase();
      if (seenSkus.has(key)) errors.push("SKU repetido en el archivo");
      seenSkus.add(key);
    }

    return {
      line,
      valid: errors.length === 0,
      errors,
      data: {
        name,
        sku,
        description: col(cells, "description"),
        categoryName,
        quantity: quantity ?? 0,
        minQuantity,
        costPrice,
        salePrice: salePrice ?? 0,
        supplier: col(cells, "supplier"),
        location: col(cells, "location"),
        status,
      },
    };
  });
}

const COLUMNS: CsvPreviewColumn<ProductRow>[] = [
  {
    header: "Nombre",
    className: "max-w-[160px] truncate font-medium",
    render: (d) => d.name || <span className="text-destructive-foreground">—</span>,
  },
  { header: "SKU", className: "text-muted-foreground", render: (d) => d.sku ?? "—" },
  { header: "Categoría", render: (d) => d.categoryName || "—" },
  { header: "Cant.", align: "right", render: (d) => d.quantity },
  { header: "Costo", align: "right", className: "text-muted-foreground", render: (d) => (d.costPrice !== undefined ? money.format(d.costPrice) : "—") },
  { header: "Precio", align: "right", render: (d) => money.format(d.salePrice) },
];

import { BULK_IMPORT_CHUNK } from "@convex/lib/limits";

export function ImportCSVDialog({ orgId }: { orgId: Id<"organizations"> }) {
  const bulkCreate = useMutation(api.inventory.bulkCreate);
  const existingSkus = useQuery(api.inventory.skuList, { orgId });
  const skuSet = new Set(existingSkus ?? []);

  return (
    <CsvImportDialog<ProductRow>
      title="Importar productos desde CSV"
      description={
        <>
          Sube un archivo <code className="rounded bg-muted px-1 py-0.5 text-xs">.csv</code> para crear múltiples productos de una sola vez. Si el campo <strong>proveedor</strong> coincide con un Proveedor registrado en Personas, se vincula automáticamente.
        </>
      }
      templateCsv={CSV_TEMPLATE}
      templateFilename="plantilla_inventario.csv"
      parse={parseProducts}
      columns={COLUMNS}
      getWarning={(d) => (d.sku && skuSet.has(d.sku.toLowerCase()) ? "Ya existe en almacén" : null)}
      onImport={async (items) => {
        // Los archivos grandes se importan por tandas: una mutación tiene tope de lecturas y escrituras
        let created = 0;
        let skipped = 0;
        for (let i = 0; i < items.length; i += BULK_IMPORT_CHUNK) {
          const result = await bulkCreate({ orgId, items: items.slice(i, i + BULK_IMPORT_CHUNK) });
          created += result.created;
          skipped += result.skipped;
        }
        return { created, skipped };
      }}
      createdLabel="productos creados"
      skippedLabel="omitidos por SKU duplicado"
      importLabel={(n) => `Importar ${n} productos`}
      popupClassName="sm:max-w-4xl"
    />
  );
}
