import { Suspense } from "react";
import { HistorialView } from "@/components/ordenes/historial-view";

export default function CotizacionesPage() {
  return (
    <Suspense>
      <HistorialView view="cotizaciones" />
    </Suspense>
  );
}
