import { cn } from "@/lib/utils";

/** Bloque hundido para datos secundarios dentro de drawers (listas, resúmenes, notas). */
export function InsetPanel({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="inset-panel"
      className={cn("rounded-lg border bg-muted/30", className)}
      {...props}
    />
  );
}
