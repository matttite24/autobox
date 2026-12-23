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

const compact = (value: string) => value.replace(/[^a-z0-9]/g, "");

/**
 * El criterio de búsqueda de toda la app: sin tildes ni mayúsculas, las palabras en cualquier orden y
 * sin importar guiones o puntos (la placa «PBA-1234» se encuentra con «pba1234»).
 */
export function searchMatcher(term: string | undefined | null) {
  const words = normalizeSearch(term)
    .split(" ")
    .filter(Boolean)
    .map((word) => ({ word, bare: compact(word) }));
  return (...fields: (string | number | undefined | null)[]) => {
    if (words.length === 0) return true;
    const texts = fields.filter((field) => field !== undefined && field !== null && field !== "").map((field) => normalizeSearch(String(field)));
    const text = texts.join(" ");
    const bare = texts.map(compact).join(" ");
    return words.every((w) => text.includes(w.word) || (w.bare.length > 1 && bare.includes(w.bare)));
  };
}
