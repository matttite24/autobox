"use client";

import type { CSSProperties, ReactNode } from "react";
import {
  type AnyBlock,
  type TemplateKind,
  type HeaderConfig,
  type DocMetaConfig,
  type SectionConfig,
  type ClientConfig,
  type VehicleConfig,
  type DiagnosisConfig,
  type ItemsTableConfig,
  type TotalsConfig,
  type BillingConfig,
  type TextConfig,
  type SpacerConfig,
  type ChecklistConfig,
  type SignatureConfig,
  type VehicleConditionConfig,
  type ProductInfoConfig,
  type ProductPriceConfig,
  type BarcodeConfig,
  type TicketHeaderConfig,
  type TicketItemsConfig,
  type TicketTotalsConfig,
  type TicketFooterConfig,
} from "@/lib/block-templates";
import { Barcode } from "./barcode";
import * as money from "@convex/lib/money";

const ACCENT = "#374151";

export type LineItem = { id: string; type: string; description: string; quantity: number; unitPrice: number; total: number };
export type Payment = { id: string; method: string; amount: number; reference?: string | null };

export type PrintContext = {
  organization?: { name?: string; fiscalName?: string };
  client?: { name?: string; documentId?: string; phone?: string; email?: string; company?: string };
  vehicle?: { make?: string; model?: string; year?: number | string; plate?: string; color?: string; vin?: string };
  order?: Record<string, unknown> & { number?: string | number; status?: string; createdAt?: string; updatedAt?: string; mileage?: string | number; symptoms?: string; inspection?: string; nextMileage?: string | number };
  sale?: Record<string, unknown> & { number?: string | number; status?: string; createdAt?: string; updatedAt?: string };
  document?: { number?: string | number; createdAt?: string; updatedAt?: string; status?: string };
  items?: LineItem[];
  payments?: Payment[];
  totals?: { subtotal?: string; iva?: string; total?: string; paid?: string; balance?: string };
  facturacion?: { status?: string; label?: string; invoiceId?: string };
  product?: { name?: string; sku?: string; code?: string; location?: string; category?: string; description?: string; salePrice?: string; costPrice?: string };
};

function fmtLabel(text: string | undefined): string {
  return text ?? "";
}

