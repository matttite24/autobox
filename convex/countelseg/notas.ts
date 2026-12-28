/** Notas de crédito. Mismo patrón que las facturas; la referencia permite reenviar sin duplicar. */
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { action, internalAction, internalMutation, internalQuery, mutation, query, type QueryCtx } from "../_generated/server";
import { requireDocAccess, requireManagerDoc, requireOrgAccess } from "../access";
import { fechaEcuador, motivoDelError, type Payload } from "./calculo";
import { clasificarNota, descargar, llamar, type ResultadoCreacion } from "./cliente";
import { AUTORIZADOS, esperaConsulta, MAX_CONSULTAS } from "./facturas";

const MIN = 60 * 1000;
const ESTADOS_API = ["PENDIENTE", "RECIBIDA", ...AUTORIZADOS, "ERROR", "ANULADA"];
/** Mientras haya una así, no se permite otra sobre la misma factura. */
const ABIERTAS = ["EN_COLA", "ENVIANDO", "PENDIENTE", "RECIBIDA", "INCIERTA", "ERROR"];

type Nota = Doc<"countelseg_credit_notes">;

export type Disponible = {
  saldo?: number;
  puedeEmitir: boolean;
  lineas: { detalleId: number; nombre: string; cantidad: number }[];
};

const notasDe = (ctx: QueryCtx, invoiceId: Id<"countelseg_invoices">) =>
  ctx.db.query("countelseg_credit_notes").withIndex("by_invoice", (q) => q.eq("invoiceId", invoiceId)).collect();

/** La factura, con su token, solo si admite nota de crédito. Solo propietario y administradores. */
export const preparar = internalQuery({
  args: { invoiceId: v.id("countelseg_invoices") },
  handler: async (ctx, { invoiceId }) => {
    const { doc: factura } = await requireManagerDoc(ctx, "countelseg_invoices", invoiceId, "Solo el propietario o un administrador puede emitir notas de crédito.");
    const config = await ctx.db.get(factura.cuentaId);
    if (!config?.token || config.ambiente !== factura.ambiente) throw new ConvexError("El token configurado no es del ambiente de esta factura.");
    if (!AUTORIZADOS.includes(factura.estado) || !factura.apiId) throw new ConvexError("La factura todavía no está autorizada.");
    const payload = JSON.parse(factura.payload) as Payload;
    if (payload.cliente.tipo_identificacion === "07") {
      throw new ConvexError("Una factura a consumidor final no admite nota de crédito.");
    }
    const nombres = Object.fromEntries(payload.items.map((item) => [item.codigo_principal, item.nombre]));
    return { token: config.token, apiId: factura.apiId, nombres };
  },
});

async function consultarDisponible(token: string, apiId: number) {
  const r = await llamar(token, "GET", `/factura/${apiId}/nota-credito/disponible`);
  if (r.tipo !== "http" || r.status !== 200 || !r.json || !Array.isArray(r.json.lineas)) {
    const mensaje = r.tipo === "http" ? r.json?.mensaje : undefined;
    throw new ConvexError(mensaje ? String(mensaje) : "COUNTELSEG no respondió cuánto queda por acreditar. Inténtalo de nuevo.");
  }
  return r.json as {
    saldo_acreditable?: unknown;
    puede_emitir?: unknown;
    lineas: { detalle_id: unknown; codigo_principal?: unknown; cantidad_disponible: unknown }[];
    notas_credito?: { id?: unknown; referencia?: unknown }[];
  };
}

function resumir(json: Awaited<ReturnType<typeof consultarDisponible>>, nombres: Record<string, string>): Disponible {
  return {
    saldo: json.saldo_acreditable == null ? undefined : Number(json.saldo_acreditable),
    puedeEmitir: json.puede_emitir !== false,
    lineas: json.lineas.map((linea) => ({
      detalleId: Number(linea.detalle_id),
      nombre: nombres[String(linea.codigo_principal)] ?? String(linea.codigo_principal ?? "Ítem"),
      cantidad: Number(linea.cantidad_disponible),
    })),
  };
}

