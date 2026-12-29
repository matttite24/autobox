/** Envío y seguimiento. Las llamadas HTTP van en actions; el estado solo cambia en mutations. */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx } from "../_generated/server";
import { motivoDelError } from "./calculo";
import { clasificarCreacion, descargar, llamar, type ResultadoCreacion } from "./cliente";

const SEG = 1000;
const MIN = 60 * SEG;
export const MAX_CONSULTAS = 20;
export const AUTORIZADOS = ["AUTORIZADO", "ENVIADO", "ERROR_CORREO"];
const ESTADOS_API = ["PENDIENTE", "RECIBIDA", ...AUTORIZADOS, "ERROR"];

/** Espera progresiva: 30 s, 30 s, 1 min, 1 min, 2 min, 5 min, 15 min y luego cada hora. */
export const esperaConsulta = (n: number) => [30 * SEG, 30 * SEG, MIN, MIN, 2 * MIN, 5 * MIN, 15 * MIN][n] ?? 60 * MIN;

/**
 * Refleja el comprobante en la venta u orden para que no se edite ni se facture dos veces.
 * Una factura de PRUEBAS no tiene validez: no toca el documento.
 */
export async function marcarDocumento(ctx: MutationCtx, factura: Doc<"countelseg_invoices">) {
  if (factura.ambiente !== "PRODUCCION") return;
  const { estado } = factura;
  const facturacionStatus = estado === "RECHAZADA" ? ("error" as const) : ["EN_COLA", "ENVIANDO", "INCIERTA", "ERROR"].includes(estado) ? ("enviando" as const) : ("enviada" as const);
  const nombre = factura.cuentaNombre.split(" · ")[0];
  const facturacionLabel = AUTORIZADOS.includes(estado) ? `Facturado · ${nombre}` : estado === "INCIERTA" || estado === "ERROR" ? "Revisar factura" : "Factura en proceso";
  // Un rechazo no deja el documento atado a ninguna cuenta
  const cuenta = estado === "RECHAZADA" ? { facturacionCuentaId: undefined, facturacionCuenta: undefined } : { facturacionCuentaId: factura.cuentaId, facturacionCuenta: factura.cuentaNombre };
  if (factura.sourceType === "historica") {
    const historica = ctx.db.normalizeId("legacy_orders", factura.sourceId);
    if (historica && (await ctx.db.get(historica))) await ctx.db.patch(historica, { facturacionStatus, facturacionLabel, ...cuenta });
    return;
  }
  const id = factura.sourceType === "venta" ? ctx.db.normalizeId("sales", factura.sourceId) : ctx.db.normalizeId("work_orders", factura.sourceId);
  if (id && (await ctx.db.get(id))) await ctx.db.patch(id, { facturacionStatus, facturacionLabel, ...cuenta, updatedAt: Date.now() });
}

async function cambiar(ctx: MutationCtx, id: Id<"countelseg_invoices">, cambios: Partial<Doc<"countelseg_invoices">>) {
  await ctx.db.patch(id, cambios);
  await marcarDocumento(ctx, (await ctx.db.get(id))!);
}

/** Siempre las de la cuenta con la que se emitió, aunque ya esté quitada. */
export const credenciales = internalQuery({
  args: { cuentaId: v.id("billing_config") },
  handler: async (ctx, { cuentaId }) => {
    const config = await ctx.db.get(cuentaId);
    return config?.token ? { token: config.token, ambiente: config.ambiente } : null;
  },
});

/** Candado: solo una ejecución pasa de EN_COLA a ENVIANDO, así que hay un solo POST. */
export const reclamar = internalMutation({
  args: { id: v.id("countelseg_invoices") },
  handler: async (ctx, { id }) => {
    const factura = await ctx.db.get(id);
    if (!factura || factura.estado !== "EN_COLA") return null;
    const config = await ctx.db.get(factura.cuentaId);
    if (!config?.token || config.ambiente !== factura.ambiente) {
      // Nunca se envió: es seguro rechazarla
      await cambiar(ctx, id, { estado: "RECHAZADA", mensaje: "Cambió la configuración antes de enviarla. Vuelve a emitirla.", proximaAccionEn: undefined });
      return null;
    }
    await cambiar(ctx, id, { estado: "ENVIANDO", proximaAccionEn: Date.now() + 3 * MIN });
    return { token: config.token, payload: factura.payload, referencia: factura.referencia, ambiente: factura.ambiente };
  },
});

