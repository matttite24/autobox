import type { Doc } from "@convex/_generated/dataModel";
import { invoiceLabel, type Invoice } from "@/components/facturacion/invoice-card";
import { cn } from "@/lib/utils";

type Invoiceable = { status: string } & Pick<Doc<"sales">, "facturacionStatus" | "facturacionLabel">;

/** En qué va la factura de una orden o venta cerrada. Una de prueba se indica como tal: la real sigue pendiente. */
export function InvoiceStatus({ doc, test }: { doc: Invoiceable; test?: Invoice["estado"] }) {
  // Anulada pero facturada: la factura sigue vigente hasta que se anule o tenga nota de crédito
  const voided = doc.status === "Cancelada" && (doc.facturacionStatus === "enviada" || doc.facturacionStatus === "enviando");
  if (voided) {
    return (
      <span className="inline-flex items-center gap-2 text-sm">
        <span className="size-1.5 shrink-0 rounded-full bg-warning" aria-hidden="true" />
        Facturada · revisar anulación
      </span>
    );
  }
  if (doc.status !== "Completada") return <span className="text-sm text-muted-foreground">—</span>;
  const { facturacionStatus: status, facturacionLabel: label } = doc;
  const [dot, text] =
    status === "error"
      ? ["bg-destructive", "Rechazada"]
      : status === "enviando"
        ? ["bg-warning", label ?? "Factura en proceso"]
        : status === "enviada"
          ? [label?.startsWith("Facturado") ? "bg-success" : "bg-warning", label ?? "Facturada"]
          : test
            ? [test === "RECHAZADA" ? "bg-destructive" : "bg-info", `Prueba · ${invoiceLabel(test)}`]
            : ["bg-muted-foreground/50", "Sin facturar"];
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <span className={cn("size-1.5 shrink-0 rounded-full", dot)} aria-hidden="true" />
      {text}
    </span>
  );
}
