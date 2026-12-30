import { ConvexError, v, type ObjectType } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireDocAccess, requireOrgAccess } from "./access";

/** Las fechas son "yyyy-MM-dd": un día de calendario, sin husos horarios, y se ordenan como texto. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Añade lo que la tarjeta muestra. Un cliente o vehículo borrado deja de vincularse, pero la cita conserva el nombre. */
async function withDetails(ctx: QueryCtx, rows: Doc<"appointments">[]) {
  return Promise.all(rows.map(async (row) => {
    const client = row.clientId ? await ctx.db.get(row.clientId) : null;
    const vehicle = row.vehicleId ? await ctx.db.get(row.vehicleId) : null;
    return {
      ...row,
      clientId: client?._id,
      vehicleId: vehicle?._id,
      phone: row.phone ?? client?.phone,
      vehicleLabel: vehicle ? [vehicle.make, vehicle.model, vehicle.version].filter(Boolean).join(" ") : undefined,
      plate: vehicle?.plate || undefined,
    };
  }));
}

/** Citas entre dos días (inclusive), ordenadas por día y hora; sin hora van al final del día. */
export const list = query({
  args: { orgId: v.id("organizations"), from: v.string(), to: v.string() },
  handler: async (ctx, { orgId, from, to }) => {
    await requireOrgAccess(ctx, orgId);
    const rows = await ctx.db
      .query("appointments")
      .withIndex("by_org_and_date", (q) => q.eq("orgId", orgId).gte("date", from).lte("date", to))
      .take(300);
    rows.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "99").localeCompare(b.time ?? "99"));
    return withDetails(ctx, rows);
  },
});

/** Las que quedaron pendientes de días anteriores, de la más reciente a la más antigua. */
export const overdue = query({
  args: { orgId: v.id("organizations"), today: v.string() },
  handler: async (ctx, { orgId, today }) => {
    await requireOrgAccess(ctx, orgId);
    const rows = await ctx.db
      .query("appointments")
      .withIndex("by_org_and_status_and_date", (q) => q.eq("orgId", orgId).eq("status", "pendiente").lt("date", today))
      .order("desc")
      .take(20);
    return withDetails(ctx, rows);
  },
});

const appointmentArgs = {
  date: v.string(),
  time: v.optional(v.string()),
  clientId: v.optional(v.id("clients")),
  vehicleId: v.optional(v.id("vehicles")),
  clientName: v.string(),
  phone: v.optional(v.string()),
  reason: v.string(),
};

export async function saveAppointment(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  userId: Id<"users">,
  args: ObjectType<typeof appointmentArgs>,
  id?: Id<"appointments">,
) {
  const clientName = args.clientName.trim();
  const reason = args.reason.trim();
  if (!clientName) throw new ConvexError("Escribe el nombre del cliente.");
  if (!reason) throw new ConvexError("Escribe para qué viene.");
  if (!DAY.test(args.date)) throw new ConvexError("Elige el día de la cita.");
  if (args.time && !TIME.test(args.time)) throw new ConvexError("La hora no es válida.");
  for (const ref of [args.clientId && await ctx.db.get(args.clientId), args.vehicleId && await ctx.db.get(args.vehicleId)]) {
    if (ref !== undefined && ref?.orgId !== orgId) throw new ConvexError("El cliente o vehículo no pertenece a este taller.");
  }
  const data = {
    date: args.date,
    time: args.time || undefined,
    clientId: args.clientId,
    vehicleId: args.vehicleId,
    clientName,
    phone: args.phone?.trim() || undefined,
    reason,
  };
  if (!id) return ctx.db.insert("appointments", { ...data, orgId, status: "pendiente", createdBy: userId });

  const current = await ctx.db.get(id);
  if (!current || current.orgId !== orgId) throw new ConvexError("La cita ya no existe.");
  if (current.status === "convertida") throw new ConvexError("La cita ya se convirtió en orden.");
  await ctx.db.patch(id, data);
  return id;
}

export const save = mutation({
  args: { orgId: v.id("organizations"), id: v.optional(v.id("appointments")), ...appointmentArgs },
  handler: async (ctx, { orgId, id, ...args }) => {
    const { userId } = await requireOrgAccess(ctx, orgId);
    return saveAppointment(ctx, orgId, userId, args, id);
  },
});

/** Cancelar o volver a dejar pendiente. «Convertida» solo la pone la creación de la orden. */
export async function changeAppointmentStatus(ctx: MutationCtx, appointment: Doc<"appointments">, status: "pendiente" | "cancelada") {
  if (appointment.status === "convertida") throw new ConvexError("La cita ya se convirtió en orden.");
  await ctx.db.patch(appointment._id, { status });
}

export const setStatus = mutation({
  args: { id: v.id("appointments"), status: v.union(v.literal("pendiente"), v.literal("cancelada")) },
  handler: async (ctx, { id, status }) => changeAppointmentStatus(ctx, (await requireDocAccess(ctx, "appointments", id)).doc, status),
});

/** Marca la cita como atendida con la orden que salió de ella. */
export async function convertAppointment(ctx: MutationCtx, orgId: Id<"organizations">, id: Id<"appointments">, workOrderId: Id<"work_orders">) {
  const appointment = await ctx.db.get(id);
  if (!appointment || appointment.orgId !== orgId) throw new ConvexError("La cita ya no existe.");
  if (appointment.status !== "pendiente") throw new ConvexError("La cita ya no está pendiente.");
  await ctx.db.patch(id, { status: "convertida", workOrderId });
}
