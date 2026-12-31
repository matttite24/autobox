/** Pasa una orden del sistema anterior a una orden actual, conciliando cada línea. */
import { indexPerson } from "./lib/peopleIndex";
import { generalTaxStamp } from "./lib/taxes";
import { bumpProductCount } from "./lib/inventoryCount";
import { itemChanges, logOrder, STATUS_NAMES } from "./lib/orderLog";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { requireDocAccess, requireOrgAccess } from "./access";
import { createSuggester, matchKey, netLines } from "./lib/legacyMigration";
import { inventorySearchText } from "./inventory";
import * as money from "./lib/money";
import { indexProduct } from "./lib/inventorySearch";
import { buildSearchText } from "./lib/searchText";
import { applyStockDelta, checkStock } from "./lib/stock";
import { docLabel } from "./lib/stockMovement";

/** Desde este parecido se propone enlazar; por debajo queda como línea libre. */
const AUTO = 0.6;
const MAX_LIST = 8000;

export const prepare = query({
  args: { id: v.id("legacy_orders") },
  handler: async (ctx, { id }) => {
    const { doc: order } = await requireDocAccess(ctx, "legacy_orders", id);
    const orgId = order.orgId;
    const settings = await ctx.db.query("organization_settings").withIndex("by_org", (q) => q.eq("orgId", orgId)).first();
    const taxRate = settings?.taxRate ?? 15;
    const products = (await ctx.db.query("inventory").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(MAX_LIST)).filter((p) => p.status === "Activo");
    const services = (await ctx.db.query("services").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(1000)).filter((s) => s.status === "Activo");
    const suggest = {
      part: createSuggester(products, (p) => p.name),
      service: createSuggester(services, (s) => s.name),
    };
    const byId = new Map<string, Doc<"inventory"> | Doc<"services">>([...products, ...services].map((d) => [d._id as string, d]));
    const option = (d: Doc<"inventory"> | Doc<"services">) => ({ id: d._id as string, name: d.name, stock: "quantity" in d ? d.quantity : undefined, min: "quantity" in d ? d.minQuantity : undefined });
    const net = netLines(order.items, taxRate);

    const lines = await Promise.all(
      order.items.map(async (item, index) => {
        const saved = await ctx.db
          .query("legacy_matches")
          .withIndex("by_org_kind_key", (q) => q.eq("orgId", orgId).eq("kind", item.kind).eq("key", matchKey(item.name)))
          .first();
        const remembered = saved ? byId.get((saved.inventoryId ?? saved.serviceId) as string) : undefined;
        const similar = suggest[item.kind](item.name);
        const best = remembered ?? (similar[0] && similar[0].score >= AUTO ? similar[0].candidate : undefined);
        return {
          index,
          kind: item.kind,
          name: item.name,
          quantity: item.quantity,
          unit: item.unit,
          gross: money.mul(item.unitPrice, item.quantity),
          net: net[index].total,
          match: best ? option(best) : null,
          suggestions: similar.map((s) => option(s.candidate)),
        };
      }),
    );
    const subtotal = money.sum(net.map((line) => line.total));
    return { lines, taxRate, total: money.withTax(subtotal, taxRate).total, legacyTotal: order.total };
  },
});

