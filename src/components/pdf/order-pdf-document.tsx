"use client";

import { format } from "date-fns";
import type { Doc } from "@convex/_generated/dataModel";
import { PdfDocumentShell } from "./shared-document";
import { DEFAULT_ASSET_CONFIG, type AssetConfig } from "@/hooks/use-asset-config";
import * as money from "@convex/lib/money";

type OrderDoc = Doc<"work_orders"> & {
  clientName?: string;
  clientData?: Doc<"clients"> | null;
  vehicleData?: Doc<"vehicles"> | null;
};

function OrderPdfSections({ order, assetConfig }: { order: OrderDoc; assetConfig: AssetConfig }) {
  return (
    <div className="mt-1.5 flex gap-2.5">
      <div className="flex-1">
        <div className="mb-2.5">
          <div className="mb-1.5 text-2xs font-bold">Cliente</div>
          <div>{order.clientName ?? order.clientData?.name ?? "Cliente"}</div>
          <div className="text-[#6b7280]">{order.clientData?.phone ?? "Sin teléfono"}</div>
          <div className="text-[#6b7280]">{order.clientData?.email ?? "Sin email"}</div>
        </div>
        <div>
          <div className="mb-1.5 text-2xs font-bold">{assetConfig.assetLabel}</div>
          <div>
            {order.vehicleData ? `${order.vehicleData.make} ${order.vehicleData.model}` : order.vehicle ?? `Sin ${assetConfig.assetLabel.toLowerCase()}`}
          </div>
          <div className="text-[#6b7280]">
            {order.vehicleData?.plate ? `${assetConfig.identifierLabel}: ${order.vehicleData.plate}` : `Sin ${assetConfig.identifierLabel.toLowerCase()}`}
          </div>
          <div className="text-[#6b7280]">{order.vehicleData?.mileage ? `Kilometraje: ${order.vehicleData.mileage}` : "Sin kilometraje"}</div>
        </div>
      </div>
      <div className="flex-1">
        <div className="mb-1.5 text-2xs font-bold">Diagnóstico</div>
        <div className="min-h-[90px] rounded-[10px] border border-[#e5e7eb] p-2.5">
          <div className="mb-2">{order.symptoms ?? order.issue ?? "Sin síntomas registrados"}</div>
          <div className="text-[#6b7280]">{order.inspection ?? "Sin inspección registrada"}</div>
        </div>
        <div className="mt-2 text-[#6b7280]">
          Próximo kilometraje: {order.nextMileage ?? "—"}
        </div>
      </div>
    </div>
  );
}

export function OrderPdfDocument({
  order,
  orgName,
  fiscalName,
  taxRate,
  mode = "orden",
  assetConfig = DEFAULT_ASSET_CONFIG,
}: {
  order: OrderDoc;
  orgName: string;
  fiscalName?: string;
  taxRate: number;
  mode?: "orden" | "cotizacion";
  assetConfig?: AssetConfig;
}) {
  const isCotizacion = mode === "cotizacion";
  const items = order.items ?? [];
  const payments = order.payments ?? [];
  const { subtotal, tax: iva, total } = money.withTax(money.sum(items.map((item) => item.total)), taxRate);
  const paid = money.sum(payments.map((payment) => payment.amount));
  const balance = total - paid;
  const displayFiscalName = fiscalName?.trim() || "No configurado";

  return (
    <PdfDocumentShell
      title={orgName}
      subtitle={isCotizacion ? "Proforma / Cotización" : "Orden de trabajo"}
      headingRight={{
        top: `${isCotizacion ? "COT" : "ODT"}-${String(order.number ?? "").padStart(4, "0")}`,
        bottom: isCotizacion ? "Cotización" : order.status,
      }}
      organizationLines={[
        { label: "", value: orgName },
        { label: "", value: displayFiscalName },
      ]}
      documentLines={[
        { label: "Número", value: `${isCotizacion ? "COT" : "ODT"}-${String(order.number ?? "").padStart(4, "0")}` },
        { label: "Estado", value: isCotizacion ? "Cotización" : order.status },
        { label: "Fecha", value: format(new Date(order._creationTime), "dd/MM/yyyy HH:mm") },
      ]}
      items={items}
      payments={payments}
      totals={[
        { label: "Subtotal", value: money.formatPlain(subtotal) },
        { label: "IVA", value: money.formatPlain(iva) },
        { label: "Total", value: money.formatPlain(total), strong: true },
        { label: "Pagado", value: money.formatPlain(paid) },
        { label: "Saldo", value: money.formatPlain(balance), strong: true },
      ]}
      footerLeft={`${isCotizacion ? "Cotización emitida" : "Creada"} el ${format(new Date(order._creationTime), "dd/MM/yyyy HH:mm")}`}
      footerRight={isCotizacion ? "Documento no constituye factura" : `Estado: ${order.status}`}
      sections={<OrderPdfSections order={order} assetConfig={assetConfig} />}
    />
  );
}
