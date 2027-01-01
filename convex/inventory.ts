import { indexPerson } from "./lib/peopleIndex";
import { docLabel, purchaseMovementLabel } from "./lib/stockMovement";
import { normalizeUnit } from "./lib/units";
import { query, mutation, internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { v, ConvexError, type ObjectType } from "convex/values";
import { Id, type Doc } from "./_generated/dataModel";
import { requireOrgAccess, requireDocAccess, requireManagerDoc } from "./access";
import { internal } from "./_generated/api";
import { buildSearchText, searchMatcher, normalizeSearch } from "./lib/searchText";
import * as money from "./lib/money";
import { BULK_IMPORT_CHUNK } from "./lib/limits";
import { stockLevel } from "./lib/stockLevel";
import { lotsOf, openLot } from "./lib/lots";
import { createMatcher } from "./lib/importInventory";
import { moveStock } from "./lib/stockMovement";
import { bumpProductCount, productCount } from "./lib/inventoryCount";
import { indexProduct, searchIndex, SUGGESTIONS, unindexProduct } from "./lib/inventorySearch";

/** Precio y costo siempre con 2 decimales exactos. */
const roundPrices = <T extends { costPrice?: number; salePrice?: number }>(item: T): T => ({
  ...item,
  ...(item.costPrice !== undefined ? { costPrice: money.round(item.costPrice) } : {}),
  ...(item.salePrice !== undefined ? { salePrice: money.round(item.salePrice) } : {}),
});

export const inventorySearchText = (item: {
  name: string;
  sku?: string;
  code: string;
  brand?: string;
  partNumber?: string;
  altPartNumbers?: string;
  description?: string;
  supplier?: string;
  location?: string;
}) => buildSearchText([item.name, item.brand, item.sku, item.code, item.partNumber, item.altPartNumbers, item.description, item.supplier, item.location]);

/** `searchText` es un índice interno (duplica nombre, SKU y descripción): no viaja al navegador. */
function toClient<T extends { searchText?: string }>(doc: T): Omit<T, "searchText"> {
  const { searchText: _searchText, ...rest } = doc;
  void _searchText;
  return rest;
}

export const getById = query({
  args: { id: v.id("inventory") },
  handler: async (ctx, args) => {
    const { doc } = await requireDocAccess(ctx, "inventory", args.id);
    return toClient(doc);
  },
});

// Por debajo de los 8192 elementos que Convex admite en una respuesta
const MAX_LIST = 8000;
const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;

const SMART_FILTERS = v.union(
  v.literal("sin-stock"),
  v.literal("bajo-stock"),
  v.literal("inactivos"),
  v.literal("sin-costo"),
  v.literal("sin-proveedor"),
  v.literal("nuevos"),
);

type ProductFilters = {
  orgId: Id<"organizations">;
  categoryId?: Id<"categories">;
  supplierId?: Id<"clients">;
  searchTerm?: string;
  filter?: "sin-stock" | "bajo-stock" | "inactivos" | "sin-costo" | "sin-proveedor" | "nuevos";
};

/** Coincidencias con el término: primero el código exacto, luego el nombre y después el resto de datos. */
function rankProducts(products: Doc<"inventory">[], term: string): Doc<"inventory">[] {
  const matches = searchMatcher(term);
  const exact = (value?: string) => normalizeSearch(value) === term;
  const rank = (item: Doc<"inventory">) => {
    if (exact(item.sku) || exact(item.code) || exact(item.partNumber)) return 0;
    if (normalizeSearch(item.name).startsWith(term)) return 1;
    return matches(item.name) ? 2 : 3;
  };
  return products
    .filter((item) => matches(inventorySearchText(item), item.sku, item.code, item.partNumber, item.altPartNumbers))
    .map((item) => ({ item, rank: rank(item) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ item }) => item);
}

// Coincidencias que la lista del almacén lee del índice; si hay más, lo avisa con `capped`
const INDEX_SCAN = 300;
// Lo mismo con la búsqueda anterior, mientras el taller no tenga listo su índice (`searchReady`)
const OLD_INDEX_SCAN = 1000;

type Found = { items: Doc<"inventory">[]; similar: Doc<"inventory">[]; partial: boolean; capped: boolean };

/**
 * Productos que cumplen la búsqueda y los filtros (acotado a MAX_LIST); lo comparten `get` y `list`.
 * Una búsqueda solo lee el índice y lo avisa con `partial`; el catálogo entero se recorre únicamente con `deep`.
 */
async function findProducts(ctx: QueryCtx, args: ProductFilters, deep = false): Promise<Found> {
  const { orgId, categoryId, supplierId, filter } = args;
  const term = normalizeSearch(args.searchTerm);
  const now = Date.now();
  const passes = (item: Doc<"inventory">) => {
    if (categoryId && item.categoryId !== categoryId) return false;
    if (supplierId && !(item.supplierIds ?? []).includes(supplierId)) return false;
    switch (filter) {
      case "sin-stock": return stockLevel(item) === "out";
      case "bajo-stock": return stockLevel(item) === "low";
      case "inactivos": return item.status === "Inactivo";
      case "sin-costo": return !item.costPrice;
      case "sin-proveedor": return !item.supplier && (item.supplierIds ?? []).length === 0;
      case "nuevos": return now - item.createdAt <= THIRTY_DAYS;
      default: return true;
    }
  };
  const select = (items: Doc<"inventory">[]) => (term ? rankProducts(items, term) : items).filter(passes);

  // Una categoría se lee sola: es poco y está completa
  if (categoryId) {
    const items = await ctx.db.query("inventory").withIndex("by_category", (q) => q.eq("orgId", orgId).eq("categoryId", categoryId)).order("desc").take(MAX_LIST);
    return { items: select(items), similar: [], partial: false, capped: false };
  }
  // Proveedor, sin stock y bajo stock tienen índice: se leen solo los que cumplen, y completos
  const filtered = await readByFilter(ctx, args);
  if (filtered) return { items: select(filtered), similar: [], partial: false, capped: false };
  if (term && !deep && (await productCount(ctx, orgId))?.searchReady) {
    const { found, similar, capped } = await searchIndex(ctx, orgId, term, INDEX_SCAN);
    // Con un filtro puesto, lo parecido confundiría: puede que el producto exista y solo no lo cumpla
    return { items: select(found), similar: supplierId || filter ? [] : similar.slice(0, SUGGESTIONS), partial: true, capped };
  }
  if (term && !deep) {
    const found = select(await ctx.db.query("inventory").withSearchIndex("search_text", (q) => q.search("searchText", term).eq("orgId", orgId)).take(OLD_INDEX_SCAN));
    if (found.length > 0) return { items: found, similar: [], partial: true, capped: false };
  }
  return { items: select(await ctx.db.query("inventory").withIndex("by_org", (q) => q.eq("orgId", orgId)).order("desc").take(MAX_LIST)), similar: [], partial: false, capped: false };
}

/** Productos que un índice da directamente para el filtro, del más nuevo al más antiguo. `null` si hay que mirar el catálogo. */
async function readByFilter(ctx: QueryCtx, { orgId, supplierId, filter }: ProductFilters): Promise<Doc<"inventory">[] | null> {
  let items: Doc<"inventory">[] | null = null;
  if (supplierId && (await productCount(ctx, orgId))?.suppliersReady) {
    const links = await ctx.db.query("inventory_suppliers").withIndex("by_supplier", (q) => q.eq("orgId", orgId).eq("supplierId", supplierId)).take(MAX_LIST);
    items = (await Promise.all(links.map((link) => ctx.db.get(link.inventoryId)))).filter((item) => item !== null);
  } else if (filter === "sin-stock") {
    items = await ctx.db.query("inventory").withIndex("by_org_quantity", (q) => q.eq("orgId", orgId).lte("quantity", 0)).take(MAX_LIST);
  } else if (filter === "bajo-stock") {
    items = await ctx.db.query("inventory").withIndex("by_org_minQuantity", (q) => q.eq("orgId", orgId).gt("minQuantity", 0)).take(MAX_LIST);
  }
  return items && items.sort((a, b) => b._creationTime - a._creationTime);
}

const LIST_PAGE = 200;

/**
 * Lista para la pantalla de Almacén: la primera tanda de productos (`limit`, de a 200) y si hay más. Así el navegador
 * no descarga todo el catálogo para mostrar 20 filas, y el cambio de stock de una orden no reenvía miles de productos.
 */
export const list = query({
  args: {
    orgId: v.id("organizations"),
    categoryId: v.optional(v.id("categories")),
    supplierId: v.optional(v.id("clients")),
    searchTerm: v.optional(v.string()),
    filter: v.optional(SMART_FILTERS),
    limit: v.optional(v.number()),
    offset: v.optional(v.number()),
    /** Recorrer todo el catálogo aunque el índice ya dé resultados. */
    deep: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<{ items: ReturnType<typeof toClient<Doc<"inventory">>>[]; hasMore: boolean; total: number; counted: boolean; partial: boolean; capped: boolean; suggestions: ReturnType<typeof toClient<Doc<"inventory">>>[] }> => {
    await requireOrgAccess(ctx, args.orgId);
    const { limit, offset, deep, ...rest } = args;
    const cap = Math.min(Math.max(limit ?? LIST_PAGE, 1), MAX_LIST);
    const start = Math.max(offset ?? 0, 0);
    const plain = !normalizeSearch(rest.searchTerm) && !rest.categoryId && !rest.supplierId && !rest.filter;
    if (plain) {
      const counter = await productCount(ctx, rest.orgId);
      if (counter) {
        // Sin filtros se lee hasta la página pedida; el total viene del contador
        const rows = await ctx.db.query("inventory").withIndex("by_org", (q) => q.eq("orgId", rest.orgId)).order("desc").take(start + cap);
        return { items: rows.slice(start).map(toClient), hasMore: counter.total > start + cap, total: counter.total, counted: true, partial: false, capped: false, suggestions: [] };
      }
    }
    const { items: all, partial, capped, similar } = await findProducts(ctx, rest, deep);
    return { items: all.slice(start, start + cap).map(toClient), hasMore: all.length > start + cap, total: all.length, counted: !plain, partial, capped, suggestions: all.length ? [] : similar.map(toClient) };
  },
});

/** Cuenta una sola vez los productos del taller y prepara su búsqueda; después ambos se mantienen con cada alta y baja. */
export const ensureCount = mutation({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireOrgAccess(ctx, orgId);
    if (await productCount(ctx, orgId)) return;
    const all = await ctx.db.query("inventory").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect();
    await ctx.db.insert("inventory_counts", { orgId, total: all.length });
    await ctx.scheduler.runAfter(0, internal.inventory.buildSearchIndex, { orgId });
  },
});

/** Productos concretos (las líneas de un documento), sin bajar el catálogo. */
export const byIds = query({
  args: { orgId: v.id("organizations"), ids: v.array(v.id("inventory")) },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const docs = await Promise.all([...new Set(args.ids)].slice(0, 500).map((id) => ctx.db.get(id)));
    return docs.flatMap((doc) => (doc && doc.orgId === args.orgId ? [toClient(doc)] : []));
  },
});

