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
  movements: { id: string; at: number; description: string; flow: "Ingreso" | "Salida"; amount: number }[];
};

const when = (at?: number) => (at ? new Date(at).toLocaleString("es-EC", { dateStyle: "short", timeStyle: "short" }) : "");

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

      <div className="a4-bottom">
        <div className="a4-totals">
          <div><span>Fondo inicial</span><span>{money.format(data.openingAmount)}</span></div>
          <div><span>Entradas</span><span>{money.format(data.entradas)}</span></div>
          <div><span>Salidas</span><span>{money.format(-data.salidas)}</span></div>
          <div><span>Saldo esperado</span><span>{money.format(data.expectedAmount ?? data.closingAmount)}</span></div>
          <div className="big"><span>Efectivo contado</span><span>{money.format(data.closingAmount)}</span></div>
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