export const disponible = action({
  args: { invoiceId: v.id("countelseg_invoices") },
  handler: async (ctx, { invoiceId }): Promise<Disponible> => {
    const { token, apiId, nombres } = await ctx.runQuery(internal.countelseg.notas.preparar, { invoiceId });
    return resumir(await consultarDisponible(token, apiId), nombres);
  },
});

const lineas = v.array(v.object({ detalleId: v.number(), cantidad: v.number() }));
const devuelto = v.array(v.object({ nombre: v.string(), cantidad: v.number() }));

export const emitir = action({
  args: { invoiceId: v.id("countelseg_invoices"), motivo: v.string(), devolucionTotal: v.boolean(), lineas },
  handler: async (ctx, args): Promise<Id<"countelseg_credit_notes">> => {
    const motivo = args.motivo.trim();
    if (motivo.length < 3 || motivo.length > 300) throw new ConvexError("El motivo debe tener entre 3 y 300 caracteres.");
    const { token, apiId, nombres } = await ctx.runQuery(internal.countelseg.notas.preparar, { invoiceId: args.invoiceId });
    // Se consulta antes de cada devolución: las cantidades no se confían al navegador
    const saldo = resumir(await consultarDisponible(token, apiId), nombres);
    if (!saldo.puedeEmitir) throw new ConvexError("Esta factura ya no admite notas de crédito.");
    if (!args.devolucionTotal) {
      if (args.lineas.length === 0 || args.lineas.length > 300) throw new ConvexError("Indica qué cantidades se devuelven.");
      for (const pedida of args.lineas) {
        const linea = saldo.lineas.find((l) => l.detalleId === pedida.detalleId);
        if (!linea || !(pedida.cantidad > 0) || pedida.cantidad > linea.cantidad) {
          throw new ConvexError(`La cantidad de «${linea?.nombre ?? "un ítem"}» supera lo que queda por devolver.`);
        }
      }
      if (new Set(args.lineas.map((l) => l.detalleId)).size !== args.lineas.length) throw new ConvexError("Hay un ítem repetido.");
    }
    const pedidas = args.devolucionTotal ? saldo.lineas.map((l) => ({ detalleId: l.detalleId, cantidad: l.cantidad })) : args.lineas;
    const resumen = pedidas
      .filter((p) => p.cantidad > 0)
      .map((p) => ({ nombre: saldo.lineas.find((l) => l.detalleId === p.detalleId)!.nombre, cantidad: p.cantidad }));
    return await ctx.runMutation(internal.countelseg.notas.encolar, { ...args, motivo, devuelto: resumen });
  },
});

export const encolar = internalMutation({
  args: { invoiceId: v.id("countelseg_invoices"), motivo: v.string(), devolucionTotal: v.boolean(), lineas, devuelto },
  handler: async (ctx, { invoiceId, motivo, devolucionTotal, lineas, devuelto }) => {
    const factura = (await ctx.db.get(invoiceId))!;
    const previas = await notasDe(ctx, invoiceId);
    if (previas.some((n) => ABIERTAS.includes(n.estado))) throw new ConvexError("Ya hay una nota de crédito en proceso para esta factura.");
    const original = JSON.parse(factura.payload) as Payload;
    const referencia = `NC-${factura.referencia}-${previas.length + 1}`.slice(-64);
    const now = Date.now();
    const id = await ctx.db.insert("countelseg_credit_notes", {
      orgId: factura.orgId,
      invoiceId,
      ambiente: factura.ambiente,
      referencia,
      estado: "EN_COLA",
      motivo,
      devuelto,
      payload: JSON.stringify({
        factura_id: factura.apiId,
        motivo,
        referencia,
        fecha: fechaEcuador(now),
        establecimiento: original.establecimiento,
        punto_emision: original.punto_emision,
        ...(devolucionTotal ? { devolucion_total: true } : { items: lineas.map((l) => ({ detalle_id: l.detalleId, cantidad: l.cantidad })) }),
      }),
      consultas: 0,
      proximaAccionEn: now + 2 * MIN,
      createdAt: now,
    });
    await ctx.scheduler.runAfter(0, internal.countelseg.notas.enviar, { id });
    return id;
  },
});

