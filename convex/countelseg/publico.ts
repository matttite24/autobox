/** Funciones que usa la app: validan sesión y rol, y arman el comprobante desde la base de datos. */
import { docTaxRate } from "../lib/taxes";
import { purchaseTotals } from "../lib/purchaseTax";
import { ConvexError, v, type ObjectType } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { action, mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { requireDocAccess, requireOrgAccess, isManager } from "../access";
import { publicPerson } from "../lib/people";
import { legacyInvoiceLines } from "../lib/legacyMigration";
import { isReady } from "../lib/legacyOrders";
import * as money from "../lib/money";
import { armarFactura, type Linea, type Payload } from "./calculo";
import { llamar } from "./cliente";
import { marcarDocumento, MAX_CONSULTAS } from "./facturas";

const sourceType = v.union(v.literal("venta"), v.literal("orden"), v.literal("historica"));

const cuentasDe = (ctx: QueryCtx, orgId: Id<"organizations">) =>
  ctx.db.query("billing_config").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect();

async function requireOwner(ctx: QueryCtx, orgId: Id<"organizations">) {
  const access = await requireOrgAccess(ctx, orgId);
  if (access.membership.role !== "owner") throw new ConvexError("Solo el propietario puede hacer esto.");
  return access;
}

/** Nunca devuelve los tokens: solo si hay uno guardado. */
export const cuentas = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    const { membership } = await requireOrgAccess(ctx, orgId);
    return {
      cuentas: (await cuentasDe(ctx, orgId))
        .filter((c) => c.activa)
        .map(({ _id, nombre, ruc, ambiente, establecimiento, puntoEmision, token }) => ({ _id, nombre, ruc, ambiente, establecimiento, puntoEmision, hasToken: Boolean(token) })),
      isOwner: membership.role === "owner",
    };
  },
});

export const guardarCuenta = mutation({
  args: {
    orgId: v.id("organizations"),
    cuentaId: v.optional(v.id("billing_config")), // sin id es una cuenta nueva
    nombre: v.string(),
    ruc: v.string(),
    ambiente: v.union(v.literal("PRUEBAS"), v.literal("PRODUCCION")),
    establecimiento: v.string(),
    puntoEmision: v.string(),
    token: v.optional(v.string()), // vacío conserva el guardado
  },
  handler: async (ctx, { cuentaId, token, ...args }): Promise<Id<"billing_config">> => {
    await requireOwner(ctx, args.orgId);
    const nombre = args.nombre.trim();
    const ruc = args.ruc.trim();
    if (nombre.length < 2 || nombre.length > 40 || nombre.includes("·")) throw new ConvexError("Escribe un nombre corto para la cuenta (2 a 40 caracteres).");
    if (!/^\d{13}$/.test(ruc)) throw new ConvexError("El RUC tiene 13 dígitos.");
    if (!/^\d{3}$/.test(args.establecimiento) || !/^\d{3}$/.test(args.puntoEmision)) {
      throw new ConvexError("El establecimiento y el punto de emisión tienen 3 dígitos.");
    }
    const current = cuentaId ? await ctx.db.get(cuentaId) : null;
    if (cuentaId && (!current || current.orgId !== args.orgId || !current.activa)) throw new ConvexError("La cuenta no existe.");
    if ((await cuentasDe(ctx, args.orgId)).some((c) => c.activa && c._id !== cuentaId && c.nombre.toLowerCase() === nombre.toLowerCase())) {
      throw new ConvexError("Ya hay una cuenta con ese nombre.");
    }
    // Sus facturas y notas se siguen consultando con este token: otro RUC es otra cuenta
    if (current && current.ruc !== ruc && (await tieneFacturas(ctx, current))) {
      throw new ConvexError("Esta cuenta ya tiene facturas. Para otro RUC añade una cuenta nueva.");
    }
    // El token define el ambiente: al cambiar de ambiente hay que pegar el que corresponde
    if (current?.token && current.ambiente !== args.ambiente && !token?.trim()) {
      throw new ConvexError("Al cambiar de ambiente pega el token de ese ambiente.");
    }
    if (!current?.token && !token?.trim()) throw new ConvexError("Pega el token de esta cuenta.");
    const data = { ...args, nombre, ruc, activa: true, ...(token?.trim() ? { token: token.trim() } : {}), updatedAt: Date.now() };
    if (!current) return await ctx.db.insert("billing_config", data);
    await ctx.db.patch(current._id, data);
    return current._id;
  },
});

const tieneFacturas = async (ctx: QueryCtx, cuenta: Doc<"billing_config">) =>
  Boolean(
    await ctx.db
      .query("countelseg_invoices")
      .withIndex("by_org", (q) => q.eq("orgId", cuenta.orgId))
      .filter((q) => q.eq(q.field("cuentaId"), cuenta._id))
      .first(),
  );

