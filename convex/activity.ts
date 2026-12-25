import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { isManager, requireManager, requireOrgAccess } from "./access";

const area = v.union(v.literal("ordenes"), v.literal("ventas"), v.literal("compras"), v.literal("caja"), v.literal("nomina"));

async function withUsers(ctx: QueryCtx, events: Doc<"activity_events">[]) {
  const names = new Map<Id<"users">, string>();
  for (const userId of new Set(events.flatMap((e) => (e.userId ? [e.userId] : [])))) {
    const user = await ctx.db.get(userId);
    const name = (user?.name || user?.email || "").split("@")[0];
    if (name) names.set(userId, name);
  }
  return events.map((e) => ({ _id: e._id, at: e.at, area: e.area, label: e.label, text: e.text, user: e.userId ? names.get(e.userId) : undefined }));
}

/** La bitácora del taller, de lo más reciente a lo más antiguo. Incluye sueldos y caja: solo dirección. */
export const list = query({
  args: { orgId: v.id("organizations"), area: v.optional(area), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    await requireManager(ctx, args.orgId, "Solo el propietario o un administrador puede ver la bitácora.");
    const chosen = args.area;
    const result = await (chosen
      ? ctx.db.query("activity_events").withIndex("by_org_and_area_and_at", (q) => q.eq("orgId", args.orgId).eq("area", chosen))
      : ctx.db.query("activity_events").withIndex("by_org_and_at", (q) => q.eq("orgId", args.orgId))
    )
      .order("desc")
      .paginate(args.paginationOpts);
    return { ...result, page: await withUsers(ctx, result.page) };
  },
});

/** Historial de una venta o compra. */
export const forDocument = query({
  args: { orgId: v.id("organizations"), refId: v.string() },
  handler: async (ctx, args) => {
    const access = await requireOrgAccess(ctx, args.orgId);
    const events = await ctx.db
      .query("activity_events")
      .withIndex("by_org_and_refId_and_at", (q) => q.eq("orgId", args.orgId).eq("refId", args.refId))
      .order("desc")
      .take(100);
    const visible = events.filter((e) => isManager(access) || e.area === "ventas" || e.area === "compras");
    return await withUsers(ctx, visible);
  },
});
