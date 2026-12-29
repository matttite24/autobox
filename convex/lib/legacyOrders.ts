/** Órdenes del sistema anterior: lectura del archivo «Órdenes creadas» y enlace con clientes y vehículos. */
import { normalize } from "./importShared";

export type LegacyItem = { kind: "service" | "part"; name: string; quantity: number; unit: string; unitPrice: number };

export type LegacyOrder = {
  number: string;
  date: number;
  completedAt?: number;
  status: string;
  closed: boolean;
  type?: string;
  customerName: string;
  customerPhone?: string;
  plate: string;
  serial?: string;
  make?: string;
  model?: string;
  mileage?: number;
  total: number;
  paid: number;
  items: LegacyItem[];
  reason?: string;
  notes?: string;
  contract?: string;
};

/** El archivo repite nombres de cabecera, así que las columnas se leen por posición y se comprueban. */
const COLUMNS = {
  date: [0, "Creado en"], number: [2, "Orden #"], type: [3, "Tipo de orden"], status: [4, "Estado"], customer: [5, "Nombre del cliente"],
  phone: [6, "Teléfono del cliente"], make: [10, "Marca de activos"], model: [11, "Modelo de activos"], serial: [13, "Número de serie"],
  paid: [15, "Pagado"], completed: [16, "Completado en"], total: [22, "Suma"], specialist: [23, "Notas del especialista"],
  services: [24, "Servicios/Obras"], products: [25, "Productos"], manager: [31, "Notas del gerente"], failure: [35, "Mal funcionamiento"],
  mileage: [47, "Kilometraje"], plate: [66, "Número de placa"],
} as const;
/** Datos de contratos institucionales. */
const CONTRACT = [48, 49, 50, 51, 52, 53, 54, 56];
const CLOSED = ["listo", "entrega"];

/** Las terminadas del sistema anterior: las únicas que se pueden facturar. */
export const isReady = (status: string) => status.trim().toLowerCase() === "listo";

const text = (value: unknown) => (value === null || value === undefined ? "" : String(value).trim());
/** Acepta «1234.50», «1,234.50» y números. */
const amount = (value: unknown) => (typeof value === "number" ? value : Number(text(value).replace(/,/g, "")) || 0);

/** Las fechas vienen sin zona: son hora de Ecuador (UTC-5). Admite fecha de Excel, número de serie o «dd.mm.aaaa hh:mm». */
export function ecuadorTime(value: unknown): number | undefined {
  const offset = 5 * 60 * 60 * 1000;
  if (value instanceof Date) return value.getTime() + offset;
  if (typeof value === "number" && value > 0) return Math.round((value - 25569) * 86_400_000) + offset;
  const match = text(value).match(/^(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (!match) return undefined;
  const [, a, month, b, hour = "0", minute = "0"] = match;
  const [year, day] = a.length === 4 ? [a, b] : [b, a];
  return Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute)) + offset;
}

/** «NOMBRE - CANTIDAD UNIDAD - PRECIO $»: la cantidad usa coma decimal y los nombres traen guiones y saltos de línea. */
const ITEM = /([\s\S]+?) - (-?[\d.,]+) ([^\d\s-]+\.?) - (-?[\d.,]+) \$\s*(?:\n|$)/g;

export function parseItems(cell: unknown, kind: LegacyItem["kind"]): { items: LegacyItem[]; leftover: string } {
  const source = text(cell).replace(/\r/g, "");
  if (!source) return { items: [], leftover: "" };
  const items = [...`${source}\n`.matchAll(ITEM)].map((m) => ({
    kind,
    name: m[1].replace(/\s+/g, " ").trim(),
    quantity: Number(m[2].replace(",", ".")),
    unit: m[3],
    unitPrice: Number(m[4].replace(/,/g, "")),
  }));
  return { items, leftover: `${source}\n`.replace(ITEM, "").trim() };
}

