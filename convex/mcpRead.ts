/**
 * Lo que el asistente puede consultar. Cada función parte del taller de la conexión y devuelve campos elegidos
 * uno a uno: lo que no se escribe aquí no sale (ni PIN de vehículos, ni datos de nómina).
 */
import { purchaseMovementLabel } from "./lib/stockMovement";
import { listSymptoms } from "./lib/symptoms";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalQuery, type QueryCtx } from "./_generated/server";
import { connectionWorkshop, NO_WORKSHOP } from "./mcpAccess";
import { cashBalance, sessionMovements } from "./lib/cash";
import { creditDay, isOverdue } from "./lib/credit";
import { ecuadorDayStart } from "./lib/dates";
import * as money from "./lib/money";
import { completionDate } from "./lib/revenue";
import { STATUS_NAMES } from "./lib/orderLog";
import { effectiveRoles } from "./lib/roles";
import { normalizeSearch, searchMatcher } from "./lib/searchText";
import { stockLevel } from "./lib/stockLevel";
import { docLabel } from "./lib/stockMovement";
import { docTaxRate, docZeroTaxRate } from "./lib/taxes";
import { purchaseTotals } from "./lib/purchaseTax";

export const who = { userId: v.id("users"), clientId: v.optional(v.string()) };
export const SCAN = 10000;
const ORDERS_PER_STATUS = 300;
export const LIST = 25;

export const ORDER_STATES = {
  recepcion: "Pendiente",
  en_reparacion: "En Progreso",
  terminado: "Listo",
  entregado: "Entregado",
  completada: "Completada",
  anulada: "Cancelada",
} as const;
export type OrderState = keyof typeof ORDER_STATES;
const ACTIVE = ["recepcion", "en_reparacion", "terminado", "entregado"] as const;

export async function open(ctx: QueryCtx, args: { userId: Id<"users">; clientId?: string }) {
  const workshop = await connectionWorkshop(ctx, args.userId, args.clientId);
  if (!workshop) throw new ConvexError(NO_WORKSHOP);
  const settings = await ctx.db.query("organization_settings").withIndex("by_org", (q) => q.eq("orgId", workshop.orgId)).first();
  return { orgId: workshop.orgId, name: workshop.name, role: workshop.role, settings };
}
export type Workshop = Awaited<ReturnType<typeof open>>;

export const day = (at: number | undefined) => (at === undefined ? undefined : creditDay(at));
export const clip = (text: string | undefined, max = 600) => (text && text.length > max ? `${text.slice(0, max)}… (recortado)` : text || undefined);
export const maskDocument = (value: string | undefined) => (value ? `…${value.slice(-4)}` : undefined);

export function totals(order: Doc<"work_orders">, w: Pick<Workshop, "settings">) {
  const { total } = money.withTax(money.sum((order.items ?? []).map((i) => i.total)), docTaxRate(order, w.settings));
  const paid = money.sum((order.payments ?? []).map((p) => p.amount));
  return { total, pagado: paid, saldo: money.sub(total, paid) };
}

export const orderCode = (order: Doc<"work_orders">) => docLabel(order.kind === "cotizacion" ? "COT" : "ORD", order.number);

/** Lee clientes, vehículos y técnicos una sola vez, y nunca los de otro taller. */
export function reader(ctx: QueryCtx, orgId: Id<"organizations">) {
  const once = <K, T extends { orgId: Id<"organizations"> }>(load: (id: K) => Promise<T | null>) => {
    const cache = new Map<K, Promise<T | null>>();
    return (id: K | undefined): Promise<T | null> => {
      if (id === undefined) return Promise.resolve(null);
      if (!cache.has(id)) cache.set(id, load(id).then((doc) => (doc && doc.orgId === orgId ? doc : null)));
      return cache.get(id)!;
    };
  };
  return {
    person: once((id: Id<"clients">) => ctx.db.get(id)),
    vehicle: once((id: Id<"vehicles">) => ctx.db.get(id)),
  };
}

export const vehicleName = (vehicle: Doc<"vehicles">) => [vehicle.make, vehicle.model, vehicle.version, vehicle.year].filter(Boolean).join(" ");

