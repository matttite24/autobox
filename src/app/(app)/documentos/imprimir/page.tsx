"use client";

import { Suspense, useEffect, useMemo, useRef } from "react";
import { useQuery } from "convex/react";
import type { Id } from "@convex/_generated/dataModel";
import { useSearchParams } from "next/navigation";
import { api } from "@convex/_generated/api";
import { resolveTemplates, DOC_SHARED_CSS, TICKET_PRINT_CSS, LABEL_PRINT_CSS, type BlockTemplate } from "@/lib/block-templates";
import { useDocumentTemplates } from "@/hooks/use-document-templates";
import { BlockList, type LineItem, type Payment, type PrintContext } from "@/components/plantillas/block-renderer";
import * as money from "@convex/lib/money";

function formatMoney(value: number) {
  return money.formatPlain(value);
}

function DocumentPrintPage() {
  const params = useSearchParams();
  const kind = params.get("kind") as "orden" | "cotizacion" | "venta" | "compra" | "etiqueta" | "ticket" | null;
  const id = params.get("id");
  const templateId = params.get("templateId");
  const printedRef = useRef(false);

  const order = useQuery(api.work_orders.getById, (kind === "orden" || kind === "cotizacion") && id ? { id: id as Id<"work_orders"> } : "skip");
  const sale = useQuery(api.sales.getById, (kind === "venta" || kind === "ticket") && id ? { id: id as Id<"sales"> } : "skip");
  const purchase = useQuery(api.purchases.getById, kind === "compra" && id ? { id: id as Id<"purchases"> } : "skip");
  const product = useQuery(api.inventory.getById, kind === "etiqueta" && id ? { id: id as Id<"inventory"> } : "skip");
  const orgId = (kind === "orden" || kind === "cotizacion") ? order?.orgId
    : (kind === "venta" || kind === "ticket") ? sale?.orgId
    : kind === "compra" ? purchase?.orgId
    : kind === "etiqueta" ? product?.orgId
    : undefined;
  const settings = useQuery(api.organizations.settings, orgId ? { orgId } : "skip");
  const { templates: savedTemplates, isLoading: templatesLoading } = useDocumentTemplates(orgId);

  useEffect(() => {
    document.title = "Imprimir documento";
  }, []);

  const source = (kind === "orden" || kind === "cotizacion") ? order
    : (kind === "venta" || kind === "ticket") ? sale
    : kind === "compra" ? purchase
    : kind === "etiqueta" ? product
    : undefined;

  const templates = useMemo((): BlockTemplate[] => {
    const base = resolveTemplates(savedTemplates);
    // For specialized kinds filter to matching kind; fallback to all if none saved
    if (kind === "cotizacion" || kind === "etiqueta" || kind === "ticket") {
      const filtered = base.filter((t) => t.kind === kind);
      return filtered.length > 0 ? filtered : base;
    }
    return base;
  }, [savedTemplates, kind]);
  const template = templates.find((item) => item.id === templateId) ?? templates[0];

  const context = useMemo<PrintContext>(() => {
    if (!source || !settings) return {};
    const organization = {
      name: settings.commercialName ?? "",
      fiscalName: settings.fiscalName ?? "",
    };

    if (kind === "orden" && "clientData" in source && "vehicleData" in source) {
      const allItems: LineItem[] = source.items ?? [];
      const payments: Payment[] = source.payments ?? [];
      const subtotal = allItems.reduce((acc, item) => acc + item.total, 0);
      const paid = payments.reduce((acc, payment) => acc + payment.amount, 0);
      return {
        organization,
        client: source.clientData ?? {},
        vehicle: source.vehicleData ?? {},
        items: allItems,
        payments,
        totals: {
          subtotal: formatMoney(subtotal),
          iva: "",
          total: formatMoney(subtotal),
          paid: formatMoney(paid),
          balance: formatMoney(subtotal - paid),
        },
        facturacion: {
          status: source.facturacionStatus ?? "",
          label: source.facturacionLabel ?? "",
        },
        order: {
          ...source,
          createdAt: new Date(source._creationTime).toLocaleString(),
          updatedAt: new Date(source._creationTime).toLocaleString(),
        },
      };
    }

    if (kind === "cotizacion" && "clientData" in source) {
      const allItems: LineItem[] = source.items ?? [];
      const subtotal = allItems.reduce((acc, item) => acc + item.total, 0);
      const taxRate = (settings.taxRate ?? 0) / 100;
      const iva = subtotal * taxRate;
      const total = subtotal + iva;
      const cotNum = `COT-${String(source.number ?? "").padStart(4, "0")}`;
      return {
        organization,
        client: source.clientData ?? {},
        vehicle: ("vehicleData" in source ? (source as Record<string, unknown>).vehicleData : null) ?? {},
        items: allItems,
        payments: [],
        totals: {
          subtotal: formatMoney(subtotal),
          iva: formatMoney(iva),
          total: formatMoney(total),
          paid: formatMoney(0),
          balance: formatMoney(total),
        },
        facturacion: { status: "", label: "" },
        order: {
          ...source,
          number: cotNum,
          status: "Cotización",
          createdAt: new Date(source._creationTime).toLocaleString(),
          updatedAt: new Date(source._creationTime).toLocaleString(),
        },
      };
    }

    if (kind === "venta" && "clientData" in source) {
      const allItems: LineItem[] = source.items ?? [];
      const payments: Payment[] = source.payments ?? [];
      const subtotal = allItems.reduce((acc, item) => acc + item.total, 0);
      const paid = payments.reduce((acc, payment) => acc + payment.amount, 0);
      return {
        organization,
        sale: {
          ...source,
          createdAt: new Date(source._creationTime).toLocaleString(),
          updatedAt: new Date(source._creationTime).toLocaleString(),
        },
        client: source.clientData ?? {},
        items: allItems,
        payments,
        totals: {
          subtotal: formatMoney(subtotal),
          iva: "",
          total: formatMoney(subtotal),
          paid: formatMoney(paid),
          balance: formatMoney(subtotal - paid),
        },
        facturacion: {
          status: source.facturacionStatus ?? "",
          label: source.facturacionLabel ?? "",
        },
      };
    }

    if (kind === "etiqueta" && "salePrice" in source) {
      return {
        organization,
        product: {
          name: source.name ?? "",
          sku: source.sku ?? source.code ?? "",
          code: source.code ?? "",
          location: source.location ?? "",
          description: source.description ?? "",
          salePrice: money.format((source.salePrice ?? 0)),
          costPrice: money.format((source.costPrice ?? 0)),
        },
      };
    }

    if (kind === "ticket" && "clientData" in source) {
      const allItems: LineItem[] = source.items ?? [];
      const payments: Payment[] = source.payments ?? [];
      const subtotal = allItems.reduce((acc, item) => acc + item.total, 0);
      const taxRate = (settings.taxRate ?? 0) / 100;
      const iva = subtotal * taxRate;
      const total = subtotal + iva;
      const paid = payments.reduce((acc, p) => acc + p.amount, 0);

      return {
        organization,
        document: {
          number: source.number ?? "",
          createdAt: new Date(source._creationTime).toLocaleString(),
          status: source.status ?? "",
        },
        client: source.clientData ?? {},
        items: allItems,
        totals: {
          subtotal: formatMoney(subtotal),
          iva: formatMoney(iva),
          total: formatMoney(total),
          paid: formatMoney(paid),
          balance: formatMoney(total - paid),
        },
      };
    }

    return { organization };
  }, [kind, settings, source]);

  const isLoading = source === undefined || settings === undefined || templatesLoading;
  const isMissing = source !== undefined && source !== null && !source;
  const readyToPrint = Boolean(source && settings && !templatesLoading && template);
  const isTicket = kind === "ticket";
  const isLabel = kind === "etiqueta";

  useEffect(() => {
    if (!readyToPrint || printedRef.current) return;

    const timer = window.setTimeout(() => {
      window.parent?.postMessage({ type: "autobox-print-ready" }, "*");
      printedRef.current = true;
      window.setTimeout(() => window.print(), 100);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [readyToPrint]);

  useEffect(() => {
    const handleAfterPrint = () => window.close();
    window.addEventListener("afterprint", handleAfterPrint);
    return () => window.removeEventListener("afterprint", handleAfterPrint);
  }, []);

  if (isLoading) {
    return <div className="p-6 text-sm text-muted-foreground">Cargando documento...</div>;
  }
  if (isMissing) {
    return <div className="p-6 text-sm text-destructive-foreground">Documento no encontrado.</div>;
  }

  const pageSize = isTicket ? "80mm auto" : isLabel ? "62mm 29mm" : "A4";
  const pageMargin = isTicket ? "3mm 4mm" : isLabel ? "1mm" : "12mm";
  const opts = { identifierLabel: settings?.assetConfig?.identifierLabel, assetLabel: settings?.assetConfig?.assetLabel };

  return (
    <div className={`print-root min-h-screen text-zinc-900 ${isTicket || isLabel ? "bg-gray-100 flex justify-center p-4" : "bg-[#e9e9e6] p-6"}`}>
      <style jsx global>{`
        @page { size: ${pageSize}; margin: ${pageMargin}; }
        @media print {
          html, body { background: #ffffff !important; }
          body * { visibility: hidden; }
          .print-root, .print-root * { visibility: visible; }
          .print-root { position: absolute; inset: 0; padding: 0; background: white; display: block; }
          .doc-shell { box-shadow: none !important; border: none !important; }
        }
        ${isTicket ? TICKET_PRINT_CSS : isLabel ? LABEL_PRINT_CSS : DOC_SHARED_CSS}
      `}</style>

      {template && (
        isTicket ? (
          <div style={{ width: "80mm", background: "white", padding: "4px", boxShadow: "0 2px 12px rgba(0,0,0,0.1)" }}>
            <BlockList blocks={template.blocks} kind={template.kind} context={context} opts={opts} />
          </div>
        ) : isLabel ? (
          <div style={{ width: "62mm", minHeight: "29mm", background: "white", overflow: "hidden", boxShadow: "0 2px 12px rgba(0,0,0,0.1)" }}>
            <BlockList blocks={template.blocks} kind={template.kind} context={context} opts={opts} />
          </div>
        ) : (
          <div className="doc-shell">
            <div className="doc-body">
              <BlockList blocks={template.blocks} kind={template.kind} context={context} opts={opts} />
            </div>
          </div>
        )
      )}
    </div>
  );
}

export default function DocumentPrintPageWrapper() {
  return (
    <Suspense>
      <DocumentPrintPage />
    </Suspense>
  );
}