/** Candado contra el doble envío. */
export const reclamar = internalMutation({
  args: { id: v.id("countelseg_credit_notes") },
  handler: async (ctx, { id }) => {
    const nota = await ctx.db.get(id);
    if (!nota || nota.estado !== "EN_COLA") return null;
    const factura = await ctx.db.get(nota.invoiceId);
    const config = factura && (await ctx.db.get(factura.cuentaId));
    if (!config?.token || config.ambiente !== nota.ambiente) {
      await ctx.db.patch(id, { estado: "RECHAZADA", mensaje: "Cambió la configuración antes de enviarla. Vuelve a emitirla.", proximaAccionEn: undefined });
      return null;
    }
    await ctx.db.patch(id, { estado: "ENVIANDO", proximaAccionEn: Date.now() + 3 * MIN });
    return { token: config.token, payload: nota.payload, referencia: nota.referencia, ambiente: nota.ambiente };
  },
});

export const enviar = internalAction({
  args: { id: v.id("countelseg_credit_notes") },
  handler: async (ctx, { id }) => {
    const tarea = await ctx.runMutation(internal.countelseg.notas.reclamar, { id });
    if (!tarea) return;
    const respuesta = await llamar(tarea.token, "POST", "/nota-credito", { body: JSON.parse(tarea.payload), idempotencyKey: tarea.referencia });
    await ctx.runMutation(internal.countelseg.notas.guardarCreacion, { id, resultado: JSON.stringify(clasificarNota(respuesta, tarea.ambiente)) });
  },
});

export const guardarCreacion = internalMutation({
  args: { id: v.id("countelseg_credit_notes"), resultado: v.string() },
  handler: async (ctx, { id, resultado }) => {
    const nota = await ctx.db.get(id);
    if (!nota || (nota.estado !== "ENVIANDO" && nota.estado !== "INCIERTA")) return;
    const r = JSON.parse(resultado) as ResultadoCreacion;
    if (r.clase !== "registrada") {
      await ctx.db.patch(id, {
        estado: r.clase === "rechazada" ? "RECHAZADA" : "INCIERTA",
        mensaje: r.clase === "rechazada" ? r.mensaje : r.motivo,
        ultimaRespuesta: resultado,
        proximaAccionEn: undefined,
      });
      return;
    }
    const d = r.datos;
    const texto = (valor: unknown) => (valor == null ? undefined : String(valor));
    await ctx.db.patch(id, {
      estado: "PENDIENTE",
      apiId: Number(d.id),
      serie: texto(d.serie),
      numero: texto(d.numero),
      claveAcceso: texto(d.clave_acceso),
      total: d.total == null ? undefined : Number(d.total),
      mensaje: texto(d.advertencia),
      ultimaRespuesta: JSON.stringify(d),
      consultas: 0,
      proximaAccionEn: Date.now() + esperaConsulta(0),
    });
  },
});

export const procesarVencidas = internalMutation({
  args: {},
  handler: async (ctx) => {
    const ahora = Date.now();
    const vencidas = await ctx.db
      .query("countelseg_credit_notes")
      .withIndex("by_proxima_accion", (q) => q.gt("proximaAccionEn", 0).lte("proximaAccionEn", ahora))
      .take(20);
    for (const nota of vencidas) {
      if (nota.estado === "EN_COLA") {
        await ctx.db.patch(nota._id, { proximaAccionEn: ahora + 2 * MIN });
        await ctx.scheduler.runAfter(0, internal.countelseg.notas.enviar, { id: nota._id });
      } else if (nota.estado === "ENVIANDO") {
        await ctx.db.patch(nota._id, { estado: "INCIERTA", mensaje: "El envío se interrumpió sin respuesta.", proximaAccionEn: undefined });
      } else {
        const consultas = nota.consultas + 1;
        await ctx.db.patch(nota._id, { consultas, proximaAccionEn: consultas >= MAX_CONSULTAS ? undefined : ahora + esperaConsulta(consultas) });
        await ctx.scheduler.runAfter(0, internal.countelseg.notas.consultar, { id: nota._id });
      }
    }
  },
});