export async function orderSummary(order: Doc<"work_orders">, w: Workshop, read: ReturnType<typeof reader>) {
  const [client, vehicle, worker] = await Promise.all([read.person(order.clientId), read.vehicle(order.vehicleId), read.person(order.assignedWorkerId)]);
  return {
    id: order._id as string,
    orden: orderCode(order),
    estado: STATUS_NAMES[order.status],
    cliente: client?.name,
    vehiculo: vehicle ? vehicleName(vehicle) : undefined,
    placa: vehicle?.plate || undefined,
    tecnico: worker?.name,
    ingreso: day(order.createdAt),
    enEsteEstadoDesde: day(order.statusChangedAt ?? order.createdAt),
    entregaEstimada: day(order.estimatedDeliveryDate),
    ...totals(order, w),
  };
}

export const legacySummary = (order: Doc<"legacy_orders">) => ({
  id: order._id as string,
  orden: order.number,
  historica: true,
  fecha: day(order.date),
  estado: order.status,
  cliente: order.customerName,
  placa: order.plate || undefined,
  vehiculo: order.vehicleName,
  total: order.total,
});

export const vehicleSummary = (vehicle: Doc<"vehicles">, owner: string | undefined) => ({
  id: vehicle._id as string,
  placa: vehicle.plate || "(sin placa)",
  vehiculo: vehicleName(vehicle),
  propietario: owner ?? "(sin propietario)",
});

/** Órdenes de un estado, sin cotizaciones, de la más reciente a la más antigua. */
const byStatus = async (ctx: QueryCtx, orgId: Id<"organizations">, status: Doc<"work_orders">["status"], take = ORDERS_PER_STATUS) =>
  (
    await ctx.db
      .query("work_orders")
      .withIndex("by_org_and_status_and_kind", (q) => q.eq("orgId", orgId).eq("status", status))
      .order("desc")
      .take(take)
  ).filter((o) => o.kind !== "cotizacion");

export const peopleOf = (ctx: QueryCtx, orgId: Id<"organizations">) => ctx.db.query("clients").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(SCAN);
export const vehiclesOf = (ctx: QueryCtx, orgId: Id<"organizations">) => ctx.db.query("vehicles").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(SCAN);

/** Una lista recortada dice cuántos hay en total, para que no se tome la parte por el todo. */
/** Una página de una lista larga: con `pagina` el asistente puede recorrerla entera. */
export const paged = <T>(rows: T[], page: number | undefined, size = LIST) => {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(Math.max(1, Math.floor(page ?? 1)), pages);
  return { total: rows.length, pagina: current, paginas: pages, lista: rows.slice((current - 1) * size, current * size) };
};

export const capped = <T>(rows: T[], limit = LIST) => ({ total: rows.length, lista: rows.slice(0, limit) });

