/** Minúsculas y sin acentos, para que "rotula" encuentre "Rótula". */
export function normalizeSearch(value: string | undefined | null): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Texto único donde busca el índice: nombre, SKU, código, descripción (y proveedor/ubicación en inventario). */
export function buildSearchText(fields: (string | undefined | null)[]): string {
  return normalizeSearch(fields.filter(Boolean).join(" "));
}

/** Todas las palabras del término deben aparecer en el texto (en cualquier orden). */
export function matchesAllWords(searchText: string, normalizedTerm: string): boolean {
  return normalizedTerm.split(" ").every((word) => searchText.includes(word));
}
