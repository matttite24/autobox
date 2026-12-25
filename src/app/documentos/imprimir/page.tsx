"use client";

import { purchaseTotals } from "@convex/lib/purchaseTax";
import { docTaxRate } from "@convex/lib/taxes";
import { activeSymptomsText } from "@convex/lib/symptoms";
import { Suspense, useEffect, useRef } from "react";
import { useQuery } from "convex-helpers/react/cache";
import type { Id } from "@convex/_generated/dataModel";
import { useSearchParams } from "next/navigation";
import { api } from "@convex/_generated/api";
import { A4Document, A4_CSS, type A4Data } from "@/components/documentos/a4-document";
import { CashDocument } from "@/components/documentos/cash-document";
import { LabelDocument } from "@/components/documentos/label-document";
import type { LineItem, Payment } from "@/components/documentos/types";
import { TicketDocument } from "@/components/documentos/ticket-document";
import { IntakeTicket, type IntakeData } from "@/components/documentos/intake-ticket";
import { listSymptoms } from "@convex/lib/symptoms";
import { creditDay } from "@convex/lib/credit";
import * as money from "@convex/lib/money";
import { docLabel } from "@convex/lib/stockMovement";

type Kind = "orden" | "ingreso" | "cotizacion" | "venta" | "etiqueta" | "caja";