export const review = internalQuery({
  args: { ...who, now: v.number() },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const read = reader(ctx, w.orgId);
    const today = ecuadorDayStart(args.now);
    const daysSince = (at: number) => Math.max(0, Math.round((today - ecuadorDayStart(at)) / 86400000));

    const orders = (await Promise.all(ACTIVE.map((state) => byStatus(ctx, w.orgId, ORDER_STATES[state])))).flat();
    // De la más atrasada a la más reciente
    orders.sort((a, b) => (a.statusChangedAt ?? a.createdAt) - (b.statusChangedAt ?? b.createdAt));
    const brief = async (list: Doc<"work_orders">[]) => ({
      total: list.length,
      lista: await Promise.all(
        list.slice(0, 15).map(async (o) => ({ ...(await orderSummary(o, w, read)), diasEnEsteEstado: daysSince(o.statusChangedAt ?? o.createdAt) })),
      ),
    });
    const inState = (state: OrderState) => orders.filter((o) => o.status === ORDER_STATES[state]);

    const credits = await ctx.db
      .query("work_orders")
      .withIndex("by_org_credit", (q) => q.eq("orgId", w.orgId).eq("credit.paidAt", undefined).gte("credit.dueDate", 0).lt("credit.dueDate", today))
      .take(100);
    const overdueCredits = credits.filter((o) => o.credit && isOverdue(o.credit, args.now));

    const stock = (
      await ctx.db.query("inventory").withIndex("by_org_minQuantity", (q) => q.eq("orgId", w.orgId).gte("minQuantity", 0)).take(SCAN)
    ).filter((item) => item.status === "Activo" && stockLevel(item) !== "ok");

    const vehicles = await vehiclesOf(ctx, w.orgId);
    const incomplete = vehicles.filter((vehicle) => !vehicle.clientId || !vehicle.plate);

    const names = new Map<string, string[]>();
    for (const person of await peopleOf(ctx, w.orgId)) {
      const key = normalizeSearch(person.name);
      names.set(key, [...(names.get(key) ?? []), person.name]);
    }
    const repeated = [...names.values()].filter((group) => group.length > 1);

    const todayKey = new Date(today).toISOString().slice(0, 10);
    const appointments = await ctx.db
      .query("appointments")
      .withIndex("by_org_and_status_and_date", (q) => q.eq("orgId", w.orgId).eq("status", "pendiente").lte("date", todayKey))
      .order("desc")
      .take(30);

    const openCash = await ctx.db.query("cash_sessions").withIndex("by_org_and_status", (q) => q.eq("orgId", w.orgId).eq("status", "open")).take(20);

    const invoices = await ctx.db.query("countelseg_invoices").withIndex("by_org", (q) => q.eq("orgId", w.orgId)).order("desc").take(500);
    const failed = invoices.filter((i) => i.ambiente === "PRODUCCION" && ["RECHAZADA", "INCIERTA", "ERROR", "ERROR_CORREO"].includes(i.estado));

    // Las notas de crédito no mueven stock ni caja: alguien tiene que revisarlas
    const notes: { motivo: string; numero?: string; fecha?: string }[] = [];
    for (const invoice of invoices.filter((i) => i.ambiente === "PRODUCCION").slice(0, 200)) {
      for (const note of await ctx.db.query("countelseg_credit_notes").withIndex("by_invoice", (q) => q.eq("invoiceId", invoice._id)).take(10)) {
        if (note.revisada || note.estado === "RECHAZADA" || note.estado === "ANULADA") continue;
        notes.push({ motivo: note.motivo, numero: note.numero, fecha: day(note.createdAt) });
      }
    }

    return {
      taller: w.name,
      hoy: creditDay(args.now),
      notasDeCreditoPorRevisar: capped(notes, 10),
      ordenes: {
        recepcion: await brief(inState("recepcion")),
        enReparacion: await brief(inState("en_reparacion")),
        terminadasSinEntregar: await brief(inState("terminado")),
        entregadasSinCerrar: await brief(inState("entregado")),
        entregasVencidas: await brief(
          orders.filter((o) => o.status !== "Entregado" && o.estimatedDeliveryDate !== undefined && o.estimatedDeliveryDate < today),
        ),
        creditosVencidos: await brief(overdueCredits),
      },
      citasPendientes: capped(appointments.map((a) => ({ fecha: a.date, hora: a.time, cliente: a.clientName, motivo: clip(a.reason, 200) }))),
      stockBajoOAgotado: capped(stock.map((i) => ({ producto: i.name, existencias: i.quantity, minimo: i.minQuantity }))),
      vehiculosIncompletos: {
        total: incomplete.length,
        lista: await Promise.all(incomplete.slice(0, 10).map(async (x) => vehicleSummary(x, (await read.person(x.clientId))?.name))),
      },
      nombresRepetidos: capped(repeated.map((group) => ({ nombre: group[0], veces: group.length })), 10),
      cajaSinCerrarDeDiasAnteriores: openCash.filter((s) => s.openedAt < today).map((s) => ({ abierta: creditDay(s.openedAt) })),
      facturasConProblema: capped(failed.map((i) => ({ cuenta: i.cuentaNombre, estado: i.estado, mensaje: clip(i.mensaje, 200), fecha: day(i.createdAt) })), 10),
    };
  },
});