/** Productos cuyo SKU o código interno es alguno de los pedidos (p. ej. los de una factura XML). */
export const byCodes = query({
  args: { orgId: v.id("organizations"), codes: v.array(v.string()) },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const wanted = new Set(args.codes.map((code) => code.trim().toUpperCase()));
    const has = (value?: string) => Boolean(value) && wanted.has(value!.trim().toUpperCase());
    const products = await ctx.db.query("inventory").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).take(MAX_LIST);
    return products.filter((product) => has(product.sku) || has(product.code)).map(toClient);
  },
});

/** Existencias actuales de varios productos (para que un ajuste parta de lo real y no de lo que se vio hace rato). */
export const quantities = query({
  args: { orgId: v.id("organizations"), ids: v.array(v.id("inventory")) },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const out: Record<string, number> = {};
    for (const id of args.ids.slice(0, 200)) {
      const doc = await ctx.db.get(id);
      if (doc && doc.orgId === args.orgId) out[id] = doc.quantity;
    }
    return out;
  },
});

/** Movimientos del kardex de un producto, del más reciente al más antiguo. */
export const movements = query({
  args: { inventoryId: v.id("inventory"), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { doc } = await requireDocAccess(ctx, "inventory", args.inventoryId);
    const rows = await ctx.db
      .query("inventory_movements")
      .withIndex("by_inventory", (q) => q.eq("inventoryId", doc._id))
      .order("desc")
      .take(Math.min(Math.max(args.limit ?? 20, 1), 100));
    // `linked`: el documento de origen todavía existe y se puede abrir
    const tables = { orden: "work_orders", venta: "sales", compra: "purchases", ajuste: "inventory_adjustments" } as const;
    return await Promise.all(
      rows.map(async (row) => {
        const table = row.source in tables ? tables[row.source as keyof typeof tables] : null;
        const id = table && row.sourceId ? ctx.db.normalizeId(table, row.sourceId) : null;
        const source = id ? await ctx.db.get(id) : null;
        // El nombre de la compra se lee al momento: los movimientos antiguos guardaron un código interno
        const sourceLabel = row.source === "compra" ? purchaseMovementLabel(source as Doc<"purchases"> | null) : row.sourceLabel;
        return { ...row, sourceLabel, linked: source !== null };
      }),
    );
  },
});

