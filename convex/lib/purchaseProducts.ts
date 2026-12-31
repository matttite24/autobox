import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { bumpProductCount } from "./inventoryCount";
import { indexProduct } from "./inventorySearch";
import * as money from "./money";
import { normalizeSearch } from "./searchText";

/** Producto que se crea al cargar la compra, a partir de una línea que no tenía ninguno. */
export type NewProduct = { lineId: string; name: string; salePrice: number; categoryId?: Id<"categories"> };

const DEFAULT_CATEGORY = "Importados";

/**
 * El producto del taller al que se sumaría una línea nueva: mismo SKU o código y, si no, mismo nombre.
 * Lo usan la carga y su pantalla, para que lo que se anuncia sea lo que ocurre.
 */
export async function productFinder(ctx: Pick<QueryCtx, "db">, orgId: Id<"organizations">) {
  // Una sola pasada por el catálogo para todas las líneas
  const byCode = new Map<string, Id<"inventory">>();
  const byName = new Map<string, Id<"inventory">>();
  const remember = (id: Id<"inventory">, item: { name: string; sku?: string; code: string }) => {
    for (const key of [normalizeSearch(item.sku), normalizeSearch(item.code)]) if (key) byCode.set(key, id);
    byName.set(normalizeSearch(item.name), id);
  };
  let scanned = 0;
  for await (const item of ctx.db.query("inventory").withIndex("by_org", (q) => q.eq("orgId", orgId))) {
    if (++scanned > 8000) break;
    remember(item._id, item);
  }
  const find = (code: string | undefined, name: string) => (code?.trim() ? byCode.get(normalizeSearch(code)) : undefined) ?? byName.get(normalizeSearch(name));
  return { find, remember };
}

/**
 * Crea (sin stock: lo suma la carga) los productos de las líneas indicadas y devuelve cuál quedó en cada una.
 * Si el taller ya tiene uno con el mismo SKU, código o nombre, se enlaza ese en vez de duplicarlo.
 */
export async function createLineProducts(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  supplierId: Id<"clients">,
  lines: { id: string; inventoryId?: Id<"inventory">; code?: string; unitCost: number }[],
  requested: NewProduct[],
  searchText: (item: { name: string; sku?: string; code: string }) => string,
) {
  const linked = new Map<string, Id<"inventory">>();
  if (requested.length === 0) return linked;

  const { find, remember } = await productFinder(ctx, orgId);

  let fallback: Id<"categories"> | undefined;
  const defaultCategory = async () => {
    if (fallback) return fallback;
    const categories = await ctx.db.query("categories").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect();
    fallback = categories.find((c) => c.name === DEFAULT_CATEGORY)?._id ?? (await ctx.db.insert("categories", { orgId, name: DEFAULT_CATEGORY }));
    return fallback;
  };

  let created = 0;
  for (const [position, request] of requested.entries()) {
    const line = lines.find((l) => l.id === request.lineId);
    if (!line || line.inventoryId) continue;
    const name = request.name.trim();
    if (!name) throw new ConvexError("Todos los productos nuevos necesitan nombre.");
    if (!Number.isFinite(request.salePrice) || request.salePrice < 0) throw new ConvexError(`Precio de venta inválido en «${name}».`);

    const supplierCode = line.code?.trim();
    const existing = find(supplierCode, name);
    if (existing) {
      linked.set(line.id, existing);
      continue;
    }

    if (request.categoryId) {
      const category = await ctx.db.get(request.categoryId);
      if (!category || category.orgId !== orgId) throw new ConvexError(`La categoría de «${name}» no existe en este taller.`);
    }
    const now = Date.now();
    // Sin código del proveedor se le asigna uno
    const sku = supplierCode || `P-${now.toString(36).toUpperCase().slice(-6)}${position + 1}`;
    const code = `INT-${now.toString(36).toUpperCase()}-${position + 1}`;
    const id = await ctx.db.insert("inventory", {
      orgId,
      name,
      sku,
      code,
      categoryId: request.categoryId ?? (await defaultCategory()),
      quantity: 0,
      costPrice: money.round(line.unitCost),
      salePrice: money.round(request.salePrice),
      supplierIds: [supplierId],
      status: "Activo",
      searchText: searchText({ name, sku, code }),
      createdAt: now,
      updatedAt: now,
    });
    await indexProduct(ctx, id);
    remember(id, { name, sku, code });
    linked.set(line.id, id);
    created++;
  }
  if (created) await bumpProductCount(ctx, orgId, created);
  return linked;
}
