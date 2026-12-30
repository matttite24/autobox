/**
 * Bitácora de una orden: qué cambió, cuándo y quién. Las órdenes anteriores a la bitácora solo tienen
 * las fechas que ya se guardaban; `orderHistory` las junta con lo anotado.
 */
import { getAuthUserId } from "@convex-dev/auth/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import * as money from "./money";
import { listSymptoms } from "./symptoms";

export type LogEntry = {
  kind: "creada" | "estado" | "item" | "pago" | "motivo" | "dato";
  text: string;
  /** Id del pago anotado, para no repetirlo con su fecha guardada. */
  ref?: string;
  /** Fecha que forma parte del cambio (p. ej. la entrega estimada). */
  when?: number;
};

export async function logOrder(ctx: MutationCtx, order: { _id: Id<"work_orders">; orgId: Id<"organizations"> }, entries: LogEntry[], by?: Id<"users">) {
  if (entries.length === 0) return;
  // `by`: quién actúa cuando no hay sesión de la app (el asistente)
  const userId = by ?? (await getAuthUserId(ctx)) ?? undefined;
  const at = Date.now();
  for (const entry of entries) {
    await ctx.db.insert("work_order_events", { orgId: order.orgId, orderId: order._id, userId, at, ...entry });
  }
}

export const STATUS_NAMES: Record<Doc<"work_orders">["status"], string> = {
  Pendiente: "Recepción",
  "En Progreso": "En reparación",
  Listo: "Terminado",
  Entregado: "Entregado",
  Completada: "Completada",
  Cancelada: "Anulada",
};

type Item = NonNullable<Doc<"work_orders">["items"]>[number];

export function itemChanges(before: Item[], after: Item[]): LogEntry[] {
  const previous = new Map(before.map((item) => [item.id, item]));
  const kept = new Set(after.map((item) => item.id));
  const entries: LogEntry[] = [];
  const add = (text: string) => entries.push({ kind: "item", text });
  for (const item of after) {
    const old = previous.get(item.id);
    if (!old) {
      add(`Se agregó ${item.quantity} × ${item.description} a ${money.format(item.unitPrice)}`);
      continue;
    }
    if (old.description !== item.description) add(`«${old.description}» pasó a llamarse «${item.description}»`);
    if (old.quantity !== item.quantity) add(`${item.description}: cantidad ${old.quantity} → ${item.quantity}`);
    if (old.unitPrice !== item.unitPrice) add(`${item.description}: precio ${money.format(old.unitPrice)} → ${money.format(item.unitPrice)}`);
  }
  for (const item of before) {
    if (!kept.has(item.id)) add(`Se quitó ${item.quantity} × ${item.description}`);
  }
  return entries;
}

/** Motivos agregados o quitados al editar la lista. */
export function reasonChanges(before: string, after: string): LogEntry[] {
  const texts = (symptoms: string) => listSymptoms({ symptoms }).map((symptom) => symptom.text);
  const left = texts(before);
  const entries: LogEntry[] = [];
  for (const text of texts(after)) {
    const index = left.indexOf(text);
    if (index >= 0) left.splice(index, 1);
    else entries.push({ kind: "motivo", text: `Motivo agregado: ${text}` });
  }
  for (const text of left) entries.push({ kind: "motivo", text: `Motivo quitado: ${text}` });
  return entries;
}
