import { ConvexError, v } from "convex/values";
import { requireOrgAccess } from "./access";
import type { Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";

const paymentMethod = v.union(v.literal("Efectivo"), v.literal("Tarjeta"), v.literal("Transferencia"));
const assetType = v.union(v.literal("car"), v.literal("motorbike"), v.literal("truck"), v.literal("bicycle"), v.literal("computer"));

const flags = { useIdentifier: true, useYear: true, useColor: true, useVIN: false, useSerial: false, useMileage: false, useEngineSize: false, useTireSize: false };
const vehicle = { ...flags, identifierLabel: "Placa", useVIN: true, useMileage: true };

/** Cómo se llaman y qué datos se piden según lo que atiende el taller (se ajusta en Ajustes). */
const ASSETS = {
  car: { ...vehicle, assetLabel: "Vehículo", assetLabelPlural: "Vehículos", assetIcon: "car" },
  motorbike: { ...vehicle, assetLabel: "Moto", assetLabelPlural: "Motos", assetIcon: "motorbike", useEngineSize: true },
  truck: { ...vehicle, assetLabel: "Camión", assetLabelPlural: "Camiones", assetIcon: "truck" },
  bicycle: { ...flags, assetLabel: "Bicicleta", assetLabelPlural: "Bicicletas", assetIcon: "bicycle", identifierLabel: "Serie", useSerial: true },
  computer: { ...flags, assetLabel: "Equipo", assetLabelPlural: "Equipos", assetIcon: "computer", identifierLabel: "Serie", useYear: false, useColor: false, useSerial: true },
};

const settingsOf = (ctx: QueryCtx, orgId: Id<"organizations">) =>
  ctx.db
    .query("organization_settings")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .first();

/** El propietario de un taller sin ajustes todavía no lo ha configurado. */
export const needed = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    const { membership } = await requireOrgAccess(ctx, args.orgId);
    return membership.role === "owner" && (await settingsOf(ctx, args.orgId)) === null;
  },
});

/** Guarda la configuración inicial. Sin datos (omitir) deja los valores por defecto. */
export const complete = mutation({
  args: {
    orgId: v.id("organizations"),
    commercialName: v.optional(v.string()),
    ruc: v.optional(v.string()),
    contact: v.optional(v.string()),
    address: v.optional(v.string()),
    asset: v.optional(assetType),
    taxRate: v.optional(v.number()),
    paymentMethods: v.optional(v.array(paymentMethod)),
    bank: v.optional(v.object({ name: v.string(), initialBalance: v.number() })),
  },
  handler: async (ctx, args) => {
    const { membership } = await requireOrgAccess(ctx, args.orgId);
    if (membership.role !== "owner") throw new ConvexError("Solo el propietario puede configurar el taller");
    // Ya configurado (doble clic u otra pestaña): no se pisa nada ni se duplica el banco
    if (await settingsOf(ctx, args.orgId)) return;

    const taxRate = args.taxRate ?? 15;
    if (!(taxRate >= 0 && taxRate <= 100)) throw new ConvexError("El IVA debe estar entre 0 y 100");
    if (args.paymentMethods?.length === 0) throw new ConvexError("Elige al menos una forma de pago");

    const org = await ctx.db.get(args.orgId);
    const text = (value?: string) => value?.trim() || undefined;
    const now = Date.now();

    await ctx.db.insert("organization_settings", {
      orgId: args.orgId,
      commercialName: text(args.commercialName) ?? org!.name,
      ruc: text(args.ruc),
      contact: text(args.contact),
      address: text(args.address),
      taxRate,
      zeroTaxRate: 0,
      roundingMode: "nearest",
      currency: "USD",
      enabledPaymentMethods: args.paymentMethods ?? ["Efectivo", "Tarjeta", "Transferencia"],
      profitPlans: [
        { id: "base-1", name: "Base", percentage: 20, rounding: "nearest" },
        { id: "premium-1", name: "Premium", percentage: 35, rounding: "nearest" },
        { id: "pro-1", name: "Pro", percentage: 50, rounding: "nearest" },
      ],
      defaultProfitPlanId: "base-1",
      assetConfig: ASSETS[args.asset ?? "car"],
      createdAt: now,
      updatedAt: now,
    });

    const bankName = text(args.bank?.name);
    if (bankName) {
      const balance = args.bank!.initialBalance;
      if (!Number.isFinite(balance)) throw new ConvexError("El saldo inicial no es válido");
      await ctx.db.insert("banks", { orgId: args.orgId, name: bankName, initialBalance: balance, currentBalance: balance, status: "Activo", createdAt: now, updatedAt: now });
    }
  },
});