export const enviar = internalAction({
  args: { id: v.id("countelseg_invoices") },
  handler: async (ctx, { id }) => {
    const tarea = await ctx.runMutation(internal.countelseg.facturas.reclamar, { id });
    if (!tarea) return;
    const prueba = tarea.ambiente === "PRUEBAS";
    const body = JSON.parse(tarea.payload);
    // La referencia / Idempotency-Key en facturas solo está documentada para PRUEBAS
    const respuesta = await llamar(tarea.token, "POST", "/factura", {
      body: prueba ? { ...body, referencia: tarea.referencia } : body,
      idempotencyKey: prueba ? tarea.referencia : undefined,
    });
    await ctx.runMutation(internal.countelseg.facturas.guardarCreacion, {
      id,
      resultado: JSON.stringify(clasificarCreacion(respuesta, tarea.ambiente)),
    });
  },
});

export const guardarCreacion = internalMutation({
  args: { id: v.id("countelseg_invoices"), resultado: v.string() },
  handler: async (ctx, { id, resultado }) => {
    const factura = await ctx.db.get(id);
    // INCIERTA: el cron pudo marcarla antes de que llegara una respuesta tardía
    if (!factura || (factura.estado !== "ENVIANDO" && factura.estado !== "INCIERTA")) return;
    const r = JSON.parse(resultado) as ResultadoCreacion;
    if (r.clase !== "registrada") {
      await cambiar(ctx, id, {
        estado: r.clase === "rechazada" ? "RECHAZADA" : "INCIERTA",
        mensaje: r.clase === "rechazada" ? r.mensaje : r.motivo,
        ultimaRespuesta: resultado,
        proximaAccionEn: undefined,
      });
      return;
    }
    const d = r.datos;
    const texto = (valor: unknown) => (valor == null ? undefined : String(valor));
    const avisos: string[] = [];
    if (d.advertencia) avisos.push(String(d.advertencia));
    if (d.total != null && Math.abs(Number(d.total) - factura.totalEstimado) > 0.001) avisos.push(`El total de COUNTELSEG (${d.total}) no coincide con ${factura.totalEstimado}.`);
    if ((d.ambiente === "PRUEBAS") !== (factura.ambiente === "PRUEBAS")) avisos.push("ALERTA: el token no corresponde al ambiente elegido en Ajustes.");
    // La clave de acceso lleva el RUC emisor (dígitos 11 al 23): delata un token pegado en la cuenta equivocada
    const emisor = texto(d.clave_acceso)?.slice(10, 23);
    const cuenta = await ctx.db.get(factura.cuentaId);
    if (emisor?.length === 13 && cuenta && emisor !== cuenta.ruc) avisos.push(`ALERTA: se emitió con el RUC ${emisor}, no con el de «${cuenta.nombre}».`);
    await cambiar(ctx, id, {
      estado: "PENDIENTE",
      apiId: Number(d.id),
      serie: texto(d.serie),
      numero: texto(d.numero),
      claveAcceso: texto(d.clave_acceso),
      total: d.total == null ? undefined : Number(d.total),
      mensaje: avisos.join(" ") || undefined,
      ultimaRespuesta: JSON.stringify(d),
      proximaAccionEn: Date.now() + esperaConsulta(0),
    });
  },
});

