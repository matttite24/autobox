import { Suspense } from "react";
import { OrderHistoryList } from "@/components/ordenes/order-history-list";

export default function HistorialOrdenesPage() {
  return (
    <Suspense>
      <OrderHistoryList view="historial" />
    </Suspense>
  );
}
