/** Más consultas del asistente: listas, compras, dinero, facturas, nómina, análisis y datos del taller. */
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalQuery, type QueryCtx } from "./_generated/server";
import {
  capped, clip, day, maskDocument, notFound, open, paged, peopleOf, reader, SCAN, vehiclesOf, vehicleSummary, who,
} from "./mcpRead";
import * as money from "./lib/money";
import { purchaseTotals } from "./lib/purchaseTax";
import { completionDate } from "./lib/revenue";
import { effectiveRoles, hasRole, type ClientRole } from "./lib/roles";
import { searchMatcher } from "./lib/searchText";
import { docTaxRate, docZeroTaxRate } from "./lib/taxes";

const range = { from: v.optional(v.number()), to: v.optional(v.number()) };
const inRange = (at: number, args: { from?: number; to?: number }) => at >= (args.from ?? 0) && at < (args.to ?? Number.MAX_SAFE_INTEGER);

/** Órdenes entregadas o completadas y ventas completadas dentro del periodo. */
async function closedDocuments(ctx: QueryCtx, orgId: Id<"organizations">, from: number, to: number) {
  const orders = (
    await Promise.all(
      (["Completada", "Entregado"] as const).map((status) =>
        ctx.db.query("work_orders").withIndex("by_org_status_updated", (q) => q.eq("orgId", orgId).eq("status", status).gte("updatedAt", from)).take(3000),
      ),
    )
  )
    .flat()
    .filter((o) => o.kind !== "cotizacion" && inRange(completionDate(o), { from, to }));
  const sales = (
    await ctx.db.query("sales").withIndex("by_org_status_updated", (q) => q.eq("orgId", orgId).eq("status", "Completada").gte("updatedAt", from)).take(3000)
  ).filter((s) => inRange(completionDate(s), { from, to }));
  return { orders, sales };
}

export const appointments = internalQuery({
  args: { ...who, fromDay: v.string(), toDay: v.string(), state: v.optional(v.string()), page: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const read = reader(ctx, w.orgId);
    const rows = (
      await ctx.db.query("appointments").withIndex("by_org_and_date", (q) => q.eq("orgId", w.orgId).gte("date", args.fromDay).lte("date", args.toDay)).take(2000)
    ).filter((a) => !args.state || a.status === args.state);
    const result = paged(rows, args.page);
    return {
      ...result,
      lista: await Promise.all(
        result.lista.map(async (a) => ({
          id: a._id as string,
          fecha: a.date,
          hora: a.time,
          estado: a.status,
          cliente: a.clientName,
          telefono: a.phone,
          placa: (await read.vehicle(a.vehicleId))?.plate,
          motivo: clip(a.reason, 300),
        })),
      ),
    };
  },
});

export const people = internalQuery({
  args: { ...who, role: v.optional(v.string()), text: v.optional(v.string()), page: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const matches = searchMatcher(args.text);
    const rows = (await peopleOf(ctx, w.orgId))
      .filter((p) => (!args.role || hasRole(p, args.role as ClientRole)) && matches(p.name, p.documentId, p.phone, p.email, p.company))
      .sort((a, b) => a.name.localeCompare(b.name, "es"));
    const result = paged(rows, args.page, 50);
    return {
      ...result,
      lista: result.lista.map((p) => ({ id: p._id as string, nombre: p.name, roles: effectiveRoles(p), documento: maskDocument(p.documentId), telefono: p.phone })),
    };
  },
});

export const vehicleList = internalQuery({
  args: { ...who, filter: v.optional(v.string()), text: v.optional(v.string()), page: v.optional(v.number()), now: v.number() },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const read = reader(ctx, w.orgId);
    const matches = searchMatcher(args.text);
    let rows = (await vehiclesOf(ctx, w.orgId)).filter((x) => matches(x.plate, x.make, x.model, x.version, x.color, x.year, x.pendingOwner));

    if (args.filter === "sin_propietario") rows = rows.filter((x) => !x.clientId);
    if (args.filter === "sin_placa") rows = rows.filter((x) => !x.plate);
    if (args.filter === "proximo_servicio") {
      rows = rows.filter((x) => x.mileage !== undefined && x.nextMileage !== undefined && x.nextMileage - x.mileage <= 1000);
    }

    // Última visita: la orden más reciente, o la del sistema anterior
    const visits = new Map<string, number>();
    for (const o of await ctx.db.query("work_orders").withIndex("by_org_number", (q) => q.eq("orgId", w.orgId)).order("desc").take(SCAN)) {
      if (!o.vehicleId || o.kind === "cotizacion" || o.status === "Cancelada") continue;
      visits.set(o.vehicleId, Math.max(visits.get(o.vehicleId) ?? 0, o.createdAt));
    }
    const lastVisit = (x: Doc<"vehicles">) => Math.max(visits.get(x._id) ?? 0, x.legacyVisit ?? 0) || undefined;
    if (args.filter === "sin_visita_6_meses") {
      const limit = args.now - 182 * 86400000;
      rows = rows.filter((x) => (lastVisit(x) ?? limit) < limit);
    }

    const result = paged(rows, args.page);
    return {
      ...result,
      lista: await Promise.all(
        result.lista.map(async (x) => {
          const owner = await read.person(x.clientId);
          return {
            ...vehicleSummary(x, owner?.name),
            telefono: owner?.phone,
            ultimaVisita: day(lastVisit(x)),
            kilometraje: x.mileage,
            proximoKilometraje: x.nextMileage,
          };
        }),
      ),
    };
  },
});