/**
 * Cuánto de cada producto está pedido en órdenes que aún están en Recepción (Pendiente): ese stock todavía no se
 * descontó, pero otra orden ya cuenta con él. Es informativo; no reserva nada.
 */
export const committedInPendingOrders = query({
  args: {
    orgId: v.id("organizations"),
    inventoryIds: v.array(v.id("inventory")),
    // La orden que se está viendo no cuenta contra sí misma
    excludeOrderId: v.optional(v.id("work_orders")),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const wanted = new Set<Id<"inventory">>(args.inventoryIds);
    if (wanted.size === 0) return [];

    const pending = await ctx.db
      .query("work_orders")
      .withIndex("by_org_and_status", (q) => q.eq("orgId", args.orgId).eq("status", "Pendiente"))
      .order("desc")
      .take(300);

    const committed = new Map<Id<"inventory">, { quantity: number; orders: number }>();
    for (const order of pending) {
      // Las cotizaciones son proformas: nunca comprometen stock
      if (order.kind === "cotizacion" || order._id === args.excludeOrderId) continue;
      const seen = new Set<Id<"inventory">>();
      for (const item of order.items ?? []) {
        if (!item.inventoryId || !wanted.has(item.inventoryId)) continue;
        const entry = committed.get(item.inventoryId) ?? { quantity: 0, orders: 0 };
        entry.quantity += item.quantity;
        if (!seen.has(item.inventoryId)) {
          entry.orders += 1;
          seen.add(item.inventoryId);
        }
        committed.set(item.inventoryId, entry);
      }
    }
    return [...committed].map(([inventoryId, entry]) => ({ inventoryId, ...entry }));
  },
});

