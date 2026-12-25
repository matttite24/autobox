import { query, mutation } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { effectiveRoles, hasRole } from "./lib/roles";
import * as money from "./lib/money";
import { searchMatcher, normalizeSearch } from "./lib/searchText";
import { requireOrgAccess, requireDocAccess } from "./access";

type ClientRole = "Cliente" | "Proveedor" | "Trabajador";

function normalizeText(value: string | number | null | undefined) {
  return value === null || value === undefined ? "" : value.toString().trim();
}

/** Returns effective roles for a client, supporting legacy `type` field. */
const MAX_PEOPLE = 3000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Campos de texto en los que busca la lista de personas. */
const searchableText = (c: Doc<"clients">) =>
  normalizeSearch([c.name, c.documentId, c.phone, c.email, c.company].filter(Boolean).join(" "));

/** Datos mínimos de una persona: nombre, correo con formato válido y RUC/CI no repetido en la organización. */
async function assertValidPerson(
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
    const people = await ctx.db.query("clients").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect();
    const duplicate = people.find((p) => p._id !== selfId && p.documentId?.trim() === documentId);
    if (duplicate) throw new ConvexError(`El RUC/CI ${documentId} ya está registrado para ${duplicate.name}.`);
  }
}

export const get = query({
  args: {
    orgId: v.id("organizations"),
    type: v.optional(v.union(
      v.literal("Cliente"),
      v.literal("Proveedor"),
      v.literal("Trabajador")
    )),
    // Búsqueda en el servidor (sin tildes ni mayúsculas): nombre, RUC/CI, teléfono, correo y empresa
    searchTerm: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const clients = await ctx.db
      .query("clients")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .order("desc")
      .take(MAX_PEOPLE);

    const matches = searchMatcher(args.searchTerm);
    return clients.filter((c) => (!args.type || hasRole(c, args.type)) && matches(searchableText(c)));
  },
});

const LIST_SCAN = 10000;

/** La lista de Personas, por páginas: revisa todas y envía solo las que se ven. */
export const page = query({
  args: {
    orgId: v.id("organizations"),
    type: v.optional(v.union(v.literal("Cliente"), v.literal("Proveedor"), v.literal("Trabajador"))),
    search: v.string(),
    page: v.number(),
    size: v.number(),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const all = await ctx.db.query("clients").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).order("desc").take(LIST_SCAN);
    const matches = searchMatcher(args.search);
    const found = all.filter((c) => (!args.type || hasRole(c, args.type)) && matches(searchableText(c)));
    const size = Math.min(Math.max(1, Math.floor(args.size)), 200);
    const page = Math.min(Math.max(1, Math.floor(args.page)), Math.max(1, Math.ceil(found.length / size)));
    return { rows: found.slice((page - 1) * size, page * size), total: found.length, page, capped: all.length === LIST_SCAN };
  },
});