export const quitarCuenta = mutation({
  args: { cuentaId: v.id("billing_config") },
  handler: async (ctx, { cuentaId }) => {
    const cuenta = await ctx.db.get(cuentaId);
    if (!cuenta) return;
    await requireOwner(ctx, cuenta.orgId);
    if (await tieneFacturas(ctx, cuenta)) await ctx.db.patch(cuentaId, { activa: false, updatedAt: Date.now() });
    else await ctx.db.delete(cuentaId);
  },
});

/**
 * Facturas de prueba de los documentos visibles: no marcan el documento, pero la lista las muestra.
 * Pide solo los de la página, para no leer todas las facturas del taller.
 */
export const pruebas = query({
  args: { orgId: v.id("organizations"), sourceIds: v.array(v.string()) },
  handler: async (ctx, { orgId, sourceIds }) => {
    await requireOrgAccess(ctx, orgId);
    const rows = await Promise.all(
      sourceIds.slice(0, 100).map(async (sourceId) => {
        const facturas = await ctx.db.query("countelseg_invoices").withIndex("by_source", (q) => q.eq("sourceId", sourceId).eq("ambiente", "PRUEBAS")).collect();
        const ultima = facturas.filter((f) => f.orgId === orgId).at(-1);
        return ultima ? { sourceId, estado: ultima.estado } : null;
      }),
    );
    return rows.filter((row) => row !== null);
  },
});

/** A nombre de quién saldrá la factura, para revisarlo antes de emitir. `null`: consumidor final. */
export const comprador = query({
  args: { sourceType, sourceId: v.string() },
  handler: async (ctx, args) => {
    const venta = args.sourceType === "venta" ? ctx.db.normalizeId("sales", args.sourceId) : null;
    const orden = args.sourceType === "orden" ? ctx.db.normalizeId("work_orders", args.sourceId) : null;
    const historica = args.sourceType === "historica" ? ctx.db.normalizeId("legacy_orders", args.sourceId) : null;
    if (!venta && !orden && !historica) return null;
    const found = venta
      ? await requireDocAccess(ctx, "sales", venta)
      : orden
        ? await requireDocAccess(ctx, "work_orders", orden)
        : await requireDocAccess(ctx, "legacy_orders", historica!);
    const doc: Doc<"sales"> | Doc<"work_orders"> | Doc<"legacy_orders"> = found.doc;
    const cliente = doc.clientId ? await ctx.db.get(doc.clientId) : null;
    return cliente && cliente.orgId === doc.orgId ? publicPerson(cliente, isManager(found.access)) : null;
  },
});

const emisionArgs = {
  sourceType,
  sourceId: v.string(),
  cuentaId: v.id("billing_config"),
  metodo: v.optional(v.union(v.literal("Efectivo"), v.literal("Tarjeta"), v.literal("Transferencia"))),
};
type Emision = ObjectType<typeof emisionArgs>;
export type Documento = Doc<"sales"> | Doc<"work_orders"> | Doc<"legacy_orders">;

