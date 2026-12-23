import { Suspense } from "react";
import { HistorialView } from "@/components/ordenes/historial-view";

export default function HistorialOrdenesPage() {
  return (
    <Suspense>
      <HistorialView />
    </Suspense>
  );
}
