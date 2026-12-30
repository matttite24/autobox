/**
 * Lo que el asistente puede crear y cambiar. Cada operación usa las mismas funciones que la app, parte del taller
 * de la conexión y queda registrada. Nada aquí mueve dinero; el stock solo cambia como lo haría la orden en la app.
 */
import { ConvexError, v } from "convex/values";
import { internalMutation, type MutationCtx } from "./_generated/server";
import type { Id, TableNames } from "./_generated/dataModel";
import { changeAppointmentStatus, saveAppointment } from "./appointments";
import { listSymptoms } from "./lib/symptoms";
import { assertValidPerson, insertPerson } from "./clients";
import * as money from "./lib/money";
import { normalizeSearch } from "./lib/searchText";
import { STATUS_NAMES } from "./lib/orderLog";
import { hasRole } from "./lib/roles";
import { connectionWorkshop, NO_WORKSHOP, settingsOf } from "./mcpAccess";
import { emitirFactura, prepararFactura } from "./countelseg/publico";
import type { Payload } from "./countelseg/calculo";
import { limiter } from "./mcpLog";
import { orderCode, peopleOf, totals, vehicleName } from "./mcpRead";
import { insertVehicle, patchVehicle } from "./vehicles";
import {
  assignOrder, changeOrderItems, changeStatus, convertQuote, insertOrder, insertQuote,
  setCheckedSymptoms, setInspection, setMileage, setSymptoms,
} from "./work_orders";

const who = { userId: v.id("users"), clientId: v.optional(v.string()) };
/** Una petición idéntica dentro de este plazo es un reintento. */
const RETRY_WINDOW = 10 * 60 * 1000;

type Ctx = MutationCtx;
type Result = Record<string, unknown> & { hecho: boolean };
type Session = { orgId: Id<"organizations">; userId: Id<"users"> };

/**
 * Envuelve cada escritura: taller y rol, límite, registro y, en las altas (`once`), que un reintento no duplique.
 * Si no llega a hacer nada (`hecho: false`, p. ej. hay uno parecido) no se anota.
 */
async function write(
  ctx: Ctx,
  who: { userId: Id<"users">; clientId?: string },
  tool: string,
  args: object,
  once: boolean,
  run: (session: Session) => Promise<Result>,
  /** La persona pidió repetir a propósito algo recién hecho. */
  again?: boolean,
): Promise<Result> {
  const workshop = await connectionWorkshop(ctx, who.userId, who.clientId);
  if (!workshop) throw new ConvexError(NO_WORKSHOP);
  const clientId = who.clientId!;
  const { ok } = await limiter.limit(ctx, "mcpTool", { key: `${who.userId}:${clientId}` });
  if (!ok) throw new ConvexError("Demasiadas peticiones seguidas. Espera un minuto y vuelve a intentarlo.");

  const key = `${workshop.orgId}:${tool}:${JSON.stringify(args)}`;
  const previous = once
    ? await ctx.db.query("mcpRequests").withIndex("by_connection_and_key", (q) => q.eq("userId", who.userId).eq("clientId", clientId).eq("key", key)).unique()
    : null;
  if (previous && !again && Date.now() - previous.at < RETRY_WINDOW) {
    return { ...(JSON.parse(previous.result) as Result), aviso: "Ya estaba hecho: no se repitió." };
  }

  const result = await run({ orgId: workshop.orgId, userId: who.userId });
  if (!result.hecho) return result;
  const at = Date.now();
  if (once) {
    const stored = { userId: who.userId, clientId, key, result: JSON.stringify(result), at };
    if (previous) await ctx.db.replace(previous._id, stored);
    else await ctx.db.insert("mcpRequests", stored);
  }
  const ref = String(result.orden ?? result.nombre ?? result.placa ?? result.fecha ?? result.id ?? "").slice(0, 80);
  await ctx.db.insert("mcpLog", { orgId: workshop.orgId, userId: who.userId, tool, ref: ref || undefined, at });
  return result;
}

/** El documento del id, solo si es del taller conectado. */
async function own<T extends Exclude<TableNames, "users" | "organizations">>(ctx: Ctx, table: T, id: string, orgId: Id<"organizations">, label: string) {
  const normalized = ctx.db.normalizeId(table, id);
  const doc = normalized ? await ctx.db.get(normalized) : null;
  if (!doc || (doc as { orgId?: Id<"organizations"> }).orgId !== orgId) throw new ConvexError(`${label} no existe en este taller.`);
  return doc;
}