/**
 * Búsqueda para añadir productos a una orden o venta.
 * Lee solo el índice (también trozos de palabra y códigos sin guion). El catálogo entero, que es la parte cara, solo con `deep`.
 * Devuelve activos, con coincidencia exacta de SKU/código primero; si no hay ninguno, `suggestions` trae parecidos.
 */
export const searchForOrder = query({
  args: {
    orgId: v.id("organizations"),
    term: v.string(),
    limit: v.optional(v.number()),
    /** Recorrer todo el catálogo aunque el índice ya dé resultados. */
    deep: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const term = normalizeSearch(args.term);
    const limit = Math.min(Math.max(args.limit ?? 20, 1), 200);
    if (!term) return { items: [], hasMore: false, partial: false, suggestions: [] };

    const isActive = (item: Doc<"inventory">) => item.status === "Activo";
    const rank = (products: Doc<"inventory">[]) => rankProducts(products.filter(isActive), term);
    if (!args.deep && (await productCount(ctx, args.orgId))?.searchReady) {
      const { found, similar } = await searchIndex(ctx, args.orgId, term, limit + 40);
      const items = rank(found);
      return {
        items: items.slice(0, limit).map(toClient),
        hasMore: items.length > limit,
        partial: true,
        suggestions: items.length ? [] : similar.filter(isActive).slice(0, SUGGESTIONS).map(toClient),
      };
    }

    // Taller sin el índice listo: la búsqueda anterior, que recorre todo si no encuentra nada
    const indexed = await ctx.db
      .query("inventory")
      .withSearchIndex("search_text", (q) => q.search("searchText", term).eq("orgId", args.orgId))
      .take(limit + 80);
    let ordered = rank(indexed);
    // Con una o dos letras no se recorre el catálogo: casi todo coincide
    const scan = args.deep || (ordered.length === 0 && term.length >= 3);
    if (scan) {
      ordered = rank(await ctx.db.query("inventory").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).order("desc").take(MAX_LIST));
    }

    return { items: ordered.slice(0, limit).map(toClient), hasMore: ordered.length > limit, partial: !scan, suggestions: [] };
  },
});

/**
 * Crea el "saldo inicial" del kardex para los productos que ya existían antes del registro de movimientos.
 * Se ejecuta una vez (`npx convex run inventory:backfillOpeningBalances`); es seguro repetirlo: omite los productos con movimientos.
 */
export const backfillOpeningBalances = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args) => {
    const page = await ctx.db.query("inventory").paginate({ numItems: 100, cursor: args.cursor ?? null });
    let created = 0;
    for (const item of page.page) {
      if (item.quantity <= 0) continue;
      const existing = await ctx.db.query("inventory_movements").withIndex("by_inventory", (q) => q.eq("inventoryId", item._id)).first();
      if (existing) continue;
      await ctx.db.insert("inventory_movements", {
        orgId: item.orgId,
        inventoryId: item._id,
        delta: item.quantity,
        quantityAfter: item.quantity,
        source: "alta",
        sourceLabel: "Saldo inicial",
        createdAt: item.createdAt,
      });
      created++;
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.inventory.backfillOpeningBalances, { cursor: page.continueCursor });
    }
    return { created, isDone: page.isDone };
  },
});

