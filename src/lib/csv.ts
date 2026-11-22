// Utilidades compartidas para importación CSV (RFC 4180-ish).
// Soporta: campos entrecomillados con separadores/saltos de línea internos,
// comillas escapadas (""), BOM de Excel, separador `,` o `;`, y decimales con coma.

export function detectSeparator(text: string): "," | ";" {
  // Cuenta separadores en la primera línea, ignorando los que están entre comillas.
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  let commas = 0;
  let semis = 0;
  let inQuotes = false;
  for (const ch of firstLine) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch === ",") commas++;
    else if (!inQuotes && ch === ";") semis++;
  }
  return semis > commas ? ";" : ",";
}

export type CsvRow = { line: number; cells: string[] };

// Parsea el texto CSV completo en filas de campos (strings ya sin comillas).
// Omite filas completamente vacías; `line` es la línea física donde empieza cada fila.
export function parseCsvText(text: string): CsvRow[] {
  const clean = text.replace(/^\uFEFF/, "");
  const sep = detectSeparator(clean);
  const rows: CsvRow[] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let line = 1;
  let rowLine = 1;

  const endField = () => {
    row.push(field.trim());
    field = "";
  };
  const endRow = () => {
    endField();
    if (row.some((c) => c !== "")) rows.push({ line: rowLine, cells: row });
    row = [];
    rowLine = line;
  };

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === "\n") line++;
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      endField();
    } else if (ch === "\n") {
      endRow();
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) endRow();

  return rows;
}

function normalizeHeader(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

// Mapea la fila de cabecera a índices de columna usando alias por campo.
// Devuelve null si no reconoce suficientes cabeceras (→ usar orden posicional).
export function mapHeaderColumns<F extends string>(
  headerRow: string[],
  aliases: Record<F, string[]>
): Record<F, number> | null {
  const normalized = headerRow.map(normalizeHeader);
  const result = {} as Record<F, number>;
  let matched = 0;
  for (const field of Object.keys(aliases) as F[]) {
    const idx = normalized.findIndex((h) => aliases[field].some((a) => normalizeHeader(a) === h));
    result[field] = idx;
    if (idx >= 0) matched++;
  }
  // Exigimos que al menos la mitad de los campos esperados tengan cabecera reconocida.
  return matched >= Math.ceil(Object.keys(aliases).length / 2) ? result : null;
}

// Convierte "8,50", "1.234,56", "1,234.56" o "8.50" a número.
// Devuelve undefined si está vacío o no es numérico.
export function parseCsvNumber(raw: string | undefined): number | undefined {
  const s = raw?.trim();
  if (!s) return undefined;
  let normalized = s.replace(/\s/g, "");
  const lastComma = normalized.lastIndexOf(",");
  const lastDot = normalized.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    // El separador que aparece más a la derecha es el decimal; el otro es de miles.
    normalized =
      lastComma > lastDot
        ? normalized.replace(/\./g, "").replace(",", ".")
        : normalized.replace(/,/g, "");
  } else if (lastComma >= 0) {
    normalized = normalized.replace(",", ".");
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : undefined;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type ParsedCsvRow<T> = {
  line: number;
  valid: boolean;
  errors: string[];
  data: T;
};

export function downloadCsvTemplate(content: string, filename: string) {
  // BOM para que Excel abra el archivo con acentos correctos.
  const blob = new Blob(["\uFEFF" + content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
