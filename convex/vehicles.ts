import { docTaxRate } from "./lib/taxes";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { searchMatcher } from "./lib/searchText";
import { v, ConvexError, type ObjectType } from "convex/values";
import { requireOrgAccess, requireDocAccess, isManager } from "./access";
import { publicPerson } from "./lib/people";
import { indexPerson } from "./lib/peopleIndex";
import * as money from "./lib/money";
import { createOwnerIndex, plateKey, unplatedKey } from "./lib/importVehicles";

/** Dos vehículos del taller no comparten placa («ABC-123» y «abc123» son la misma). */
async function assertPlateFree(ctx: QueryCtx, orgId: Id<"organizations">, plate: string, selfId?: Id<"vehicles">) {
  const key = plateKey(plate);
  if (!key) return;
  const withKey = (value: string | undefined) =>
    ctx.db.query("vehicles").withIndex("by_org_and_plateKey", (q) => q.eq("orgId", orgId).eq("plateKey", value)).collect();
  // Los guardados antes de existir `plateKey` se revisan aparte, hasta que `maintenance` los complete
  const [same, unstamped] = await Promise.all([withKey(key), withKey(undefined)]);
  const other = [...same, ...unstamped].find((v) => v._id !== selfId && plateKey(v.plate) === key);
  if (other) throw new ConvexError(`La placa ${plate} ya está registrada (${other.make} ${other.model}).`);
}

/** El propietario debe ser un cliente de la misma organización. */
async function assertClientInOrg(ctx: QueryCtx, orgId: Id<"organizations">, clientId: Id<"clients">) {
  const client = await ctx.db.get(clientId);
  if (!client || client.orgId !== orgId) throw new ConvexError("El cliente no pertenece a esta organización.");
}

function cleanVehicle<T extends { plate: string; make: string; model: string }>(data: T, allowNoPlate = false): T {
  const plate = data.plate.trim().toUpperCase();
  const make = data.make.trim();
  const model = data.model.trim();
  if (!plate && !allowNoPlate) throw new ConvexError("La placa o identificador es obligatorio.");
  if (!make || !model) throw new ConvexError("Marca y modelo son obligatorios.");
  // Solo los que vienen: vacío borra lo guardado; ausente lo conserva
  const optional: { version?: string; notes?: string; pin?: string } = {};
  for (const key of ["version", "notes", "pin"] as const) {
    if (key in data) optional[key] = (data as typeof optional)[key]?.trim() || undefined;
  }
  return { ...data, ...optional, plate, plateKey: plateKey(plate), make, model };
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

const vehicleArgs = {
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
};

/** Alta de un vehículo: las mismas reglas desde la app y desde el asistente. */
export async function insertVehicle(ctx: MutationCtx, args: ObjectType<typeof vehicleArgs>) {
  await assertClientInOrg(ctx, args.orgId, args.clientId);
  const data = cleanVehicle(args);
  await assertPlateFree(ctx, args.orgId, data.plate);
  const id = await ctx.db.insert("vehicles", data);
  await indexPerson(ctx, args.clientId); // Su placa también encuentra al propietario
  return id;
}

export const create = mutation({
  args: vehicleArgs,
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return insertVehicle(ctx, args);
  },
});

export const get = query({
  args: {
    orgId: v.id("organizations"),
  },
  handler: async (ctx, args) => {
    const access = await requireOrgAccess(ctx, args.orgId);
    const vehicles = await ctx.db
      .query("vehicles")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .order("desc")
      .take(6000);

    // Join with clients
    const vehiclesWithClient = await Promise.all(
      vehicles.map(async (v) => {
        const client = v.clientId ? await ctx.db.get(v.clientId) : null;
        return {
          ...v,
          clientName: client?.name || (v.clientId ? "Cliente Desconocido" : "Propietario pendiente"),
          clientData: client && publicPerson(client, isManager(access)),
        };
      })
    );
    
    return vehiclesWithClient;
  },
});

const ACTIVE_STATUSES = new Set(["Pendiente", "En Progreso", "Listo", "Entregado"]);
const MAX_VEHICLES = 5000;
const MAX_ORDERS_SCANNED = 8000;

const chip = v.union(v.literal("taller"), v.literal("servicio"), v.literal("saldo"), v.literal("inactivo"), v.literal("incompleto"));

/**
 * La lista de vehículos por páginas, con lo que importa en el taller: la orden activa, la última visita (también la
 * del sistema anterior) y lo que se debe. Revisa todo en el servidor y envía solo las filas que se ven.
 */