export function parseLegacyOrders(rows: unknown[][]) {
  const header = rows[0] ?? [];
  const wrong = Object.values(COLUMNS).find(([index, name]) => normalize(text(header[index])) !== normalize(name));
  if (wrong) throw new Error(`Este no parece el archivo de órdenes: falta la columna «${wrong[1]}».`);

  const orders: LegacyOrder[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  rows.slice(1).forEach((row, i) => {
    const cell = (key: keyof typeof COLUMNS) => row[COLUMNS[key][0]];
    const number = text(cell("number"));
    if (!number && row.every((value) => !text(value))) return;
    const date = ecuadorTime(cell("date"));
    if (!number || date === undefined) return void problems.push(`Fila ${i + 2}: sin número o fecha de orden.`);
    if (seen.has(number)) return void problems.push(`Fila ${i + 2}: ${number} está repetida.`);
    seen.add(number);

    const services = parseItems(cell("services"), "service");
    const products = parseItems(cell("products"), "part");
    // Lo que no se pudo separar en líneas se conserva como nota, para no perderlo
    const notes = [text(cell("specialist")), text(cell("manager")), services.leftover, products.leftover].filter(Boolean).join("\n");
    const contract = CONTRACT.map((index) => (text(row[index]) ? `${text(header[index])}: ${text(row[index])}` : "")).filter(Boolean).join("\n");
    const status = text(cell("status"));
    const optional = (value: string) => value || undefined;
    orders.push({
      number,
      date,
      completedAt: ecuadorTime(cell("completed")),
      status,
      closed: CLOSED.includes(normalize(status)),
      type: optional(text(cell("type"))),
      customerName: text(cell("customer")),
      customerPhone: optional(text(cell("phone"))),
      plate: text(cell("plate")),
      serial: optional(text(cell("serial"))),
      make: optional(text(cell("make"))),
      model: optional(text(cell("model"))),
      mileage: amount(cell("mileage")) || undefined,
      total: amount(cell("total")),
      paid: amount(cell("paid")),
      items: [...services.items, ...products.items],
      reason: optional(text(cell("failure"))),
      notes: optional(notes),
      contract: optional(contract),
    });
  });
  return { orders, problems };
}

export type LinkClient = { _id: string; name: string; phone?: string };
export type LinkVehicle = { _id: string; plate: string; make: string; model: string; vin?: string; serialNumber?: string; clientId?: string; pendingOwner?: string };

const key = (value: string | undefined) => normalize(value ?? "").replace(/ /g, "");
const digits = (value: string | undefined) => (value ?? "").replace(/\D/g, "").slice(-9);

function index<T>(list: T[], keyOf: (item: T) => (string | undefined)[]) {
  const map = new Map<string, T[]>();
  for (const item of list) {
    for (const k of new Set(keyOf(item))) if (k) map.set(k, [...(map.get(k) ?? []), item]);
  }
  return map;
}

/** Devuelve una función que busca el vehículo y el cliente de una orden. Ante la duda no enlaza. */
export function linker<C extends LinkClient, V extends LinkVehicle>(clients: C[], vehicles: V[]) {
  const byName = index(clients, (c) => [key(c.name)]);
  const byPhone = index(clients, (c) => [digits(c.phone)]);
  const byPlate = index(vehicles, (v) => [key(v.plate)]);
  const bySerial = index(vehicles, (v) => [key(v.vin), key(v.serialNumber)]);
  const byModel = index(vehicles, (v) => [`${key(v.make)}|${key(v.model)}`]);

  return (order: Pick<LegacyOrder, "customerName" | "customerPhone" | "plate" | "serial" | "make" | "model">) => {
    const named = byName.get(key(order.customerName)) ?? [];
    const namedIds = new Set(named.map((c) => c._id));
    const owns = (v: V) => (v.clientId ? namedIds.has(v.clientId) : key(v.pendingOwner) === key(order.customerName));

    let candidates = byPlate.get(key(order.plate)) ?? bySerial.get(key(order.serial)) ?? [];
    if (candidates.length > 1 && candidates.some(owns)) candidates = candidates.filter(owns);
    // Sin placa en el sistema nuevo: misma marca, modelo y propietario
    if (candidates.length === 0) candidates = (byModel.get(`${key(order.make)}|${key(order.model)}`) ?? []).filter(owns);
    const vehicle = candidates.length === 1 ? candidates[0] : undefined;

    const phone = digits(order.customerPhone);
    let matches = named;
    if (matches.length > 1) matches = matches.filter((c) => phone && digits(c.phone) === phone);
    if (matches.length !== 1 && vehicle?.clientId && namedIds.has(vehicle.clientId)) matches = named.filter((c) => c._id === vehicle.clientId);
    if (named.length === 0 && phone.length >= 7) matches = byPhone.get(phone) ?? [];
    return { client: matches.length === 1 ? matches[0] : undefined, vehicle };
  };
}
