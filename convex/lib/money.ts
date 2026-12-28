/**
 * Dinero. Los montos se guardan como dólares con 2 decimales (p. ej. 43.7), pero NUNCA se calcula con
 * decimales: cada operación convierte a centavos enteros, calcula con enteros y vuelve a dólares.
 * Así 38 × 1.15 da exactamente 43.70 (y no 43.699999999999996) y dos montos iguales siempre son iguales.
 *
 * Reglas (única fuente de verdad; ver tests/money.test.ts):
 *   - Redondeo "mitad hacia arriba" en valor absoluto (0.005 → 0.01, -0.005 → -0.01).
 *   - El redondeo ocurre una sola vez por operación, sobre el resultado.
 *   - IVA y comisiones se calculan sobre el total de la línea o del documento, nunca sobre el precio unitario.
 *
 * Fuera de este archivo no debe haber `* 1.15`, `/ 100`, `.toFixed(2)` ni `parseFloat` sobre dinero.
 * Vive en `convex/lib` para que lo usen igual el servidor y la interfaz (`@convex/lib/money`).
 */

/** Tolerancia para el error binario al multiplicar por 100 (1.005 × 100 = 100.49999999999999). */
const EPSILON = 1e-7;

/** Redondea al entero más cercano; las mitades se alejan de cero. */
function roundHalfAway(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value) + EPSILON);
}

/** Dólares → centavos enteros. */
export function toCents(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return roundHalfAway(amount * 100);
}

/** Centavos enteros → dólares. */
export function fromCents(cents: number): number {
  return cents / 100;
}

/** Normaliza un monto a 2 decimales exactos. */
export function round(amount: number): number {
  return fromCents(toCents(amount));
}

/** Convierte lo que escribe el usuario ("12", "12.5", "12,50", "1,200", "$ 1,200.50") a un monto válido; vacío o inválido es 0. */
export function parse(input: string | number | null | undefined): number {
  if (typeof input === "number") return round(input);
  if (!input) return 0;
  const cleaned = input.replace(/[^\d.,-]/g, "");
  // Con coma y punto, el último es el decimal. Con solo coma: de tres en tres cifras son miles; si no, es el decimal
  if (/^-?[1-9]\d{0,2}(,\d{3})+$/.test(cleaned)) return round(Number(cleaned.replace(/,/g, "")));
  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");
  const normalized =
    lastComma > lastDot ? cleaned.replace(/\./g, "").replace(",", ".") : cleaned.replace(/,/g, "");
  const value = Number(normalized);
  return Number.isFinite(value) ? round(value) : 0;
}

/** Suma exacta. */
export function sum(amounts: readonly number[]): number {
  return fromCents(amounts.reduce((acc, amount) => acc + toCents(amount), 0));
}

export function add(a: number, b: number): number {
  return fromCents(toCents(a) + toCents(b));
}

export function sub(a: number, b: number): number {
  return fromCents(toCents(a) - toCents(b));
}

/** Importe × cantidad (p. ej. precio × 0.25 horas), redondeado una sola vez. */
export function mul(amount: number, quantity: number): number {
  return fromCents(roundHalfAway(toCents(amount) * quantity));
}

/** Porcentaje de un importe (p. ej. IVA 15%, comisión 2.5%), redondeado una sola vez. */
export function percent(amount: number, rate: number): number {
  return fromCents(roundHalfAway((toCents(amount) * rate) / 100));
}

/** Subtotal, impuesto y total de un importe con IVA (la tasa en porcentaje, p. ej. 15). */
export function withTax(subtotal: number, taxRate: number) {
  const base = round(subtotal);
  const tax = percent(base, taxRate);
  return { subtotal: base, tax, total: add(base, tax) };
}

/** Base sin impuesto de un importe que ya lo incluye (p. ej. 100 con IVA 15 = 86.96). */
export function withoutTax(total: number, taxRate: number): number {
  return fromCents(roundHalfAway((toCents(total) * 100) / (100 + taxRate)));
}

/** Precio de lista con un margen sobre el costo (p. ej. costo 30 + 20% = 36). */
export function markup(cost: number, marginRate: number): number {
  return add(cost, percent(cost, marginRate));
}

export function eq(a: number, b: number): boolean {
  return toCents(a) === toCents(b);
}

export function isZero(amount: number): boolean {
  return toCents(amount) === 0;
}

/** -1, 0 o 1 comparando a nivel de centavos. */
export function compare(a: number, b: number): -1 | 0 | 1 {
  const diff = toCents(a) - toCents(b);
  return diff < 0 ? -1 : diff > 0 ? 1 : 0;
}

/** Reparte un monto en partes iguales sin perder centavos: el resto se reparte de a 1 centavo. */
export function allocate(amount: number, parts: number): number[] {
  if (!Number.isInteger(parts) || parts < 1) return [];
  const cents = toCents(amount);
  const base = Math.trunc(cents / parts);
  const remainder = cents - base * parts;
  const step = Math.sign(cents) || 1;
  return Array.from({ length: parts }, (_, index) => fromCents(base + (index < Math.abs(remainder) ? step : 0)));
}

const currencyFormat = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const numberFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "$1,200.00". */
export function format(amount: number): string {
  return currencyFormat.format(round(amount));
}

/** "1,200.00" sin símbolo (para tablas o columnas con el signo aparte). */
export function formatPlain(amount: number): string {
  return numberFormat.format(round(amount));
}
