"use client";

import type { TourStep } from "@/lib/tours";
import { useState, type ReactNode } from "react";
import type { Doc } from "@convex/_generated/dataModel";
import { AppHeader } from "@/components/app-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PencilIcon } from "@/components/icons";
import { documentLabel } from "@/lib/purchase-document";
import { allocateInstallments } from "@convex/lib/installments";
import { purchaseTotals } from "@convex/lib/purchaseTax";
import * as money from "@convex/lib/money";

type Purchase = Doc<"purchases"> & { supplierData?: Doc<"clients"> | null };

const date = (timestamp: number) => new Date(timestamp).toLocaleDateString("es-EC", { day: "2-digit", month: "short", year: "numeric" });

function Inline({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words font-medium">{value}</dd>
    </div>
  );
}

/** Encabezado de una compra (título, proveedor y resumen): el mismo en todas sus pantallas; solo cambian las acciones. */
export function PurchaseHeader({ purchase, actions, taxRate, zeroTaxRate, onEdit, tour }: {
  purchase: Purchase;
  actions: ReactNode;
  taxRate: number;
  zeroTaxRate: number;
  /** Editar los datos de la compra: el lápiz va junto al proveedor. */
  onEdit?: () => void;
  tour?: TourStep[];
}) {
  const [now] = useState(() => Date.now());
  const supplier = purchase.supplierData;
  const { total } = purchaseTotals(purchase.items, taxRate, zeroTaxRate);
  const paid = money.sum((purchase.payments ?? []).map((payment) => payment.amount));
  const balance = money.sub(total, paid);
  const isDraft = purchase.status === "Borrador";
  const isCanceled = purchase.status === "Cancelada";
  const isReceived = purchase.status === "Recibida";
  const isCredit = purchase.paymentTerms === "Credito";
  const overdue =
    isReceived && isCredit && Boolean(purchase.installments) && allocateInstallments(purchase.installments!, paid, now).some((i) => i.status === "Vencida");

  return (
    <>
      <AppHeader
        tour={tour}
        back={{ href: "/compras", label: "Volver a compras" }}
        title="Compra"
        hideTitle
        stacked
        inlineFilters
        actions={actions}
        filters={
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
            <span className="shrink-0 font-semibold">{documentLabel(purchase.documentType, purchase.number)}</span>
            <span aria-hidden className="hidden h-5 w-px shrink-0 bg-border sm:block" />
            <span aria-hidden className="hidden size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold text-muted-foreground sm:flex">
              {purchase.supplierName[0]?.toUpperCase()}
            </span>
            <span className="min-w-0 break-words font-semibold">{purchase.supplierName}</span>
            {supplier?.documentId && <span className="shrink-0 text-muted-foreground">RUC/CI {supplier.documentId}</span>}
            {supplier?.phone && <a href={`tel:${supplier.phone}`} className="shrink-0 text-muted-foreground hover:text-foreground">{supplier.phone}</a>}
            {supplier?.email && <a href={`mailto:${supplier.email}`} className="min-w-0 break-all text-muted-foreground hover:text-foreground">{supplier.email}</a>}
            {supplier?.address && <span className="max-w-full truncate text-muted-foreground sm:max-w-64" title={supplier.address}>{supplier.address}</span>}
            {!supplier && <span className="text-muted-foreground">Proveedor sin ficha</span>}
            {onEdit && (
              <Button variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground" aria-label="Editar datos de la compra" title="Editar datos de la compra" onClick={onEdit}>
                <PencilIcon className="size-4" />
              </Button>
            )}
          </div>
        }
      />

      {/* Resumen de la compra (sin importes): franja de ancho completo bajo el header, como la del proveedor */}
      <section aria-label="Resumen de la compra" className="shrink-0 space-y-3 border-b bg-background px-4 py-3 sm:px-6">
        <dl className="flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
          <Inline label="Tipo de compra" value={isCredit ? "Crédito" : paid > 0 && balance > 0 ? "Pago parcial" : "Contado"} />
          <Inline
            label="Estado"
            value={
              <span className="flex gap-1.5">
                <Badge variant={isCanceled ? "error" : isDraft ? "warning" : "success"}>{isReceived ? "Cargada" : purchase.status}</Badge>
                {isReceived && (
                  <Badge variant={purchase.paymentStatus === "Pagado" ? "success" : purchase.paymentStatus === "Parcial" ? "warning" : overdue ? "error" : "secondary"}>
                    {purchase.paymentStatus}
                  </Badge>
                )}
              </span>
            }
          />
          <Inline label="Fecha de compra" value={date(purchase.issueDate)} />
          {purchase.receivedAt && <Inline label="Cargada" value={date(purchase.receivedAt)} />}
          <Inline label="Ítems" value={purchase.items.length} />
          {/* A qué RUC salió la factura: importa cuando el taller factura con más de uno */}
          {purchase.xmlInfo?.buyerRuc && <Inline label="Facturado a" value={`${purchase.xmlInfo.buyerName} · ${purchase.xmlInfo.buyerRuc}`} />}
        </dl>
      </section>
    </>
  );
}