/** Rellena `searchText` en productos existentes (una vez, o tras cambiar la forma de construirlo). */
export const backfillSearchText = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args) => {
    const page = await ctx.db.query("inventory").paginate({ numItems: 200, cursor: args.cursor ?? null });
    let updated = 0;
    for (const item of page.page) {
      const searchText = inventorySearchText(item);
      if (item.searchText !== searchText) {
        await ctx.db.patch(item._id, { searchText });
        updated++;
      }
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.inventory.backfillSearchText, { cursor: page.continueCursor });
    }
    return { updated, isDone: page.isDone };
  },
});

/**
 * Prepara `inventory_search` e `inventory_suppliers` y, al terminar, activa la búsqueda y el filtro por proveedor con índice. Sin `orgId`, para todos los talleres con productos contados:
 * `npx convex run inventory:buildSearchIndex`. Es seguro repetirlo (p. ej. tras cambiar `productSearchText`).
 */
export const buildSearchIndex = internalMutation({
  args: { orgId: v.optional(v.id("organizations")), cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { orgId, cursor }): Promise<void> => {
    if (!orgId) {
      for (const counter of await ctx.db.query("inventory_counts").collect()) {
        await ctx.scheduler.runAfter(0, internal.inventory.buildSearchIndex, { orgId: counter.orgId });
      }
      return;
    }
    const page = await ctx.db.query("inventory").withIndex("by_org", (q) => q.eq("orgId", orgId)).paginate({ numItems: 200, cursor: cursor ?? null });
    for (const item of page.page) await indexProduct(ctx, item._id);
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.inventory.buildSearchIndex, { orgId, cursor: page.continueCursor });
      return;
    }
    const counter = await productCount(ctx, orgId);
    if (counter) await ctx.db.patch(counter._id, { searchReady: true, suppliersReady: true });
  },
});

const productArgs = {
  orgId: v.id("organizations"),
  name: v.string(),
  brand: v.optional(v.string()),
  unit: v.optional(v.string()),
  sku: v.optional(v.string()),
  partNumber: v.optional(v.string()),
  altPartNumbers: v.optional(v.string()),
  code: v.optional(v.string()),
  description: v.optional(v.string()),
  categoryId: v.id("categories"),
  quantity: v.number(),
  minQuantity: v.optional(v.number()),
  costPrice: v.optional(v.number()),
  salePrice: v.number(),
  supplier: v.optional(v.string()),
  supplierIds: v.optional(v.array(v.id("clients"))),
  location: v.optional(v.string()),
  status: v.union(v.literal("Activo"), v.literal("Inactivo")),
};

/** Alta de un producto con su stock inicial. La usan la app y el asistente. */
export async function insertProduct(ctx: MutationCtx, args: ObjectType<typeof productArgs>) {
  if (!args.name.trim()) throw new ConvexError("El nombre es obligatorio.");
  if (args.quantity < 0) throw new ConvexError("La cantidad no puede ser negativa.");
  if (args.salePrice < 0) throw new ConvexError("El precio de venta no puede ser negativo.");
  if (args.costPrice !== undefined && args.costPrice < 0) throw new ConvexError("El costo no puede ser negativo.");
  const code = args.code?.trim() || `INT-${Date.now().toString(36).toUpperCase()}`;
  await assertUniqueCodes(ctx, args.orgId, { sku: args.sku, code });
  const now = Date.now();
  const inventoryId = await ctx.db.insert("inventory", {
    ...roundPrices(args),
    code,
    searchText: inventorySearchText({ ...args, code }),
    createdAt: now,
    updatedAt: now,
  });
  await indexProduct(ctx, inventoryId);
  await bumpProductCount(ctx, args.orgId, 1);
  // El stock inicial es el primer movimiento del kardex
  if (args.quantity > 0) {
    await ctx.db.insert("inventory_movements", {
      orgId: args.orgId,
      inventoryId,
      delta: args.quantity,
      quantityAfter: args.quantity,
      source: "alta",
      sourceLabel: "Alta del producto",
      createdAt: now,
    });
    await openLot(ctx, {
      inventoryId,
      quantity: args.quantity,
      unitCost: money.round(args.costPrice ?? 0),
      label: "Stock inicial",
      supplierId: args.supplierIds?.[0],
    });
  }
  return inventoryId;
}

export const create = mutation({
  args: productArgs,
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return insertProduct(ctx, args);
  },
});