const OWNER = { membership: { role: "owner" as const } };
const text = (value: string | undefined) => value?.trim() || undefined;
const digits = (value: string | undefined) => value?.replace(/\D/g, "") || undefined;

export const createClient = internalMutation({
  args: {
    ...who,
    name: v.string(),
    documentId: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    address: v.optional(v.string()),
    company: v.optional(v.string()),
    notes: v.optional(v.string()),
    allowSimilar: v.optional(v.boolean()),
  },
  handler: async (ctx, { userId, clientId, allowSimilar, ...data }) =>
    write(ctx, { userId, clientId }, "crear_cliente", data, true, async ({ orgId }) => {
      if (!allowSimilar) {
        const name = normalizeSearch(data.name);
        const phone = digits(data.phone);
        const similar = (await peopleOf(ctx, orgId)).filter((p) => normalizeSearch(p.name) === name || (phone !== undefined && digits(p.phone) === phone));
        if (similar.length) {
          return {
            hecho: false,
            motivo: "Ya hay personas parecidas. Pregunta si es una de ellas; si es otra, repite con confirmar_duplicado.",
            parecidos: similar.slice(0, 5).map((p) => ({ id: p._id, nombre: p.name, telefono: p.phone })),
          };
        }
      }
      const id = await insertPerson(ctx, OWNER, { ...data, orgId, roles: ["Cliente"] });
      return { hecho: true, id, nombre: data.name.trim() };
    }),
});