export const search = internalQuery({
  args: { ...who, text: v.string() },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const read = reader(ctx, w.orgId);
    const term = args.text.trim();
    if (term.length < 2) throw new ConvexError("Escribe al menos 2 caracteres para buscar.");
    const matches = searchMatcher(term);

    const people = (await peopleOf(ctx, w.orgId)).filter((p) => matches(p.name, p.documentId, p.phone, p.email, p.company));
    const vehicles = (await vehiclesOf(ctx, w.orgId)).filter((x) => matches(x.plate, x.make, x.model, x.version, x.vin, x.color, x.year, x.pendingOwner));

    // Órdenes: por número («ORD-0012», «12») y las de los vehículos y clientes encontrados
    const orders = new Map<string, Doc<"work_orders">>();
    const number = /^(?:ord|cot)?[\s-]*0*(\d{1,7})$/i.exec(term)?.[1];
    if (number) {
      for (const order of await ctx.db.query("work_orders").withIndex("by_org_number", (q) => q.eq("orgId", w.orgId).eq("number", Number(number))).take(5)) {
        orders.set(order._id, order);
      }
    }
    for (const vehicle of vehicles.slice(0, 5)) {
      for (const order of await ctx.db.query("work_orders").withIndex("by_org_and_vehicle", (q) => q.eq("orgId", w.orgId).eq("vehicleId", vehicle._id)).order("desc").take(5)) {
        orders.set(order._id, order);
      }
    }
    for (const person of people.slice(0, 5)) {
      for (const order of await ctx.db.query("work_orders").withIndex("by_client", (q) => q.eq("clientId", person._id)).order("desc").take(5)) {
        if (order.orgId === w.orgId) orders.set(order._id, order);
      }
    }

    const legacy = await ctx.db
      .query("legacy_orders")
      .withSearchIndex("search_text", (q) => q.search("searchText", normalizeSearch(term)).eq("orgId", w.orgId))
      .take(10);
    const products = await ctx.db
      .query("inventory")
      .withSearchIndex("search_text", (q) => q.search("searchText", normalizeSearch(term)).eq("orgId", w.orgId))
      .take(10);

    return {
      personas: {
        total: people.length,
        lista: people.slice(0, 10).map((p) => ({ id: p._id as string, nombre: p.name, roles: effectiveRoles(p), documento: maskDocument(p.documentId), telefono: p.phone })),
      },
      vehiculos: {
        total: vehicles.length,
        lista: await Promise.all(vehicles.slice(0, 10).map(async (x) => vehicleSummary(x, (await read.person(x.clientId))?.name))),
      },
      ordenes: await Promise.all([...orders.values()].slice(0, 15).map((o) => orderSummary(o, w, read))),
      ordenesHistoricas: legacy.map(legacySummary),
      productos: products.map((i) => ({ id: i._id as string, producto: i.name, codigo: i.sku ?? i.code, existencias: i.quantity, precioSinIva: i.salePrice })),
    };
  },
});

export const notFound = (what: string) => new ConvexError(`No hay ${what} con ese identificador. Usa «buscar» para encontrarlo.`);

export const client = internalQuery({
  args: { ...who, id: v.string() },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const read = reader(ctx, w.orgId);
    const id = ctx.db.normalizeId("clients", args.id);
    const person = id ? await read.person(id) : null;
    if (!person) throw notFound("una persona");

    const vehicles = await ctx.db.query("vehicles").withIndex("by_org_client", (q) => q.eq("orgId", w.orgId).eq("clientId", person._id)).take(100);
    const orders = (await ctx.db.query("work_orders").withIndex("by_client", (q) => q.eq("clientId", person._id)).order("desc").take(500)).filter(
      (o) => o.orgId === w.orgId && o.kind !== "cotizacion" && o.status !== "Cancelada",
    );
    const sales = (await ctx.db.query("sales").withIndex("by_client", (q) => q.eq("clientId", person._id)).order("desc").take(500)).filter(
      (s) => s.orgId === w.orgId && s.status !== "Cancelada",
    );
    const legacy = (await ctx.db.query("legacy_orders").withIndex("by_client", (q) => q.eq("clientId", person._id)).order("desc").take(100)).filter(
      (o) => o.orgId === w.orgId,
    );

    const documents = [
      ...orders.map((o) => totals(o, w)),
      ...sales.map((s) => {
        const total = purchaseTotals(s.items ?? [], docTaxRate(s, w.settings)).total;
        return { total, saldo: money.sub(total, money.sum((s.payments ?? []).map((p) => p.amount))) };
      }),
    ];

    return {
      id: person._id as string,
      nombre: person.name,
      roles: effectiveRoles(person),
      documento: person.documentId,
      telefono: person.phone,
      correo: person.email,
      empresa: person.company,
      direccion: person.address,
      notas: clip(person.notes),
      facturado: money.sum(documents.map((d) => d.total)),
      // Un cobro de más en un documento no tapa la deuda de otro
      saldoPendiente: money.sum(documents.map((d) => (money.compare(d.saldo, 0) > 0 ? d.saldo : 0))),
      vehiculos: vehicles.map((x) => vehicleSummary(x, person.name)),
      ordenes: { total: orders.length, lista: await Promise.all(orders.slice(0, 15).map((o) => orderSummary(o, w, read))) },
      ventas: capped(sales.map((s) => ({ venta: docLabel("VTA", s.number), estado: s.status, fecha: day(s.createdAt) })), 10),
      ordenesHistoricas: capped(legacy.map(legacySummary), 15),
    };
  },
});

