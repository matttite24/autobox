/** Único lugar que conoce la URL de COUNTELSEG. El token es de cada taller y nunca llega al navegador. */
const BASE_URL = "https://facturacion.countelseg.com/api";
const TIMEOUT_MS = 45_000;

export type Ambiente = "PRUEBAS" | "PRODUCCION";

export type Respuesta =
  | { tipo: "http"; status: number; json: Record<string, unknown> | null }
  | { tipo: "sin_respuesta"; motivo: string }; // timeout o corte de red

async function pedir(url: string, init: RequestInit) {
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: control.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function llamar(
  token: string,
  metodo: "GET" | "POST",
  ruta: string,
  opciones: { body?: unknown; idempotencyKey?: string } = {},
): Promise<Respuesta> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  if (opciones.body !== undefined) headers["Content-Type"] = "application/json";
  if (opciones.idempotencyKey) headers["Idempotency-Key"] = opciones.idempotencyKey;
  try {
    const res = await pedir(`${BASE_URL}${ruta}`, {
      method: metodo,
      headers,
      body: opciones.body === undefined ? undefined : JSON.stringify(opciones.body),
    });
    const texto = await res.text();
    let json: Record<string, unknown> | null = null;
    try {
      json = JSON.parse(texto);
    } catch {
      // Respuesta no JSON (p. ej. HTML de un proxy)
    }
    return { tipo: "http", status: res.status, json };
  } catch (error) {
    return { tipo: "sin_respuesta", motivo: error instanceof Error ? error.message : "Sin respuesta" };
  }
}

/** PDF o XML; null si todavía no está disponible (403) o falla la descarga. */
export async function descargar(token: string, ruta: string): Promise<Blob | null> {
  try {
    const res = await pedir(`${BASE_URL}${ruta}`, { headers: { Authorization: `Bearer ${token}` } });
    return res.ok ? await res.blob() : null;
  } catch {
    return null;
  }
}

export type ResultadoCreacion =
  | { clase: "registrada"; datos: Record<string, unknown> }
  | { clase: "rechazada"; mensaje: string }
  | { clase: "incierta"; motivo: string };

/** Notas de crédito: 409 puede ser «referencia en proceso», así que también queda INCIERTA. */
export function clasificarNota(r: Respuesta, ambiente: Ambiente): ResultadoCreacion {
  if (r.tipo === "sin_respuesta") return { clase: "incierta", motivo: r.motivo };
  const { status, json } = r;
  const mensaje = String(json?.mensaje ?? `HTTP ${status}`);
  if ((status === 200 || status === 202) && json && json.result !== "fail" && json.id != null) return { clase: "registrada", datos: json };
  const rechazos = ambiente === "PRUEBAS" ? [401, 404, 422, 503] : [401, 404, 422];
  return rechazos.includes(status) ? { clase: "rechazada", mensaje } : { clase: "incierta", motivo: mensaje };
}

/** Regla central: ante la duda, INCIERTA. El POST nunca se repite solo. */
export function clasificarCreacion(r: Respuesta, ambiente: Ambiente): ResultadoCreacion {
  if (r.tipo === "sin_respuesta") return { clase: "incierta", motivo: r.motivo };
  const { status, json } = r;
  const mensaje = String(json?.mensaje ?? `HTTP ${status}`);
  if ((status === 200 || status === 202) && json?.result === "ok" && json.id != null) return { clase: "registrada", datos: json };
  const rechazos = ambiente === "PRUEBAS" ? [400, 401, 409, 422, 503] : [400, 401, 409, 422];
  return rechazos.includes(status) ? { clase: "rechazada", mensaje } : { clase: "incierta", motivo: mensaje };
}