function DocumentPrintPage() {
  const params = useSearchParams();
  const kind = params.get("kind") as Kind | null;
  const id = params.get("id");
  // El ingreso se entrega al cliente en el momento: solo existe como ticket
  const isTicket = params.get("format") === "ticket" || kind === "ingreso";
  const width = params.get("w") === "58" ? 58 : 80;
  const isLabel = kind === "etiqueta";
  const printedRef = useRef(false);
  const ticketRef = useRef<HTMLDivElement>(null);

  const order = useQuery(api.work_orders.getById, (kind === "orden" || kind === "ingreso" || kind === "cotizacion") && id ? { id: id as Id<"work_orders"> } : "skip");
  const sale = useQuery(api.sales.getById, kind === "venta" && id ? { id: id as Id<"sales"> } : "skip");
  const product = useQuery(api.inventory.getById, isLabel && id ? { id: id as Id<"inventory"> } : "skip");
  const cash = useQuery(api.cashSessions.get, kind === "caja" && id ? { id: id as Id<"cash_sessions"> } : "skip");
  const source = kind === "caja" ? cash : isLabel ? product : kind === "venta" ? sale : order;
  const settings = useQuery(api.organizations.settings, source ? { orgId: source.orgId } : "skip");

  // Un taller sin datos guardados en Ajustes igual encabeza con su nombre
  const org = useQuery(api.organizations.current, source ? { orgId: source.orgId } : "skip");

  const ready = Boolean(kind && source && settings !== undefined && org !== undefined);

  useEffect(() => {
    document.title = "Imprimir documento";
    const close = () => window.close();
    window.addEventListener("afterprint", close);
    return () => window.removeEventListener("afterprint", close);
  }, []);

  useEffect(() => {
    if (!ready || printedRef.current) return;

    const timer = window.setTimeout(async () => {
      // El rollo no tiene alto fijo y CSS no admite "80mm auto": se mide el ticket y se pide una página de ese largo
      const paper = ticketRef.current;
      if (paper) {
        await document.fonts.ready;
        const height = Math.ceil((paper.offsetHeight * 25.4) / 96) + 1;
        const page = document.createElement("style");
        page.textContent = `@page { size: ${width}mm ${height}mm; margin: 0; }
          @media print { html, body { margin: 0 !important; padding: 0 !important; width: ${width}mm; height: auto !important; min-height: 0 !important; } }`;
        document.head.appendChild(page);
      }
      window.parent?.postMessage({ type: "autobox-print-ready" }, "*");
      printedRef.current = true;
      window.setTimeout(() => window.print(), 100);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [ready, width]);

  if (source === null) {
    return <div className="p-6 text-sm text-destructive-foreground">Documento no encontrado.</div>;
  }
  if (!ready || !kind || !source) {
    return <div className="p-6 text-sm text-muted-foreground">Cargando documento...</div>;
  }

  const organization = {
    name: settings?.commercialName || org?.name || "",
    ruc: settings?.ruc,
    address: settings?.address,
    contact: settings?.contact,
  };
  let sheet: A4Data | null = null;
  let ticket = null;
  let label = null;
  let intake: IntakeData | null = null;

  if (kind === "etiqueta" && "salePrice" in source) {
    label = {
      workshop: organization.name,
      name: source.name ?? "",
      sku: source.sku ?? source.code ?? "",
      location: source.location,
      price: money.format(source.salePrice ?? 0),
    };
  } else if (kind === "ingreso" && "vehicleData" in source) {
    const asset = settings?.assetConfig;
    const vehicle = source.vehicleData;
    const dateTime = (at: number) => new Date(at).toLocaleString("es-EC", { dateStyle: "short", timeStyle: "short" });
    intake = {
      organization,
      number: String(source.number ?? ""),
      date: dateTime(source._creationTime),
      client: [
        ["Nombre", source.clientData?.name ?? source.clientName],
        ["CI/RUC", source.clientData?.documentId],
        ["Teléfono", source.clientData?.phone],
      ],
      assetLabel: asset?.assetLabel ?? "Vehículo",
      asset: vehicle
        ? [
            [asset?.identifierLabel ?? "Placa", vehicle.plate],
            ["Modelo", [vehicle.make, vehicle.model, vehicle.version, vehicle.year].filter(Boolean).join(" ")],
            ["Color", vehicle.color],
            ["VIN", vehicle.vin],
            ["Serie", vehicle.serialNumber],
            ["Km", source.mileage],
          ]
        : [],
      symptoms: listSymptoms(source).filter((symptom) => !symptom.voided).map((symptom) => symptom.text),
      inspection: source.inspection,
      delivery: [
        ["Técnico", source.assignedWorkerData?.name],
        ["Entrega estimada", source.estimatedDeliveryDate ? dateTime(source.estimatedDeliveryDate) : undefined],
      ],
    };
  } else if (kind !== "etiqueta" && kind !== "caja" && kind !== "ingreso" && "clientData" in source) {
    const items: LineItem[] = source.items ?? [];
    const payments: Payment[] = kind === "cotizacion" ? [] : (source.payments ?? []);
    const taxRate = docTaxRate(source, settings);
    // Mismo cálculo que usa la app al cobrar: el IVA se suma al total de los ítems
    const { subtotal, tax, total, zeroBase } = purchaseTotals(items, taxRate);
    const paid = money.sum(payments.map((payment) => payment.amount));
    const balance = money.sub(total, paid);
    const number = kind === "venta" ? docLabel("VTA", source.number) : String(source.number ?? "");
    const vehicle = "vehicleData" in source ? source.vehicleData : null;
    const clientName = source.clientData?.name ?? ("clientName" in source ? source.clientName : "");
    const asset = settings?.assetConfig;
    const mileage = "mileage" in source ? source.mileage : undefined;
    const date = new Date(source._creationTime).toLocaleDateString();
    const creditDue = "credit" in source && source.credit && balance > 0 ? creditDay(source.credit.dueDate) : undefined;
    const amounts = { items, subtotal, tax, total, zeroBase, paid, balance, creditDue };

    sheet = {
      kind,
      organization,
      number: kind === "cotizacion" ? `COT-${number.padStart(4, "0")}` : number,
      date,
      status: kind === "cotizacion" ? undefined : source.status,
      client: {
        name: clientName,
        documentId: source.clientData?.documentId,
        phone: source.clientData?.phone,
        email: source.clientData?.email,
      },
      asset: vehicle
        ? {
            label: asset?.assetLabel ?? "Vehículo",
            identifierLabel: asset?.identifierLabel ?? "Placa",
            description: [vehicle.make, vehicle.model, vehicle.version, vehicle.year].filter(Boolean).join(" "),
            identifier: vehicle.plate,
            details: [["Color", vehicle.color], ["VIN", vehicle.vin], ["Serie", vehicle.serialNumber], ["Km", mileage]],
          }
        : undefined,
      symptoms: "symptoms" in source ? activeSymptomsText(source) : undefined,
      inspection: "inspection" in source ? source.inspection : undefined,
      payments,
      taxRate,
      ...amounts,
    };

    ticket = {
      organization,
      title: kind === "venta" ? "Venta" : "Orden",
      number,
      date,
      client: clientName,
      vehicle: vehicle ? [vehicle.make, vehicle.model, vehicle.version, vehicle.plate].filter(Boolean).join(" ") : undefined,
      ...amounts,
    };
  }

  // La página del ticket se define al imprimir, con el largo medido
  const pageRule = isTicket ? "" : isLabel ? "@page { size: 62mm 29mm; margin: 1mm; }" : "@page { size: A4; margin: 12mm; }";

  return (
    <div className={`print-root min-h-screen text-zinc-900 print:!min-h-0 print:!p-0 ${isTicket || isLabel ? "bg-gray-100 flex justify-center p-4" : "bg-[#e9e9e6] p-6"}`}>
      {/* <style> normal: styled-jsx descarta las reglas completas que se interpolan */}
      <style>{`
        ${pageRule}
        @media print {
          html, body { background: #ffffff !important; }
          body * { visibility: hidden; }
          .print-root, .print-root * { visibility: visible; }
          .print-root { position: absolute; top: 0; left: 0; right: 0; min-height: 0; padding: 0; background: white; display: block; }
        }
        ${isTicket || isLabel ? "" : A4_CSS}
      `}</style>

      {intake ? (
        <div className="h-fit shadow-md print:shadow-none">
          <IntakeTicket ref={ticketRef} data={intake} width={width} />
        </div>
      ) : isTicket && ticket ? (
        <div className="h-fit shadow-md print:shadow-none">
          <TicketDocument ref={ticketRef} data={ticket} width={width} />
        </div>
      ) : kind === "caja" && "movements" in source ? (
        <CashDocument data={{ workshop: organization.name, ...source }} />
      ) : label ? (
        <div className="h-fit shadow-md print:shadow-none">
          <LabelDocument {...label} />
        </div>
      ) : (
        sheet && <A4Document data={sheet} />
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
