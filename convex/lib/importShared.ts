/** Piezas comunes de las importaciones. Sin dependencias, para usarlas en el cliente y en el servidor. */

export const normalize = (text: string) =>
  text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Propone la columna de cada campo por el nombre de la cabecera, sin usar una columna dos veces. */
export function mapColumns<K extends string>(fields: readonly { key: K; aliases: readonly string[] }[], headers: string[]) {
  const names = headers.map(normalize);
  const used = new Set<number>();
  const mapping = {} as Record<K, number>;
  for (const field of fields) {
    const index = names.findIndex((name, i) => !used.has(i) && field.aliases.includes(name));
    mapping[field.key] = index;
    if (index >= 0) used.add(index);
  }
  return mapping;
}

/** Excel guarda cédulas y teléfonos como números y pierde el cero inicial. */
export function restoreZero(kind: "documentId" | "phone", value: string) {
  if (kind === "documentId") return /^(\d{9}|\d{12})$/.test(value) ? `0${value}` : value;
  return /^(9\d{8}|[2-7]\d{7})$/.test(value) ? `0${value}` : value;
}

/** Número dañado por Excel, del tipo 1,79E+12. */
export const isDamagedNumber = (value: string) => /^\d+([.,]\d+)?e\+?\d+$/i.test(value);
