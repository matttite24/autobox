/** True si la marca de tiempo trae una hora real; medianoche exacta se interpreta como "solo fecha". */
export function hasTime(timestamp: number) {
  const date = new Date(timestamp);
  return date.getHours() !== 0 || date.getMinutes() !== 0;
}

/** "vie, 26 jun" o "vie, 26 jun · 17:30" si la entrega tiene hora. */
export function formatDelivery(timestamp: number) {
  const date = new Date(timestamp);
  const day = date.toLocaleDateString("es-EC", { weekday: "short", day: "2-digit", month: "short" });
  return hasTime(timestamp)
    ? `${day} · ${date.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit", hour12: false })}`
    : day;
}

/** Valor "HH:MM" para un input type="time"; vacío si solo hay fecha. */
export function toTimeInput(timestamp: number | undefined) {
  if (!timestamp || !hasTime(timestamp)) return "";
  const date = new Date(timestamp);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export type DeliveryUrgency = "overdue" | "today" | "later";

/**
 * Qué tan urgente es una entrega. Con hora, "vencida" es haber pasado esa hora; solo con fecha, es haber pasado el día.
 */
export function deliveryUrgency(timestamp: number, now: number = Date.now()): DeliveryUrgency {
  const date = new Date(timestamp);
  const today = new Date(now);
  const sameDay = date.toDateString() === today.toDateString();
  if (hasTime(timestamp) ? timestamp < now : date < new Date(today.getFullYear(), today.getMonth(), today.getDate())) {
    return "overdue";
  }
  return sameDay ? "today" : "later";
}

/** Días completos transcurridos desde una marca de tiempo. */
export function daysSince(timestamp: number, now: number = Date.now()) {
  return Math.max(0, Math.floor((now - timestamp) / 86_400_000));
}