export const page = query({
  args: {
    orgId: v.id("organizations"),
    search: v.string(),
    chips: v.array(chip),
    /** Visitas anteriores a esta fecha cuentan como «sin visita en 6 meses». */
    inactiveBefore: v.number(),
    page: v.number(),
    size: v.number(),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const settings = await ctx.db
      .query("organization_settings")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .first();

    const vehicles = await ctx.db.query("vehicles").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).order("desc").take(MAX_VEHICLES);
    const orders = await ctx.db
      .query("work_orders")
      .withIndex("by_org_number", (q) => q.eq("orgId", args.orgId))
      .order("desc")
      .take(MAX_ORDERS_SCANNED);

    type Summary = {
      active: { _id: Id<"work_orders">; number?: number; status: string; estimatedDeliveryDate?: number } | null;
      lastVisit: number | null;
      balance: number;
    };
    const byVehicle = new Map<string, Summary>();
    for (const order of orders) {
      if (!order.vehicleId || order.kind === "cotizacion" || order.status === "Cancelada") continue;
      const entry = byVehicle.get(order.vehicleId) ?? { active: null, lastVisit: null, balance: 0 };
      // Las órdenes llegan de la más reciente a la más antigua: la primera activa es la vigente
      if (!entry.active && ACTIVE_STATUSES.has(order.status)) {
        entry.active = { _id: order._id, number: order.number, status: order.status, estimatedDeliveryDate: order.estimatedDeliveryDate };
      }
      const at = order.statusChangedAt ?? order.updatedAt ?? order._creationTime;
      if (entry.lastVisit === null || at > entry.lastVisit) entry.lastVisit = at;
      const total = money.withTax(money.sum((order.items ?? []).map((i) => i.total)), docTaxRate(order, settings)).total;
      const paid = money.sum((order.payments ?? []).map((p) => p.amount));
      if (total > paid) entry.balance = money.add(entry.balance, money.sub(total, paid));
      byVehicle.set(order.vehicleId, entry);
    }

    const all = vehicles.map((vehicle) => {
      const summary = byVehicle.get(vehicle._id);
      const lastVisit = Math.max(summary?.lastVisit ?? 0, vehicle.legacyVisit ?? 0) || null;
      return { ...vehicle, active: summary?.active ?? null, lastVisit, balance: summary?.balance ?? 0 };
    });

    const matchesChip: Record<typeof chip.type, (row: (typeof all)[number]) => boolean> = {
      incompleto: (row) => !row.clientId || !row.plate,
      taller: (row) => row.active !== null,
      servicio: (row) => row.mileage !== undefined && row.nextMileage !== undefined && row.nextMileage - row.mileage <= 1000,
      saldo: (row) => row.balance > 0,
      inactivo: (row) => row.lastVisit !== null && row.lastVisit < args.inactiveBefore,
    };
    const counts = Object.fromEntries(
      Object.entries(matchesChip).map(([key, match]) => [key, all.filter(match).length]),
    ) as Record<typeof chip.type, number>;

    // Un solo pedido por cliente; todos solo cuando hace falta buscar por su nombre
    const clients = new Map<Id<"clients">, Promise<Doc<"clients"> | null>>();
    const clientOf = (id: Id<"clients">) => {
      if (!clients.has(id)) clients.set(id, ctx.db.get(id));
      return clients.get(id)!;
    };
    const named = async (row: (typeof all)[number]) => {
      const client = row.clientId ? await clientOf(row.clientId) : null;
      return { ...row, clientName: client?.name ?? (row.clientId ? "Cliente desconocido" : "Propietario pendiente"), clientPhone: client?.phone };
    };

    let found = all.filter((row) => args.chips.every((key) => matchesChip[key](row)));
    if (args.search.trim()) {
      const matches = searchMatcher(args.search);
      const withNames = await Promise.all(found.map(named));
      found = found.filter((_, i) => {
        const row = withNames[i];
        return matches(row.make, row.model, row.version, row.plate, row.clientName, row.pendingOwner, row.color, row.vin, row.year);
      });
    }

    const size = Math.min(Math.max(1, Math.floor(args.size)), 200);
    const page = Math.min(Math.max(1, Math.floor(args.page)), Math.max(1, Math.ceil(found.length / size)));

    // ¿Falta anotar en cada vehículo su última visita del sistema anterior?
    const summary = await ctx.db.query("legacy_summaries").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).first();
    const needsLegacy =
      !summary?.vehiclesDated &&
      (await ctx.db.query("legacy_orders").withIndex("by_org_date", (q) => q.eq("orgId", args.orgId)).first()) !== null;

    return {
      rows: await Promise.all(found.slice((page - 1) * size, page * size).map(named)),
      total: found.length,
      page,
      counts,
      capped: vehicles.length === MAX_VEHICLES || orders.length === MAX_ORDERS_SCANNED,
      needsLegacy,
    };
  },
});

