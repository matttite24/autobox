import { query, mutation, internalMutation, type QueryCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import { Id, type Doc } from "./_generated/dataModel";
import { requireOrgAccess, requireDocAccess } from "./access";
import { internal } from "./_generated/api";
import { buildSearchText, matchesAllWords, normalizeSearch } from "./lib/searchText";
import * as money from "./lib/money";
import { BULK_IMPORT_CHUNK } from "./lib/limits";
import { stockLevel } from "./lib/stockLevel";

/** Precio y costo siempre con 2 decimales exactos. */
const roundPrices = <T extends { costPrice?: number; salePrice?: number }>(item: T): T => ({
  ...item,
  ...(item.costPrice !== undefined ? { costPrice: money.round(item.costPrice) } : {}),
  ...(item.salePrice !== undefined ? { salePrice: money.round(item.salePrice) } : {}),
});

const inventorySearchText = (item: {
  name: string;
  sku?: string;
  code: string;
  description?: string;
  supplier?: string;
  location?: string;
}) => buildSearchText([item.name, item.sku, item.code, item.description, item.supplier, item.location]);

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

const MAX_LIST = 2000;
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

/** Productos que cumplen la búsqueda y los filtros (acotado a MAX_LIST); lo comparten `get` y `list`. */
async function findProducts(ctx: QueryCtx, args: ProductFilters): Promise<Doc<"inventory">[]> {
    const term = normalizeSearch(args.searchTerm);

    let items: Doc<"inventory">[];
    if (term) {
      // Índice de búsqueda primero (palabras, sin tildes); si faltan resultados, subcadena sobre un tramo acotado
      const ranked = await ctx.db
        .query("inventory")
        .withSearchIndex("search_text", (q) => q.search("searchText", term).eq("orgId", args.orgId))
        .take(MAX_LIST);
      const seen = new Set<string>(ranked.map((item) => item._id));
      items = [...ranked];
      if (items.length < 50 && term.length >= 3) {
        let scanned = 0;
        for await (const item of ctx.db.query("inventory").withIndex("by_org", (q) => q.eq("orgId", args.orgId))) {
          if (++scanned > SUBSTRING_SCAN_CAP) break;
          if (seen.has(item._id)) continue;
          if (matchesAllWords(item.searchText ?? inventorySearchText(item).toLowerCase(), term)) {
            seen.add(item._id);
            items.push(item);
          }
        }
      }
    } else if (args.categoryId) {
      const categoryId = args.categoryId;
      items = await ctx.db
        .query("inventory")
        .withIndex("by_category", (q) => q.eq("orgId", args.orgId).eq("categoryId", categoryId))
        .order("desc")
        .take(MAX_LIST);
    } else {
      items = await ctx.db
        .query("inventory")
        .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
        .order("desc")
        .take(MAX_LIST);
    }

    const { categoryId, supplierId, filter } = args;
    const now = Date.now();
    return items.filter((item) => {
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
    });
}

export const get = query({
  args: {
    orgId: v.id("organizations"),
    categoryId: v.optional(v.id("categories")),
    supplierId: v.optional(v.id("clients")),
    searchTerm: v.optional(v.string()),
    // Filtros rápidos del panel lateral; se aplican aquí para que la lista nunca dependa de lo que el navegador descargó
    filter: v.optional(SMART_FILTERS),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return (await findProducts(ctx, args)).map(toClient);
  },
});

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
  },
  handler: async (ctx, args): Promise<{ items: ReturnType<typeof toClient<Doc<"inventory">>>[]; hasMore: boolean }> => {
    await requireOrgAccess(ctx, args.orgId);
    const { limit, ...rest } = args;
    const all = await findProducts(ctx, rest);
    const cap = Math.min(Math.max(limit ?? LIST_PAGE, 1), MAX_LIST);
    return { items: all.slice(0, cap).map(toClient), hasMore: all.length > cap };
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
    return await ctx.db
      .query("inventory_movements")
      .withIndex("by_inventory", (q) => q.eq("inventoryId", doc._id))
      .order("desc")
      .take(Math.min(Math.max(args.limit ?? 20, 1), 100));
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

/** Tope de documentos que el respaldo por subcadena revisa dentro de una consulta. */
const SUBSTRING_SCAN_CAP = 2000;

/**
 * Búsqueda para añadir productos a una orden o venta.
 * Nivel 1: índice de texto (nombre, SKU, código, descripción; sin acentos, por palabras y prefijo).
 * Nivel 2: si faltan resultados, recorre el catálogo con un tope buscando la subcadena en medio de palabra.
 * Devuelve activos, con coincidencia exacta de SKU/código primero.
 */
export const searchForOrder = query({
  args: {
    orgId: v.id("organizations"),
    term: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const term = normalizeSearch(args.term);
    const limit = Math.min(Math.max(args.limit ?? 20, 1), 200);
    if (!term) return { items: [], hasMore: false, partial: false };

    // Nivel 1: índice de búsqueda
    const ranked = await ctx.db
      .query("inventory")
      .withSearchIndex("search_text", (q) => q.search("searchText", term).eq("orgId", args.orgId))
      .take(limit + 1);

    const seen = new Set<string>();
    const found = [] as typeof ranked;
    const push = (item: (typeof ranked)[number]) => {
      if (seen.has(item._id) || item.status !== "Activo") return;
      seen.add(item._id);
      found.push(item);
    };
    ranked.forEach(push);

    // Nivel 2: subcadena en medio de palabra (solo con 3+ letras y si faltan resultados)
    let partial = false;
    if (found.length <= limit && term.length >= 3) {
      let scanned = 0;
      for await (const item of ctx.db.query("inventory").withIndex("by_org", (q) => q.eq("orgId", args.orgId))) {
        if (found.length > limit) break;
        if (++scanned > SUBSTRING_SCAN_CAP) {
          partial = true;
          break;
        }
        if (matchesAllWords(item.searchText ?? inventorySearchText(item).toLowerCase(), term)) push(item);
      }
    }

    // Coincidencia exacta de SKU o código primero (lector de código de barras)
    const exactRank = (item: (typeof found)[number]) =>
      normalizeSearch(item.sku) === term || normalizeSearch(item.code) === term ? 0 : 1;
    const ordered = [...found].sort((a, b) => exactRank(a) - exactRank(b));

    return { items: ordered.slice(0, limit).map(toClient), hasMore: ordered.length > limit, partial };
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

export const create = mutation({
  args: {
    orgId: v.id("organizations"),
    name: v.string(),
    sku: v.optional(v.string()),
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
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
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
    }
    return inventoryId;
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
  let scanned = 0;
  for await (const other of ctx.db.query("inventory").withIndex("by_org", (q) => q.eq("orgId", orgId))) {
    if (++scanned > 5000) break;
    if (other._id === selfId) continue;
    if (sku && normalizeSearch(other.sku) === sku) throw new ConvexError(`El SKU «${data.sku?.trim()}» ya lo usa «${other.name}».`);
    if (code && normalizeSearch(other.code) === code) throw new ConvexError(`El código «${data.code?.trim()}» ya lo usa «${other.name}».`);
  }
}

export const update = mutation({
  args: {
    id: v.id("inventory"),
    name: v.optional(v.string()),
    sku: v.optional(v.string()),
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
  },
  handler: async (ctx, args) => {
    const { doc: current } = await requireDocAccess(ctx, "inventory", args.id);
    if (args.name !== undefined && !args.name.trim()) throw new ConvexError("El nombre es obligatorio.");
    await assertUniqueCodes(ctx, current.orgId, { sku: args.sku, code: args.code }, current._id);
    if (args.salePrice !== undefined && args.salePrice < 0) throw new ConvexError("El precio de venta no puede ser negativo.");
    if (args.costPrice !== undefined && args.costPrice < 0) throw new ConvexError("El costo no puede ser negativo.");
    const { id, ...updates } = args;
    return await ctx.db.patch(id, {
      ...roundPrices(updates),
      searchText: inventorySearchText({ ...current, ...updates }),
      updatedAt: Date.now(),
    });
  },
});

export const remove = mutation({
  args: {
    id: v.id("inventory"),
  },
  handler: async (ctx, args) => {
    const { doc } = await requireDocAccess(ctx, "inventory", args.id);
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
      throw new ConvexError(`No se puede eliminar: está en la venta #${inSale.number ?? "?"} que sigue pendiente. Márcalo como inactivo si solo quieres dejar de usarlo.`);
    }
    if (inOrder) {
      throw new ConvexError(`No se puede eliminar: está en la orden ORD-${String(inOrder.number ?? 0).padStart(4, "0")} que sigue abierta. Márcalo como inactivo si solo quieres dejar de usarlo.`);
    }
    return await ctx.db.delete(args.id);
  },
});

// SKUs existentes (en minúsculas) — payload ligero para que el panel de
// importación marque duplicados contra la base antes de importar.
export const skuList = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const items = await ctx.db
      .query("inventory")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .collect();
    return items.flatMap((i) => (i.sku ? [i.sku.toLowerCase()] : []));
  },
});

export const bulkCreate = mutation({
  args: {
    orgId: v.id("organizations"),
    items: v.array(
      v.object({
        name: v.string(),
        sku: v.optional(v.string()),
        code: v.optional(v.string()),
        description: v.optional(v.string()),
        categoryName: v.string(),
        quantity: v.number(),
        minQuantity: v.optional(v.number()),
        costPrice: v.optional(v.number()),
        salePrice: v.number(),
        supplier: v.optional(v.string()),
        location: v.optional(v.string()),
        status: v.union(v.literal("Activo"), v.literal("Inactivo")),
      })
    ),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    // Una mutación tiene un tope de lecturas y escrituras: los archivos grandes llegan por tandas
    if (args.items.length > BULK_IMPORT_CHUNK) throw new ConvexError(`Importa como máximo ${BULK_IMPORT_CHUNK} productos por tanda.`);

    // Cache de categorías por nombre: un solo collect y luego solo inserts
    const allCategories = await ctx.db
      .query("categories")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .collect();
    const categoryCache = new Map<string, Id<"categories">>(
      allCategories.map((c) => [c.name.trim().toLowerCase(), c._id])
    );
    const getOrCreateCategory = async (name: string) => {
      const key = name.trim().toLowerCase();
      const cached = categoryCache.get(key);
      if (cached) return cached;

      const newId = await ctx.db.insert("categories", {
        orgId: args.orgId,
        name: name.trim(),
      });
      categoryCache.set(key, newId);
      return newId;
    };

    // Cache de proveedores por nombre normalizado
    const supplierCache = new Map<string, Id<"clients">>();
    const getAllSuppliers = async () => {
      if (supplierCache.size > 0) return;
      const suppliers = await ctx.db
        .query("clients")
        .withIndex("by_org_and_type", (q) => q.eq("orgId", args.orgId).eq("type", "Proveedor"))
        .collect();
      for (const s of suppliers) {
        supplierCache.set(s.name.trim().toLowerCase(), s._id);
      }
    };

    // Un solo collect para detectar duplicados por SKU (antes era uno por fila)
    const existingItems = await ctx.db
      .query("inventory")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .collect();
    const existingSkus = new Set(existingItems.flatMap((i) => (i.sku ? [normalizeSearch(i.sku)] : [])));
    const existingCodes = new Set(existingItems.map((i) => normalizeSearch(i.code)));

    let created = 0;
    let skipped = 0;
    let autoCodeSeq = 0;
    const baseTs = Date.now().toString(36).toUpperCase();

    for (const item of args.items) {
      // Se omite lo que repite un SKU o un código ya existentes (comparación sin tildes ni mayúsculas, como en crear y editar)
      if (!item.name.trim()) {
        skipped++;
        continue;
      }
      const skuKey = normalizeSearch(item.sku);
      const codeKey = normalizeSearch(item.code);
      if ((skuKey && existingSkus.has(skuKey)) || (codeKey && existingCodes.has(codeKey))) {
        skipped++;
        continue;
      }
      if (skuKey) existingSkus.add(skuKey);
      if (codeKey) existingCodes.add(codeKey);

      const categoryId = await getOrCreateCategory(item.categoryName);
      const code = item.code?.trim() || `INT-${baseTs}-${++autoCodeSeq}`;
      const { categoryName, ...rest } = item;

      // Resolver proveedor por nombre → supplierIds
      let supplierIds: Id<"clients">[] | undefined;
      if (item.supplier?.trim()) {
        await getAllSuppliers();
        const supplierId = supplierCache.get(item.supplier.trim().toLowerCase());
        if (supplierId) supplierIds = [supplierId];
      }

      const importedAt = Date.now();
      const inventoryId = await ctx.db.insert("inventory", {
        ...roundPrices(rest),
        orgId: args.orgId,
        code,
        searchText: inventorySearchText({ ...rest, code }),
        categoryId,
        ...(supplierIds ? { supplierIds } : {}),
        createdAt: importedAt,
        updatedAt: importedAt,
      });
      if (rest.quantity > 0) {
        await ctx.db.insert("inventory_movements", {
          orgId: args.orgId,
          inventoryId,
          delta: rest.quantity,
          quantityAfter: rest.quantity,
          source: "importacion",
          sourceLabel: "Importación CSV",
          createdAt: importedAt,
        });
      }
      created++;
    }

    return { created, skipped };
  },
});
