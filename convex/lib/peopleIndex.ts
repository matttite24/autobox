/**
 * Índice de personas. Un índice de Convex no mira dentro de `roles` ni encuentra trozos de palabra, así que cada persona tiene
 * aquí una fila con sus roles y su texto de búsqueda (también las placas de sus vehículos). Con eso los selectores leen
 * solo a los proveedores, a los técnicos o a quienes coinciden, y no la lista entera.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { bareText, hasWord, partsOf, wordPieces, wordsOf } from "./inventorySearch";
import { effectiveRoles, type ClientRole } from "./roles";
import { normalizeSearch } from "./searchText";

type Read = Pick<QueryCtx, "db">;
type Write = Pick<MutationCtx, "db">;

const MAX_PLATES = 200;
const FLAG = { Cliente: "cliente", Proveedor: "proveedor", Trabajador: "trabajador" } as const;
const FLAGS = Object.values(FLAG);

export function personSearchText(person: Pick<Doc<"clients">, "name" | "documentId" | "phone" | "email" | "company">, plates: string[] = []): string {
  // El teléfono puede venir con espacios: también va todo junto
  const main = [person.name, person.documentId, person.phone, person.company, ...plates].flatMap(wordsOf);
  return wordPieces([...main, bareText(normalizeSearch(person.phone))], wordsOf(person.email));
}

const rowOf = (ctx: Read, clientId: Id<"clients">) =>
  ctx.db.query("people_index").withIndex("by_person", (q) => q.eq("clientId", clientId)).unique();

export const peopleCount = (ctx: Read, orgId: Id<"organizations">) =>
  ctx.db.query("people_counts").withIndex("by_org", (q) => q.eq("orgId", orgId)).unique();

type Flags = Pick<Doc<"people_index">, "cliente" | "proveedor" | "trabajador">;

/** Los totales salen de las filas del índice: suman la nueva y restan la anterior. */
async function count(ctx: Write, orgId: Id<"organizations">, before: Flags | null, after: Flags | null) {
  const counter = await peopleCount(ctx, orgId);
  const delta = (flag: keyof Flags) => Number(after?.[flag] ?? false) - Number(before?.[flag] ?? false);
  const change = { total: Number(after !== null) - Number(before !== null), cliente: delta("cliente"), proveedor: delta("proveedor"), trabajador: delta("trabajador") };
  if (counter) {
    if (Object.values(change).every((n) => n === 0)) return;
    await ctx.db.patch(counter._id, {
      total: counter.total + change.total,
      cliente: counter.cliente + change.cliente,
      proveedor: counter.proveedor + change.proveedor,
      trabajador: counter.trabajador + change.trabajador,
    });
    return;
  }
  // Un taller que empieza ya nace con el índice completo; en los demás lo activa `clients:buildIndex`
  const people = await ctx.db.query("clients").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(2);
  await ctx.db.insert("people_counts", { orgId, ...change, ready: people.length < 2 });
}

/** Hay que llamarla después de crear una persona, de cambiar sus datos o roles, y de cambiar la placa o el dueño de un vehículo. */
export async function indexPerson(ctx: Write, clientId: Id<"clients">) {
  const person = await ctx.db.get(clientId);
  if (!person) return;
  const vehicles = await ctx.db.query("vehicles").withIndex("by_client", (q) => q.eq("clientId", clientId)).take(MAX_PLATES);
  const roles = effectiveRoles(person);
  const next = {
    text: personSearchText(person, vehicles.map((vehicle) => vehicle.plate)),
    cliente: roles.includes("Cliente"),
    proveedor: roles.includes("Proveedor"),
    trabajador: roles.includes("Trabajador"),
  };
  const row = await rowOf(ctx, clientId);
  if (!row) await ctx.db.insert("people_index", { orgId: person.orgId, clientId, ...next });
  else if (row.text !== next.text || FLAGS.some((flag) => row[flag] !== next[flag])) await ctx.db.patch(row._id, next);
  await count(ctx, person.orgId, row, next);
}

export async function unindexPerson(ctx: Write, clientId: Id<"clients">) {
  const row = await rowOf(ctx, clientId);
  if (!row) return;
  await ctx.db.delete(row._id);
  await count(ctx, row.orgId, row, null);
}

const load = async (ctx: Read, rows: Doc<"people_index">[]) =>
  (await Promise.all(rows.map((row) => ctx.db.get(row.clientId)))).filter((person) => person !== null);

function rowsByRole(ctx: Read, orgId: Id<"organizations">, role: ClientRole) {
  const rows = ctx.db.query("people_index");
  switch (role) {
    case "Cliente": return rows.withIndex("by_cliente", (q) => q.eq("orgId", orgId).eq("cliente", true));
    case "Proveedor": return rows.withIndex("by_proveedor", (q) => q.eq("orgId", orgId).eq("proveedor", true));
    case "Trabajador": return rows.withIndex("by_trabajador", (q) => q.eq("orgId", orgId).eq("trabajador", true));
  }
}

/** Personas con un rol, de la más nueva a la más antigua. Solo con el índice listo (`ready`). */
export async function peopleByRole(ctx: Read, orgId: Id<"organizations">, role: ClientRole, { start = 0, take }: { start?: number; take: number }) {
  return load(ctx, (await rowsByRole(ctx, orgId, role).order("desc").take(start + take)).slice(start));
}

export const roleTotal = (counter: Doc<"people_counts">, role?: ClientRole) => (role ? counter[FLAG[role]] : counter.total);

/** Personas que tienen todas las palabras. Lee como máximo `take` filas; primero la cédula exacta y los nombres que empiezan así. */
export async function searchPeople(ctx: Read, orgId: Id<"organizations">, term: string, { role, take }: { role?: ClientRole; take: number }) {
  const text = normalizeSearch(term);
  const words = text.split(" ").filter((word) => bareText(word));
  if (words.length === 0) return { found: [], capped: false };

  const query = (list: string[]) =>
    ctx.db
      .query("people_index")
      .withSearchIndex("search_text", (q) => {
        const search = q.search("text", list.flatMap(partsOf).join(" ")).eq("orgId", orgId);
        return role ? search.eq(FLAG[role], true) : search;
      })
      .take(take);
  const matching = (rows: Doc<"people_index">[]) => rows.filter((row) => words.every((word) => hasWord(row.text, word)));

  let rows = await query(words);
  let hits = matching(rows);
  // Solo la última palabra puede ir incompleta: «per juan» se prueba también como «juan per»
  for (let i = 0; i < Math.min(words.length - 1, 3) && hits.length === 0; i++) {
    rows = await query([...words.filter((_, at) => at !== i), words[i]]);
    hits = matching(rows);
  }
  const rank = (person: Doc<"clients">) => (normalizeSearch(person.documentId) === text ? 0 : normalizeSearch(person.name).startsWith(text) ? 1 : 2);
  const found = (await load(ctx, hits)).sort((a, b) => rank(a) - rank(b));
  return { found, capped: rows.length === take };
}