/** La persona del perfil abierto. `null` si se acaba de eliminar. */
export const getById = query({
  args: { id: v.id("clients") },
  handler: async (ctx, args) => {
    if (!(await ctx.db.get(args.id))) return null;
    return (await requireDocAccess(ctx, "clients", args.id)).doc;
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
    const taxRate = settings?.taxRate ?? 15;
    const orders = await ctx.db.query("work_orders").withIndex("by_client", (q) => q.eq("clientId", args.id)).order("desc").collect();
    const sales = await ctx.db.query("sales").withIndex("by_client", (q) => q.eq("clientId", args.id)).order("desc").collect();

    const totalOf = (items: { total: number }[] | undefined) => money.withTax(money.sum((items ?? []).map((i) => i.total)), taxRate).total;
    const real = orders.filter((o) => o.kind !== "cotizacion" && o.status !== "Cancelada");
    const liveSales = sales.filter((s) => s.status !== "Cancelada");
    const documents = [...real, ...liveSales];
    const billed = money.sum(documents.map((d) => totalOf(d.items)));
    // Lo que falta en cada documento: un cobro de más en uno no tapa la deuda de otro
    const balance = money.sum(
      documents.map((d) => {
        const due = money.sub(totalOf(d.items), money.sum((d.payments ?? []).map((p) => p.amount)));
        return money.compare(due, 0) > 0 ? due : 0;
      }),
    );
    const recent = [
      ...real.map((o) => ({ _id: o._id as string, kind: "orden" as const, number: o.number, status: o.status, at: o._creationTime, total: totalOf(o.items) })),
      ...liveSales.map((s) => ({ _id: s._id as string, kind: "venta" as const, number: s.number, status: s.status, at: s._creationTime, total: totalOf(s.items) })),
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

export const search = query({
  args: {
    orgId: v.id("organizations"),
    type: v.optional(v.union(
      v.literal("Cliente"),
      v.literal("Proveedor"),
      v.literal("Trabajador")
    )),
    query: v.string()
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const clients = await ctx.db
      .query("clients")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .collect();

    // La placa también encuentra a su propietario (p. ej. al abrir una orden)
    const plates = new Map<Id<"clients">, string[]>();
    for (const vehicle of await ctx.db.query("vehicles").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).collect()) {
      if (vehicle.clientId) plates.set(vehicle.clientId, [...(plates.get(vehicle.clientId) ?? []), vehicle.plate]);
    }
    const matches = searchMatcher(args.query);
    return clients.filter(
      (c) => (!args.type || hasRole(c, args.type)) && matches(c.name, c.documentId, c.phone, c.email, c.company, ...(plates.get(c._id) ?? [])),
    );
  },
});

export const create = mutation({
  args: {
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
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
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
      baseSalary: isTrabajador ? args.baseSalary ?? 0 : undefined,
      employmentStatus: isTrabajador ? args.employmentStatus ?? "Activo" : undefined,
      hireDate: isTrabajador ? args.hireDate : undefined,
      jobTitle: isTrabajador ? normalizeText(args.jobTitle) || undefined : undefined,
      employmentNotes: isTrabajador ? normalizeText(args.employmentNotes) || undefined : undefined,
    };

    return await ctx.db.insert("clients", normalized);
  },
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
    const { doc: current } = await requireDocAccess(ctx, "clients", args.id);
    const { id, ...data } = args;
    await assertValidPerson(ctx, current.orgId, data, id);
    const isTrabajador = data.roles ? data.roles.includes("Trabajador") : undefined;
    return await ctx.db.patch(id, {
      ...data,
      name: data.name?.trim(),
      documentId: data.documentId ? normalizeText(data.documentId) : data.documentId,
      email: data.email?.trim(),
      phone: data.phone ? normalizeText(data.phone) : data.phone,
      company: data.company ? normalizeText(data.company) : data.company,
      baseSalary: isTrabajador ? data.baseSalary ?? 0 : data.baseSalary,
      employmentStatus: isTrabajador ? data.employmentStatus ?? "Activo" : data.employmentStatus,
      jobTitle: data.jobTitle ? normalizeText(data.jobTitle) : data.jobTitle,
      employmentNotes: data.employmentNotes ? normalizeText(data.employmentNotes) : data.employmentNotes,
    });
  },
});

/** Marca como proveedor a alguien ya registrado, sin tocar el resto de su ficha. */
export const addSupplierRole = mutation({
  args: { id: v.id("clients") },
  handler: async (ctx, { id }) => {
    const { doc } = await requireDocAccess(ctx, "clients", id);
    const roles = doc.roles?.length ? doc.roles : [doc.type ?? ("Cliente" as const)];
    if (!roles.includes("Proveedor")) await ctx.db.patch(id, { roles: [...roles, "Proveedor"] });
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
      if (doc) byDocument.set(doc, (await ctx.db.get(id))!);
      created++;
    }

    return { created, updated, skipped };
  },
});