function InfoGrid({ pairs }: { pairs: [string, string][] }) {
  return (
    <div style={{ padding: "6px 16px" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <tbody>
          {pairs.map(([label, val]) => (
            <tr key={label}>
              <td style={{ padding: "2px 8px 2px 0", width: "32%", fontSize: 9.5, color: "#9ca3af", whiteSpace: "nowrap", verticalAlign: "top" }}>{label}</td>
              <td style={{ padding: "2px 0", fontSize: 10, color: "#374151", verticalAlign: "top" }}>{val}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function renderRichText(content: string): ReactNode[] {
  // Minimal markdown-lite: **bold**, *italic*, line breaks. No raw HTML is ever
  // accepted here — everything not matched by these patterns stays plain text.
  const lines = content.split("\n");
  return lines.flatMap((line, lineIdx) => {
    const parts: ReactNode[] = [];
    const regex = /\*\*(.+?)\*\*|\*(.+?)\*/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    let key = 0;
    while ((match = regex.exec(line))) {
      if (match.index > lastIndex) parts.push(line.slice(lastIndex, match.index));
      if (match[1] !== undefined) parts.push(<strong key={key++}>{match[1]}</strong>);
      else if (match[2] !== undefined) parts.push(<em key={key++}>{match[2]}</em>);
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < line.length) parts.push(line.slice(lastIndex));
    if (lineIdx < lines.length - 1) parts.push(<br key={`br-${lineIdx}`} />);
    return parts;
  });
}

function ItemsTableRows({ items, showType }: { items: LineItem[]; showType: boolean }) {
  if (!items.length) {
    return (
      <tr>
        <td colSpan={showType ? 5 : 4} style={{ padding: "10px 8px", fontSize: 11, color: "#9ca3af" }}>Sin ítems registrados</td>
      </tr>
    );
  }
  return (
    <>
      {items.map((item, i) => {
        const zebra = i % 2 === 1;
        const cellStyle = (align: "left" | "right"): CSSProperties => ({
          padding: "5px 8px",
          fontSize: 11,
          borderBottom: "1px solid #f0f0f0",
          color: "#4b5563",
          verticalAlign: "top",
          textAlign: align,
          whiteSpace: align === "right" ? "nowrap" : undefined,
          background: zebra ? "#fafafa" : undefined,
        });
        return (
          <tr key={item.id}>
            {showType && <td style={cellStyle("left")}>{item.type === "part" ? "Repuesto" : item.type === "service" ? "Servicio" : "Mano de obra"}</td>}
            <td style={cellStyle("left")}>{item.description ?? ""}</td>
            <td style={cellStyle("right")}>{item.quantity}</td>
            <td style={cellStyle("right")}>{money.formatPlain(item.unitPrice)}</td>
            <td style={cellStyle("right")}>{money.formatPlain(item.total)}</td>
          </tr>
        );
      })}
    </>
  );
}

function PaymentsTableRows({ payments }: { payments: Payment[] }) {
  if (!payments.length) {
    return (
      <tr>
        <td colSpan={3} style={{ padding: "10px 8px", fontSize: 11, color: "#9ca3af" }}>Sin pagos registrados</td>
      </tr>
    );
  }
  return (
    <>
      {payments.map((payment, i) => {
        const zebra = i % 2 === 1;
        const cellStyle = (align: "left" | "right"): CSSProperties => ({
          padding: "5px 8px",
          fontSize: 11,
          borderBottom: "1px solid #f0f0f0",
          color: "#4b5563",
          verticalAlign: "top",
          textAlign: align,
          whiteSpace: align === "right" ? "nowrap" : undefined,
          background: zebra ? "#fafafa" : undefined,
        });
        return (
          <tr key={payment.id}>
            <td style={cellStyle("left")}>{payment.method ?? ""}</td>
            <td style={cellStyle("right")}>{money.formatPlain(payment.amount)}</td>
            <td style={cellStyle("left")}>{payment.reference || "—"}</td>
          </tr>
        );
      })}
    </>
  );
}

function GroupedItemsTable({ items }: { items: LineItem[] }) {
  const thStyle: CSSProperties = {
    background: ACCENT,
    color: "#fff",
    padding: "5px 8px",
    fontSize: 9,
    textTransform: "uppercase",
    letterSpacing: "0.06em",
    fontWeight: 600,
  };
  const groups: Array<{ label: string; type: string }> = [
    { label: "Repuestos", type: "part" },
    { label: "Mano de obra", type: "labor" },
    { label: "Servicios", type: "service" },
  ];
  return (
    <>
      {groups.map(({ label, type }) => {
        const group = items.filter((i) => i.type === type);
        if (!group.length) return null;
        const subtotal = group.reduce((a, i) => a + i.total, 0);
        return (
          <div key={type}>
            <div style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#9ca3af", borderLeft: `2px solid ${ACCENT}`, paddingLeft: 6, margin: "10px 0 4px" }}>{label}</div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
              <thead>
                <tr>
                  <th style={{ ...thStyle, textAlign: "left" }}>Descripción</th>
                  <th style={{ ...thStyle, textAlign: "right" }}>Cant.</th>
                  <th style={{ ...thStyle, textAlign: "right" }}>P. Unit.</th>
                  <th style={{ ...thStyle, textAlign: "right" }}>Total</th>
                </tr>
              </thead>
              <tbody>
                <ItemsTableRows items={group} showType={false} />
                <tr>
                  <td colSpan={3} style={{ padding: "4px 8px", fontSize: 10, color: "#6b7280", textAlign: "right", borderTop: "1px solid #e5e7eb" }}>Subtotal</td>
                  <td style={{ padding: "4px 8px", fontSize: 11, fontWeight: 700, color: ACCENT, textAlign: "right", borderTop: "1px solid #e5e7eb" }}>{money.formatPlain(subtotal)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        );
      })}
    </>
  );
}

function BlockRenderer({
  block,
  kind,
  context,
  opts,
}: {
  block: AnyBlock;
  kind: TemplateKind;
  context: PrintContext;
  opts?: { identifierLabel?: string; assetLabel?: string };
}): ReactNode {
  const PAD: CSSProperties = { padding: "0 20px" };

  switch (block.type) {
    case "header": {
      const cfg = block.config as HeaderConfig;
      return (
        <div style={{ background: ACCENT, ...PAD, paddingTop: 14, paddingBottom: 12 }}>
          {cfg.showOrgName && <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: "-0.3px", color: "#fff" }}>{fmtLabel(context.organization?.name)}</div>}
          {cfg.showFiscalName && <div style={{ fontSize: 10, color: "rgba(255,255,255,0.6)", marginTop: 2 }}>{fmtLabel(context.organization?.fiscalName)}</div>}
        </div>
      );
    }

    case "doc-meta": {
      const cfg = block.config as DocMetaConfig;
      const doc = kind === "orden" ? context.order : kind === "venta" ? context.sale : context.document;
      return (
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "6px 12px", ...PAD, paddingTop: 7, paddingBottom: 7, background: "#f9fafb", borderBottom: "1px solid #e5e7eb" }}>
          {cfg.title && <span style={{ fontWeight: 600, fontSize: 12 }}>{cfg.title}</span>}
          {cfg.showNumber && (
            <span style={{ fontSize: 11 }}>
              <span style={{ color: "#9ca3af" }}>N°</span> <strong>#{fmtLabel(String(doc?.number ?? ""))}</strong>
            </span>
          )}
          {cfg.showStatus && (
            <span style={{ display: "inline-block", background: "#f3f4f6", border: "1px solid #e5e7eb", borderRadius: 20, padding: "1px 8px", fontSize: 10, color: "#6b7280" }}>
              {fmtLabel(doc?.status)}
            </span>
          )}
          {cfg.showCreatedAt && <span style={{ fontSize: 10, color: "#9ca3af" }}>{fmtLabel(doc?.createdAt)}</span>}
          {cfg.showUpdatedAt && <span style={{ fontSize: 10, color: "#9ca3af" }}>Act: {fmtLabel(doc?.updatedAt)}</span>}
        </div>
      );
    }

    case "section": {
      const cfg = block.config as SectionConfig;
      const fs = cfg.level === "h2" ? 10 : 9;
      return (
        <div style={{ ...PAD, paddingTop: 14, paddingBottom: 4 }}>
          <div style={{ fontSize: fs, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#9ca3af", borderLeft: `2px solid ${ACCENT}`, paddingLeft: 6 }}>{cfg.title}</div>
        </div>
      );
    }

    case "client": {
      const cfg = block.config as ClientConfig;
      const pairs: [string, string][] = [];
      if (cfg.showName) pairs.push(["Nombre", fmtLabel(context.client?.name)]);
      if (cfg.showDocumentId) pairs.push(["Documento", fmtLabel(context.client?.documentId)]);
      if (cfg.showPhone) pairs.push(["Teléfono", fmtLabel(context.client?.phone)]);
      if (cfg.showEmail) pairs.push(["Correo", fmtLabel(context.client?.email)]);
      if (cfg.showCompany) pairs.push(["Empresa", fmtLabel(context.client?.company)]);
      return <InfoGrid pairs={pairs} />;
    }

    case "vehicle": {
      const cfg = block.config as VehicleConfig;
      const identifierLabel = opts?.identifierLabel ?? "Placa";
      const pairs: [string, string][] = [];
      if (cfg.showMake) pairs.push(["Marca", fmtLabel(context.vehicle?.make)]);
      if (cfg.showModel) pairs.push(["Modelo", fmtLabel(context.vehicle?.model)]);
      if (cfg.showYear) pairs.push(["Año", fmtLabel(String(context.vehicle?.year ?? ""))]);
      if (cfg.showPlate) pairs.push([identifierLabel, fmtLabel(context.vehicle?.plate)]);
      if (cfg.showColor) pairs.push(["Color", fmtLabel(context.vehicle?.color)]);
      if (cfg.showVin) pairs.push(["VIN", fmtLabel(context.vehicle?.vin)]);
      if (cfg.showMileage) pairs.push(["Km ingreso", fmtLabel(String(context.order?.mileage ?? ""))]);
      return <InfoGrid pairs={pairs} />;
    }

    case "diagnosis": {
      const cfg = block.config as DiagnosisConfig;
      const pairs: [string, string][] = [];
      if (cfg.showSymptoms) pairs.push(["Síntomas", fmtLabel(context.order?.symptoms)]);
      if (cfg.showInspection) pairs.push(["Inspección", fmtLabel(context.order?.inspection)]);
      if (cfg.showNextMileage) pairs.push(["Próximo servicio", fmtLabel(String(context.order?.nextMileage ?? ""))]);
      return <InfoGrid pairs={pairs} />;
    }

    case "items-table": {
      const cfg = block.config as ItemsTableConfig;
      const items = context.items ?? [];
      const thStyle: CSSProperties = { background: ACCENT, color: "#fff", padding: "5px 8px", fontSize: 9, textTransform: "uppercase", letterSpacing: "0.06em", fontWeight: 600 };

      if (cfg.display === "grouped") {
        return (
          <div style={{ ...PAD, paddingTop: 4, paddingBottom: 10 }}>
            <GroupedItemsTable items={items} />
          </div>
        );
      }

      return (
        <div style={{ ...PAD, paddingTop: 4, paddingBottom: 10 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead>
              <tr>
                {cfg.showType && <th style={{ ...thStyle, textAlign: "left" }}>Tipo</th>}
                <th style={{ ...thStyle, textAlign: "left" }}>Descripción</th>
                <th style={{ ...thStyle, textAlign: "right" }}>Cant.</th>
                <th style={{ ...thStyle, textAlign: "right" }}>P. Unit.</th>
                <th style={{ ...thStyle, textAlign: "right" }}>Total</th>
              </tr>
            </thead>
            <tbody>
              <ItemsTableRows items={items} showType={cfg.showType} />
            </tbody>
          </table>
        </div>
      );
    }

    case "payments-table": {
      const payments = context.payments ?? [];
      const thStyle: CSSProperties = { background: ACCENT, color: "#fff", padding: "5px 8px", fontSize: 9, textTransform: "uppercase", letterSpacing: "0.06em", fontWeight: 600 };
      return (
        <div style={{ ...PAD, paddingTop: 4, paddingBottom: 10 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead>
              <tr>
                <th style={{ ...thStyle, textAlign: "left" }}>Método</th>
                <th style={{ ...thStyle, textAlign: "right" }}>Monto</th>
                <th style={{ ...thStyle, textAlign: "left" }}>Referencia</th>
              </tr>
            </thead>
            <tbody>
              <PaymentsTableRows payments={payments} />
            </tbody>
          </table>
        </div>
      );
    }

    case "totals": {
      const cfg = block.config as TotalsConfig;
      const t = context.totals ?? {};
      const rows: [string, string | undefined, boolean][] = [
        ["Subtotal", t.subtotal, cfg.showSubtotal],
        ["IVA", t.iva, cfg.showIva],
        ["Total", t.total, cfg.showTotal],
        ["Pagado", t.paid, cfg.showPaid],
        ["Saldo", t.balance, cfg.showBalance],
      ];
      const visibleRows = rows.filter(([, , show]) => show);

      const totalsTable = (
        <table style={{ width: 200, marginLeft: "auto", borderCollapse: "collapse", border: "1px solid #e5e7eb", overflow: "hidden" }}>
          <tbody>
            {visibleRows.map(([label, val], i) => {
              const isLast = i === visibleRows.length - 1;
              return (
                <tr key={label} style={isLast ? { borderTop: `1px solid ${ACCENT}`, background: ACCENT, color: "#fff" } : { borderTop: "1px solid #e5e7eb" }}>
                  <td style={{ padding: "5px 10px", fontSize: 11, fontWeight: isLast ? 700 : 400, color: isLast ? "#fff" : "#6b7280" }}>{label}</td>
                  <td style={{ padding: "5px 10px", fontSize: 11, textAlign: "right", fontWeight: isLast ? 700 : 600 }}>{val ?? ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      );

      const leftContent = cfg.leftContent ?? "none";
      let left: ReactNode = null;
      if (leftContent === "text" && cfg.leftText) {
        left = (
          <td style={{ verticalAlign: "top", paddingRight: 16 }}>
            <p style={{ fontSize: 10, color: "#6b7280", margin: 0, lineHeight: 1.6 }}>{renderRichText(cfg.leftText)}</p>
          </td>
        );
      } else if (leftContent === "signature") {
        const label = cfg.signatureLabel || "Recibido conforme";
        left = (
          <td style={{ verticalAlign: "bottom", paddingRight: 16, paddingBottom: 2 }}>
            <div style={{ fontSize: 9, color: "#9ca3af", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 24 }}>{label}</div>
            <div style={{ borderTop: `1px solid ${ACCENT}`, marginBottom: 5, width: 180 }} />
            <div style={{ fontSize: 9, color: "#9ca3af" }}>Firma y fecha</div>
          </td>
        );
      }

      return (
        <div style={{ ...PAD, paddingTop: 4, paddingBottom: 10 }}>
          {left ? (
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <tbody>
                <tr>
                  {left}
                  <td style={{ verticalAlign: "top", width: 200 }}>{totalsTable}</td>
                </tr>
              </tbody>
            </table>
          ) : (
            totalsTable
          )}
        </div>
      );
    }

    case "billing": {
      const cfg = block.config as BillingConfig;
      const pairs: [string, string][] = [];
      if (cfg.showStatus) pairs.push(["Estado fiscal", fmtLabel(context.facturacion?.status)]);
      if (cfg.showLabel) pairs.push(["Etiqueta", fmtLabel(context.facturacion?.label)]);
      if (cfg.showInvoiceId) pairs.push(["ID Factura", fmtLabel(context.facturacion?.invoiceId)]);
      return <InfoGrid pairs={pairs} />;
    }

    case "text": {
      const cfg = block.config as TextConfig;
      const fs = cfg.size === "sm" ? 10 : cfg.size === "lg" ? 14 : 11;
      return (
        <div style={{ ...PAD, paddingTop: 4, paddingBottom: 8, textAlign: cfg.align ?? "left" }}>
          <p style={{ fontSize: fs, color: "#4b5563", margin: 0, lineHeight: 1.6 }}>{renderRichText(cfg.content)}</p>
        </div>
      );
    }

    case "checklist": {
      const cfg = block.config as ChecklistConfig;
      return (
        <div style={{ ...PAD, paddingTop: 8, paddingBottom: 8 }}>
          {cfg.title && (
            <div style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#9ca3af", borderLeft: `2px solid ${ACCENT}`, paddingLeft: 6, marginBottom: 6 }}>{cfg.title}</div>
          )}
          {cfg.items.map((item, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", padding: "3px 0" }}>
              {cfg.style === "check" ? (
                <span style={{ display: "inline-block", width: 11, height: 11, border: "1px solid #9ca3af", borderRadius: 2, flexShrink: 0, verticalAlign: "middle", marginRight: 8 }} />
              ) : cfg.style === "numbered" ? (
                <span style={{ fontSize: 10, color: "#9ca3af", marginRight: 8, minWidth: 16 }}>{i + 1}.</span>
              ) : (
                <span style={{ fontSize: 10, color: "#9ca3af", marginRight: 8 }}>•</span>
              )}
              <span style={{ fontSize: 11, color: "#374151" }}>{item}</span>
            </div>
          ))}
        </div>
      );
    }

    case "signature": {
      const cfg = block.config as SignatureConfig;
      const colWidth = Math.floor(100 / cfg.slots.length);
      return (
        <div style={{ ...PAD, paddingTop: 12, paddingBottom: 16 }}>
          {cfg.title && (
            <div style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#9ca3af", borderLeft: `2px solid ${ACCENT}`, paddingLeft: 6, marginBottom: 16 }}>{cfg.title}</div>
          )}
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <tbody>
              <tr>
                {cfg.slots.map(({ label, name }, i) => (
                  <td key={i} style={{ width: `${colWidth}%`, paddingRight: 20, verticalAlign: "top" }}>
                    <div style={{ fontSize: 9, color: "#9ca3af", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 28 }}>{label}</div>
                    <div style={{ borderTop: `1px solid ${ACCENT}`, marginBottom: 5 }} />
                    {name ? (
                      <div style={{ fontSize: 10, color: "#374151", fontWeight: 600 }}>{name}</div>
                    ) : (
                      <div style={{ fontSize: 9, color: "#9ca3af" }}>Firma</div>
                    )}
                    {cfg.showDate && <div style={{ marginTop: 10, fontSize: 9, color: "#9ca3af" }}>Fecha: ___/___/______</div>}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      );
    }

    case "vehicle-condition": {
      const cfg = block.config as VehicleConditionConfig;
      const box = <span style={{ display: "inline-block", width: 10, height: 10, border: "1px solid #9ca3af", borderRadius: 1, verticalAlign: "middle", marginRight: 5 }} />;
      const fuelBars = [1, 2, 3, 4].map((n) => (
        <span key={n} style={{ display: "inline-block", width: 14, height: 8, border: "1px solid #9ca3af", marginRight: 2, borderRadius: 1 }} />
      ));
      const labelCell: CSSProperties = { padding: "4px 12px 4px 0", fontSize: 9, color: "#9ca3af", whiteSpace: "nowrap", verticalAlign: "middle" };
      const valCell: CSSProperties = { padding: "4px 0", fontSize: 10, color: "#374151", verticalAlign: "middle" };
      return (
        <div style={{ ...PAD, paddingTop: 8, paddingBottom: 10 }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <tbody>
              {cfg.showFuelLevel && (
                <tr>
                  <td style={{ ...labelCell, width: "28%" }}>Combustible</td>
                  <td style={{ padding: "4px 0", verticalAlign: "middle" }}>{fuelBars}</td>
                </tr>
              )}
              {cfg.showExteriorDamage && (
                <tr>
                  <td style={labelCell}>Daños exteriores</td>
                  <td style={valCell}>{box}Ninguno &nbsp; {box}Leve &nbsp; {box}Moderado &nbsp; {box}Severo</td>
                </tr>
              )}
              {cfg.showInteriorDamage && (
                <tr>
                  <td style={labelCell}>Daños interiores</td>
                  <td style={valCell}>{box}Ninguno &nbsp; {box}Leve &nbsp; {box}Moderado</td>
                </tr>
              )}
              {cfg.showTires && (
                <tr>
                  <td style={labelCell}>Neumáticos</td>
                  <td style={valCell}>{box}OK &nbsp; {box}Desgaste &nbsp; {box}Reemplazar</td>
                </tr>
              )}
              {cfg.showMileageOut && (
                <tr>
                  <td style={labelCell}>Km. egreso</td>
                  <td style={{ padding: "4px 0", fontSize: 10, color: "#374151", borderBottom: "1px dotted #d1d5db" }}>______________</td>
                </tr>
              )}
              {cfg.showObservations && (
                <>
                  <tr>
                    <td style={{ padding: "8px 12px 4px 0", fontSize: 9, color: "#9ca3af", whiteSpace: "nowrap", verticalAlign: "top" }}>Observaciones</td>
                    <td style={{ padding: "8px 0", fontSize: 10, borderBottom: "1px dotted #d1d5db" }}>&nbsp;</td>
                  </tr>
                  <tr>
                    <td />
                    <td style={{ padding: "4px 0", borderBottom: "1px dotted #d1d5db" }}>&nbsp;</td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      );
    }

    case "separator":
      return (
        <div style={PAD}>
          <hr style={{ border: "none", borderTop: "1px solid #e5e7eb", margin: "3px 0" }} />
        </div>
      );

    case "spacer": {
      const cfg = block.config as SpacerConfig;
      const height = cfg.size === "sm" ? 6 : cfg.size === "lg" ? 24 : 12;
      return <div style={{ height }} />;
    }

    case "product-info": {
      const cfg = block.config as ProductInfoConfig;
      const meta: string[] = [];
      if (cfg.showSku) meta.push(`SKU: ${fmtLabel(context.product?.sku)}`);
      if (cfg.showCode) meta.push(`Cód: ${fmtLabel(context.product?.code)}`);
      if (cfg.showLocation) meta.push(`Ubic: ${fmtLabel(context.product?.location)}`);
      if (cfg.showCategory) meta.push(`Cat: ${fmtLabel(context.product?.category)}`);
      return (
        <div style={{ padding: "6px 8px" }}>
          {cfg.showName && <div style={{ fontWeight: 700, fontSize: 11, color: "#000", marginBottom: 2 }}>{fmtLabel(context.product?.name)}</div>}
          {meta.length > 0 && <div style={{ fontSize: 9, color: "#333", lineHeight: 1.5 }}>{meta.join(" · ")}</div>}
          {cfg.showDescription && <div style={{ fontSize: 8, color: "#555", marginTop: 2 }}>{fmtLabel(context.product?.description)}</div>}
        </div>
      );
    }

    case "product-price": {
      const cfg = block.config as ProductPriceConfig;
      const fs = cfg.size === "sm" ? 18 : cfg.size === "lg" ? 30 : 22;
      return (
        <div style={{ padding: "6px 8px", textAlign: "center" }}>
          {cfg.label && <div style={{ fontSize: 8, color: "#555", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 1 }}>{cfg.label}</div>}
          <div style={{ fontSize: fs, fontWeight: 700, color: "#000" }}>{fmtLabel(context.product?.salePrice)}</div>
          {cfg.showCost && <div style={{ fontSize: 9, color: "#555", marginTop: 3 }}>Costo: {fmtLabel(context.product?.costPrice)}</div>}
        </div>
      );
    }

    case "barcode": {
      const cfg = block.config as BarcodeConfig;
      const value = cfg.showSku ? (context.product?.sku ?? "") : (context.product?.code ?? "");
      return (
        <div style={{ padding: "4px 8px", textAlign: "center" }}>
          <Barcode value={value} format="CODE128" />
          <div style={{ fontSize: 8, color: "#000", marginTop: 2, letterSpacing: "0.04em" }}>{value}</div>
        </div>
      );
    }

    case "ticket-header": {
      const cfg = block.config as TicketHeaderConfig;
      const align = cfg.align ?? "center";
      return (
        <div style={{ textAlign: align, padding: "8px 4px 6px", borderBottom: "1px dashed #000" }}>
          {cfg.showOrgName && <div style={{ fontSize: 13, fontWeight: 700, color: "#000" }}>{fmtLabel(context.organization?.name)}</div>}
          {cfg.showFiscalName && <div style={{ fontSize: 9, color: "#333", marginTop: 1 }}>{fmtLabel(context.organization?.fiscalName)}</div>}
          {cfg.showDocNumber && <div style={{ fontSize: 10, color: "#000", marginTop: 4 }}><strong>N° {fmtLabel(String(context.document?.number ?? ""))}</strong></div>}
          {cfg.showDate && <div style={{ fontSize: 9, color: "#333", marginTop: 2 }}>{fmtLabel(context.document?.createdAt)}</div>}
        </div>
      );
    }

    case "ticket-items": {
      const cfg = block.config as TicketItemsConfig;
      const lineHt = cfg.compact ? 1.3 : 1.6;
      const items = context.items ?? [];
      return (
        <div style={{ padding: "5px 2px", fontSize: 10, lineHeight: lineHt, color: "#000" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 8, color: "#555", borderBottom: "1px solid #000", paddingBottom: 2, marginBottom: 4, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em" }}>
            {cfg.showType && <span style={{ width: "14%" }}>Tipo</span>}
            <span style={{ flex: 1 }}>Descripción</span>
            <span style={{ width: "12%", textAlign: "right" }}>Cant</span>
            <span style={{ width: "20%", textAlign: "right" }}>Total</span>
          </div>
          {items.map((item) => (
            <div key={item.id} style={{ display: "flex", justifyContent: "space-between", fontSize: 10, padding: "1px 0", borderBottom: "1px dotted #e5e7eb" }}>
              <span style={{ flex: 1, paddingRight: 4 }}>{item.description ?? ""}</span>
              <span style={{ width: "10%", textAlign: "right" }}>{item.quantity}</span>
              <span style={{ width: "18%", textAlign: "right" }}>{money.formatPlain(item.total)}</span>
            </div>
          ))}
        </div>
      );
    }

    case "ticket-totals": {
      const cfg = block.config as TicketTotalsConfig;
      const t = context.totals ?? {};
      const rows: [string, string | undefined, boolean, boolean][] = [
        ["Subtotal", t.subtotal, cfg.showSubtotal, false],
        ["IVA", t.iva, cfg.showIva, false],
        ["TOTAL", t.total, cfg.showTotal, true],
        ["Pagado", t.paid, cfg.showPaid, false],
        ["Saldo", t.balance, cfg.showBalance, false],
      ];
      return (
        <div style={{ padding: "4px 2px", borderTop: "1px dashed #000", color: "#000" }}>
          {rows.filter(([, , show]) => show).map(([label, val, , bold]) => (
            <div
              key={label}
              style={{
                display: "flex",
                justifyContent: "space-between",
                padding: "2px 0",
                fontSize: bold ? 11 : 10,
                fontWeight: bold ? 700 : 400,
                color: "#000",
                borderTop: bold ? "1px solid #000" : undefined,
                paddingTop: bold ? 4 : undefined,
                marginTop: bold ? 4 : undefined,
              }}
            >
              <span>{label}</span>
              <span>{val ?? ""}</span>
            </div>
          ))}
        </div>
      );
    }

    case "ticket-footer": {
      const cfg = block.config as TicketFooterConfig;
      return (
        <div style={{ textAlign: "center", padding: "6px 2px 8px", borderTop: "1px dashed #000", color: "#000" }}>
          {cfg.showClientName && <div style={{ fontSize: 9, color: "#333", marginBottom: 3 }}>Cliente: {fmtLabel(context.client?.name)}</div>}
          {cfg.showThankYou && cfg.content && <div style={{ fontSize: 10, fontWeight: 600, color: "#000", marginTop: 4 }}>{cfg.content}</div>}
        </div>
      );
    }

    default:
      return null;
  }
}

export function BlockList({
  blocks,
  kind,
  context,
  opts,
}: {
  blocks: AnyBlock[];
  kind: TemplateKind;
  context: PrintContext;
  opts?: { identifierLabel?: string; assetLabel?: string };
}) {
  const nodes: ReactNode[] = [];
  let i = 0;
  while (i < blocks.length) {
    const block = blocks[i];
    const next = blocks[i + 1];
    // Render client + vehicle side by side when they appear consecutively
    if (block.type === "client" && next?.type === "vehicle") {
      nodes.push(
        <table key={block.id} style={{ width: "100%", borderCollapse: "collapse" }}>
          <tbody>
            <tr>
              <td style={{ width: "50%", verticalAlign: "top", borderRight: "1px solid #e5e7eb" }}>
                <BlockRenderer block={block} kind={kind} context={context} opts={opts} />
              </td>
              <td style={{ width: "50%", verticalAlign: "top" }}>
                <BlockRenderer block={next} kind={kind} context={context} opts={opts} />
              </td>
            </tr>
          </tbody>
        </table>,
      );
      i += 2;
      continue;
    }
    nodes.push(
      <div key={block.id}>
        <BlockRenderer block={block} kind={kind} context={context} opts={opts} />
      </div>,
    );
    i++;
  }
  return (
    <div className="doc-template" style={{ fontFamily: "system-ui, sans-serif", color: "#18181b", fontSize: 13 }}>
      {nodes}
    </div>
  );
}
