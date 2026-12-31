import { purchaseTotals } from "./lib/purchaseTax";
import { docTaxRate } from "./lib/taxes";
import { query, mutation, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { effectiveRoles, hasRole } from "./lib/roles";
import * as money from "./lib/money";
import { searchMatcher, normalizeSearch } from "./lib/searchText";
import type { MutationCtx } from "./_generated/server";
import type { ObjectType } from "convex/values";
import { requireOrgAccess, requireDocAccess, requireManagerDoc, isManager } from "./access";
import { publicPerson } from "./lib/people";
import { indexPerson, peopleByRole, peopleCount, roleTotal, searchPeople, unindexPerson } from "./lib/peopleIndex";
import { productCount } from "./lib/inventoryCount";

type ClientRole = "Cliente" | "Proveedor" | "Trabajador";
type Access = Parameters<typeof isManager>[0];

function normalizeText(value: string | number | null | undefined) {
  return value === null || value === undefined ? "" : value.toString().trim();
}

/** Returns effective roles for a client, supporting legacy `type` field. */
/** Personas que se revisan como máximo en una lista o un selector. */
const LIST_SCAN = 10000;
/** Coincidencias que lee una búsqueda en la pantalla de Personas; si hay más, lo avisa con `capped`. */
const SEARCH_SCAN = 200;
/** Lo mismo en un selector, que enseña menos de diez. */
const PICKER_SCAN = 40;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Campos de texto en los que busca la lista de personas. */
const searchableText = (c: Doc<"clients">) =>
  normalizeSearch([c.name, c.documentId, c.phone, c.email, c.company].filter(Boolean).join(" "));

/** Datos mínimos de una persona: nombre, correo con formato válido y RUC/CI no repetido en la organización. */
export async function assertValidPerson(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  data: { name?: string; email?: string; documentId?: string },
  selfId?: Id<"clients">,
) {
  if (data.name !== undefined && !data.name.trim()) throw new ConvexError("El nombre es obligatorio.");
  const email = data.email?.trim();
  if (email && !EMAIL_RE.test(email)) throw new ConvexError("El correo no tiene un formato válido.");
  const documentId = data.documentId?.trim();
  if (documentId) {
    const people = await ctx.db
      .query("clients")
      .withIndex("by_org_and_documentId", (q) => q.eq("orgId", orgId).eq("documentId", documentId))
      .take(2);
    const duplicate = people.find((p) => p._id !== selfId);
    if (duplicate) throw new ConvexError(`El RUC/CI ${documentId} ya está registrado para ${duplicate.name}.`);
  }
}

const everyone = (ctx: QueryCtx, orgId: Id<"organizations">) =>
  ctx.db.query("clients").withIndex("by_org", (q) => q.eq("orgId", orgId)).order("desc").take(LIST_SCAN);

/** Las personas con un rol. Sin `type` lee la lista entera: solo para importar un archivo. */
export const get = query({
  args: {
    orgId: v.id("organizations"),
    type: v.optional(v.union(
      v.literal("Cliente"),
      v.literal("Proveedor"),
      v.literal("Trabajador")
    )),
  },
  handler: async (ctx, args) => {
    const access = await requireOrgAccess(ctx, args.orgId);
    const { type } = args;
    const people =
      type && (await peopleCount(ctx, args.orgId))?.ready
        ? await peopleByRole(ctx, args.orgId, type, { take: LIST_SCAN })
        : (await everyone(ctx, args.orgId)).filter((c) => !type || hasRole(c, type));
    return people.map((c) => publicPerson(c, isManager(access)));
  },
});

/** La lista de Personas, por páginas: lee solo hasta la página pedida; los totales vienen del contador. */
export const page = query({
  args: {
    orgId: v.id("organizations"),
    type: v.optional(v.union(v.literal("Cliente"), v.literal("Proveedor"), v.literal("Trabajador"))),
    search: v.string(),
    page: v.number(),
    size: v.number(),
  },
  handler: async (ctx, args) => {
    const access = await requireOrgAccess(ctx, args.orgId);
    const { orgId, type } = args;
    const size = Math.min(Math.max(1, Math.floor(args.size)), 200);
    const pageOf = (total: number) => Math.min(Math.max(1, Math.floor(args.page)), Math.max(1, Math.ceil(total / size)));
    const reply = (rows: Doc<"clients">[], total: number, capped: boolean) => ({ rows: rows.map((c) => publicPerson(c, isManager(access))), total, page: pageOf(total), capped });

    const counter = await peopleCount(ctx, orgId);
    if (counter?.ready && !normalizeSearch(args.search)) {
      const total = roleTotal(counter, type);
      const start = (pageOf(total) - 1) * size;
      const rows = type
        ? await peopleByRole(ctx, orgId, type, { start, take: size })
        : (await ctx.db.query("clients").withIndex("by_org", (q) => q.eq("orgId", orgId)).order("desc").take(start + size)).slice(start);
      return reply(rows, total, false);
    }

    let found: Doc<"clients">[];
    let capped: boolean;
    if (counter?.ready) {
      ({ found, capped } = await searchPeople(ctx, orgId, args.search, { role: type, take: SEARCH_SCAN }));
    } else {
      const all = await everyone(ctx, orgId);
      const matches = searchMatcher(args.search);
      found = all.filter((c) => (!type || hasRole(c, type)) && matches(searchableText(c)));
      capped = all.length === LIST_SCAN;
    }
    const start = (pageOf(found.length) - 1) * size;
    return reply(found.slice(start, start + size), found.length, capped);
  },
});

/** La persona con ese RUC/CI, o `null`. Si estuviera repetido, el proveedor. */
export const byDocument = query({
  args: { orgId: v.id("organizations"), documentId: v.string() },
  handler: async (ctx, args) => {
    const access = await requireOrgAccess(ctx, args.orgId);
    const people = await ctx.db
      .query("clients")
      .withIndex("by_org_and_documentId", (q) => q.eq("orgId", args.orgId).eq("documentId", args.documentId.trim()))
      .take(5);
    const person = people.find((p) => hasRole(p, "Proveedor")) ?? people[0];
    return person ? publicPerson(person, isManager(access)) : null;
  },
});

/** La persona del perfil abierto. `null` si se acaba de eliminar. */
export const getById = query({
  args: { id: v.id("clients") },
  handler: async (ctx, args) => {
    if (!(await ctx.db.get(args.id))) return null;
    const { doc, access } = await requireDocAccess(ctx, "clients", args.id);
    return publicPerson(doc, isManager(access));
  },
});

/** Resumen de una persona para su perfil: actividad, facturado y saldo pendiente (como cliente). */
export const getProfileStats = query({
  args: { id: v.id("clients") },
  handler: async (ctx, args) => {
    // Recién eliminada con su panel aún abierto: no es un error
    if (!(await ctx.db.get(args.id))) return null;
    const { doc } = await requireDocAccess(ctx, "clients", args.id);
    const settings = await ctx.db
      .query("organization_settings")
      .withIndex("by_org", (q) => q.eq("orgId", doc.orgId))
      .first();
    const orders = await ctx.db.query("work_orders").withIndex("by_client", (q) => q.eq("clientId", args.id)).order("desc").collect();
    const sales = await ctx.db.query("sales").withIndex("by_client", (q) => q.eq("clientId", args.id)).order("desc").collect();

    const totalOf = (doc: { items?: { total: number; vat?: "iva" | "cero" }[]; taxRate?: number }) => purchaseTotals(doc.items ?? [], docTaxRate(doc, settings)).total;
    const real = orders.filter((o) => o.kind !== "cotizacion" && o.status !== "Cancelada");
    const liveSales = sales.filter((s) => s.status !== "Cancelada");
    const documents = [...real, ...liveSales];
    const billed = money.sum(documents.map((d) => totalOf(d)));
    // Lo que falta en cada documento: un cobro de más en uno no tapa la deuda de otro
    const balance = money.sum(
      documents.map((d) => {
        const due = money.sub(totalOf(d), money.sum((d.payments ?? []).map((p) => p.amount)));
        return money.compare(due, 0) > 0 ? due : 0;
      }),
    );
    const recent = [
      ...real.map((o) => ({ _id: o._id as string, kind: "orden" as const, number: o.number, status: o.status, at: o._creationTime, total: totalOf(o) })),
      ...liveSales.map((s) => ({ _id: s._id as string, kind: "venta" as const, number: s.number, status: s.status, at: s._creationTime, total: totalOf(s) })),
    ]
      .sort((a, b) => b.at - a.at)
      .slice(0, 20);

    return {
      orders: real.length,
      sales: liveSales.length,
      billed,
      balance,
      recent,
    };
  },
});

/** Para elegir a una persona escribiendo su nombre, RUC/CI, teléfono, correo, empresa o la placa de su vehículo. */
export const search = query({
  args: {
    orgId: v.id("organizations"),
    type: v.optional(v.union(v.literal("Cliente"), v.literal("Proveedor"), v.literal("Trabajador"))),
    query: v.string(),
  },
  handler: async (ctx, args) => {
    const access = await requireOrgAccess(ctx, args.orgId);
    const { orgId, type } = args;
    let found: Doc<"clients">[];
    if ((await peopleCount(ctx, orgId))?.ready) {
      ({ found } = await searchPeople(ctx, orgId, args.query, { role: type, take: PICKER_SCAN }));
    } else {
      // Taller sin el índice listo: se recorren todas las personas y placas
      const plates = new Map<Id<"clients">, string[]>();
      for (const vehicle of await ctx.db.query("vehicles").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect()) {
        if (vehicle.clientId) plates.set(vehicle.clientId, [...(plates.get(vehicle.clientId) ?? []), vehicle.plate]);
      }
      const matches = searchMatcher(args.query);
      found = (await everyone(ctx, orgId)).filter(
        (c) => (!type || hasRole(c, type)) && matches(c.name, c.documentId, c.phone, c.email, c.company, ...(plates.get(c._id) ?? [])),
      );
    }
    return found.slice(0, PICKER_SCAN).map((c) => publicPerson(c, isManager(access)));
  },
});

/**
 * Prepara `people_index` y, al terminar, activa las lecturas con índice. Sin `orgId`, para todos los talleres:
 * `npx convex run clients:buildIndex`. Es seguro repetirlo (p. ej. tras cambiar `personSearchText`).
 */
export const buildIndex = internalMutation({
  args: { orgId: v.optional(v.id("organizations")), cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { orgId, cursor }): Promise<void> => {
    if (!orgId) {
      for (const org of await ctx.db.query("organizations").collect()) await ctx.scheduler.runAfter(0, internal.clients.buildIndex, { orgId: org._id });
      return;
    }
    const people = await ctx.db.query("clients").withIndex("by_org", (q) => q.eq("orgId", orgId)).paginate({ numItems: 100, cursor: cursor ?? null });
    for (const person of people.page) await indexPerson(ctx, person._id);
    if (!people.isDone) {
      await ctx.scheduler.runAfter(0, internal.clients.buildIndex, { orgId, cursor: people.continueCursor });
      return;
    }
    const counter = await peopleCount(ctx, orgId);
    if (counter) await ctx.db.patch(counter._id, { ready: true });
  },
});

const personArgs = {
  orgId: v.id("organizations"),
  roles: v.array(v.union(
    v.literal("Cliente"),
    v.literal("Proveedor"),
    v.literal("Trabajador")
  )),
  name: v.string(),
  documentId: v.optional(v.string()),
  email: v.optional(v.string()),
  phone: v.optional(v.string()),
  company: v.optional(v.string()),
  address: v.optional(v.string()),
  notes: v.optional(v.string()),
  baseSalary: v.optional(v.number()),
  employmentStatus: v.optional(v.union(v.literal("Activo"), v.literal("Inactivo"))),
  hireDate: v.optional(v.number()),
  jobTitle: v.optional(v.string()),
  employmentNotes: v.optional(v.string()),
};

/** Alta de una persona: las mismas reglas desde la app y desde el asistente. */
export async function insertPerson(ctx: MutationCtx, access: Access, args: ObjectType<typeof personArgs>) {
  await assertValidPerson(ctx, args.orgId, args);
  const isTrabajador = args.roles.includes("Trabajador");
  const normalized = {
    orgId: args.orgId,
    roles: args.roles,
    name: args.name.trim(),
    documentId: normalizeText(args.documentId) || undefined,
    email: args.email?.trim() || undefined,
    phone: normalizeText(args.phone) || undefined,
    company: normalizeText(args.company) || undefined,
    address: normalizeText(args.address) || undefined,
    notes: normalizeText(args.notes) || undefined,
    baseSalary: isTrabajador ? (isManager(access) ? args.baseSalary ?? 0 : 0) : undefined,
    employmentStatus: isTrabajador ? args.employmentStatus ?? "Activo" : undefined,
    hireDate: isTrabajador ? args.hireDate : undefined,
    jobTitle: isTrabajador ? normalizeText(args.jobTitle) || undefined : undefined,
    employmentNotes: isTrabajador && isManager(access) ? normalizeText(args.employmentNotes) || undefined : undefined,
  };

  const id = await ctx.db.insert("clients", normalized);
  await indexPerson(ctx, id);
  return id;
}

export const create = mutation({
  args: personArgs,
  handler: async (ctx, args) => insertPerson(ctx, await requireOrgAccess(ctx, args.orgId), args),
});

export const update = mutation({
  args: {
    id: v.id("clients"),
    roles: v.optional(v.array(v.union(
      v.literal("Cliente"),
      v.literal("Proveedor"),
      v.literal("Trabajador")
    ))),
    name: v.optional(v.string()),
    documentId: v.optional(v.string()),
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
    company: v.optional(v.string()),
    address: v.optional(v.string()),
    notes: v.optional(v.string()),
    baseSalary: v.optional(v.number()),
    employmentStatus: v.optional(v.union(v.literal("Activo"), v.literal("Inactivo"))),
    hireDate: v.optional(v.number()),
    jobTitle: v.optional(v.string()),
    employmentNotes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { doc: current, access } = await requireDocAccess(ctx, "clients", args.id);
    const { id, ...data } = args;
    if (!isManager(access)) {
      delete data.baseSalary;
      delete data.employmentNotes;
    }
    await assertValidPerson(ctx, current.orgId, data, id);
    const isTrabajador = data.roles ? data.roles.includes("Trabajador") : undefined;
    await ctx.db.patch(id, {
      ...data,
      name: data.name?.trim(),
      documentId: data.documentId ? normalizeText(data.documentId) : data.documentId,
      email: data.email?.trim(),
      phone: data.phone ? normalizeText(data.phone) : data.phone,
      company: data.company ? normalizeText(data.company) : data.company,
      // Ausente conserva lo guardado
      ...(isManager(access) ? { baseSalary: isTrabajador ? data.baseSalary ?? 0 : data.baseSalary } : isTrabajador ? { baseSalary: current.baseSalary ?? 0 } : {}),
      employmentStatus: isTrabajador ? data.employmentStatus ?? "Activo" : data.employmentStatus,
      jobTitle: data.jobTitle ? normalizeText(data.jobTitle) : data.jobTitle,
      ...(data.employmentNotes === undefined ? {} : { employmentNotes: normalizeText(data.employmentNotes) || undefined }),
    });
    await indexPerson(ctx, id);
  },
});

/** Marca como proveedor a alguien ya registrado, sin tocar el resto de su ficha. */
export const addSupplierRole = mutation({
  args: { id: v.id("clients") },
  handler: async (ctx, { id }) => {
    const { doc } = await requireDocAccess(ctx, "clients", id);
    const roles = doc.roles?.length ? doc.roles : [doc.type ?? ("Cliente" as const)];
    if (roles.includes("Proveedor")) return;
    await ctx.db.patch(id, { roles: [...roles, "Proveedor"] });
    await indexPerson(ctx, id);
  },
});

/** Importación: crea las personas nuevas y omite o actualiza las que ya tienen ese RUC/CI. */
export const bulkCreate = mutation({
  args: {
    orgId: v.id("organizations"),
    updateExisting: v.optional(v.boolean()),
    items: v.array(
      v.object({
        roles: v.optional(v.array(v.union(v.literal("Cliente"), v.literal("Proveedor"), v.literal("Trabajador")))),
        // Tipo para las personas nuevas cuando no viene `roles`
        type: v.optional(v.union(v.literal("Cliente"), v.literal("Proveedor"), v.literal("Trabajador"))),
        name: v.string(),
        documentId: v.optional(v.string()),
        email: v.optional(v.string()),
        phone: v.optional(v.string()),
        company: v.optional(v.string()),
        address: v.optional(v.string()),
        notes: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);

    // Un solo collect para detectar duplicados por documento (antes era uno por fila).
    const existing = await ctx.db
      .query("clients")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .collect();
    const byDocument = new Map(existing.flatMap((c) => (c.documentId ? [[c.documentId.trim(), c] as const] : [])));

    let created = 0;
    let updated = 0;
    let skipped = 0;

    for (const item of args.items) {
      const name = item.name.trim();
      const email = item.email?.trim() || undefined;
      if (!name || (email && !EMAIL_RE.test(email))) { skipped++; continue; }

      const doc = item.documentId?.trim() || undefined;
      const fields = {
        name,
        email,
        phone: item.phone?.trim() || undefined,
        company: item.company?.trim() || undefined,
        address: item.address?.trim() || undefined,
        notes: item.notes?.trim() || undefined,
      };

      const current = doc ? byDocument.get(doc) : undefined;
      if (current) {
        if (!args.updateExisting) { skipped++; continue; }
        // Una celda vacía no borra lo que ya estaba guardado
        const patch = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
        const roles = item.roles ? [...new Set([...effectiveRoles(current), ...item.roles])] : undefined;
        const becomesWorker = roles?.includes("Trabajador") && !hasRole(current, "Trabajador");
        await ctx.db.patch(current._id, {
          ...patch,
          ...(roles ? { roles } : {}),
          ...(becomesWorker ? { employmentStatus: "Activo" as const, baseSalary: current.baseSalary ?? 0 } : {}),
        });
        await indexPerson(ctx, current._id);
        updated++;
        continue;
      }

      const roles: ClientRole[] = item.roles ?? [item.type ?? "Cliente"];
      const id = await ctx.db.insert("clients", {
        orgId: args.orgId,
        roles,
        documentId: doc,
        ...fields,
        ...(roles.includes("Trabajador") ? { employmentStatus: "Activo" as const, baseSalary: 0 } : {}),
      });
      await indexPerson(ctx, id);
      if (doc) byDocument.set(doc, (await ctx.db.get(id))!);
      created++;
    }

    return { created, updated, skipped };
  },
});

export const remove = mutation({
  args: {
    id: v.id("clients"),
  },
  handler: async (ctx, args) => {
    const { access } = await requireManagerDoc(ctx, "clients", args.id, "Solo el propietario o un administrador puede eliminar personas.");
    const orgId = access.membership.orgId;

    // Se revisa todo, tenga el rol que tenga hoy: quitar un rol no borra lo que ya quedó a su nombre
    const block = (found: unknown, reason: string) => {
      if (found) throw new ConvexError(`No se puede eliminar porque ${reason}`);
    };
    const id = args.id;

    block(await ctx.db.query("work_orders").withIndex("by_client", (q) => q.eq("clientId", id)).first(), "tiene órdenes de trabajo asociadas.");
    block(await ctx.db.query("sales").withIndex("by_client", (q) => q.eq("clientId", id)).first(), "tiene ventas asociadas.");
    block(await ctx.db.query("legacy_orders").withIndex("by_client", (q) => q.eq("clientId", id)).first(), "tiene órdenes históricas asociadas.");
    block(await ctx.db.query("purchases").withIndex("by_supplier", (q) => q.eq("supplierId", id)).first(), "tiene compras asociadas.");
    block(await ctx.db.query("vehicles").withIndex("by_client", (q) => q.eq("clientId", id)).first(), "tiene vehículos registrados.");
    block(
      await ctx.db.query("appointments").withIndex("by_org_and_date", (q) => q.eq("orgId", orgId)).filter((q) => q.eq(q.field("clientId"), id)).first(),
      "tiene citas registradas.",
    );
    block(await ctx.db.query("payroll_payments").withIndex("by_workerId", (q) => q.eq("workerId", id)).first(), "tiene pagos de nómina asociados.");
    block(await ctx.db.query("salary_advances").withIndex("by_workerId", (q) => q.eq("workerId", id)).first(), "tiene anticipos de sueldo asociados.");
    block(
      await ctx.db.query("work_orders").withIndex("by_org_number", (q) => q.eq("orgId", orgId)).filter((q) => q.eq(q.field("assignedWorkerId"), id)).first(),
      "figura como técnico en órdenes. Márcalo como «Inactivo» en su ficha.",
    );
    block(
      await ctx.db.query("finance_transactions").withIndex("by_org_and_confirmedAt", (q) => q.eq("orgId", orgId)).filter((q) => q.eq(q.field("workerId"), id)).first(),
      "tiene transacciones financieras asociadas.",
    );
    const supplies = (await productCount(ctx, orgId))?.suppliersReady
      ? await ctx.db.query("inventory_suppliers").withIndex("by_supplier", (q) => q.eq("orgId", orgId).eq("supplierId", id)).first()
      : (await ctx.db.query("inventory").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect()).some((item) => item.supplierIds?.includes(id));
    block(supplies, "está asociado a productos en el inventario.");

    await unindexPerson(ctx, id);
    await ctx.db.delete(id);
  }
});