/** SKU y código internos no se repiten dentro de la organización (un lector de códigos necesita una coincidencia única). */
async function assertUniqueCodes(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  data: { sku?: string; code?: string },
  selfId?: Id<"inventory">,
) {
  const sku = normalizeSearch(data.sku);
  const code = normalizeSearch(data.code);
  if (!sku && !code) return;
  // Solo se leen los posibles repetidos: el texto igual (por índice) y lo que el buscador da como parecido
  const candidates = new Map<Id<"inventory">, Doc<"inventory">>();
  for (const [field, raw] of [["sku", data.sku], ["code", data.code]] as const) {
    const value = raw?.trim();
    if (!value) continue;
    for (const text of new Set([value, value.toUpperCase(), value.toLowerCase()])) {
      const exact = field === "sku"
        ? ctx.db.query("inventory").withIndex("by_org_sku", (q) => q.eq("orgId", orgId).eq("sku", text))
        : ctx.db.query("inventory").withIndex("by_org_code", (q) => q.eq("orgId", orgId).eq("code", text));
      for (const item of await exact.take(2)) candidates.set(item._id, item);
    }
    const similar = await ctx.db
      .query("inventory")
      .withSearchIndex("search_text", (q) => q.search("searchText", normalizeSearch(value)).eq("orgId", orgId))
      .take(100);
    for (const item of similar) candidates.set(item._id, item);
  }
  for (const other of candidates.values()) {
    if (other._id === selfId) continue;
    if (sku && normalizeSearch(other.sku) === sku) throw new ConvexError(`El SKU «${data.sku?.trim()}» ya lo usa «${other.name}».`);
    if (code && normalizeSearch(other.code) === code) throw new ConvexError(`El código «${data.code?.trim()}» ya lo usa «${other.name}».`);
  }
}

const productChanges = {
  id: v.id("inventory"),
  name: v.optional(v.string()),
  brand: v.optional(v.string()),
  unit: v.optional(v.string()),
  sku: v.optional(v.string()),
  partNumber: v.optional(v.string()),
  altPartNumbers: v.optional(v.string()),
  code: v.optional(v.string()),
  description: v.optional(v.string()),
  categoryId: v.optional(v.id("categories")),
  // El stock no se edita aquí: cada cambio de existencias pasa por un ajuste (con motivo, usuario y fecha)
  minQuantity: v.optional(v.number()),
  costPrice: v.optional(v.number()),
  salePrice: v.optional(v.number()),
  supplier: v.optional(v.string()),
  supplierIds: v.optional(v.array(v.id("clients"))),
  location: v.optional(v.string()),
  status: v.optional(v.union(v.literal("Activo"), v.literal("Inactivo"))),
};

/** Cambia la ficha de un producto; las existencias van por ajuste. La usan la app y el asistente. */
export async function patchProduct(ctx: MutationCtx, current: Doc<"inventory">, args: ObjectType<typeof productChanges>) {
  if (args.name !== undefined && !args.name.trim()) throw new ConvexError("El nombre es obligatorio.");
  // Solo se comprueba lo que cambia: un repetido antiguo no impide editar el resto
  const changed = (next: string | undefined, prev: string | undefined) => (normalizeSearch(next) === normalizeSearch(prev) ? undefined : next);
  await assertUniqueCodes(ctx, current.orgId, { sku: changed(args.sku, current.sku), code: changed(args.code, current.code) }, current._id);
  if (args.salePrice !== undefined && args.salePrice < 0) throw new ConvexError("El precio de venta no puede ser negativo.");
  if (args.costPrice !== undefined && args.costPrice < 0) throw new ConvexError("El costo no puede ser negativo.");
  const { id, ...updates } = args;
  // Un SKU vacío lo borra
  if (updates.sku !== undefined) updates.sku = updates.sku.trim() || undefined;
  await ctx.db.patch(id, {
    ...roundPrices(updates),
    searchText: inventorySearchText({ ...current, ...updates }),
    updatedAt: Date.now(),
  });
  await indexProduct(ctx, id);
}

export const update = mutation({
  args: productChanges,
  handler: async (ctx, args) => patchProduct(ctx, (await requireDocAccess(ctx, "inventory", args.id)).doc, args),
});

