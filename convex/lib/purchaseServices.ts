import { ConvexError } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { serviceSearchText } from "../services";
import * as money from "./money";
import { normalizeSearch } from "./searchText";

/** Servicio que se guarda al cargar la compra (p. ej. una rectificación), para cobrarlo luego en una orden. */
export type NewService = { lineId: string; name: string; salePrice: number };

/** Crea el servicio o, si ya hay uno con ese nombre, le actualiza costo y precio. Devuelve cuántos guardó. */
export async function saveLineServices(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  lines: { id: string; inventoryId?: Id<"inventory">; unitCost: number }[],
  requested: NewService[],
) {
  if (requested.length === 0) return 0;
  const services = await ctx.db.query("services").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(1000);
  const byName = new Map(services.map((service) => [normalizeSearch(service.name), service._id]));
  let saved = 0;
  for (const request of requested) {
    const line = lines.find((l) => l.id === request.lineId);
    if (!line || line.inventoryId) continue;
    const name = request.name.trim();
    if (!name) throw new ConvexError("Todos los servicios necesitan nombre.");
    if (!Number.isFinite(request.salePrice) || request.salePrice < 0) throw new ConvexError(`Precio de venta inválido en «${name}».`);
    const prices = { costPrice: money.round(line.unitCost), salePrice: money.round(request.salePrice), status: "Activo" as const, updatedAt: Date.now() };
    const key = normalizeSearch(name);
    const existing = byName.get(key);
    if (existing) await ctx.db.patch(existing, prices);
    else {
      const id = await ctx.db.insert("services", {
        orgId, name, billingType: "unit", ...prices, searchText: serviceSearchText({ name, billingType: "unit" }), createdAt: prices.updatedAt,
      });
      byName.set(key, id);
    }
    saved++;
  }
  return saved;
}
