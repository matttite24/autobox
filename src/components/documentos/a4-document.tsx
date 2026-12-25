import { docNumber, type LineItem, type Payment } from "./types";
import * as money from "@convex/lib/money";

export type A4Data = {
  kind: "orden" | "cotizacion" | "venta";
  organization: { name: string; ruc?: string; address?: string; contact?: string };
  number: string;
  date: string;
  status?: string;
  client: { name?: string; documentId?: string; phone?: string; email?: string };
  /** Nombre del activo y de su identificador según el taller (Vehículo y Placa, Equipo y Serie…). */
  asset?: { label: string; identifierLabel: string; description: string; identifier?: string; details: [string, string | number | undefined][] };
  symptoms?: string;
  inspection?: string;
  items: LineItem[];
  payments: Payment[];
  taxRate: number;
  subtotal: number;
  /** Parte del subtotal con IVA 0 %. */
  zeroBase?: number;
  tax: number;
  total: number;
  paid: number;
  balance: number;
  creditDue?: string;
};

const TITLES = { orden: "Orden de trabajo", cotizacion: "Cotización", venta: "Venta" };

export const A4_CSS = `
  .a4 { box-sizing: border-box; width: 210mm; max-width: 100%; margin: 0 auto; padding: 12mm; background: #fff; color: #111;
        font-family: system-ui, -apple-system, sans-serif; font-size: 12px; line-height: 1.4; box-shadow: 0 8px 30px rgba(0,0,0,0.08); }
  .a4 * { box-sizing: border-box; }
  .a4 h1 { margin: 0; font-size: 20px; font-weight: 700; }
  .a4 h2 { margin: 0 0 4px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; }
  .a4-head { border-bottom: 2px solid #111; padding-bottom: 10px; }
  .a4-row { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; }
  .a4-doc, .a4-meta { margin-left: auto; text-align: right; white-space: nowrap; }
  .a4-doc strong { margin-left: 4px; font-size: 20px; }
  .a4-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px; }
  .a4-box { border: 1px solid #999; border-radius: 4px; padding: 8px 10px; break-inside: avoid; white-space: pre-wrap; overflow-wrap: anywhere; }
  .a4 table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  .a4 th { border-bottom: 1.5px solid #111; padding: 5px 6px; text-align: left; font-size: 10px; text-transform: uppercase; }
  .a4 td { border-bottom: 1px solid #ccc; padding: 6px; vertical-align: top; }
  .a4 tr { break-inside: avoid; }
  .a4 .a4-group-total td { border-bottom: none; text-align: right; font-weight: 700; }
  .a4 .num { text-align: right; white-space: nowrap; width: 80px; }
  .a4-bottom { display: flex; justify-content: space-between; gap: 24px; margin-top: 12px; break-inside: avoid; }
  .a4-totals { min-width: 220px; margin-left: auto; }
  .a4-totals div { display: flex; justify-content: space-between; gap: 24px; padding: 2px 0; }
  .a4-totals .big { border-top: 2px solid #111; margin-top: 4px; padding-top: 6px; font-size: 16px; font-weight: 700; }
  .a4-signs { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; margin-top: 56px; break-inside: avoid; }
  .a4-signs div { border-top: 1px solid #111; padding-top: 4px; text-align: center; }
  @media print { .a4 { width: auto; max-width: none; padding: 0; box-shadow: none; } }
`;

/** Órdenes y cotizaciones separan repuestos de mano de obra, cada grupo con su total; la venta es una sola lista. */
function groupsOf({ kind, items }: A4Data): { title: string; subtotalLabel?: string; items: LineItem[] }[] {
  if (kind === "venta" || items.length === 0) return [{ title: "Descripción", items }];
  const isService = (item: LineItem) => item.type === "service" || item.type === "labor";
  return [
    { title: "Repuestos y productos", subtotalLabel: "Total repuestos y productos", items: items.filter((item) => !isService(item)) },
    { title: "Servicios y mano de obra", subtotalLabel: "Total servicios y mano de obra", items: items.filter(isService) },
  ].filter((group) => group.items.length > 0);
}

