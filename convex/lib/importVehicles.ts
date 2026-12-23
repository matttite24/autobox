/** Reglas de la importación de vehículos: conciliar columnas, validar filas y encontrar al propietario. */
import { isDamagedNumber, mapColumns, normalize, restoreZero } from "./importShared";

export const VEHICLE_FIELDS = [
  { key: "plate", label: "Placa", required: true, aliases: ["placa", "matricula", "identificador", "plate", "codigo"] },
  { key: "make", label: "Marca", required: true, aliases: ["marca", "make", "fabricante"] },
  { key: "model", label: "Modelo", required: true, aliases: ["modelo", "model"] },
  { key: "version", label: "Versión", aliases: ["version", "variante", "version del modelo"] },
  { key: "ownerName", label: "Propietario", aliases: ["propietario", "cliente", "dueno", "nombre", "nombre del cliente", "nombre propietario", "owner"] },
  { key: "ownerDocument", label: "CI / RUC del propietario", aliases: ["documento", "cedula", "ruc", "ci", "identificacion", "cedula ruc", "ci ruc", "cedula propietario", "documento propietario"] },
  { key: "ownerPhone", label: "Teléfono del propietario", aliases: ["telefono", "celular", "movil", "telefono propietario", "contacto"] },
  { key: "year", label: "Año", aliases: ["ano", "anio", "year", "ano modelo"] },
  { key: "color", label: "Color", aliases: ["color"] },
  { key: "vin", label: "VIN / Chasis", aliases: ["vin", "chasis", "numero de chasis"] },
  { key: "serialNumber", label: "Número de serie", aliases: ["serie", "numero de serie", "serial"] },
  { key: "engineSize", label: "Cilindraje", aliases: ["cilindraje", "cilindrada", "motor", "engine"] },
  { key: "tireSize", label: "Medida de llanta", aliases: ["llanta", "llantas", "medida de llanta", "neumatico"] },
  { key: "mileage", label: "Kilometraje", aliases: ["kilometraje", "km", "kilometros", "recorrido", "mileage"] },
  { key: "nextMileage", label: "Próximo servicio (km)", aliases: ["proximo servicio", "proximo mantenimiento", "proximo km", "proximo cambio"] },
  { key: "pin", label: "PIN", aliases: ["pin", "codigo pin", "clave pin"] },
  { key: "notes", label: "Notas", aliases: ["notas", "nota", "observaciones", "observacion", "comentarios", "notes"] },
] as const;

export type VehicleFieldKey = (typeof VEHICLE_FIELDS)[number]["key"];
export type VehicleMapping = Record<VehicleFieldKey, number>;

export const autoMapVehicles = (headers: string[]): VehicleMapping => mapColumns(VEHICLE_FIELDS, headers);

export type ImportVehicle = {
  plate: string;
  make: string;
  model: string;
  version?: string;
  notes?: string;
  pin?: string;
  year?: number;
  color?: string;
  vin?: string;
  serialNumber?: string;
  engineSize?: string;
  tireSize?: string;
  mileage?: number;
  nextMileage?: number;
  ownerName?: string;
  ownerDocument?: string;
  ownerPhone?: string;
};

export type VehicleRow = {
  line: number;
  data: ImportVehicle;
  errors: string[];
  duplicateOf?: string;
  ownerLabel: string;
  /** Clave del propietario que se va a crear; sirve para contarlos sin repetir. */
  newOwner?: string;
};

export type OwnerCandidate = { name: string; documentId?: string };

/** La placa se compara sin espacios ni guiones: "ABC-1234" y "abc1234" son la misma. */
export const plateKey = (plate: string) => plate.toUpperCase().replace(/[^A-Z0-9Ñ]/g, "");

/**
 * Por CI/RUC primero. Por nombre solo si es inequívoco, y nunca contra alguien
 * que ya tiene un documento distinto al del archivo.
 */
export function findOwner<T extends OwnerCandidate>(people: T[], name?: string, document?: string): { owner?: T; ambiguous?: boolean } {
  const doc = document?.trim();
  if (doc) {
    const byDocument = people.find((p) => p.documentId?.trim() === doc);
    if (byDocument) return { owner: byDocument };
  }
  const key = name ? normalize(name) : "";
  if (!key) return {};
  const byName = people.filter((p) => normalize(p.name) === key && !(doc && p.documentId?.trim()));
  return byName.length > 1 ? { ambiguous: true } : { owner: byName[0] };
}

