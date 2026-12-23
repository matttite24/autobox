/** Funciones que usa la app: validan sesión y rol, y arman el comprobante desde la base de datos. */
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { action, mutation, query, type QueryCtx } from "../_generated/server";
import { requireDocAccess, requireOrgAccess } from "../access";
import { armarFactura, type Payload } from "./calculo";
import { llamar } from "./cliente";
import { marcarDocumento, MAX_CONSULTAS } from "./facturas";

const sourceType = v.union(v.literal("venta"), v.literal("orden"));

const configDe = (ctx: QueryCtx, orgId: Id<"organizations">) =>
  ctx.db.query("billing_config").withIndex("by_org", (q) => q.eq("orgId", orgId)).first();

async function requireOwner(ctx: QueryCtx, orgId: Id<"organizations">) {
  const access = await requireOrgAccess(ctx, orgId);
  if (access.membership.role !== "owner") throw new ConvexError("Solo el propietario puede hacer esto.");
  return access;
}

/** Nunca devuelve el token: solo si hay uno guardado. */
export const config = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    const { membership } = await requireOrgAccess(ctx, orgId);
    const row = await configDe(ctx, orgId);
    return {
      ambiente: row?.ambiente ?? "PRUEBAS",
      establecimiento: row?.establecimiento ?? "001",
      puntoEmision: row?.puntoEmision ?? "001",
      hasToken: Boolean(row?.token),
      isOwner: membership.role === "owner",
    };
  },
});

export const saveConfig = mutation({
  args: {
    orgId: v.id("organizations"),
    ambiente: v.union(v.literal("PRUEBAS"), v.literal("PRODUCCION")),
    establecimiento: v.string(),
    puntoEmision: v.string(),
    token: v.optional(v.string()), // vacío conserva el guardado
  },
  handler: async (ctx, { token, ...args }) => {
    await requireOwner(ctx, args.orgId);
    if (!/^\d{3}$/.test(args.establecimiento) || !/^\d{3}$/.test(args.puntoEmision)) {
      throw new ConvexError("El establecimiento y el punto de emisión tienen 3 dígitos.");
    }
    const current = await configDe(ctx, args.orgId);
    // El token define el ambiente: al cambiar de ambiente hay que pegar el que corresponde
    if (current?.token && current.ambiente !== args.ambiente && !token?.trim()) {
      throw new ConvexError("Al cambiar de ambiente pega el token de ese ambiente.");
    }
    const data = { ...args, ...(token?.trim() ? { token: token.trim() } : {}), updatedAt: Date.now() };
    if (current) await ctx.db.patch(current._id, data);
    else await ctx.db.insert("billing_config", data);
  },
});

export const emitir = mutation({
  args: { sourceType, sourceId: v.string() },
  handler: async (ctx, args): Promise<Id<"countelseg_invoices">> => {
    const venta = args.sourceType === "venta" ? ctx.db.normalizeId("sales", args.sourceId) : null;
    const orden = args.sourceType === "orden" ? ctx.db.normalizeId("work_orders", args.sourceId) : null;
    if (!venta && !orden) throw new ConvexError("Documento no válido.");
    const doc: Doc<"sales"> | Doc<"work_orders"> = venta
      ? (await requireDocAccess(ctx, "sales", venta)).doc
      : (await requireDocAccess(ctx, "work_orders", orden!)).doc;
    if (doc.status === "Cancelada") throw new ConvexError("El documento está anulado.");

    const row = await configDe(ctx, doc.orgId);
    if (!row?.token) throw new ConvexError("Configura COUNTELSEG en Ajustes → Facturación.");

    const previas = await ctx.db
      .query("countelseg_invoices")
      .withIndex("by_source", (q) => q.eq("sourceId", args.sourceId).eq("ambiente", row.ambiente))
      .collect();
    // Solo un rechazo confirmado permite otro intento
    const vigente = previas.find((f) => f.estado !== "RECHAZADA");
    if (vigente) return vigente._id;
    if (row.ambiente === "PRODUCCION" && (doc.facturacionStatus === "enviada" || doc.facturacionStatus === "enviando")) {
      throw new ConvexError("Este documento ya tiene una factura emitida.");
    }

    const settings = await ctx.db.query("organization_settings").withIndex("by_org", (q) => q.eq("orgId", doc.orgId)).first();
    const cliente = doc.clientId ? await ctx.db.get(doc.clientId) : null;
    const lineas = await Promise.all(
      (doc.items ?? []).map(async (item) => {
        const product = item.inventoryId ? await ctx.db.get(item.inventoryId) : null;
        return { description: item.description, quantity: item.quantity, unitPrice: item.unitPrice, total: item.total, codigo: product?.sku || product?.code };
      }),
    );
    const prefijo = args.sourceType === "venta" ? "VTA" : "OT";
    const referencia = `${prefijo}-${String(doc.number ?? 0).padStart(4, "0")}`;
    let factura;
    try {
      factura = armarFactura({
        establecimiento: row.establecimiento,
        puntoEmision: row.puntoEmision,
        ahora: Date.now(),
        tasaIva: settings?.taxRate ?? 15,
        cliente,
        lineas,
        pagos: doc.payments ?? [],
        referencia,
      });
    } catch (error) {
      throw new ConvexError(error instanceof Error ? error.message : "No se pudo armar la factura.");
    }

    const now = Date.now();
    const id = await ctx.db.insert("countelseg_invoices", {
      orgId: doc.orgId,
      sourceType: args.sourceType,
      sourceId: args.sourceId,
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
  },
});

async function paraMostrar(ctx: QueryCtx, f: Doc<"countelseg_invoices">) {
  return {
    _id: f._id,
    sourceType: f.sourceType,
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

/** La factura del documento en el ambiente actual (la más reciente). */
export const deDocumento = query({
  args: { orgId: v.id("organizations"), sourceId: v.string() },
  handler: async (ctx, { orgId, sourceId }) => {
    await requireOrgAccess(ctx, orgId);
    const row = await configDe(ctx, orgId);
    const facturas = await ctx.db
      .query("countelseg_invoices")
      .withIndex("by_source", (q) => q.eq("sourceId", sourceId).eq("ambiente", row?.ambiente ?? "PRUEBAS"))
      .collect();
    const ultima = facturas.filter((f) => f.orgId === orgId).at(-1);
    return ultima ? await paraMostrar(ctx, ultima) : null;
  },
});

export const porRevisar = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireOrgAccess(ctx, orgId);
    const row = await configDe(ctx, orgId);
    const facturas = await ctx.db.query("countelseg_invoices").withIndex("by_org", (q) => q.eq("orgId", orgId)).order("desc").take(200);
    const dudoso = (d: { estado: string; consultas: number; proximaAccionEn?: number; pdfId?: unknown }) =>
      d.estado === "INCIERTA" || d.estado === "ERROR" || (d.consultas >= MAX_CONSULTAS && !d.proximaAccionEn && !d.pdfId);
    const pendientes = [];
    for (const f of facturas) {
      if (f.ambiente !== (row?.ambiente ?? "PRUEBAS")) continue;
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
    if (nota.trim().length < 3) throw new ConvexError("Escribe qué revisaste.");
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