export const remove = mutation({
  args: {
    id: v.id("inventory"),
  },
  handler: async (ctx, args) => {
    const { doc } = await requireManagerDoc(ctx, "inventory", args.id, "Solo el propietario o un administrador puede eliminar productos.");
    // Un producto que está en una orden o venta en curso no se elimina: esas líneas necesitan poder devolver el stock
    const orders = await ctx.db
      .query("work_orders")
      .withIndex("by_org_number", (q) => q.eq("orgId", doc.orgId))
      .order("desc")
      .take(3000);
    const inOrder = orders.find(
      (order) =>
        order.status !== "Completada" &&
        order.status !== "Cancelada" &&
        (order.items ?? []).some((item) => item.inventoryId === args.id),
    );
    const sales = await ctx.db.query("sales").withIndex("by_org", (q) => q.eq("orgId", doc.orgId)).order("desc").take(2000);
    const inSale = sales.find((sale) => sale.status === "Pendiente" && (sale.items ?? []).some((item) => item.inventoryId === args.id));
    if (inSale) {
      throw new ConvexError(`No se puede eliminar: está en la venta ${docLabel("VTA", inSale.number)} que sigue pendiente. Márcalo como inactivo si solo quieres dejar de usarlo.`);
    }
    if (inOrder) {
      const label = inOrder.kind === "cotizacion" ? `la cotización ${docLabel("COT", inOrder.number)}` : `la orden #${inOrder.number ?? 0} que sigue abierta`;
      throw new ConvexError(`No se puede eliminar: está en ${label}. Márcalo como inactivo si solo quieres dejar de usarlo.`);
    }
    // Una compra en borrador con esta línea la cargaría sin sumar stock
    const purchases = await ctx.db.query("purchases").withIndex("by_org", (q) => q.eq("orgId", doc.orgId)).collect();
    const draft = purchases.find((purchase) => purchase.status === "Borrador" && (purchase.items ?? []).some((item) => item.inventoryId === args.id));
    if (draft) {
      throw new ConvexError(`No se puede eliminar: está en la compra ${draft.number ?? "sin número"} que sigue en borrador. Quítalo de la compra o cárgala primero.`);
    }
    for (const lot of await lotsOf(ctx, args.id)) await ctx.db.delete(lot._id);
    await ctx.db.delete(args.id);
    await unindexProduct(ctx, args.id);
    await bumpProductCount(ctx, doc.orgId, -1);
  },
});

/** Identificadores de todo el catálogo, para que la importación marque los que ya existen. */
export const importIndex = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const items = await ctx.db.query("inventory").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).collect();
    return items.map(({ name, brand, sku, code, partNumber }) => ({ name, brand, sku, code, partNumber }));
  },
});

const optionalText = v.optional(v.string());