export const purchases = internalQuery({
  args: { ...who, ...range, id: v.optional(v.string()), supplier: v.optional(v.string()), payment: v.optional(v.string()), page: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const summary = (p: Doc<"purchases">) => {
      const { subtotal, total } = purchaseTotals(p.items, docTaxRate(p, w.settings), docZeroTaxRate(p, w.settings));
      const paid = money.sum((p.payments ?? []).map((x) => x.amount));
      return {
        id: p._id as string,
        proveedor: p.supplierName,
        documento: p.documentType ?? "Factura",
        numero: p.number,
        estado: p.status,
        pago: p.paymentStatus,
        emision: day(p.issueDate),
        vence: day(p.dueDate),
        sinIva: subtotal,
        total,
        saldo: money.sub(total, paid),
      };
    };
    if (args.id) {
      const id = ctx.db.normalizeId("purchases", args.id);
      const found = id ? await ctx.db.get(id) : null;
      if (!found || found.orgId !== w.orgId) throw notFound("una compra");
      return {
        ...summary(found),
        items: found.items.map((i) => ({ linea_id: i.id, enCatalogo: Boolean(i.inventoryId), descripcion: i.description, cantidad: i.quantity, costoUnitario: i.unitCost, total: i.total })),
        pagos: (found.payments ?? []).map((x) => ({ fecha: day(x.date), monto: x.amount, metodo: x.method })),
        cuotas: found.installments?.map((x) => ({ vence: day(x.dueDate), monto: x.amount, metodo: x.method })),
      };
    }
    const matches = searchMatcher(args.supplier);
    const rows = (
      await ctx.db
        .query("purchases")
        .withIndex("by_org_and_issueDate", (q) => q.eq("orgId", w.orgId).gte("issueDate", args.from ?? 0).lt("issueDate", args.to ?? Number.MAX_SAFE_INTEGER))
        .order("desc")
        .take(3000)
    ).filter((p) => matches(p.supplierName, p.number) && (!args.payment || (p.status === "Recibida" && p.paymentStatus === args.payment)));
    const summaries = rows.map(summary);
    return {
      totalRecibido: money.sum(summaries.filter((p) => p.estado === "Recibida").map((p) => p.total)),
      ...paged(summaries, args.page),
    };
  },
});

export const movements = internalQuery({
  args: { ...who, ...range, flow: v.optional(v.string()), module: v.optional(v.string()), account: v.optional(v.string()), text: v.optional(v.string()), page: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const banks = new Map((await ctx.db.query("banks").withIndex("by_org", (q) => q.eq("orgId", w.orgId)).take(100)).map((b) => [b._id, b.name]));
    const matches = searchMatcher(args.text);
    const account = searchMatcher(args.account);
    const rows = (
      await ctx.db
        .query("finance_transactions")
        .withIndex("by_org_and_confirmedAt", (q) => q.eq("orgId", w.orgId).gte("confirmedAt", args.from ?? 0).lt("confirmedAt", args.to ?? Number.MAX_SAFE_INTEGER))
        .order("desc")
        .take(5000)
    ).filter(
      (t) =>
        t.status === "Confirmada" &&
        (!args.flow || t.flow === args.flow) &&
        (!args.module || (t.sourceModule ?? "manual") === args.module) &&
        (!args.account?.trim() || (t.bankId !== undefined && account(banks.get(t.bankId)))) &&
        matches(t.description, t.reference, t.expenseCategory, t.documentNumber),
    );
    const byCategory = new Map<string, number>();
    for (const t of rows) {
      if (t.expenseCategory) byCategory.set(t.expenseCategory, money.add(byCategory.get(t.expenseCategory) ?? 0, t.amount));
    }
    return {
      // Incluye fondos de apertura, retiros y transferencias entre cuentas: no todo es ingreso o gasto
      sumaEntradas: money.sum(rows.filter((t) => t.flow === "Ingreso").map((t) => t.amount)),
      sumaSalidas: money.sum(rows.filter((t) => t.flow === "Salida").map((t) => t.amount)),
      gastosPorCategoria: [...byCategory].map(([categoria, monto]) => ({ categoria, monto })),
      ...paged(
        rows.map((t) => ({
          fecha: day(t.confirmedAt),
          tipo: t.kind,
          sentido: t.flow,
          metodo: t.method,
          monto: t.amount,
          descripcion: clip(t.description, 200),
          modulo: t.sourceModule ?? "manual",
          cuenta: t.bankId ? banks.get(t.bankId) : undefined,
          categoria: t.expenseCategory,
          comprobante: t.documentNumber ?? t.reference,
          comision: t.commissionAmount,
        })),
        args.page,
        40,
      ),
    };
  },
});