/** Hoja A4 de una orden, cotización o venta. Solo se imprime lo que tiene dato, salvo las casillas para llenar a mano. */
export function A4Document({ data }: { data: A4Data }) {
  const { organization, client, asset, kind } = data;
  const isOrder = kind === "orden";
  return (
    <article className="a4">
      <header className="a4-head">
        <div className="a4-row">
          <h1>{organization.name}</h1>
          <div className="a4-doc">
            {TITLES[kind]} <strong>{docNumber(data.number)}</strong>
          </div>
        </div>
        <div className="a4-row">
          <div>{[organization.ruc && `RUC ${organization.ruc}`, organization.address, organization.contact].filter(Boolean).join(" · ")}</div>
          <div className="a4-meta">{[data.date, data.status].filter(Boolean).join(" · ")}</div>
        </div>
      </header>

      <div className="a4-grid">
        <section className="a4-box">
          <h2>Cliente</h2>
          <strong>{client.name}</strong>
          {client.documentId && <div>CI/RUC: {client.documentId}</div>}
          {client.phone && <div>Teléfono: {client.phone}</div>}
          {client.email && <div>{client.email}</div>}
        </section>
        {asset && (
          <section className="a4-box">
            <h2>{asset.label}</h2>
            <strong>{asset.description}</strong>
            {asset.identifier && (
              <div>
                {asset.identifierLabel}: <strong>{asset.identifier}</strong>
              </div>
            )}
            {asset.details.map(([label, value]) =>
              value ? (
                <div key={label}>
                  {label}: {value}
                </div>
              ) : null,
            )}
          </section>
        )}
      </div>

      {(isOrder || data.symptoms || data.inspection) && kind !== "venta" && (
        <div className="a4-grid">
          <section className="a4-box" style={{ minHeight: isOrder ? 64 : undefined }}>
            <h2>Trabajo solicitado</h2>
            {data.symptoms}
          </section>
          <section className="a4-box" style={{ minHeight: isOrder ? 64 : undefined }}>
            <h2>Diagnóstico</h2>
            {data.inspection}
          </section>
        </div>
      )}

      {groupsOf(data).map((group) => (
        <table key={group.title}>
          <thead>
            <tr>
              <th>{group.title}</th>
              <th className="num">Cant.</th>
              <th className="num">P. unit.</th>
              <th className="num">Importe</th>
            </tr>
          </thead>
          <tbody>
            {group.items.map((item) => (
              <tr key={item.id}>
                <td>{item.description}</td>
                <td className="num">{item.quantity}</td>
                <td className="num">{money.formatPlain(item.unitPrice)}</td>
                <td className="num">{money.formatPlain(item.total)}</td>
              </tr>
            ))}
            {group.items.length === 0 && (
              <tr>
                <td colSpan={4}>Sin repuestos ni trabajos registrados.</td>
              </tr>
            )}
            {group.subtotalLabel && (
              <tr className="a4-group-total">
                <td colSpan={3}>{group.subtotalLabel} (sin IVA)</td>
                <td className="num">{money.formatPlain(money.sum(group.items.map((item) => item.total)))}</td>
              </tr>
            )}
          </tbody>
        </table>
      ))}

      <div className="a4-bottom">
        <div>
          {data.payments.length > 0 && (
            <>
              <h2>Pagos</h2>
              {data.payments.map((payment) => (
                <div key={payment.id}>
                  {payment.method}: {money.formatPlain(payment.amount)}
                  {payment.reference ? ` (${payment.reference})` : ""}
                </div>
              ))}
            </>
          )}
          {kind === "cotizacion" && <p>Cotización referencial, válida por 15 días.</p>}
        </div>
        <div className="a4-totals">
          <div><span>Subtotal</span><span>{money.formatPlain(data.subtotal)}</span></div>
          {data.zeroBase ? <div><span>Base IVA 0%</span><span>{money.formatPlain(data.zeroBase)}</span></div> : null}
          <div><span>IVA {data.taxRate}%</span><span>{money.formatPlain(data.tax)}</span></div>
          <div className="big"><span>Total</span><span>{money.formatPlain(data.total)}</span></div>
          {(data.paid > 0 || data.creditDue) && (
            <>
              <div><span>Pagado</span><span>{money.formatPlain(data.paid)}</span></div>
              <div><strong>Saldo</strong><strong>{money.formatPlain(data.balance)}</strong></div>
              {data.creditDue && <div><span>Crédito hasta</span><span>{data.creditDue}</span></div>}
            </>
          )}
        </div>
      </div>

      {isOrder && (
        <>
          <section className="a4-box" style={{ marginTop: 12, minHeight: 56 }}>
            <h2>Observaciones de recepción (golpes, combustible, accesorios)</h2>
          </section>
          <div className="a4-signs">
            <div>Firma del cliente</div>
            <div>Recibido por el taller</div>
          </div>
        </>
      )}
    </article>
  );
}
