/**
 * Índice de búsqueda del almacén. El buscador de Convex solo encuentra palabras completas o el inicio de la última, así que
 * cada producto guarda aquí, además de sus palabras, los códigos sin guiones y los finales de cada palabra: «tafil»
 * encuentra «Portafiltro» sin leer el catálogo. Va en su propia tabla para no hacer más pesado cada producto.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { normalizeSearch } from "./searchText";

type Searchable = Pick<
  Doc<"inventory">,
  "name" | "sku" | "code" | "brand" | "partNumber" | "altPartNumbers" | "description" | "supplier" | "location"
>;

// Los trozos de menos letras coinciden con casi todo
const MIN_PIECE = 3;
// Convex no indexa palabras más largas
const MAX_WORD = 32;
export const SUGGESTIONS = 8;

export const bareText = (value: string) => value.replace(/[^a-z0-9]/g, "");
export const partsOf = (value: string) => value.split(/[^a-z0-9]+/).filter(Boolean);

/** Palabras sueltas y, si llevan guiones o puntos, también unidas. */
export const wordsOf = (value: string | undefined) =>
  normalizeSearch(value)
    .split(/[\s,;]+/)
    .flatMap((word) => [...partsOf(word), bareText(word)])
    .filter(Boolean);

/** Texto para un índice: las palabras de `main` con sus finales («portafiltro» → «tafiltro»…) y las de `whole` tal cual. */
export function wordPieces(main: string[], whole: string[] = []): string {
  const words = new Set([...main, ...whole].filter(Boolean));
  for (const word of main) {
    for (let start = 1; start <= word.length - MIN_PIECE; start++) words.add(word.slice(start));
  }
  return [...words].filter((word) => word.length <= MAX_WORD).join(" ");
}

/** Si el texto de un índice tiene la palabra buscada, con o sin guiones. */
export const hasWord = (text: string, word: string) => text.includes(bareText(word)) || partsOf(word).every((part) => text.includes(part));

export function productSearchText(item: Searchable): string {
  const codes = [item.sku, item.code, item.partNumber];
  const main = [
    ...[item.name, item.brand, ...codes, item.altPartNumbers].flatMap(wordsOf),
    ...codes.map((code) => bareText(normalizeSearch(code))).filter(Boolean),
  ];
  // La descripción va solo con palabras enteras: puede ser larga
  return wordPieces(main, [item.description, item.supplier, item.location].flatMap(wordsOf));
}

const searchRow = (ctx: Pick<QueryCtx, "db">, inventoryId: Id<"inventory">) =>
  ctx.db.query("inventory_search").withIndex("by_inventory", (q) => q.eq("inventoryId", inventoryId)).unique();

/** Deja `inventory_suppliers` igual que los proveedores del producto. Hay que llamarla cada vez que cambien. */
export async function linkSuppliers(ctx: Pick<MutationCtx, "db">, item: Pick<Doc<"inventory">, "_id" | "orgId" | "supplierIds">) {
  const pending = new Set(item.supplierIds ?? []);
  for (const link of await ctx.db.query("inventory_suppliers").withIndex("by_inventory", (q) => q.eq("inventoryId", item._id)).collect()) {
    if (!pending.delete(link.supplierId)) await ctx.db.delete(link._id);
  }
  for (const supplierId of pending) await ctx.db.insert("inventory_suppliers", { orgId: item.orgId, supplierId, inventoryId: item._id });
}

/** Hay que llamarla después de crear un producto o de cambiar sus textos o proveedores. */
export async function indexProduct(ctx: Pick<MutationCtx, "db">, inventoryId: Id<"inventory">) {
  const item = await ctx.db.get(inventoryId);
  if (!item) return;
  const text = productSearchText(item);
  const row = await searchRow(ctx, inventoryId);
  if (!row) await ctx.db.insert("inventory_search", { orgId: item.orgId, inventoryId, text });
  else if (row.text !== text) await ctx.db.patch(row._id, { text });
  await linkSuppliers(ctx, item);
}

export async function unindexProduct(ctx: Pick<MutationCtx, "db">, inventoryId: Id<"inventory">) {
  const row = await searchRow(ctx, inventoryId);
  if (row) await ctx.db.delete(row._id);
  for (const link of await ctx.db.query("inventory_suppliers").withIndex("by_inventory", (q) => q.eq("inventoryId", inventoryId)).collect()) {
    await ctx.db.delete(link._id);
  }
}

/**
 * Productos que contienen todas las palabras. Si no hay ninguno, `similar` trae algunos parecidos: los que tienen parte
 * de las palabras o, si tampoco, los que empiezan igual («filtor» → «filt»). Lee como máximo `take` filas por intento.
 */
export async function searchIndex(ctx: Pick<QueryCtx, "db">, orgId: Id<"organizations">, term: string, take: number) {
  const words = normalizeSearch(term).split(" ").filter((word) => bareText(word));
  const none = { found: [] as Doc<"inventory">[], similar: [] as Doc<"inventory">[], capped: false };
  if (words.length === 0) return none;

  const query = (text: string, limit: number) =>
    ctx.db.query("inventory_search").withSearchIndex("search_text", (q) => q.search("text", text).eq("orgId", orgId)).take(limit);
  const load = async (rows: Doc<"inventory_search">[]) =>
    (await Promise.all(rows.map((row) => ctx.db.get(row.inventoryId)))).filter((item) => item !== null);

  const rows = await query(words.flatMap(partsOf).join(" "), take);
  let hits = rows.filter((row) => words.every((word) => hasWord(row.text, word)));
  let capped = rows.length === take;
  // Solo la última palabra puede ir incompleta: «filt toyota» se prueba también como «toyota filt»
  for (let i = 0; i < Math.min(words.length - 1, 3) && hits.length === 0; i++) {
    const turned = await query([...words.filter((_, at) => at !== i), words[i]].flatMap(partsOf).join(" "), take);
    hits = turned.filter((row) => words.every((word) => hasWord(row.text, word)));
    capped = turned.length === take;
  }
  if (hits.length > 0) return { ...none, found: await load(hits), capped };

  const long = words.filter((word) => bareText(word).length >= MIN_PIECE);
  const score = (row: Doc<"inventory_search">) => long.filter((word) => hasWord(row.text, word)).length;
  let similar = rows.filter((row) => score(row) > 0).sort((a, b) => score(b) - score(a));
  if (similar.length === 0) {
    const longest = long.map(bareText).sort((a, b) => b.length - a.length)[0];
    if (longest && longest.length > MIN_PIECE) similar = await query(longest.slice(0, Math.max(MIN_PIECE, Math.ceil(longest.length * 0.6))), SUGGESTIONS * 2);
  }
  return { ...none, similar: await load(similar.slice(0, SUGGESTIONS * 2)) };
}