/** La ejecuta un cron cada minuto. Es el único motor de seguimiento. */
export const procesarVencidas = internalMutation({
  args: {},
  handler: async (ctx) => {
    const ahora = Date.now();
    const vencidas = await ctx.db
      .query("countelseg_invoices")
      .withIndex("by_proxima_accion", (q) => q.gt("proximaAccionEn", 0).lte("proximaAccionEn", ahora))
      .take(20);
    for (const factura of vencidas) {
      if (factura.estado === "EN_COLA") {
        // El envío nunca arrancó: reagendar es seguro gracias a reclamar()
        await ctx.db.patch(factura._id, { proximaAccionEn: ahora + 2 * MIN });
        await ctx.scheduler.runAfter(0, internal.countelseg.facturas.enviar, { id: factura._id });
      } else if (factura.estado === "ENVIANDO") {
        await cambiar(ctx, factura._id, { estado: "INCIERTA", mensaje: "El envío se interrumpió sin respuesta.", proximaAccionEn: undefined });
      } else {
        const consultas = factura.consultas + 1;
        await ctx.db.patch(factura._id, { consultas, proximaAccionEn: consultas >= MAX_CONSULTAS ? undefined : ahora + esperaConsulta(consultas) });
        await ctx.scheduler.runAfter(0, internal.countelseg.facturas.consultar, { id: factura._id });
      }
    }
  },
});

export const porId = internalQuery({
  args: { id: v.id("countelseg_invoices") },
  handler: async (ctx, { id }) => await ctx.db.get(id),
});

export const consultar = internalAction({
  args: { id: v.id("countelseg_invoices") },
  handler: async (ctx, { id }) => {
    const factura = await ctx.runQuery(internal.countelseg.facturas.porId, { id });
    if (!factura?.apiId) return;
    const cred = await ctx.runQuery(internal.countelseg.facturas.credenciales, { cuentaId: factura.cuentaId });
    if (!cred || cred.ambiente !== factura.ambiente) return; // un ID de PRUEBAS no existe en PRODUCCION
    const r = await llamar(cred.token, "GET", `/factura/${factura.apiId}/estado`);
    if (r.tipo !== "http" || r.status !== 200 || !r.json) return; // el cron reintenta
    const descargarArchivos = await ctx.runMutation(internal.countelseg.facturas.guardarEstado, { id, respuesta: JSON.stringify(r.json) });
    if (!descargarArchivos) return;
    const [pdf, xml] = await Promise.all([
      descargar(cred.token, `/factura/${factura.apiId}/pdf`),
      descargar(cred.token, `/factura/${factura.apiId}/xml`),
    ]);
    if (!pdf || !xml) return;
    await ctx.runMutation(internal.countelseg.facturas.guardarArchivos, {
      id,
      pdfId: await ctx.storage.store(pdf),
      xmlId: await ctx.storage.store(xml),
    });
  },
});

/** Devuelve true si la factura está autorizada y faltan sus archivos. */
export const guardarEstado = internalMutation({
  args: { id: v.id("countelseg_invoices"), respuesta: v.string() },
  handler: async (ctx, { id, respuesta }) => {
    const factura = await ctx.db.get(id);
    if (!factura) return false;
    // El JSON de /estado no está documentado: confirmar los nombres en PRUEBAS
    const json = JSON.parse(respuesta);
    const estado = ESTADOS_API.find((e) => e === json.estado);
    if (!estado) {
      await ctx.db.patch(id, { ultimaRespuesta: respuesta });
      return false;
    }
    await cambiar(ctx, id, {
      estado: estado as Doc<"countelseg_invoices">["estado"],
      claveAcceso: json.clave_acceso ? String(json.clave_acceso) : factura.claveAcceso,
      mensaje: estado === "ERROR" ? motivoDelError(json) : factura.mensaje,
      ultimaRespuesta: respuesta,
      ...(estado === "ERROR" ? { proximaAccionEn: undefined } : {}),
    });
    return AUTORIZADOS.includes(estado) && !factura.pdfId;
  },
});

export const guardarArchivos = internalMutation({
  args: { id: v.id("countelseg_invoices"), pdfId: v.id("_storage"), xmlId: v.id("_storage") },
  handler: async (ctx, { id, pdfId, xmlId }) => {
    await ctx.db.patch(id, { pdfId, xmlId, proximaAccionEn: undefined });
  },
});
