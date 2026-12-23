"use client";

import { Suspense } from "react";
import { useQuery } from "convex-helpers/react/cache";
import type { Id } from "@convex/_generated/dataModel";
import { useParams, useSearchParams } from "next/navigation";
import { api } from "@convex/_generated/api";
import { DEFAULT_ASSET_CONFIG } from "@/hooks/use-asset-config";
import { PdfTabLoader } from "@/components/pdf/pdf-tab-loader";
import { OrderPdfDocument } from "@/components/pdf/order-pdf-document";

function OrderPdfClientPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const id = params.id;
  const mode = searchParams.get("mode") === "cotizacion" ? "cotizacion" : "orden";
  const order = useQuery(api.work_orders.getById, id ? { id: id as Id<"work_orders"> } : "skip");
  const settings = useQuery(api.organizations.settings, order?.orgId ? { orgId: order.orgId } : "skip");

  if (order === undefined || settings === undefined) {
    return <div className="p-6 text-sm text-muted-foreground">Cargando orden...</div>;
  }
  if (!order) {
    return <div className="p-6 text-sm text-destructive-foreground">Orden no encontrada.</div>;
  }

  const prefix = mode === "cotizacion" ? "COT" : "ODT";

  return (
    <PdfTabLoader
      title={`${prefix}-${String(order.number ?? "").padStart(4, "0")}`}
      pdfDocument={
        <OrderPdfDocument
          order={order}
          orgName={settings?.commercialName ?? "Taller"}
          fiscalName={settings?.fiscalName}
          taxRate={settings?.taxRate ?? 15}
          mode={mode}
          assetConfig={settings?.assetConfig ? { ...DEFAULT_ASSET_CONFIG, ...settings.assetConfig, AssetIcon: DEFAULT_ASSET_CONFIG.AssetIcon } : DEFAULT_ASSET_CONFIG}
        />
      }
    />
  );
}

export default function OrderPdfClientPageWrapper() {
  return (
    <Suspense>
      <OrderPdfClientPage />
    </Suspense>
  );
}
