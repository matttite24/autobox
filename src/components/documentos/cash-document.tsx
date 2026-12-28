import { formatDayTime } from "@/lib/format-day";
import * as money from "@convex/lib/money";

export type CashData = {
  workshop: string;
  openedAt: number;
  closedAt?: number;
  openedBy?: string;
  closedBy?: string;
  openingAmount: number;
  entradas: number;
  salidas: number;
  expectedAmount?: number;
  closingAmount: number;
  difference?: number;
  closingNotes?: string;
  transferencias?: number;
  tarjetas?: number;
  comisiones?: number;
  cuentas?: { name: string; amount: number }[];
  redes?: { name: string; amount: number }[];
  collections?: { id: string; at: number; description: string; method: string; amount: number; target?: string }[];
  movements: { id: string; at: number; description: string; flow: "Ingreso" | "Salida"; amount: number }[];
};

const when = (at?: number) => (at ? formatDayTime(at) : "");

/** Hoja A4 de un cierre de caja. Usa los mismos estilos que las demás hojas (A4_CSS). */
export function CashDocument({ data }: { data: CashData }) {
  const difference = data.difference;
  return (
    <article className="a4">
      <header className="a4-head">
        <div>
          <h1>{data.workshop}</h1>
          <div>Abierta {when(data.openedAt)}{data.openedBy ? ` por ${data.openedBy}` : ""}</div>
          <div>Cerrada {when(data.closedAt)}{data.closedBy ? ` por ${data.closedBy}` : ""}</div>
        </div>
        <div className="a4-doc">
          <strong>Cierre de caja</strong>
        </div>
      </header>

      <table>
        <thead>
          <tr>
            <th>Hora</th>
            <th>Movimiento</th>
            <th className="num">Entrada</th>
            <th className="num">Salida</th>
          </tr>
        </thead>
        <tbody>
          {data.movements.length === 0 && (
            <tr>
              <td colSpan={4}>Sin movimientos</td>
            </tr>
          )}
          {data.movements.map((m) => (
            <tr key={m.id}>
              <td>{when(m.at)}</td>
              <td>{m.description}</td>
              <td className="num">{m.flow === "Ingreso" ? money.format(m.amount) : ""}</td>
              <td className="num">{m.flow === "Salida" ? money.format(m.amount) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {!!data.collections?.length && (
        <table>
          <thead>
            <tr>
              <th>Hora</th>
              <th>Cobro por banco</th>
              <th>Destino</th>
              <th className="num">Monto</th>
            </tr>
          </thead>
          <tbody>
            {data.collections.map((c) => (
              <tr key={c.id}>
                <td>{when(c.at)}</td>
                <td>{c.description}</td>
                <td>{c.target ?? c.method}</td>
                <td className="num">{money.format(c.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="a4-bottom">
        <div className="a4-totals">
          <div><span>Fondo inicial</span><span>{money.format(data.openingAmount)}</span></div>
          <div><span>Entradas</span><span>{money.format(data.entradas)}</span></div>
          <div><span>Salidas</span><span>{money.format(-data.salidas)}</span></div>
          <div><span>Saldo esperado</span><span>{money.format(data.expectedAmount ?? data.closingAmount)}</span></div>
          <div className="big"><span>Efectivo contado</span><span>{money.format(data.closingAmount)}</span></div>
          {data.collections && (
            <>
              <div><span>Transferencias</span><span>{money.format(data.transferencias ?? 0)}</span></div>
              {data.cuentas?.map((line) => <div key={line.name}><span>· {line.name}</span><span>{money.format(line.amount)}</span></div>)}
              <div><span>Tarjetas</span><span>{money.format(data.tarjetas ?? 0)}</span></div>
              {data.redes?.map((line) => <div key={line.name}><span>· {line.name}</span><span>{money.format(line.amount)}</span></div>)}
              <div><span>Comisión de tarjetas</span><span>{money.format(data.comisiones ?? 0)}</span></div>
            </>
          )}
          {difference !== undefined && (
            <div>
              <span>{difference === 0 ? "Cuadrada" : difference > 0 ? "Sobrante" : "Faltante"}</span>
              <span>{money.format(Math.abs(difference))}</span>
            </div>
          )}
        </div>
      </div>

      {data.closingNotes && <p>Observaciones: {data.closingNotes}</p>}

      <div className="a4-signs">
        <div>Entrega</div>
        <div>Recibe</div>
      </div>
    </article>
  );
}