export const vehicle = internalQuery({
  args: { ...who, id: v.optional(v.string()), plate: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const read = reader(ctx, w.orgId);
    let found: Doc<"vehicles"> | null = null;
    if (args.id) {
      const id = ctx.db.normalizeId("vehicles", args.id);
      found = id ? await read.vehicle(id) : null;
    } else if (args.plate) {
      const bare = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
      const wanted = bare(args.plate);
      found = wanted ? ((await vehiclesOf(ctx, w.orgId)).find((x) => bare(x.plate) === wanted) ?? null) : null;
    }
    if (!found) throw notFound("un vehículo");
    const target = found;

    const owner = await read.person(target.clientId);
    const orders = (await ctx.db.query("work_orders").withIndex("by_org_and_vehicle", (q) => q.eq("orgId", w.orgId).eq("vehicleId", target._id)).order("desc").take(200)).filter(
      (o) => o.kind !== "cotizacion",
    );
    const legacy = (await ctx.db.query("legacy_orders").withIndex("by_vehicle", (q) => q.eq("vehicleId", target._id)).order("desc").take(100)).filter((o) => o.orgId === w.orgId);

    return {
      ...vehicleSummary(target, owner?.name),
      propietarioId: owner?._id as string | undefined,
      telefono: owner?.phone,
      color: target.color,
      vin: target.vin,
      kilometraje: target.mileage,
      proximoKilometraje: target.nextMileage,
      notas: clip(target.notes),
      ordenes: {
        total: orders.length,
        lista: await Promise.all(
          orders.slice(0, 15).map(async (o) => ({
            ...(await orderSummary(o, w, read)),
            motivos: clip(o.symptoms, 300),
            trabajos: (o.items ?? []).map((i) => i.description).slice(0, 20),
          })),
        ),
      },
      ordenesHistoricas: capped(
        legacy.map((o) => ({ ...legacySummary(o), kilometraje: o.mileage, motivo: clip(o.reason, 300), trabajos: o.items.map((i) => i.name).slice(0, 20) })),
        20,
      ),
    };
  },
});

export const orders = internalQuery({
  args: { ...who, state: v.optional(v.string()), technician: v.optional(v.string()), from: v.optional(v.number()), to: v.optional(v.number()), page: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const read = reader(ctx, w.orgId);
    if (args.state === "historicas") {
      const old = await ctx.db
        .query("legacy_orders")
        .withIndex("by_org_date", (q) => q.eq("orgId", w.orgId).gte("date", args.from ?? 0).lt("date", args.to ?? Number.MAX_SAFE_INTEGER))
        .order("desc")
        .take(SCAN);
      return paged(old.map(legacySummary), args.page);
    }
    if (args.state === "cotizacion") {
      const quotes = (await ctx.db.query("work_orders").withIndex("by_org_and_kind", (q) => q.eq("orgId", w.orgId).eq("kind", "cotizacion")).order("desc").take(2000)).filter(
        (o) => o.createdAt >= (args.from ?? 0) && o.createdAt < (args.to ?? Number.MAX_SAFE_INTEGER),
      );
      const result = paged(quotes, args.page);
      return { ...result, lista: await Promise.all(result.lista.map((o) => orderSummary(o, w, read))) };
    }
    const states: OrderState[] = args.state && args.state in ORDER_STATES ? [args.state as OrderState] : [...ACTIVE];
    let found = (await Promise.all(states.map((s) => byStatus(ctx, w.orgId, ORDER_STATES[s], 1000)))).flat();

    // Cerradas y anuladas se filtran por cuándo se cerraron; las activas, por cuándo ingresaron
    const when = (o: Doc<"work_orders">) => (o.status === "Completada" || o.status === "Cancelada" ? (o.completedAt ?? o.statusChangedAt ?? o.updatedAt) : o.createdAt);
    found = found.filter((o) => when(o) >= (args.from ?? 0) && when(o) < (args.to ?? Number.MAX_SAFE_INTEGER)).sort((a, b) => when(b) - when(a));

    if (args.technician?.trim()) {
      const matches = searchMatcher(args.technician);
      const names = await Promise.all(found.map(async (o) => (await read.person(o.assignedWorkerId))?.name));
      found = found.filter((_, i) => names[i] !== undefined && matches(names[i]));
    }
    const result = paged(found, args.page);
    return { ...result, lista: await Promise.all(result.lista.map((o) => orderSummary(o, w, read))) };
  },
});