/** Valida y arma la factura de un documento ya autorizado, sin escribir nada. */
export async function prepararFactura(ctx: QueryCtx, args: Emision, doc: Documento) {
  const venta = args.sourceType === "venta";
  if ("closed" in doc) {
    if (!isReady(doc.status)) throw new ConvexError("Solo se facturan las órdenes históricas en estado «Listo».");
    if (doc.replacedBy !== undefined) throw new ConvexError(`Siguió en la orden #${doc.replacedBy}: factura esa.`);
  } else {
    if (doc.status === "Cancelada") throw new ConvexError("El documento está anulado.");
    // También en el servidor: una cotización o una orden abierta todavía puede cambiar
    if (doc.status !== "Completada") throw new ConvexError(venta ? "Completa la venta antes de facturar." : "Completa la orden antes de facturar.");
  }

  const row = await ctx.db.get(args.cuentaId);
  if (!row || row.orgId !== doc.orgId || !row.activa || !row.token) throw new ConvexError("Elige una cuenta de Ajustes → Facturación.");

  const previas = await ctx.db
    .query("countelseg_invoices")
    .withIndex("by_source", (q) => q.eq("sourceId", args.sourceId).eq("ambiente", row.ambiente))
    .collect();
  // Solo un rechazo confirmado permite otro intento
  const vigente = previas.find((f) => f.estado !== "RECHAZADA");
  if (vigente) return { vigente };
  if (row.ambiente === "PRODUCCION" && (doc.facturacionStatus === "enviada" || doc.facturacionStatus === "enviando")) {
    throw new ConvexError("Este documento ya tiene una factura emitida.");
  }

  const settings = await ctx.db.query("organization_settings").withIndex("by_org", (q) => q.eq("orgId", doc.orgId)).first();
  const cliente = doc.clientId ? await ctx.db.get(doc.clientId) : null;
  const tasaIva = "closed" in doc ? (settings?.taxRate ?? 15) : docTaxRate(doc, settings);
  let lineas: Linea[];
  let pagos: { method: string; amount: number }[];
  let referencia: string;
  if ("closed" in doc) {
    if (!args.metodo) throw new ConvexError("Elige la forma de pago.");
    lineas = legacyInvoiceLines(doc.items, tasaIva);
    // Si la orden tenía descuentos o cargos fuera de las líneas, no se adivina cuánto facturar
    const suma = money.sum(doc.items.map((item) => money.mul(item.unitPrice, item.quantity)));
    if (Math.abs(money.sub(suma, doc.total)) > 0.01) {
      throw new ConvexError(`Las líneas suman $${suma.toFixed(2)} y el total de la orden es $${doc.total.toFixed(2)}. Factúrala en COUNTELSEG.`);
    }
    pagos = [{ method: args.metodo, amount: purchaseTotals(lineas, tasaIva).total }];
    referencia = doc.number;
  } else {
    lineas = await Promise.all(
      (doc.items ?? []).map(async (item) => {
        const product = item.inventoryId ? await ctx.db.get(item.inventoryId) : null;
        return { description: item.description, quantity: item.quantity, unitPrice: item.unitPrice, total: item.total, codigo: product?.sku || product?.code, vat: (item as { vat?: "iva" | "cero" }).vat };
      }),
    );
    pagos = doc.payments ?? [];
    referencia = `${args.sourceType === "venta" ? "VTA" : "OT"}-${String(doc.number ?? 0).padStart(4, "0")}`;
  }
  let factura;
  try {
    factura = armarFactura({
      establecimiento: row.establecimiento,
      puntoEmision: row.puntoEmision,
      ahora: Date.now(),
      tasaIva,
      cliente,
      lineas,
      pagos,
      credito: "credit" in doc ? doc.credit : undefined,
      referencia,
    });
  } catch (error) {
    throw new ConvexError(error instanceof Error ? error.message : "No se pudo generar la factura.");
  }
  return { vigente: null, row, previas, factura, referencia };
}

/** Emite (o devuelve la que ya está vigente). La usan la app y el asistente. */
export async function emitirFactura(ctx: MutationCtx, args: Emision, doc: Documento): Promise<Id<"countelseg_invoices">> {
  const lista = await prepararFactura(ctx, args, doc);
  if (lista.vigente) return lista.vigente._id;
  const { row, previas, factura, referencia } = lista;

  const now = Date.now();
  const id = await ctx.db.insert("countelseg_invoices", {
    orgId: doc.orgId,
    sourceType: args.sourceType,
    sourceId: args.sourceId,
    cuentaId: row._id,
    cuentaNombre: `${row.nombre} · ${row.ruc}`,
    ambiente: row.ambiente,
    referencia: `${referencia}-${args.sourceId.slice(-6)}-${previas.length + 1}`,
    estado: "EN_COLA",
    payload: JSON.stringify(factura.payload),
    totalEstimado: factura.total,
    consultas: 0,
    proximaAccionEn: now + 2 * 60 * 1000,
    createdAt: now,
  });
  await marcarDocumento(ctx, (await ctx.db.get(id))!);
  await ctx.scheduler.runAfter(0, internal.countelseg.facturas.enviar, { id });
  return id;
}

export const emitir = mutation({
  // `metodo`: el sistema anterior no guardaba la forma de pago, se elige al facturar
  args: emisionArgs,
  handler: async (ctx, args): Promise<Id<"countelseg_invoices">> => {
    const venta = args.sourceType === "venta" ? ctx.db.normalizeId("sales", args.sourceId) : null;
    const orden = args.sourceType === "orden" ? ctx.db.normalizeId("work_orders", args.sourceId) : null;
    const historica = args.sourceType === "historica" ? ctx.db.normalizeId("legacy_orders", args.sourceId) : null;
    if (!venta && !orden && !historica) throw new ConvexError("Documento no válido.");
    const doc: Documento = venta
      ? (await requireDocAccess(ctx, "sales", venta)).doc
      : orden
        ? (await requireDocAccess(ctx, "work_orders", orden)).doc
        : (await requireDocAccess(ctx, "legacy_orders", historica!)).doc;
    return emitirFactura(ctx, args, doc);
  },
});

