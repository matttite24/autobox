"use client";

import { format } from "date-fns";
import type { Doc } from "@convex/_generated/dataModel";
import { PdfDocumentShell } from "./shared-document";
import * as money from "@convex/lib/money";

type SaleDoc = Doc<"sales"> & {
  clientData?: Doc<"clients"> | null;
};

export function SalePdfDocument({
  sale,
  orgName,
  fiscalName,
  taxRate,
}: {
  sale: SaleDoc;
  orgName: string;
  fiscalName?: string;
  taxRate: number;
}) {
  const items = sale.items ?? [];
  const payments = sale.payments ?? [];
  const { subtotal, tax: iva, total } = money.withTax(money.sum(items.map((item) => item.total)), taxRate);
  const paid = money.sum(payments.map((payment) => payment.amount));
  const balance = money.sub(total, paid);
  const displayFiscalName = fiscalName?.trim() || "No configurado";

  return (
    <PdfDocumentShell
      title={orgName}
      subtitle="Venta"
      headingRight={{
        top: `VENTA-${String(sale.number ?? "").padStart(4, "0")}`,
        bottom: sale.status,
      }}
      organizationLines={[
        { label: "", value: orgName },
        { label: "", value: displayFiscalName },
      ]}
      documentLines={[
        { label: "Número", value: `VENTA-${String(sale.number ?? "").padStart(4, "0")}` },
        { label: "Estado", value: sale.status },
        { label: "Fecha", value: format(new Date(sale._creationTime), "dd/MM/yyyy HH:mm") },
      ]}
      items={items}
      payments={payments}
      totals={[
        { label: "Subtotal", value: money.formatPlain(subtotal) },
        { label: `IVA (${taxRate}%)`, value: money.formatPlain(iva) },
        { label: "Total", value: money.formatPlain(total), strong: true },
        { label: "Pagado", value: money.formatPlain(paid) },
        { label: "Saldo", value: money.formatPlain(balance), strong: true },
      ]}
      footerLeft={`Creada el ${format(new Date(sale._creationTime), "dd/MM/yyyy HH:mm")}`}
      footerRight={`Estado: ${sale.status}`}
      sections={
        <div className="flex gap-2.5">
          <div className="flex-1">
            <div className="mb-1.5 text-2xs font-bold">Cliente</div>
            <div className="rounded-[10px] border border-[#e5e7eb] p-2.5">
              <div>{sale.clientName}</div>
              <div className="text-[#6b7280]">{sale.clientData?.phone ?? "Sin teléfono"}</div>
              <div className="text-[#6b7280]">{sale.clientData?.email ?? "Sin email"}</div>
              <div className="mt-2 text-[#6b7280]">Fecha: {format(new Date(sale._creationTime), "dd/MM/yyyy")}</div>
            </div>
          </div>
          <div className="flex-1">
            <div className="mb-1.5 text-2xs font-bold">Resumen</div>
            <div className="rounded-[10px] border border-[#e5e7eb] p-2.5">
              <div>Total de ítems: {items.length}</div>
              <div className="mt-1.5 text-[#6b7280]">Pagos registrados: {payments.length}</div>
              <div className="mt-1.5 text-[#6b7280]">Saldo pendiente: {money.formatPlain(balance)}</div>
            </div>
          </div>
        </div>
      }
    />
  );
}
