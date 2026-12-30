/**
 * Lo que el asistente puede crear y cambiar. Cada operación usa las mismas funciones que la app, parte del taller
 * de la conexión y queda registrada. El dinero solo se anota (cobros y gastos) si el propietario lo activa, y en dos pasos.
 */
import { ConvexError, v } from "convex/values";
import { internalMutation, type MutationCtx } from "./_generated/server";
import type { Id, TableNames } from "./_generated/dataModel";
import { changeAppointmentStatus, saveAppointment } from "./appointments";
import { insertCategory } from "./categories";
import { insertExpense } from "./expenses";
import { assertCashAvailable, assertCashCurrent } from "./lib/cash";
import { expenseCategory, expenseDocument } from "./schema";
import { insertProduct, patchProduct } from "./inventory";
import { changePurchaseDetails, changePurchaseItems, insertPurchase, receivePurchase } from "./purchases";
import { productFinder } from "./lib/purchaseProducts";
import { purchaseTotals } from "./lib/purchaseTax";
import { docTaxRate, docZeroTaxRate } from "./lib/taxes";
import { adjustStock } from "./inventory_adjustments";
import { insertService, patchService } from "./services";
import { listSymptoms } from "./lib/symptoms";
import { assertValidPerson, insertPerson } from "./clients";
import * as money from "./lib/money";
import { isLiveTransaction } from "./lib/transactions";
import { normalizeSearch } from "./lib/searchText";
import { STATUS_NAMES } from "./lib/orderLog";
import { effectiveRoles, hasRole } from "./lib/roles";
import { connectionWorkshop, NO_WORKSHOP, settingsOf } from "./mcpAccess";
import { emitirFactura, prepararFactura } from "./countelseg/publico";
import type { Payload } from "./countelseg/calculo";
import { limiter } from "./mcpLog";
import { orderCode, peopleOf, totals, vehicleName } from "./mcpRead";
import { insertVehicle, patchVehicle } from "./vehicles";
import {
  addOrderPayment, assignOrder, changeOrderItems, changeStatus, convertQuote, insertOrder, insertQuote,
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

const defined = <T extends object>(data: T) =>
  Object.fromEntries(Object.entries(data).filter(([, value]) => (typeof value === "string" ? value.trim() !== "" : value !== undefined))) as Partial<T>;

const beforeAfter = (doc: object, changes: object) => ({
  antes: Object.fromEntries(Object.keys(changes).map((key) => [key, (doc as Record<string, unknown>)[key] ?? null])),
  ahora: changes,
});

/** La categoría por nombre. Si no existe, se crea solo cuando la persona lo pidió. */
async function categoryByName(ctx: Ctx, orgId: Id<"organizations">, name: string, createIt: boolean) {
  const all = await ctx.db.query("categories").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(500);
  const found = all.find((c) => normalizeSearch(c.name) === normalizeSearch(name));
  if (found) return { id: found._id };
  if (createIt) return { id: await insertCategory(ctx, { orgId, name }) };
  return {
    missing: {
      hecho: false,
      motivo: `No existe la categoría «${name}». Pregunta si es una de estas; si quiere una nueva, repite con crear_categoria.`,
      categorias: all.map((c) => c.name).sort((a, b) => a.localeCompare(b, "es")),
    },
  };
}

const productFields = {
  name: v.optional(v.string()),
  brand: v.optional(v.string()),
  unit: v.optional(v.string()),
  sku: v.optional(v.string()),
  code: v.optional(v.string()),
  partNumber: v.optional(v.string()),
  description: v.optional(v.string()),
  location: v.optional(v.string()),
  minQuantity: v.optional(v.number()),
  costPrice: v.optional(v.number()),
  salePrice: v.optional(v.number()),
};

export const createProduct = internalMutation({
  args: {
    ...who,
    ...productFields,
    name: v.string(),
    salePrice: v.number(),
    category: v.string(),
    quantity: v.optional(v.number()),
    newCategory: v.optional(v.boolean()),
    allowSimilar: v.optional(v.boolean()),
  },
  handler: async (ctx, { userId, clientId, category, quantity, newCategory, allowSimilar, name, salePrice, ...data }) =>
    write(ctx, { userId, clientId }, "crear_producto", { name, salePrice, category, quantity, ...data }, true, async ({ orgId }) => {
      if (!allowSimilar) {
        const wanted = normalizeSearch(name);
        const similar = (await ctx.db.query("inventory").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(5000)).filter((i) => normalizeSearch(i.name) === wanted);
        if (similar.length) {
          return {
            hecho: false,
            motivo: "Ya hay un producto con ese nombre. Pregunta si es ese; si es otro, repite con confirmar_duplicado.",
            parecidos: similar.slice(0, 5).map((i) => ({ id: i._id, producto: i.name, marca: i.brand, existencias: i.quantity })),
          };
        }
      }
      const found = await categoryByName(ctx, orgId, category, newCategory === true);
      if (found.missing) return found.missing;
      const id = await insertProduct(ctx, { ...defined(data), orgId, name: name.trim(), salePrice, categoryId: found.id, quantity: quantity ?? 0, status: "Activo" });
      return { hecho: true, id, nombre: name.trim(), existencias: quantity ?? 0 };
    }),
});

export const editProduct = internalMutation({
  args: { ...who, ...productFields, productId: v.string(), category: v.optional(v.string()), newCategory: v.optional(v.boolean()), status: v.optional(v.union(v.literal("Activo"), v.literal("Inactivo"))) },
  handler: async (ctx, { userId, clientId, productId, category, newCategory, ...data }) =>
    write(ctx, { userId, clientId }, "editar_producto", {}, false, async ({ orgId }) => {
      const product = await own(ctx, "inventory", productId, orgId, "El producto");
      const changes = defined(data);
      const found = category?.trim() ? await categoryByName(ctx, orgId, category, newCategory === true) : undefined;
      if (found?.missing) return found.missing;
      if (!Object.keys(changes).length && !found) throw new ConvexError("No hay nada que cambiar.");
      await patchProduct(ctx, product, { ...changes, id: product._id, ...(found ? { categoryId: found.id } : {}) });
      return { hecho: true, id: product._id, nombre: changes.name ?? product.name, ...beforeAfter(product, changes), categoria: category };
    }),
});

export const adjust = internalMutation({
  args: {
    ...who,
    reason: v.string(),
    note: v.optional(v.string()),
    items: v.array(v.object({ productId: v.string(), quantity: v.number(), current: v.number() })),
  },
  handler: async (ctx, { userId, clientId, ...data }) =>
    write(ctx, { userId, clientId }, "ajustar_stock", {}, false, async (session) => {
      if (!data.items.length || data.items.length > 50) throw new ConvexError("Indica de 1 a 50 productos.");
      const items = [];
      for (const item of data.items) {
        const product = await own(ctx, "inventory", item.productId, session.orgId, "El producto");
        items.push({ product, newQuantity: item.quantity, expectedQuantity: item.current });
      }
      if (items.every((i) => i.product.quantity === i.newQuantity)) return { hecho: false, motivo: "Las existencias ya son esas: no hay nada que ajustar." };
      const { adjustmentId, number } = await adjustStock(
        ctx,
        {
          orgId: session.orgId,
          reason: data.reason,
          note: [text(data.note), "Hecho con Claude"].filter(Boolean).join(" · "),
          items: items.map((i) => ({ inventoryId: i.product._id, newQuantity: i.newQuantity, expectedQuantity: i.expectedQuantity })),
        },
        session.userId,
      );
      return {
        hecho: true,
        id: adjustmentId,
        orden: `AJ-${String(number).padStart(4, "0")}`,
        cambios: items.map((i) => ({ producto: i.product.name, antes: i.product.quantity, ahora: i.newQuantity })),
      };
    }),
});

const serviceFields = {
  name: v.optional(v.string()),
  description: v.optional(v.string()),
  salePrice: v.optional(v.number()),
  costPrice: v.optional(v.number()),
  billingType: v.optional(v.union(v.literal("unit"), v.literal("hour"))),
};

export const createService = internalMutation({
  args: { ...who, ...serviceFields, name: v.string(), salePrice: v.number() },
  handler: async (ctx, { userId, clientId, ...data }) =>
    write(ctx, { userId, clientId }, "crear_servicio", data, true, async ({ orgId }) => {
      const id = await insertService(ctx, {
        orgId,
        name: data.name,
        description: data.description,
        salePrice: data.salePrice,
        costPrice: data.costPrice ?? 0,
        billingType: data.billingType ?? "unit",
        status: "Activo",
      });
      return { hecho: true, id, nombre: data.name.trim() };
    }),
});

export const editService = internalMutation({
  args: { ...who, ...serviceFields, serviceId: v.string(), status: v.optional(v.union(v.literal("Activo"), v.literal("Inactivo"))) },
  handler: async (ctx, { userId, clientId, serviceId, ...data }) =>
    write(ctx, { userId, clientId }, "editar_servicio", {}, false, async ({ orgId }) => {
      const service = await own(ctx, "services", serviceId, orgId, "El servicio");
      const changes = defined(data);
      if (!Object.keys(changes).length) throw new ConvexError("No hay nada que cambiar.");
      await patchService(ctx, service, { ...changes, id: service._id });
      return { hecho: true, id: service._id, nombre: changes.name ?? service.name, ...beforeAfter(service, changes) };
    }),
});

export const createSupplier = internalMutation({
  args: { ...who, name: v.string(), documentId: v.optional(v.string()), phone: v.optional(v.string()), email: v.optional(v.string()), address: v.optional(v.string()) },
  handler: async (ctx, { userId, clientId, ...data }) =>
    write(ctx, { userId, clientId }, "crear_proveedor", data, false, async ({ orgId }) => {
      const people = await peopleOf(ctx, orgId);
      const ruc = digits(data.documentId);
      const known = (ruc ? people.find((p) => digits(p.documentId) === ruc) : undefined) ?? people.find((p) => normalizeSearch(p.name) === normalizeSearch(data.name));
      // Quien ya está registrado solo gana el rol de proveedor: no se duplica ni se le cambian datos
      if (known) {
        const roles = effectiveRoles(known);
        if (!roles.includes("Proveedor")) await ctx.db.patch(known._id, { roles: [...roles, "Proveedor"] });
        return { hecho: true, id: known._id, nombre: known.name, aviso: roles.includes("Proveedor") ? "Ya estaba registrado como proveedor." : "Ya existía: quedó marcado también como proveedor." };
      }
      const id = await insertPerson(ctx, OWNER, { ...data, orgId, roles: ["Proveedor"] });
      return { hecho: true, id, nombre: data.name.trim() };
    }),
});

const purchaseLine = v.object({
  productId: v.optional(v.string()),
  code: v.optional(v.string()),
  description: v.optional(v.string()),
  quantity: v.number(),
  unitCost: v.number(),
  zeroVat: v.optional(v.boolean()),
});
type PurchaseLine = { productId?: string; code?: string; description?: string; quantity: number; unitCost: number; zeroVat?: boolean };

async function purchaseItems(ctx: Ctx, orgId: Id<"organizations">, lines: PurchaseLine[]) {
  if (!lines.length || lines.length > 100) throw new ConvexError("Indica de 1 a 100 líneas.");
  return Promise.all(
    lines.map(async (line) => {
      const product = line.productId ? await own(ctx, "inventory", line.productId, orgId, "El producto") : null;
      const description = text(line.description) ?? product?.name;
      if (!description) throw new ConvexError("Cada línea necesita un producto o una descripción.");
      if (!(line.quantity > 0) || !(line.unitCost >= 0)) throw new ConvexError(`Revisa cantidad y costo de «${description}».`);
      return {
        id: crypto.randomUUID(),
        inventoryId: product?._id,
        code: text(line.code),
        description,
        quantity: line.quantity,
        unitCost: line.unitCost,
        total: money.mul(line.unitCost, line.quantity),
        vat: line.zeroVat ? ("cero" as const) : undefined,
      };
    }),
  );
}

/** Lo que se cuenta de una compra: totales y líneas con su id, para cargarla. */
async function purchaseAfter(ctx: Ctx, id: Id<"purchases">) {
  const purchase = (await ctx.db.get(id))!;
  const settings = await ctx.db.query("organization_settings").withIndex("by_org", (q) => q.eq("orgId", purchase.orgId)).first();
  const { subtotal, total } = purchaseTotals(purchase.items, docTaxRate(purchase, settings), docZeroTaxRate(purchase, settings));
  return {
    id,
    proveedor: purchase.supplierName,
    orden: purchase.number ?? "(sin número)",
    estado: purchase.status,
    sinIva: subtotal,
    total,
    lineas: purchase.items.map((i) => ({ linea_id: i.id, descripcion: i.description, cantidad: i.quantity, costoUnitario: i.unitCost, enCatalogo: Boolean(i.inventoryId) })),
  };
}

/** Compara con el total del papel antes de guardar: así se nota una línea mal leída. */
async function totalMismatch(ctx: Ctx, orgId: Id<"organizations">, items: { total: number; vat?: "cero" }[], expected: number | undefined) {
  if (expected === undefined) return null;
  const settings = await ctx.db.query("organization_settings").withIndex("by_org", (q) => q.eq("orgId", orgId)).first();
  const { total } = purchaseTotals(items, docTaxRate({}, settings), docZeroTaxRate({}, settings));
  if (Math.abs(money.sub(total, expected)) <= 0.02) return null;
  return { hecho: false, motivo: `Las líneas dan ${money.format(total)} con IVA y el documento dice ${money.format(expected)}. Revisa cantidades, costos (van sin IVA) y líneas con IVA 0.` };
}

export const createPurchase = internalMutation({
  args: {
    ...who,
    supplierId: v.string(),
    number: v.optional(v.string()),
    documentType: v.optional(v.union(v.literal("Factura"), v.literal("Nota de venta"), v.literal("Liquidación de compra"), v.literal("Otro"))),
    issueDate: v.number(),
    lines: v.array(purchaseLine),
    expectedTotal: v.optional(v.number()),
  },
  handler: async (ctx, { userId, clientId, ...data }) =>
    write(ctx, { userId, clientId }, "registrar_compra", data, true, async (session) => {
      const supplier = await own(ctx, "clients", data.supplierId, session.orgId, "El proveedor");
      if (!hasRole(supplier, "Proveedor")) throw new ConvexError(`${supplier.name} no está marcado como proveedor: usa crear_proveedor.`);
      const items = await purchaseItems(ctx, session.orgId, data.lines);
      const wrong = await totalMismatch(ctx, session.orgId, items, data.expectedTotal);
      if (wrong) return wrong;
      const id = await insertPurchase(
        ctx,
        { orgId: session.orgId, supplierId: supplier._id, supplierName: supplier.name, number: data.number, documentType: data.documentType, issueDate: data.issueDate, items },
        session.userId,
      );
      return { hecho: true, ...(await purchaseAfter(ctx, id)), aviso: "Borrador: aún no entra al almacén. Usa cargar_compra." };
    }),
});

export const editPurchase = internalMutation({
  args: {
    ...who,
    purchaseId: v.string(),
    number: v.optional(v.string()),
    issueDate: v.optional(v.number()),
    lines: v.optional(v.array(purchaseLine)),
    expectedTotal: v.optional(v.number()),
  },
  handler: async (ctx, { userId, clientId, ...data }) =>
    write(ctx, { userId, clientId }, "editar_compra", {}, false, async (session) => {
      const purchase = await own(ctx, "purchases", data.purchaseId, session.orgId, "La compra");
      if (purchase.status !== "Borrador") throw new ConvexError("Solo se corrige una compra que aún no se ha cargado; después se hace en la app.");
      if (data.number === undefined && data.issueDate === undefined && !data.lines) throw new ConvexError("No hay nada que cambiar.");
      const items = data.lines ? await purchaseItems(ctx, session.orgId, data.lines) : undefined;
      if (items) {
        const wrong = await totalMismatch(ctx, session.orgId, items, data.expectedTotal);
        if (wrong) return wrong;
        await changePurchaseItems(ctx, purchase, { id: purchase._id, items }, session.userId);
      }
      if (data.number !== undefined || data.issueDate !== undefined) {
        await changePurchaseDetails(
          ctx,
          (await ctx.db.get(purchase._id))!,
          { id: purchase._id, documentType: purchase.documentType ?? "Factura", number: data.number ?? purchase.number, issueDate: data.issueDate ?? purchase.issueDate },
          session.userId,
        );
      }
      return { hecho: true, ...(await purchaseAfter(ctx, purchase._id)) };
    }),
});

export const loadPurchase = internalMutation({
  args: {
    ...who,
    purchaseId: v.string(),
    newProducts: v.optional(v.array(v.object({ lineId: v.string(), name: v.string(), salePrice: v.number(), category: v.optional(v.string()), newCategory: v.optional(v.boolean()) }))),
    outside: v.optional(v.array(v.string())),
  },
  handler: async (ctx, { userId, clientId, ...data }) =>
    write(ctx, { userId, clientId }, "cargar_compra", {}, false, async (session) => {
      const { orgId } = session;
      const purchase = await own(ctx, "purchases", data.purchaseId, orgId, "La compra");
      if (purchase.status === "Recibida") return { hecho: false, motivo: "Esa compra ya está cargada al almacén." };
      if (purchase.status !== "Borrador") throw new ConvexError("La compra está anulada.");

      // Cada línea sin producto se decide a propósito: nada queda fuera del stock sin que la persona lo diga
      const requested = data.newProducts ?? [];
      const decided = new Set([...requested.map((p) => p.lineId), ...(data.outside ?? [])]);
      const open = purchase.items.filter((i) => !i.inventoryId && !decided.has(i.id));
      if (open.length) {
        const { find } = await productFinder(ctx, orgId);
        return {
          hecho: false,
          motivo: "Faltan datos de algunas líneas. Para cada una: añádela en productos_nuevos (si el catálogo ya tiene una coincidencia se suma a ese producto) o en sin_inventario.",
          lineas: await Promise.all(
            open.map(async (i) => {
              const match = find(i.code, i.description);
              const product = match ? await ctx.db.get(match) : null;
              return { linea_id: i.id, descripcion: i.description, cantidad: i.quantity, costoUnitario: i.unitCost, coincideCon: product ? { producto: product.name, precioSinIva: product.salePrice } : undefined };
            }),
          ),
        };
      }

      const newProducts = [];
      for (const product of requested) {
        const found = product.category?.trim() ? await categoryByName(ctx, orgId, product.category, product.newCategory === true) : undefined;
        if (found?.missing) return found.missing;
        newProducts.push({ lineId: product.lineId, name: product.name, salePrice: product.salePrice, categoryId: found?.id });
      }
      await receivePurchase(ctx, purchase, { id: purchase._id, newProducts }, session.userId);
      const after = await purchaseAfter(ctx, purchase._id);
      return { hecho: true, ...after, pago: "Queda por pagar: el pago se registra en la app." };
    }),
});

// --- Dinero: cobros de órdenes y gastos. Se revisa primero y se registra solo con esa revisión ---

async function assertMoneyOn(ctx: Ctx, orgId: Id<"organizations">) {
  if (!(await settingsOf(ctx, orgId))?.money) {
    throw new ConvexError("Registrar dinero desde Claude está apagado. El propietario lo activa en Ajustes → Claude, en la app.");
  }
}

/** La caja abierta, para anotar efectivo. */
async function openCash(ctx: Ctx, orgId: Id<"organizations">) {
  const session = await ctx.db.query("cash_sessions").withIndex("by_org_and_status", (q) => q.eq("orgId", orgId).eq("status", "open")).first();
  if (!session) throw new ConvexError("La caja está cerrada: ábrela en la app para registrar efectivo.");
  await assertCashCurrent(ctx, session._id);
  return session;
}

/** Cuenta o red activa por nombre. Si hay una sola y no se dijo cuál, es esa. */
function pick<T extends { name: string; alias?: string; bankName?: string }>(rows: T[], wanted: string | undefined) {
  if (!wanted?.trim()) return rows.length === 1 ? rows[0] : undefined;
  const search = normalizeSearch(wanted);
  const found = rows.filter((r) => [r.name, r.alias, r.bankName].some((value) => value && normalizeSearch(value) === search));
  return found.length === 1 ? found[0] : undefined;
}

const activeBanks = async (ctx: Ctx, orgId: Id<"organizations">) =>
  (await ctx.db.query("banks").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect()).filter((b) => b.status === "Activo");

async function saveReview(ctx: Ctx, who: { userId: Id<"users">; clientId?: string }, kind: "cobro" | "gasto", data: object) {
  const code = crypto.randomUUID();
  await ctx.db.insert("mcpRequests", { userId: who.userId, clientId: who.clientId!, key: `${kind}:${code}`, result: JSON.stringify(data), at: Date.now() });
  return code;
}

/** La revisión guardada, si es de esta conexión y taller y no caducó. Sirve una sola vez. */
async function takeReview<T extends { orgId: string }>(ctx: Ctx, who: { userId: Id<"users">; clientId?: string }, kind: "cobro" | "gasto", code: string, orgId: Id<"organizations">) {
  const row = await ctx.db
    .query("mcpRequests")
    .withIndex("by_connection_and_key", (q) => q.eq("userId", who.userId).eq("clientId", who.clientId!).eq("key", `${kind}:${code.trim()}`))
    .unique();
  const saved = row ? (JSON.parse(row.result) as T) : null;
  if (!row || !saved || saved.orgId !== orgId || Date.now() - row.at > REVIEW_TTL) {
    throw new ConvexError(`La revisión no existe o caducó. Vuelve a usar revisar_${kind}.`);
  }
  await ctx.db.delete(row._id);
  return { ...saved, code: code.trim() };
}

const payMethod = v.union(v.literal("Efectivo"), v.literal("Tarjeta"), v.literal("Transferencia"));
type Collection = {
  orgId: Id<"organizations">;
  orderId: Id<"work_orders">;
  amount: number;
  method: "Efectivo" | "Tarjeta" | "Transferencia";
  bankId?: Id<"banks">;
  networkId?: Id<"payment_networks">;
  reference?: string;
  balance: number;
};

async function orderBalance(ctx: Ctx, orgId: Id<"organizations">, order: Parameters<typeof totals>[0]) {
  const settings = await ctx.db.query("organization_settings").withIndex("by_org", (q) => q.eq("orgId", orgId)).first();
  return totals(order, { orgId, name: "", settings });
}

export const reviewCollection = internalMutation({
  args: { ...who, order: v.string(), amount: v.optional(v.number()), method: payMethod, account: v.optional(v.string()), network: v.optional(v.string()), reference: v.optional(v.string()) },
  handler: async (ctx, { userId, clientId, ...data }) =>
    write(ctx, { userId, clientId }, "revisar_cobro", {}, false, async ({ orgId }) => {
      await assertMoneyOn(ctx, orgId);
      const order = await findOrder(ctx, orgId, data.order);
      const code = orderCode(order);
      if (order.kind === "cotizacion") throw new ConvexError(`${code} es una cotización: conviértela en orden antes de cobrar.`);
      if (order.status === "Cancelada") throw new ConvexError(`${code} está anulada: no admite cobros.`);
      const { total, saldo } = await orderBalance(ctx, orgId, order);
      if (money.compare(saldo, 0) <= 0) return { hecho: false, motivo: `${code} no tiene saldo pendiente.` };
      const amount = money.round(data.amount ?? saldo);
      if (!(amount > 0)) throw new ConvexError("El monto debe ser mayor a cero.");
      if (money.compare(amount, saldo) > 0) throw new ConvexError(`El cobro (${money.format(amount)}) supera el saldo de ${code} (${money.format(saldo)}).`);

      const review: Collection = { orgId, orderId: order._id, amount, method: data.method, balance: saldo };
      let destino = "Caja del día";
      if (data.method === "Efectivo") {
        await openCash(ctx, orgId);
      } else {
        review.reference = text(data.reference);
        if (!review.reference) return { hecho: false, motivo: "Pide el número de comprobante y repite." };
        if (data.method === "Transferencia") {
          const banks = await activeBanks(ctx, orgId);
          const bank = pick(banks, data.account);
          if (!bank) return { hecho: false, motivo: "Pregunta a qué cuenta llegó y repite con «cuenta».", cuentas: banks.map((b) => b.name) };
          review.bankId = bank._id;
          destino = bank.name;
        } else {
          const networks = (await ctx.db.query("payment_networks").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect()).filter((n) => n.status === "Activo");
          const network = pick(networks, data.network);
          if (!network) return { hecho: false, motivo: "Pregunta con qué red de tarjeta se cobró y repite con «red».", redes: networks.map((n) => n.name) };
          review.networkId = network._id;
          destino = `${network.name} (comisión ${network.commissionRate}%, neto ${money.format(money.sub(amount, money.percent(amount, network.commissionRate)))})`;
        }
      }
      const client = await ctx.db.get(order.clientId);
      return {
        hecho: true,
        aviso: "Todavía NO se ha registrado nada. Muestra esto a la persona y registra solo si lo confirma.",
        revision: await saveReview(ctx, { userId, clientId }, "cobro", review),
        orden: code,
        cliente: client?.name,
        estado: STATUS_NAMES[order.status],
        total,
        saldo,
        cobro: amount,
        saldoDespues: money.sub(saldo, amount),
        metodo: data.method,
        destino,
        comprobante: review.reference,
      };
    }),
});

export const collect = internalMutation({
  args: { ...who, review: v.string() },
  handler: async (ctx, { userId, clientId, review }) =>
    write(ctx, { userId, clientId }, "registrar_cobro", {}, false, async ({ orgId }) => {
      await assertMoneyOn(ctx, orgId);
      const saved = await takeReview<Collection>(ctx, { userId, clientId }, "cobro", review, orgId);
      const order = await own(ctx, "work_orders", saved.orderId, orgId, "La orden");
      const { saldo } = await orderBalance(ctx, orgId, order);
      if (money.compare(saldo, saved.balance) !== 0) return { hecho: false, motivo: "El saldo cambió desde la revisión. Vuelve a usar revisar_cobro." };
      if (saved.method === "Efectivo") await openCash(ctx, orgId);
      await addOrderPayment(
        ctx,
        order,
        { id: saved.code, amount: saved.amount, method: saved.method, bankId: saved.bankId, networkId: saved.networkId, reference: saved.reference, date: Date.now() },
        userId,
      );
      return { hecho: true, id: order._id, orden: orderCode(order), cobrado: saved.amount, saldo: money.sub(saldo, saved.amount) };
    }),
});

const expenseFields = {
  category: expenseCategory,
  documentType: expenseDocument,
  documentNumber: v.optional(v.string()),
  description: v.string(),
  amount: v.number(),
};

type Expense = {
  orgId: Id<"organizations">;
  category: "Vivienda" | "Alimentación" | "Transporte" | "Combustible" | "Otros";
  documentType: "Factura" | "Nota de venta" | "DNA";
  documentNumber?: string;
  description: string;
  amount: number;
  bankId?: Id<"banks">;
  reference?: string;
};

export const reviewExpense = internalMutation({
  args: { ...who, ...expenseFields, account: v.optional(v.string()), reference: v.optional(v.string()) },
  handler: async (ctx, { userId, clientId, account, reference, ...data }) =>
    write(ctx, { userId, clientId }, "revisar_gasto", {}, false, async ({ orgId }) => {
      await assertMoneyOn(ctx, orgId);
      const amount = money.round(data.amount);
      const description = data.description.trim();
      if (!(amount > 0)) throw new ConvexError("El monto debe ser mayor a cero.");
      if (!description) throw new ConvexError("Escribe el detalle del gasto.");
      const documentNumber = text(data.documentNumber);
      if (data.documentType !== "DNA" && !documentNumber) return { hecho: false, motivo: `Pide el número de la ${data.documentType.toLowerCase()} y repite.` };

      const review: Expense = { orgId, category: data.category, documentType: data.documentType, documentNumber, description, amount };
      let origen = "Caja del día";
      if (account?.trim()) {
        const banks = await activeBanks(ctx, orgId);
        const bank = pick(banks, account);
        if (!bank) return { hecho: false, motivo: "Esa cuenta no existe. Pregunta de cuál salió y repite con «cuenta».", cuentas: banks.map((b) => b.name) };
        review.bankId = bank._id;
        review.reference = text(reference);
        if (!review.reference) return { hecho: false, motivo: "Pide el número de comprobante del banco y repite." };
        origen = bank.name;
      } else {
        const session = await openCash(ctx, orgId);
        await assertCashAvailable(ctx, orgId, session._id, amount);
      }

      // Aviso si ya hay un gasto del mismo monto en las últimas 24 horas
      const recent = await ctx.db
        .query("finance_transactions")
        .withIndex("by_org_and_sourceModule_and_confirmedAt", (q) => q.eq("orgId", orgId).eq("sourceModule", "gastos").gte("confirmedAt", Date.now() - 24 * 3600 * 1000))
        .take(200);
      const similar = recent.filter((t) => t.status === "Confirmada" && isLiveTransaction(t) && money.compare(t.amount, amount) === 0);
      return {
        hecho: true,
        aviso: "Todavía NO se ha registrado nada. Muestra esto a la persona y registra solo si lo confirma.",
        posibleRepetido: similar.length ? similar.map((t) => t.description) : undefined,
        revision: await saveReview(ctx, { userId, clientId }, "gasto", review),
        monto: amount,
        detalle: description,
        categoria: data.category,
        documento: documentNumber ? `${data.documentType} ${documentNumber}` : "Sin documento (DNA)",
        saleDe: origen,
        comprobante: review.reference,
      };
    }),
});

export const addExpense = internalMutation({
  args: { ...who, review: v.string() },
  handler: async (ctx, { userId, clientId, review }) =>
    write(ctx, { userId, clientId }, "registrar_gasto", {}, false, async ({ orgId }) => {
      await assertMoneyOn(ctx, orgId);
      const saved = await takeReview<Expense>(ctx, { userId, clientId }, "gasto", review, orgId);
      if (!saved.bankId) await openCash(ctx, orgId);
      const id = await insertExpense(ctx, { ...saved, date: Date.now() }, userId);
      return { hecho: true, id, monto: saved.amount, detalle: saved.description, nombre: saved.description };
    }),
});