export const normalizeExistingClients = mutation({
  args: {
    orgId: v.id("organizations"),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const clients = await ctx.db
      .query("clients")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .collect();
    let updated = 0;

    for (const client of clients) {
      const nextDocumentId = normalizeText(client.documentId) || undefined;
      const nextPhone = normalizeText(client.phone) || undefined;
      const nextCompany = normalizeText(client.company) || undefined;
      const nextName = client.name.trim();
      const nextEmail = client.email?.trim() || undefined;
      // Migrate legacy type to roles if needed
      const nextRoles: ClientRole[] = client.roles && client.roles.length > 0
        ? client.roles
        : [client.type ?? "Cliente"];

      const needsUpdate =
        client.documentId !== nextDocumentId ||
        client.phone !== nextPhone ||
        client.company !== nextCompany ||
        client.name !== nextName ||
        client.email !== nextEmail ||
        !client.roles;

      if (!needsUpdate) continue;

      await ctx.db.patch(client._id, {
        name: nextName,
        email: nextEmail,
        documentId: nextDocumentId,
        phone: nextPhone,
        company: nextCompany,
        roles: nextRoles,
      });
      updated += 1;
    }

    return { scanned: clients.length, updated };
  },
});

export const remove = mutation({
  args: {
    id: v.id("clients"),
  },
  handler: async (ctx, args) => {
    const { doc, access } = await requireDocAccess(ctx, "clients", args.id);
    const orgId = access.membership.orgId;

    const roles = effectiveRoles(doc);
    const isTrabajador = roles.includes("Trabajador");
    const isProveedor = roles.includes("Proveedor");
    const isCliente = roles.includes("Cliente");

    if (isTrabajador) {
      const payrolls = await ctx.db.query("payroll_payments").withIndex("by_workerId", q => q.eq("workerId", args.id)).first();
      if (payrolls) throw new ConvexError("No se puede eliminar porque tiene pagos de nómina asociados.");

      const advances = await ctx.db.query("salary_advances").withIndex("by_workerId", q => q.eq("workerId", args.id)).first();
      if (advances) throw new ConvexError("No se puede eliminar porque tiene anticipos de sueldo asociados.");

      const assigned = await ctx.db.query("work_orders").withIndex("by_org_number", q => q.eq("orgId", orgId)).filter(q => q.eq(q.field("assignedWorkerId"), args.id)).first();
      if (assigned) throw new ConvexError("No se puede eliminar porque figura como técnico en órdenes. Márcalo como «Inactivo» en su ficha.");

      const finance = await ctx.db.query("finance_transactions").withIndex("by_org_and_confirmedAt", q => q.eq("orgId", orgId)).filter(q => q.eq(q.field("workerId"), args.id)).first();
      if (finance) throw new ConvexError("No se puede eliminar porque tiene transacciones financieras asociadas.");
    }

    if (isCliente) {
      const vehicles = await ctx.db.query("vehicles").withIndex("by_client", q => q.eq("clientId", args.id)).first();
      if (vehicles) throw new ConvexError("No se puede eliminar porque tiene vehículos registrados.");

      const workOrders = await ctx.db.query("work_orders").withIndex("by_client", q => q.eq("clientId", args.id)).first();
      if (workOrders) throw new ConvexError("No se puede eliminar porque tiene órdenes de trabajo asociadas.");

      const legacy = await ctx.db.query("legacy_orders").withIndex("by_client", q => q.eq("clientId", args.id)).first();
      if (legacy) throw new ConvexError("No se puede eliminar porque tiene órdenes históricas asociadas.");

      const sales = await ctx.db.query("sales").withIndex("by_client", q => q.eq("clientId", args.id)).first();
      if (sales) throw new ConvexError("No se puede eliminar porque tiene ventas asociadas.");
    }

    if (isProveedor) {
      const purchases = await ctx.db.query("purchases").withIndex("by_supplier", q => q.eq("supplierId", args.id)).first();
      if (purchases) throw new ConvexError("No se puede eliminar porque tiene compras asociadas.");

      const items = await ctx.db.query("inventory").withIndex("by_org", q => q.eq("orgId", orgId)).collect();
      const hasInventory = items.some(i => i.supplierIds?.includes(args.id));
      if (hasInventory) throw new ConvexError("No se puede eliminar porque está asociado a productos en el inventario.");
    }

    await ctx.db.delete(args.id);
  }
});
