import { docNumber, type LineItem } from "./types";
import * as money from "@convex/lib/money";

export type TicketData = {
  organization: { name: string; ruc?: string; address?: string; contact?: string };
  title: string;
  number: string;
  date: string;
  client?: string;
  vehicle?: string;
  items: LineItem[];
  subtotal: number;
  zeroBase?: number;
  tax: number;
  total: number;
  paid: number;
  /** Fecha límite (dd/mm/aaaa) si la orden se cerró a crédito y aún debe. */
  creditDue?: string;
  balance: number;
};

export const rule: React.CSSProperties = { borderTop: "1px dashed #000", margin: "6px 0" };

/**
 * Papel de impresora térmica: una sola columna, letra monoespaciada y solo negro, con los datos del taller.
 * `ref` sirve para medir el largo y pedir una página de ese tamaño.
 */
export function TicketPaper({ organization, width, ref, children }: { organization: TicketData["organization"]; width: 58 | 80; ref?: React.Ref<HTMLDivElement>; children: React.ReactNode }) {
  return (
    <div
      ref={ref}
      className="ticket-paper"
      style={{
        boxSizing: "border-box",
        width: `${width}mm`,
        flexShrink: 0,
        // El cabezal no imprime hasta el borde: 80 mm → 72 útiles, 58 mm → 50 útiles
        padding: "2mm 4mm 6mm",
        background: "#fff",
        color: "#000",
        fontFamily: "'Courier New', Courier, monospace",
        fontSize: width === 58 ? 11 : 12,
        fontWeight: 600,
        lineHeight: 1.35,
        overflowWrap: "anywhere",
      }}
    >
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: "1.25em", fontWeight: 700 }}>{organization.name}</div>
        {organization.ruc && <div>RUC {organization.ruc}</div>}
        {organization.address && <div>{organization.address}</div>}
        {organization.contact && <div>{organization.contact}</div>}
      </div>
      {children}
    </div>
  );
}

export function TicketDocument({ data, width, ref }: { data: TicketData; width: 58 | 80; ref?: React.Ref<HTMLDivElement> }) {
  return (
    <TicketPaper organization={data.organization} width={width} ref={ref}>
      <div style={{ textAlign: "center", marginTop: 6 }}>
        <div>
          {data.title} {docNumber(data.number)}
        </div>
        <div>{data.date}</div>
      </div>

      {(data.client || data.vehicle) && (
        <>
          <div style={rule} />
          {data.client && <div>Cliente: {data.client}</div>}
          {data.vehicle && <div>Vehículo: {data.vehicle}</div>}
        </>
      )}

      <div style={rule} />
      {data.items.map((item) => (
        <div key={item.id} style={{ marginBottom: 6 }}>
          <div>{item.description}</div>
          <div>Cantidad: {item.quantity}</div>
          <div>Precio: {money.formatPlain(item.unitPrice)}</div>
          <div>Importe: {money.formatPlain(item.total)}</div>
        </div>
      ))}

      <div style={rule} />
      <div>Subtotal: {money.formatPlain(data.subtotal)}</div>
      {data.zeroBase ? <div>Base IVA 0%: {money.formatPlain(data.zeroBase)}</div> : null}
      <div>IVA: {money.formatPlain(data.tax)}</div>
      <div style={{ fontSize: "1.25em", fontWeight: 700 }}>TOTAL: {money.formatPlain(data.total)}</div>
      {data.paid > 0 && <div>Pagado: {money.formatPlain(data.paid)}</div>}
      {(data.paid > 0 || data.creditDue) && <div>Saldo: {money.formatPlain(data.balance)}</div>}
      {data.creditDue && <div>Crédito hasta: {data.creditDue}</div>}

      <div style={rule} />
      <div style={{ textAlign: "center" }}>Gracias por su compra</div>
    </TicketPaper>
  );
}
