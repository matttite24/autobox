import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { v, ConvexError } from "convex/values";
import { requireOrgAccess, requireDocAccess } from "./access";
import * as money from "./lib/money";
import { findOwner, plateKey } from "./lib/importVehicles";

/** El propietario debe ser un cliente de la misma organización. */
async function assertClientInOrg(ctx: QueryCtx, orgId: Id<"organizations">, clientId: Id<"clients">) {
  const client = await ctx.db.get(clientId);
  if (!client || client.orgId !== orgId) throw new ConvexError("El cliente no pertenece a esta organización.");
}

function cleanVehicle<T extends { plate: string; make: string; model: string }>(data: T): T {
  const plate = data.plate.trim().toUpperCase();
  const make = data.make.trim();
  const model = data.model.trim();
  if (!plate) throw new ConvexError("La placa o identificador es obligatorio.");
  if (!make || !model) throw new ConvexError("Marca y modelo son obligatorios.");
  // Solo los que vienen: vacío borra lo guardado; ausente lo conserva
  const optional: { version?: string; notes?: string; pin?: string } = {};
  for (const key of ["version", "notes", "pin"] as const) {
    if (key in data) optional[key] = (data as typeof optional)[key]?.trim() || undefined;
  }
  return { ...data, ...optional, plate, make, model };
}

export const getByClient = query({
  args: { 
    orgId: v.id("organizations"),
    clientId: v.id("clients") 
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return await ctx.db
      .query("vehicles")
      .withIndex("by_client", (q) => q.eq("clientId", args.clientId))
      .filter((q) => q.eq(q.field("orgId"), args.orgId))
      .collect();
  },
});

export const create = mutation({
  args: {
    orgId: v.id("organizations"),
    clientId: v.id("clients"),
    plate: v.string(),
    make: v.string(),
    model: v.string(),
    version: v.optional(v.string()),
    notes: v.optional(v.string()),
    pin: v.optional(v.string()),
    year: v.optional(v.number()),
    color: v.optional(v.string()),
    vin: v.optional(v.string()),
    serialNumber: v.optional(v.string()),
    engineSize: v.optional(v.string()),
    tireSize: v.optional(v.string()),
    mileage: v.optional(v.number()),
    nextMileage: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    await assertClientInOrg(ctx, args.orgId, args.clientId);
    return await ctx.db.insert("vehicles", cleanVehicle(args));
  },
});

export const get = query({
  args: {
    orgId: v.id("organizations"),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const vehicles = await ctx.db
      .query("vehicles")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .order("desc")
      .take(2000);

    // Join with clients
    const vehiclesWithClient = await Promise.all(
      vehicles.map(async (v) => {
        const client = await ctx.db.get(v.clientId);
        return {
          ...v,
          clientName: client?.name || "Cliente Desconocido",
          clientData: client,
        };
      })
    );
    
    return vehiclesWithClient;
  },
});

const ACTIVE_STATUSES = new Set(["Pendiente", "En Progreso", "Listo", "Entregado"]);
const MAX_ORDERS_SCANNED = 3000;

/**
 * Vehículos con lo que importa en el taller: la orden activa, la última visita y lo que se debe.
 * Se recorre una sola vez la tabla de órdenes de la organización (acotada) y se agrupa por vehículo.
 */
