import { CheckIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { ORDER_STATUS_ACCENT, ORDER_STATUS_LABELS as DEFAULT_LABELS } from "./order-status-badge";

/** Pasos del flujo de una orden de trabajo, en orden. */
const ORDER_STEPS = ["Pendiente", "En Progreso", "Listo", "Entregado", "Completada"];

/**
 * Barra de progreso del flujo: pasos hechos, paso actual y pasos que faltan.
 * Una orden anulada no tiene flujo, así que se muestra un aviso en su lugar.
 * Los pasos completados pueden ser botones (`onStepClick`) para regresar la orden a ese estado.
 */
export function OrderStatusProgress({
  status,
  className,
  onStepClick,
  steps = ORDER_STEPS,
  labels = DEFAULT_LABELS,
  cancelledText = "Orden anulada: ya no admite cambios.",
  accents = ORDER_STATUS_ACCENT,
}: {
  status: string;
  className?: string;
  /** Si se pasa, los pasos ya completados son pulsables para regresar a ellos. */
  onStepClick?: (step: string) => void;
  /** Pasos del flujo (por defecto, los de una orden de trabajo). */
  steps?: string[];
  labels?: Record<string, string>;
  cancelledText?: string;
  /** Color de cada estado (clase de fondo). */
  accents?: Record<string, string>;
}) {
  const STEPS = steps;
  const ORDER_STATUS_LABELS = labels;
  if (status === "Cancelada") {
    return (
      <div className={cn("rounded-lg bg-destructive/8 px-3 py-2 text-sm font-medium text-destructive-foreground", className)}>
        {cancelledText}
      </div>
    );
  }

  const current = STEPS.indexOf(status);
  const accent = accents[status] ?? "bg-muted-foreground";

  return (
    <ol className={cn("flex min-w-0 items-center px-1 py-1", className)} aria-label="Progreso de la orden">
      {STEPS.map((step, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li
            key={step}
            aria-current={active ? "step" : undefined}
            className={cn("flex items-center", index < STEPS.length - 1 && "flex-1")}
          >
            <span className="flex items-center gap-2" title={ORDER_STATUS_LABELS[step]}>
              {(() => {
                const circleClass = cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full border",
                  done && "border-transparent bg-foreground/15 text-muted-foreground",
                  active && cn("border-transparent text-primary-foreground ring-4 ring-foreground/10", accent),
                  !done && !active && "border-muted-foreground/70 bg-background",
                );
                const content = (
                  <>
                    {done && <CheckIcon className="size-3" />}
                    {active && <span className="size-1.5 rounded-full bg-primary-foreground" />}
                  </>
                );
                return done && onStepClick ? (
                  <button
                    type="button"
                    className={cn(circleClass, "cursor-pointer transition-colors hover:bg-foreground/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring")}
                    title={`Regresar a ${ORDER_STATUS_LABELS[step]}`}
                    aria-label={`Regresar a ${ORDER_STATUS_LABELS[step]}`}
                    onClick={() => onStepClick(step)}
                  >
                    {content}
                  </button>
                ) : (
                  <span className={circleClass}>{content}</span>
                );
              })()}
              {/* Solo el paso actual muestra su nombre; los demás lo exponen por tooltip y lectores de pantalla */}
              <span className={cn("whitespace-nowrap text-xs", active ? "font-semibold text-foreground" : "sr-only")}>
                {ORDER_STATUS_LABELS[step]}
              </span>
            </span>
            {index < STEPS.length - 1 && (
              <span className="mx-1 h-px min-w-1.5 flex-1 sm:mx-2 sm:min-w-3 bg-border" aria-hidden="true" />
            )}
          </li>
        );
      })}
    </ol>
  );
}