/** El vehículo del panel abierto. `null` si se acaba de eliminar. */
export const getById = query({
  args: { id: v.id("vehicles") },
  handler: async (ctx, args) => {
    if (!(await ctx.db.get(args.id))) return null;
    const { doc: vehicle } = await requireDocAccess(ctx, "vehicles", args.id);
    const client = vehicle.clientId ? await ctx.db.get(vehicle.clientId) : null;
    return {
      ...vehicle,
      clientName: client?.name ?? (vehicle.clientId ? "Cliente desconocido" : "Propietario pendiente"),
      clientPhone: client?.phone,
    };
  },
});

/** Un número que se puede dejar vacío: `null` borra lo guardado; ausente lo conserva. */
const erasableNumber = v.optional(v.union(v.number(), v.null()));
const erasableText = v.optional(v.union(v.string(), v.null()));

const vehicleChanges = {
  id: v.id("vehicles"),
  clientId: v.optional(v.id("clients")),
  plate: v.string(),
  make: v.string(),
  model: v.string(),
  version: v.optional(v.string()),
  notes: v.optional(v.string()),
  pin: v.optional(v.string()),
  year: erasableNumber,
  color: erasableText,
  vin: erasableText,
  serialNumber: erasableText,
  engineSize: erasableText,
  tireSize: erasableText,
  mileage: erasableNumber,
  nextMileage: erasableNumber,
};

export async function patchVehicle(ctx: MutationCtx, vehicle: Doc<"vehicles">, args: ObjectType<typeof vehicleChanges>) {
  if (args.clientId) await assertClientInOrg(ctx, vehicle.orgId, args.clientId);
  else if (vehicle.clientId) throw new ConvexError("El propietario es obligatorio.");
  const { id, year, color, vin, serialNumber, engineSize, tireSize, mileage, nextMileage, ...data } = args;
  const erasable = Object.fromEntries(
    Object.entries({ year, color, vin, serialNumber, engineSize, tireSize, mileage, nextMileage })
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, value === null || value === "" ? undefined : value]),
  );
  // Al asignar propietario deja de estar pendiente. Quien no tenía placa puede seguir sin ella
  const clean = cleanVehicle(data, !vehicle.plate);
  // Una placa que ya estaba repetida no impide editar lo demás
  if (plateKey(clean.plate) !== plateKey(vehicle.plate)) await assertPlateFree(ctx, vehicle.orgId, clean.plate, id);
  await ctx.db.patch(id, { ...clean, ...erasable, ...(args.clientId ? { pendingOwner: undefined } : {}) });
  if (clean.plate !== vehicle.plate || args.clientId !== vehicle.clientId) {
    for (const ownerId of new Set([vehicle.clientId, args.clientId])) if (ownerId) await indexPerson(ctx, ownerId);
  }
}

