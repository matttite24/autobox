import { Skeleton } from "@/components/ui/skeleton";

/**
 * El título lo reserva la barra superior del shell.
 * Se ve en cuanto se toca un módulo que todavía no está precargado, para que el clic no parezca perdido.
 * Además permite a Next precargar las pantallas, que aquí se generan en el servidor.
 */
export default function Loading() {
  return (
    <div role="status" aria-label="Cargando" className="flex flex-1 flex-col gap-3 p-4 sm:p-6">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
    </div>
  );
}
