import { internal } from "./_generated/api";
import { query, mutation, type QueryCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { requireManager, requireOrgAccess } from "./access";
import { hashInvitationToken, normalizeEmail } from "./lib/invitations";

/** Talleres del usuario con su rol en cada uno. */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];

    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();

    const rows = await Promise.all(
      memberships.map(async (m) => {
        const org = await ctx.db.get(m.orgId);
        return org ? { _id: org._id, name: org.name, role: m.role } : null;
      })
    );
    return rows.filter((r) => r !== null);
  },
});

/** Taller indicado (si el usuario pertenece a él) o, sin orgId, el primero del usuario. */
export const current = query({
  args: { orgId: v.optional(v.id("organizations")) },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;

    if (args.orgId) {
      const orgId = args.orgId;
      const membership = await ctx.db
        .query("memberships")
        .withIndex("by_user_org", (q) => q.eq("userId", userId).eq("orgId", orgId))
        .first();
      if (!membership) return null;
      return await ctx.db.get(orgId);
    }

    const membership = await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .first();

    if (!membership) return null;
    return await ctx.db.get(membership.orgId);
  },
});

export const create = mutation({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("No autenticado");

    const name = args.name.trim();
    if (!name) throw new ConvexError("El nombre del taller es obligatorio");
    if (name.length > 80) throw new ConvexError("El nombre es demasiado largo");

    const orgId = await ctx.db.insert("organizations", { name });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    return orgId;
  },
});

async function invitationByToken(ctx: QueryCtx, token: string) {
  const tokenHash = await hashInvitationToken(token);
  const invitation = await ctx.db
    .query("invitations")
    .withIndex("by_tokenHash", (q) => q.eq("tokenHash", tokenHash))
    .unique();
  return invitation && invitation.expiresAt !== undefined && invitation.expiresAt > Date.now() ? invitation : null;
}

/** Lo que muestra la pantalla del enlace. `null` si no existe, ya se usó o caducó. */
export const invitation = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const found = await invitationByToken(ctx, args.token);
    const org = found && (await ctx.db.get(found.orgId));
    if (!found || !org) return null;
    const user = await ctx.db.get(userId);
    const inviter = await ctx.db.get(found.invitedBy);
    return {
      orgName: org.name,
      role: found.role,
      invitedBy: inviter?.name ?? inviter?.email ?? null,
      email: found.email,
      emailMatches: Boolean(user?.email) && normalizeEmail(user!.email!) === found.email,
    };
  },
});

/** Une al usuario al taller. Exige la clave del enlace y la sesión del correo invitado. */
export const acceptInvitation = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("No autenticado");
    const email = (await ctx.db.get(userId))?.email;
    const invitation = await invitationByToken(ctx, args.token);
    if (!invitation || !email || invitation.email !== normalizeEmail(email)) {
      throw new ConvexError("La invitación ya no está disponible.");
    }
    if (!(await ctx.db.get(invitation.orgId))) throw new ConvexError("Ese taller ya no existe.");

    const existing = await ctx.db
      .query("memberships")
      .withIndex("by_user_org", (q) => q.eq("userId", userId).eq("orgId", invitation.orgId))
      .first();
    if (!existing) {
      await ctx.db.insert("memberships", { userId, orgId: invitation.orgId, role: invitation.role });
    }
    await ctx.db.delete(invitation._id);
    return invitation.orgId;
  },
});

export const updateCurrent = mutation({
  args: {
    name: v.string(),
    orgId: v.optional(v.id("organizations")),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Unauthorized");

    const targetOrgId = args.orgId;
    const membership = targetOrgId
      ? await ctx.db
          .query("memberships")
          .withIndex("by_user_org", (q) => q.eq("userId", userId).eq("orgId", targetOrgId))
          .first()
      : await ctx.db
          .query("memberships")
          .withIndex("by_user", (q) => q.eq("userId", userId))
          .first();
      
    if (!membership) throw new ConvexError("No se encontró el taller");
    
    // Sin orgId (flujo de registro) solo se renombra un taller propio, nunca uno al que se fue invitado.
    const canEdit = targetOrgId
      ? membership.role === "owner" || membership.role === "admin"
      : membership.role === "owner";
    if (!canEdit) {
      throw new ConvexError("No tienes permisos para editar la organización");
    }

    return await ctx.db.patch(membership.orgId, {
      name: args.name,
    });
  },
});

export const settings = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    return await ctx.db
      .query("organization_settings")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .first();
  },
});