export const createVehicle = internalMutation({
  args: {
    ...who,
    ownerId: v.string(),
    plate: v.string(),
    make: v.string(),
    model: v.string(),
    version: v.optional(v.string()),
    year: v.optional(v.number()),
    color: v.optional(v.string()),
    mileage: v.optional(v.number()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, { userId, clientId, ownerId, ...data }) =>
    write(ctx, { userId, clientId }, "crear_vehiculo", { ownerId, ...data }, true, async ({ orgId }) => {
      const owner = await own(ctx, "clients", ownerId, orgId, "El cliente");
      const id = await insertVehicle(ctx, { ...data, orgId, clientId: owner._id });
      return { hecho: true, id, placa: data.plate.trim().toUpperCase(), propietario: owner.name };
    }),
});

export const updateRecord = internalMutation({
  args: {
    ...who,
    personId: v.optional(v.string()),
    vehicleId: v.optional(v.string()),
    name: v.optional(v.string()),
    documentId: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    address: v.optional(v.string()),
    company: v.optional(v.string()),
    notes: v.optional(v.string()),
    ownerId: v.optional(v.string()),
    plate: v.optional(v.string()),
    make: v.optional(v.string()),
    model: v.optional(v.string()),
    version: v.optional(v.string()),
    year: v.optional(v.number()),
    color: v.optional(v.string()),
    mileage: v.optional(v.number()),
  },
  handler: async (ctx, { userId, clientId, personId, vehicleId, ...changes }) =>
    write(ctx, { userId, clientId }, "actualizar_datos", {}, false, async ({ orgId }) => {
      if (!personId === !vehicleId) throw new ConvexError("Indica una persona o un vehículo, solo uno.");
      // Solo lo que viene con algo: el asistente completa o corrige, no borra
      const given = Object.fromEntries(
        Object.entries(changes)
          .map(([key, value]) => [key, typeof value === "string" ? text(value) : value] as const)
          .filter(([, value]) => value !== undefined),
      ) as typeof changes;
      const allowed = personId
        ? ["name", "documentId", "phone", "email", "address", "company", "notes"]
        : ["ownerId", "plate", "make", "model", "version", "year", "color", "mileage", "notes"];
      const keys = Object.keys(given);
      if (!keys.length) throw new ConvexError("No hay nada que cambiar.");
      if (keys.some((key) => !allowed.includes(key))) throw new ConvexError(`Esos datos no corresponden a ${personId ? "una persona" : "un vehículo"}.`);
      const before = (doc: object) => Object.fromEntries(keys.map((key) => [key, (doc as Record<string, unknown>)[key === "ownerId" ? "clientId" : key] ?? null]));

      if (personId) {
        const person = await own(ctx, "clients", personId, orgId, "La persona");
        const { name, documentId, phone, email, address, company, notes } = given;
        await assertValidPerson(ctx, orgId, { name, documentId, email }, person._id);
        await ctx.db.patch(person._id, Object.fromEntries(Object.entries({ name, documentId, phone, email, address, company, notes }).filter(([, x]) => x !== undefined)));
        return { hecho: true, id: person._id, nombre: name ?? person.name, antes: before(person), ahora: given };
      }

      const vehicle = await own(ctx, "vehicles", vehicleId!, orgId, "El vehículo");
      const { ownerId, plate, make, model, ...rest } = given;
      const owner = ownerId ? (await own(ctx, "clients", ownerId, orgId, "El cliente"))._id : vehicle.clientId;
      await patchVehicle(ctx, vehicle, {
        ...rest,
        id: vehicle._id,
        clientId: owner,
        plate: plate ?? vehicle.plate,
        make: make ?? vehicle.make,
        model: model ?? vehicle.model,
      });
      return { hecho: true, id: vehicle._id, placa: (plate ?? vehicle.plate).toUpperCase(), vehiculo: vehicleName(vehicle), antes: before(vehicle), ahora: given };
    }),
});

export const createAppointment = internalMutation({
  args: {
    ...who,
    date: v.string(),
    time: v.optional(v.string()),
    personId: v.optional(v.string()),
    vehicleId: v.optional(v.string()),
    name: v.optional(v.string()),
    phone: v.optional(v.string()),
    reason: v.string(),
  },
  handler: async (ctx, { userId, clientId, ...data }) =>
    write(ctx, { userId, clientId }, "agendar_cita", data, true, async (session) => {
      const vehicle = data.vehicleId ? await own(ctx, "vehicles", data.vehicleId, session.orgId, "El vehículo") : null;
      const ownerId = data.personId ?? vehicle?.clientId;
      const person = ownerId ? await own(ctx, "clients", ownerId, session.orgId, "El cliente") : null;
      const clientName = text(data.name) ?? person?.name;
      if (!clientName) throw new ConvexError("Indica el cliente o el nombre de quien viene.");
      const id = await saveAppointment(ctx, session.orgId, session.userId, {
        date: data.date,
        time: data.time,
        clientId: person?._id,
        vehicleId: vehicle?._id,
        clientName,
        phone: data.phone,
        reason: data.reason,
      });
      return { hecho: true, id, fecha: data.date, hora: data.time, cliente: clientName };
    }),
});

const OPEN = new Set(["Pendiente", "En Progreso", "Listo"]);
const reasons = (list: string[]) => list.map((r) => r.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean).join("\n");

/** El vehículo y el cliente de una orden: sin cliente indicado, su propietario. */
async function orderParties(ctx: Ctx, orgId: Id<"organizations">, vehicleId: string | undefined, personId: string | undefined) {
  const vehicle = vehicleId ? await own(ctx, "vehicles", vehicleId, orgId, "El vehículo") : null;
  const ownerId = personId ?? vehicle?.clientId;
  if (!ownerId) throw new ConvexError("El vehículo no tiene propietario: indica el cliente.");
  return { vehicle, person: await own(ctx, "clients", ownerId, orgId, "El cliente") };
}

export const createOrder = internalMutation({
  args: {
    ...who,
    vehicleId: v.string(),
    personId: v.optional(v.string()),
    reasons: v.array(v.string()),
    inspection: v.optional(v.string()),
    mileage: v.optional(v.number()),
    technicianId: v.optional(v.string()),
    delivery: v.optional(v.number()),
    allowOpen: v.optional(v.boolean()),
  },
  handler: async (ctx, { userId, clientId, allowOpen, ...data }) =>
    write(ctx, { userId, clientId }, "crear_orden", data, true, async (session) => {
      const { orgId } = session;
      const { vehicle, person } = await orderParties(ctx, orgId, data.vehicleId, data.personId);
      const symptoms = reasons(data.reasons);
      if (!symptoms) throw new ConvexError("Indica al menos un motivo de ingreso.");
      if (!allowOpen) {
        const open = (await ctx.db.query("work_orders").withIndex("by_org_and_vehicle", (q) => q.eq("orgId", orgId).eq("vehicleId", vehicle!._id)).order("desc").take(50)).filter(
          (o) => o.kind !== "cotizacion" && OPEN.has(o.status),
        );
        if (open.length) {
          return {
            hecho: false,
            motivo: "Ese vehículo ya tiene una orden abierta. Pregunta si quiere otra; si es así, repite con confirmar_duplicado.",
            abiertas: open.map((o) => ({ id: o._id, orden: orderCode(o), motivos: o.symptoms })),
          };
        }
      }
      const technician = data.technicianId ? await own(ctx, "clients", data.technicianId, orgId, "El técnico") : null;
      if (technician && !hasRole(technician, "Trabajador")) throw new ConvexError(`${technician.name} no es un trabajador del taller.`);
      const id = await insertOrder(
        ctx,
        {
          orgId,
          clientId: person._id,
          vehicleId: vehicle!._id,
          symptoms,
          inspection: data.inspection?.trim() ?? "",
          mileage: data.mileage,
          assignedWorkerId: technician?._id,
          estimatedDeliveryDate: data.delivery,
        },
        session.userId,
      );
      const order = (await ctx.db.get(id))!;
      return { hecho: true, id, orden: orderCode(order), estado: "Recepción", cliente: person.name, placa: vehicle!.plate || undefined };
    }),
});

export const createQuote = internalMutation({
  args: {
    ...who,
    personId: v.optional(v.string()),
    vehicleId: v.optional(v.string()),
    reasons: v.array(v.string()),
    mileage: v.optional(v.number()),
  },
  handler: async (ctx, { userId, clientId, ...data }) =>
    write(ctx, { userId, clientId }, "crear_cotizacion", data, true, async (session) => {
      const { vehicle, person } = await orderParties(ctx, session.orgId, data.vehicleId, data.personId);
      const id = await insertQuote(
        ctx,
        { orgId: session.orgId, clientId: person._id, vehicleId: vehicle?._id, symptoms: reasons(data.reasons), mileage: data.mileage },
        session.userId,
      );
      const quote = (await ctx.db.get(id))!;
      return { hecho: true, id, orden: orderCode(quote), cliente: person.name, nota: "Sin trabajos ni precios todavía: se añaden con agregar_a_orden." };
    }),
});

/** La orden o cotización del taller, por id o por número (ORD-0012, COT-0003). */
async function findOrder(ctx: Ctx, orgId: Id<"organizations">, ref: string) {
  const number = /^(?:ORD|COT)?[\s-]*0*(\d{1,7})$/i.exec(ref.trim())?.[1];
  if (!number) return own(ctx, "work_orders", ref, orgId, "La orden");
  const order = await ctx.db.query("work_orders").withIndex("by_org_number", (q) => q.eq("orgId", orgId).eq("number", Number(number))).first();
  if (!order) throw new ConvexError(`La orden ${ref} no existe en este taller.`);
  return order;
}

/** Cómo quedó la orden, para contarlo. */
async function orderAfter(ctx: Ctx, orgId: Id<"organizations">, id: Id<"work_orders">) {
  const order = (await ctx.db.get(id))!;
  const settings = await ctx.db.query("organization_settings").withIndex("by_org", (q) => q.eq("orgId", orgId)).first();
  return { id, orden: orderCode(order), estado: STATUS_NAMES[order.status], ...totals(order, { orgId, name: "", settings }) };
}

/** Estados en los que los repuestos de la orden ya salieron del almacén. */
const TAKES_STOCK = new Set(["En Progreso", "Listo", "Entregado", "Completada"]);

export const addItems = internalMutation({
  args: {
    ...who,
    order: v.string(),
    items: v.array(
      v.object({
        productId: v.optional(v.string()),
        serviceId: v.optional(v.string()),
        description: v.optional(v.string()),
        quantity: v.number(),
        price: v.optional(v.number()),
      }),
    ),
    again: v.optional(v.boolean()),
  },
  handler: async (ctx, { userId, clientId, again, ...data }) =>
    write(ctx, { userId, clientId }, "agregar_a_orden", data, true, async (session) => {
      const { orgId } = session;
      const found = await findOrder(ctx, orgId, data.order);
      if (!data.items.length || data.items.length > 30) throw new ConvexError("Indica de 1 a 30 líneas.");
      const added: string[] = [];
      // Todo o nada: si una línea falla (p. ej. sin stock), la transacción no guarda ninguna
      for (const item of data.items) {
        if ([item.productId, item.serviceId, item.description?.trim()].filter(Boolean).length === 0) throw new ConvexError("Cada línea necesita un producto, un servicio o una descripción.");
        if (item.productId && item.serviceId) throw new ConvexError("Una línea es un producto o un servicio, no ambos.");
        const product = item.productId ? await own(ctx, "inventory", item.productId, orgId, "El producto") : null;
        const service = item.serviceId ? await own(ctx, "services", item.serviceId, orgId, "El servicio") : null;
        const unitPrice = item.price ?? product?.salePrice ?? service?.salePrice;
        if (unitPrice === undefined) throw new ConvexError(`Falta el precio sin IVA de «${item.description}».`);
        const description = text(item.description) ?? (product ? (text(product.description) ?? product.name) : service!.name);
        await changeOrderItems(
          ctx,
          (await ctx.db.get(found._id))!,
          {
            id: found._id,
            change: {
              op: "add",
              merge: Boolean(product || service),
              item: {
                id: crypto.randomUUID(),
                type: product ? "part" : service ? "service" : "labor",
                description,
                quantity: item.quantity,
                unitPrice,
                inventoryId: product?._id,
              },
            },
          },
          session.userId,
        );
        added.push(`${item.quantity} × ${description}`);
      }
      const after = await orderAfter(ctx, orgId, found._id);
      return { hecho: true, ...after, agregado: added, descontoStock: TAKES_STOCK.has(found.status) && data.items.some((i) => i.productId) };
    }, again),
});

export const assign = internalMutation({
  args: { ...who, order: v.string(), technicianId: v.optional(v.string()), delivery: v.optional(v.number()) },
  handler: async (ctx, { userId, clientId, ...data }) =>
    write(ctx, { userId, clientId }, "asignar_orden", {}, false, async (session) => {
      const order = await findOrder(ctx, session.orgId, data.order);
      const technician = data.technicianId ? await own(ctx, "clients", data.technicianId, session.orgId, "El técnico") : null;
      if (technician && !hasRole(technician, "Trabajador")) throw new ConvexError(`${technician.name} no es un trabajador del taller.`);
      if (!technician && data.delivery === undefined) throw new ConvexError("Indica el técnico o la fecha de entrega.");
      await assignOrder(ctx, order, { id: order._id, assignedWorkerId: technician?._id, estimatedDeliveryDate: data.delivery }, session.userId);
      return { hecho: true, id: order._id, orden: orderCode(order), tecnico: technician?.name, entrega: data.delivery === undefined ? undefined : new Date(data.delivery).toISOString().slice(0, 10) };
    }),
});

export const setStatus = internalMutation({
  args: {
    ...who,
    order: v.string(),
    status: v.union(v.literal("Pendiente"), v.literal("En Progreso"), v.literal("Listo"), v.literal("Entregado"), v.literal("Completada")),
  },
  handler: async (ctx, { userId, clientId, ...data }) =>
    write(ctx, { userId, clientId }, "cambiar_estado_orden", {}, false, async (session) => {
      const order = await findOrder(ctx, session.orgId, data.order);
      if (order.status === data.status) return { hecho: false, motivo: `La orden ya está en ${STATUS_NAMES[order.status]}.` };
      // Reabrir borra el crédito y cambia el cierre: se decide en la app
      if (order.status === "Completada") throw new ConvexError("La orden está completada: devuélvela al tablero desde la app.");
      await changeStatus(ctx, order, { id: order._id, status: data.status }, session.userId);
      const took = !TAKES_STOCK.has(order.status) && TAKES_STOCK.has(data.status);
      const returned = TAKES_STOCK.has(order.status) && !TAKES_STOCK.has(data.status);
      const parts = (order.items ?? []).some((i) => i.inventoryId);
      return {
        hecho: true,
        ...(await orderAfter(ctx, session.orgId, order._id)),
        antes: STATUS_NAMES[order.status],
        stock: parts && took ? "Se descontaron los repuestos." : parts && returned ? "Se devolvieron los repuestos al almacén." : undefined,
      };
    }),
});

export const editLine = internalMutation({
  args: {
    ...who,
    order: v.string(),
    lineId: v.string(),
    quantity: v.optional(v.number()),
    price: v.optional(v.number()),
    description: v.optional(v.string()),
    remove: v.optional(v.boolean()),
  },
  handler: async (ctx, { userId, clientId, ...data }) =>
    write(ctx, { userId, clientId }, "corregir_linea", {}, false, async (session) => {
      const order = await findOrder(ctx, session.orgId, data.order);
      const line = (order.items ?? []).find((i) => i.id === data.lineId);
      if (!line) return { hecho: false, motivo: "Esa línea no está en la orden. Vuelve a abrirla con ver_orden." };
      const description = text(data.description);
      const fields = {
        ...(data.quantity === undefined ? {} : { quantity: data.quantity }),
        ...(data.price === undefined ? {} : { unitPrice: data.price }),
        ...(description ? { description } : {}),
      };
      if (!data.remove && !Object.keys(fields).length) throw new ConvexError("Indica la cantidad, el precio o la descripción, o quitar.");
      await changeOrderItems(ctx, order, { id: order._id, change: data.remove ? { op: "remove", id: line.id } : { op: "update", id: line.id, ...fields } }, session.userId);
      return {
        hecho: true,
        ...(await orderAfter(ctx, session.orgId, order._id)),
        antes: { descripcion: line.description, cantidad: line.quantity, precioSinIva: line.unitPrice },
        ahora: data.remove ? "quitada" : fields,
      };
    }),
});

export const convert = internalMutation({
  args: { ...who, order: v.string() },
  handler: async (ctx, { userId, clientId, ...data }) =>
    write(ctx, { userId, clientId }, "convertir_cotizacion", {}, false, async (session) => {
      const quote = await findOrder(ctx, session.orgId, data.order);
      if (quote.status === "Cancelada") throw new ConvexError("La cotización está anulada.");
      await convertQuote(ctx, quote, session.userId);
      return { hecho: true, ...(await orderAfter(ctx, session.orgId, quote._id)), antes: orderCode(quote) };
    }),
});

export const editAppointment = internalMutation({
  args: {
    ...who,
    appointmentId: v.string(),
    date: v.optional(v.string()),
    time: v.optional(v.string()),
    reason: v.optional(v.string()),
    phone: v.optional(v.string()),
    status: v.optional(v.union(v.literal("pendiente"), v.literal("cancelada"))),
  },
  handler: async (ctx, { userId, clientId, ...data }) =>
    write(ctx, { userId, clientId }, "editar_cita", {}, false, async (session) => {
      const current = await own(ctx, "appointments", data.appointmentId, session.orgId, "La cita");
      const changes = data.date ?? data.time ?? data.reason ?? data.phone;
      if (changes === undefined && !data.status) throw new ConvexError("No hay nada que cambiar.");
      if (changes !== undefined) {
        // Un cliente o vehículo borrado deja de vincularse, como en la app
        const client = current.clientId ? await ctx.db.get(current.clientId) : null;
        const vehicle = current.vehicleId ? await ctx.db.get(current.vehicleId) : null;
        await saveAppointment(
          ctx,
          session.orgId,
          session.userId,
          {
            date: data.date ?? current.date,
            time: data.time ?? current.time,
            clientId: client?._id,
            vehicleId: vehicle?._id,
            clientName: current.clientName,
            phone: data.phone ?? current.phone,
            reason: data.reason ?? current.reason,
          },
          current._id,
        );
      }
      if (data.status) await changeAppointmentStatus(ctx, current, data.status);
      const after = (await ctx.db.get(current._id))!;
      return { hecho: true, id: after._id, fecha: after.date, hora: after.time, cliente: after.clientName, estado: after.status, motivo: after.reason };
    }),
});

export const annotate = internalMutation({
  args: {
    ...who,
    order: v.string(),
    newReasons: v.optional(v.array(v.string())),
    done: v.optional(v.array(v.number())),
    pending: v.optional(v.array(v.number())),
    inspection: v.optional(v.string()),
    mileage: v.optional(v.number()),
    nextMileage: v.optional(v.number()),
  },
  handler: async (ctx, { userId, clientId, ...data }) =>
    write(ctx, { userId, clientId }, "anotar_orden", {}, false, async (session) => {
      const found = await findOrder(ctx, session.orgId, data.order);
      if (found.status === "Cancelada") throw new ConvexError("La orden está anulada.");
      const fresh = async () => (await ctx.db.get(found._id))!;
      const changed: string[] = [];

      if (data.newReasons?.length) {
        const known = new Set(listSymptoms(found).map((s) => normalizeSearch(s.text)));
        const added = reasons(data.newReasons).split("\n").filter((r) => r && !known.has(normalizeSearch(r)));
        if (added.length) {
          // Al final de la lista: las marcas de los anteriores no se mueven
          await setSymptoms(ctx, found, [found.symptoms || found.issue, ...added].filter(Boolean).join("\n"), session.userId);
          changed.push(`Motivos agregados: ${added.join("; ")}`);
        }
      }

      if (data.done?.length || data.pending?.length) {
        const order = await fresh();
        const list = listSymptoms(order);
        const lineOf = (n: number) => {
          const symptom = list[n - 1];
          if (!symptom) throw new ConvexError(`No hay un motivo número ${n}.`);
          if (symptom.voided) throw new ConvexError(`El motivo ${n} está anulado.`);
          return symptom.index;
        };
        const marks = new Set(order.symptomsChecked ?? []);
        data.done?.forEach((n) => marks.add(lineOf(n)));
        data.pending?.forEach((n) => marks.delete(lineOf(n)));
        await setCheckedSymptoms(ctx, order, [...marks], session.userId);
        changed.push("Motivos marcados");
      }

      const note = text(data.inspection);
      if (note) {
        const order = await fresh();
        if (!(order.inspection ?? "").includes(note)) {
          await setInspection(ctx, order, [text(order.inspection), note].filter(Boolean).join("\n"), session.userId);
          changed.push("Inspección ampliada");
        }
      }

      if (data.mileage !== undefined || data.nextMileage !== undefined) {
        await setMileage(ctx, await fresh(), { mileage: data.mileage, nextMileage: data.nextMileage }, session.userId);
        changed.push("Kilometraje guardado");
      }

      if (!changed.length) return { hecho: false, motivo: "No había nada nuevo que anotar." };
      const order = await fresh();
      return {
        hecho: true,
        id: order._id,
        orden: orderCode(order),
        cambios: changed,
        listaMotivos: listSymptoms(order).map((s, n) => ({ n: n + 1, motivo: s.text, hecho: s.checked || undefined })),
      };
    }),
});

const REVIEW_TTL = 10 * 60 * 1000;
/** Desde el asistente, a consumidor final solo se factura poco y en efectivo. */
const FINAL_CONSUMER_MAX = 50;

async function assertInvoicingOn(ctx: Ctx, orgId: Id<"organizations">) {
  if (!(await settingsOf(ctx, orgId))?.invoicing) {
    throw new ConvexError("Facturar desde Claude está apagado. El propietario lo activa en Ajustes → Claude, en la app.");
  }
}

/** La orden (ORD-0012) o la venta (VTA-0003) que se quiere facturar. */
async function invoiceSource(ctx: Ctx, orgId: Id<"organizations">, ref: string) {
  const match = /^(ORD|OT|VTA)[\s-]*0*(\d{1,7})$/i.exec(ref.trim());
  if (!match) throw new ConvexError("Indica el número con su prefijo: ORD-0012 o VTA-0003.");
  const sale = match[1].toUpperCase() === "VTA";
  const number = Number(match[2]);
  const doc = sale
    ? await ctx.db.query("sales").withIndex("by_org_number", (q) => q.eq("orgId", orgId).eq("number", number)).first()
    : await ctx.db.query("work_orders").withIndex("by_org_number", (q) => q.eq("orgId", orgId).eq("number", number)).first();
  if (!doc) throw new ConvexError(`${ref} no existe en este taller.`);
  return { doc, sourceType: sale ? ("venta" as const) : ("orden" as const), sourceId: String(doc._id), code: `${sale ? "VTA" : "ORD"}-${String(number).padStart(4, "0")}` };
}

/** Prepara la factura y la resume. `huella` cambia si cambia cualquier dato que iría al SRI. */
async function draftInvoice(ctx: Ctx, args: { sourceType: "venta" | "orden"; sourceId: string; cuentaId: Id<"billing_config"> }, doc: Parameters<typeof prepararFactura>[2]) {
  const ready = await prepararFactura(ctx, args, doc);
  if (ready.vigente) return { existing: ready.vigente };
  const payload = ready.factura.payload as Payload;
  // A consumidor final no lleva correo ni dirección
  const cliente: Payload["cliente"] & { correo?: string; direccion?: string } = payload.cliente;
  const { items, pagos } = payload;
  // Sin identificación no se puede anular ni corregir: desde aquí, solo montos pequeños ya cobrados en efectivo
  if (cliente.tipo_identificacion === "07") {
    const paid = "payments" in doc ? (doc.payments ?? []) : [];
    const cash = paid.length > 0 && paid.every((p) => p.method === "Efectivo") && pagos.every((p) => p.plazo === 0);
    if (!cash || money.compare(ready.factura.total, FINAL_CONSUMER_MAX) > 0) {
      throw new ConvexError(
        `A consumidor final, desde Claude solo se factura en efectivo y hasta $${FINAL_CONSUMER_MAX}. Añade la cédula o RUC del cliente, o emítela desde la app.`,
      );
    }
  }
  const huella = JSON.stringify([ready.row._id, ready.row.ambiente, ready.factura.payload, ready.factura.total]);
  return { existing: null, row: ready.row, huella, cliente, items, pagos, total: ready.factura.total };
}

export const reviewInvoice = internalMutation({
  args: { ...who, document: v.string(), account: v.optional(v.string()) },
  handler: async (ctx, { userId, clientId, document, account }) =>
    write(ctx, { userId, clientId }, "revisar_factura", {}, false, async ({ orgId }) => {
      await assertInvoicingOn(ctx, orgId);
      const source = await invoiceSource(ctx, orgId, document);
      const accounts = (await ctx.db.query("billing_config").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect()).filter((c) => c.activa && c.token);
      if (!accounts.length) throw new ConvexError("No hay cuentas de facturación en Ajustes → Facturación.");
      const wanted = account ? normalizeSearch(account) : undefined;
      const chosen = wanted ? accounts.find((c) => normalizeSearch(c.nombre) === wanted || c.ruc === account?.trim()) : accounts.length === 1 ? accounts[0] : undefined;
      if (!chosen) {
        return { hecho: false, motivo: "Pregunta con qué cuenta facturar y repite con «cuenta».", cuentas: accounts.map((c) => ({ nombre: c.nombre, ruc: c.ruc, ambiente: c.ambiente })) };
      }
      const draft = await draftInvoice(ctx, { sourceType: source.sourceType, sourceId: source.sourceId, cuentaId: chosen._id }, source.doc);
      if (draft.existing) return { hecho: false, motivo: `${source.code} ya tiene una factura (${draft.existing.estado}).` };

      const code = crypto.randomUUID();
      const review = { userId, clientId: clientId!, key: `factura:${code}`, result: JSON.stringify({ orgId, document: source.code, cuentaId: chosen._id, huella: draft.huella }), at: Date.now() };
      await ctx.db.insert("mcpRequests", review);
      return {
        hecho: true,
        aviso: "Todavía NO se ha enviado nada. Muestra esto a la persona y envía solo si lo confirma. Una factura enviada no se puede borrar.",
        revision: code,
        documento: source.code,
        consumidorFinal: draft.cliente.tipo_identificacion === "07" ? "Esta factura no se puede anular ni corregir." : undefined,
        cuenta: `${chosen.nombre} · ${chosen.ruc}`,
        ambiente: chosen.ambiente,
        comprador: {
          nombre: draft.cliente.razon_social,
          identificacion: draft.cliente.identificacion,
          correo: draft.cliente.correo,
          direccion: draft.cliente.direccion,
        },
        lineas: draft.items.map((i) => ({ descripcion: i.nombre, cantidad: i.cantidad, precioSinIva: i.precio, descuentoPorciento: i.descuento || undefined })),
        pagos: draft.pagos.map((p) => ({ monto: p.total, aCredito: p.plazo > 0 ? `${p.plazo} días` : undefined })),
        totalConIva: draft.total,
      };
    }),
});

export const sendInvoice = internalMutation({
  args: { ...who, review: v.string() },
  handler: async (ctx, { userId, clientId, review }) =>
    write(ctx, { userId, clientId }, "enviar_factura", {}, false, async ({ orgId }) => {
      await assertInvoicingOn(ctx, orgId);
      const row = await ctx.db
        .query("mcpRequests")
        .withIndex("by_connection_and_key", (q) => q.eq("userId", userId).eq("clientId", clientId!).eq("key", `factura:${review.trim()}`))
        .unique();
      const saved = row ? (JSON.parse(row.result) as { orgId: string; document: string; cuentaId: Id<"billing_config">; huella: string }) : null;
      if (!row || !saved || saved.orgId !== orgId || Date.now() - row.at > REVIEW_TTL) {
        throw new ConvexError("La revisión no existe o caducó. Vuelve a usar revisar_factura.");
      }
      const source = await invoiceSource(ctx, orgId, saved.document);
      const args = { sourceType: source.sourceType, sourceId: source.sourceId, cuentaId: saved.cuentaId };
      const draft = await draftInvoice(ctx, args, source.doc);
      // Cada revisión sirve una sola vez
      await ctx.db.delete(row._id);
      if (draft.existing) return { hecho: false, motivo: `${source.code} ya tiene una factura (${draft.existing.estado}).` };
      if (draft.huella !== saved.huella) return { hecho: false, motivo: "Algo cambió desde la revisión. Vuelve a usar revisar_factura y confirma de nuevo." };
      const id = await emitirFactura(ctx, args, source.doc);
      return {
        hecho: true,
        id,
        orden: source.code,
        total: draft.total,
        ambiente: draft.row.ambiente,
        estado: "En cola: se está enviando. Consulta el resultado con ver_facturas en un momento.",
      };
    }),
});