export const order = internalQuery({
  args: { ...who, id: v.optional(v.string()), number: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const read = reader(ctx, w.orgId);
    let current: Doc<"work_orders"> | null = null;
    let old: Doc<"legacy_orders"> | null = null;

    if (args.id) {
      const id = ctx.db.normalizeId("work_orders", args.id);
      const legacyId = ctx.db.normalizeId("legacy_orders", args.id);
      current = id ? await ctx.db.get(id) : null;
      old = legacyId ? await ctx.db.get(legacyId) : null;
    } else if (args.number) {
      const match = /^(?:(ord|cot)[\s-]*)?0*(\d{1,7})$/i.exec(args.number.trim());
      if (match) {
        const found = await ctx.db.query("work_orders").withIndex("by_org_number", (q) => q.eq("orgId", w.orgId).eq("number", Number(match[2]))).take(5);
        const quote = match[1]?.toLowerCase() === "cot";
        current = found.find((o) => (o.kind === "cotizacion") === quote) ?? null;
      } else {
        const code = args.number.trim().toUpperCase();
        old = await ctx.db.query("legacy_orders").withIndex("by_org_number", (q) => q.eq("orgId", w.orgId).eq("number", code)).first();
      }
    }

    if (current && current.orgId === w.orgId) {
      return {
        ...(await orderSummary(current, w, read)),
        motivos: clip(current.symptoms, 2000),
        inspeccion: clip(current.inspection, 2000),
        kilometraje: current.mileage,
        proximoKilometraje: current.nextMileage,
        creditoHasta: current.credit && !current.credit.paidAt ? creditDay(current.credit.dueDate) : undefined,
        listaMotivos: listSymptoms(current).map((s, n) => ({ n: n + 1, motivo: s.text, hecho: s.checked || undefined, anulado: s.voided || undefined })),
        items: (current.items ?? []).map((i) => ({
          linea_id: i.id,
          tipo: i.type === "part" ? "repuesto" : "trabajo",
          descripcion: i.description,
          cantidad: i.quantity,
          precioSinIva: i.unitPrice,
          totalSinIva: i.total,
        })),
        pagos: (current.payments ?? []).map((p) => ({ fecha: day(p.date), monto: p.amount, metodo: p.method })),
      };
    }
    if (old && old.orgId === w.orgId) {
      return {
        ...legacySummary(old),
        pagado: old.paid,
        kilometraje: old.mileage,
        motivo: clip(old.reason, 2000),
        notas: clip(old.notes, 2000),
        items: old.items.map((i) => ({ tipo: i.kind === "part" ? "repuesto" : "trabajo", descripcion: i.name, cantidad: i.quantity, precio: i.unitPrice })),
      };
    }
    throw notFound("una orden");
  },
});

const productRow = (item: Doc<"inventory">) => ({
  id: item._id as string,
  producto: item.name,
  marca: item.brand,
  codigo: item.sku ?? item.code,
  numeroDeParte: item.partNumber,
  existencias: item.quantity,
  minimo: item.minQuantity,
  ubicacion: item.location,
  costoSinIva: item.costPrice,
  precioSinIva: item.salePrice,
});

