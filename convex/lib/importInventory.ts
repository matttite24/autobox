/** Reglas de la importación del almacén. Las filas del mismo producto se juntan: cada una es un lote. */
import { mapColumns, normalize } from "./importShared";
import { normalizeUnit } from "./units";

export const ITEM_FIELDS = [
  { key: "name", label: "Nombre", required: true, aliases: ["nombre", "producto", "articulo", "item", "name", "nombre del producto"] },
  { key: "brand", label: "Marca", aliases: ["marca", "brand", "fabricante", "marca del producto"] },
  { key: "unit", label: "Unidad de medida", aliases: ["unidad", "unidad de medida", "u medida", "um", "medida", "unit", "und"] },
  { key: "partNumber", label: "N° de parte original", aliases: ["numero de parte", "n de parte", "no de parte", "num parte", "parte original", "numero de parte original", "part number", "oem", "codigo oem", "referencia"] },
  { key: "altPartNumbers", label: "N° de parte alterno", aliases: ["numero de parte alterno", "parte alterno", "parte alterna", "alterno", "alternos", "equivalente", "equivalentes", "codigo alterno", "referencia alterna"] },
  { key: "sku", label: "SKU", aliases: ["sku", "codigo sku"] },
  { key: "code", label: "Código interno", aliases: ["codigo", "codigo interno", "code", "cod"] },
  { key: "category", label: "Categoría", aliases: ["categoria", "category", "grupo", "linea", "familia"] },
  { key: "quantity", label: "Cantidad", aliases: ["cantidad", "stock", "existencias", "existencia", "saldo", "quantity", "qty"] },
  { key: "minQuantity", label: "Stock mínimo", aliases: ["stock minimo", "cantidad minima", "minimo", "min quantity"] },
  { key: "costPrice", label: "Costo", aliases: ["costo", "precio costo", "precio de costo", "costo unitario", "precio compra", "precio de compra", "cost"] },
  { key: "salePrice", label: "Precio de venta", aliases: ["precio", "precio venta", "precio de venta", "pvp", "sale price", "price"] },
  { key: "supplier", label: "Proveedor", aliases: ["proveedor", "supplier"] },
  { key: "location", label: "Ubicación", aliases: ["ubicacion", "location", "estante", "percha"] },
  { key: "description", label: "Descripción", aliases: ["descripcion", "detalle", "description"] },
  { key: "status", label: "Estado", aliases: ["estado", "status"] },
] as const;

export type ItemFieldKey = (typeof ITEM_FIELDS)[number]["key"];
export type ItemMapping = Record<ItemFieldKey, number>;

export const autoMapItems = (headers: string[]): ItemMapping => mapColumns(ITEM_FIELDS, headers);

export type ImportLot = { quantity: number; unitCost: number; supplier?: string };

export type ImportItem = {
  name: string;
  brand?: string;
  unit?: string;
  sku?: string;
  code?: string;
  partNumber?: string;
  altPartNumbers?: string;
  category?: string;
  description?: string;
  location?: string;
  minQuantity?: number;
  costPrice?: number;
  salePrice?: number;
  status?: "Activo" | "Inactivo";
  lots: ImportLot[];
};

export type ItemRow = {
  line: number;
  errors: string[];
  duplicateOf?: string;
  /** Fila anterior del mismo producto a la que se une como otro lote. */
  joins?: number;
  data: ImportItem;
};

type Keys = { name: string; brand?: string; sku?: string; code?: string; partNumber?: string };

const compact = (value?: string) => normalize(value ?? "").replace(/ /g, "");

/**
 * El mismo producto: mismo SKU o código; si no, mismo número de parte (con SKU distinto son dos productos);
 * si ninguno trae identificadores, mismo nombre. Con marcas distintas nunca es el mismo por parte o nombre.
 */
export function createMatcher<T extends Keys>() {
  const maps = { sku: new Map<string, T>(), code: new Map<string, T>(), part: new Map<string, T[]>(), name: new Map<string, T[]>() };
  const push = (map: Map<string, T[]>, key: string, item: T) => {
    const same = map.get(key);
    if (same) same.push(item);
    else map.set(key, [item]);
  };
  const sameBrand = (a: Keys, b: Keys) => !a.brand || !b.brand || normalize(a.brand) === normalize(b.brand);
  return {
    add(item: T) {
      if (item.sku) maps.sku.set(compact(item.sku), item);
      if (item.code) maps.code.set(compact(item.code), item);
      if (item.partNumber) push(maps.part, compact(item.partNumber), item);
      push(maps.name, normalize(item.name), item);
    },
    find(item: Keys): T | undefined {
      const direct = (item.sku && maps.sku.get(compact(item.sku))) || (item.code && maps.code.get(compact(item.code)));
      if (direct) return direct;
      if (item.partNumber) {
        return maps.part
          .get(compact(item.partNumber))
          ?.find((other) => sameBrand(item, other) && !(item.sku && other.sku && compact(item.sku) !== compact(other.sku)));
      }
      if (item.sku || item.code) return undefined;
      return maps.name.get(normalize(item.name))?.find((other) => sameBrand(item, other) && !other.sku && !other.partNumber);
    },
  };
}