export const porId = internalQuery({
  args: { id: v.id("countelseg_credit_notes") },
  handler: async (ctx, { id }) => await ctx.db.get(id),
});

export const consultar = internalAction({
  args: { id: v.id("countelseg_credit_notes") },
  handler: async (ctx, { id }) => {
    const nota = await ctx.runQuery(internal.countelseg.notas.porId, { id });
    if (!nota?.apiId) return;
    const factura = await ctx.runQuery(internal.countelseg.facturas.porId, { id: nota.invoiceId });
    if (!factura) return;
    const cred = await ctx.runQuery(internal.countelseg.facturas.credenciales, { cuentaId: factura.cuentaId });
    if (!cred || cred.ambiente !== nota.ambiente) return;
    const r = await llamar(cred.token, "GET", `/nota-credito/${nota.apiId}`);
    if (r.tipo !== "http" || r.status !== 200 || !r.json) return; // el cron reintenta
    const faltan = await ctx.runMutation(internal.countelseg.notas.guardarEstado, { id, respuesta: JSON.stringify(r.json) });
    if (!faltan) return;
    const [pdf, xml] = await Promise.all([
      descargar(cred.token, `/nota-credito/${nota.apiId}/pdf`),
      descargar(cred.token, `/nota-credito/${nota.apiId}/xml`),
    ]);
    if (!pdf || !xml) return;
    await ctx.runMutation(internal.countelseg.notas.guardarArchivos, { id, pdfId: await ctx.storage.store(pdf), xmlId: await ctx.storage.store(xml) });
  },
});

/** Devuelve true si está autorizada y faltan sus archivos. */
export const guardarEstado = internalMutation({
  args: { id: v.id("countelseg_credit_notes"), respuesta: v.string() },
  handler: async (ctx, { id, respuesta }) => {
    const nota = await ctx.db.get(id);
    if (!nota) return false;
    // El JSON de la consulta no está documentado: confirmar los nombres en PRUEBAS
    const json = JSON.parse(respuesta);
    const estado = ESTADOS_API.find((e) => e === json.estado);
    if (!estado) {
      await ctx.db.patch(id, { ultimaRespuesta: respuesta });
      return false;
    }
    await ctx.db.patch(id, {
      estado: estado as Nota["estado"],
      claveAcceso: json.clave_acceso ? String(json.clave_acceso) : nota.claveAcceso,
      mensaje: estado === "ERROR" ? motivoDelError(json) : nota.mensaje,
      ultimaRespuesta: respuesta,
      ...(estado === "ERROR" || estado === "ANULADA" ? { proximaAccionEn: undefined } : {}),
    });
    return AUTORIZADOS.includes(estado) && !nota.pdfId;
  },
});

export const guardarArchivos = internalMutation({
  args: { id: v.id("countelseg_credit_notes"), pdfId: v.id("_storage"), xmlId: v.id("_storage") },
  handler: async (ctx, { id, pdfId, xmlId }) => {
    await ctx.db.patch(id, { pdfId, xmlId, proximaAccionEn: undefined });
  },
});

export const deFactura = query({
  args: { invoiceId: v.id("countelseg_invoices") },
  handler: async (ctx, { invoiceId }) => {
    const factura = await ctx.db.get(invoiceId);
    if (!factura) return [];
    await requireOrgAccess(ctx, factura.orgId);
    return await Promise.all(
      (await notasDe(ctx, invoiceId)).map(async (nota) => ({
        _id: nota._id,
        estado: nota.estado,
        motivo: nota.motivo,
        devuelto: nota.devuelto,
        // Una nota rechazada o anulada no devolvió nada
        porRevisar: !nota.revisada && nota.estado !== "RECHAZADA" && nota.estado !== "ANULADA",
        numero: nota.numero ? `${nota.serie ?? ""}-${nota.numero}` : undefined,
        total: nota.total,
        mensaje: nota.mensaje,
        apiId: nota.apiId,
        pdfUrl: nota.pdfId ? await ctx.storage.getUrl(nota.pdfId) : null,
        xmlUrl: nota.xmlId ? await ctx.storage.getUrl(nota.xmlId) : null,
      })),
    );
  },
});