/** "45.000 km", "45,000" o "45000" → 45000. */
export function parseKm(value: string) {
  const digits = value.toLowerCase().replace(/kms?|\s/g, "").replace(/[.,](?=\d{3}(\D|$))/g, "");
  return /^\d+([.,]0+)?$/.test(digits) ? Number.parseInt(digits, 10) : undefined;
}

export function buildVehicles(
  rows: { line: number; cells: string[] }[],
  mapping: VehicleMapping,
  options: {
    createOwners: boolean;
    fixZeros: boolean;
    identifierLabel: string;
    people: OwnerCandidate[];
    vehicles: { plate: string; make: string; model: string }[];
  },
): VehicleRow[] {
  const byPlate = new Map(options.vehicles.map((v) => [plateKey(v.plate), `${v.make} ${v.model}`]));
  const seen = new Set<string>();
  // Los propietarios nuevos se reutilizan entre filas del mismo archivo
  const people: (OwnerCandidate & { key?: string })[] = [...options.people];

  return rows.map(({ line, cells }) => {
    const value = (key: VehicleFieldKey) => (mapping[key] >= 0 ? (cells[mapping[key]] ?? "").trim() : "");
    const text = (key: VehicleFieldKey) => value(key) || undefined;
    const errors: string[] = [];

    const plate = value("plate").toUpperCase();
    const key = plateKey(plate);
    const duplicateOf = key ? byPlate.get(key) : undefined;
    if (!key) errors.push(`Falta ${options.identifierLabel.toLowerCase()}`);
    else if (seen.has(key)) errors.push(`${options.identifierLabel} repetida en el archivo`);
    seen.add(key);

    const make = value("make");
    const model = value("model");
    // Al actualizar, una celda vacía conserva lo guardado
    if (!duplicateOf && !make) errors.push("Falta la marca");
    if (!duplicateOf && !model) errors.push("Falta el modelo");

    let year: number | undefined;
    if (value("year")) {
      year = Number(value("year"));
      if (!Number.isInteger(year) || year < 1900 || year > 2100) errors.push("Año no válido");
    }
    const km = (field: "mileage" | "nextMileage") => {
      if (!value(field)) return undefined;
      const parsed = parseKm(value(field));
      if (parsed === undefined) errors.push("Kilometraje no válido");
      return parsed;
    };
    const mileage = km("mileage");
    const nextMileage = km("nextMileage");

    const ownerName = value("ownerName");
    let ownerDocument = value("ownerDocument");
    let ownerPhone = value("ownerPhone");
    if (options.fixZeros) {
      ownerDocument = restoreZero("documentId", ownerDocument);
      ownerPhone = restoreZero("phone", ownerPhone);
    }
    if (isDamagedNumber(ownerDocument)) errors.push("CI/RUC dañado: formatea la columna como texto");

    const { owner, ambiguous } = findOwner(people, ownerName, ownerDocument);
    let ownerLabel = owner?.name ?? ownerName;
    let newOwner: string | undefined;
    if (ambiguous) errors.push("Hay varias personas con ese nombre: añade su CI/RUC");
    else if (owner) newOwner = owner.key;
    else if (ownerName || ownerDocument) {
      if (!options.createOwners) errors.push("El propietario no existe");
      else if (!ownerName) errors.push("No existe nadie con ese CI/RUC y falta el nombre");
      else {
        newOwner = ownerDocument || normalize(ownerName);
        // Solo si la fila se va a importar, para no prometer propietarios que no se crearán
        if (errors.length === 0) people.push({ name: ownerName, documentId: ownerDocument || undefined, key: newOwner });
      }
    } else if (!duplicateOf) errors.push("Falta el propietario");
    ownerLabel ||= "";

    return {
      line,
      errors,
      duplicateOf,
      ownerLabel,
      newOwner,
      data: {
        plate,
        make,
        model,
        version: text("version"),
        notes: text("notes"),
        pin: text("pin"),
        year,
        color: text("color"),
        vin: text("vin"),
        serialNumber: text("serialNumber"),
        engineSize: text("engineSize"),
        tireSize: text("tireSize"),
        mileage,
        nextMileage,
        ownerName: ownerName || undefined,
        ownerDocument: ownerDocument || undefined,
        ownerPhone: ownerPhone || undefined,
      },
    };
  });
}