export const stock = internalQuery({
  args: { ...who, id: v.optional(v.string()), text: v.optional(v.string()), onlyLow: v.optional(v.boolean()), page: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const read = reader(ctx, w.orgId);
    const lotsOf = async (inventoryId: Id<"inventory">) => {
      const lots = await ctx.db.query("inventory_lots").withIndex("by_inventory", (q) => q.eq("inventoryId", inventoryId)).order("desc").take(50);
      return Promise.all(
        lots
          .filter((l) => l.remaining > 0)
          .map(async (l) => ({ origen: l.label, proveedor: (await read.person(l.supplierId))?.name, quedan: l.remaining, costo: l.unitCost, fecha: day(l.receivedAt) })),
      );
    };
    if (args.id) {
      const id = ctx.db.normalizeId("inventory", args.id);
      const item = id ? await ctx.db.get(id) : null;
      if (!item || item.orgId !== w.orgId) throw notFound("un producto");
      const movements = await ctx.db.query("inventory_movements").withIndex("by_inventory", (q) => q.eq("inventoryId", item._id)).order("desc").take(500);
      const purchaseNames = new Map<string, string>();
      for (const m of movements) {
        if (m.source !== "compra" || !m.sourceId || purchaseNames.has(m.sourceId)) continue;
        const purchaseId = ctx.db.normalizeId("purchases", m.sourceId);
        purchaseNames.set(m.sourceId, purchaseMovementLabel(purchaseId ? await ctx.db.get(purchaseId) : null));
      }
      return {
        ...productRow(item),
        descripcion: clip(item.description),
        equivalentes: item.altPartNumbers,
        estado: item.status,
        proveedores: (await Promise.all((item.supplierIds ?? []).map(async (s) => (await read.person(s))?.name))).filter(Boolean),
        lotes: await lotsOf(item._id),
        movimientos: paged(
          movements.map((m) => ({ fecha: day(m.createdAt), cambio: m.delta, quedaron: m.quantityAfter, origen: m.source, documento: purchaseNames.get(m.sourceId ?? "") ?? m.sourceLabel, nota: m.note })),
          args.page,
        ),
      };
    }
    const items = (await ctx.db.query("inventory").withIndex("by_org", (q) => q.eq("orgId", w.orgId)).take(SCAN)).filter((i) => i.status === "Activo");
    const matches = searchMatcher(args.text);
    const found = items.filter(
      (i) => matches(i.name, i.brand, i.sku, i.code, i.partNumber, i.altPartNumbers, i.description) && (!args.onlyLow || stockLevel(i) !== "ok"),
    );
    // Lo agotado y lo bajo primero
    const order = { out: 0, low: 1, ok: 2 } as const;
    found.sort((a, b) => order[stockLevel(a)] - order[stockLevel(b)] || a.name.localeCompare(b.name, "es"));

    // Con pocos resultados, de qué proveedor y a qué costo entró lo que queda
    const detailed = Boolean(args.text?.trim()) && found.length <= 3;
    const results = paged(found, args.page);
    const rows = await Promise.all(results.lista.map(async (item) => (detailed ? { ...productRow(item), lotes: await lotsOf(item._id) } : productRow(item))));

    return {
      productosActivos: items.length,
      agotados: items.filter((i) => stockLevel(i) === "out").length,
      bajoMinimo: items.filter((i) => stockLevel(i) === "low").length,
      valorAlCosto: money.sum(items.map((i) => money.mul(i.costPrice ?? 0, Math.max(i.quantity, 0)))),
      resultados: { ...results, lista: rows },
    };
  },
});

export const sales = internalQuery({
  args: { ...who, from: v.number(), to: v.number() },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    // Como el reporte de la app: nada puede haberse completado después de su último cambio
    const done = (status: "Completada" | "Entregado") =>
      ctx.db.query("work_orders").withIndex("by_org_status_updated", (q) => q.eq("orgId", w.orgId).eq("status", status).gte("updatedAt", args.from)).take(3000);
    const inRange = (doc: Doc<"sales"> | Doc<"work_orders">) => completionDate(doc) >= args.from && completionDate(doc) < args.to;

    const orders = [...(await done("Completada")), ...(await done("Entregado"))].filter((o) => o.kind !== "cotizacion" && inRange(o));
    const counter = (
      await ctx.db.query("sales").withIndex("by_org_status_updated", (q) => q.eq("orgId", w.orgId).eq("status", "Completada").gte("updatedAt", args.from)).take(3000)
    ).filter(inRange);

    const summarize = (docs: { subtotal: number; total: number }[]) => ({
      cantidad: docs.length,
      sinIva: money.sum(docs.map((d) => d.subtotal)),
      conIva: money.sum(docs.map((d) => d.total)),
    });
    const orderTotals = orders.map((o) => money.withTax(money.sum((o.items ?? []).map((i) => i.total)), docTaxRate(o, w.settings)));
    const saleTotals = counter.map((s) => purchaseTotals(s.items ?? [], docTaxRate(s, w.settings), docZeroTaxRate(s, w.settings)));

    return {
      desde: creditDay(args.from),
      hasta: creditDay(args.to - 1),
      ordenes: summarize(orderTotals),
      ventasDirectas: summarize(saleTotals),
      total: summarize([...orderTotals, ...saleTotals]),
    };
  },
});

