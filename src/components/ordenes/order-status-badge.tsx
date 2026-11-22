import { Badge } from "@/components/ui/badge";

type BadgeVariant = NonNullable<React.ComponentProps<typeof Badge>["variant"]>;

const STATUS_VARIANTS: Record<string, BadgeVariant> = {
  Pendiente: "secondary",
  "En Progreso": "info",
  Listo: "success",
  Entregado: "outline",
  Completada: "default",
  Cancelada: "error",
};

/** Color de acento de cada estado (franja del drawer y barra de progreso). */
export const ORDER_STATUS_ACCENT: Record<string, string> = {
  Pendiente: "bg-muted-foreground",
  "En Progreso": "bg-info",
  Listo: "bg-success",
  Entregado: "bg-primary",
  Completada: "bg-primary",
  Cancelada: "bg-destructive",
};

/** Estilo del botón que lleva A cada estado (el color de destino, no el del estado actual). */
export const ORDER_STATUS_ACTION: Record<string, string> = {
  "En Progreso": "bg-info text-white border-transparent hover:bg-info/90",
  Listo: "bg-success text-white border-transparent hover:bg-success/90",
  Entregado: "bg-primary text-primary-foreground border-transparent hover:bg-primary/90",
  Completada: "bg-primary text-primary-foreground border-transparent hover:bg-primary/90",
};

export const ORDER_STATUS_LABELS: Record<string, string> = {
  Pendiente: "Recepción",
  "En Progreso": "En Reparación",
  Listo: "Terminado",
  Entregado: "Entregado",
  Completada: "Completada",
  Cancelada: "Anulada",
};

export function OrderStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  return (
    <Badge variant={STATUS_VARIANTS[status] ?? "secondary"} className={className}>
      {ORDER_STATUS_LABELS[status] ?? status}
    </Badge>
  );
}

export function ProformaBadge({ label = "Proforma", className }: { label?: string; className?: string }) {
  return (
    <Badge variant="warning" className={className}>
      {label}
    </Badge>
  );
}