export const marcarRevisada = mutation({
  args: { id: v.id("countelseg_credit_notes") },
  handler: async (ctx, { id }) => {
    const { access } = await requireManagerDoc(ctx, "countelseg_credit_notes", id);
    await ctx.db.patch(id, { revisada: { userId: access.userId, at: Date.now() } });
  },
});

export const consultarAhora = mutation({
  args: { id: v.id("countelseg_credit_notes") },
  handler: async (ctx, { id }) => {
    const { doc } = await requireDocAccess(ctx, "countelseg_credit_notes", id);
    if (!doc.apiId) throw new ConvexError("Todavía no tiene número de registro en COUNTELSEG.");
    await ctx.db.patch(id, { consultas: 0, proximaAccionEn: Date.now() + 30 * 1000 });
    await ctx.scheduler.runAfter(0, internal.countelseg.notas.consultar, { id });
  },
});

export const dudosa = internalQuery({
  args: { id: v.id("countelseg_credit_notes") },
  handler: async (ctx, { id }) => {
    const { doc, access } = await requireDocAccess(ctx, "countelseg_credit_notes", id);
    if (access.membership.role !== "owner") throw new ConvexError("Solo el propietario puede hacer esto.");
    if (doc.estado !== "INCIERTA") throw new ConvexError("Solo se verifica una nota dudosa.");
    return doc;
  },
});

export const resolver = internalMutation({
  args: { id: v.id("countelseg_credit_notes"), apiId: v.optional(v.number()) },
  handler: async (ctx, { id, apiId }) => {
    const nota = await ctx.db.get(id);
    if (!nota || nota.estado !== "INCIERTA") return;
    if (apiId !== undefined) {
      await ctx.db.patch(id, { estado: "PENDIENTE", apiId, mensaje: undefined, consultas: 0, proximaAccionEn: Date.now() });
      await ctx.scheduler.runAfter(0, internal.countelseg.notas.consultar, { id });
    } else {
      // Mismo cuerpo y misma referencia: si ya existía, COUNTELSEG la devuelve sin duplicarla
      await ctx.db.patch(id, { estado: "EN_COLA", mensaje: undefined, proximaAccionEn: Date.now() + 2 * MIN });
      await ctx.scheduler.runAfter(0, internal.countelseg.notas.enviar, { id });
    }
  },
});

/** Busca la nota dudosa en COUNTELSEG: la enlaza si está y la reenvía solo si consta que no está. */
export const verificar = action({
  args: { id: v.id("countelseg_credit_notes") },
  handler: async (ctx, { id }): Promise<void> => {
    const nota = await ctx.runQuery(internal.countelseg.notas.dudosa, { id });
    const { token, apiId } = await ctx.runQuery(internal.countelseg.notas.preparar, { invoiceId: nota.invoiceId });
    const registradas = (await consultarDisponible(token, apiId)).notas_credito;
    const propia = registradas?.find((r) => r.referencia === nota.referencia && r.id != null);
    if (!propia && (!registradas || registradas.some((r) => !r.referencia))) {
      throw new ConvexError("No se puede saber si ya se registró. Revísala en COUNTELSEG y descártala solo si no aparece.");
    }
    await ctx.runMutation(internal.countelseg.notas.resolver, { id, apiId: propia ? Number(propia.id) : undefined });
  },
});

export const descartar = mutation({
  args: { id: v.id("countelseg_credit_notes"), nota: v.string() },
  handler: async (ctx, { id, nota }) => {
    const { doc, access } = await requireDocAccess(ctx, "countelseg_credit_notes", id);
    if (access.membership.role !== "owner") throw new ConvexError("Solo el propietario puede hacer esto.");
    if (doc.estado !== "INCIERTA" && doc.estado !== "ERROR") throw new ConvexError("Solo se descarta una nota que requiere revisión.");
    if (nota.trim().length < 3) throw new ConvexError("Describe la verificación realizada.");
    await ctx.db.patch(id, {
      estado: "RECHAZADA",
      mensaje: `Descartada: ${nota.trim()}`,
      resolucion: { userId: access.userId, at: Date.now(), nota: nota.trim() },
      proximaAccionEn: undefined,
    });
  },
});