export const finances = internalQuery({
  args: { ...who, now: v.number() },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const read = reader(ctx, w.orgId);

    const session = await ctx.db.query("cash_sessions").withIndex("by_org_and_status", (q) => q.eq("orgId", w.orgId).eq("status", "open")).first();
    const banks = await ctx.db.query("banks").withIndex("by_org_and_status", (q) => q.eq("orgId", w.orgId).eq("status", "Activo")).take(50);
    const networks = await ctx.db.query("payment_networks").withIndex("by_org_and_status", (q) => q.eq("orgId", w.orgId).eq("status", "Activo")).take(50);

    // Por cobrar: trabajo ya entregado y ventas completadas que todavía deben
    const owed: { documento: string; cliente?: string; saldo: number; vence?: string }[] = [];
    for (const order of [...(await byStatus(ctx, w.orgId, "Entregado", 1000)), ...(await byStatus(ctx, w.orgId, "Completada", 2000))]) {
      const { saldo } = totals(order, w);
      if (money.compare(saldo, 0) <= 0) continue;
      owed.push({ documento: orderCode(order), cliente: (await read.person(order.clientId))?.name, saldo, vence: day(order.credit?.dueDate) });
    }
    const counter = await ctx.db.query("sales").withIndex("by_org_status_updated", (q) => q.eq("orgId", w.orgId).eq("status", "Completada")).order("desc").take(2000);
    for (const sale of counter) {
      const { total } = purchaseTotals(sale.items ?? [], docTaxRate(sale, w.settings), docZeroTaxRate(sale, w.settings));
      const saldo = money.sub(total, money.sum((sale.payments ?? []).map((p) => p.amount)));
      if (money.compare(saldo, 0) > 0) owed.push({ documento: docLabel("VTA", sale.number), cliente: sale.clientName, saldo });
    }

    const payable: { proveedor: string; factura?: string; saldo: number; vence?: string; dueDate: number }[] = [];
    for (const status of ["Pendiente", "Parcial"] as const) {
      const purchases = await ctx.db
        .query("purchases")
        .withIndex("by_org_and_status_and_paymentStatus_and_dueDate", (q) => q.eq("orgId", w.orgId).eq("status", "Recibida").eq("paymentStatus", status))
        .take(1000);
      for (const p of purchases) {
        const { total } = purchaseTotals(p.items, docTaxRate(p, w.settings), docZeroTaxRate(p, w.settings));
        const saldo = money.sub(total, money.sum((p.payments ?? []).map((x) => x.amount)));
        if (money.compare(saldo, 0) > 0) payable.push({ proveedor: p.supplierName, factura: p.number, saldo, vence: day(p.dueDate), dueDate: p.dueDate ?? Number.MAX_SAFE_INTEGER });
      }
    }

    const closings = await ctx.db.query("cash_sessions").withIndex("by_org_and_status", (q) => q.eq("orgId", w.orgId).eq("status", "closed")).order("desc").take(15);
    const reconciliations = await ctx.db.query("bank_reconciliations").withIndex("by_org", (q) => q.eq("orgId", w.orgId)).order("desc").take(12);

    owed.sort((a, b) => b.saldo - a.saldo);
    payable.sort((a, b) => a.dueDate - b.dueDate);
    const block = <T extends { saldo: number }>(rows: T[]) => ({ suma: money.sum(rows.map((r) => r.saldo)), ...capped(rows) });

    return {
      caja: session
        ? {
            abierta: creditDay(session.openedAt),
            deDiasAnteriores: session.openedAt < ecuadorDayStart(args.now),
            abiertaPor: session.openedBy,
            efectivoEsperado: cashBalance(await sessionMovements(ctx, w.orgId, session._id)),
          }
        : "No hay caja abierta.",
      bancos: banks.map((b) => ({ cuenta: b.name, banco: b.bankName, saldo: b.currentBalance })),
      totalBancos: money.sum(banks.map((b) => b.currentBalance)),
      redesDeCobroPorLiquidar: networks.map((n) => ({ red: n.name, saldo: n.currentBalance })),
      porCobrar: block(owed),
      ultimosCierres: closings.map((s) => ({
        abierta: creditDay(s.openedAt),
        cerrada: day(s.closedAt),
        cerradaPor: s.closedBy,
        fondo: s.openingAmount,
        esperado: s.expectedAmount,
        contado: s.closingAmount,
        diferencia: s.difference,
        depositado: s.depositId !== undefined,
        notas: clip(s.closingNotes, 200),
      })),
      conciliaciones: reconciliations.map((r) => ({
        cuenta: banks.find((b) => b._id === r.bankId)?.name,
        mes: `${r.month}/${r.year}`,
        estado: r.status,
        saldoInicial: r.openingBalance,
        saldoFinal: r.closingBalance,
      })),
      porPagar: block(payable.map((p) => ({ proveedor: p.proveedor, factura: p.factura, saldo: p.saldo, vence: p.vence }))),
    };
  },
});
