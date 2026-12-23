import { useState } from "react";
import { SelectField } from "@/components/ui/select-field";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

const PREVIEW = 200;

type ReviewRow = { line: number; errors: string[]; warnings?: string[]; duplicateOf?: string };
type Filter = "all" | "errors" | "duplicates" | "warnings";

/** Filas que se van a importar: sin errores, marcadas y, si ya existen, solo cuando se actualiza. */
export const selectedRows = <T extends ReviewRow>(rows: T[], excluded: Set<number>, updateExisting: boolean) =>
  rows.filter((row) => row.errors.length === 0 && !excluded.has(row.line) && (updateExisting || !row.duplicateOf));

export function ImportReview<T extends ReviewRow>({
  rows,
  columns,
  duplicatesLabel,
  updateExisting,
  onUpdateExisting,
  excluded,
  onExcluded,
  status,
}: {
  rows: T[];
  columns: { label: string; value: (row: T) => React.ReactNode }[];
  duplicatesLabel: string;
  updateExisting: boolean;
  onUpdateExisting: (value: boolean) => void;
  excluded: Set<number>;
  onExcluded: (value: Set<number>) => void;
  /** Texto propio para una fila válida; undefined = el habitual. */
  status?: (row: T) => string | undefined;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const invalid = rows.filter((row) => row.errors.length > 0);
  const duplicates = rows.filter((row) => row.errors.length === 0 && row.duplicateOf);
  const warned = rows.filter((row) => row.errors.length === 0 && row.warnings?.length);
  const visible = filter === "errors" ? invalid : filter === "duplicates" ? duplicates : filter === "warnings" ? warned : rows;

  const toggle = (line: number) => {
    const next = new Set(excluded);
    if (!next.delete(line)) next.add(line);
    onExcluded(next);
  };

  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar filas">
        {([
          ["all", `Todas ${rows.length}`],
          ["duplicates", `Ya existen ${duplicates.length}`],
          ["errors", `Con errores ${invalid.length}`],
          ...(warned.length ? [["warnings", `Con alertas ${warned.length}`] as const] : []),
        ] as [Filter, string][]).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className={cn("rounded-full border px-3 py-1 text-xs font-medium", filter === id ? "border-foreground bg-muted" : "text-muted-foreground")}>
            {label}
          </button>
        ))}
      </div>

      {duplicates.length > 0 && (
        <div className="space-y-1 text-sm font-medium">
          <p>{duplicatesLabel}</p>
          <SelectField
            label={duplicatesLabel}
            value={updateExisting ? "update" : "skip"}
            options={[
              { value: "skip", label: "Omitirlos" },
              { value: "update", label: "Actualizarlos con los datos del archivo" },
            ]}
            onChange={(next) => onUpdateExisting(next === "update")}
          />
        </div>
      )}

      <div className="max-h-80 overflow-auto rounded-xl border">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-muted text-left text-muted-foreground">
            <tr>
              <th className="w-8 px-3 py-2"><span className="sr-only">Incluir</span></th>
              <th className="px-3 py-2 font-medium">Fila</th>
              {columns.map((column) => (
                <th key={column.label} className="px-3 py-2 font-medium">{column.label}</th>
              ))}
              <th className="px-3 py-2 font-medium">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {visible.slice(0, PREVIEW).map((row) => {
              const bad = row.errors.length > 0;
              const off = bad || excluded.has(row.line) || (!updateExisting && !!row.duplicateOf);
              return (
                <tr key={row.line} className={cn(off && "text-muted-foreground")}>
                  <td className="px-3 py-2">
                    {!bad && <Checkbox aria-label={`Incluir fila ${row.line}`} checked={!excluded.has(row.line)} onCheckedChange={() => toggle(row.line)} />}
                  </td>
                  <td className="px-3 py-2">{row.line}</td>
                  {columns.map((column) => (
                    <td key={column.label} className="max-w-48 truncate px-3 py-2 tabular-nums">{column.value(row) || "—"}</td>
                  ))}
                  <td className="px-3 py-2">
                    {bad ? (
                      <span className="text-destructive-foreground">{row.errors.join(". ")}</span>
                    ) : status?.(row) ? (
                      status(row)
                    ) : row.duplicateOf ? (
                      <span className="text-warning-foreground">{updateExisting ? "Actualiza a" : "Ya existe:"} {row.duplicateOf}</span>
                    ) : (
                      "Nuevo"
                    )}
                    {!bad && row.warnings?.map((warning) => (
                      <span key={warning} className="block text-warning-foreground">{warning}</span>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {visible.length > PREVIEW && <p className="text-xs text-muted-foreground">Se muestran las primeras {PREVIEW} de {visible.length}.</p>}
    </>
  );
}

export function ImportSummary({ items }: { items: [label: string, value: number][] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 text-center sm:grid-flow-col sm:auto-cols-fr">
      {items.map(([label, value]) => (
        <div key={label} className="rounded-xl border p-4">
          <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
          <dt className="text-xs text-muted-foreground">{label}</dt>
        </div>
      ))}
    </dl>
  );
}
