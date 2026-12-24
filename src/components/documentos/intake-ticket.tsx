import { rule, TicketPaper, type TicketData } from "./ticket-document";
import { docNumber } from "./types";

export type IntakeData = {
  organization: TicketData["organization"];
  number: string;
  date: string;
  /** Pares etiqueta y valor; los vacíos no se imprimen. */
  client: [string, string | number | undefined][];
  assetLabel: string;
  asset: [string, string | number | undefined][];
  symptoms: string[];
  inspection?: string;
  delivery: [string, string | undefined][];
};

function Fields({ rows }: { rows: [string, string | number | undefined][] }) {
  return rows
    .filter(([, value]) => value !== undefined && value !== "")
    .map(([label, value]) => (
      <div key={label}>
        {label}: {value}
      </div>
    ));
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <div style={rule} />
      <div style={{ fontWeight: 700 }}>{title}</div>
      {children}
    </>
  );
}

function Signature({ label }: { label: string }) {
  return (
    <div style={{ marginTop: "14mm", borderTop: "1px solid #000", paddingTop: 2, textAlign: "center" }}>{label}</div>
  );
}

/** Comprobante de recepción del vehículo: lo que se recibió y en qué estado, sin precios. */
export function IntakeTicket({ data, width, ref }: { data: IntakeData; width: 58 | 80; ref?: React.Ref<HTMLDivElement> }) {
  return (
    <TicketPaper organization={data.organization} width={width} ref={ref}>
      <div style={{ textAlign: "center", marginTop: 6 }}>
        <div style={{ fontWeight: 700 }}>INGRESO · ORDEN {docNumber(data.number)}</div>
        <div>{data.date}</div>
      </div>

      <Section title="CLIENTE">
        <Fields rows={data.client} />
      </Section>

      {data.asset.some(([, value]) => value) && (
        <Section title={data.assetLabel.toUpperCase()}>
          <Fields rows={data.asset} />
        </Section>
      )}

      {data.symptoms.length > 0 && (
        <Section title="MOTIVOS DE INGRESO">
          {data.symptoms.map((symptom, index) => (
            <div key={index} style={{ paddingLeft: "1.2em", textIndent: "-1.2em" }}>
              - {symptom}
            </div>
          ))}
        </Section>
      )}

      {data.inspection && (
        <Section title="INSPECCIÓN INICIAL">
          <div style={{ whiteSpace: "pre-line" }}>{data.inspection}</div>
        </Section>
      )}

      {data.delivery.some(([, value]) => value) && (
        <>
          <div style={rule} />
          <Fields rows={data.delivery} />
        </>
      )}

      <Signature label="Firma del cliente" />
      <Signature label="Recibido por" />
    </TicketPaper>
  );
}