/** "$ 1.234,50", "1,234.50" y "8.5" → número. Sin valor o ilegible: undefined. */
export function parseAmount(value: string) {
  let text = value.replace(/[$\s]/g, "");
  const comma = text.lastIndexOf(",");
  const dot = text.lastIndexOf(".");
  // El separador que aparece último es el decimal
  if (comma > dot) text = text.replace(/\./g, "").replace(",", ".");
  else text = text.replace(/,/g, "");
  return /^\d+(\.\d+)?$/.test(text) ? Number(text) : undefined;
}

export function buildItems(
  rows: { line: number; cells: string[] }[],
  mapping: ItemMapping,
  existing: Keys[],
): ItemRow[] {
  const stored = createMatcher<Keys>();
  existing.forEach((item) => stored.add(item));
  const inFile = createMatcher<Keys & { line: number }>();

  return rows.map(({ line, cells }) => {
    const value = (key: ItemFieldKey) => (mapping[key] >= 0 ? (cells[mapping[key]] ?? "").trim() : "");
    const text = (key: ItemFieldKey) => value(key) || undefined;
    const errors: string[] = [];
    const number = (key: ItemFieldKey, label: string) => {
      if (!value(key)) return undefined;
      const parsed = parseAmount(value(key));
      if (parsed === undefined) errors.push(`${label} no válido`);
      return parsed;
    };

    const keys = { name: value("name"), brand: text("brand"), sku: text("sku"), code: text("code"), partNumber: text("partNumber") };
    const quantity = number("quantity", "Cantidad") ?? 0;
    const minQuantity = number("minQuantity", "Stock mínimo");
    const costPrice = number("costPrice", "Costo");
    const salePrice = number("salePrice", "Precio");
    const statusWord = normalize(value("status"));
    const status = statusWord ? (statusWord.startsWith("inactiv") ? ("Inactivo" as const) : ("Activo" as const)) : undefined;

    const found = keys.name || keys.sku || keys.code || keys.partNumber ? stored.find(keys) : undefined;
    const first = errors.length === 0 ? inFile.find(keys) : undefined;
    if (!keys.name && !found && !first) errors.push("Falta el nombre");
    if (errors.length === 0 && !first) inFile.add({ ...keys, line });

    return {
      line,
      errors,
      duplicateOf: found?.name,
      joins: first?.line,
      data: {
        ...keys,
        unit: normalizeUnit(value("unit")),
        altPartNumbers: text("altPartNumbers"),
        category: text("category"),
        description: text("description"),
        location: text("location"),
        minQuantity,
        costPrice,
        salePrice,
        status,
        lots: quantity > 0 ? [{ quantity, unitCost: costPrice ?? 0, supplier: text("supplier") }] : [],
      },
    };
  });
}

/** Un producto por grupo de filas: datos del primero que los traiga, precios del último, un lote por fila. */
export function groupItems(rows: ItemRow[]): ImportItem[] {
  const groups = new Map<number, ImportItem>();
  for (const row of rows) {
    const current = groups.get(row.joins ?? row.line);
    if (!current) {
      // Si la primera fila del grupo se desmarcó, la siguiente hace de primera
      groups.set(row.joins ?? row.line, { ...row.data, lots: [...row.data.lots] });
      continue;
    }
    const next = row.data;
    for (const key of ["name", "brand", "unit", "sku", "code", "partNumber", "category", "description", "location"] as const) {
      current[key] ||= next[key] as never;
    }
    const alternates = [current.altPartNumbers, next.altPartNumbers].flatMap((v) => v?.split(",") ?? []).map((v) => v.trim()).filter(Boolean);
    current.altPartNumbers = [...new Set(alternates)].join(", ") || undefined;
    current.costPrice = next.costPrice ?? current.costPrice;
    current.salePrice = next.salePrice ?? current.salePrice;
    current.minQuantity = next.minQuantity ?? current.minQuantity;
    current.status = next.status ?? current.status;
    current.lots.push(...next.lots);
  }
  return [...groups.values()];
}
