import readXlsxFile from "read-excel-file/browser";
import { parseCsvText } from "@/lib/csv";

export type SourceSheet = { name: string; headers: string[]; rows: { line: number; cells: string[] }[] };

const toText = (value: unknown) => {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).trim();
};

/** La primera fila con datos es la cabecera; las vacías se ignoran. */
function toSheet(name: string, table: { line: number; cells: string[] }[]): SourceSheet | null {
  const filled = table.filter((row) => row.cells.some(Boolean));
  if (filled.length < 2) return null;
  const [header, ...rows] = filled;
  return { name, headers: header.cells.map((cell, i) => cell || `Columna ${i + 1}`), rows };
}

/** Lee un .xlsx (una entrada por hoja con datos) o un .csv. */
export async function readImportFile(file: File): Promise<SourceSheet[]> {
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (file.size > 5 * 1024 * 1024) throw new Error("El archivo pesa más de 5 MB. Divídelo en partes.");

  if (extension === "xlsx") {
    const sheets = await readXlsxFile(file);
    return sheets.flatMap(({ sheet, data }) => toSheet(sheet, data.map((cells, i) => ({ line: i + 1, cells: cells.map(toText) }))) ?? []);
  }
  if (extension === "csv" || extension === "txt") {
    const bytes = await file.arrayBuffer();
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      // Excel en Windows guarda el CSV en Latin-1: así no se pierden tildes ni eñes
      text = new TextDecoder("windows-1252").decode(bytes);
    }
    const sheet = toSheet(file.name, parseCsvText(text));
    return sheet ? [sheet] : [];
  }
  throw new Error(extension === "xls" ? "El formato .xls antiguo no se puede leer. Guárdalo como .xlsx." : "Usa un archivo .xlsx o .csv.");
}