export const upsertSettings = mutation({
  args: {
    orgId: v.id("organizations"),
    commercialName: v.string(),
    fiscalName: v.optional(v.string()),
    ruc: v.optional(v.string()),
    address: v.optional(v.string()),
    contact: v.optional(v.string()),
    website: v.optional(v.string()),
    legalRepresentative: v.optional(v.string()),
    taxRate: v.number(),
    zeroTaxRate: v.number(),
    roundingMode: v.union(v.literal("none"), v.literal("nearest"), v.literal("up"), v.literal("down")),
    currency: v.string(),
    enabledPaymentMethods: v.array(
      v.union(v.literal("Efectivo"), v.literal("Tarjeta"), v.literal("Transferencia"))
    ),
    profitPlans: v.array(
      v.object({
        id: v.string(),
        name: v.string(),
        percentage: v.number(),
        rounding: v.union(v.literal("none"), v.literal("nearest"), v.literal("up"), v.literal("down")),
      })
    ),
    defaultProfitPlanId: v.optional(v.string()),
    orderTemplate: v.optional(v.string()),
    saleTemplate: v.optional(v.string()),
    templates: v.optional(v.array(v.object({
      id: v.string(),
      name: v.string(),
      kind: v.union(v.literal("orden"), v.literal("cotizacion"), v.literal("venta"), v.literal("etiqueta"), v.literal("ticket"), v.literal("custom")),
      format: v.literal("html"),
      content: v.string(),
      updatedAt: v.number(),
    }))),
    blockTemplates: v.optional(v.string()),
    allowNegativeStock: v.optional(v.boolean()),
    assetConfig: v.optional(v.object({
      assetLabel: v.string(),
      assetLabelPlural: v.string(),
      assetIcon: v.optional(v.string()),
      identifierLabel: v.string(),
      useIdentifier: v.boolean(),
      useYear: v.boolean(),
      useColor: v.boolean(),
      useVIN: v.boolean(),
      useSerial: v.boolean(),
      useMileage: v.boolean(),
      useEngineSize: v.boolean(),
      useTireSize: v.boolean(),
    })),
  },
  handler: async (ctx, args) => {
    await requireManager(ctx, args.orgId);
    for (const rate of [args.taxRate, args.zeroTaxRate]) {
      if (!(rate >= 0 && rate <= 100)) throw new ConvexError("El IVA debe estar entre 0 y 100.");
    }
    if (args.profitPlans.some((plan) => !(plan.percentage >= 0 && Number.isFinite(plan.percentage)))) {
      throw new ConvexError("El porcentaje de ganancia no puede ser negativo.");
    }
    if (args.enabledPaymentMethods.length === 0) throw new ConvexError("Deja al menos un medio de pago activo.");
    const now = Date.now();
    const existing = await ctx.db
      .query("organization_settings")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .first();

    const data = {
      orgId: args.orgId,
      commercialName: args.commercialName,
      fiscalName: args.fiscalName,
      ruc: args.ruc,
      address: args.address,
      contact: args.contact,
      website: args.website,
      legalRepresentative: args.legalRepresentative,
      taxRate: args.taxRate,
      zeroTaxRate: args.zeroTaxRate,
      roundingMode: args.roundingMode,
      currency: args.currency,
      enabledPaymentMethods: args.enabledPaymentMethods,
      profitPlans: args.profitPlans,
      defaultProfitPlanId: args.defaultProfitPlanId,
      orderTemplate: args.orderTemplate,
      saleTemplate: args.saleTemplate,
      templates: args.templates,
      blockTemplates: args.blockTemplates,
      allowNegativeStock: args.allowNegativeStock,
      assetConfig: args.assetConfig,
      updatedAt: now,
    };

    if (existing && (existing.taxRate !== args.taxRate || (existing.zeroTaxRate ?? 0) !== args.zeroTaxRate)) {
      await ctx.scheduler.runAfter(0, internal.maintenance.stampTaxRates, {
        orgId: args.orgId,
        taxRate: existing.taxRate,
        zeroTaxRate: existing.zeroTaxRate ?? 0,
      });
    }

    if (existing) {
      // Cada sección de Ajustes envía solo lo suyo: un campo ausente no debe borrar el guardado
      const patch = Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));
      return await ctx.db.patch(existing._id, patch);
    }

    return await ctx.db.insert("organization_settings", {
      ...data,
      createdAt: now,
    });
  },
});

