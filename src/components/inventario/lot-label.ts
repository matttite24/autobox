import * as money from "@convex/lib/money";

/** "Proveedor A · $5.00 · quedan 3 · 23/12/2026" */
export const lotLabel = (lot: { supplierName?: string; label: string; unitCost: number; remaining: number; receivedAt: number }) =>
  [lot.supplierName ?? lot.label, money.format(lot.unitCost), `quedan ${lot.remaining}`, new Date(lot.receivedAt).toLocaleDateString("es-EC")].join(" · ");
