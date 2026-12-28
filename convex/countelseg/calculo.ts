/** Funciones puras: de una venta u orden al JSON que pide COUNTELSEG. */
import { purchaseTotals } from "../lib/purchaseTax";
import { ecuadorDayStart } from "../lib/dates";
import * as money from "../lib/money";

/** Tarifa de IVA del taller → `codigo_iva` de la API. */
const CODIGO_IVA: Record<number, number> = { 0: 0, 5: 5, 15: 4 };
const FORMA_PAGO: Record<string, string> = { Efectivo: "01", Tarjeta: "19", Transferencia: "20" };
/** «Otros con utilización del sistema financiero»: lo habitual para lo que queda a crédito. */
const FORMA_PAGO_CREDITO = "20";
const diasHasta = (desde: number, hasta: number) => Math.max(1, Math.round((ecuadorDayStart(hasta) - ecuadorDayStart(desde)) / 86400000));
/** Sobre este monto el SRI exige identificar al comprador. */
export const LIMITE_CONSUMIDOR_FINAL = 50;

/** El motivo del SRI llega en `mensaje_sri`; `mensaje` queda de respaldo. */
export function motivoDelError(json: Record<string, unknown>) {
  const motivo = [json.mensaje_sri, json.mensaje].find(Boolean);
  if (!motivo) return "COUNTELSEG reporta un error. Revísala en su portal.";
  return typeof motivo === "string" ? motivo : JSON.stringify(motivo);
}

/** Convex corre en UTC. Ecuador continental es UTC-5 todo el año. */
export const fechaEcuador = (ms: number) => new Date(ms - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);

export type Linea = { description: string; quantity: number; unitPrice: number; total: number; codigo?: string; vat?: "iva" | "cero" };

/** Código estable para lo que no viene del almacén: la API crea el producto la primera vez. */
export function codigoDe(descripcion: string) {
  let hash = 5381;
  for (const letra of descripcion.trim().toLowerCase()) hash = ((hash * 33) ^ letra.charCodeAt(0)) >>> 0;
  return `SRV-${hash.toString(36).toUpperCase()}`;
}

export type Payload = ReturnType<typeof armarFactura>["payload"];

/** Lanza un Error con lo que hay que corregir. Los precios de la app no incluyen IVA. */
export function armarFactura(datos: {
  establecimiento: string;
  puntoEmision: string;
  ahora: number;
  tasaIva: number;
  cliente?: { name?: string; documentId?: string; email?: string; phone?: string; address?: string } | null;
  lineas: Linea[];
  pagos: { method: string; amount: number }[];
  /** Orden cerrada a crédito: lo que falta se factura a plazo, hasta esta fecha. */
  credito?: { dueDate: number };
  referencia: string;
}) {
  const codigoIva = CODIGO_IVA[datos.tasaIva];
  if (codigoIva === undefined) throw new Error("El IVA del taller debe ser 0, 5 o 15 % para facturar.");
  if (!/^\d{3}$/.test(datos.establecimiento) || !/^\d{3}$/.test(datos.puntoEmision)) {
    throw new Error("Configura el establecimiento y el punto de emisión (3 dígitos).");
  }
  if (datos.lineas.length === 0) throw new Error("No hay ítems para facturar.");

  const items = datos.lineas.map((linea) => {
    if (!(linea.quantity > 0) || linea.unitPrice < 0 || linea.total < 0) throw new Error(`Revisa cantidad y precio de «${linea.description}».`);
    const bruto = money.round(linea.unitPrice * linea.quantity);
    // Una rebaja en dólares se expresa en porcentaje; si el total supera al precio de lista, manda el total
    const conRebaja = bruto > 0 && linea.total <= bruto;
    return {
      codigo_principal: linea.codigo || codigoDe(linea.description),
      nombre: linea.description.trim(),
      precio: conRebaja ? linea.unitPrice : linea.total / linea.quantity,
      cantidad: linea.quantity,
      descuento: conRebaja ? Math.round((1 - linea.total / bruto) * 10000) / 100 : 0,
      codigo_iva: linea.vat === "cero" ? CODIGO_IVA[0] : codigoIva,
    };
  });
  const { total } = purchaseTotals(datos.lineas, datos.tasaIva);
  if (total <= 0) throw new Error("El total debe ser mayor a cero.");

  const escrito = datos.cliente?.documentId?.trim() ?? "";
  // Cédula o RUC con guiones, puntos o espacios: sin limpiarlos saldría como pasaporte
  const documento = /^[\d\s.-]+$/.test(escrito) ? escrito.replace(/\D/g, "") : escrito;
  const consumidorFinal = !documento || /^9{13}$/.test(documento);
  if (consumidorFinal && total > LIMITE_CONSUMIDOR_FINAL) {
    throw new Error(`Para montos superiores a $${LIMITE_CONSUMIDOR_FINAL} se requiere la cédula o RUC del cliente.`);
  }
  if (!consumidorFinal && /^\d+$/.test(documento) && documento.length !== 10 && documento.length !== 13) {
    throw new Error("La cédula debe tener 10 dígitos y el RUC 13.");
  }
  const tipo = consumidorFinal ? "07" : /^\d{13}$/.test(documento) ? "04" : /^\d{10}$/.test(documento) ? "05" : "06";

  const pagado = money.sum(datos.pagos.map((pago) => pago.amount));
  const saldo = money.sub(total, pagado);
  const aPlazo = Boolean(datos.credito) && money.compare(saldo, 0) > 0;
  if (!aPlazo && money.compare(pagado, total) !== 0) {
    throw new Error(`Los pagos ($${pagado.toFixed(2)}) deben sumar el total con IVA ($${total.toFixed(2)}).`);
  }

  const opcional = (clave: string, valor?: string) => (valor?.trim() ? { [clave]: valor.trim() } : {});
  return {
    total,
    consumidorFinal,
    payload: {
      establecimiento: datos.establecimiento,
      punto_emision: datos.puntoEmision,
      fecha: fechaEcuador(datos.ahora),
      cliente: {
        identificacion: consumidorFinal ? "9999999999999" : documento,
        tipo_identificacion: tipo,
        razon_social: consumidorFinal ? "CONSUMIDOR FINAL" : (datos.cliente?.name?.trim() ?? ""),
        ...(consumidorFinal ? {} : { ...opcional("correo", datos.cliente?.email), ...opcional("direccion", datos.cliente?.address), ...opcional("telefono", datos.cliente?.phone) }),
      },
      items,
      pagos: [
        ...datos.pagos.map((pago) => ({ forma_pago: FORMA_PAGO[pago.method] ?? "01", total: money.round(pago.amount), plazo: 0, tiempo: 1 })),
        // `plazo` en días. La unidad de `tiempo` no está documentada por COUNTELSEG: se envía 1, como al contado
        ...(aPlazo ? [{ forma_pago: FORMA_PAGO_CREDITO, total: saldo, plazo: diasHasta(datos.ahora, datos.credito!.dueDate), tiempo: 1 }] : []),
      ],
      observacion: datos.referencia,
    },
  };
}