async function paraMostrar(ctx: QueryCtx, f: Doc<"countelseg_invoices">) {
  return {
    _id: f._id,
    sourceType: f.sourceType,
    cuenta: f.cuentaNombre,
    consumidorFinal: (JSON.parse(f.payload) as Payload).cliente.tipo_identificacion === "07",
    referencia: f.referencia,
    ambiente: f.ambiente,
    estado: f.estado,
    numero: f.numero ? `${f.serie ?? ""}-${f.numero}` : undefined,
    claveAcceso: f.claveAcceso,
    total: f.total ?? f.totalEstimado,
    mensaje: f.mensaje,
    apiId: f.apiId,
    sinSeguimiento: f.consultas >= MAX_CONSULTAS && !f.proximaAccionEn,
    pdfUrl: f.pdfId ? await ctx.storage.getUrl(f.pdfId) : null,
    xmlUrl: f.xmlId ? await ctx.storage.getUrl(f.xmlId) : null,
    createdAt: f.createdAt,
  };
}

/** La factura vigente del documento: la real manda sobre una de pruebas. */
export const deDocumento = query({
  args: { orgId: v.id("organizations"), sourceId: v.string() },
  handler: async (ctx, { orgId, sourceId }) => {
    await requireOrgAccess(ctx, orgId);
    const facturas = (await ctx.db.query("countelseg_invoices").withIndex("by_source", (q) => q.eq("sourceId", sourceId)).collect())
      .filter((f) => f.orgId === orgId)
      .sort((a, b) => a._creationTime - b._creationTime);
    const real = facturas.filter((f) => f.ambiente === "PRODUCCION" && f.estado !== "RECHAZADA").at(-1);
    const elegida = real ?? facturas.at(-1);
    return elegida ? await paraMostrar(ctx, elegida) : null;
  },
});

export const porRevisar = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireOrgAccess(ctx, orgId);
    // Una de pruebas deja de interesar cuando su cuenta ya pasó a producción
    const ambientes = new Map((await cuentasDe(ctx, orgId)).map((c) => [c._id, c.ambiente]));
    const facturas = await ctx.db.query("countelseg_invoices").withIndex("by_org", (q) => q.eq("orgId", orgId)).order("desc").take(200);
    const dudoso = (d: { estado: string; consultas: number; proximaAccionEn?: number; pdfId?: unknown }) =>
      d.estado === "INCIERTA" || d.estado === "ERROR" || (d.consultas >= MAX_CONSULTAS && !d.proximaAccionEn && !d.pdfId);
    const pendientes = [];
    for (const f of facturas) {
      if (ambientes.get(f.cuentaId) !== f.ambiente) continue;
      const notas = await ctx.db.query("countelseg_credit_notes").withIndex("by_invoice", (q) => q.eq("invoiceId", f._id)).collect();
      if (dudoso(f) || notas.some(dudoso)) pendientes.push(f);
    }
    return await Promise.all(pendientes.map((f) => paraMostrar(ctx, f)));
  },
});

export const consultarAhora = mutation({
  args: { id: v.id("countelseg_invoices") },
  handler: async (ctx, { id }) => {
    const { doc } = await requireDocAccess(ctx, "countelseg_invoices", id);
    if (!doc.apiId) throw new ConvexError("Todavía no tiene número de registro en COUNTELSEG.");
    await ctx.db.patch(id, { consultas: 0, proximaAccionEn: Date.now() + 30 * 1000 });
    await ctx.scheduler.runAfter(0, internal.countelseg.facturas.consultar, { id });
  },
});

/** Tras revisar en COUNTELSEG que la factura dudosa o con error no vale: habilita emitir otra. */
export const descartar = mutation({
  args: { id: v.id("countelseg_invoices"), nota: v.string() },
  handler: async (ctx, { id, nota }) => {
    const { doc } = await requireDocAccess(ctx, "countelseg_invoices", id);
    const { userId } = await requireOwner(ctx, doc.orgId);
    if (doc.estado !== "INCIERTA" && doc.estado !== "ERROR") throw new ConvexError("Solo se descarta una factura que requiere revisión.");
    if (nota.trim().length < 3) throw new ConvexError("Describe la verificación realizada.");
    await ctx.db.patch(id, {
      estado: "RECHAZADA",
      mensaje: `Descartada: ${nota.trim()}`,
      resolucion: { userId, at: Date.now(), nota: nota.trim() },
      proximaAccionEn: undefined,
    });
    await marcarDocumento(ctx, (await ctx.db.get(id))!);
  },
});

/** La factura dudosa sí existe: se enlaza con su número de COUNTELSEG tras comprobarlo. */
export const vincular = action({
  args: { id: v.id("countelseg_invoices"), apiId: v.number() },
  handler: async (ctx, { id, apiId }) => {
    const { token } = await ctx.runQuery(internal.countelseg.privado.paraVincular, { id, apiId });
    const r = await llamar(token, "GET", `/factura/${apiId}/estado`);
    if (r.tipo !== "http" || r.status !== 200) throw new ConvexError("COUNTELSEG no reconoce ese ID.");
    await ctx.runMutation(internal.countelseg.privado.enlazar, { id, apiId });
  },
});