export const services = internalQuery({
  args: { ...who, text: v.optional(v.string()), page: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const matches = searchMatcher(args.text);
    const rows = (await ctx.db.query("services").withIndex("by_org_and_status", (q) => q.eq("orgId", w.orgId).eq("status", "Activo")).take(SCAN))
      .filter((s) => matches(s.name, s.description))
      .sort((a, b) => a.name.localeCompare(b.name, "es"));
    return paged(
      rows.map((s) => ({ id: s._id as string, servicio: s.name, descripcion: clip(s.description, 200), cobro: s.billingType === "hour" ? "por hora" : "por unidad", precioSinIva: s.salePrice, costo: s.costPrice })),
      args.page,
      50,
    );
  },
});

export const invoices = internalQuery({
  args: { ...who, ...range, status: v.optional(v.string()), page: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const all = (await ctx.db.query("countelseg_invoices").withIndex("by_org", (q) => q.eq("orgId", w.orgId)).order("desc").take(2000)).filter(
      (i) => i.ambiente === "PRODUCCION" && inRange(i.createdAt, args) && (!args.status || i.estado === args.status),
    );
    const result = paged(all, args.page);
    return {
      ...result,
      lista: await Promise.all(
        result.lista.map(async (i) => {
          const notes = await ctx.db.query("countelseg_credit_notes").withIndex("by_invoice", (q) => q.eq("invoiceId", i._id)).take(10);
          return {
            fecha: day(i.createdAt),
            numero: i.numero ? `${i.serie ?? ""}-${i.numero}` : undefined,
            origen: i.sourceType,
            cuenta: i.cuentaNombre,
            estado: i.estado,
            total: i.total ?? i.totalEstimado,
            mensaje: clip(i.mensaje, 200),
            notasDeCredito: notes.length ? notes.map((n) => ({ estado: n.estado, motivo: n.motivo, total: n.total, revisada: Boolean(n.revisada) })) : undefined,
          };
        }),
      ),
    };
  },
});

export const payroll = internalQuery({
  args: { ...who, year: v.optional(v.number()), month: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const workers = (await peopleOf(ctx, w.orgId)).filter((p) => hasRole(p, "Trabajador"));
    const names = new Map(workers.map((p) => [p._id, p.name]));
    const runs = (await ctx.db.query("payroll_runs").withIndex("by_org_and_periodYear_and_periodMonth", (q) => q.eq("orgId", w.orgId)).order("desc").take(36)).filter(
      (r) => (!args.year || r.periodYear === args.year) && (!args.month || r.periodMonth === args.month),
    );
    // El detalle por persona solo del periodo pedido o, sin pedirlo, del último
    const detail = await Promise.all(
      runs.slice(0, args.year || args.month ? 3 : 1).map(async (r) => ({
        periodo: `${r.periodMonth}/${r.periodYear}`,
        pagos: (await ctx.db.query("payroll_payments").withIndex("by_runId", (q) => q.eq("runId", r._id)).take(200)).map((p) => ({
          trabajador: p.workerName,
          sueldo: p.salaryAmount,
          ingresos: p.incomeAmount,
          descuentos: p.manualDeductionAmount,
          anticipos: p.advanceAmount,
          neto: p.netAmount,
          estado: p.status,
        })),
      })),
    );
    const advances = await ctx.db.query("salary_advances").withIndex("by_org_and_status", (q) => q.eq("orgId", w.orgId).eq("status", "Pendiente")).take(500);
    return {
      trabajadores: workers.map((p) => ({ nombre: p.name, cargo: p.jobTitle, estado: p.employmentStatus, sueldoBase: p.baseSalary, ingreso: day(p.hireDate) })),
      nominas: runs.map((r) => ({ periodo: `${r.periodMonth}/${r.periodYear}`, estado: r.status, sueldos: r.totalSalary, anticipos: r.totalAdvances, neto: r.totalNet })),
      detalle: detail,
      anticiposPendientes: capped(advances.map((a) => ({ trabajador: names.get(a.workerId), monto: a.amount, fecha: day(a.requestedAt) })), 50),
    };
  },
});

