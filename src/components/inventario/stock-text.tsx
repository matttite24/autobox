import { stockLevel } from "@convex/lib/stockLevel";
import { cn } from "@/lib/utils";

const COLORS = { ok: "text-success-foreground", low: "text-warning-foreground", out: "text-destructive-foreground" } as const;

/** Existencias en una lista de búsqueda: verde si hay, naranja si llegó al mínimo del producto y rojo si no queda. */
export function StockText({ quantity, minQuantity, label = "Stock", className }: { quantity: number; minQuantity?: number; label?: string; className?: string }) {
  const level = stockLevel({ quantity, minQuantity });
  return (
    <span className={cn("font-medium tabular-nums", COLORS[level], className)}>
      {label} {quantity}
    </span>
  );
}