export const listSummary = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const settings = await ctx.db
      .query("organization_settings")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .first();
    const taxRate = settings?.taxRate ?? 15;

    const vehicles = await ctx.db.query("vehicles").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).order("desc").take(2000);
    const orders = await ctx.db
      .query("work_orders")
      .withIndex("by_org_number", (q) => q.eq("orgId", args.orgId))
      .order("desc")
      .take(MAX_ORDERS_SCANNED);

    type Summary = {
      active: { _id: Id<"work_orders">; number?: number; status: string; estimatedDeliveryDate?: number } | null;
      lastVisit: number | null;
      balance: number;
      orderCount: number;
    };
    const byVehicle = new Map<string, Summary>();
    for (const order of orders) {
      if (!order.vehicleId || order.kind === "cotizacion" || order.status === "Cancelada") continue;
      const entry = byVehicle.get(order.vehicleId) ?? { active: null, lastVisit: null, balance: 0, orderCount: 0 };
      entry.orderCount += 1;
      // Las órdenes llegan de la más reciente a la más antigua: la primera activa es la vigente
      if (!entry.active && ACTIVE_STATUSES.has(order.status)) {
        entry.active = { _id: order._id, number: order.number, status: order.status, estimatedDeliveryDate: order.estimatedDeliveryDate };
      }
      const at = order.statusChangedAt ?? order.updatedAt ?? order._creationTime;
      if (entry.lastVisit === null || at > entry.lastVisit) entry.lastVisit = at;
      const total = money.withTax(money.sum((order.items ?? []).map((i) => i.total)), taxRate).total;
      const paid = money.sum((order.payments ?? []).map((p) => p.amount));
      if (total > paid) entry.balance = money.add(entry.balance, money.sub(total, paid));
      byVehicle.set(order.vehicleId, entry);
    }

    const clientCache = new Map<string, { name: string; phone?: string } | null>();
    return await Promise.all(
      vehicles.map(async (vehicle) => {
        if (!clientCache.has(vehicle.clientId)) {
          const client = await ctx.db.get(vehicle.clientId);
          clientCache.set(vehicle.clientId, client ? { name: client.name, phone: client.phone } : null);
        }
        const client = clientCache.get(vehicle.clientId);
        const summary = byVehicle.get(vehicle._id);
        return {
          ...vehicle,
          clientName: client?.name ?? "Cliente desconocido",
          clientPhone: client?.phone,
          active: summary?.active ?? null,
          lastVisit: summary?.lastVisit ?? null,
          balance: summary?.balance ?? 0,
          orderCount: summary?.orderCount ?? 0,
        };
      }),
    );
  },
});

export const update = mutation({
  args: {
    id: v.id("vehicles"),
    clientId: v.id("clients"),
    plate: v.string(),
    make: v.string(),
    model: v.string(),
    version: v.optional(v.string()),
    notes: v.optional(v.string()),
    pin: v.optional(v.string()),
    year: v.optional(v.number()),
    color: v.optional(v.string()),
    vin: v.optional(v.string()),
    serialNumber: v.optional(v.string()),
    engineSize: v.optional(v.string()),
    tireSize: v.optional(v.string()),
    mileage: v.optional(v.number()),
    nextMileage: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { doc: vehicle } = await requireDocAccess(ctx, "vehicles", args.id);
    await assertClientInOrg(ctx, vehicle.orgId, args.clientId);
    const { id, ...data } = args;
    return await ctx.db.patch(id, cleanVehicle(data));
  },
});

export const getHistoryByVehicle = query({
  args: {
    orgId: v.id("organizations"),
    vehicleId: v.id("vehicles"),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);

    const orders = await ctx.db
      .query("work_orders")
      .withIndex("by_org_and_vehicle", (q) => q.eq("orgId", args.orgId).eq("vehicleId", args.vehicleId))
      .order("desc")
      .take(200);
    const settings = await ctx.db
      .query("organization_settings")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .first();
    const taxRate = settings?.taxRate ?? 15;

    const enriched = await Promise.all(
      orders.map(async (order) => {
        let workerName: string | null = null;
        if (order.assignedWorkerId) {
          const w = await ctx.db.get(order.assignedWorkerId);
          if (w) workerName = w.name;
        }

        // Total con IVA, igual que en la orden; así "pagada" compara montos del mismo tipo
        const itemsTotal = money.withTax(money.sum((order.items ?? []).map((i) => i.total)), taxRate).total;
        const paymentsTotal = money.sum((order.payments ?? []).map((p) => p.amount));
        const partsCount = (order.items ?? []).filter(
          (i) => i.type === "part"
        ).length;
        const laborCount = (order.items ?? []).filter(
          (i) => i.type === "labor" || i.type === "service"
        ).length;

        return {
          ...order,
          workerName,
          itemsTotal,
          paymentsTotal,
          partsCount,
          laborCount,
          isPaid: money.compare(paymentsTotal, itemsTotal) >= 0 && itemsTotal > 0,
        };
      })
    );

    return enriched;
  },
});

