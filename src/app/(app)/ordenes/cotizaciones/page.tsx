import { Suspense } from "react";
import { OrderHistoryList } from "@/components/ordenes/order-history-list";

export default function CotizacionesPage() {
  return (
    <Suspense>
      <OrderHistoryList view="cotizaciones" />
    </Suspense>
  );
}