export const update = mutation({
  args: vehicleChanges,
  handler: async (ctx, args) => {
    const { doc } = await requireDocAccess(ctx, "vehicles", args.id);
    return patchVehicle(ctx, doc, args);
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

    const enriched = await Promise.all(
      orders.map(async (order) => {
        let workerName: string | null = null;
        if (order.assignedWorkerId) {
          const w = await ctx.db.get(order.assignedWorkerId);
          if (w) workerName = w.name;
        }

        // Total con IVA, igual que en la orden; así "pagada" compara montos del mismo tipo
        const itemsTotal = money.withTax(money.sum((order.items ?? []).map((i) => i.total)), docTaxRate(order, settings)).total;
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

const UNDO_WINDOW = 5 * 60 * 1000;

export const remove = mutation({
  args: { id: v.id("vehicles") },
  handler: async (ctx, args) => {
    const { doc: vehicle, access } = await requireDocAccess(ctx, "vehicles", args.id);
    // Excepción: un vehículo recién creado, para deshacerlo si la orden no llegó a guardarse
    if (!isManager(access) && Date.now() - vehicle._creationTime > UNDO_WINDOW) {
      throw new ConvexError("Solo el propietario o un administrador puede eliminar vehículos.");
    }
    // Con el índice basta mirar si existe una orden, sin recorrer la tabla
    const order = await ctx.db
      .query("work_orders")
      .withIndex("by_org_and_vehicle", (q) => q.eq("orgId", vehicle.orgId).eq("vehicleId", args.id))
      .first();

    const legacy = await ctx.db.query("legacy_orders").withIndex("by_vehicle", (q) => q.eq("vehicleId", args.id)).first();
    if (order || legacy) {
      throw new ConvexError("No se puede eliminar: tiene órdenes de trabajo asociadas. Puedes editarlo en su lugar.");
    }

    await ctx.db.delete(args.id);
    if (vehicle.clientId) await indexPerson(ctx, vehicle.clientId);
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
    const owners = createOwnerIndex(people);
    const byPlate = new Map(vehicles.flatMap((vehicle) => (plateKey(vehicle.plate) ? [[plateKey(vehicle.plate), vehicle._id] as const] : [])));
    const ownerNames = new Map(people.map((person) => [person._id, person.name]));
    // Solo contra lo ya guardado: dos filas iguales del mismo archivo son dos vehículos
    const unplated = new Map(
      vehicles.filter((v) => !plateKey(v.plate)).map((v) => [unplatedKey(v, (v.clientId && ownerNames.get(v.clientId)) || v.pendingOwner), v._id]),
    );

    const result = { created: 0, updated: 0, skipped: 0, owners: 0, pendingOwner: 0, noPlate: 0 };
    // Dueños cuyas placas cambian: su índice se actualiza al final
    const touched = new Set<Id<"clients">>();

    for (const { ownerName, ownerDocument, ownerPhone, ...item } of args.items) {
      const key = plateKey(item.plate);
      const make = item.make.trim();
      const model = item.model.trim();
      const name = ownerName?.trim();
      const documentId = ownerDocument?.trim() || undefined;
      const { owner, ambiguous } = owners.find(name, documentId);
      const currentId = key ? byPlate.get(key) : unplated.get(unplatedKey({ ...item, make, model }, owner?.name ?? name));
      if ((currentId && !args.updateExisting) || (!currentId && (!make || !model))) {
        result.skipped++;
        continue;
      }
      // Sin propietario claro queda pendiente: nunca se asigna al azar
      const create = !owner && !ambiguous && Boolean(args.createOwners && name);

      let clientId = owner?._id;
      if (owner) {
        const roles = owner.roles?.length ? owner.roles : [owner.type ?? "Cliente"];
        if (!roles.includes("Cliente")) {
          await ctx.db.patch(owner._id, { roles: [...roles, "Cliente"] });
          touched.add(owner._id);
        }
      } else if (create) {
        clientId = await ctx.db.insert("clients", {
          orgId: args.orgId,
          roles: ["Cliente"],
          name: name!,
          documentId,
          phone: ownerPhone?.trim() || undefined,
        });
        await indexPerson(ctx, clientId);
        owners.add((await ctx.db.get(clientId))!);
        result.owners++;
      }

      // Una celda vacía no borra lo que ya estaba guardado
      const fields = Object.fromEntries(
        Object.entries({ ...item, plate: item.plate.trim().toUpperCase(), make, model }).filter(([, value]) => value !== undefined && value !== ""),
      ) as Partial<typeof item>;

      if (clientId) touched.add(clientId);
      if (currentId) {
        const previousOwner = (await ctx.db.get(currentId))?.clientId;
        if (previousOwner) touched.add(previousOwner);
        await ctx.db.patch(currentId, { ...fields, ...(fields.plate ? { plateKey: plateKey(fields.plate) } : {}), ...(clientId ? { clientId, pendingOwner: undefined } : {}) });
        result.updated++;
      } else {
        const pendingOwner = clientId ? undefined : name || (documentId ? `CI/RUC ${documentId}` : undefined);
        const id = await ctx.db.insert("vehicles", { ...fields, orgId: args.orgId, clientId, pendingOwner, plate: item.plate.trim().toUpperCase(), plateKey: plateKey(item.plate), make, model });
        if (key) byPlate.set(key, id);
        if (!clientId) result.pendingOwner++;
        if (!key) result.noPlate++;
        result.created++;
      }
    }

    for (const ownerId of touched) await indexPerson(ctx, ownerId);
    return result;
  },
});

/** Vehículos importados sin propietario: se le asigna al abrirle una orden. */
export const unassigned = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return await ctx.db
      .query("vehicles")
      .withIndex("by_org_client", (q) => q.eq("orgId", args.orgId).eq("clientId", undefined))
      .order("desc")
      .collect();
  },
});

/** Placa y propietario de cada vehículo, para encontrar a una persona por su placa. */
export const ownerPlates = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireOrgAccess(ctx, orgId);
    const vehicles = await ctx.db.query("vehicles").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(8000);
    return vehicles.flatMap((vehicle) => (vehicle.clientId && vehicle.plate ? [{ clientId: vehicle.clientId, plate: vehicle.plate }] : []));
  },
});