export const remove = mutation({
  args: { id: v.id("vehicles") },
  handler: async (ctx, args) => {
    const { doc: vehicle } = await requireDocAccess(ctx, "vehicles", args.id);
    // Con el índice basta mirar si existe una orden, sin recorrer la tabla
    const order = await ctx.db
      .query("work_orders")
      .withIndex("by_org_and_vehicle", (q) => q.eq("orgId", vehicle.orgId).eq("vehicleId", args.id))
      .first();

    if (order) {
      throw new ConvexError("No se puede eliminar: tiene órdenes de trabajo asociadas. Puedes editarlo en su lugar.");
    }

    return await ctx.db.delete(args.id);
  },
});

const optionalText = v.optional(v.string());

export const bulkCreate = mutation({
  args: {
    orgId: v.id("organizations"),
    updateExisting: v.optional(v.boolean()),
    createOwners: v.optional(v.boolean()),
    items: v.array(
      v.object({
        plate: v.string(),
        make: v.string(),
        model: v.string(),
        version: optionalText,
        notes: optionalText,
        pin: optionalText,
        year: v.optional(v.number()),
        color: optionalText,
        vin: optionalText,
        serialNumber: optionalText,
        engineSize: optionalText,
        tireSize: optionalText,
        mileage: v.optional(v.number()),
        nextMileage: v.optional(v.number()),
        ownerName: optionalText,
        ownerDocument: optionalText,
        ownerPhone: optionalText,
      }),
    ),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);

    const people = await ctx.db.query("clients").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).collect();
    const vehicles = await ctx.db.query("vehicles").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).collect();
    const byPlate = new Map(vehicles.map((vehicle) => [plateKey(vehicle.plate), vehicle._id]));

    const result = { created: 0, updated: 0, skipped: 0, owners: 0 };

    for (const { ownerName, ownerDocument, ownerPhone, ...item } of args.items) {
      const key = plateKey(item.plate);
      const currentId = byPlate.get(key);
      const make = item.make.trim();
      const model = item.model.trim();
      if (!key || (currentId && !args.updateExisting) || (!currentId && (!make || !model))) {
        result.skipped++;
        continue;
      }

      const name = ownerName?.trim();
      const documentId = ownerDocument?.trim() || undefined;
      const { owner, ambiguous } = findOwner(people, name, documentId);
      const asked = Boolean(name || documentId);
      const canCreate = Boolean(args.createOwners && name);
      // Sin propietario claro no se guarda nada: ni a medias ni asignado al azar
      if (ambiguous || (asked && !owner && !canCreate) || (!asked && !currentId)) {
        result.skipped++;
        continue;
      }

      let clientId = owner?._id;
      if (owner) {
        const roles = owner.roles?.length ? owner.roles : [owner.type ?? "Cliente"];
        if (!roles.includes("Cliente")) await ctx.db.patch(owner._id, { roles: [...roles, "Cliente"] });
      } else if (asked) {
        clientId = await ctx.db.insert("clients", {
          orgId: args.orgId,
          roles: ["Cliente"],
          name: name!,
          documentId,
          phone: ownerPhone?.trim() || undefined,
        });
        people.push((await ctx.db.get(clientId))!);
        result.owners++;
      }

      // Una celda vacía no borra lo que ya estaba guardado
      const fields = Object.fromEntries(
        Object.entries({ ...item, plate: item.plate.trim().toUpperCase(), make, model }).filter(([, value]) => value !== undefined && value !== ""),
      ) as Partial<typeof item>;

      if (currentId) {
        await ctx.db.patch(currentId, { ...fields, ...(clientId ? { clientId } : {}) });
        result.updated++;
      } else {
        const id = await ctx.db.insert("vehicles", { ...fields, orgId: args.orgId, clientId: clientId!, plate: item.plate.trim().toUpperCase(), make, model });
        byPlate.set(key, id);
        result.created++;
      }
    }

    return result;
  },
});
