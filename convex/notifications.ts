import { docTaxRate } from "./lib/taxes";
import { creditDay, isOverdue } from "./lib/credit";
import { ecuadorDayStart } from "./lib/dates";
import * as money from "./lib/money";
import { query } from "./_generated/server";
import { v } from "convex/values";
import { requireOrgAccess } from "./access";

export type NotificationKind =
  | "orden_sin_iniciar"
  | "orden_lista"
  | "caja_abierta"
  | "compra_vencida"
  | "credito"
  | "stock_bajo";

export type NotificationSeverity = "error" | "warning" | "info";

export type AppNotification = {
  id: string;
  kind: NotificationKind;
  severity: NotificationSeverity;
  title: string;
  description: string;
  href: string;
  triggeredAt: number;
};

const SEVERITY_ORDER: Record<NotificationSeverity, number> = {
  error: 0,
  warning: 1,
  info: 2,
};

export const get = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args): Promise<AppNotification[]> => {
    await requireOrgAccess(ctx, args.orgId);
    const now = Date.now();
    const notifications: AppNotification[] = [];

    const settings = await ctx.db
      .query("organization_settings")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .first();
    const assetLabel = settings?.assetConfig?.assetLabel ?? "Vehículo";

    // ── 1. Caja abierta sin cerrar (abierta en un día anterior) ──────────────
    const startOfToday = ecuadorDayStart(Date.now());

    const openSessions = await ctx.db
      .query("cash_sessions")
      .withIndex("by_org_and_status", (q) =>
        q.eq("orgId", args.orgId).eq("status", "open")
      )
      .collect();

    for (const session of openSessions) {
      if (session.openedAt < startOfToday) {
        notifications.push({
          id: `caja-${session._id}`,
          kind: "caja_abierta",
          severity: "error",
          title: "Caja abierta sin cerrar",
          description: `La sesión de caja lleva abierta desde ${new Date(session.openedAt).toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "short" })}.`,
          href: "/finanzas",
          triggeredAt: session.openedAt,
        });
      }
    }

    // ── 2. Órdenes en recepción sin iniciar (>4h en Pendiente) ───────────────
    const FOUR_HOURS = 4 * 60 * 60 * 1000;
    // Las cotizaciones quedan «Pendiente» para siempre y se acumulan: el índice ni siquiera las lee
    const pendingOrders = (
      await Promise.all(
        ([undefined, "orden"] as const).map((kind) =>
          ctx.db
            .query("work_orders")
            .withIndex("by_org_and_status_and_kind", (q) => q.eq("orgId", args.orgId).eq("status", "Pendiente").eq("kind", kind))
            .collect(),
        ),
      )
    ).flat();

    for (const order of pendingOrders) {
      // Una cotización convertida cuenta desde la conversión
      const since = order.statusChangedAt ?? order.createdAt;
      if (now - since > FOUR_HOURS) {
        const client = await ctx.db.get(order.clientId);
        const elapsed = Math.floor((now - since) / (60 * 60 * 1000));
        notifications.push({
          id: `orden-pendiente-${order._id}`,
          kind: "orden_sin_iniciar",
          severity: "warning",
          title: "Orden sin iniciar reparación",
          description: `${client?.name ?? "Cliente"} · Orden #${order.number ?? "S/N"} lleva ${elapsed}h en recepción sin iniciar.`,
          href: `/ordenes`,
          triggeredAt: since,
        });
      }
    }

    // ── 3. Órdenes listas sin entregar ───────────────────────────────────────
    const readyOrders = await ctx.db
      .query("work_orders")
      .withIndex("by_org_and_status", (q) =>
        q.eq("orgId", args.orgId).eq("status", "Listo")
      )
      .collect();

    for (const order of readyOrders) {
      const client = await ctx.db.get(order.clientId);
      notifications.push({
        id: `orden-lista-${order._id}`,
        kind: "orden_lista",
        severity: "info",
        title: `${assetLabel} listo para entrega`,
        description: `${client?.name ?? "Cliente"} · Orden #${order.number ?? "S/N"} está lista y esperando al cliente.`,
        href: `/ordenes`,
        triggeredAt: order.updatedAt,
      });
    }

    // ── 4. Compras vencidas o por vencer (≤7 días) ───────────────────────────
    const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;
    // Solo las recibidas sin pagar cuyo vencimiento está cerca, no todas las compras de la historia
    const purchases = (
      await Promise.all(
        (["Pendiente", "Parcial"] as const).map((paymentStatus) =>
          ctx.db
            .query("purchases")
            .withIndex("by_org_and_status_and_paymentStatus_and_dueDate", (q) =>
              q.eq("orgId", args.orgId).eq("status", "Recibida").eq("paymentStatus", paymentStatus).gte("dueDate", 0).lte("dueDate", now + SEVEN_DAYS),
            )
            .collect(),
        ),
      )
    ).flat();

    for (const purchase of purchases) {
      if (!purchase.dueDate) continue;
      const msUntilDue = purchase.dueDate - now;

      const isOverdue = msUntilDue < 0;
      const daysLabel = isOverdue
        ? `vencida hace ${Math.abs(Math.floor(msUntilDue / 86400000))} día(s)`
        : `vence en ${Math.ceil(msUntilDue / 86400000)} día(s)`;

      notifications.push({
        id: `compra-${purchase._id}`,
        kind: "compra_vencida",
        severity: isOverdue ? "error" : "warning",
        title: isOverdue ? "Compra vencida sin pagar" : "Compra por vencer",
        description: `${purchase.supplierName} · Factura ${purchase.number ?? "S/N"} — ${daysLabel}.`,
        href: `/compras/${purchase._id}`,
        triggeredAt: purchase.dueDate,
      });
    }

    // ── Créditos vencidos o por vencer (≤3 días): solo lee los que siguen sin pagar ──
    const credits = await ctx.db
      .query("work_orders")
      .withIndex("by_org_credit", (q) =>
        q.eq("orgId", args.orgId).eq("credit.paidAt", undefined).gte("credit.dueDate", 0).lte("credit.dueDate", startOfToday + 3 * 86400000)
      )
      .collect();

    for (const order of credits) {
      if (!order.credit) continue;
      const total = money.withTax(money.sum((order.items ?? []).map((item) => item.total)), docTaxRate(order, settings)).total;
      const balance = money.sub(total, money.sum((order.payments ?? []).map((payment) => payment.amount)));
      const client = await ctx.db.get(order.clientId);
      const overdue = isOverdue(order.credit, now);
      notifications.push({
        id: `credito-${order._id}`,
        kind: "credito",
        severity: overdue ? "error" : "warning",
        title: overdue ? "Crédito vencido" : "Crédito por vencer",
        description: `${client?.name ?? "Cliente"} · Orden #${order.number ?? "S/N"} debe ${money.format(balance)} (hasta el ${creditDay(order.credit.dueDate)}).`,
        href: `/ordenes/historial?orderId=${order._id}`,
        triggeredAt: order.credit.dueDate,
      });
    }

    // ── 5. Stock bajo ─────────────────────────────────────────────────────────
    // Solo los que tienen mínimo: sin él no hay aviso, y leer todo el almacén en cada pantalla era carísimo
    const items = await ctx.db
      .query("inventory")
      .withIndex("by_org_minQuantity", (q) => q.eq("orgId", args.orgId).gte("minQuantity", 0))
      .collect();

    for (const item of items) {
      if (item.minQuantity === undefined) continue;
      if (item.quantity > item.minQuantity) continue;
      if (item.status === "Inactivo") continue;

      notifications.push({
        id: `stock-${item._id}`,
        kind: "stock_bajo",
        severity: item.quantity === 0 ? "error" : "warning",
        title: item.quantity === 0 ? "Producto sin stock" : "Stock bajo",
        description: `${item.name} · ${item.quantity} unidades (mínimo: ${item.minQuantity}).`,
        href: "/inventario",
        triggeredAt: item.updatedAt,
      });
    }

    return notifications.sort(
      (a, b) =>
        SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
        b.triggeredAt - a.triggeredAt
    );
  },
});
