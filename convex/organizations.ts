import { query, mutation } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { requireOrgAccess } from "./access";
import { normalizeEmail } from "./lib/invitations";

export const get = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
      
    const orgs = await Promise.all(
      memberships.map((m) => ctx.db.get(m.orgId))
    );
    return orgs.filter(Boolean);
  },
});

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

/** Invitaciones pendientes al correo de quien tiene la sesión (se eligen en /onboarding). */
export const myInvitations = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    const email = (await ctx.db.get(userId))?.email;
    if (!email) return [];

    const invitations = await ctx.db
      .query("invitations")
      .withIndex("by_email", (q) => q.eq("email", normalizeEmail(email)))
      .take(20);

    const rows = await Promise.all(
      invitations.map(async (invitation) => {
        const org = await ctx.db.get(invitation.orgId);
        if (!org) return null;
        const inviter = await ctx.db.get(invitation.invitedBy);
        return {
          _id: invitation._id,
          orgName: org.name,
          role: invitation.role,
          invitedBy: inviter?.name ?? inviter?.email ?? null,
        };
      })
    );
    return rows.filter((row) => row !== null);
  },
});

/** Une al usuario al taller que lo invitó. Solo sirve si la invitación es para su correo. */
export const acceptInvitation = mutation({
  args: { invitationId: v.id("invitations") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("No autenticado");
    const email = (await ctx.db.get(userId))?.email;
    const invitation = await ctx.db.get(args.invitationId);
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
      
    if (!membership) throw new ConvexError("No organization found");
    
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
    datilApiKey: v.optional(v.string()),
    datilCertPassword: v.optional(v.string()),
    datilAmbiente: v.optional(v.union(v.literal(1), v.literal(2))),
    datilEstablecimiento: v.optional(v.string()),
    datilPuntoEmision: v.optional(v.string()),
    datilObligadoContabilidad: v.optional(v.union(v.literal("SI"), v.literal("NO"))),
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
    await requireOrgAccess(ctx, args.orgId);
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
      datilApiKey: args.datilApiKey,
      datilCertPassword: args.datilCertPassword,
      datilAmbiente: args.datilAmbiente,
      datilEstablecimiento: args.datilEstablecimiento,
      datilPuntoEmision: args.datilPuntoEmision,
      datilObligadoContabilidad: args.datilObligadoContabilidad,
      allowNegativeStock: args.allowNegativeStock,
      assetConfig: args.assetConfig,
      updatedAt: now,
    };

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

export const upsertDatilConfig = mutation({
  args: {
    orgId: v.id("organizations"),
    datilApiKey: v.optional(v.string()),
    datilCertPassword: v.optional(v.string()),
    datilAmbiente: v.optional(v.union(v.literal(1), v.literal(2))),
    datilEstablecimiento: v.optional(v.string()),
    datilPuntoEmision: v.optional(v.string()),
    datilObligadoContabilidad: v.optional(v.union(v.literal("SI"), v.literal("NO"))),
  },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const existing = await ctx.db
      .query("organization_settings")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .first();

    const patch = {
      datilApiKey: args.datilApiKey,
      datilCertPassword: args.datilCertPassword,
      datilAmbiente: args.datilAmbiente,
      datilEstablecimiento: args.datilEstablecimiento,
      datilPuntoEmision: args.datilPuntoEmision,
      datilObligadoContabilidad: args.datilObligadoContabilidad,
      updatedAt: Date.now(),
    };

    if (existing) {
      return await ctx.db.patch(existing._id, patch);
    }

    // No settings doc yet — create a minimal one
    throw new ConvexError("Primero guarda los ajustes generales de la organización.");
  },
});
