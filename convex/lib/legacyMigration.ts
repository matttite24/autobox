/** Cálculos para pasar una orden del sistema anterior a una actual. */
import * as money from "./money";
import { normalizeSearch } from "./searchText";

/**
 * Los precios antiguos ya incluyen IVA y las órdenes actuales lo suman aparte: se separa,
 * y los centavos que se pierden al redondear se ajustan en una línea de cantidad 1.
 */
export function netLines(lines: { quantity: number; unitPrice: number }[], taxRate: number) {
  const net = (gross: number) => money.fromCents(Math.round((money.toCents(gross) * 100) / (100 + taxRate)));
  const result = lines.map((line) => {
    const unitPrice = net(line.unitPrice);
    return { unitPrice, total: money.mul(unitPrice, line.quantity) };
  });
  const gross = money.sum(lines.map((line) => money.mul(line.unitPrice, line.quantity)));
  const difference = money.sub(net(gross), money.sum(result.map((line) => line.total)));
  const index = lines.findIndex((line, i) => line.quantity === 1 && money.add(result[i].unitPrice, difference) >= 0);
  if (index >= 0 && !money.isZero(difference)) {
    const unitPrice = money.add(result[index].unitPrice, difference);
    result[index] = { unitPrice, total: unitPrice };
  }
  return result;
}

export const matchKey = (name: string) => normalizeSearch(name);

const words = (text: string) => new Set(normalizeSearch(text).split(/[^a-z0-9]+/).filter((word) => word.length > 1));

/** Busca los nombres más parecidos por palabras en común (1 = las mismas palabras). */
export function createSuggester<T>(candidates: T[], name: (candidate: T) => string) {
  const sizes: number[] = [];
  const index = new Map<string, number[]>();
  candidates.forEach((candidate, i) => {
    const set = words(name(candidate));
    sizes[i] = set.size;
    for (const word of set) {
      const list = index.get(word);
      if (list) list.push(i);
      else index.set(word, [i]);
    }
  });
  return (query: string, limit = 4) => {
    const set = words(query);
    const shared = new Map<number, number>();
    for (const word of set) for (const i of index.get(word) ?? []) shared.set(i, (shared.get(i) ?? 0) + 1);
    return [...shared]
      .map(([i, count]) => ({ candidate: candidates[i], score: (2 * count) / (set.size + sizes[i]) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  };
}

/** Líneas de una orden antigua listas para facturar (sus precios ya incluyen IVA). */
export function legacyInvoiceLines(items: { name: string; quantity: number; unitPrice: number }[], taxRate: number) {
  const net = netLines(items, taxRate);
  return items.map((item, i) => ({ description: item.name, quantity: item.quantity, ...net[i] }));
}