export const analysis = internalQuery({
  args: { ...who, from: v.number(), to: v.number() },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const read = reader(ctx, w.orgId);
    const { orders, sales } = await closedDocuments(ctx, w.orgId, args.from, args.to);

    type Row = { nombre: string; cantidad: number; sinIva: number };
    const add = (map: Map<string, Row>, key: string, nombre: string, quantity: number, amount: number) => {
      const row = map.get(key) ?? { nombre, cantidad: 0, sinIva: 0 };
      map.set(key, { nombre, cantidad: Math.round((row.cantidad + quantity) * 100) / 100, sinIva: money.add(row.sinIva, amount) });
    };
    const top = (map: Map<string, Row>) => [...map.values()].sort((a, b) => b.sinIva - a.sinIva).slice(0, 15);

    const parts = new Map<string, Row>();
    const work = new Map<string, Row>();
    const clients = new Map<string, Row>();
    const technicians = new Map<string, Row>();
    for (const doc of [...orders, ...sales]) {
      const items = doc.items ?? [];
      const amount = money.sum(items.map((i) => i.total));
      for (const i of items) add(i.type === "part" ? parts : work, i.inventoryId ?? i.description, i.description, i.quantity, i.total);
      const client = await read.person(doc.clientId);
      add(clients, client?._id ?? "consumidor", client?.name ?? "Sin cliente registrado", 1, amount);
    }
    for (const o of orders) {
      const worker = await read.person(o.assignedWorkerId);
      add(technicians, worker?._id ?? "sin", worker?.name ?? "Sin técnico", 1, money.sum((o.items ?? []).map((i) => i.total)));
    }
    return {
      desde: day(args.from),
      hasta: day(args.to - 1),
      documentos: { ordenes: orders.length, ventas: sales.length },
      repuestosMasVendidos: top(parts),
      trabajosMasVendidos: top(work),
      mejoresClientes: top(clients),
      ordenesPorTecnico: top(technicians),
    };
  },
});

export const activity = internalQuery({
  args: { ...who, ...range, area: v.optional(v.string()), page: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const rows = (
      await ctx.db
        .query("activity_events")
        .withIndex("by_org_and_at", (q) => q.eq("orgId", w.orgId).gte("at", args.from ?? 0).lt("at", args.to ?? Number.MAX_SAFE_INTEGER))
        .order("desc")
        .take(1000)
    ).filter((e) => !args.area || e.area === args.area);
    const result = paged(rows, args.page, 40);
    const users = new Map<Id<"users">, string | undefined>();
    for (const e of result.lista) if (e.userId && !users.has(e.userId)) users.set(e.userId, (await ctx.db.get(e.userId))?.name);
    return {
      ...result,
      lista: result.lista.map((e) => ({ fecha: day(e.at), area: e.area, documento: e.label, quien: e.userId ? users.get(e.userId) : undefined, que: clip(e.text, 300) })),
    };
  },
});

export const workshop = internalQuery({
  args: who,
  handler: async (ctx, args) => {
    const w = await open(ctx, args);
    const s = w.settings;
    const members = await ctx.db.query("memberships").withIndex("by_org", (q) => q.eq("orgId", w.orgId)).take(100);
    const roles = { owner: "propietario", admin: "administrador", member: "miembro" } as const;
    return {
      taller: w.name,
      rol: "owner",
      // Solo datos de la empresa: las claves de facturación no se leen
      empresa: s && { nombreComercial: s.commercialName, razonSocial: s.fiscalName, ruc: s.ruc, direccion: s.address, contacto: s.contact, sitioWeb: s.website },
      iva: s?.taxRate ?? 15,
      planesDeGanancia: s?.profitPlans.map((p) => ({ nombre: p.name, porcentaje: p.percentage })),
      metodosDePago: s?.enabledPaymentMethods,
      equipo: await Promise.all(
        members.map(async (m) => {
          const user = await ctx.db.get(m.userId);
          return { nombre: user?.name, correo: user?.email, rol: roles[m.role] };
        }),
      ),
    };
  },
});