export const importItems = mutation({
  args: {
    orgId: v.id("organizations"),
    updateExisting: v.optional(v.boolean()),
    addStock: v.optional(v.boolean()),
    items: v.array(
      v.object({
        name: v.string(),
        brand: optionalText,
        unit: optionalText,
        sku: optionalText,
        code: optionalText,
        partNumber: optionalText,
        altPartNumbers: optionalText,
        category: optionalText,
        description: optionalText,
        location: optionalText,
        minQuantity: v.optional(v.number()),
        costPrice: v.optional(v.number()),
        salePrice: v.optional(v.number()),
        status: v.optional(v.union(v.literal("Activo"), v.literal("Inactivo"))),
        lots: v.array(v.object({ quantity: v.number(), unitCost: v.number(), supplier: optionalText })),
      }),
    ),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    if (args.items.length > BULK_IMPORT_CHUNK) throw new ConvexError(`Importa como máximo ${BULK_IMPORT_CHUNK} productos por lote.`);
    const { orgId } = args;

    const matcher = createMatcher<Doc<"inventory">>();
    for (const item of await ctx.db.query("inventory").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect()) matcher.add(item);
    const categories = await ctx.db.query("categories").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect();
    const categoryIds = new Map(categories.map((c) => [normalizeSearch(c.name), c._id]));
    const people = await ctx.db.query("clients").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect();
    const peopleByName = new Map(people.map((p) => [normalizeSearch(p.name), p]));
    const supplierIdByName = new Map<string, Id<"clients">>();

    const result = { created: 0, updated: 0, skipped: 0, lots: 0, suppliers: 0 };

    const categoryId = async (name?: string) => {
      const label = name?.trim() || "Sin categoría";
      const key = normalizeSearch(label);
      let id = categoryIds.get(key);
      if (!id) {
        id = await ctx.db.insert("categories", { orgId, name: label });
        categoryIds.set(key, id);
      }
      return id;
    };
    /** El proveedor por nombre; si no existe en Personas, se crea. */
    const supplierId = async (name?: string) => {
      const label = name?.trim();
      if (!label) return undefined;
      const key = normalizeSearch(label);
      const cached = supplierIdByName.get(key);
      if (cached) return cached;
      const person = peopleByName.get(key);
      let id = person?._id;
      if (person) {
        const roles = person.roles?.length ? person.roles : [person.type ?? "Cliente"];
        if (!roles.includes("Proveedor")) {
          await ctx.db.patch(person._id, { roles: [...roles, "Proveedor"] });
          await indexPerson(ctx, person._id);
        }
      } else {
        id = await ctx.db.insert("clients", { orgId, name: label, type: "Proveedor", roles: ["Proveedor"] });
        await indexPerson(ctx, id);
        result.suppliers++;
      }
      supplierIdByName.set(key, id!);
      return id!;
    };

    let sequence = 0;
    const stamp = Date.now().toString(36).toUpperCase();

    for (const item of args.items) {
      const current = matcher.find(item);
      const name = item.name.trim();
      if ((current && !args.updateExisting) || (!current && !name)) {
        result.skipped++;
        continue;
      }

      const lots = current && !args.addStock ? [] : item.lots.filter((lot) => lot.quantity > 0);
      const lotSuppliers: (Id<"clients"> | undefined)[] = [];
      for (const lot of lots) lotSuppliers.push(await supplierId(lot.supplier));
      const supplierIds = [...new Set([...(current?.supplierIds ?? []), ...lotSuppliers.flatMap((id) => (id ? [id] : []))])];
      // Una celda vacía no borra lo que ya estaba guardado
      const fields = Object.fromEntries(
        Object.entries(
          roundPrices({
            name,
            brand: item.brand?.trim(),
            unit: normalizeUnit(item.unit),
            sku: item.sku?.trim(),
            partNumber: item.partNumber?.trim(),
            altPartNumbers: item.altPartNumbers?.trim(),
            description: item.description?.trim(),
            location: item.location?.trim(),
            minQuantity: item.minQuantity,
            costPrice: item.costPrice,
            salePrice: item.salePrice,
            status: item.status,
          }),
        ).filter(([, value]) => value !== undefined && value !== ""),
      );
      const now = Date.now();
      let inventoryId: Id<"inventory">;

      if (current) {
        inventoryId = current._id;
        const patch = {
          ...fields,
          ...(item.category ? { categoryId: await categoryId(item.category) } : {}),
          ...(supplierIds.length ? { supplierIds } : {}),
        };
        await ctx.db.patch(inventoryId, { ...patch, searchText: inventorySearchText({ ...current, ...patch }), updatedAt: now });
        await indexProduct(ctx, inventoryId);
        result.updated++;
      } else {
        const code = item.code?.trim() || `INT-${stamp}-${++sequence}`;
        const data = {
          salePrice: 0,
          status: "Activo" as const,
          ...(fields as Partial<Doc<"inventory">>),
          name,
          code,
          orgId,
          categoryId: await categoryId(item.category),
          ...(supplierIds.length ? { supplierIds } : {}),
          quantity: 0,
          createdAt: now,
          updatedAt: now,
        };
        inventoryId = await ctx.db.insert("inventory", { ...data, searchText: inventorySearchText(data) });
        await indexProduct(ctx, inventoryId);
        await bumpProductCount(ctx, args.orgId, 1);
        matcher.add((await ctx.db.get(inventoryId))!);
        result.created++;
      }

      for (const [i, lot] of lots.entries()) {
        const origin = { source: "importacion" as const, sourceLabel: "Importación" };
        await moveStock(ctx, inventoryId, lot.quantity, origin);
        await openLot(ctx, { inventoryId, quantity: lot.quantity, unitCost: money.round(lot.unitCost), label: "Importación", supplierId: lotSuppliers[i] });
        result.lots++;
      }
    }

    return result;
  },
});

/** Lotes con existencias de un producto, y lo que no pertenece a ninguno. */
export const lots = query({
  args: { id: v.id("inventory") },
  handler: async (ctx, args) => {
    const { doc } = await requireDocAccess(ctx, "inventory", args.id);
    const all = await lotsOf(ctx, args.id);
    const rows = await Promise.all(
      all.map(async (lot) => ({
        _id: lot._id,
        label: lot.label,
        unitCost: lot.unitCost,
        remaining: lot.remaining,
        receivedAt: lot.receivedAt,
        supplierName: lot.supplierId ? ((await ctx.db.get(lot.supplierId))?.name ?? "Proveedor eliminado") : undefined,
      })),
    );
    return { lots: rows, untracked: Math.max(0, doc.quantity - all.reduce((sum, lot) => sum + lot.remaining, 0)) };
  },
});