export const migrate = mutation({
  args: {
    id: v.id("legacy_orders"),
    clientId: v.id("clients"),
    vehicleId: v.id("vehicles"),
    status: v.union(v.literal("Pendiente"), v.literal("En Progreso"), v.literal("Listo"), v.literal("Entregado"), v.literal("Completada")),
    /** true: ya se cobró en el sistema anterior (no mueve caja ni bancos). */
    collected: v.boolean(),
    lines: v.array(
      v.object({
        index: v.number(),
        action: v.union(v.literal("use"), v.literal("create"), v.literal("free"), v.literal("skip")),
        targetId: v.optional(v.string()),
        deduct: v.optional(v.boolean()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const { doc: legacy } = await requireDocAccess(ctx, "legacy_orders", args.id);
    const orgId = legacy.orgId;
    await requireOrgAccess(ctx, orgId);
    if (legacy.closed) throw new ConvexError("Solo se convierten órdenes sin cerrar.");
    if (legacy.replacedBy !== undefined) throw new ConvexError(`Ya se convirtió en la orden #${legacy.replacedBy}.`);
    const client = await ctx.db.get(args.clientId);
    if (!client || client.orgId !== orgId) throw new ConvexError("Cliente no válido para este taller.");
    const vehicle = await ctx.db.get(args.vehicleId);
    if (!vehicle || vehicle.orgId !== orgId) throw new ConvexError("Vehículo no válido para este taller.");

    const choices = new Map(args.lines.map((line) => [line.index, line]));
    const included = legacy.items
      .map((item, index) => ({ item, choice: choices.get(index) ?? { index, action: "free" as const, targetId: undefined, deduct: false } }))
      .filter((line) => line.choice.action !== "skip");
    for (const { item } of included) {
      if (!(item.quantity > 0) || !(item.unitPrice >= 0)) throw new ConvexError(`"${item.name}" tiene cantidad o precio inválido; no la incluyas.`);
    }
    const settings = await ctx.db.query("organization_settings").withIndex("by_org", (q) => q.eq("orgId", orgId)).first();
    const taxRate = settings?.taxRate ?? 15;
    const net = netLines(included.map((line) => line.item), taxRate);
    const now = Date.now();

    let categoryId: Id<"categories"> | undefined;
    const importCategory = async () => {
      if (categoryId) return categoryId;
      const categories = await ctx.db.query("categories").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect();
      categoryId = categories.find((c) => c.name === "Importados")?._id ?? (await ctx.db.insert("categories", { orgId, name: "Importados" }));
      return categoryId;
    };
    const created = new Map<string, string>(); // el mismo nombre dos veces crea uno solo

    const items: NonNullable<Doc<"work_orders">["items"]> = [];
    for (const [position, { item, choice }] of included.entries()) {
      const key = matchKey(item.name);
      let description = item.name;
      let targetId: string | undefined;

      if (choice.action === "use") {
        const table = item.kind === "part" ? "inventory" : "services";
        const normalized = ctx.db.normalizeId(table, choice.targetId ?? "");
        const target = normalized ? await ctx.db.get(normalized) : null;
        if (!target || target.orgId !== orgId) throw new ConvexError(`Elige de nuevo "${item.name}".`);
        targetId = target._id;
        description = target.name;
      } else if (choice.action === "create") {
        targetId = created.get(`${item.kind}:${key}`);
        if (!targetId && item.kind === "part") {
          const code = `INT-${now.toString(36).toUpperCase()}-${position}`;
          const data = { orgId, name: item.name.trim(), code, categoryId: await importCategory(), quantity: 0, salePrice: net[position].unitPrice, status: "Activo" as const };
          const productId = await ctx.db.insert("inventory", { ...data, searchText: inventorySearchText(data), createdAt: now, updatedAt: now });
          await indexProduct(ctx, productId);
          targetId = productId;
          await bumpProductCount(ctx, orgId, 1);
        } else if (!targetId) {
          targetId = await ctx.db.insert("services", {
            orgId, name: item.name.trim(), billingType: "unit", salePrice: net[position].unitPrice, costPrice: 0,
            searchText: buildSearchText([item.name, "unidad"]), status: "Activo", createdAt: now, updatedAt: now,
          });
        }
        created.set(`${item.kind}:${key}`, targetId);
      }

      if (targetId) {
        const match = item.kind === "part" ? { inventoryId: targetId as Id<"inventory"> } : { serviceId: targetId as Id<"services"> };
        const saved = await ctx.db
          .query("legacy_matches")
          .withIndex("by_org_kind_key", (q) => q.eq("orgId", orgId).eq("kind", item.kind).eq("key", key))
          .first();
        if (saved) await ctx.db.patch(saved._id, match);
        else await ctx.db.insert("legacy_matches", { orgId, kind: item.kind, key, ...match });
      }

      items.push({
        id: crypto.randomUUID(),
        type: item.kind === "part" ? "part" : "service",
        description,
        quantity: item.quantity,
        unitPrice: net[position].unitPrice,
        total: net[position].total,
        // Solo las líneas enlazadas al producto descuentan stock; las demás quedan como texto
        ...(item.kind === "part" && targetId && choice.deduct ? { inventoryId: targetId as Id<"inventory"> } : {}),
      });
    }

    const last = await ctx.db.query("work_orders").withIndex("by_org_number", (q) => q.eq("orgId", orgId)).order("desc").first();
    const number = (last?.number ?? 0) + 1;
    const { total } = money.withTax(money.sum(items.map((item) => item.total)), taxRate);
    const completedAt = legacy.completedAt ?? legacy.date;
    const orderId = await ctx.db.insert("work_orders", {
      ...(await generalTaxStamp(ctx, orgId)),
      orgId,
      number,
      legacyNumber: legacy.number,
      clientId: client._id,
      vehicleId: vehicle._id,
      symptoms: legacy.reason ?? "",
      inspection: [`Orden ${legacy.number} del sistema anterior.`, legacy.notes].filter(Boolean).join("\n"),
      mileage: legacy.mileage,
      status: args.status,
      items,
      payments: args.collected && total > 0
        ? [{ id: crypto.randomUUID(), amount: total, method: "Efectivo", date: completedAt, reference: "Cobrado en el sistema anterior" }]
        : [],
      // En el tablero la antigüedad cuenta desde hoy; en el historial, la fecha de cierre antigua
      statusChangedAt: args.status === "Completada" ? completedAt : now,
      completedAt: args.status === "Entregado" || args.status === "Completada" ? completedAt : undefined,
      createdAt: legacy.date,
      updatedAt: now,
    });
    if (!vehicle.clientId) {
      await ctx.db.patch(vehicle._id, { clientId: client._id, pendingOwner: undefined });
      await indexPerson(ctx, client._id);
    }

    const origin = { source: "orden" as const, sourceId: String(orderId), sourceLabel: docLabel("ORD", number) };
    // En Recepción todavía no se descuenta: lo hace al iniciar la reparación, como cualquier orden
    if (args.status !== "Pendiente") {
      await checkStock(ctx, orgId, [], items);
      await applyStockDelta(ctx, [], items, origin);
    }
    await logOrder(ctx, { _id: orderId, orgId }, [
      { kind: "estado", text: `Convertida desde la orden ${legacy.number} en «${STATUS_NAMES[args.status]}»` },
      ...itemChanges([], items),
    ]);
    await ctx.db.patch(legacy._id, { replacedBy: number });
    return { orderId, number };
  },
});
